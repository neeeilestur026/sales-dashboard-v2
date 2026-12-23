/* flow-purchase-orders.js — POs that load from a sales order; auto-create AP entry */
let poSOs = [];
let poInventory = [];
let poInvByLabel = {};   // A159: unique datalist label → inventory item
let poList = [];
let poSession = null;
// A145: quotation No → { _supplier, _currency, <itemNoLower>: supplierPrice } from the originating
// pricing request's sourcing, so loading an SO can prefill the PO's supplier + FC prices instead of 0.
let poPricingByQuote = {};

let poCanCreate = false;   // admin/accounting create POs; management/director are approvers only

document.addEventListener('DOMContentLoaded', async () => {
  poSession = requireQuotationAccess();   // admin/accounting/management/director (+ sales bounced below)
  if (!poSession) return;
  /* A280 — WAS `role === 'sales'`, and requireQuotationAccess above admits lead-gen now. A role
     that owns its own records has no business on the purchase-order book: every row carries the
     supplier, the currency and the FC cost. Spelled as the predicate so the next role added to that
     guard is bounced here by default rather than by somebody remembering to add it. */
  if (flowOwnsRecordsOnly(poSession)) { window.location.href = _homeForRole(poSession.role); return; }
  poCanCreate = poSession.role === 'admin' || poSession.role === 'accounting';
  renderNavbar('flow-purchase-orders');
  renderFlowNav('flow-purchase-orders.html');
  if (!poCanCreate) {
    // Management/director: approval-only view — hide the create form.
    const card = document.getElementById('formTitle');
    if (card && card.closest('.chart-card')) card.closest('.chart-card').style.display = 'none';
  } else {
    flowFormFold({ label: 'New purchase order' });   // A432 — the list first, one New button
    document.getElementById('date').value = flowToday();
    document.getElementById('currency').innerHTML = FLOW_CURRENCIES.map(c => `<option>${c}</option>`).join('');
    document.getElementById('currency').addEventListener('change', recalc);
    await Promise.all([loadSOOptions(), loadInventory(), loadPricingSourcing()]);
    poSyncCurrencyOptions();          // A224: the sales orders are loaded, so the rule can be applied
    addRow();
  }
  await loadPOs(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  flowKeepFresh(loadPOs);                                  // A428 — read again on coming back after a minute
  poSupLoad();                                             // A428 — the supplier names to pick from
  hxDeepLink(() => flowOpenNew('supplier'));   // A378 — the phone app's + button
  if (poCanCreate) flowOrderLink(poPickForOrder);   // A449 — "Raise PO" on admin's Home (?so=)
});

// Most recent sales order first (by date, then SO number).
function soNewestFirst(list) {
  return (list || []).slice().sort((a, b) =>
    (flowDate(b.date) || '').localeCompare(flowDate(a.date) || '') ||
    String(b.soNo).localeCompare(String(a.soNo)));
}

async function loadSOOptions() {
  try { const r = await fetchFlow('getSalesOrders'); poSOs = soNewestFirst((r && r.data) || []); }
  catch (e) { poSOs = []; }
  document.getElementById('loadSO').innerHTML = '<option value="">— none (Restock PO) —</option>' +
    poSOs.map(s => `<option value="${flowEsc(s.soNo)}">${flowEsc(s.soNo)} — ${flowEsc(s.customer)}</option>`).join('');
}

async function loadInventory() {
  try { const r = await fetchFlow('getInventory'); poInventory = (r && r.data) || []; }
  catch (e) { poInventory = []; }
  const dl = document.getElementById('poInvList');
  const seen = {};
  poInvByLabel = {};
  // A159: keyed on a UNIQUE label — 92 items share the number 'N/A', so a number-keyed datalist
  // resolved every one of them to the first match.
  if (dl) dl.innerHTML = poInventory.map(i => {
    let label = `${i.itemNo} — ${i.description || ''}`.trim();
    if (seen[label]) { seen[label]++; label += ` (${seen[label]})`; } else seen[label] = 1;
    poInvByLabel[label] = i;
    return `<option value="${flowEsc(label)}"></option>`;
  }).join('');
}

// A145: build quotation-No → sourced-price map from the pricing requests. A quoted PR stores
// "Quotation <no>" in its Notes (set by createQuotationFromPR), so we can link an SO's quotation back
// to the supplier prices captured during sourcing.
async function loadPricingSourcing() {
  poPricingByQuote = {};
  try {
    const r = await fetchFlow('getPricingRequests');
    ((r && r.data) || []).forEach(pr => {
      // Capture the quotation code only (letters/digits/-/_/), so trailing punctuation in the note
      // ("Quotation QTN-2026-5.") doesn't get baked into the key and miss the SO's quotationNo.
      const m = String(pr.notes || '').match(/Quotation\s+([A-Za-z0-9._/\-]+)/i);
      if (!m) return;
      const key = m[1].replace(/[.\s]+$/, '').toLowerCase();
      const map = poPricingByQuote[key] || {};
      (pr.items || []).forEach(it => {
        if (it.supplierPrice > 0) {
          map[String(it.itemNo).toLowerCase()] = flowNum(it.supplierPrice);
          if (!map._supplier && it.supplier) map._supplier = it.supplier;
          if (!map._currency && it.currency) map._currency = it.currency;
        }
      });
      poPricingByQuote[key] = map;
    });
  } catch (e) { /* prefill is best-effort; falls back to price 0 */ }
}

/* A224 — the currency list follows the sales order's supplier type.
 *
 * International offers the foreign currencies and not PHP; Local offers PHP alone; an unclassified
 * order (13 live ones) or a restock PO with no sales order keeps the full list, with the note saying
 * why. The server applies the same rule in _poCurrencyProblem and IS the rule — this only shapes the
 * dropdown so the refusal is rare rather than routine.
 *
 * One honest asymmetry: the server resolves the kind from the SO label OR, when that is blank, from
 * SOCostDetails['COGS Type']; getSalesOrders only carries the label. So an order classified solely by
 * its cost record shows the full list here and is refused on save, with a message naming both fixes.
 * The client being the MORE permissive of the two is the safe direction for that gap. */
function poSyncCurrencyOptions(keep) {
  const sel = document.getElementById('currency');
  if (!sel) return;
  const soNo = String((document.getElementById('soNo') || {}).value || '');
  const so = poSOs.find(x => String(x.soNo) === soNo);
  const kind = (typeof flowSupplierKind === 'function') ? flowSupplierKind(so && so.supplierType) : '';
  const allowed = (typeof flowCurrenciesFor === 'function') ? flowCurrenciesFor(kind) : FLOW_CURRENCIES.slice();
  const stored = keep !== undefined && keep !== null;         // a value from a RECORD, not the select
  const want = String(stored ? keep : (sel.value || ''));
  /* An EXISTING order whose currency the narrowed list no longer allows keeps its own value, shown and
     labelled. Dropping it silently would make the form display a currency the order is not in, and the
     next Save would then change the order's currency as a side effect of opening it. Zero live POs are
     in this state — this is what keeps it that way rather than what fixes it.
     `stored` is what makes that safe: without it, picking an international sales order on a FRESH form
     kept the PHP the select happened to be showing and re-offered it as "not allowed", so a new
     international order opened on the one currency it may not use. */
  const stale = stored && want && allowed.indexOf(want) === -1;
  sel.innerHTML = allowed.map(c => `<option>${c}</option>`).join('')
    + (stale ? `<option value="${flowEsc(want)}">${flowEsc(want)} — not allowed on this order</option>` : '');
  sel.value = stale ? want : (allowed.indexOf(want) !== -1 ? want : allowed[0]);

  const note = document.getElementById('curNote');
  if (note) {
    note.innerHTML = (
      !soNo ? 'Restock PO — no sales order, so every currency is available.'
      : kind === 'intl' ? `<b>${flowEsc(soNo)}</b> is an <b>International</b> order, so this purchase is stated in the supplier's own currency. The peso figure is an estimate until the bank executes.`
      : kind === 'local' ? `<b>${flowEsc(soNo)}</b> is a <b>Local</b> order, so this purchase is in pesos.`
      : `<b>${flowEsc(soNo)}</b> has no supplier type, so every currency is offered. Set it on Shipment Monitoring and this narrows to the right list.`
    ) + (stale ? ` <span style="color:var(--hx-red);">This order is stored as ${flowEsc(want)}, which that rule does not allow — saving will be refused until it is changed here or the supplier type is corrected.</span>` : '');
    note.style.display = '';
  }
  recalc();
}

/* A432 — the purpose box shows only while no sales order is loaded and a new PO is being made. */
function poPurposeSync() {
  const wrap = document.getElementById('poPurposeWrap'); if (!wrap) return;
  const editing = !!document.getElementById('poNo').value, hasSO = !!document.getElementById('soNo').value;
  wrap.hidden = editing || hasSO;
  const other = document.getElementById('poPurposeOther');
  if (other) other.hidden = document.getElementById('poPurpose').value !== 'other';
}
function poPurposeValue() {
  const sel = (document.getElementById('poPurpose') || {}).value || '';
  return sel === 'other' ? ((document.getElementById('poPurposeOther') || {}).value || '').trim() : sel;
}

/** A449 — a purchase order for one sales order: the form opens with that order loaded. Says why when it cannot. */
function poPickForOrder(soNo) {
  const sel = document.getElementById('loadSO');
  if (!poSOs.some(x => String(x.soNo) === soNo)) return 'Sales order ' + soNo + ' is not in the list here.';
  flowOpenNew('supplier');
  sel.value = soNo;
  loadFromSO();
  return '';
}

function loadFromSO() {
  const no = document.getElementById('loadSO').value;
  const s = poSOs.find(x => String(x.soNo) === String(no));   // migrated SOs may have numeric ids
  /* A224: picking "— none (Restock PO) —" after an order was loaded used to leave the old SO No
     sitting in the read-only field, so the PO was still filed against it. That was cosmetic before;
     now it also decides the currency, so the field is cleared and the rule re-applied. */
  if (!s) {
    if (!no) { document.getElementById('soNo').value = ''; poSyncCurrencyOptions(); }
    poPurposeSync();
    return;
  }
  document.getElementById('soNo').value = s.soNo;
  poPurposeSync();
  document.getElementById('itemRows').innerHTML = '';
  // A145: prefill supplier + currency + per-item FC price from the originating pricing request's sourcing
  // (matched via the SO's quotation number), so the buyer isn't re-typing every price from 0.
  const src = poPricingByQuote[String(s.quotationNo || '').toLowerCase()] || {};
  if (src._supplier && !document.getElementById('supplier').value) document.getElementById('supplier').value = src._supplier;
  /* A224: narrow the list FIRST, then let the sourced currency win only if the supplier type allows
     it. The sourcing prefill predates the rule and could otherwise re-select a currency the order may
     not be raised in — a value the dropdown no longer offers, which the server would then refuse. */
  poSyncCurrencyOptions(src._currency || undefined);
  (s.items || []).forEach(it => {
    const p = src[String(it.itemNo).toLowerCase()] || 0;   // sourced FC price, else 0 (editable)
    addRow({ itemNo: it.itemNo, itemName: it.itemName, qty: flowNum(it.qty), price: p, itemId: it.itemId || '' });   // A387 — the PO keeps the order line's item
  });
  if (!s.items || !s.items.length) addRow();
  recalc();
}

function addRow(item) {
  const tb = document.getElementById('itemRows');
  const tr = document.createElement('tr');
  if (item && item.itemId) tr.dataset.itemId = item.itemId;   // A159: keep the identity on edit/reload
  tr.innerHTML = `
    <td><input type="text" class="itemNo" list="poInvList" value="${item ? flowEsc(item.itemNo) : ''}" placeholder="Item No" style="width:38%;display:inline-block;" oninput="poFillItem(this)">
        <input type="text" class="itemName" value="${item ? flowEsc(item.itemName) : ''}" placeholder="Description" style="width:60%;display:inline-block;" oninput="poDescEdited(this)"></td>
    <td class="num"><input type="number" step="any" min="0" class="qty" value="${item ? flowNum(item.qty) : 0}" oninput="recalc()"></td>
    <td class="num"><input type="number" step="any" min="0" class="price" value="${item ? flowNum(item.price) : 0}" oninput="recalc()"></td>
    <td class="num lineTotal">0.00</td>
    <td class="num lineTotalPHP">0.00</td>
    <td><button type="button" class="link-btn del-btn" onclick="this.closest('tr').remove();recalc();">✕</button></td>`;
  tb.appendChild(tr);
  recalc();
}

// A datalist pick stamps the item's permanent id and fills its description; free-typing clears the
// stamp so it can never point at a different product. (Stock is added later at Materials Receiving.)
function poFillItem(input) {
  const tr = input.closest('tr');
  const nameInput = tr.querySelector('.itemName');
  const typed = input.value.trim();

  const picked = poInvByLabel[typed];
  if (picked) {
    tr.dataset.itemId = picked.itemId || '';
    input.value = picked.itemNo || '';
    if (nameInput) nameInput.value = picked.description || '';
    return;
  }
  delete tr.dataset.itemId;
  const hits = poInventory.filter(x => String(x.itemNo).toLowerCase() === typed.toLowerCase());
  if (hits.length === 1) {                       // a number only ONE product uses is unambiguous
    tr.dataset.itemId = hits[0].itemId || '';
    if (nameInput && !nameInput.value.trim()) nameInput.value = hits[0].description || '';
  }
}

// Editing the description invalidates a stamped id.
function poDescEdited(input) {
  const tr = input.closest('tr');
  if (tr && tr.dataset.itemId) delete tr.dataset.itemId;
}

function poFxRate() {
  const cur = document.getElementById('currency').value;
  if (cur === 'PHP') return 1;
  const r = flowNum(document.getElementById('fxRate').value);
  return r > 0 ? r : 0;
}

function recalc() {
  const cur = document.getElementById('currency').value;
  const isFx = cur !== 'PHP';
  // Show the FX-rate field + PHP total only for foreign currencies.
  const fxWrap = document.getElementById('fxRateWrap');
  if (fxWrap) fxWrap.style.display = isFx ? '' : 'none';
  // A222: the basis note travels with the rate — both are about the ESTIMATE, neither is the cost.
  const fxBasisWrap = document.getElementById('fxBasisWrap');
  if (fxBasisWrap) fxBasisWrap.style.display = isFx ? '' : 'none';
  const phpWrap = document.getElementById('grandTotalPHPwrap');
  if (phpWrap) phpWrap.style.display = isFx ? '' : 'none';
  const rate = poFxRate();
  let total = 0, totalPHP = 0;
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const qty = flowNum(tr.querySelector('.qty').value);
    const price = flowNum(tr.querySelector('.price').value);
    const lt = qty * price;
    const ltPHP = lt * rate;
    tr.querySelector('.lineTotal').textContent = lt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const phpCell = tr.querySelector('.lineTotalPHP');
    if (phpCell) phpCell.textContent = isFx ? ltPHP.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
    total += lt; totalPHP += ltPHP;
  });
  document.getElementById('grandTotal').textContent = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  document.getElementById('curLabel').textContent = cur;
  const gpHP = document.getElementById('grandTotalPHP');
  if (gpHP) gpHP.textContent = totalPHP.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** PHP estimate of the whole PO = Σ(qty×price) × rate (or FC total when currency is PHP). */
