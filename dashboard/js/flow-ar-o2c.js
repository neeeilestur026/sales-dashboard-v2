/* flow-ar-o2c.js — A426: receivables under the new way of recording orders (FlowAPI 205).
   Loaded by flow-ar-aging.js (arO2CLoad) only when getARAging answers o2c, and it runs in that page's scope: arData,
   arAdv, arBook, arSession, arIsOpen, loadAR and the Record Collection form's lists. Nothing here runs while o2c is off.
     · the Client received date per invoice (setInvoiceReceived), the due-date note and days late;
     · G1 one payment over several invoices of one customer (recordCollectionBatch);
     · G2 customer advances: the list per customer, record, apply to an invoice, void with a reason. */
function arR2(v) { return Math.round(flowNum(v) * 100) / 100; }
/** Days late as a chip, red past 30; a dash when it is not late. */
function arLate(n) {
  n = flowNum(n);
  return n > 0 ? `<span class="ar-follow${n > 30 ? ' missed' : ''}">${n} day${n === 1 ? '' : 's'}</span>` : '<span style="color:var(--hx-ink-3);">—</span>';
}
/** Why the due date is what it is, in the words a person uses (the server's flag, phrase by phrase). */
const AR_DUE_NOTES = { 'from the invoice date (received date not entered)': 'Counted from the invoice date: received date not entered',
  'no terms on file: 30 days': '30 days assumed: no terms on file' };
function arDueNote(flag) { return String(flag || '').split('; ').filter(Boolean).map(f => AR_DUE_NOTES[f] || f).join(' · '); }
/** The day the client received the invoice: a date box for accounting, admin and the director; text for the others. */
function arRecvCell(r) {
  if (!String(r.invNo || '').trim()) return '<span style="color:var(--hx-ink-3);">—</span>';
  if (!arO2CPay()) return r.clientReceived ? flowEsc(flowDate(r.clientReceived)) : '<span style="color:var(--hx-ink-3);">not entered</span>';
  return `<input type="date" class="f-recv" value="${flowEsc(flowDate(r.clientReceived))}" max="${flowToday()}" data-inv="${flowEsc(r.invNo)}"
    onchange="arSetReceived(this)" aria-label="Day the client received ${flowEsc(r.invNo)}" title="The day the client received the invoice; the due date can count from it">`;
}
async function arSetReceived(el) {
  const invNo = el.dataset.inv;
  if (!el.value) return;
  el.disabled = true;
  try {
    const res = await postFlow('setInvoiceReceived', { invNo, date: el.value });
    if (!res || !res.success) throw new Error((res && res.message) || 'Not saved.');
    flowMsg('msg', invNo + ': ' + res.message, true);
    await loadAR();   // the due date may have moved with it
  } catch (e) { flowMsg('msg', invNo + ': ' + e.message, false); el.disabled = false; }
}
function arO2CBar() {
  return arO2CPay() ? `<div class="flow-actions" style="margin:0 0 0.75rem;">
    <button type="button" class="btn btn-sm btn-primary primary" onclick="arBatchOpen()">Record one payment for several invoices</button>
    <button type="button" class="btn btn-sm btn-secondary" onclick="arAdvOpen()">Record an advance</button></div>` : '';
}

/* One sheet for the new forms (a bottom sheet on phones): the fields, one action, Cancel. Esc, the backdrop and Cancel
   close it; the dialog it may open on top (the reason) is moved above it first, since both share one layer. */
