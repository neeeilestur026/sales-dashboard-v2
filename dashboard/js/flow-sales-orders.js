/* flow-sales-orders.js — sales orders that load from a quotation */
let soQuotations = [];
let soList = [];
let soCds = {};        // soNo → SOCostDetails record (for the COGS column + Costs editor prefill)
let soHasPO = {};      // A145: soNo → true when a purchase order references it (no-PO nudge)
/* A266 — the Status column is the manual Open/Delivered field and says nothing about the money:
   105 of 108 orders read "Delivered" while 29 of them were never collected. These three ledgers
   drive a second, derived Process column so the chain state is visible without opening anything. */
let soInvBy = {};      // soNo → live (non-voided) invoices
let soArBy = {};       // soNo → AR rows
let soColBy = {};      // soNo → collections
let soSession = null;
let soOrigNo = '';     // A220: the number the open record had when it was loaded, so an edited SO No
                       // is recognised as a RENAME and routed to renameSalesOrder, not to an update.
let soViewer = false;  // A231: management looks, does not touch
/* A331 — FlowAPI 169: every order carries a VAT type (12% VAT, zero-rated or exempt), its amounts are
   before VAT, and the customer comes from the Clients list. Until 169 is pasted none of this shows. */
let soSg = false;
let soClients = [];    // [{ customer, vatType, zeroRatingRef }] — for the suggestions and the VAT default
let soVatAuto = '';    // the VAT type last filled in from the client, so a later client change may replace it
let soZeroAuto = '';
let soOrigCustomer = '';   // the customer of the order being edited: keeping it asks no reason (updateSalesOrder)   // likewise the zero-rating reference: one client's certificate never stays on another's order
/* A426 — the new way of recording an order (FlowAPI 205). Its screens live in js/flow-o2c-orders.js, fetched only
   once getSalesOrders says the switch is on; off (or if the file cannot load) this page is exactly as before. */
