/* flow-invoices.js — invoice/issuance from a sales order; COGS from landed cost; deduct inventory */
let ivSOs = [];
let ivInventory = [];
let ivCurrent = null;
let ivSession = null;
let ivCanVoid = false;   // A158: the void action needs FlowAPI v94
let ivCanVat = false;    // A278: storing a VAT rate needs FlowAPI v153
let ivCanRename = false; // A252: renaming the invoice number needs FlowAPI v142
let ivViewer = false;    // A231: management looks, does not touch
/* A331 — FlowAPI 169: the invoice follows its sales order (customer and VAT type), the billing so far is
   shown before saving, and a re-invoice or over-billing asks for a recorded reason instead of a yes/no. */
let ivSg = false;
let ivLive = [];         // live (not voided) invoices, for "already invoiced" on the billing panel
/* A426 — order to collection (FlowAPI 205), only while getSalesOrders says o2c: a new-way order's invoice bills
   one of its deliveries, and the list shows the day the client received each invoice. Those parts live in
   js/flow-invoices-o2c.js, fetched only once the switch is on; off, the page is what it was. */
let ivO2c = false, ivDrs = [], ivDrNo = null, ivRcvd = {};   // ivDrNo: null = not picked yet, '' = no delivery
function ivIsNew(s) { return ivO2c && !!s && s.orderWay === 'new' && typeof ivDrLoad === 'function'; }
/* A427 F2 — a new-way order's invoice is saved at its OWN receiving cost, not the stock average this screen used to
   show; previewInvoiceCost (FlowAPI 206) says what each line will be saved at. { key, lines } or { failed }. */
let ivCostPv = null;
function ivO2cHook(s) { if (typeof ivDrLoad === 'function') ivDrLoad(s); }