function arTop(id) { const e = document.getElementById(id); if (e) document.body.appendChild(e); }
function arSheet(title, sub, body, okLabel, onOk) {
  let ov = document.getElementById('arO2CSheet');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'arO2CSheet'; ov.className = 'flow-modal-overlay';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'arO2CTitle');
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov || (e.target.closest && e.target.closest('[data-close]'))) arSheetClose(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ov.classList.contains('open') && !(e.target.closest && e.target.closest('#flowReasonModal'))) arSheetClose();
    });
  }
  ov._back = document.activeElement;
  ov.innerHTML = `<div class="flow-modal" style="max-width:680px;"><h3 id="arO2CTitle">${flowEsc(title)}</h3><div class="sub">${sub}</div>${body}
    <div id="arO2CMsg" class="flow-msg" style="display:none;"></div>
    <div class="flow-modal-foot"><button type="button" class="btn btn-secondary" data-close>Cancel</button>
    <button type="button" class="btn btn-primary primary" id="arO2COk">${flowEsc(okLabel)}</button></div></div>`;
  const ok = document.getElementById('arO2COk');
  ok.onclick = async () => {
    if (ok.disabled) return;
    ok.disabled = true; ok.textContent = 'Saving…';
    try { await onOk(); } finally { ok.disabled = false; ok.textContent = okLabel; }
  };
  ov.classList.add('open');
  const first = ov.querySelector('input:not([type=hidden]),select,textarea');
  if (first && first.focus) first.focus();
}
function arSheetClose() {
  const ov = document.getElementById('arO2CSheet');
  if (!ov || !ov.classList.contains('open')) return;
  ov.classList.remove('open');
  if (ov._back && ov._back.focus) try { ov._back.focus(); } catch (e) { /* the opener was redrawn */ }
}
/* Save one of the new forms. A reason the server asks for is asked once and the SAME payload (same clientRef) goes
   again with it. On success the sheet closes and the page re-reads; the reply is returned, else null. */
async function arSave(action, payload) {
  try {
    arTop('flowReasonModal');
    let res = await postFlow(action, payload);
    res = await flowWithReason(res, extra => postFlow(action, Object.assign({}, payload, extra)));
    if (!res || !res.success) throw new Error((res && res.missingDocs && res.missingDocs.length ? 'Attach first: ' + res.missingDocs.join(' · ') : res && res.message) || 'Not saved.');
    arSheetClose();
    flowMsg('msg', res.message, true);
    await loadAR();
    return res;
  } catch (e) { flowMsg('arO2CMsg', e.message, false); return null; }
}
const arOpts = id => (document.getElementById(id) || {}).innerHTML || '';   // Method and Deposited to, as Record Collection lists them

/* G1 — one cheque, deposit or receipt over several invoices of one customer (recordCollectionBatch). Each ticked line
   starts at its balance; typing the EWT takes it off the cash until the cash is typed by hand. */