let soO2c = false;
const soIsNew = s => soO2c && !!s && s.orderWay === 'new';
function soO2cLoad() {
  if (typeof o2cWayTag === 'function') return Promise.resolve(true);
  return new Promise(done => {
    const sc = document.createElement('script');
    sc.src = 'js/flow-o2c-orders.js';
    sc.onload = () => done(typeof o2cWayTag === 'function');
    sc.onerror = () => done(false);
    (document.head || document.body).appendChild(sc);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  soSession = requireFlowOperations();                  // A231 — management admitted as a viewer
  if (!soSession) return;
  soViewer = isFlowViewerRole(soSession);
  flowSetViewerOnly(soViewer);
  /* The form is also the EDIT surface — editSO fills it — so hiding it closes creation, editing and
     the A220 rename in one move, which is why the row's Edit button goes with it rather than being
     left to open a card that is not on the page. */
  if (soViewer) { const fc = document.getElementById('formCard'); if (fc) fc.style.display = 'none'; }
  renderNavbar('flow-sales-orders');
  renderFlowNav('flow-sales-orders.html');
  document.getElementById('date').value = flowToday();
  try { soSg = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(169) : false; }
  catch (e) { soSg = false; }
  if (soSg) soVatInit();
  await loadQuotationOptions();
  addRow();
  await loadSOs();
  /* A432 — ?so= from any list's sales order number (flowSoLink): that order's window, its order sheet, opens */
  flowOrderLink(so => { if (!soList.some(x => String(x.soNo) === so)) return 'Sales order ' + so + ' is not on this list.'; soViewItems(so); return ''; }, 'formMsg');
  flowKeepFresh(loadSOs);
  setTimeout(soInvLoad, 1500);                             // A428 — the item list for the lines, after the page draws                                  // A428 — read again on coming back after a minute
});

/* A331 — the VAT picker, the client suggestions, and the default from the client's record. */
async function soVatInit() {
  const vb = document.getElementById('soVatBlock'); if (vb) vb.hidden = false;
  const vl = document.getElementById('soVatLine'); if (vl) vl.hidden = false;
  const gl = document.getElementById('grandTotalLbl'); if (gl) gl.textContent = 'Before VAT:';
  const cust = document.getElementById('customer');
  cust.setAttribute('list', 'soClientList');
  cust.addEventListener('change', soVatFromClient);
  try {
    const r = await fetchFlow('getClients');
    soClients = ((r && r.data) || []).filter(c => c && c.customer);
  } catch (e) { soClients = []; }
  const dl = document.getElementById('soClientList');
  // A432 — a spelling merged into another client is not offered: the list names each client once
  if (dl) dl.innerHTML = soClients.filter(c => !c.mergedInto).map(c => `<option value="${flowEsc(c.customer)}"></option>`).join('');
}
/* The client record a typed name belongs to — matched the way the server's _sgClientRow does: the exact
   name first, then the canonical key (crCanonKey, client-rollup.js — the faithful port of _canonKey), so
   "JGC Philippines, Inc." finds "JGC PHILIPPINES INC." here exactly as it does when the order is saved.
   (The server also reads the ClientAliases sheet; the browser has no copy of it.) */
function soClientOf(name) {
  const raw = String(name || '').trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const exact = soClients.find(c => String(c.customer).trim().toLowerCase() === low);
  if (exact && exact.mergedInto) {   // A432 — a merged spelling reads as its client, as the server reads it
    const m = soClients.find(c => String(c.customer).trim().toLowerCase() === String(exact.mergedInto).trim().toLowerCase());
    if (m) return m;
  }
  if (exact || typeof crCanonKey !== 'function') return exact || null;
  const k = crCanonKey(raw);
  return (k && soClients.find(c => crCanonKey(c.customer) === k)) || null;
}
function soVatFromClient() {
  if (!soSg) return;
  const sel = document.getElementById('soVatType'), c = soClientOf(document.getElementById('customer').value);
  // Replace only what this function filled in itself (or nothing at all) — never a choice someone made.
  // A client with no default clears what the previous client put there.
  const zr = document.getElementById('soZeroRef');
  const auto = !sel.value || sel.value === soVatAuto;
  if (auto) { sel.value = (c && c.vatType) || ''; soVatAuto = sel.value; }
  if (zr && (!zr.value || zr.value === soZeroAuto)) {
    zr.value = sel.value === 'VAT-0' && c ? (c.zeroRatingRef || '') : '';
    soZeroAuto = zr.value;
  }
  soVatChanged();
}
const SO_VAT_WORDS = { 'VAT-12': '12% VAT', 'VAT-0': 'zero-rated', 'VAT-EX': 'VAT-exempt' };
/* Where the VAT type came from, said once the picker has settled. */
function soVatNote() {
  const note = document.getElementById('soVatNote');
  if (!note) return;
  const name = document.getElementById('customer').value.trim(), t = document.getElementById('soVatType').value;
  const c = soClientOf(name);
  if (!name) { note.textContent = t ? '' : 'Choose the VAT type. The amounts below are before VAT.'; return; }
  if (!c) {
    const kept = document.getElementById('soNo').value && name.toLowerCase() === soOrigCustomer.toLowerCase();
    note.textContent = kept ? 'Not on the Clients list. Add the client so its orders get its VAT and EWT defaults.'
                            : 'Not on the Clients list. Saving will ask for the reason; adding the client first is better.';
    return;
  }
  const as = String(c.customer).trim().toLowerCase() !== name.toLowerCase() ? 'On the Clients list as \u201c' + c.customer + '\u201d. ' : '';
  /* A432 — the rest of what the order takes from the client record, said once, so nobody types it again */
  const ewtW = { auto: '1% goods / 2% services', '1': '1%', '2': '2%', none: 'none' }[String(c.ewtRate || '')] || '';
  const more = [c.paymentTerms ? 'Terms ' + c.paymentTerms : 'No terms on record', ewtW ? 'EWT ' + ewtW : 'EWT not set'].join(' \u00b7 ') + '. ';
  note.textContent = as + (
      !t ? (c.vatType ? 'The client record says ' + SO_VAT_WORDS[c.vatType] + '. Choose the type for this order.'
                      : 'This client has no VAT type on record yet. Choose one; it is kept on this order.')
    : !c.vatType ? 'Kept on this order. The client record has no VAT type yet.'
    : t !== c.vatType ? 'The client record says ' + SO_VAT_WORDS[c.vatType] + '; this order is ' + SO_VAT_WORDS[t] + '.'
    : 'Default from the client record.') + ' ' + more;
}
function soVatChanged() {
  const t = document.getElementById('soVatType').value;
  const zb = document.getElementById('soZeroBlock'); if (zb) zb.hidden = t !== 'VAT-0';
  soVatNote();
  recalc();
}

async function loadQuotationOptions() {
  try {
    const r = await fetchFlow('getQuotations');
    soQuotations = (r && r.data) || [];
  } catch (e) { soQuotations = []; }
  // A145: only a quotation that cleared approval (Approved/Sent) should become a sales order —
  // loading a Draft/Pending/Rejected quote would bypass the entire approval workflow.
  const ready = soQuotations.filter(q => { const s = String(q.status || ''); return s === 'Approved' || s === 'Sent'; });
  document.getElementById('loadQuotation').innerHTML =
    '<option value="">— select an approved quotation —</option>' + ready.map(q =>
      // A182: the NET value. This label showed the pre-discount total, so 2026-393-KIM-THPAL-CEJN
      // HOSES read ₱370,982.88 for a quotation actually worth ₱352,433.74 — which is why it could
      // not be found here.
      `<option value="${flowEsc(q.quotationNo)}">${flowEsc(q.quotationNo)} — ${flowEsc(q.customer)} · ${flowEsc(q.status)} (${flowMoney(flowQuotationNet(q), 'PHP')})${flowQuotationDiscountTag(q)}</option>`).join('');
}

/* A205 — when the source quotation carries alternatives, ASK which one the client accepted before
   building the order. The document offered a choice; the sales order records a decision, and the
   system cannot infer which was taken. Defaults to the recommended option (what the stored total was
   built from) so the common case is one click. */
let soChosenOption = '';

function soOptionPickerHtml(q) {
  const g = (typeof flowQuotationOptions === 'function') ? flowQuotationOptions(q) : { hasOptions: false };
  if (!g.hasOptions) return '';
  const rows = g.order.map(k => {
    const net = flowQuotationNetForOption(q, k);
    const on = k === (soChosenOption || g.recommended);
    return `<label style="display:flex;align-items:center;gap:.5rem;padding:.35rem .5rem;border-radius:8px;
              ${on ? 'background:var(--hx-navy-soft);' : ''}cursor:pointer;">
        <input type="radio" name="soOpt" value="${flowEsc(k)}"${on ? ' checked' : ''}
               onchange="soPickOption(this.value)">
        <span><strong>Option ${flowEsc(k)}</strong>${k === g.recommended ? ' · recommended' : ''}</span>
        <span style="margin-left:auto;font-variant-numeric:tabular-nums;">${flowMoney(net, 'PHP')}</span>
      </label>`;
  }).join('');
  return `<div id="soOptWrap" style="margin:.5rem 0;padding:.6rem .7rem;border:1px solid var(--hx-red-line);
            border-radius:10px;background:var(--hx-red-soft);">
      <div style="font-weight:700;color:var(--hx-red);font-size:.82rem;margin-bottom:.35rem;">
        This quotation offered alternatives — which did the client accept?</div>
      ${rows}
      <div style="font-size:.74rem;color:var(--hx-ink-3);margin-top:.3rem;">
        Only the base items plus the option you pick are carried into this sales order.</div>
    </div>`;
}

function soPickOption(k) {
  soChosenOption = String(k || '').trim();
  const no = document.getElementById('loadQuotation').value;
  const q = soQuotations.find(x => x.quotationNo === no);
  if (q) soApplyQuotation(q);
}

function loadFromQuotation() {
  const no = document.getElementById('loadQuotation').value;
  const q = soQuotations.find(x => x.quotationNo === no);
  if (!q) return;
  soChosenOption = '';                       // a fresh quotation clears any previous pick
  soApplyQuotation(q);
}

function soApplyQuotation(q) {
  document.getElementById('quotationNo').value = q.quotationNo;
  document.getElementById('customer').value = q.customer;
  if (soSg) soVatFromClient();   // A331 — the client's VAT default follows the quotation's customer
  document.getElementById('itemRows').innerHTML = '';
  /* A182: load the quotation's DISCOUNTED prices. This used to copy it.price verbatim and ignore
     discountPct entirely, so converting 2026-393-KIM-THPAL-CEJN HOSES (5%) would have created a
     sales order at ₱370,982.88 instead of ₱352,433.74 — overstating revenue, and profit with it,
     by ₱18,549.14. The sales order deliberately has no discount field of its own (a percentage
     stored beside already-discounted prices invites double-application), so the prices carry it. */
  const netItems = flowQuotationNetItems(q, soChosenOption);   // A205: base + the accepted option only
  netItems.forEach(it => addRow({ itemNo: it.itemNo, itemName: it.itemName, qty: it.qty, price: it.price, itemId: it.itemId }));
  if (!netItems.length) addRow();
  recalc();
  soShowOptionPicker(q);
  soShowDiscountNotice(q);
}

function soShowOptionPicker(q) {
  let el = document.getElementById('soOptHost');
  if (!el) {
    const anchor = document.getElementById('soDiscountNote');
    if (!anchor || !anchor.parentNode) return;
    el = document.createElement('div');
    el.id = 'soOptHost';
    anchor.parentNode.insertBefore(el, anchor);
  }
  el.innerHTML = soOptionPickerHtml(q);
}

/* A205 — the value of what is actually being ordered: base + the chosen option, discounted. Quoting
   the whole document's total here would reassure the user against a number the order does not match
   whenever alternatives are involved. */
function soQuotedNet(q) {
  const g = (typeof flowQuotationOptions === 'function') ? flowQuotationOptions(q) : { hasOptions: false };
  if (!g.hasOptions) return flowQuotationNet(q);
  return flowQuotationNetForOption(q, soChosenOption || g.recommended);
}

/** Say so when the loaded prices are not the quotation's printed unit prices — a silent price change
 *  on a money form is worse than a loud one. */
function soShowDiscountNotice(q) {
  const el = document.getElementById('soDiscountNote');
  if (!el) return;
  const pct = flowQuotationDiscountPct(q);
  if (!pct) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = '';
  el.innerHTML = `ℹ Unit prices include this quotation's <strong>${pct}%</strong> discount, so the total ` +
    `matches the quotation at <strong>${flowMoney(soQuotedNet(q), 'PHP')}</strong> ` +
    `(before discount ${flowMoney(soQuotedNet(q) / (1 - pct / 100), 'PHP')}). Do not deduct the discount again.`;
}

function addRow(item) {
  const tb = document.getElementById('itemRows');
  const tr = document.createElement('tr');
  if (item && item.itemId) tr.dataset.itemId = item.itemId;   // A159: carry the identity from the quotation
  /* A282 — THE HIRE SHAPE RIDES THE ROW. This form has four editable cells and the hire's three
     fields are none of them, so before this collectItems() rebuilt every line without them: an SO
     raised from a rental quotation lost its Charge Kind, Rate Basis and Duration the first time
     anyone saved it, and the total silently collapsed to qty x rate — one day's hire. They are not
     editable here on purpose (the terms of the hire are the quotation's business), so the dataset
     is exactly the right place for them: carried through untouched, read by the total below. */
  if (item) {
    if (item.chargeKind) tr.dataset.chargeKind = item.chargeKind;
    if (item.rateBasis) tr.dataset.rateBasis = item.rateBasis;
    if (flowNum(item.duration) > 0) tr.dataset.duration = flowNum(item.duration);
  }
  tr.innerHTML = `
    <td><input type="text" class="itemNo" list="soInvList" value="${item ? flowEsc(item.itemNo) : ''}" placeholder="Item No" style="width:38%;display:inline-block;" onfocus="soInvLoad()" oninput="soFillItem(this)">
        <input type="text" class="itemName" list="soInvList" value="${item ? flowEsc(item.itemName) : ''}" placeholder="Description, or pick from stock" style="width:60%;display:inline-block;" onfocus="soInvLoad()" oninput="soDescPick(this)" onblur="soLineMark(this)"></td>
    <td class="num"><input type="number" step="any" min="0" class="qty" value="${item ? flowNum(item.qty) : 0}" oninput="recalc()"></td>
    <td class="num"><input type="number" step="any" min="0" class="price" value="${item ? flowNum(item.price) : 0}" oninput="recalc()"></td>
    <td class="num lineTotal">0.00</td>
    <td><button type="button" class="link-btn del-btn" onclick="this.closest('tr').remove();recalc();">✕</button></td>`;
  tb.appendChild(tr);
  recalc();
}

function recalc() {
  let total = 0;
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const qty = flowNum(tr.querySelector('.qty').value);
    const price = flowNum(tr.querySelector('.price').value);
    // A282 — a hire line is qty x rate x DURATION. The basis and span ride the row's dataset (see
    // addRow); a supply line has neither, so the span is 1 and this is qty x price as before.
    const lt = qty * price * flowLineSpan(tr.dataset);
    tr.querySelector('.lineTotal').textContent = lt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    total += lt;
  });
  document.getElementById('grandTotal').textContent = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (soSg) {   // A331 — the order is before VAT; show what the client will be billed
    const t = (document.getElementById('soVatType') || {}).value || '';
    const vat = t === 'VAT-12' ? Math.round(total * 0.12 * 100) / 100 : 0;
    const vl = document.getElementById('soVatLine');
    if (vl) vl.textContent = !t ? 'VAT: choose the VAT type'
      : `VAT ${t === 'VAT-12' ? '12%' : t === 'VAT-0' ? '0% (zero-rated)' : 'exempt'}: ${flowMoney(vat, 'PHP')} · Total with VAT: ${flowMoney(total + vat, 'PHP')}`;
  }
}

