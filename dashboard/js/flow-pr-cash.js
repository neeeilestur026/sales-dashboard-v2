/* flow-pr-cash.js — A426 F3: "I paid this supplier myself" (FlowAPI 205, recordCashPurchase).
   Loaded by flow-payment-requests.js (prCashInit) only for the director, and only once getAPAging answers o2c; it runs in
   that page's scope (prSession, prRound2, loadPRs, and openDocsModal / flowIsGeneratedDoc from flow-docs.js).
   A local purchase he paid in cash, by GCash or by bank transfer: he picks the peso PO, uploads the supplier's receipt to
   the PO's documents and chooses it; the server files it as an ordinary payment request, approved and marked paid at
   once with the receipt as its proof. */
let prCashAP = [], prCashPOs = [], prCashRef = '', prCashMethod = 'cash', prCashWait = null;
function prCashStart(apRows) {
  prCashAP = apRows || [];
  if (document.getElementById('prCashCard')) return;
  const card = document.createElement('div');
  card.className = 'chart-card'; card.id = 'prCashCard';
  card.innerHTML = `<div class="flow-actions" style="margin-top:0;justify-content:space-between;"><div><h3>Paid a supplier yourself?</h3>
    <p style="font:400 12px var(--hx-text);color:var(--hx-ink-3);margin:5px 0 0;">A local purchase you paid in cash, by GCash or by bank transfer. It goes in as a paid request on its purchase order, with the receipt as proof.</p></div>
    <button type="button" class="btn btn-primary primary" onclick="prCashOpen()">Record a cash purchase I paid</button></div><div id="prCashMsg" class="flow-msg" style="display:none;"></div>`;
  const form = document.getElementById('formCard');
  if (form && form.parentNode) form.parentNode.insertBefore(card, form);
}
/** What is still owed on a PO, as the server counts it (payable less paid, over its AP rows). */
function prCashOwed(poNo) {
  return prRound2(prCashAP.filter(a => String(a.poNo) === String(poNo)).reduce((t, a) => t + flowNum(a.amountPHP) - flowNum(a.paidPHP), 0));
}
/** The PO's documents that can be the receipt: the supplier's sales invoice first, then newest first; never a PDF the system made. */
function prCashReceipts(docs) {
  const isR = d => String(d.docType || '').toLowerCase() === 'supplier sales invoice' ? 1 : 0;
  return (docs || []).filter(d => d && d.docId && !flowIsGeneratedDoc(d))
    .sort((a, b) => (isR(b) - isR(a)) || String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
}
function prCashPayload(f, clientRef) {
  return { poNo: f.poNo, amount: prRound2(flowNum(f.amount)), date: f.date, method: f.method, paidBy: f.paidBy, ref: f.ref, receiptDocId: f.receiptDocId, clientRef };
}
function prCashProblem(p) {
  if (!p.poNo) return 'Choose the purchase order.';
  if (!(p.amount > 0)) return 'Enter the amount you paid.';
  if (!p.date) return 'Enter the day you paid.';
  if (!p.paidBy) return 'Say who paid.';
  if (!p.receiptDocId) return 'Upload the supplier’s receipt to the purchase order, then choose it.';
  return '';
}
/** Send it. Above what is still owed it comes back needsConfirm 'overPay': ask, then send the SAME payload (same clientRef,
    so it is recorded once) with confirmOverPay. A reason the server asks for is asked the usual way. */
async function prCashSend(payload, ask) {
  let more = {};
  const send = extra => postFlow('recordCashPurchase', Object.assign({}, payload, more, extra || {}));
  let res = await send();
  if (res && !res.success && res.needsConfirm === 'overPay') {
    if (!(await ask(res))) return { success: false, cancelled: true, message: 'Not recorded. Check the amount.' };
    more = { confirmOverPay: true };
    res = await send();
  }
  return flowWithReason(res, send);
}
/** The over-pay question, in the sheet: stays until answered. */
function prCashConfirm(res) {
  const box = document.getElementById('pcConfirm');
  box.hidden = false;
  box.innerHTML = `${flowEsc(res.message || 'That is more than is still owed. Record it anyway?')}<div class="flow-actions" style="margin-top:8px;">
    <button type="button" class="btn btn-sm btn-secondary" data-a="0">Change the amount</button><button type="button" class="btn btn-sm btn-primary primary" data-a="1">Record it anyway</button></div>`;
  return new Promise(done => {
    prCashWait = (yes) => { prCashWait = null; box.hidden = true; box.onclick = null; done(yes); };
    box.onclick = (e) => { const b = e.target.closest && e.target.closest('[data-a]'); if (b) prCashWait(b.dataset.a === '1'); };
  });
}
async function prCashOpen() {
  const po = await fetchFlow('getPurchaseOrders').catch(() => null);
  prCashPOs = ((po && po.data) || []).filter(p => String(p.currency || 'PHP').toUpperCase() === 'PHP' && String(p.status) !== 'Rejected')
    .sort((a, b) => (flowDate(b.date) || '').localeCompare(flowDate(a.date) || ''));
  if (!prCashPOs.length) { flowMsg('prCashMsg', 'There is no peso purchase order to record a payment on.', false); return; }
  prCashRef = flowClientRef(); prCashMethod = 'cash';
  let ov = document.getElementById('prCashSheet');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'prCashSheet'; ov.className = 'flow-modal-overlay';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'pcTitle');
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov || (e.target.closest && e.target.closest('[data-close]'))) prCashClose(); });
    document.addEventListener('keydown', (e) => {
      const dm = document.getElementById('flowDocsModal');
      if (e.key !== 'Escape' || !ov.classList.contains('open') || (dm && dm.classList.contains('open')) || (e.target.closest && e.target.closest('#flowReasonModal'))) return;
      prCashClose();
    });
  }
  const today = flowToday(), owed = p => prCashOwed(p.poNo);
  ov.innerHTML = `<div class="flow-modal" style="max-width:600px;"><h3 id="pcTitle">Record a cash purchase I paid</h3>
    <div class="sub">A peso purchase order you paid yourself. The supplier’s receipt, uploaded to the order, becomes the proof of payment.</div>
    <div class="flow-form">
      <div class="full"><label for="pcPO">Purchase order *</label><select id="pcPO" onchange="prCashPick()"><option value="">Choose…</option>${prCashPOs.map(p =>
        `<option value="${flowEsc(p.poNo)}">${flowEsc(p.poNo)} — ${flowEsc(p.supplier)}${owed(p) > 0.005 ? ' · ' + flowMoney(owed(p), 'PHP') + ' still owed' : ''}</option>`).join('')}</select></div>
      <div><label for="pcAmt">Amount paid (PHP) *</label><input type="number" step="0.01" min="0" id="pcAmt"></div>
      <div><label for="pcDate">Day paid *</label><input type="date" id="pcDate" value="${today}" max="${today}"></div>
      <div class="full"><label id="pcHow">How you paid *</label><div class="pr-portion" id="pcMethod" role="group" aria-labelledby="pcHow">${[['cash', 'Cash'], ['gcash', 'GCash'], ['bank transfer', 'Bank transfer']]
        .map(([v, l]) => `<button type="button" data-m="${v}" aria-pressed="${v === 'cash'}">${l}</button>`).join('')}</div></div>
      <div><label for="pcBy">Paid by *</label><input type="text" id="pcBy" maxlength="80" value="${flowEsc(prSession.name || '')}"></div>
      <div><label for="pcRef">Reference</label><input type="text" id="pcRef" maxlength="60" placeholder="GCash or transfer ref, or OR no."></div>
      <div class="full"><label>Supplier’s receipt *</label><div class="flow-guide-line" id="pcDocBox">Choose the purchase order first.</div></div>
    </div>
    <div class="flow-guide-line bad" id="pcConfirm" hidden aria-live="polite"></div>
    <div id="pcMsg" class="flow-msg" style="display:none;"></div>
    <div class="flow-modal-foot"><button type="button" class="btn btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn btn-primary primary" id="pcOk" onclick="prCashSave()">Record it as paid</button></div></div>`;
  document.getElementById('pcMethod').onclick = (e) => {
    const b = e.target.closest && e.target.closest('[data-m]');
    if (!b) return;
    prCashMethod = b.dataset.m;
    Array.prototype.forEach.call(e.currentTarget.querySelectorAll('[data-m]'), x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
  };
  ov._back = document.activeElement;
  ov.classList.add('open');
  document.getElementById('pcPO').focus();
}
function prCashClose() {
  const ov = document.getElementById('prCashSheet');
  if (prCashWait) prCashWait(false);
  if (!ov || !ov.classList.contains('open')) return;
  ov.classList.remove('open');
  if (ov._back && ov._back.focus) try { ov._back.focus(); } catch (e) { /* redrawn */ }
}
function prCashPick() {
  const poNo = document.getElementById('pcPO').value, amt = document.getElementById('pcAmt'), owed = prCashOwed(poNo);
  if (poNo && (!amt.value || amt.dataset.auto)) { amt.value = owed > 0 ? owed : ''; amt.dataset.auto = '1'; }
  amt.oninput = () => { amt.dataset.auto = ''; };
  prCashDocs();
}
async function prCashDocs() {
  const poNo = document.getElementById('pcPO').value, box = document.getElementById('pcDocBox');
  if (!poNo) { box.textContent = 'Choose the purchase order first.'; return; }
  box.textContent = 'Looking for the receipt on ' + poNo + '…';
  const r = await fetchFlow('getDocuments', { module: 'Purchase Order', refNo: poNo }, { fresh: true }).catch(() => null);
  if (document.getElementById('pcPO').value !== poNo) return;   // the form moved on
  const docs = prCashReceipts((r && r.data) || []);
  box.innerHTML = (docs.length ? `<select id="pcDoc" aria-label="The receipt">${docs.map(d => `<option value="${flowEsc(d.docId)}">${flowEsc(d.fileName || d.docId)} · ${flowEsc(d.docType || 'no type')}${
      d.uploadedAt ? ' · ' + flowEsc(flowDate(d.uploadedAt)) : ''}</option>`).join('')}</select>` : `No receipt on ${flowEsc(poNo)} yet.`) +
    ` <button type="button" class="link-btn" onclick="prCashUpload()">${docs.length ? 'Upload another' : 'Upload the receipt'}</button>`;
}
/* The Documents window opens over this sheet (moved last, since both share one layer); when it closes the list is read again. */
function prCashUpload() {
  const poNo = document.getElementById('pcPO').value;
  if (!poNo) return;
  openDocsModal('Purchase Order', poNo, 'Supplier’s receipt · ' + poNo, 'supplier sales invoice');
  const dm = document.getElementById('flowDocsModal');
  if (!dm) return;
  document.body.appendChild(dm);
  if (!dm._pcWatch && typeof MutationObserver === 'function') {
    dm._pcWatch = new MutationObserver(() => {
      const ov = document.getElementById('prCashSheet');
      if (!dm.classList.contains('open') && ov && ov.classList.contains('open')) prCashDocs();
    });
    dm._pcWatch.observe(dm, { attributes: true, attributeFilter: ['class'] });
  }
}
async function prCashSave() {
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const payload = prCashPayload({ poNo: v('pcPO'), amount: v('pcAmt'), date: v('pcDate'), method: prCashMethod, paidBy: v('pcBy'), ref: v('pcRef'), receiptDocId: v('pcDoc') }, prCashRef);
  const why = prCashProblem(payload);
  if (why) { flowMsg('pcMsg', why, false); return; }
  const btn = document.getElementById('pcOk');
  btn.disabled = true; btn.textContent = 'Recording…';
  try {
    const rm = document.getElementById('flowReasonModal'); if (rm) document.body.appendChild(rm);
    const res = await prCashSend(payload, prCashConfirm);
    if (!res || !res.success) throw new Error((res && res.message) || 'Not recorded.');
    prCashRef = '';
    prCashClose();
    flowMsg('prCashMsg', res.message, true);
    const ap = await fetchFlow('getAPAging').catch(() => null);
    if (ap && ap.data) prCashAP = ap.data;
    await loadPRs();
  } catch (e) { flowMsg('pcMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Record it as paid'; }
}