document.addEventListener('DOMContentLoaded', async () => {
  /* A268 — collapse the form so the list below can own the screen and be the only thing that
     scrolls. Without this the list starts below the fold and there is no height to give it. */
  flowFormToggleInit('New Invoice', () => flowFitScroll('listContainer'));

  ivSession = requireFlowOperations();                  // A231 — management admitted as a viewer
  if (!ivSession) return;
  ivViewer = isFlowViewerRole(ivSession);
  flowSetViewerOnly(ivViewer);
  if (ivViewer) {
    /* Issuing deducts inventory and books COGS — the heaviest write in the whole flow. Both the form
       and the CTA that scrolls to it go, or the button leads somewhere that is no longer there. */
    ['formCard', 'newInvCta'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  }
  renderNavbar('flow-invoices');
  renderFlowNav('flow-invoices.html');
  if (!ivViewer) flowFormFold({ label: 'New invoice' });   // A432 — the list first, one New button
  // A158: voiding an invoice needs the v94 backend — gate it so it can't fail with 'Unknown action'.
  try { ivCanVoid = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(94) : false; }
  catch (e) { ivCanVoid = false; }
  /* A252 — same gate, same reason: against an older backend renameInvoice is an unknown action, so
     the button must not be offered at all rather than fail after the user has typed a number. */
  try { ivCanRename = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(142) : false; }
  catch (e) { ivCanRename = false; }
  /* A278 — same gate, and here it is what makes the deploy safe in either order. Against a v152
     backend the VAT field stays hidden and saveInvoice sends no rate, so shipping this page before
     FlowAPI.gs is pasted changes nothing at all on screen or on the sheet. */
  try { ivCanVat = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(153) : false; }
  catch (e) { ivCanVat = false; }
  if (ivCanVat) ['vatBlock', 'vatRow', 'dueRow'].forEach(id => {
    const el = document.getElementById(id); if (el) el.style.display = '';
  });
  if (ivCanVat) { const vtb = document.getElementById('vatTypeBlock'); if (vtb) vtb.hidden = false; }   // A320
  vatRepairVisible();
  try { ivSg = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(169) : false; }
  catch (e) { ivSg = false; }
  if (ivViewer) ivCanVoid = false;   // A231 — one flag decides the button, as on flow-collections
  if (ivViewer) ivCanRename = false;
  document.getElementById('date').value = flowToday();
  await Promise.all([loadSOOptions(), loadInventory()]);
  await loadInvoices(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  hxDeepLink(() => flowOpenNew('loadSO'));   // A378 — the phone app's + button
  flowKeepFresh(loadInvoices);                     // A428 — read again on coming back after a minute
  if (!ivViewer) flowOrderLink(soNo => {           // A428 — "Invoice" on the order sheet
    const sel = document.getElementById('loadSO');
    flowOpenNew('loadSO');
    sel.value = soNo;
    if (sel.value !== soNo) return soNo + ' is not in the list of orders to invoice.';
    loadFromSO();
    return '';
  });
});

async function loadSOOptions() {
  try { const r = await fetchFlow('getSalesOrders'); ivSOs = (r && r.data) || []; ivO2c = !!(r && r.o2c); }
  catch (e) { ivSOs = []; }
  if (ivO2c && typeof loadLib === 'function') await loadLib('js/flow-invoices-o2c.js').catch(() => {});   // A426
  // Most recent sales order first (by date, then SO number).
  ivSOs.sort((a, b) =>
    (flowDate(b.date) || '').localeCompare(flowDate(a.date) || '') ||
    String(b.soNo).localeCompare(String(a.soNo)));
  document.getElementById('loadSO').innerHTML = '<option value="">— select a sales order —</option>' +
    ivSOs.map(s => `<option value="${flowEsc(s.soNo)}">${flowEsc(s.soNo)} — ${flowEsc(s.customer)}</option>`).join('');
}

async function loadInventory() {
  try { const r = await fetchFlow('getInventory'); ivInventory = (r && r.data) || []; }
  catch (e) { ivInventory = []; }
}

/* A159: resolve the line to ONE catalogue item. Matching on itemNo alone showed the first 'N/A'
   row's cost and stock for all 92 no-part-number products — the same phantom-item bug the pickers
   had, surfacing here as a wrong "low stock" / "no cost" badge and a wrong landed cost on screen. */
function ivFind(it) {
  if (!it) return null;
  if (it.itemId) {
    const byId = ivInventory.find(x => String(x.itemId) === String(it.itemId));
    if (byId) return byId;
  }
  const byNo = ivInventory.filter(x => String(x.itemNo) === String(it.itemNo));
  if (byNo.length === 1) return byNo[0];
  if (byNo.length > 1) {                                   // shared number → disambiguate by name
    const d = String(it.itemName || '').trim().toLowerCase();
    const byDesc = byNo.filter(x => String(x.description || '').trim().toLowerCase() === d);
    if (byDesc.length === 1) return byDesc[0];
  }
  return byNo.length === 1 ? byNo[0] : null;   // A387 — never the first of several (it showed row 99's cost for every N/A line)
}
function landedFor(it) { const i = ivFind(it); return i ? flowNum(i.landedCost) : 0; }
function onHand(it)    { const i = ivFind(it); return i ? flowNum(i.balance) : 0; }

function loadFromSO() {
  const no = document.getElementById('loadSO').value;
  const s = ivSOs.find(x => String(x.soNo) === String(no));   // migrated SOs may have numeric ids
  ivCurrent = s || null;
  if (!s) { document.getElementById('itemRows').innerHTML = ''; ivBillingPanel(0); ivO2cHook(null); return; }
  document.getElementById('soNo').value = s.soNo;
  document.getElementById('customer').value = s.customer;
  /* Lines first, then the VAT: ivFollowOrder recalculates, and recalc walks the rendered rows — before
     renderItems those are still the PREVIOUS order's, which crashed on a switch to a shorter order and
     left its lines and totals on screen. */
  renderItems();
  if (ivSg) ivFollowOrder(s);
  ivO2cHook(s);   // A426 — a new order's deliveries
}

/* A331 — the invoice bills the ORDER's customer at the ORDER's VAT type. The server refuses another
   customer outright and asks a reason for another VAT type, so the form simply follows the order. An
   older order with no VAT type yet keeps the picker open, and says so. */
function ivFollowOrder(s) {
  const cust = document.getElementById('customer');
  cust.readOnly = true;
  cust.title = 'The invoice goes to the sales order’s customer. To change it, correct the sales order.';
  const sel = document.getElementById('vatType'), note = document.getElementById('ivVatNote');
  const t = String(s.vatType || '');
  /* Start from nothing on every order: the previous order's zero-rated status and certificate must
     never carry over to the next customer's invoice. */
  const zr = document.getElementById('zeroRatingRef');
  if (zr) zr.value = '';
  if (sel) {
    sel.value = t || 'VAT-12';
    ivVatTypeChanged();
    if (t === 'VAT-0' && zr && s.zeroRatingRef) zr.value = s.zeroRatingRef;
  }
  if (note) {
    note.hidden = false;
    note.textContent = t
      ? 'From the sales order. Choosing another VAT type will ask for the reason.'
      : 'This sales order has no VAT type yet. Choose it here, or set it on the sales order first.';
  }
}

/* A331 — the order total, what is already invoiced, this invoice and what is left: all before VAT,
   deposits excluded, the same sums createInvoice checks (sgRevenue / sgBilled). */
function ivBillingPanel(thisRevenue) {
  const el = document.getElementById('ivBilling');
  if (!el) return;
  if (!ivSg || !ivCurrent) { el.hidden = true; return; }
  const order = flowNum(ivCurrent.total);
  const billed = ivLive.filter(v => String(v.soNo) === String(ivCurrent.soNo)).reduce((t, v) => t + flowNum(v.totalSales), 0);
  const left = order - billed - thisRevenue;
  const over = order > 0 && left < -1;
  el.hidden = false;
  el.classList.toggle('bad', over);
  el.innerHTML = order > 0
    ? `Order total ${flowMoney(order, 'PHP')} · already invoiced ${flowMoney(billed, 'PHP')} · this invoice ${flowMoney(thisRevenue, 'PHP')} · ` +
      (over ? `<b>${flowMoney(-left, 'PHP')} above the order</b>, so saving will ask for the reason.` : `${flowMoney(Math.max(0, left), 'PHP')} left to bill.`) +
      ' All before VAT.'
    : 'This sales order has no total, so billing cannot be compared with it.';
}

/** A427 F3 — what each line of order s is already billed on its live invoices, matched as the server matches (Item
 *  ID, then item code, then name), a line the order repeats filled in turn. A second invoice starts from the rest. */
function ivBilledQtys(s) {
  const lines = (s && s.items) || [], out = lines.map(() => 0);
  const nm = x => String((x && x.itemName) || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const code = x => { const c = String((x && x.itemNo) || '').trim().toLowerCase(); return /^(n\/?a|-+|tba|none)?$/.test(c) ? '' : c; };
  const at = b => {
    let hit = b.itemId ? lines.map((l, i) => (l.itemId && String(l.itemId) === String(b.itemId) ? i : -1)).filter(i => i >= 0) : [];
    if (!hit.length && code(b)) hit = lines.map((l, i) => (code(l) === code(b) ? i : -1)).filter(i => i >= 0);
    if (!hit.length && nm(b)) hit = lines.map((l, i) => (nm(l) === nm(b) ? i : -1)).filter(i => i >= 0);
    return hit;
  };
  ivLive.filter(v => s && String(v.soNo) === String(s.soNo)).forEach(v => (v.items || []).forEach(b => {
    const hit = at(b); let left = flowNum(b.qty);
    hit.forEach((i, n) => { const take = n === hit.length - 1 ? left : Math.min(left, Math.max(0, flowNum(lines[i].qty) - out[i])); out[i] += take; left -= take; });
  }));
  return out;
}

function renderItems() {
  const tb = document.getElementById('itemRows');
  ivCostPv = null;
  if (typeof ivCostKey !== 'undefined') ivCostKey = '';   // a fresh set of lines is always asked about again
  if (!ivCurrent) { tb.innerHTML = ''; return; }
  const billed = ivBilledQtys(ivCurrent);
  tb.innerHTML = (ivCurrent.items || []).map((it, i) => {
    const left = Math.max(0, flowNum(it.qty) - billed[i]);   // A427 F3 — only what is left to bill
    const was = billed[i] > 0 ? `<div class="iv-sub" style="font-size:11.5px;color:var(--hx-ink-3);font-weight:400;">${flowNum(billed[i])} of ${flowNum(it.qty)} already invoiced</div>` : '';
    const stock = onHand(it);
    const warn = flowNum(it.qty) > stock ? ` <span class="flow-badge b-unpaid" title="On hand: ${stock}">low stock</span>` : '';
    // A145: a line with no landed cost books COGS 0 (usually not yet received / AP not paid) — flag it.
    const noCost = flowNum(it.qty) > 0 && !(landedFor(it) > 0)
      ? ` <span class="flow-badge b-unpaid" title="No landed cost recorded — COGS will be ₱0. Receive this item (after paying its AP) first.">no cost</span>` : '';
    return `<tr data-i="${i}">
      <td>${flowEsc(it.itemNo)} — ${flowEsc(it.itemName)}${warn}${noCost}${was}</td>
      <td class="num"><input type="number" step="any" min="0" class="qty" value="${left}" oninput="recalc()" style="min-width:56px;"></td>
      <td class="num"><input type="number" step="any" min="0" class="price" value="${flowNum(it.price)}" oninput="recalc()"></td>
      <td class="num lineSales">0.00</td>
      <td class="num"><span class="lineUnit">${flowMoney(landedFor(it), 'PHP')}</span><div class="iv-sub lineSrc" style="font-size:11px;line-height:1.3;color:var(--hx-ink-3);max-width:112px;margin-left:auto;white-space:normal;"></div></td>
      <td class="num lineCOGS">0.00</td></tr>`;
  }).join('');
  recalc();
}

/* A320 — the VAT type and the rate move together: 12% VAT ⇄ 12, zero-rated / exempt ⇄ 0. */
function ivVatTypeChanged() {
  const t = document.getElementById('vatType').value;
  document.getElementById('vatRate').value = t === 'VAT-12' ? '12' : '0';
  document.getElementById('zeroRefBlock').hidden = t !== 'VAT-0';
  recalc();
}
function ivVatRateTyped() {
  const rate = flowNum(document.getElementById('vatRate').value), sel = document.getElementById('vatType');
  if (sel && rate > 0 && sel.value !== 'VAT-12') { sel.value = 'VAT-12'; document.getElementById('zeroRefBlock').hidden = true; }
  recalc();
}

/** A278 — the same rounding rule as createInvoice: once, on the total, to the centavo. */
function ivVatOf(net) {
  if (!ivCanVat) return 0;
  const el = document.getElementById('vatRate');
  const rate = el ? flowNum(el.value) : 0;
  return Math.round(net * (rate / 100) * 100) / 100;
}

function recalc() {
  let sales = 0, cogs = 0, revenue = 0, pending = false;
  document.querySelectorAll('#itemRows tr').forEach((tr, i) => {
    const it = ivCurrent.items[i];
    const qty = flowNum(tr.querySelector('.qty').value);
    const price = flowNum(tr.querySelector('.price').value);
    // A282 — a hire line is qty x rate x DURATION. COGS is deliberately NOT spanned: it costs the
    // units issued, and a hire issues nothing at all (kind !== goods books no cost).
    const ls = qty * price * flowLineSpan(it);
    const pv = ivCostLine(i, qty);                        // A427 F2 — a new order: the cost it will be saved at
    const lc = pv ? pv.cost : qty * landedFor(it);
    const u = tr.querySelector('.lineUnit'), src = tr.querySelector('.lineSrc');
    if (u) u.textContent = pv ? (pv.pending ? '…' : flowMoney(pv.unit, 'PHP')) : flowMoney(landedFor(it), 'PHP');
    if (src) src.textContent = pv ? pv.label : (ivCostPv && ivCostPv.failed && ivIsNew(ivCurrent) ? 'estimate (stock average)' : '');
    tr.querySelector('.lineSales').textContent = ls.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (pv && pv.pending) pending = true;                  // A427 F2 — no figure until the cost it will be saved at is known
    tr.querySelector('.lineCOGS').textContent = pv && pv.pending ? '…' : lc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    sales += ls; cogs += lc;
    if (it && String(it.chargeKind || '').trim().toLowerCase() !== 'deposit') revenue += ls;   // A331 — as createInvoice
  });
  ivBillingPanel(revenue);
  const money2 = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const vat = ivVatOf(sales);
  document.getElementById('totalVat').textContent = money2(vat);
  document.getElementById('totalDue').textContent = money2(sales + vat);
  document.getElementById('totalSales').textContent = sales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  document.getElementById('totalCOGS').textContent = pending ? '…' : cogs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  document.getElementById('grossProfit').textContent = pending ? '…' : (sales - cogs).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (typeof ivCostRefresh === 'function') ivCostRefresh();   // A427 F2 — ask again when a quantity changed
  if (typeof ivNoDrCheck === 'function') ivNoDrCheck();       // A430 — "No delivery receipt": goods not received stay off
}

const IV_COST_SRC = { order: 'this order’s receiving', stock: 'stock on the shelf', mixed: 'this order’s receiving and the shelf',
  estimate: 'estimate from the PO, until received', notStock: 'not a stock item', askItem: 'item to be picked on save', none: '' };
/** Line i of a new-way order as the preview gives it: { cost, unit, label, pending } — or null for an old-way order
 *  (or a backend before 206), which is saved at the average the screen already shows. */
function ivCostLine(i, qty) {
  if (!ivIsNew(ivCurrent) || !ivCostPv || ivCostPv.failed || ivCostPv.soNo !== ivCurrent.soNo) return null;
  if (ivCostPv.waiting) return { cost: qty * landedFor(ivCurrent.items[i]), unit: 0, label: '', pending: true };   // the first answer is on its way
  const local = typeof ivCostLocal === 'function' ? ivCostLocal() : null;   // A428 — FlowAPI 207: worked out here, at once
  if (local && local[i]) return { cost: flowNum(local[i].cost), unit: flowNum(local[i].unit), label: IV_COST_SRC[local[i].source] || '', pending: false };
  const l = (ivCostPv.lines || [])[i];
  if (!l) return null;
  if (Math.abs(flowNum(l.qty) - qty) > 1e-9) return { cost: qty * flowNum(l.unit), unit: flowNum(l.unit), label: '', pending: true };
  return { cost: flowNum(l.cost), unit: flowNum(l.unit), label: IV_COST_SRC[l.source] || '', pending: false };
}

function collectItems() {
  const items = [];
  document.querySelectorAll('#itemRows tr').forEach((tr, i) => {
    const src = ivCurrent.items[i];
    /* A343 — a line left at 0 was not delivered on this invoice, so it is not on it. Sending it made
       Rojan's invoice 126 of 20 Oct 2026 a ₱0 invoice (both lines 0), and a part delivery carried its
       undelivered lines as ₱0 rows. */
    if (!(flowNum(tr.querySelector('.qty').value) > 0)) return;
    items.push({ itemId: src.itemId || '', itemNo: src.itemNo, itemName: src.itemName,
      qty: flowNum(tr.querySelector('.qty').value), price: flowNum(tr.querySelector('.price').value),
      /* A282 — THE HIRE SHAPE, carried from the sales order and never rebuilt. Dropping it here
         cost real money in three ways at once: `chargeKind` is what tells createInvoice a REFUNDABLE
         DEPOSIT is a liability rather than revenue, and what stops a rental line deducting the tool
         from stock and booking COGS against a tool that is coming back; `duration` is the span the
         line amount is multiplied by, so a seven-day hire billed at one day. None of the three is
         editable on this form — the terms belong to the quotation — so they pass straight through. */
      chargeKind: src.chargeKind || '', rateBasis: src.rateBasis || '', duration: src.duration || '' });
  });
  return items;
}

async function saveInvoice() {
  if (!ivCurrent) { flowMsg('formMsg', 'Select a sales order first.', false); return; }
  const items = collectItems();
  const customer = document.getElementById('customer').value.trim();
  if (!customer) { flowMsg('formMsg', 'Customer is required.', false); return; }
  if (!items.length) { flowMsg('formMsg', 'Enter the quantity delivered on at least one line. Lines left at 0 are not invoiced.', false); return; }
  // A343 — never a ₱0 invoice: a receivable of nothing that still takes the number
  const ivNet = items.reduce((t, it) => t + flowNum(it.qty) * flowNum(it.price) * flowLineSpan(it), 0);
  if (!(ivNet > 0)) { flowMsg('formMsg', 'This invoice comes to ₱0.00. Check the quantities and prices before issuing it.', false); return; }
  /* A430 — a new-way order: held here, before anything is asked (deliveries still reading, no choice made, goods not
     received on "No delivery receipt"); the server refuses the same. */
  const hold0 = ivIsNew(ivCurrent) && typeof ivDrHoldWhy === 'function' ? ivDrHoldWhy() : '';
  if (hold0) { flowMsg('formMsg', hold0, false); return; }
  /* A145: warn before issuing lines with no landed cost — they book COGS 0 (100% gross profit). An old-way order only
     (A430): a new-way order's cost column already says where each cost comes from, and goods not received are refused. */
  const noCostLines = ivIsNew(ivCurrent) ? 0 : items.filter(it => flowNum(it.qty) > 0 && !(landedFor(it) > 0)).length;
  if (noCostLines > 0 &&
      !await flowConfirm(`${noCostLines} item(s) have no landed cost — their COGS will be ₱0 (full gross profit). This usually means the goods aren't received yet.`, { title: 'Issue the invoice anyway?', ok: 'Issue it' })) {
    return;
  }
  const btn = document.getElementById('saveBtn');
  const payload = {
    soNo: ivCurrent.soNo, customer, date: document.getElementById('date').value,
    invNo: document.getElementById('invNo').value.trim(),
    createdBy: ivSession.name, items: JSON.stringify(items),
    clientRef: flowClientRef()                              // idempotent create (safe retry)
  };
  // A278 — omitted entirely against an older backend, where it would be an unread parameter.
  if (ivCanVat) payload.vatRate = flowNum(document.getElementById('vatRate').value);
  if (ivCanVat) {                                          // A320 — the books need the kind of 0%
    payload.vatType = document.getElementById('vatType').value;
    const zr = document.getElementById('zeroRatingRef').value.trim();
    if (payload.vatType === 'VAT-0' && zr) payload.zeroRatingRef = zr;
  }
  if (ivIsNew(ivCurrent) && ivDrNo) payload.drNo = ivDrNo;   // A426 — the delivery this invoice bills
  /* A429 — never before the deliveries are in and one choice is made (the button is held too: ivDrGate) */
  const hold = typeof ivDrHoldWhy === 'function' ? ivDrHoldWhy() : '';
  if (hold) { flowMsg('formMsg', hold, false); return; }
  /* A429 — a question the page can see coming (the date, a delivery already billed) is asked now, so the first
     trip is the save. The server still checks, and asks again for anything this did not show. */
  const extra = {};
  if (typeof ivPreProblems === 'function' && typeof flowPreAsk === 'function') {
    const pre = await flowPreAsk(ivPreProblems(payload.date));
    if (!pre) { flowMsg('formMsg', 'Invoice not issued.', false); return; }
    Object.assign(extra, pre);
  }
  btn.dataset.saving = '1';
  const busy = typeof flowSaving === 'function' ? flowSaving(btn, { msg: 'formMsg', words: ['Issuing…', 'Still issuing…'] })   // A430 S4 — a slow save says so
    : { trip: p => p, stage() {}, done(l) { btn.disabled = false; btn.textContent = l; } };
  btn.disabled = true;
  try {
    let res = await busy.trip(postFlow('createInvoice', Object.assign({}, payload, extra)));
    /* Each answer goes back with the same payload (same clientRef); the server may ask its questions
       in any order, so answer whichever comes back until it saves, refuses, or the user stops. */
    for (let ask = 0; ask < 6 && !res.success; ask++) {
      if (res.needsConfirm === 'shortStock') {
        // A158: issuing more than is on hand — stock clamps at zero and the shortfall is untracked.
        if (!await flowConfirm(res.message, { title: 'More than is in stock', ok: 'Issue it' })) { flowMsg('formMsg', 'Invoice cancelled — check the stock first.', false); return; }
        extra.confirmShort = true;
      } else if (res.needsConfirm === 'alreadyInvoiced') {
        // A158: the sales order already carries an invoice — a second one bills the customer twice.
        if (!await flowConfirm(res.message, { title: 'This order is already invoiced', ok: 'Invoice again' })) { flowMsg('formMsg', 'Invoice cancelled.', false); return; }
        extra.confirmReinvoice = true;
      } else if (res.needsItem && res.needsItem.length && typeof ipPick === 'function') {
        /* A387 — the server would not guess which stock row a line is, and saved nothing. Ask, then send the
           same invoice again with each line's pick (an item, or "not a stock item"). */
        const picks = await ipPick(res.needsItem, { what: 'invoice', stock: ivInventory });
        if (!picks) { flowMsg('formMsg', 'Invoice not issued: say which stock item each line is.', false); return; }
        payload.items = JSON.stringify(JSON.parse(payload.items).map((it, i) => picks[i] !== undefined ? Object.assign({}, it, { pick: picks[i] }) : it));
      } else if ((ivSg || ivO2c) && res.needsReason) {   // A426: the o2c rules ask too
        // A331 — re-invoicing, billing above the order, the same amount twice, another VAT type: a
        // recorded reason instead of a yes/no.
        const reason = await flowAskReason(res);
        if (!reason) { flowMsg('formMsg', 'Invoice not issued. ' + res.message, false); return; }
        extra.overrideReason = reason; delete extra.overrideRules;   // this answer was to everything the server listed
      } else if (res.missingDocs && res.drNo && ivIsNew(ivCurrent) && ivDrs.some(d => d.drNo === res.drNo && !d.signedOnFile)) {
        // A426 — the delivery's signed receipt is missing: open that delivery's Documents window
        flowMsg('formMsg', res.message + ' Attach it, then issue the invoice again.', false);
        ivDrAttach(res.drNo);
        return;
      } else if (res.missingDocs && !res.drNo && typeof openDocsModal === 'function') {
        /* A429 — an order's own document is missing (the old way's signed receipt, since A195). The tester read
           the refusal and could not find where to attach it: the message now carries the way there. */
        const so = String(res.soNo || payload.soNo);
        flowMsg('formMsg', res.message, false);
        const box = document.getElementById('formMsg'), b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn-sm btn-secondary'; b.style.marginLeft = '.6rem'; b.textContent = 'Attach it';
        b.onclick = () => openDocsModal('Sales Order', so, 'Sales Order ' + so);
        if (box) box.appendChild(b);
        return;
      } else break;
      res = await busy.trip(postFlow('createInvoice', Object.assign({}, payload, extra)));
    }
    if (!res.success) throw new Error(res.message);
    resetForm();                                           // A427 E4 — the reset used to hide the message it followed
    flowMsg('formMsg', `${res.message} (${res.invNo})`, true, /⚠/.test(res.message || '') || res._slow ? { stay: true } : undefined);   // a warning to act on stays (A430: a slow answer too)
    /* A429 — the invoice is saved when the save answers, and the person is told then. The stock list and the
       invoice list are read again behind that, together (they were read one after the other, the button held
       until both were back: 7–8 s more on every invoice). */
    Promise.all([loadInventory(), loadInvoices()]).catch(() => {}).then(() => { if (typeof flowRefreshKpis === 'function') flowRefreshKpis(); });
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally {
    delete btn.dataset.saving;
    busy.done('Issue Invoice & Deduct Inventory');
    if (typeof ivDrGate === 'function') ivDrGate();
  }
}

function resetForm() {
  ivCurrent = null;
  document.getElementById('loadSO').value = '';
  document.getElementById('soNo').value = '';
  document.getElementById('customer').value = '';
  document.getElementById('customer').readOnly = false;
  const ivNote = document.getElementById('ivVatNote'); if (ivNote) ivNote.hidden = true;
  const ivB = document.getElementById('ivBilling'); if (ivB) ivB.hidden = true;
  ivO2cHook(null);   // A426
  const ivn = document.getElementById('invNo'); if (ivn) ivn.value = '';
  document.getElementById('date').value = flowToday();
  document.getElementById('itemRows').innerHTML = '';
  const vr = document.getElementById('vatRate'); if (vr) vr.value = '12';   // A278
  const vt = document.getElementById('vatType'); if (vt) vt.value = 'VAT-12';   // A320
  const zr = document.getElementById('zeroRatingRef'); if (zr) zr.value = '';
  const zb = document.getElementById('zeroRefBlock'); if (zb) zb.hidden = true;
  ['totalSales', 'totalCOGS', 'grossProfit', 'totalVat', 'totalDue']
    .forEach(id => { const el = document.getElementById(id); if (el) el.textContent = '0.00'; });
  document.getElementById('formMsg').style.display = 'none';
}

async function loadInvoices() {
  const c = document.getElementById('listContainer');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const res = await fetchFlow('getInvoices');
    const list = (res && res.data) || [];
    ivLive = list.filter(v => !v.voided);   // A331 — the billing panel's "already invoiced"
    const rcv = ivO2c && typeof ivRcvdCell === 'function';   // A426 — the "Client received" date
    if (rcv && list.length) await ivLoadReceived();
    ivListDraw(list, rcv);
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
  finally { setTimeout(() => flowFitScroll('listContainer'), 0); }   // A268: size the list to the window
}

/* A432 — 4.1: the shared list. Six columns; the rest (VAT, COGS, gross profit, items) is in the detail view a row click
   opens, with the client-received date field there (no field in a row). Docs is the row's action; Edit No and Void are in
   its More menu. This month first; the filter is remembered. */
function ivListDraw(list, rcv) {
  const money = n => flowMoney(n, 'PHP');
  const due = v => v.totalDue != null ? v.totalDue : v.totalSales;
  const rcvText = v => { const d = (typeof ivRcvd !== 'undefined' && ivRcvd[String(v.invNo)]) || ''; return d ? flowEsc(d) : '<span style="color:var(--hx-ink-3);">—</span>'; };
  const cols = [
    { h: 'INV No', v: v => flowEsc(v.invNo) + (v.voided ? ' <span class="flow-badge">Voided</span>' : '') },
    { h: 'Date', v: v => flowDate(v.date) },
    { h: 'Customer', v: v => flowEsc(v.customer) },
    { h: 'SO', v: v => flowSoLink(v.soNo), phone: false },
    { h: 'Total due', v: v => money(due(v)), num: true }
  ];
  if (rcv) cols.push({ h: '<span title="The due date can count from it">Client received</span>', v: rcvText, phone: false });
  hxList('listContainer', {
    key: 'invoices', rows: list, ref: v => v.invNo, date: v => v.date, party: v => v.customer, partyLabel: 'Customer',
    status: v => v.voided ? 'Voided' : 'Live', cols: cols,
    empty: flowEmpty('No invoices yet.', ['New invoice', 'loadSO']),
    title: v => 'Invoice ' + v.invNo,
    detail: v => hxListDL([
      ['Sales order', flowSoLink(v.soNo)], ['Date', flowDate(v.date)], ['Customer', flowEsc(v.customer)],
      ['Net sales', money(v.totalSales)], ['VAT', money(v.vat || 0)], ['Total due', money(due(v))],
      ['COGS', money(v.totalCOGS)], ['Gross profit', money(v.totalSales - v.totalCOGS)],
      ['Items', (v.items || []).map(it => flowEsc((it.qty != null ? it.qty + ' × ' : '') + (it.itemName || it.itemNo || ''))).join('<br>') || String((v.items || []).length)],
      rcv ? ['Client received', ivRcvdCell(v)] : null,
      v.voided ? ['Status', 'Voided'] : null
    ]),
    main: v => ({ label: 'Docs', run: () => openDocsModal('Invoice', String(v.invNo)) }),
    more: v => [
      ivCanRename ? { label: 'Edit No', run: () => renameInvoiceAction(String(v.invNo)) } : null,
      ivCanVoid && !v.voided ? { label: 'Void', danger: true, run: () => voidInvoiceAction(String(v.invNo)) } : null
    ]
  });
}

/* A252 — put the business's own invoice number on the record. The number is a key, not a label:
   the receivable, the collections against it, the line items, any commission claim, the filed
   documents and the GL entry all point at the string. The server re-keys them together, refuses a
   number already in use (case-insensitively) and refuses outright while a commission claim is in
   flight — so this asks, then reports exactly what moved. */
async function renameInvoiceAction(invNo) {
  const next = await flowPrompt(`Currently: ${invNo}\n\n`
    + 'Everything that points at this invoice moves with it: the receivable, its collections, the '
    + 'line items, filed documents and the journal entry.', { title: 'Invoice number for this record', value: invNo, ok: 'Rename', required: 'An invoice number is required.' });
  if (next === null) return;
  const newInvNo = String(next).trim();
  if (!newInvNo) { alert('An invoice number is required.'); return; }
  if (newInvNo === String(invNo)) return;
  try {
    let res = await postFlow('renameInvoice', { invNo, newInvNo });
    /* Documents filed against the invoice get their own confirm from the server, so the person
       renaming is told what follows the number before it moves. */
    if (res && !res.success && res.needsConfirm === 'renameDocs') {
      if (!await flowConfirm(res.message, { title: 'Rename its documents too', ok: 'Rename' })) return;
      res = await postFlow('renameInvoice', { invNo, newInvNo, confirmDocs: 'true' });
    }
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not rename this invoice.');
    alert(res.message);
    await loadInvoices(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { alert(e.message); }
}

/* A158 — reverse an invoice issued in error. Refused once anything has been collected against it,
   because that payment has to be dealt with first. Puts the stock back, removes the receivable it
   raised and clears its journal, so the sale stops counting in revenue and COGS. */
async function voidInvoiceAction(invNo) {
  const reason = await flowPrompt('Stock is restored, the receivable is removed and the journal is cleared. The invoice is kept, marked voided.',
    { title: `Void invoice ${invNo}?`, ok: 'Void', danger: true, placeholder: 'Reason (required)', required: 'A reason is required to void an invoice.' });
  if (reason === null) return;
  if (!reason.trim()) { alert('A reason is required to void an invoice.'); return; }
  try {
    let res = await postFlow('voidInvoice', { invNo, reason: reason.trim() });
    /* A387 — an older line the server cannot place back in stock by itself: say which item it came out of. */
    if (res && !res.success && res.needsItem && res.needsItem.length && typeof ipPick === 'function') {
      const picks = await ipPick(res.needsItem, { what: 'invoice void', stock: ivInventory });
      if (!picks) return;
      const lineItems = {};
      res.needsItem.forEach(n => { if (picks[n.index] !== undefined) lineItems[n.line] = picks[n.index]; });
      res = await postFlow('voidInvoice', { invNo, reason: reason.trim(), lineItems: JSON.stringify(lineItems) });
    }
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not void this invoice.');
    alert(res.message);
    await loadInventory();
    await loadInvoices(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { alert(e.message); }
}

// A268 — keep the locked list sized when the window changes.
window.addEventListener('resize', hxRaf(() => flowFitScroll('listContainer')));   // A304: one measure per frame

/* ── A278 · repairing receivables raised before output VAT ───────────────────────────────────────
   Preview first, always. The server IMPUTES the rate — those invoices never recorded one — so the
   assumption is shown per row and the apply step names the invoices explicitly rather than offering
   a "fix everything" button on a money ledger. */
let vrRows = [];

function vatRepairVisible() {
  const card = document.getElementById('vatRepairCard');
  if (!card) return;
  const mayFix = ivSession && ['admin', 'accounting', 'director'].indexOf(String(ivSession.role)) !== -1;
  if (ivCanVat && mayFix && !ivViewer) card.style.display = '';
}

async function vatRepairPreview() {
  const btn = document.getElementById('vrPreviewBtn'), body = document.getElementById('vrBody');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const rate = flowNum(document.getElementById('vrRate').value);
    const res = await fetchFlow('previewInvoiceVatRepair', { rate }, { fresh: true });
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not read the receivables.');
    vrRows = res.rows || [];
    if (!vrRows.length) {
      body.innerHTML = `<div style="font-size:0.85rem;color:var(--hx-ink-3);">Nothing to repair — no receivable matches an invoice that was booked net of VAT.${
        (res.skipped || []).length ? ` (${res.skipped.length} row(s) are out of scope.)` : ''}</div>`;
      return;
    }
    const cat = { unpaid: 'Unpaid', overCollected: 'Over-collected', partial: 'Part-paid' };
    body.innerHTML = `
      <div style="font-size:0.82rem;color:var(--hx-warn);font-weight:600;margin-bottom:.5rem;">${flowEsc(res.message)}</div>
      <div style="overflow-x:auto;"><table class="flow-table">
        <thead><tr><th style="width:2rem;"><input type="checkbox" id="vrAll" onclick="vrToggleAll(this)"></th>
          <th>Invoice</th><th>Customer</th><th>Date</th><th>State</th>
          <th class="num">Receivable now</th><th class="num">+ VAT (imputed)</th><th class="num">After</th><th class="num">Outstanding after</th></tr></thead>
        <tbody>${vrRows.map((r, i) => `<tr${r.ambiguous ? ' style="background:var(--hx-warn-soft);"' : ''}>
          <td><input type="checkbox" class="vr-pick" data-i="${i}"></td>
          <td>${flowEsc(r.invNo)}${r.ambiguous ? ` <span class="lv-warn" title="${flowEsc(r.ambiguousWhy.join('; '))}">⚠</span>` : ''}</td>
          <td>${flowEsc(r.customer)}</td><td>${flowEsc(String(r.date).slice(0, 10))}</td>
          <td>${flowEsc(cat[r.category] || r.category)}</td>
          <td class="num">${flowMoney(r.amountNow, 'PHP')}</td>
          <td class="num">${flowMoney(r.imputedVat, 'PHP')} <span style="color:var(--hx-ink-3);">@${r.imputedRate}%</span></td>
          <td class="num">${flowMoney(r.amountAfter, 'PHP')}</td>
          <td class="num">${flowMoney(r.outstandingAfter, 'PHP')}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="flow-actions" style="margin-top:.6rem;">
        <button type="button" class="btn btn-sm btn-primary primary" id="vrApplyBtn" onclick="vatRepairApply()">Repair the ticked invoices</button>
        <span style="font-size:0.78rem;color:var(--hx-ink-3);">Rows shaded amber need confirming — the sales order carries more than one live invoice, or the invoice more than one receivable.</span>
      </div>`;
  } catch (e) { flowMsg('vrMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Preview'; }
}

function vrToggleAll(cb) {
  document.querySelectorAll('.vr-pick').forEach(x => { x.checked = cb.checked; });
}

async function vatRepairApply() {
  const picked = Array.from(document.querySelectorAll('.vr-pick:checked')).map(x => vrRows[Number(x.getAttribute('data-i'))]);
  if (!picked.length) { flowMsg('vrMsg', 'Tick the invoices to repair.', false); return; }
  const amb = picked.filter(r => r.ambiguous);
  const total = picked.reduce((s, r) => s + flowNum(r.imputedVat), 0);
  if (!await flowConfirm(`Repair ${picked.length} invoice(s)?\n\nTheir receivables rise by ${flowMoney(total, 'PHP')} in total, the VAT is stamped on each invoice, and each journal entry is corrected.\n\nThis IMPUTES the rate — these invoices never recorded one.${
      amb.length ? `\n\n${amb.length} of them need confirming: ${amb.map(r => r.invNo).join(', ')}.` : ''}`)) return;
  const btn = document.getElementById('vrApplyBtn');
  btn.disabled = true; btn.textContent = 'Repairing…';
  try {
    const res = await postFlow('applyInvoiceVatRepair', {
      invNos: JSON.stringify(picked.map(r => r.invNo)),
      rate: flowNum(document.getElementById('vrRate').value),
      confirmAmbiguous: amb.length > 0
    });
    if (!res || !res.success) throw new Error((res && res.message) || 'The repair failed.');
    flowMsg('vrMsg', res.message, true);
    await vatRepairPreview();
    await loadInvoices(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { flowMsg('vrMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Repair the ticked invoices'; }
}