function collectItems() {
  const items = [];
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const itemNo = tr.querySelector('.itemNo').value.trim();
    const itemName = tr.querySelector('.itemName').value.trim();
    const qty = flowNum(tr.querySelector('.qty').value);
    const price = flowNum(tr.querySelector('.price').value);
    // A145: keep any line that carries a description or a quantity — DON'T silently drop a real line
    // just because its item code is blank (that undershot the SO total vs the quotation). Blank code
    // falls back to the shared 'N/A' key, consistent with the rest of the flow.
    if (!itemNo && !itemName && !(qty > 0)) return;   // skip only fully-empty rows
    items.push({ itemId: tr.dataset.itemId || '', itemNo: itemNo || 'N/A', itemName: itemName || itemNo, qty, price,
                 // A282 — carried through, never rebuilt. See addRow.
                 chargeKind: tr.dataset.chargeKind || '', rateBasis: tr.dataset.rateBasis || '',
                 duration: tr.dataset.duration || '' });
  });
  return items;
}

function soVal(id) { const e = document.getElementById(id); return e ? (e.value || '').trim() : ''; }

/** A429 — what saving this order will be asked, in the server's own words (FlowAPI 208 _o2cSoAsks). `was`: the order
 *  as the list holds it when this is an edit. → { refuse, confirms: [{ flag, title, ok, message }] } */
const SO_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SO_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A430 — '2026-11-15' → '15 Nov 2026' and 'November 2026', as FlowAPI _o2cDayWords / _o2cMonthWords say them. */
const soDayWords = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + ' ' + SO_MON[+m[2] - 1] + ' ' + m[1] : String(d || ''); };
const soMonthWords = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})/); return m ? SO_MONTH[+m[2] - 1] + ' ' + m[1] : String(d || ''); };
function soO2cAsks(items, date, was, today) {
  const out = { refuse: '', confirms: [] };
  const label = (it, i) => { const n = String((it && (it.itemName || it.itemNo)) || '').trim(); return 'line ' + (i + 1) + (n && n !== 'N/A' ? ' (' + n.slice(0, 40) + ')' : ''); };
  const zeroQ = [], zeroP = [];
  (items || []).forEach((it, i) => { if (!(flowNum(it.qty) > 0)) zeroQ.push(label(it, i)); else if (!(flowNum(it.price) > 0)) zeroP.push(label(it, i)); });
  const hadZero = !!was && (was.items || []).some(it => !(flowNum(it.qty) > 0));
  if (zeroQ.length && !hadZero) { out.refuse = 'Enter a quantity above 0 on ' + zeroQ.join(', ') + ', or remove the line.'; return out; }
  if (!was && zeroP.length) out.confirms.push({ flag: 'confirmZeroPrice', title: zeroP.length === 1 ? 'A line has no price' : 'Lines have no price', ok: 'Save as free of charge',
    message: zeroP.join(', ').replace(/^l/, 'L') + (zeroP.length === 1 ? ' has' : ' have') + ' no price (₱0.00). Save ' + (zeroP.length === 1 ? 'it' : 'them') + ' as free of charge?' });
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : '';
  const now = today || flowToday();
  if (day && !(was && String(was.date || '').slice(0, 10) === day)) {
    if (day > now) out.confirms.push({ flag: 'confirmSoDate', title: 'The order is dated after today', ok: 'Save with this date',
      message: 'This order is dated ' + soDayWords(day) + ', after today. Deliveries, invoices and payments dated before it will each ask for a reason. Save it with this date?' });
    /* A430 — by the month, as reports count (the 31-day rule let 15 Nov through on 14 Dec) */
    else if (day.slice(0, 7) < now.slice(0, 7)) out.confirms.push({ flag: 'confirmSoDate', title: 'The order is dated in an earlier month', ok: 'Save with this date',
      message: 'This order is dated ' + soDayWords(day) + ', in a month before this one. It will count in ' + soMonthWords(day) + '’s order reports. Save it with this date? ' +
               'If only the client’s PO is dated then, keep today’s date here and put that day in Client PO date.' });
  }
  return out;
}

/* A186 — how late their PO reached us, in whole days. Null when either date is missing, so the
   caller shows nothing rather than a confident "0 days". */
function soReceiptGap(clientPoDate, poReceivedDate) {
  const a = flowDate(clientPoDate), b = flowDate(poReceivedDate);
  if (!a || !b) return null;
  const ms = Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00');
  return isNaN(ms) ? null : Math.round(ms / 86400000);
}

/* A186 — stamp the client's PO RECEIVED and file both copies.

   Order matters: the ORIGINAL is filed first. If the stamped upload then fails, the customer's
   document is already safely on the record — the reverse order risks losing the only copy we were
   sent. The received date is required here rather than defaulted, because a stamp carrying an
   invented date is worse than no stamp at all. */
async function soAttachClientPo() {
  const btn = document.getElementById('clientPoBtn');
  const input = document.getElementById('clientPoFile');
  const file = input && input.files && input.files[0];
  const soNo = document.getElementById('soNo').value || soVal('soNoInput');
  const received = soVal('poReceivedDate');

  if (!soNo) { flowMsg('clientPoMsg', 'Enter the SO No first — the document is filed against it.', false); return; }
  if (!file) { flowMsg('clientPoMsg', 'Choose the client\'s PO file first.', false); return; }
  if (!received) {
    flowMsg('clientPoMsg', 'Pick the date the PO was received before stamping.', false);
    const e = document.getElementById('poReceivedDate'); if (e) e.focus();
    return;
  }
  if (file.size > FLOW_DOC_MAX_MB * 1024 * 1024) {
    flowMsg('clientPoMsg', `That file is ${(file.size / 1048576).toFixed(1)} MB — the limit is ${FLOW_DOC_MAX_MB} MB.`, false);
    return;
  }

  btn.disabled = true; btn.textContent = 'Stamping...';
  try {
    const fd = new FormData();
    fd.append('pdf', file);
    fd.append('receivedDate', received);
    fd.append('receivedBy', soSession.name || '');
    fd.append('soNumber', soNo);
    fd.append('poNumber', soNo);          // in this system the SO No IS the client's PO number
    const res = await fetch('/flow/stamp-po-received', { method: 'POST', headers: hxAuthHeaders(), body: fd });
    const out = await res.json().catch(() => ({ success: false, message: 'Server did not answer with JSON.' }));
    if (!out.success) throw new Error(out.message || 'The PO could not be stamped.');

    const original = await fileToDataURL(file);
    await postFlow('addDocument', {
      module: 'Sales Order', refNo: soNo, docType: 'Client PO',
      fileName: file.name, fileBase64: String(original).split(',')[1] || '',
      mimeType: file.type || 'application/pdf'
    });
    await postFlow('addDocument', {
      module: 'Sales Order', refNo: soNo, docType: 'Client PO (stamped)',
      fileName: file.name.replace(/\.pdf$/i, '') + '_RECEIVED.pdf',
      fileBase64: out.pdf, mimeType: 'application/pdf'
    });

    const warn = (out.report && out.report.warnings) || [];
    flowMsg('clientPoMsg',
      'Stamped and attached — their original is filed unchanged alongside it.' +
      (warn.length ? ' ' + warn.join(' ') : ''), !warn.length);
    if (warn.length) {                     // a warning must not read as an error, but must be seen
      const m = document.getElementById('clientPoMsg');
      if (m) { m.style.display = 'block'; m.style.color = 'var(--hx-warn)'; }
    }
    input.value = '';
  } catch (e) {
    flowMsg('clientPoMsg', e.message, false);
  } finally {
    btn.disabled = false; btn.textContent = 'Stamp & attach';
  }
}