function poTotalPHP() {
  const rate = poFxRate();
  let total = 0;
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    total += flowNum(tr.querySelector('.qty').value) * flowNum(tr.querySelector('.price').value);
  });
  return total * rate;
}

function collectItems() {
  const items = [];
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const itemNo = tr.querySelector('.itemNo').value.trim();
    if (!itemNo) return;
    items.push({
      itemId: tr.dataset.itemId || '',   // A159: which catalogue item this actually is
      itemNo, itemName: tr.querySelector('.itemName').value.trim(),
      qty: flowNum(tr.querySelector('.qty').value), price: flowNum(tr.querySelector('.price').value)
    });
  });
  return items;
}

/* A432 — review 4.7: the supplier comes from the Suppliers list. The list's own spelling wins when the typed one differs
   only in capitals, spaces, dots or commas; a name not on it is added in one step (its bank details and TIN completed on
   the Suppliers page), or the person goes back and picks. An edit that keeps the PO's supplier is never asked; if the
   list could not be read nothing is checked, as before. */
let poSupMaster = null;
let poEditSupplier = '';
let poSupRows = {};   // A432 — the Suppliers list by folded name: address, TIN, currency
function poPdfSupKey(name) { return 'po:sup:' + poSupFold(name); }
function poSupFold(v) { return String(v || '').toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim(); }
async function poSupplierFromList(name, editing) {
  if (!Array.isArray(poSupMaster) || !name) return name;
  if (editing && poSupFold(name) === poSupFold(poEditSupplier)) return name;
  const hit = poSupMaster.find(n => poSupFold(n) === poSupFold(name));
  if (hit) return hit;
  const add = await flowConfirm('\u201c' + name + '\u201d is not on the Suppliers list, so its bank details and TIN are not on record.\n\n' +
    'Add it to the Suppliers list and save the purchase order? Complete its bank details on the Suppliers page afterwards.',
    { title: 'Supplier not on the list', ok: 'Add and save', cancel: 'Pick from the list' });
  if (!add) return null;
  const sv = await postFlow('saveSupplier', { supplier: name });
  if (!sv || !sv.success) throw new Error((sv && sv.message) || 'Could not add the supplier.');
  poSupMaster.push(name);
  return name;
}