let arBatchRef = '';
function arBatchOpen() {
  const custs = [...new Set(arData.filter(r => arIsOpen(r) && flowNum(r.outstanding) > 0.005).map(r => String(r.customer || '')).filter(Boolean))].sort();
  if (!custs.length) { flowMsg('msg', 'There is no open receivable to pay.', false); return; }
  arBatchRef = flowClientRef();
  arSheet('Record one payment for several invoices', 'One cheque, deposit or receipt that pays several invoices of one customer. Tick the invoices it covers.',
    `<div class="flow-form">
      <div class="full"><label for="arbCust">Customer *</label><select id="arbCust" onchange="arBatchFill()"><option value="">Choose…</option>${custs.map(c => `<option>${flowEsc(c)}</option>`).join('')}</select></div>
      <div class="full" id="arbLines"><p class="flow-empty">Choose the customer to see their open invoices.</p></div>
      <div><label for="arbDate">Date received</label><input type="date" id="arbDate" value="${flowToday()}"></div>
      <div><label for="arbMethod">Method</label><select id="arbMethod">${arOpts('collectMethod')}</select></div>
      <div><label for="arbRef">Reference No.</label><input type="text" id="arbRef" maxlength="60" placeholder="OR / deposit slip #"></div>
      <div><label for="arbDep">Deposited to</label><select id="arbDep">${arOpts('collectDepositedTo')}</select></div>
      <div><label for="arbCheque">Cheque No.</label><input type="text" id="arbCheque" maxlength="40" placeholder="if paid by cheque"></div>
      <div class="full"><label for="arbNotes">Notes</label><input type="text" id="arbNotes" maxlength="300"></div>
    </div><div class="flow-guide-line" id="arbTotal" aria-live="polite" style="margin-top:0.6rem;">Nothing ticked yet.</div>`,
    'Record the payment', arBatchSave);
  const box = document.getElementById('arbLines');
  box.addEventListener('input', arBatchSum); box.addEventListener('change', arBatchSum);
}
function arBatchFill() {
  const cust = document.getElementById('arbCust').value;
  const rows = arData.filter(r => cust && String(r.customer || '') === cust && arIsOpen(r) && flowNum(r.outstanding) > 0.005)
    .sort((a, b) => String(flowDate(a.dueDate)).localeCompare(String(flowDate(b.dueDate))));
  document.getElementById('arbLines').innerHTML = !rows.length ? '<p class="flow-empty">Choose the customer to see their open invoices.</p>'
    : `<div style="overflow-x:auto;"><table class="flow-table"><thead><tr><th></th><th>Invoice</th><th>Due</th><th class="num">Balance</th><th class="num">Cash received</th><th class="num">EWT withheld</th></tr></thead><tbody>${rows.map(r => `
      <tr data-ar="${flowEsc(r.arNo)}" data-bal="${arR2(r.outstanding)}"><td><input type="checkbox" class="arb-pick" style="width:auto;" aria-label="Pay ${flowEsc(r.invNo || r.arNo)}"></td>
      <td>${flowEsc(r.invNo || '—')}<div style="font-size:11.5px;color:var(--hx-ink-3);">${flowEsc(r.arNo)}</div></td><td>${flowDate(r.dueDate)}</td>
      <td class="num">${flowMoney(r.outstanding, 'PHP')}</td>
      <td><input type="number" step="any" min="0" class="arb-recv" data-auto="1" value="${arR2(r.outstanding)}" disabled style="width:120px;"></td>
      <td><input type="number" step="any" min="0" class="arb-ewt" placeholder="0.00" disabled style="width:100px;"></td></tr>`).join('')}</tbody></table></div>`;
  if (arBook && cust) {   // A384: Method and Deposited to start from the client's collection details
    const pre = cdPrefill(cdFind(arBook.records, cust)), m = document.getElementById('arbMethod'), d = document.getElementById('arbDep');
    if (pre.method) m.value = pre.method;
    if (pre.depositedTo && Array.prototype.some.call(d.options, o => o.value === pre.depositedTo)) d.value = pre.depositedTo;
  }
  arBatchSum();
}
function arBatchSum(e) {
  const t = e && e.target, tr = t && t.closest ? t.closest('tr[data-ar]') : null;
  if (tr && t.classList.contains('arb-pick')) tr.querySelectorAll('input[type=number]').forEach(i => { i.disabled = !t.checked; });
  if (tr && t.classList.contains('arb-recv') && e.type === 'input') t.dataset.auto = '';
  if (tr && t.classList.contains('arb-ewt')) { const c = tr.querySelector('.arb-recv'); if (c.dataset.auto) c.value = arR2(flowNum(tr.dataset.bal) - flowNum(t.value)); }
  const lines = arBatchRead(), cash = lines.reduce((s, l) => s + l.received, 0), ewt = lines.reduce((s, l) => s + l.ewt, 0);
  document.getElementById('arbTotal').textContent = lines.length
    ? `${lines.length} invoice${lines.length === 1 ? '' : 's'}: cash ${flowMoney(cash, 'PHP')} + EWT ${flowMoney(ewt, 'PHP')} = ${flowMoney(cash + ewt, 'PHP')} settled.` : 'Nothing ticked yet.';
}
function arBatchRead() {
  return arBatchLines(Array.from(document.querySelectorAll('#arbLines tr[data-ar]')).map(tr => ({ arNo: tr.dataset.ar,
    picked: tr.querySelector('.arb-pick').checked, received: tr.querySelector('.arb-recv').value, ewt: tr.querySelector('.arb-ewt').value })));
}
/** The ticked lines as the server takes them: [{arNo, received, ewt}] to the centavo. */
function arBatchLines(picks) {
  return (picks || []).filter(p => p && p.picked).map(p => ({ arNo: String(p.arNo), received: arR2(p.received), ewt: arR2(p.ewt) }));
}
/** The payment: one date, method and reference for every line; the same clientRef until it is recorded, so a resend after
    a reason, a timeout or a stop half-way finishes the same payment. A337: recorded with or without the receipt on file. */