async function saveSO() {
  const items = collectItems();
  const customer = document.getElementById('customer').value.trim();
  if (!customer) { flowMsg('formMsg', 'Customer is required.', false); return; }
  if (!items.length) { flowMsg('formMsg', 'Add at least one item.', false); return; }
  if (soSg && !document.getElementById('soVatType').value) {
    flowMsg('formMsg', 'Choose the VAT type: 12% VAT, zero-rated or VAT-exempt. The amounts are before VAT.', false);
    document.getElementById('soVatType').focus();
    return;
  }
  if (soSg && document.getElementById('soVatType').value === 'VAT-0' && !soVal('soZeroRef')) {
    flowMsg('formMsg', 'A zero-rated order needs its zero-rating reference (e.g. the PEZA or BOI certificate).', false);
    document.getElementById('soZeroRef').focus();
    return;
  }
  const btn = document.getElementById('saveBtn');
  let soNo = document.getElementById('soNo').value;
  /* A429 — the three things the new way of recording checks on an order (FlowAPI 208 _o2cSoAsks), said here before
     the trip: a line with no quantity is refused, a ₱0 price and an unusual date are each one plain question. The
     server asks again whatever this page decides. An edit keeps what the order already held (the server allows it). */
  const soYes = {};
  if (soO2c) {
    const was = soNo ? soList.find(x => String(x.soNo) === String(soNo)) : null;
    const ask = soO2cAsks(items, document.getElementById('date').value, was);
    if (ask.refuse) { flowMsg('formMsg', ask.refuse, false); return; }
    for (const q of ask.confirms) {
      if (!await flowConfirm(q.message, { title: q.title, ok: q.ok, cancel: 'Go back' })) return;
      soYes[q.flag] = true;
    }
  }
  /* A220 — the visible field is editable on an edit now, so it carries the number the user INTENDS,
     while the hidden field stays the lookup key for the record being edited. Reading only the hidden
     one (as before) would silently discard a rename. */
  const soTyped = (document.getElementById('soNoInput').value || '').trim();
  if (soNo && !soTyped) {
    flowMsg('formMsg', 'SO No cannot be blank.', false);
    document.getElementById('soNoInput').focus();
    return;
  }
  if (soNo && soTyped !== soNo &&
      soList.some(x => String(x.soNo).toLowerCase() === soTyped.toLowerCase())) {
    flowMsg('formMsg', 'SO No "' + soTyped + '" already belongs to another sales order.', false);
    document.getElementById('soNoInput').focus();
    return;
  }
  // Creating: the SO No must be typed manually (it is the client's PO number) and be unique.
  if (!soNo) {
    const typed = (document.getElementById('soNoInput').value || '').trim();
    if (!typed) {
      flowMsg('formMsg', 'SO No is required — type the client\'s PO number.', false);
      document.getElementById('soNoInput').focus();
      return;
    }
    if (soList.some(x => String(x.soNo).toLowerCase() === typed.toLowerCase())) {
      flowMsg('formMsg', 'SO No "' + typed + '" already exists — open it with Edit instead.', false);
      document.getElementById('soNoInput').focus();
      return;
    }
    soNo = '';   // stays empty so the create/update branch below is unchanged
    var soNoTyped = typed;
  }
  const payload = {
    soNo: soNo ? soTyped : soNoTyped, quotationNo: document.getElementById('quotationNo').value, customer,
    date: document.getElementById('date').value, status: document.getElementById('status').value,
    supplierType: document.getElementById('soSupplierType').value,
    clientPoDate: soVal('clientPoDate'), poReceivedDate: soVal('poReceivedDate'),   // A186
    clientPoNo: soVal('clientPoNo'),                                                // A193
    createdBy: soSession.name, items: JSON.stringify(items)
  };
  if (!soNo) payload.clientRef = flowClientRef();          // idempotent create (safe retry)
  if (soSg) {                                              // A331
    payload.vatType = document.getElementById('soVatType').value;
    payload.zeroRatingRef = payload.vatType === 'VAT-0' ? soVal('soZeroRef') : '';
  }
  btn.disabled = true; btn.textContent = 'Saving...';
  try {
    /* A220 — a changed SO No on an EXISTING record is a rename, and must go through its own handler
       BEFORE the ordinary update: updateSalesOrder uses p.soNo as both the lookup key and the value
       it writes, so it could only ever find the old row and write the old number back. Do the rename
       first, then let the update run against the new key. */
    if (soNo && soOrigNo && String(payload.soNo) !== soOrigNo) {
      const renamed = await soRename(soOrigNo, String(payload.soNo));
      if (!renamed) { flowMsg('formMsg', 'Rename cancelled — nothing was saved.', false); return; }
      soNo = renamed;                        // everything below now refers to the new number
      payload.soNo = renamed;
      document.getElementById('soNo').value = renamed;
      soOrigNo = renamed;
    }
    const act = soNo ? 'updateSalesOrder' : 'createSalesOrder';
    Object.assign(payload, soYes);
    let res = await postFlow(act, payload);
    /* A429 — the server's own question, when its day or its record differs from what this page saw */
    for (let i = 0; i < 2 && res && !res.success && (res.needsConfirm === 'zeroPrice' || res.needsConfirm === 'soDate'); i++) {
      const zero = res.needsConfirm === 'zeroPrice';
      if (!await flowConfirm(res.message, { title: zero ? 'A line has no price' : 'Check the order date', ok: zero ? 'Save as free of charge' : 'Save with this date', cancel: 'Go back' })) {
        flowMsg('formMsg', 'Not saved.', false); return;
      }
      payload[zero ? 'confirmZeroPrice' : 'confirmSoDate'] = true;
      res = await postFlow(act, payload);
    }
    /* A432 — 5.1: the customer comes from the Clients list (soClientFromMaster). A name not on it: add it in one step
       (its VAT type from this order; terms, TIN and EWT are completed on the Clients page), or go back and pick. */
    if (res && !res.success && res.needsClient) {
      const name = res.customer || soVal('customer');
      const add = await flowConfirm('\u201c' + name + '\u201d is not on the Clients list, so its VAT type, terms and EWT are not on record.\n\n' +
        'Add it to the Clients list and save the order? Complete its terms, TIN and EWT on the Clients page afterwards.',
        { title: 'Client not on the list', ok: 'Add and save', cancel: 'Pick from the list' });
      if (!add) { flowMsg('formMsg', 'Not saved. Pick the client from the list.', false); document.getElementById('customer').focus(); return; }
      const sv = await postFlow('saveClient', Object.assign({ customer: name }, payload.vatType ? { vatType: payload.vatType, zeroRatingRef: payload.zeroRatingRef || '' } : {}));
      if (!sv || !sv.success) throw new Error((sv && sv.message) || 'Could not add the client.');
      soClients.push({ customer: name, vatType: payload.vatType || '', zeroRatingRef: payload.zeroRatingRef || '' });
      res = await postFlow(act, payload);
    }
    // A331 — a customer not on the Clients list: a recorded reason, then the same payload again
    /* A430 — also a day in a month the month lock has closed (soDateClosedMonth), which answers to the o2c switch */
    if (soSg || soO2c) res = await flowWithReason(res, extra => postFlow(act, Object.assign({}, payload, extra)));
    if (!res.success) throw new Error(res.message);
    flowMsg('formMsg', `${res.message} (${res.soNo || soNo})`, true);
    resetForm();
    await loadSOs();
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Save Sales Order'; }
}

/* A220 — run the rename, answering the server's two confirms. Returns the new number on success, or
   '' if the user backed out or it was refused. Both confirms are real decisions, not formalities:
   one is about documents that cannot be corrected by re-keying, the other about permanently
   un-clearable demo data. Shaped like the prDeviation / evidenceChanged handlers elsewhere. */
async function soRename(oldNo, newNo) {
  const opts = {};
  for (let i = 0; i < 3; i++) {                       // at most: docs confirm, demo confirm, then done
    const r = await postFlow('renameSalesOrder', Object.assign({ soNo: oldNo, newSoNo: newNo }, opts));
    if (r.success) {
      if (r.stamped) {
        alert(r.stamped + ' stamped document(s) still show "' + oldNo + '" printed inside the file.\n\n'
            + 'Re-keying cannot change what is drawn on a page — re-stamp them to correct it.');
      }
      return r.soNo || newNo;
    }
    if (r.needsConfirm === 'renameDocs') { if (!await flowConfirm(r.message, { title: 'Rename its documents too', ok: 'Rename' })) return ''; opts.confirmDocs = true; continue; }
    if (r.needsConfirm === 'demoRename') { if (!await flowConfirm(r.message, { title: 'Rename this order', ok: 'Rename' })) return ''; opts.confirmDemo = true; continue; }
    flowMsg('formMsg', r.message, false);
    return '';
  }
  return '';
}

function resetForm() {
  document.getElementById('soNo').value = '';
  const ni = document.getElementById('soNoInput');
  if (ni) { ni.value = ''; ni.disabled = false; ni.title = ''; }
  soOrigNo = '';
  document.getElementById('quotationNo').value = '';
  document.getElementById('loadQuotation').value = '';
  document.getElementById('customer').value = '';
  const vt = document.getElementById('soVatType'); if (vt) vt.value = '';   // A331
  const zr = document.getElementById('soZeroRef'); if (zr) zr.value = '';
  const zb = document.getElementById('soZeroBlock'); if (zb) zb.hidden = true;
  const vn = document.getElementById('soVatNote'); if (vn) vn.textContent = '';
  soVatAuto = ''; soZeroAuto = ''; soOrigCustomer = '';
  document.getElementById('status').value = 'Open';
  if (soO2c) o2cStatusField(null);                       // A426
  const st = document.getElementById('soSupplierType'); if (st) st.value = '';
  document.getElementById('date').value = flowToday();
  // A186 — deliberately NOT defaulted to today. The received date has to be a date someone
  // actually chose; pre-filling it invites accepting today's date without thinking, which is the
  // exact habit this feature exists to break.
  ['clientPoDate', 'poReceivedDate', 'clientPoNo'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
  soClientPoShow(false);                                 // A428 — the Client PO No only when it differs
  const cf = document.getElementById('clientPoFile'); if (cf) cf.value = '';
  const cm = document.getElementById('clientPoMsg'); if (cm) cm.style.display = 'none';
  document.getElementById('itemRows').innerHTML = '';
  const dn = document.getElementById('soDiscountNote');
  if (dn) { dn.style.display = 'none'; dn.innerHTML = ''; }   // A182
  document.getElementById('formTitle').textContent = 'New Sales Order';
  document.getElementById('formMsg').style.display = 'none';
  addRow();
}

let soDispBy = {};   // A316 — { soNo: { dispatched, goods } } from the warehouse scanner
/** A316 — "scanned out 2 of 5": goods the scanner recorded leaving. Record only; stock leaves at invoicing. */
function soDispatchBadge(soNo) {
  const d = soDispBy[String(soNo)];
  if (!d || !(d.goods > 0)) return '';
  const full = d.dispatched >= d.goods;
  return ` <span class="flow-badge ${full ? 'b-proc-collected' : 'b-proc-invoiced'}" title="Goods recorded leaving the warehouse by the scanner (stock is deducted at invoicing)">out ${flowNum(d.dispatched)}/${flowNum(d.goods)}</span>`;
}
async function loadSOs() {
  const c = document.getElementById('listContainer');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const [res, cdRes, poRes, invRes, arRes, colRes, dsRes] = await Promise.all([
      fetchFlow('getSalesOrders'),
      fetchFlow('getSOCostDetails').catch(() => ({ data: [] })),
      fetchFlow('getPurchaseOrders').catch(() => ({ data: [] })),   // A145: which SOs have a PO
      fetchFlow('getInvoices').catch(() => ({ data: [] })),         // A266: the Process column
      fetchFlow('getARAging').catch(() => ({ data: [] })),
      fetchFlow('getCollections').catch(() => ({ data: [] })),
      fetchFlow('getDispatchSummary').catch(() => ({ data: {} })),   // A316: what the scanner saw leave
    ]);
    soList = (res && res.data) || [];
    soO2c = !!(res && res.o2c) && await soO2cLoad();   // A426
    soDispBy = (dsRes && dsRes.data && typeof dsRes.data === 'object') ? dsRes.data : {};
    soCds = {};
    ((cdRes && cdRes.data) || []).forEach(cd => { soCds[String(cd.soNo)] = cd; });
    soHasPO = {};
    ((poRes && poRes.data) || []).forEach(po => { if (po.soNo) soHasPO[String(po.soNo)] = true; });
    // A266 — index the three money ledgers by SO No for soProcessState().
    soInvBy = {}; soArBy = {}; soColBy = {};
    ((invRes && invRes.data) || []).forEach(i => {
      if (!i.soNo || i.voided) return;                       // a voided invoice is not an invoice
      (soInvBy[String(i.soNo)] = soInvBy[String(i.soNo)] || []).push(i);
    });
    ((arRes && arRes.data) || []).forEach(a => {
      if (!a.soNo) return;
      (soArBy[String(a.soNo)] = soArBy[String(a.soNo)] || []).push(a);
    });
    ((colRes && colRes.data) || []).forEach(c => {
      if (!c.soNo) return;
      (soColBy[String(c.soNo)] = soColBy[String(c.soNo)] || []).push(c);
    });
    // Most recent sales order first (by date, then SO number).
    soList.sort((a, b) =>
      (flowDate(b.date) || '').localeCompare(flowDate(a.date) || '') ||
      String(b.soNo).localeCompare(String(a.soNo)));
    buildSOFilters();
    renderSOs();
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
}

function buildSOFilters() {
  // Year options from SO dates (newest first) + All years.
  const years = new Set();
  soList.forEach(s => { const y = (flowDate(s.date) || '').slice(0, 4); if (y) years.add(y); });
  const ySel = document.getElementById('soYear');
  if (ySel && !ySel.dataset.bound) {
    ['soSearch', 'soYear', 'soMonth', 'soCustomer'].forEach(id => {
      const el = document.getElementById(id); if (el) el.addEventListener('input', () => { if (typeof hxPageReset === 'function') hxPageReset('soList'); soFiltersSave(); renderSOs(); });
    });
    ySel.dataset.bound = '1';
    soFiltersRestore = soFiltersLoad();   // A432 — the last filter, put back once the options exist
  }
  if (ySel) {
    const cur = ySel.value;
    ySel.innerHTML = '<option value="">All years</option>' +
      Array.from(years).sort((a, b) => b.localeCompare(a)).map(y => `<option value="${y}">${y}</option>`).join('');
    ySel.value = cur;
  }
  // Customer options.
  const custs = Array.from(new Set(soList.map(s => s.customer).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b)));
  const cSel = document.getElementById('soCustomer');
  if (cSel) {
    const cur = cSel.value;
    cSel.innerHTML = '<option value="">All customers</option>' +
      custs.map(c => `<option value="${flowEsc(c)}">${flowEsc(c)}</option>`).join('');
    cSel.value = cur;
  }
  if (soFiltersRestore) {   // A432
    const f = soFiltersRestore; soFiltersRestore = null;
    Object.keys(f).forEach(id => { const el = document.getElementById(id); if (el && f[id] != null) el.value = f[id]; });
  }
}
/* A432 — 4.1: the list's filter is remembered (wrapped: private mode simply forgets). */
let soFiltersRestore = null;
const SO_FILTER_IDS = ['soSearch', 'soYear', 'soMonth', 'soCustomer'];
function soFiltersSave() {
  const f = {}; SO_FILTER_IDS.forEach(id => { const el = document.getElementById(id); if (el) f[id] = el.value; });
  try { localStorage.setItem('hxList:salesOrders', JSON.stringify(f)); } catch (e) {}
}
function soFiltersLoad() { try { return JSON.parse(localStorage.getItem('hxList:salesOrders') || 'null'); } catch (e) { return null; } }

/* A271 — the lines behind an order, and what each was priced at. Management asked for this: the
   list showed only an item COUNT, and the one place the lines existed was the edit form, which a
   viewer role cannot open at all. Read-only, so every role on this page can use it. */
function soViewItems(no, focus) {
  const s = soList.find(x => String(x.soNo) === String(no));
  if (!s) return;
  const items = s.items || [];
  document.getElementById('soItemsTitle').textContent = s.soNo;
  const cd = soCds[String(s.soNo)];
  document.getElementById('soItemsSub').innerHTML =
    `${flowEsc(s.customer)} · ${flowDate(s.date)} · ${soIsNew(s) ? o2cSOStatus(s.status) : soStatusBadge(s.status)} ` +
    `${soTypeBadge(s.supplierType)}${soO2c ? o2cWayTag(s.orderWay) : ''}` +
    (s.quotationNo ? ` · from quotation ${flowEsc(s.quotationNo)}` : '') +
    (cd ? ` · recorded COGS ${flowMoney(cd.totalCOGS, 'PHP')}` : '') +
    /* A432 — what the list no longer shows, and every action on the order */
    `<div class="ar-sub">Client PO received: ${soReceivedCell(s)} · COGS: ${soCogsCell(s)}</div>` +
    `<div class="pr-acts">${soItemActs(s)}</div>`;
  const body = document.getElementById('soItemsBody');
  if (!items.length) {
    body.innerHTML = '<p class="flow-empty">This order has no line items recorded.</p>';
  } else {
    let total = 0;
    const rows = items.map((it, i) => {
      const line = flowLineAmount(it);        // A282 — qty x rate x duration
      total += line;
      return `<tr><td class="num">${i + 1}</td><td>${flowEsc(it.itemNo)}</td><td>${flowEsc(it.itemName)}</td>
        <td class="num">${flowNum(it.qty)}</td><td class="num">${flowMoney(it.price, 'PHP')}</td>
        <td class="num">${flowMoney(line, 'PHP')}</td></tr>`;
    }).join('');
    // The order header carries its own total; show both when they disagree rather than hiding it.
    const header = flowNum(s.total);
    const drift = Math.abs(header - total) > 0.01
      ? `<tr><td colspan="5" style="color:var(--hx-warn);">Order total recorded on the header</td>
           <td class="num" style="color:var(--hx-warn);">${flowMoney(header, 'PHP')}</td></tr>` : '';
    body.innerHTML = `<table class="flow-table"><thead><tr><th class="num">#</th><th>Item No</th>
      <th>Description</th><th class="num">Qty</th><th class="num">Price/Unit</th><th class="num">Line Total</th>
      </tr></thead><tbody>${rows}
      <tr style="font-weight:700;background:var(--hx-inset);">
        <td colspan="5">Total of ${items.length} line${items.length === 1 ? '' : 's'}</td>
        <td class="num">${flowMoney(total, 'PHP')}</td></tr>${drift}</tbody></table>`;
  }
  document.getElementById('soItemsModal').classList.add('open');
  if (soO2c) o2cOrderSheet(s, { focus: focus || '' });   // A426 — a new order's lines, cost and deliveries (flow-o2c-orders.js)
}

function soItemActs(s) {
  const no = flowEsc(s.soNo), B = (fn, label, cls) => `<button type="button" class="link-btn ${cls || ''}" onclick='closeSoItems();${fn}'>${label}</button>`;
  return B(`soEditCost("${no}")`, soViewer || soIsNew(s) ? 'View costs' : 'Costs') + B(`openDocsModal("Sales Order","${no}")`, 'Docs')
    + (soIsNew(s) ? `<button type="button" class="link-btn" onclick='soViewItems("${flowEsc(s.soNo)}","deliveries")' title="This order’s deliveries: record one, attach its signed receipt">Deliveries</button>` : '')
    + (soViewer ? '' : B(`editSO("${no}")`, 'Edit') + `
    ${hxMayDelete() ? `<button class="link-btn del-btn" onclick='deleteSO("${flowEsc(s.soNo)}")'>Delete</button>` : ''}`);
}
function closeSoItems() { document.getElementById('soItemsModal').classList.remove('open'); }

/* A266 — where the order actually is, derived from the chain. Mirrors the audit exactly:
   an AR row that is settled AND has a payment against it is Collected; an AR row on its own is
   Awaiting payment; a live invoice with no AR row is Invoiced; nothing downstream is No invoice. */
function soProcessState(soNo) {
  const k = String(soNo);
  const ars = soArBy[k] || [], cols = soColBy[k] || [], invs = soInvBy[k] || [];
  if (ars.length) {
    const outstanding = ars.reduce((t, a) => t + _soNum(a.outstanding), 0);
    if (outstanding <= 0.01 && cols.length) {
      return { label: 'Collected', cls: 'b-proc-collected', title: 'Invoiced, receivable settled and payment recorded.' };
    }
    return { label: 'Awaiting payment', cls: 'b-proc-awaiting',
             title: `In AR aging — ${flowMoney(outstanding, 'PHP')} still owed.` };
  }
  if (invs.length) {
    const billed = invs.reduce((t, i) => t + _soNum(i.totalSales), 0);
    return { label: 'Invoiced', cls: 'b-proc-invoiced',
             title: `Invoiced ${flowMoney(billed, 'PHP')} but no AR aging row — the receivable is not being tracked.` };
  }
  return { label: 'No invoice', cls: 'b-proc-noinv', title: 'Nothing downstream: no invoice, no receivable, no payment.' };
}

function _soNum(v) { return hxNum(v); }

/* A266 — every status used to render with the same `b-open` class, so Open and Delivered were
   indistinguishable. Unknown values fall back to the neutral slate rather than mis-colouring. */
function soStatusBadge(status) {
  const v = String(status || '').trim();
  const cls = { Open: 'b-status-open', Delivered: 'b-status-delivered',
                Invoiced: 'b-status-invoiced', Closed: 'b-status-closed' }[v] || 'b-status-closed';
  return `<span class="flow-badge ${cls}">${flowEsc(v || '—')}</span>`;
}

/* A268 — this started here and now lives in flow-api.js as flowFitScroll, because receiving,
   invoices and collections want the same behaviour. Kept as a named wrapper so the existing call
   sites (renderSOs, toggleSOForm) read the same. */
function soFitList() { flowFitScroll('listContainer', { min: 240 }); }
window.addEventListener('resize', soFitList);
document.addEventListener('DOMContentLoaded', () => {
  const card = document.getElementById('formCard'), b = document.getElementById('formBody');
  if (card && b && b.hidden) card.classList.add('so-form-collapsed');
});

/* A266 — the form is collapsed by default; this opens it, and editSO() forces it open. */
function toggleSOForm(force) {
  const body = document.getElementById('formBody');
  const btn = document.getElementById('formToggle');
  if (!body) return;
  const show = (force === undefined) ? body.hidden : !!force;
  body.hidden = !show;
  if (btn) btn.textContent = show ? '× Close form' : '+ New Sales Order';
  const card = document.getElementById('formCard');
  if (card) card.classList.toggle('so-form-collapsed', !show);
  soFitList();                       // the list's top just moved
}

// International / Local supplier label badge (blank → em dash).
function soTypeBadge(t) {
  const v = String(t || '');
  if (v === 'International') return '<span class="flow-badge" style="background:var(--hx-cyan-soft);color:var(--hx-cyan-ink);">International</span>';
  if (v === 'Local') return '<span class="flow-badge" style="background:var(--hx-hair);color:var(--hx-ink-2);">Local</span>';
  return '<span style="color:var(--hx-ink-3);">—</span>';
}

/* A186 — the received date, with the lag flagged when their PO sat somewhere before reaching us.
   Three days is the threshold: shorter is ordinary post/email latency, longer is worth seeing. */
function soReceivedCell(s) {
  const got = flowDate(s.poReceivedDate);
  if (!got) return '<span style="color:var(--hx-ink-3);">—</span>';
  const gap = soReceiptGap(s.clientPoDate, s.poReceivedDate);
  if (gap === null || gap < 3) return flowEsc(got);
  return `${flowEsc(got)} <span class="flow-badge" style="background:var(--hx-warn-line);color:var(--hx-warn);" ` +
         `title="Their PO is dated ${flowEsc(flowDate(s.clientPoDate))} but only reached us ${gap} days later">+${gap}d</span>`;
}

function renderSOs() {
  const c = document.getElementById('listContainer');
  const q = (document.getElementById('soSearch').value || '').trim().toLowerCase();
  const y = document.getElementById('soYear').value;
  const m = document.getElementById('soMonth').value;
  const cust = document.getElementById('soCustomer').value;
  const rows = soList.filter(s => {
    const d = flowDate(s.date) || '';
    if (y && d.slice(0, 4) !== y) return false;
    if (m && d.slice(5, 7) !== m) return false;
    if (cust && String(s.customer) !== cust) return false;
    if (q && !((s.soNo + ' ' + (s.quotationNo || '') + ' ' + (s.customer || '')).toLowerCase().includes(q))) return false;
    return true;
  });
  const meta = document.getElementById('soFilterMeta');
  if (meta) meta.textContent = `${rows.length} of ${soList.length} sales order${soList.length === 1 ? '' : 's'}`;
  setTimeout(soFitList, 0);   // A266: after the rows exist
  if (!soList.length) { c.innerHTML = '<p class="flow-empty">No sales orders yet.</p>'; return; }
  if (!rows.length) { c.innerHTML = '<p class="flow-empty">No sales orders match the filters.</p>'; return; }
  /* A432 — 4.1: 25 a page (newest first, as before), five columns and one action (Costs). The quotation, client PO,
     supplier type, COGS and items, and every other action (Docs, Deliveries, Edit, Delete), are in the order's window a
     row click opens. The filters are remembered. */
  const pg = hxPage('soList', rows, 'renderSOs');
  const id = s => JSON.stringify(String(s.soNo)).replace(/"/g, '&quot;');
  c.innerHTML = `<table class="flow-table hx-l-table"><thead><tr><th>SO No</th><th>Date</th><th>Customer</th><th>Status</th><th class="num">Total</th><th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead><tbody>${pg.rows.map(s => `
    <tr class="hx-l-row" tabindex="0" onclick="soViewItems(${id(s)})" onkeydown="if(event.key==='Enter'){soViewItems(${id(s)})}"><td class="hx-l-wrap"><b class="hx-l-nw">${flowEsc(s.soNo)}</b>${!soHasPO[String(s.soNo)] ? ` <span class="flow-badge" style="background:var(--hx-warn-line);color:var(--hx-warn);" title="No purchase order raised for this sales order yet">no PO</span>` : ''}${soO2c ? o2cWayTag(s.orderWay) : ''}${s.quotationNo ? `<div class="ar-sub">${flowEsc(s.quotationNo)}</div>` : ''}</td><td>${flowDate(s.date)}</td><td class="hx-l-wrap">${flowEsc(s.customer)}</td>
    <td class="hx-l-wrap">${soIsNew(s) ? o2cSOStatus(s.status) : soStatusBadge(s.status)} ${(p => `<span class="flow-badge ${p.cls}" title="${flowEsc(p.title)}">${p.label}</span>`)(soProcessState(s.soNo))}${soDispatchBadge(s.soNo)}</td><td class="num">${flowMoney(s.total, 'PHP')}</td>
    <td class="hx-l-act"><button type="button" class="hx-l-main" onclick='event.stopPropagation();soEditCost("${flowEsc(s.soNo)}")'>${soViewer || soIsNew(s) ? 'View costs' : 'Costs'}</button><button type="button" class="hx-l-more" aria-label="More for ${flowEsc(s.soNo)}" onclick="event.stopPropagation();soViewItems(${id(s)})">•••</button></td></tr>`).join('')}</tbody></table>${pg.pager}`;
}

function editSO(no) {
  // String-compare: migrated SOs have numeric SO numbers (stored as numbers by Sheets),
  // while `no` arrives as a string from the inline onclick — strict === would miss them.
  const s = soList.find(x => String(x.soNo) === String(no));
  if (!s) return;
  // A266 — the form starts collapsed, so editing must open it or the click does nothing visible.
  if (typeof toggleSOForm === 'function') toggleSOForm(true);
  document.getElementById('soNo').value = s.soNo;
  const ni = document.getElementById('soNoInput');
  /* A220 — the SO number IS the record key (fourteen sheets, the Drive folder, the commission
     prior-claim check), which is why this was disabled. It is editable now because renameSalesOrder
     re-keys all of it; soOrigNo remembers what it was so save() can tell a rename from an edit. */
  if (ni) { ni.value = s.soNo; ni.disabled = false; ni.title = 'Editing this renames the order and re-keys every record on it.'; }
  soOrigNo = String(s.soNo);
  document.getElementById('quotationNo').value = s.quotationNo || '';
  document.getElementById('customer').value = s.customer;
  soOrigCustomer = String(s.customer || '').trim();
  if (soSg) {                                              // A331 — the order's own VAT basis
    document.getElementById('soVatType').value = s.vatType || '';
    document.getElementById('soZeroRef').value = s.zeroRatingRef || '';
    soVatAuto = ''; soZeroAuto = '';
    soVatChanged();                                        // also says where the type came from
  }
  document.getElementById('date').value = flowDate(s.date);
  document.getElementById('status').value = (soIsNew(s) ? s.statusSaved : s.status) || 'Open';
  if (soO2c) o2cStatusField(s);                          // A426 — a new order's status is worked out: no picker
  document.getElementById('soSupplierType').value = s.supplierType || '';
  // A186 — flowDate() returns '' for an empty cell, which is what a date input wants.
  ['clientPoDate', 'poReceivedDate'].forEach(id => {
    const e = document.getElementById(id);
    if (e) e.value = flowDate(id === 'clientPoDate' ? s.clientPoDate : s.poReceivedDate) || '';
  });
  const cpn = document.getElementById('clientPoNo'); if (cpn) cpn.value = s.clientPoNo || '';   // A193
  soClientPoShow(!!String(s.clientPoNo || '').trim());   // A428 — shown, ticked, when the order has one
  const cf = document.getElementById('clientPoFile'); if (cf) cf.value = '';
  const cm = document.getElementById('clientPoMsg'); if (cm) cm.style.display = 'none';
  document.getElementById('formTitle').textContent = 'Edit ' + s.soNo;
  document.getElementById('itemRows').innerHTML = '';
  (s.items || []).forEach(addRow);
  if (!s.items || !s.items.length) addRow();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deleteSO(no) {
  if (!await flowConfirm('It cannot be undone.', { title: 'Delete sales order ' + no + '?', ok: 'Delete', danger: true })) return;
  try {
    const res = await postFlow('deleteSalesOrder', { soNo: no });
    if (!res.success) throw new Error(res.message);
    if (typeof closeSoItems === 'function') closeSoItems();   // A432 — Delete is in the order's window
    await loadSOs();
  } catch (e) { alert(e.message); }
}


// ─── Cost breakdown (COGS column + inline editor) ─────────────────────────────
// COGS cell: the recorded Total COGS, or an amber "no cost" badge (same gap the audits flag).
function soCogsCell(s) {
  const cd = soCds[String(s.soNo)];
  if (!cd) return '<span class="flow-badge" style="background:var(--hx-warn-line);color:var(--hx-warn);">no cost</span>';
  const gp = flowNum(cd.sales) - flowNum(cd.totalCOGS);
  return `<span title="Gross profit ₱${gp.toLocaleString('en-US', { minimumFractionDigits: 2 })}">${flowMoney(cd.totalCOGS, 'PHP')}</span>`;
}

// Open the shared cost editor (so-cost-editor.js) for any SO — historical or new.
// Prefills from the existing cost record; otherwise a blank record seeded from the SO
// (sales = SO total, type from the Supplier label). Saving upserts SOCostDetails,
// recomputes COGS, regenerates the SO's migrated invoice/receiving and re-syncs the label.
function soEditCost(no) {
  if (typeof openSoCostEditor !== 'function') { alert('Cost editor not loaded.'); return; }
  const s = soList.find(x => String(x.soNo) === String(no));
  if (!s) return;
  const cd = soCds[String(no)];
  const prefill = cd ? {
    soNo: String(s.soNo), customer: s.customer, date: flowDate(s.date), sales: cd.sales,
    cogsType: cd.cogsType || 'local', shippingCompany: cd.shippingCompany || '',
    purchaseOfGoods: cd.purchaseOfGoods, bankChargeCOGS: cd.bankChargeCOGS,
    dutiesAndTaxes: cd.dutiesAndTaxes, bankChargeShipping: cd.bankChargeShipping,
    shippingCost: cd.shippingCost, localCharges: cd.localCharges,
    deliveryToOffice: cd.deliveryToOffice, deliveryToClient: cd.deliveryToClient,
  } : {
    soNo: String(s.soNo), customer: s.customer, date: flowDate(s.date), sales: flowNum(s.total),
    cogsType: s.supplierType === 'International' ? 'international' : 'local', shippingCompany: '',
    purchaseOfGoods: 0, bankChargeCOGS: 0, dutiesAndTaxes: 0, bankChargeShipping: 0,
    shippingCost: 0, localCharges: 0, deliveryToOffice: 0, deliveryToClient: 0,
  };
  /* A244 — a viewer opens the SAME breakdown, read-only.
     This used to be gated out of the markup entirely (`soViewer ? '' : <button>`), which meant
     management could see a Total COGS figure in the table and had no way to find out what it was
     made of. A231's rule is "management looks, does not touch" — removing the button denied the
     looking too. postFlow already refuses the save for a viewer, so the read costs nothing.
     No onSaved callback in that mode: there is nothing to save and therefore nothing to reload. */
  /* A426 — a new order's cost sheet is worked out from its receivings, payments and invoices (getSOCostDetails says
     readOnly), so it opens to read, with a line saying so, whoever opens it. */
  const records = soIsNew(s) || !!(cd && cd.readOnly);
  if (soViewer || records) { openSoCostEditor(prefill, null, records ? { readOnly: true, records: true } : { readOnly: true }); return; }
  openSoCostEditor(prefill, () => loadSOs());
}


/* A428 — the line's item picked from the stock list, as on the purchase order (A159): a pick stamps the item's permanent
   id, so the order's lines meet their PO, receiving and delivery lines by id, not by a typed name. Keyed on a unique label,
   because 92 items share the number 'N/A'. Typing freely still works: the stamp goes, and the line is matched by its
   number (when one product uses it) or its name, as before. */
let soInvByLabel = null, soInvAsked = null;
function soInvLoad() {
  if (soInvAsked) return soInvAsked;
  soInvAsked = fetchFlow('getInventory').then(r => {
    const inv = (r && r.data) || [], seen = {};
    soInvByLabel = {};
    const dl = document.getElementById('soInvList');
    const html = inv.map(i => {
      let label = `${i.itemNo} — ${i.description || ''}`.trim();
      if (seen[label]) { seen[label]++; label += ` (${seen[label]})`; } else seen[label] = 1;
      soInvByLabel[label] = i;
      return `<option value="${flowEsc(label)}"></option>`;
    }).join('');
    if (dl) dl.innerHTML = html;
    soInvByLabel.__all = inv;
  }).catch(() => { soInvAsked = null; });
  return soInvAsked;
}
function soFillItem(input) {
  const tr = input.closest('tr');
  if (!tr || !soInvByLabel) return;
  const nameInput = tr.querySelector('.itemName');
  const typed = input.value.trim();
  const picked = soInvByLabel[typed];
  if (picked && typed !== '__all') {
    tr.dataset.itemId = picked.itemId || '';
    tr.dataset.picked = '1';
    input.value = picked.itemNo || '';
    if (nameInput) nameInput.value = picked.description || '';
    const n = tr.querySelector('.so-unlinked'); if (n) n.remove();   // A432
    return;
  }
  delete tr.dataset.itemId; tr.dataset.picked = '1';
  const hits = (soInvByLabel.__all || []).filter(x => String(x.itemNo).toLowerCase() === typed.toLowerCase());
  if (hits.length === 1) {                       // a number only ONE product uses is unambiguous
    tr.dataset.itemId = hits[0].itemId || '';
    if (nameInput && !nameInput.value.trim()) nameInput.value = hits[0].description || '';
  }
}
/* Editing the description by hand takes off a stamp picked here: it may now be another product. A line that came with
   its id (from the quotation, or saved before) keeps it, as it always has. */
/* A429 — the stock list opens under the description box too (the tester typed the name there and found no list).
   Picking a stock line there fills both boxes, exactly as picking it under Item No does; anything else typed is a
   description edit, as before. */
function soDescPick(input) {
  const picked = soInvByLabel && soInvByLabel[input.value.trim()];
  const tr = input.closest('tr'), noInput = tr && tr.querySelector('.itemNo');
  if (picked && input.value.trim() !== '__all' && noInput) { noInput.value = input.value.trim(); soFillItem(noInput); return; }
  soDescEdited(input);
}
function soDescEdited(input) {
  const tr = input.closest('tr');
  if (tr && tr.dataset.picked === '1' && tr.dataset.itemId) delete tr.dataset.itemId;
}
/* A432 — review 4.7 / 4.8.1: choose, do not type. A line typed by hand (no item from the list) says so quietly under the
   boxes once the person leaves the description; nothing is refused (services and hire lines are not stock items, and
   Neil kept the old way's saves as they are). A hire/rental line is never marked. */
function soLineMark(input) {
  const tr = input && input.closest ? input.closest('tr') : null;
  if (!tr) return;
  const cell = input.closest('td'), no = tr.querySelector('.itemNo'), nm = tr.querySelector('.itemName');
  const typed = !!((no && no.value.trim()) || (nm && nm.value.trim()));
  const show = typed && !tr.dataset.itemId && !tr.dataset.chargeKind && !!soInvByLabel;
  let note = cell && cell.querySelector('.so-unlinked');
  if (!show) { if (note) note.remove(); return; }
  if (!note && cell) {
    note = document.createElement('div'); note.className = 'so-unlinked';
    note.textContent = 'Not on the item list. Pick it from the list so its PO, receiving and delivery follow this line.';
    cell.appendChild(note);
  }
}

/** A428 — the Client PO No box shows only when ticked: the SO No is normally the client's PO number already (A193).
 *  on: true/false sets it (form reset, an order opened); no argument follows the tick box. Unticking keeps what was typed
 *  out of the save. */
function soClientPoShow(on) {
  const cb = document.getElementById('clientPoDiffers'), box = document.getElementById('clientPoNoBox');
  if (!cb || !box) return;
  if (typeof on === 'boolean') cb.checked = on;
  box.hidden = !cb.checked;
  if (!cb.checked) { const i = document.getElementById('clientPoNo'); if (i) i.value = ''; }
  else if (typeof on !== 'boolean') { const i = document.getElementById('clientPoNo'); if (i) i.focus(); }
}
