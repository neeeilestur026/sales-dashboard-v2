/* flow-receiving.js — receive a PO; PHP purchase cost (from AP paid) + itemized shipping → landed cost.
   VAT is captured but excluded from landed/inventory (posted to Input VAT / Other Assets). */
let rcPOs = [];
let rcAP = [];
let rcCurrent = null;        // selected PO {poNo, supplier, currency, total(FC), items:[{itemNo,itemName,qty,price}]}
let rcPoTotalFC = 0;
let rcPaidPHP = 0;
let rcShip = { duties: 0, vat: 0, delivery: 0, other: 0 };
let rcSession = null;
let rcViewer = false;        // A231: management looks, does not touch
/* A426 — order to collection (FlowAPI 205). getAPAging says whether the switch is on. Then a NEW-way order's
   foreign PO asks the rate in pesos per unit of its currency, its goods arrive on one of its shipments (picked
   in the page when there are several), and an unapproved PO or a date rule needs a recorded reason. With the
   switch off nothing here draws or asks: the page is what it was. */
let rcO2c = false;
let rcMRs = [];              // A427 F3 — every receiving (getReceiving), so a second receiving starts from what is left

document.addEventListener('DOMContentLoaded', async () => {
  /* A448 — the older fold (flowFormToggleInit, A268) went: flowFormFold below does the job, and with both the form's title and
     the new button ended inside the old one's bar, which the folded card hides. Nobody saw "+ New receiving" on a computer. */
  rcSession = requireFlowOperations();                  // A231 — management admitted as a viewer
  if (!rcSession) return;
  rcViewer = isFlowViewerRole(rcSession);
  flowSetViewerOnly(rcViewer);
  if (rcViewer) {
    /* Receiving updates inventory AND books landed cost into COGS — the write with no undo short of
       reverseReceiving. Form and its CTA both go; the received-list below stays fully readable. */
    ['formCard', 'receiveCta'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  }
  renderNavbar('flow-receiving');
  renderFlowNav('flow-receiving.html');
  if (!rcViewer) flowFormFold({ label: 'New receiving' });   // A432 — the list first, one New button
  document.getElementById('date').value = flowToday();
  await Promise.all([loadPOOptions(), loadAP()]);
  if (rcO2c) {   // A426 — the cost rule the server now uses, said above the table and followed by the preview
    const r = document.getElementById('rcReceiptRate'); if (r) r.addEventListener('input', recalc);
    const ex = [...document.querySelectorAll('#formCard p')].find(x => /^Purchase\/unit \(PHP\) = AP Paid/.test(x.textContent));
    if (ex) ex.textContent = ex.textContent.replace(/^[^.]*\./, 'Purchase/unit (PHP): what was paid by the day received, at the pesos paid; the rest at the PO price × the rate on the day received.');
  }                                // A426 — in the background; the PO pick re-reads it
  /* A427 — receiving in one save (one checklist; delivered the same day). A428: js/flow-receiving-o2c.js now comes
     with the page. It was fetched after a version read, so a Receive pressed before that read came back still got the
     old pop-ups one by one, and the same-day switch was missing (the 206 test). The save asks for the checklist only
     on FlowAPI 206 or later (rcO2cReady below); an older backend gets today's questions. */
  await loadReceiving(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  hxDeepLink(() => flowOpenNew('loadPO'));   // A378 — the phone app's + button
  if (!rcViewer) flowOrderLink(rcPickForOrder);   // A428 — "Receive" on the order sheet
  flowKeepFresh(loadReceiving);
});

/** A428 — the order sheet's "Receive": the order's one PO waiting to be received is picked; with several, they are named. */
function rcPickForOrder(soNo) {
  const sel = document.getElementById('loadPO');
  const mine = rcPOs.filter(p => String(p.soNo || '') === soNo && String(p.status || '') !== 'Rejected');
  if (!mine.length) return 'No purchase order of ' + soNo + ' to receive.';
  const open = mine.filter(p => !/already received/.test((Array.from(sel.options).find(o => o.value === p.poNo) || {}).textContent || ''));
  const pick = open.length === 1 ? open[0] : (mine.length === 1 ? mine[0] : null);
  flowOpenNew('loadPO');
  if (!pick) return soNo + ' has ' + mine.length + ' purchase orders (' + mine.map(p => p.poNo).join(', ') + '): pick the one that arrived.';
  sel.value = pick.poNo;
  if (sel.value !== pick.poNo) return pick.poNo + ' is not in the list here.';
  loadFromPO();
  return '';
}

async function loadPOOptions() {
  try { const r = await fetchFlow('getPurchaseOrders'); rcPOs = (r && r.data) || []; }
  catch (e) { rcPOs = []; }
  // A158: mark POs that already have a receiving, so a second receipt is a deliberate choice rather
  // than an easy mis-click that doubles the stock and its cost.
  let received = {};
  try {
    const mr = await fetchFlow('getReceiving');
    ((mr && mr.data) || []).forEach(m => { if (m.poNo) received[String(m.poNo)] = true; });
  } catch (e) { /* labelling only */ }
  document.getElementById('loadPO').innerHTML = '<option value="">— select a purchase order —</option>' +
    rcPOs.map(p => `<option value="${flowEsc(p.poNo)}">${flowEsc(p.poNo)} — ${flowEsc(p.supplier)} (${flowMoney(p.total, p.currency)})${received[String(p.poNo)] ? ' · already received' : ''}</option>`).join('');
}

async function loadAP() {
  try { const r = await fetchFlow('getAPAging'); rcAP = (r && r.data) || []; rcO2c = !!(r && r.o2c); }
  catch (e) { rcAP = []; }
}

function rcRateNow() {
  return String((rcCurrent && rcCurrent.currency) || 'PHP').toUpperCase() === 'PHP' ? 1 : flowNum(document.getElementById('rcReceiptRate').value);
}

/* A426 — with the switch on, every foreign PO (old orders too: the server costs every receipt this way, so
   no receipt is ₱0) asks the rate in pesos per 1 unit of its currency on the day the goods arrived,
   prefilled with the PO's own rate. A peso PO, or the switch off, keeps the A320 label as it was. */
function rcRateNote(p) {
  const blk = document.getElementById('rcRateBlock'), lab = blk && blk.querySelector('label');
  if (!rcO2c || !lab) return;
  const cur = String((p && p.currency) || 'PHP').toUpperCase(), on = !!p && cur !== 'PHP';
  if (!lab.dataset.base) lab.dataset.base = lab.textContent;
  lab.textContent = on ? 'Rate on the day received (pesos per 1 ' + cur + ')' : lab.dataset.base;
  let hint = document.getElementById('rcRateHint');
  if (!hint && on) {
    hint = document.createElement('div'); hint.id = 'rcRateHint'; hint.className = 'ivx-hint';
    hint.style.cssText = 'font-size:.76rem;margin-top:.25rem;';
    blk.appendChild(hint);
  }
  if (!hint) return;
  hint.hidden = !on;
  hint.textContent = flowNum(p && p.exchangeRate) > 0
    ? 'Filled in from the PO (' + flowNum(p.exchangeRate) + '). Change it if the rate on the day the goods arrived was different.'
    : 'Enter the rate on the day the goods arrived.';
}

function _paidForPO(poNo) {
  return rcAP.filter(a => String(a.poNo) === String(poNo)).reduce((s, a) => s + flowNum(a.paidPHP), 0);
}

function loadFromPO() {
  const no = document.getElementById('loadPO').value;
  const p = rcPOs.find(x => x.poNo === no);
  rcCurrent = p || null;
  rcShip = { duties: 0, vat: 0, delivery: 0, other: 0 };
  syncShipDisplay();
  if (!p) { document.getElementById('itemRows').innerHTML = ''; recalc(); return; }
  rcPoTotalFC = flowNum(p.total);
  rcPaidPHP = _paidForPO(p.poNo);
  document.getElementById('supplier').value = p.supplier;
  document.getElementById('currency').value = p.currency || 'PHP';
  // A320 — the receipt-date rate (prefilled from the PO; confirm or correct it) and the VAT evidence fields
  const _fc = String(p.currency || 'PHP').toUpperCase() !== 'PHP';
  document.getElementById('rcRateBlock').hidden = !_fc;
  document.getElementById('rcReceiptRate').value = _fc && flowNum(p.exchangeRate) > 0 ? flowNum(p.exchangeRate) : '';
  document.getElementById('shipImportBlock').hidden = !_fc;
  document.getElementById('shipLocalBlock').hidden = _fc;
  ['shipImportEntry', 'shipDutiable', 'shipRelease', 'shipTin', 'shipSi'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  rcRateNote(p);                                           // A426
  if (typeof rcSameDayShow === 'function') rcSameDayShow(p);   // A427 E2 — a new-way order only
  // A145: landed cost comes from the AP Paid (PHP). Warn up front if nothing is paid yet (→ ₱0 cost).
  if (!(rcPaidPHP > 0) && rcO2c) {
    /* A426 — with the switch on a receipt is never ₱0: what is unpaid is costed at the PO price, at the day's rate.
       A plain note (neither green nor red, no toast): nothing is wrong. */
    const m = document.getElementById('formMsg');
    m.className = 'flow-msg'; m.style.display = 'block';
    m.textContent = `No payment recorded for ${p.poNo} yet. The goods will be costed at the PO price${_fc ? ', in pesos at the rate on the day received' : ''}.`;
  } else if (!(rcPaidPHP > 0)) {
    flowMsg('formMsg', `⚠ No AP payment recorded for ${p.poNo} yet — receiving now would set a ₱0 landed cost. Record the payment in AP Aging first.`, false);
  } else {
    const m = document.getElementById('formMsg'); if (m) m.style.display = 'none';
  }
  renderItems();
  rcApplyScanCount(p.poNo);
}

/* A316 — a count saved on the warehouse scanner (saveScanCount) is waiting for this PO: fill the
   quantities from it so accounting checks and posts what was physically counted. PO lines are
   numbered in their sheet order, the same order getPurchaseOrders lists them in. */
async function rcApplyScanCount(poNo) {
  try {
    // A318 — a secured read now (it carries label codes); the count's photos stay with the PO's documents
    const r = await postFlow('getScanContext', { mode: 'receive', docNo: poNo });
    if (!rcCurrent || rcCurrent.poNo !== poNo || !r || !r.success || !r.pendingCount || !(r.pendingCount.lines || []).length) return;
    const byLine = {};
    r.pendingCount.lines.forEach(x => { byLine[x.line] = flowNum(x.qty); });
    document.querySelectorAll('#itemRows tr').forEach(tr => {
      const ln = parseInt(tr.dataset.i, 10) + 1;
      tr.querySelector('.qty').value = byLine[ln] || 0;
    });
    recalc();
    flowMsg('formMsg', 'Quantities filled from the warehouse count by ' + (r.pendingCount.by || 'the scanner') +
      (r.pendingCount.at ? ' on ' + r.pendingCount.at : '') + '. Check them, add the charges, then receive.', true);
  } catch (e) { /* an older backend has no scanner — the PO quantities stay as they are */ }
}

// A145: does this item code resolve to the shared 'N/A' inventory row? (blank / n/a / na / dash)
function _rcIsNA(no) { const s = String(no || '').trim().toLowerCase(); return s === '' || s === 'n/a' || s === 'na' || /^[-–—]+$/.test(s); }

/** A427 F3 — what each line of PO po was already received, matched as the server matches (Item ID, then item code,
 *  then name), a line the PO repeats filled in turn up to its quantity, the last taking the rest. */
function rcReceivedQtys(po) {
  const lines = (po && po.items) || [], out = lines.map(() => 0);
  const nm = x => String((x && x.itemName) || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const code = x => (_rcIsNA(x && x.itemNo) ? '' : String(x.itemNo).trim().toLowerCase());
  rcMRs.filter(m => po && String(m.poNo) === String(po.poNo)).forEach(m => (m.items || []).forEach(r => {
    let hit = r.itemId ? lines.map((l, i) => (l.itemId && String(l.itemId) === String(r.itemId) ? i : -1)).filter(i => i >= 0) : [];
    if (!hit.length && code(r)) hit = lines.map((l, i) => (code(l) === code(r) ? i : -1)).filter(i => i >= 0);
    if (!hit.length && nm(r)) hit = lines.map((l, i) => (nm(l) === nm(r) ? i : -1)).filter(i => i >= 0);
    let left = flowNum(r.qty);
    hit.forEach((i, n) => { const take = n === hit.length - 1 ? left : Math.min(left, Math.max(0, flowNum(lines[i].qty) - out[i])); out[i] += take; left -= take; });
  }));
  return out;
}

function renderItems() {
  const tb = document.getElementById('itemRows');
  if (!rcCurrent) { tb.innerHTML = ''; return; }
  const got = rcReceivedQtys(rcCurrent);
  tb.innerHTML = (rcCurrent.items || []).map((it, i) => `
    <tr data-i="${i}">
      <td>${flowEsc(it.itemNo)} — ${flowEsc(it.itemName)}${_rcIsNA(it.itemNo) ? ' <span style="color:var(--hx-warn);font-size:0.72rem;" title="No part number — all N/A items share one inventory cost row">⚠ N/A</span>' : ''}${
        got[i] > 0 ? `<div style="font-size:11.5px;color:var(--hx-ink-3);font-weight:400;">${flowNum(got[i])} of ${flowNum(it.qty)} already received</div>` : ''}</td>
      <td class="num"><input type="number" step="any" min="0" class="qty" value="${Math.max(0, flowNum(it.qty) - got[i])}" oninput="recalc()"></td>
      <td class="num"><input type="number" step="any" min="0" class="price" value="${flowNum(it.price)}" oninput="recalc()"></td>
      <td class="num purchasePHP">0.00</td><td class="num shipUnit">0.00</td><td class="num landed">0.00</td><td class="num totLanded">0.00</td>
    </tr>`).join('');
  recalc();
}

function recalc() {
  const invShipping = flowNum(rcShip.duties) + flowNum(rcShip.delivery) + flowNum(rcShip.other); // VAT excluded
  /* A316 — the backend now spreads the charges typed here over THIS receiving's goods (not the whole
     PO), so the preview does the same; otherwise it would show less than what is posted. */
  let rcFC = 0, rcQty = 0;
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const q = flowNum(tr.querySelector('.qty').value);
    if (q > 0) { rcFC += flowNum(tr.querySelector('.price').value) * q; rcQty += q; }
  });
  let grand = 0;
  document.querySelectorAll('#itemRows tr').forEach(tr => {
    const price = flowNum(tr.querySelector('.price').value);
    const qty = flowNum(tr.querySelector('.qty').value);
    /* A426 — switch on and nothing paid: the server costs the goods at the PO price × the day's rate, never ₱0 */
    const purchasePHP = rcO2c && !(rcPaidPHP > 0) ? price * rcRateNow() : rcPoTotalFC > 0 ? (rcPaidPHP * price / rcPoTotalFC) : 0;
    const shipUnit = !(qty > 0) ? 0 : rcFC > 0 ? (invShipping * price / rcFC) : (rcQty > 0 ? invShipping / rcQty : 0);
    const landed = purchasePHP + shipUnit;
    const tot = landed * qty;
    const f = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    tr.querySelector('.purchasePHP').textContent = f(purchasePHP);
    tr.querySelector('.shipUnit').textContent = f(shipUnit);
    tr.querySelector('.landed').textContent = f(landed);
    tr.querySelector('.totLanded').textContent = f(tot);
    grand += tot;
  });
  document.getElementById('grandTotal').textContent = grand.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ─── Shipping mini-window ───
function syncShipDisplay() {
  const total = flowNum(rcShip.duties) + flowNum(rcShip.vat) + flowNum(rcShip.delivery) + flowNum(rcShip.other);
  document.getElementById('totalShipping').value = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function openShipModal() {
  document.getElementById('shipDuties').value = rcShip.duties || 0;
  document.getElementById('shipVat').value = rcShip.vat || 0;
  document.getElementById('shipDelivery').value = rcShip.delivery || 0;
  document.getElementById('shipOther').value = rcShip.other || 0;
  shipModalRecalc();
  document.getElementById('shipModal').classList.add('open');
}
function closeShipModal() { document.getElementById('shipModal').classList.remove('open'); }
function shipModalRecalc() {
  const t = ['shipDuties', 'shipVat', 'shipDelivery', 'shipOther']
    .reduce((s, id) => s + flowNum(document.getElementById(id).value), 0);
  document.getElementById('shipModalTotal').textContent = t.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function applyShipModal() {
  rcShip = {
    duties: flowNum(document.getElementById('shipDuties').value),
    vat: flowNum(document.getElementById('shipVat').value),
    delivery: flowNum(document.getElementById('shipDelivery').value),
    other: flowNum(document.getElementById('shipOther').value)
  };
  syncShipDisplay();
  recalc();
  closeShipModal();
}

function collectItems() {
  const items = [];
  document.querySelectorAll('#itemRows tr').forEach((tr, i) => {
    const src = rcCurrent.items[i];
    items.push({ itemId: src.itemId || '', itemNo: src.itemNo, itemName: src.itemName,
      qty: flowNum(tr.querySelector('.qty').value), price: flowNum(tr.querySelector('.price').value) });
  });
  return items;
}

/* A416 — a choice asked IN the page: a title, a sentence, an optional list, and named buttons. Resolves the
   chosen id; Escape, a click outside and the phone sheet's swipe-down all mean "back". It reuses the
   .flow-modal look (a bottom sheet on phones, above the sidebar under the Apple look), and nothing is ever
   labelled OK or Cancel, so no button's meaning depends on the question above it. */
function rcChoose(opts) {
  return new Promise(resolve => {
    const o = opts || {}, esc = (typeof flowEsc === 'function') ? flowEsc : (s => String(s == null ? '' : s));
    const prev = document.activeElement;
    const ov = document.createElement('div');
    ov.className = 'flow-modal-overlay open rc-choice';
    ov.innerHTML = `<div class="flow-modal" role="dialog" aria-modal="true" aria-labelledby="rcChoiceTitle" style="width:min(460px,100%);">
        <h3 id="rcChoiceTitle">${esc(o.title || '')}</h3>
        <div class="sub">${esc(o.message || '')}</div>
        ${(o.items || []).length ? `<ul class="rc-choice-list">${o.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
        ${(o.options || []).length ? `<div style="display:grid;gap:6px;">${o.options.map(c =>   /* A426 — one full-width button per thing to pick */
          `<button type="button" class="btn btn-secondary" style="display:flex;flex-direction:column;align-items:flex-start;width:100%;white-space:normal;text-align:left;" data-choice="${esc(c.id)}"><b>${esc(c.label)}</b>${
            c.sub ? `<span style="font-weight:400;font-size:12px;color:var(--hx-ink-3);">${esc(c.sub)}</span>` : ''}</button>`).join('')}</div>` : ''}
        <div class="flow-modal-foot">${(o.choices || []).map(c =>
          /* "rc-close" lets the phone sheet's swipe-down (apple.js closeControl) find the Go back button */
          `<button type="button" class="btn ${c.primary ? 'btn-primary' : 'btn-secondary'}${c.id === 'back' ? ' rc-close' : ''}" data-choice="${esc(c.id)}">${esc(c.label)}</button>`).join('')}</div>
      </div>`;
    let settled = false;
    const done = (v) => {
      if (settled) return; settled = true;
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      if (prev && typeof prev.focus === 'function') { try { prev.focus(); } catch (e) {} }
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done('back'); } };
    ov.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-choice]');
      if (b) done(b.getAttribute('data-choice')); else if (e.target === ov) done('back');
    });
    document.body.appendChild(ov);
    document.addEventListener('keydown', onKey, true);
    const first = ov.querySelector('.btn-primary') || ov.querySelector('button');
    if (first) first.focus();
  });
}

/* A426 — the shipments the server offered, one button each; resolves the chosen Shipment ID or ''. */
async function rcPickShipment(list) {
  const pick = await rcChoose({
    title: 'Which shipment did these goods come on?',
    message: list.length + ' shipments of this order could carry ' + (rcCurrent ? rcCurrent.poNo : 'it') + '. Pick the one the goods arrived on.',
    options: list.map(s => ({ id: 'shp:' + s.shipmentId, label: s.shipmentId,
      sub: [s.poNo ? 'PO ' + s.poNo : '', s.eta ? 'ETA ' + flowDate(s.eta) : '', s.awb ? 'AWB ' + s.awb : ''].filter(Boolean).join(' · ') })),
    choices: [{ id: 'back', label: 'Go back' }]
  });
  return String(pick || '').indexOf('shp:') === 0 ? pick.slice(4) : '';
}

/* A426 — the reason dialog (js/flow-reason.js) is fetched the first time a receiving needs one. Only the
   switch asks for a reason here, so with it off the page loads exactly what it always did. */
async function rcWithReason(res, resend) {
  if (!res || res.success || !res.needsReason) return res;
  if (typeof flowWithReason !== 'function' && typeof loadLib === 'function') { try { await loadLib('js/flow-reason.js'); } catch (e) { /* below */ } }
  return typeof flowWithReason === 'function' ? flowWithReason(res, resend) : res;
}

async function saveReceiving() {
  if (!rcCurrent) { flowMsg('formMsg', 'Select a purchase order first.', false); return; }
  const items = collectItems();
  if (!items.length) { flowMsg('formMsg', 'Nothing to receive.', false); return; }
  const btn = document.getElementById('saveBtn');
  const payload = {
    poNo: rcCurrent.poNo, supplier: rcCurrent.supplier, currency: rcCurrent.currency || 'PHP',
    date: document.getElementById('date').value, receivedBy: rcSession.name,
    duties: rcShip.duties, vat: rcShip.vat, delivery: rcShip.delivery, other: rcShip.other,
    items: JSON.stringify(items),
    clientRef: flowClientRef()                              // idempotent create (safe retry)
  };
  // A320 — the books' fields (an older backend ignores them)
  const _v = (id) => { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
  if (flowNum(_v('rcReceiptRate')) > 0) payload.receiptRate = flowNum(_v('rcReceiptRate'));
  if (_v('shipImportEntry')) payload.importEntryNo = _v('shipImportEntry');
  if (flowNum(_v('shipDutiable')) > 0) payload.dutiableValue = flowNum(_v('shipDutiable'));
  if (_v('shipRelease')) payload.importReleaseDate = _v('shipRelease');
  if (_v('shipTin')) payload.supplierTin = _v('shipTin');
  if (_v('shipSi')) payload.siNo = _v('shipSi');
  if (typeof rcChecklist === 'function' && await rcO2cReady()) payload.collect = true;   // A427 E1 — every question in one answer
  if (typeof rcSameDayPayload === 'function') Object.assign(payload, rcSameDayPayload());   // A427 E2
  const sdFile = typeof rcSameDayFile === 'function' ? rcSameDayFile() : null;            // A428 — its signed receipt, sent after the save
  const busy = typeof flowSaving === 'function' ? flowSaving(btn, { msg: 'formMsg', words: ['Receiving…', 'Still receiving…'] })   // A430 S4
    : { trip: p => p, stage(t) { btn.textContent = t; }, done(l) { btn.disabled = false; btn.textContent = l; } };
  btn.disabled = true;
  try {
    let res = await busy.trip(postFlow('createReceiving', payload));
    const extra = {};
    /* A427 E1 — FlowAPI 206 answers every question at once: the item picker first (it is a search), then one
       checklist, then ONE save with everything. Anything an older backend asks goes down the old path below. */
    for (let round = 0; round < 4 && !res.success && ((res.asks && res.asks.length) || (res.needsItem && res.needsItem.length)); round++) {
      if (res.needsItem && res.needsItem.length && typeof ipPick === 'function') {
        const inv = await fetchFlow('getInventory').then(r => (r && r.data) || []).catch(() => []);
        const picks = await ipPick(res.needsItem, { what: 'receiving', stock: inv });
        if (!picks) { flowMsg('formMsg', 'Receiving cancelled: nothing was saved.', false); return; }
        payload.items = JSON.stringify(JSON.parse(payload.items).map((it, i) => picks[i] !== undefined ? Object.assign({}, it, { pick: picks[i] }) : it));
      }
      if (res.asks && res.asks.length) {
        busy.stage('Waiting for your answers…');
        const ans = await rcChecklist(res.asks, extra);
        if (!ans) { flowMsg('formMsg', 'Not received yet: nothing was saved. Press Receive again to answer the questions.', false); return; }
        if (ans.attach) {
          flowMsg('formMsg', 'Attach ' + ans.attach.join(', ') + ' in the Documents window, then press Receive again.', false);
          if (typeof flowOpenShipmentDocs === 'function') await flowOpenShipmentDocs(rcCurrent.poNo, ans.attach);
          return;
        }
        Object.assign(extra, ans);
        busy.stage('Receiving…');
      }
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    /* A195: the document gate has existed since A171 but no client ever handled its refusal — it
       surfaced as a bare error with no way to act on it and no override, unlike every other guard
       here. Now it names what is missing and opens the Docs window on the shipment. */
    if (!res.success && res.missingDocs && res.missingDocs.length) {
      /* A220 — and it still had no override. The server has accepted `confirmNoDocs` since A195 and
         NO CLIENT HAS EVER SENT IT, so a gap could only ever be resolved by producing the file.
         That is fine when the file exists. It is a hard freeze when it cannot: reclassifying an order
         to International newly demands six documents a supplier may be unable to produce, and there
         was no way past. Offer the documents window first — that is the right answer nearly always —
         and let someone proceed on the record when it is not.
         A416 — the choice is now three NAMED buttons in the page. Two OK/Cancel pop-ups where Cancel
         meant "go ahead" ended, for Gayle on 2026-52 ABASCO (28 Nov), in a bare "Receiving cancelled."
         with the missing document no longer on screen; window.confirm can also be blocked outright,
         which answers Cancel without showing anything. Going back now leaves the reason in place. */
      const docs = res.missingDocs, one = docs.length === 1;
      const pick = await rcChoose({
        title: one ? 'One document is missing' : docs.length + ' documents are missing',
        message: 'Before ' + rcCurrent.poNo + ' goes into inventory, this order needs:',
        items: docs,
        choices: [
          { id: 'attach', label: one ? 'Attach it now' : 'Attach them now', primary: true },
          { id: 'without', label: one ? 'Receive without it' : 'Receive without them' },
          { id: 'back', label: 'Go back' }]
      });
      if (pick === 'attach') {
        flowMsg('formMsg', 'Attach ' + docs.join(', ') + ' in the Documents window, then click Receive & Update Inventory again.', false);
        if (typeof flowOpenShipmentDocs === 'function') await flowOpenShipmentDocs(rcCurrent.poNo, docs);
        return;
      }
      if (pick !== 'without') {
        flowMsg('formMsg', 'Not received yet. Missing: ' + docs.join(', ') + '. Attach ' + (one ? 'it' : 'them') +
          ' under Docs, or click Receive again and choose "Receive without ' + (one ? 'it' : 'them') + '".', false);
        return;
      }
      extra.confirmNoDocs = true;
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    // A158: the PO was already received — confirm only if this is a genuine additional delivery.
    if (!res.success && res.alreadyReceived) {
      const pick = await rcChoose({ title: 'Already received', message: res.message,
        choices: [{ id: 'go', label: 'Record an additional delivery', primary: true }, { id: 'back', label: 'Go back' }] });
      if (pick !== 'go') { flowMsg('formMsg', 'Not received: ' + res.message, false); return; }
      extra.additional = true;
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    // A158: only part of the payable is paid, so every unit would be costed at that fraction.
    if (!res.success && res.partialPay) {
      const pick = await rcChoose({ title: 'Only part of this order is paid', message: res.message,
        choices: [{ id: 'go', label: 'Receive at the reduced cost' }, { id: 'back', label: 'Go back', primary: true }] });
      if (pick !== 'go') { flowMsg('formMsg', 'Not received — record the balance in AP Aging first.', false); return; }
      extra.confirmPartialPay = true;
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    // A145: the backend blocks receiving with no AP payment (a ₱0 cost basis). Offer an explicit override.
    if (!res.success && res.unpaid) {
      const pick = await rcChoose({ title: 'No payment recorded yet', message: res.message,
        choices: [{ id: 'go', label: 'Receive at ₱0 cost' }, { id: 'back', label: 'Go back', primary: true }] });
      if (pick !== 'go') { flowMsg('formMsg', 'Not received — record the AP payment first.', false); return; }
      extra.confirmUnpaid = true;
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    /* A387 — the server would not guess which stock row a line is, and saved nothing. Ask, then send the same
       receiving again (with every confirmation already given) and each line's pick: an item, or "new item". */
    for (let ask = 0; ask < 2 && !res.success && res.needsItem && res.needsItem.length && typeof ipPick === 'function'; ask++) {
      const inv = await fetchFlow('getInventory').then(r => (r && r.data) || []).catch(() => []);
      const picks = await ipPick(res.needsItem, { what: 'receiving', stock: inv });
      if (!picks) { flowMsg('formMsg', 'Receiving cancelled: nothing was saved.', false); return; }
      payload.items = JSON.stringify(JSON.parse(payload.items).map((it, i) => picks[i] !== undefined ? Object.assign({}, it, { pick: picks[i] }) : it));
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    /* A426 — a new order's goods arrive on one of its shipments. With several live the server will not guess:
       pick it here, and the same receiving goes again naming it. */
    if (!res.success && res.needsShipment && res.needsShipment.length) {
      const sid = await rcPickShipment(res.needsShipment);
      if (!sid) { flowMsg('formMsg', 'Not received yet: choose the shipment these goods came on.', false); return; }
      extra.shipmentId = sid;
      res = await busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra)));
    }
    // A426 — an unapproved PO or a date rule: the recorded reason, then the same receiving (same clientRef)
    res = await rcWithReason(res, more => busy.trip(postFlow('createReceiving', Object.assign({}, payload, extra, more))));
    if (!res.success) throw new Error(res.message);
    /* A429 — received when the save answers: the form clears and says so at once. The lists are read again behind
       that, and so is the signed receipt sent (A428: it goes up with the delivery); the button was held for both. */
    const done = `${res.message} (${res.mrNo})`;
    resetForm();                                           // A427 E4 — the reset used to hide the message it followed
    Promise.all([loadAP(), loadReceiving()]).catch(() => {});
    if (res.drNo && sdFile) {
      flowMsg('formMsg', done + ' Attaching the signed receipt…', true);
      flowAttachFile('Delivery', res.drNo, 'delivered_client', sdFile).then(
        up => flowMsg('formMsg', `${flowReceiptSaid(res.message, up)} (${res.mrNo})`, true, up && up.ok ? undefined : { stay: true }),
        () => flowMsg('formMsg', done + ' The signed receipt was not attached: attach it on the delivery (Sales Orders → Deliveries).', false, { stay: true }));
    } else flowMsg('formMsg', done, true, res.drNo || res._slow ? { stay: true } : undefined);   // a next step stays (A430: and a slow answer)
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { busy.done('Receive & Update Inventory'); }
}

function resetForm() {
  rcCurrent = null; rcPoTotalFC = 0; rcPaidPHP = 0;
  rcShip = { duties: 0, vat: 0, delivery: 0, other: 0 };
  document.getElementById('loadPO').value = '';
  document.getElementById('supplier').value = '';
  document.getElementById('currency').value = '';
  rcRateNote(null);                                        // A426 — back to the plain label
  if (typeof rcSameDayShow === 'function') rcSameDayShow(null);
  syncShipDisplay();
  document.getElementById('date').value = flowToday();
  document.getElementById('itemRows').innerHTML = '';
  document.getElementById('grandTotal').textContent = '0.00';
  document.getElementById('formMsg').style.display = 'none';
}

/** A429 — by date, newest first; the same day by MR number, highest first. A copy: rcMRs keeps the server's order. */
function rcNewestFirst(list) {
  return (list || []).slice().sort((a, b) => String(flowDate(b.date)).localeCompare(String(flowDate(a.date))) ||
    String(b.mrNo).localeCompare(String(a.mrNo), undefined, { numeric: true }));
}
async function loadReceiving() {
  const c = document.getElementById('listContainer');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const res = await fetchFlow('getReceiving');
    const list = (res && res.data) || [];
    rcMRs = list;
    if (!list.length) { c.innerHTML = flowEmpty('No receiving records yet.', ['Receive goods', 'loadPO']); return; }
    const shown = rcNewestFirst(list);   // A429 — the one just received is at the top (the sheet's order is oldest first)
    /* A432 — 4.1: the shared list (this month first, 25 a page); VAT, shipping and the items are in the details. */
    hxList('listContainer', {
      key: 'receiving', rows: shown, ref: m => m.mrNo, date: m => m.date, party: m => m.supplier, partyLabel: 'Supplier',
      cols: [
        { h: 'MR No', v: m => flowEsc(m.mrNo) },
        { h: 'PO', v: m => m.poNo ? flowEsc(m.poNo) : '<span style="color:var(--hx-ink-3);">no PO</span>' },
        { h: 'Date', v: m => flowDate(m.date) },
        { h: 'Supplier', v: m => flowEsc(m.supplier), wrap: true },
        { h: 'Items', v: m => String((m.items || []).length), num: true, phone: false, say: 'Items' }
      ],
      title: m => 'Receiving ' + m.mrNo,
      detail: m => hxListDL([
        ['Purchase order', flowEsc(m.poNo)], ['Date', flowDate(m.date)], ['Supplier', flowEsc(m.supplier)],
        ['VAT', flowMoney(m.vat, 'PHP')], ['Shipping', flowMoney(m.totalShipping, 'PHP')],
        ['Items', (m.items || []).map(it => flowEsc((it.qty != null ? it.qty + ' × ' : '') + (it.itemName || it.itemNo || ''))).join('<br>')]
      ]),
      main: m => ({ label: 'Docs', run: () => openDocsModal('Receiving', String(m.mrNo)) }),
      moreIsDetail: true
    });
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
  finally { setTimeout(() => flowFitScroll('listContainer'), 0); }   // A268: size the list to the window
}

// A268 — keep the locked list sized when the window changes.
window.addEventListener('resize', hxRaf(() => flowFitScroll('listContainer')));   // A304: one measure per frame