function arBatchPayload(f, lines, clientRef) {
  const p = { date: f.date, method: f.method, ref: f.ref, lines: JSON.stringify(lines), confirmNoDocs: true, clientRef };
  ['chequeNo', 'depositedTo', 'notes'].forEach(k => { if (f[k]) p[k] = f[k]; });
  return p;
}
async function arBatchSave() {
  const lines = arBatchRead();
  if (!lines.length) { flowMsg('arO2CMsg', 'Tick the invoices this payment covers.', false); return; }
  if (lines.some(l => !(l.received > 0))) { flowMsg('arO2CMsg', 'Enter the cash received on every ticked invoice.', false); return; }
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const res = await arSave('recordCollectionBatch', arBatchPayload({ date: v('arbDate'), method: v('arbMethod'), ref: v('arbRef'),
    chequeNo: v('arbCheque'), depositedTo: v('arbDep'), notes: v('arbNotes') }, lines, arBatchRef));
  if (res) arBatchRef = '';
}

/* G2 — customer advances: money received before any invoice, kept per customer until it is applied to an invoice. */
function arAdvHtml() {
  const pay = arO2CPay(), rows = arAdv.slice().sort((a, b) => String(a.customer).localeCompare(String(b.customer)) || String(b.date).localeCompare(String(a.date)));
  const left = rows.reduce((t, a) => t + (a.status === 'Void' ? 0 : flowNum(a.remaining)), 0);
  const dim = t => `<div style="font-size:11.5px;color:var(--hx-ink-3);">${flowEsc(t)}</div>`;
  let cur = null;
  return `<div class="lv-sec-title" style="margin-top:1.25rem;">Customer advances <span class="lv-sub">· money received before an invoice · ${flowMoney(left, 'PHP')} not applied yet</span></div>` +
    (!rows.length ? '<p class="flow-empty">No advances recorded.</p>'
    : `<table class="flow-table flow-items"><thead><tr><th>Advance</th><th>Date</th><th>Order</th><th>How paid</th><th class="num">Amount</th><th class="num">Applied</th><th class="num">Left</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(a => {
      const head = a.customer !== cur ? `<tr class="l-grp"><th colspan="9" scope="rowgroup">${flowEsc(cur = a.customer)}</th></tr>` : '';
      const used = (a.applications || []).map(x => (x.invNo || x.arNo) + ' ' + flowMoney(x.amount, 'PHP')).join(', ');
      const no = flowEsc(a.advNo), live = a.status !== 'Void';
      return head + `<tr><td>${no}</td><td>${flowDate(a.date)}</td><td>${flowEsc(a.soNo || '—')}</td><td>${flowEsc([a.method, a.ref].filter(Boolean).join(' · ') || '—')}</td>
        <td class="num">${flowMoney(a.amount, 'PHP')}</td><td class="num">${flowMoney(a.applied, 'PHP')}${used ? dim('to ' + used) : ''}</td><td class="num">${flowMoney(a.remaining, 'PHP')}</td>
        <td>${flowStatusBadge(a.status)}${a.voidReason ? dim(a.voidReason) : ''}</td><td style="white-space:nowrap;">${
        pay && live && flowNum(a.remaining) > 0.005 ? `<button type="button" class="link-btn" onclick='arAdvApply("${no}")'>Apply to an invoice</button>` : ''}${
        pay && live && !(flowNum(a.applied) > 0.005) ? `<button type="button" class="link-btn del-btn" style="margin-left:0.4rem;" onclick='arAdvVoid("${no}")'>Void</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table>`);
}
let arAdvRef = '';
function arAdvOpen() {
  arAdvRef = flowClientRef();
  const list = (id, vals) => `<datalist id="${id}">${[...new Set(vals.map(v => String(v || '')).filter(Boolean))].sort().map(v => `<option value="${flowEsc(v)}">`).join('')}</datalist>`;
  arSheet('Record an advance', 'Money a customer paid before any invoice. It stays as their advance until you apply it to an invoice.',
    `<div class="flow-form">
      <div class="full"><label for="advCust">Customer *</label><input type="text" id="advCust" list="advCusts" autocomplete="off">${list('advCusts', arData.map(r => r.customer).concat(arAdv.map(a => a.customer)))}</div>
      <div><label for="advAmt">Amount received (PHP) *</label><input type="number" step="any" min="0" id="advAmt"></div>
      <div><label for="advDate">Date received</label><input type="date" id="advDate" value="${flowToday()}" max="${flowToday()}"></div>
      <div><label for="advSo">Sales order (optional)</label><input type="text" id="advSo" list="advSos" autocomplete="off">${list('advSos', arData.map(r => r.soNo))}</div>
      <div><label for="advMethod">Method</label><select id="advMethod">${arOpts('collectMethod')}</select></div>
      <div><label for="advRef">Reference No.</label><input type="text" id="advRef" maxlength="60"></div>
      <div><label for="advDep">Deposited to</label><select id="advDep">${arOpts('collectDepositedTo')}</select></div>
      <div class="full"><label for="advNotes">Notes</label><input type="text" id="advNotes" maxlength="300"></div></div>`,
    'Record the advance', async () => {
      const v = id => String((document.getElementById(id) || {}).value || '').trim();
      if (!v('advCust')) { flowMsg('arO2CMsg', 'Choose the customer.', false); return; }
      if (!(flowNum(v('advAmt')) > 0)) { flowMsg('arO2CMsg', 'Enter the amount received.', false); return; }
      if (await arSave('recordCustomerAdvance', { customer: v('advCust'), soNo: v('advSo'), amount: flowNum(v('advAmt')), date: v('advDate'),
        method: v('advMethod'), ref: v('advRef'), depositedTo: v('advDep'), notes: v('advNotes'), clientRef: arAdvRef })) arAdvRef = '';
    });
}
function arAdvApply(advNo) {
  const a = arAdv.find(x => String(x.advNo) === String(advNo));
  if (!a) return;
  const key = c => String(c || '').trim().toLowerCase();
  const rows = arData.filter(r => key(r.customer) === key(a.customer) && arIsOpen(r) && flowNum(r.outstanding) > 0.005);
  if (!rows.length) { flowMsg('msg', a.customer + ' has no open invoice to apply ' + advNo + ' to.', false); return; }
  const fit = r => arR2(Math.min(flowNum(a.remaining), flowNum(r.outstanding))), ref = flowClientRef();
  arSheet('Apply ' + advNo + ' to an invoice', `${flowEsc(a.customer)} · ${flowMoney(a.remaining, 'PHP')} of this advance is left.`,
    `<div class="flow-form"><div class="full"><label for="advAr">Invoice *</label><select id="advAr">${rows.map(r =>
      `<option value="${flowEsc(r.arNo)}" data-fit="${fit(r)}">${flowEsc((r.invNo || '—') + ' · ' + r.arNo)} · ${flowMoney(r.outstanding, 'PHP')} due</option>`).join('')}</select></div>
     <div><label for="advApAmt">Amount to apply (PHP)</label><input type="number" step="any" min="0" id="advApAmt" value="${fit(rows[0])}"></div></div>`,
    'Apply', async () => {
      const amt = flowNum(document.getElementById('advApAmt').value);
      if (!(amt > 0)) { flowMsg('arO2CMsg', 'Enter the amount to apply.', false); return; }
      await arSave('applyCustomerAdvance', { advNo, arNo: document.getElementById('advAr').value, amount: amt, clientRef: ref });
    });
  const sel = document.getElementById('advAr');
  sel.addEventListener('change', () => { document.getElementById('advApAmt').value = sel.options[sel.selectedIndex].dataset.fit; });
}
function arAdvVoid(advNo) {
  arSheet('Void ' + advNo, 'For an advance recorded by mistake. It stays on the list marked void, and its money leaves the customer’s advances.',
    `<div class="flow-form"><div class="full"><label for="advWhy">Why *</label><textarea id="advWhy" rows="3" maxlength="300" style="width:100%;"></textarea>
     <div style="font-size:12px;color:var(--hx-ink-3);margin-top:0.25rem;">At least 10 characters. Recorded with your name.</div></div></div>`,
    'Void the advance', async () => {
      const why = document.getElementById('advWhy').value.trim();
      if (why.length < 10) { flowMsg('arO2CMsg', 'Say why in at least 10 characters.', false); return; }
      await arSave('voidCustomerAdvance', { advNo, reason: why });
    });
}