async function savePO() {
  const items = collectItems();
  let supplier = document.getElementById('supplier').value.trim();
  if (!supplier) { flowMsg('formMsg', 'Supplier is required.', false); return; }
  if (!items.length) { flowMsg('formMsg', 'Add at least one item.', false); return; }
  /* A432 — no sales order: say what it is for (a new PO only; an edit keeps what it had) */
  if (!document.getElementById('poNo').value && !document.getElementById('soNo').value && !poPurposeValue()) {
    flowMsg('formMsg', 'This purchase order names no sales order. Choose what it is for.', false);
    const sel = document.getElementById('poPurpose'); if (sel) sel.focus();
    return;
  }
  // A144: a foreign-currency PO with no exchange rate produces a ₱0 payable downstream. Require a rate.
  const cur = document.getElementById('currency').value;
  if (cur !== 'PHP' && !(poFxRate() > 0)) {
    flowMsg('formMsg', `Enter the exchange rate for ${cur} — the PHP payable can't be ₱0.`, false);
    const fx = document.getElementById('fxRate'); if (fx) fx.focus();
    return;
  }
  const btn = document.getElementById('saveBtn');
  const editingNo = document.getElementById('poNo').value;                        // hidden = edit key
  const typedNo = (document.getElementById('poNoInput').value || '').trim();       // user-chosen PO No (create)
  const poNo = editingNo || typedNo;                                               // blank on create → backend auto-numbers
  const payload = {
    poNo, soNo: document.getElementById('soNo').value, supplier,
    currency: document.getElementById('currency').value, date: document.getElementById('date').value,
    exchangeRate: poFxRate(), totalPHP: poTotalPHP(),
    // A222 - the peso total is now STORED on the order (it was computed, used and discarded), and
    // the basis records where the rate came from.
    fxBasis: (document.getElementById('fxBasis') || {}).value || '',
    createdBy: poSession.name, items: JSON.stringify(items),
    purpose: document.getElementById('soNo').value ? '' : poPurposeValue()   // A432
  };
  if (!editingNo) payload.clientRef = flowClientRef();     // idempotent create (safe retry)
  btn.disabled = true; btn.textContent = 'Saving...';
  try {
    const picked = await poSupplierFromList(supplier, !!editingNo);   // A432
    if (picked === null) { flowMsg('formMsg', 'Not saved. Pick the supplier from the list.', false); document.getElementById('supplier').focus(); return; }
    if (picked !== supplier) { supplier = picked; payload.supplier = picked; document.getElementById('supplier').value = picked; }
    const action = editingNo ? 'updatePurchaseOrder' : 'createPurchaseOrder';
    let res = await postFlow(action, payload);
    // A325 — the server asks before re-pricing a PO that payment requests stand on, or saving an odd
    // implied rate; the page used to show the question as an error with no way to say yes
    const CONFIRM = { poHasRequests: 'confirmRepricePaid', poAmount: 'confirmAmount', poQtyOver: 'confirmPoQty' };   // A430 — poQtyOver
    for (let n = 0; !res.success && CONFIRM[res.needsConfirm] && n < 3; n++) {
      const over = res.needsConfirm === 'poQtyOver';
      if (!await flowConfirm(res.message, over ? { title: 'More than the order sells', ok: 'Save this PO too', cancel: 'Go back' } : { title: 'Save anyway?', ok: 'Save anyway' })) {
        flowMsg('formMsg', 'Not saved.', false); return;
      }
      payload[CONFIRM[res.needsConfirm]] = true;
      res = await postFlow(action, payload);
    }
    /* A426 — with the new way on, a new-way order's second PO, a quantity above the order or a cost above the
       selling price is saved only with a recorded reason. The reason window (js/flow-reason.js) is fetched the
       first time one is needed, so with the switch off this page loads exactly what it always did. */
    if (!res.success && res.needsReason) {
      if (typeof flowWithReason !== 'function' && typeof loadLib === 'function') { try { await loadLib('js/flow-reason.js'); } catch (e) { /* below */ } }
      if (typeof flowWithReason === 'function') res = await flowWithReason(res, extra => postFlow(action, Object.assign({}, payload, extra)));
    }
    if (!res.success) throw new Error(res.message);
    let msg = `${res.message} (${res.poNo || poNo})`;
    if (res.apNo) msg += ` · AP entry ${res.apNo} created`;
    flowMsg('formMsg', msg, true);
    resetForm();
    await loadPOs(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Save Purchase Order'; }
}

function resetForm() {
  document.getElementById('poNo').value = '';
  const pn = document.getElementById('poNoInput'); if (pn) { pn.value = ''; pn.readOnly = false; }
  document.getElementById('soNo').value = '';
  document.getElementById('loadSO').value = '';
  document.getElementById('supplier').value = '';
  document.getElementById('date').value = flowToday();
  const fx = document.getElementById('fxRate'); if (fx) fx.value = '';
  const fb = document.getElementById('fxBasis'); if (fb) fb.value = '';
  document.getElementById('itemRows').innerHTML = '';
  document.getElementById('formTitle').textContent = 'New Purchase Order';
  document.getElementById('formMsg').style.display = 'none';
  poSyncCurrencyOptions('PHP');    // A224: back to a restock PO — the full list, and the note says so
  const pp = document.getElementById('poPurpose'); if (pp) pp.value = '';   // A432
  const po = document.getElementById('poPurposeOther'); if (po) po.value = '';
  poPurposeSync();
  addRow();
}

async function loadPOs() {
  const c = document.getElementById('listContainer');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const [res, rcRes] = await Promise.all([
      fetchFlow('getPurchaseOrders'),
      fetchFlow('getReceiving').catch(() => ({ data: [] })),   // A145: which POs have been received
    ]);
    poList = (res && res.data) || [];
    const poReceived = {};
    ((rcRes && rcRes.data) || []).forEach(m => { if (m.poNo) poReceived[String(m.poNo)] = true; });
    if (!poList.length) { c.innerHTML = flowEmpty('No purchase orders yet.', ['New purchase order', 'supplier']); return; }
    /* A432 — 4.1: the shared list. Open ones first (not yet received, or still in approval); 25 a page; the order, items,
       PDF and every action are in the details. The row's action: Approve, Submit or the PDF. */
    const stOf = p => p.status || 'Draft';
    const rcBadge = p => (!poReceived[String(p.poNo)] && (stOf(p) === 'Approved' || stOf(p) === 'Sent'))
      ? ` <span class="flow-badge" style="background:var(--hx-warn-line);color:var(--hx-warn);" title="Approved but no materials receiving recorded yet">not received</span>` : '';
    const soCell = p => p.soNo ? flowSoLink(p.soNo) : '<span class="flow-badge b-pending" title="Purchase order without a sales order — for restocking stock">Restock</span>';
    const noteLine = p => (stOf(p) === 'Rejected' && p.approvalNote) ? `<div style="font-size:0.72rem;color:var(--hx-red);margin-top:0.2rem;">✕ ${flowEsc(p.approvalNote)}</div>` : '';
    const isMgmt = ['management', 'director'].indexOf(poSession.role) >= 0;
    hxList('listContainer', {
      key: 'purchaseOrders', rows: poList, ref: p => p.poNo, date: p => p.date, party: p => p.supplier, partyLabel: 'Supplier',
      status: stOf, open: p => !/^(closed|cancel)/i.test(stOf(p)) && !(poReceived[String(p.poNo)] && (stOf(p) === 'Approved' || stOf(p) === 'Sent')),
      cols: [
        { h: 'PO No', v: p => `<span class="hx-l-nw">${flowEsc(p.poNo)}</span>` + rcBadge(p), wrap: true },
        { h: 'Date', v: p => flowDate(p.date) },
        { h: 'Supplier', v: p => flowEsc(p.supplier), wrap: true },
        { h: 'SO', v: soCell, phone: false },
        { h: 'Total', v: p => flowMoney(p.total, p.currency), num: true },
        { h: 'Status', v: p => flowStatusBadge(stOf(p)) + noteLine(p), wrap: true }
      ],
      title: p => 'Purchase order ' + p.poNo,
      detail: p => hxListDL([
        ['Sales order', soCell(p)], ['Date', flowDate(p.date)], ['Supplier', flowEsc(p.supplier)], ['Currency', flowEsc(p.currency)],
        ['Total', flowMoney(p.total, p.currency)], ['Status', flowStatusBadge(stOf(p)) + noteLine(p)],
        ['Items', (p.items || []).map(it => flowEsc((it.qty != null ? it.qty + ' × ' : '') + (it.itemName || it.itemNo || ''))).join('<br>')],
        ['PDF', p.pdfLink ? `<a href="${flowEsc(p.pdfLink)}" target="_blank" rel="noopener" class="link-btn">View</a>` : '']
      ]) + `<div class="pr-acts">${poActions(p).replace(/onclick='/g, "onclick='hxDetailClose();")}</div>`,
      main: p => (isMgmt && stOf(p) === 'Pending Management') ? { label: 'Approve', run: () => approvePOAction(String(p.poNo)) }
        : (poCanCreate && (stOf(p) === 'Draft' || stOf(p) === 'Rejected')) ? { label: 'Submit', run: () => submitPOAction(String(p.poNo)) }
        : { label: 'PDF', run: () => openPdfModal(String(p.poNo)) },
      moreIsDetail: true
    });
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
}

function poActions(p) {
  const no = flowEsc(p.poNo);
  const role = poSession.role, st = p.status || 'Draft';
  const isMgmt = role === 'management' || role === 'director';
  const editable = st === 'Draft' || st === 'Rejected';
  const B = (fn, label, cls) => `<button class="link-btn ${cls || ''}" onclick='${fn}' style="margin-left:0.5rem;">${label}</button>`;
  let a = `<button class="link-btn" onclick='openPdfModal("${no}")'>PDF</button>` + B(`openDocsModal("Purchase Order","${no}")`, 'Docs');
  if (isMgmt && st === 'Pending Management') a += B(`approvePOAction("${no}")`, 'Approve') + B(`rejectPOAction("${no}")`, 'Reject', 'del-btn');
  if (poCanCreate && editable) a += B(`submitPOAction("${no}")`, 'Submit') + B(`editPO("${no}")`, 'Edit') + (hxMayDelete() ? B(`deletePO("${no}")`, 'Delete', 'del-btn') : '');   // A399
  else if (poCanCreate) a += B(`editPO("${no}")`, 'Edit');
  return a;
}

// ─── PO approval actions ─────────────────────────
async function _poAction(action, no, extra) {
  try {
    const res = await postFlow(action, Object.assign({ poNo: no }, extra || {}));
    if (!res.success) throw new Error(res.message);
    await loadPOs(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { alert(e.message); }
}
async function submitPOAction(no) {
  // A144: require a supporting document before the PO advances to approval.
  if (typeof flowHasDoc === 'function') {
    const ok = await flowHasDoc('Purchase Order', no);
    if (!ok) {
      alert('Attach a supporting document before submitting ' + no + ' for approval. Opening the Docs window…');
      // A195: preset the type. This prompt used to open the box untyped, so the very upload made to
      // satisfy the gate arrived unclassified — the largest source of the 71 untyped documents.
      openDocsModal('Purchase Order', no, 'Supporting documents · ' + no, 'supplier quotation');
      return;
    }
  }
  if (!await flowConfirm('Management is asked to approve it.', { title: 'Submit ' + no + ' for approval?', ok: 'Submit' })) return;
  _poAction('submitPOApproval', no);
}
function approvePOAction(no) { _poAction('approvePO', no); }
async function rejectPOAction(no) {
  const reason = await flowPrompt('The reason goes on the PO (optional).', { title: 'Reject ' + no + '?', ok: 'Reject', danger: true, placeholder: 'Reason' });
  if (reason === null) return;
  _poAction('rejectPO', no, { reason });
}

function editPO(no) {
  const p = poList.find(x => x.poNo === no);
  if (!p) return;
  document.getElementById('poNo').value = p.poNo;
  const pn = document.getElementById('poNoInput'); if (pn) { pn.value = p.poNo; pn.readOnly = true; } // PK — not renamable when editing
  document.getElementById('soNo').value = p.soNo || '';
  document.getElementById('supplier').value = p.supplier;
  poEditSupplier = p.supplier || '';   // A432 — keeping it is never asked
  // A224: soNo is set, so the list can narrow before the stored currency is restored. Passing it as
  // `keep` means an existing order that predates the rule still shows its own currency rather than
  // silently becoming a different one — the save is where the disagreement is raised, and named.
  poSyncCurrencyOptions(p.currency || 'PHP');
  // A145: restore the persisted exchange rate (was dropped before, forcing re-entry on every edit).
  const fx = document.getElementById('fxRate'); if (fx) fx.value = p.exchangeRate > 0 ? p.exchangeRate : '';
  const fb = document.getElementById('fxBasis'); if (fb) fb.value = p.fxBasis || '';
  document.getElementById('date').value = flowDate(p.date);
  document.getElementById('formTitle').textContent = 'Edit ' + p.poNo;
  poPurposeSync();   // A432 — an edit keeps what it had: no purpose box
  document.getElementById('itemRows').innerHTML = '';
  (p.items || []).forEach(addRow);
  if (!p.items || !p.items.length) addRow();
  recalc();   // reflect the restored currency/rate (show FX field + PHP totals)
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deletePO(no) {
  if (!await flowConfirm('Its AP entry goes with it. It cannot be undone.', { title: 'Delete purchase order ' + no + '?', ok: 'Delete', danger: true })) return;
  try {
    const res = await postFlow('deletePurchaseOrder', { poNo: no });
    if (!res.success) throw new Error(res.message);
    await loadPOs(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { alert(e.message); }
}

// ─── PDF generation ───────────────────────────────
let pdfPO = null;

function openPdfModal(no) {
  const p = poList.find(x => x.poNo === no);
  if (!p) return;
  pdfPO = p;
  document.getElementById('pdfPoNo').value = p.poNo;
  document.getElementById('pdfModalSub').textContent = `${p.poNo} · ${p.supplier} · ${p.currency} · ${p.items.length} item(s)`;
  document.getElementById('pdfReferenceNo').value = p.soNo || '';
  document.getElementById('pdfBrochures').value = '';
  /* A432 (review 4.8.2) — what the system knows is not typed again, and is never another supplier's. Our own invoice
     contact and the date needed are remembered as before. The vendor's address and TIN come from the Suppliers list;
     its contact, email and terms are remembered PER SUPPLIER. They used to be the last PO's, whoever it went to, so a
     PO to one supplier could print another supplier's address and TIN. */
  const d = flowLoadDefaults('po'), ds = flowLoadDefaults(poPdfSupKey(p.supplier)), sup = poSupRows[poSupFold(p.supplier)] || {};
  const known = { VendorAddress: sup.address || ds.VendorAddress, VendorTin: sup.tin || ds.VendorTin, VendorContact: ds.VendorContact,
    VendorEmail: ds.VendorEmail, PaymentTerms: ds.PaymentTerms, DateNeeded: d.DateNeeded, InvoiceContact: d.InvoiceContact, InvoiceEmail: d.InvoiceEmail };
  Object.keys(known).forEach(f => {
    const el = document.getElementById('pdf' + f);
    if (el) el.value = known[f] !== undefined && known[f] !== null ? String(known[f]) : '';
  });
  document.getElementById('pdfModalMsg').style.display = 'none';
  document.getElementById('pdfModal').classList.add('open');
}

function closePdfModal() { document.getElementById('pdfModal').classList.remove('open'); }

async function submitPdf() {
  if (!pdfPO) return;
  const btn = document.getElementById('pdfGenBtn');
  const g = id => document.getElementById('pdf' + id).value.trim();
  const doc = {
    vendorAddress: g('VendorAddress'), vendorContact: g('VendorContact'), vendorEmail: g('VendorEmail'),
    vendorTin: g('VendorTin'), paymentTerms: g('PaymentTerms'), dateNeeded: g('DateNeeded'),
    invoiceContact: g('InvoiceContact'), invoiceEmail: g('InvoiceEmail'), referenceNo: g('ReferenceNo'),
    descriptionType: document.getElementById('pdfDescriptionType').value
  };
  flowSaveDefaults('po', { DateNeeded: doc.dateNeeded, InvoiceContact: doc.invoiceContact, InvoiceEmail: doc.invoiceEmail });   // A432 — ours
  flowSaveDefaults(poPdfSupKey(pdfPO.supplier), { VendorAddress: doc.vendorAddress, VendorContact: doc.vendorContact,
    VendorEmail: doc.vendorEmail, VendorTin: doc.vendorTin, PaymentTerms: doc.paymentTerms });                                   // A432 — this supplier's
  // optional brochures → base64
  const files = Array.from(document.getElementById('pdfBrochures').files || []);
  let brochures = [];
  try { brochures = await Promise.all(files.map(fileToDataURL)); } catch (e) {}
  const payload = {
    poNo: pdfPO.poNo, soNo: pdfPO.soNo, supplier: pdfPO.supplier, currency: pdfPO.currency,
    date: flowDate(pdfPO.date), doc, brochures,
    items: (pdfPO.items || []).map(it => ({ itemNo: it.itemNo, itemName: it.itemName, qty: it.qty, price: it.price }))
  };
  btn.disabled = true; btn.textContent = 'Generating...';
  try {
    const { link, saveError, configured } = await generateFlowPdf('/flow/po-pdf', payload, 'savePOPDF',
      'poNo', pdfPO.poNo, `Purchase_Order_${pdfPO.poNo}.pdf`);
    if (link) flowMsg('pdfModalMsg', 'PDF generated and saved to Drive.', true);
    else if (!configured) flowMsg('pdfModalMsg', 'PDF generated (Drive save skipped — backend not configured).', true);
    else flowMsg('pdfModalMsg', 'PDF generated, but the Drive save failed' + (saveError ? ' (' + saveError + ')' : '') + ' — reopen and Generate again to retry.', false);
    await loadPOs(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
    if (link) setTimeout(closePdfModal, 900);
  } catch (e) {
    flowMsg('pdfModalMsg', e.message, false);
  } finally { btn.disabled = false; btn.textContent = 'Generate & Save'; }
}

/* A428 — the supplier picked from a list, so one supplier is not spelt three ways across POs, payment requests and AP:
   the supplier list's names and the names already used on POs, one each (case and spaces ignored). Typing a new name
   still works. Read with noStore: that read carries bank details, which need not sit in this tab's storage. */
/* A429 — the supplier list opens when the empty box is entered (the tester saw a plain text box and typed the name
   again: a datalist shows nothing until a letter is typed). Where the browser cannot open it, the box works as before. */
function poSupOpen(el) {
  if (!el || el.value || typeof el.showPicker !== 'function') return;
  const dl = document.getElementById('poSupList');
  if (!dl || !dl.options || !dl.options.length) return;
  try { el.showPicker(); } catch (e) { /* not allowed here: type to see the list */ }
}
async function poSupLoad() {
  const dl = document.getElementById('poSupList');
  if (!dl) return;
  let names = [];
  try { const r = await fetchFlow('getSuppliers', {}, { noStore: true }); const rows = (r && r.data) || []; names = rows.map(x => x.supplier); poSupMaster = names.filter(Boolean).slice();
        poSupRows = {}; rows.forEach(x => { if (x && x.supplier) poSupRows[poSupFold(x.supplier)] = x; }); } catch (e) { /* the POs' names still come */ }
  names = names.concat(poList.map(p => p.supplier));
  const seen = {}, out = [];
  names.forEach(n => {
    const v = String(n || '').trim(), k = v.toLowerCase().replace(/\s+/g, ' ');
    if (v && !seen[k]) { seen[k] = 1; out.push(v); }
  });
  out.sort((a, b) => a.localeCompare(b));
  dl.innerHTML = out.map(n => `<option value="${flowEsc(n)}"></option>`).join('');
}
