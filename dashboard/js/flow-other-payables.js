/* flow-other-payables.js — Type 'Other' payment requests for expenses / other payables.
   Manual entry (no PO). Approval: Admin → Management → Director, then marked Paid with proof
   by the director (bank/online transfers) or accounting (cheque, cash, telegraphic transfer).
   Reuses the legacy PRF PDF via /flow/payment-request-pdf. */

let prSession = null, prCanCreate = false, prList = [];

document.addEventListener('DOMContentLoaded', async () => {
  prSession = requireOversight();           // admin/accounting/management/director
  if (!prSession) return;
  prCanCreate = prSession.role === 'admin' || prSession.role === 'accounting';
  renderNavbar('flow-other-payables');
  if (typeof renderFlowNav === 'function') renderFlowNav('flow-other-payables.html');
  if (!prCanCreate) document.getElementById('formCard').style.display = 'none';
  else flowFormFold({ label: 'New other payable' });   // A432 — the list first, one New button
  await prInitPayGate();   // A156: Mark Paid only once the backend is v92
  await loadPRs();
});

async function savePR() {
  const payee = document.getElementById('payee').value.trim();
  const amount = flowNum(document.getElementById('amount').value);
  if (!payee) { flowMsg('formMsg', 'Payee is required.', false); return; }
  if (!(amount > 0)) { flowMsg('formMsg', 'Enter an amount greater than zero.', false); return; }
  const editing = document.getElementById('prNo').value;
  const payload = {
    prNo: editing || (document.getElementById('prNoInput').value || '').trim(),
    type: 'Other', payee, amount,
    purpose: document.getElementById('purpose').value.trim(),
    department: document.getElementById('department').value.trim(),
    bankName: document.getElementById('bankName').value.trim(),
    accountName: document.getElementById('accountName').value.trim(),
    accountNumber: document.getElementById('accountNumber').value.trim(),
    paymentMethod: document.getElementById('paymentMethod').value,
    dueDate: document.getElementById('dueDate').value,
    remarks: document.getElementById('remarks').value.trim(),
    createdBy: prSession.name,
  };
  const btn = document.getElementById('saveBtn'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const res = await postFlow(editing ? 'updatePaymentRequest' : 'createPaymentRequest', payload);
    if (!res.success) throw new Error(res.message);
    const finalNo = res.prNo || payload.prNo;
    resetForm();
    await loadPRs();
    // The refetch right after a write can return the PRE-save row (Sheets read-after-write
    // staleness) — and the PDF is built from this list, so a stale row would print the old
    // amount/payee/bank. Overwrite the entry with what we KNOW was just saved.
    prPatchLocal(finalNo, payload);
    // Keep the saved PDF honest: it is derived entirely from these fields (no attachments), so
    // re-rendering after every save is lossless and stops the stored PDF from going stale.
    const refreshed = await prAutoRefreshPdf(finalNo);
    flowMsg('formMsg', `${res.message}${refreshed ? ' · PDF updated to match.' : ''}`, true);
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Save Payment Request'; }
}

/** Overwrite (or insert) the prList entry with the values we KNOW were just written, then repaint.
 *  Mirrors the proven qPatchLocal fix on the quotations page. */
function prPatchLocal(no, saved) {
  const i = prList.findIndex(r => String(r.prNo) === String(no));
  const base = i >= 0 ? prList[i] : { prNo: no, status: 'Draft', createdBy: prSession.name, currency: 'PHP' };
  const rec = Object.assign({}, base, saved, { prNo: no });
  if (saved && saved.amount !== undefined) rec.amount = flowNum(saved.amount);
  if (i >= 0) prList[i] = rec; else prList.unshift(rec);
  try { _flowCacheClear(); } catch (e) { /* best-effort */ }
  renderPRs();
}

function resetForm() {
  ['prNo', 'payee', 'amount', 'bankName', 'accountName', 'accountNumber', 'department', 'prNoInput', 'purpose', 'remarks', 'dueDate'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const pni = document.getElementById('prNoInput'); if (pni) pni.disabled = false;
  document.getElementById('formTitle').textContent = 'New Payment Request (Other Payables)';
  document.getElementById('formMsg').style.display = 'none';
}

async function loadPRs() {
  const c = document.getElementById('listContainer');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const res = await fetchFlow('getPaymentRequests', { type: 'Other' });
    prList = (res && res.data) || [];
    renderPRs();
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
}

/** Still in play: everything before it is paid or rejected. */
function prIsOpen(r) {
  const st = String(r.status || 'Draft');
  return st !== 'Paid' && st !== 'Rejected';
}
function prHead() {
  return `<thead><tr><th>PR No</th><th>Payee</th><th class="num">Amount</th><th>Status</th><th>Due</th><th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead>`;
}
function prApplyFilter() { renderPRs(); }

/* Paint from prList (no refetch) so a local patch repaints immediately.
   A157: open requests with a totals footer, settled ones collapsed below, and every KPI computed from
   the open rows this render just listed — the cards used to come from a separate one-shot fetch that
   never re-ran, so they could disagree with the list underneath. */
function renderPRs() {
  const c = document.getElementById('listContainer');
  if (!c) return;
  flowLedgerInjectCss();
  if (!prList.length) { c.innerHTML = '<p class="flow-empty">No payment requests yet.</p>'; prUpdateKpis([]); return; }
  flowLedgerBuildPeriod(prList, 'createdAt', 'opYear', 'opMonth');
  const rows = flowLedgerFilterPeriod(prList, 'createdAt', 'opYear', 'opMonth');
  const { open, history } = flowLedgerSplit(rows, prIsOpen);

  /* A432 — newest first, 25 a page; the totals row covers every open payable of the period. */
  const newest = (a, b) => String(flowDate(b.createdAt) || '').localeCompare(String(flowDate(a.createdAt) || '')) || String(b.prNo).localeCompare(String(a.prNo), undefined, { numeric: true });
  open.sort(newest); history.sort(newest);
  const pg = hxPage('opOpen', open, 'renderPRs'), hp = hxPage('opHist', history, 'renderPRs');
  opShown = {}; pg.rows.concat(hp.rows).forEach(r => { opShown[String(r.prNo)] = r; });
  const openTable = open.length
    ? `<table class="flow-table hx-l-table">${prHead()}<tbody>${pg.rows.map(prRow).join('')}${flowLedgerFootRow([{ at: 2, value: flowMoney(open.reduce((t, r) => t + flowNum(r.amount), 0), 'PHP') }], 6, open.length > HX_LIST_PAGE ? 'Total (all ' + open.length + ' open)' : '')}</tbody></table>${pg.pager}`
    : '<p class="flow-empty">No open payables in this period.</p>';
  const histTable = history.length
    ? `<table class="flow-table hx-l-table">${prHead()}<tbody>${hp.rows.map(prRow).join('')}</tbody></table>${hp.pager}` : '';

  c.innerHTML =
    `<div class="lv-sec-title">Open payables <span class="lv-sub">· ${open.length} listed · the totals above cover exactly these</span></div>`
    + openTable
    + flowLedgerHistoryBlock({
        title: 'Paid & rejected payables',
        count: history.length,
        subtotalLabel: 'paid',
        subtotal: history.filter(r => String(r.status) === 'Paid').reduce((t, r) => t + flowNum(r.amount), 0),
        tableHtml: histTable
      });
  prUpdateKpis(open);
}

function prUpdateKpis(open) {
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const today = flowToday();
  const wk = new Date(today + 'T00:00:00'); wk.setDate(wk.getDate() + 7);
  const weekEnd = `${wk.getFullYear()}-${String(wk.getMonth() + 1).padStart(2, '0')}-${String(wk.getDate()).padStart(2, '0')}`;
  set('kpiOutstanding', flowMoney((open || []).reduce((t, r) => t + flowNum(r.amount), 0), 'PHP'));
  set('kpiDueWeek', (open || []).filter(r => {
    const d = flowDate(r.dueDate); return d && d >= today && d <= weekEnd;
  }).length);
  set('kpiOpenCount', (open || []).length);
  set('kpiApprovedMonth', prList.filter(r => String(r.status) === 'Paid').length);
}

function prRow(r) {
  /* A432 — five columns and one action; the purpose, approvals, PDF and every other action are in the details. */
  const st = r.status || 'Draft';
  const note = (st === 'Rejected' && r.approvalNote) ? `<div style="font-size:0.72rem;color:var(--hx-red);margin-top:0.2rem;">✕ ${flowEsc(r.approvalNote)}</div>` : '';
  const appr = [r.adminApprovedBy ? 'Admin ✓' : (r.acctApprovedBy ? 'Acct ✓' : ''),
    r.mgmtApprovedBy ? 'Mgmt ✓' : '', r.dirApprovedBy ? 'Dir ✓' : '',
    r.paidBy ? 'Paid ✓' : '']
    .filter(Boolean).join(' · ') || '<span style="color:var(--hx-ink-3);">—</span>';
  const id = JSON.stringify(String(r.prNo)).replace(/"/g, '&quot;');
  const B0 = (fn) => fn;
  const main = prApprovalActions(r, B0) ? ['prApprove', 'Approve'] : prPayActions(r, B0) ? ['prMarkPaid', 'Mark Paid']
    : (prCanCreate && (st === 'Draft' || st === 'Rejected')) ? ['prSubmit', 'Submit'] : ['prGenPdf', 'PDF'];
  return `<tr class="hx-l-row" tabindex="0" onclick="opOpenRow(${id})" onkeydown="if(event.key==='Enter'){opOpenRow(${id})}"><td>${flowEsc(r.prNo)}</td><td class="hx-l-wrap">${flowEsc(r.payee)}<div class="ar-sub">${flowEsc(r.purpose)}</div></td>
    <td class="num">${flowMoney(r.amount, 'PHP')}</td><td>${flowStatusBadge(st)}${note}<div class="ar-sub">${appr}</div></td>
    <td>${r.dueDate ? flowDate(r.dueDate) : '<span style="color:var(--hx-ink-3);">—</span>'}</td>
    <td class="hx-l-act"><button type="button" class="hx-l-main" onclick="event.stopPropagation();${main[0]}(${id})">${main[1]}</button><button type="button" class="hx-l-more" aria-label="More for ${flowEsc(r.prNo)}" onclick="event.stopPropagation();opOpenRow(${id})">•••</button></td></tr>`;
}
let opShown = {};
function opOpenRow(no) {
  const r = opShown[String(no)] || prList.filter(x => String(x.prNo) === String(no))[0];
  if (!r) return;
  const acts = prActions(r).replace(/onclick='/g, "onclick='hxDetailClose();");
  hxDetail('Payment request ' + r.prNo, hxListDL([
    ['Payee', flowEsc(r.payee)], ['Purpose', flowEsc(r.purpose)], ['Amount', flowMoney(r.amount, 'PHP')],
    ['Status', flowStatusBadge(r.status || 'Draft')], ['Method', flowEsc(r.paymentMethod)], ['Due', r.dueDate ? flowDate(r.dueDate) : ''],
    ['Approvals', [r.adminApprovedBy ? 'Admin: ' + flowEsc(r.adminApprovedBy) : (r.acctApprovedBy ? 'Accounting: ' + flowEsc(r.acctApprovedBy) : ''),
      r.mgmtApprovedBy ? 'Management: ' + flowEsc(r.mgmtApprovedBy) : '', r.dirApprovedBy ? 'Director: ' + flowEsc(r.dirApprovedBy) : '',
      r.paidBy ? 'Paid: ' + flowEsc(r.paidBy) : ''].filter(Boolean).join('<br>')],
    ['PDF', prPdfCell(r)]
  ]) + `<div class="pr-acts">${acts}</div>`, []);
}

/** The stored PDF is a file on Drive — it only changes when it is regenerated. Saving auto-refreshes
 *  it, but if that best-effort refresh ever fails, flag the link rather than let a stale document
 *  pass for a current one. */
function prPdfStale(r) {
  if (!r.pdfLink) return false;
  if (r.pdfAt) return false;                       // refreshed in this session
  const upd = r.updatedAt ? new Date(r.updatedAt).getTime() : 0;
  const crt = r.createdAt ? new Date(r.createdAt).getTime() : 0;
  return upd > 0 && crt > 0 && (upd - crt) > 60000;  // edited well after creation
}
function prPdfCell(r) {
  if (!r.pdfLink) return '<span style="color:var(--hx-ink-3);">—</span>';
  const stale = prPdfStale(r);
  const title = stale
    ? "This saved PDF may predate the latest edit — click PDF to regenerate it."
    : 'The saved PDF matches this request.';
  return `<a href="${flowEsc(r.pdfLink)}" target="_blank" class="link-btn"${stale ? ' style="color:var(--hx-warn);"' : ''} title="${title}">${stale ? '⚠ ' : ''}View</a>`;
}

function prActions(r) {
  const no = flowEsc(r.prNo), st = r.status || 'Draft', role = prSession.role;
  const B = (fn, label, cls) => `<button class="link-btn ${cls || ''}" onclick='${fn}' style="margin-left:0.4rem;">${label}</button>`;
  let a = `<button class="link-btn" onclick='prGenPdf("${no}")'>PDF</button>` + B(`openDocsModal("Payment Request","${no}")`, 'Docs');
  const editable = st === 'Draft' || st === 'Rejected';
  if (prCanCreate && editable) a += B(`prSubmit("${no}")`, 'Submit') + B(`prEdit("${no}")`, 'Edit') + (hxMayDelete() ? B(`prDelete("${no}")`, 'Delete', 'del-btn') : '');   // A399
  // In flight or already approved? Correcting it means re-opening it — which drops every approval,
  // so an amended payee/amount/bank account can never inherit the old sign-offs.
  if (prCanCreate && !editable) a += B(`prRevise("${no}")`, 'Revise');
  a += prApprovalActions(r, B);
  a += prPayActions(r, B);
  return a;
}

async function _prAct(action, no, extra) {
  try { const res = await postFlow(action, Object.assign({ prNo: no }, extra || {})); if (!res.success) throw new Error(res.message); await loadPRs(); }
  catch (e) { alert(e.message); }
}
async function prSubmit(no) {
  // A144: require a supporting document before the payment request advances to approval.
  if (typeof flowHasDoc === 'function' && !(await flowHasDoc('Payment Request', no))) {
    alert('Attach a supporting document before submitting ' + no + '. Opening the Docs window…');
    // A195: preset the type — this prompt used to open the box untyped (see flow-purchase-orders.js).
    openDocsModal('Payment Request', no, 'Supporting documents · ' + no, 'proof of payment');
    return;
  }
  if (await flowConfirm('Submit ' + no + ' for approval (Admin → Management → Director)?')) _prAct('submitPaymentRequest', no);
}
function prApprove(no) { _prAct('approvePaymentRequest', no); }
async function prReject(no) { const reason = await flowPrompt('Reason for rejecting ' + no + ' (optional):', ''); if (reason === null) return; _prAct('rejectPaymentRequest', no, { reason }); }
async function prDelete(no) { if (await flowConfirm('Delete payment request ' + no + '?')) _prAct('deletePaymentRequest', no); }

function prEdit(no) {
  const r = prList.find(x => x.prNo === no); if (!r) return;
  document.getElementById('prNo').value = r.prNo;
  document.getElementById('payee').value = r.payee || '';
  document.getElementById('amount').value = r.amount || '';
  document.getElementById('bankName').value = r.bankName || '';
  document.getElementById('accountName').value = r.accountName || '';
  document.getElementById('accountNumber').value = r.accountNumber || '';
  flowFillFullAccount('accountNumber', { prNo: r.prNo });   // A432 — the list has only the last 4
  document.getElementById('paymentMethod').value = r.paymentMethod || 'Bank Transfer';
  document.getElementById('department').value = r.department || '';
  document.getElementById('dueDate').value = flowDate(r.dueDate) || '';
  document.getElementById('purpose').value = r.purpose || '';
  document.getElementById('remarks').value = r.remarks || '';
  const pni = document.getElementById('prNoInput'); pni.value = r.prNo; pni.disabled = true;
  document.getElementById('formTitle').textContent = 'Edit ' + r.prNo;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Reopen a submitted/approved request so it can be corrected. Every approval is cleared server-side,
 *  so the revised request must be approved again before it can be paid. */
async function prRevise(no) {
  if (!await flowConfirm(`Reopen ${no} for revision?\n\nIt returns to Draft and ALL approvals (Accounting, Management, Director) are cleared — it must be approved again before payment.`)) return;
  const reason = await flowPrompt('Reason for the revision (optional — e.g. "wrong account number"):', '');
  if (reason === null) return;
  try {
    const res = await postFlow('revisePaymentRequest', { prNo: no, reason });
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not reopen this payment request.');
    await loadPRs();
    prEdit(no);                 // land in the form, prefilled and ready to correct
  } catch (e) { alert(e.message); }
}

/** The PRF payload for a record — one source of truth for both manual and automatic generation. */
function prPdfPayload(r) {
  return {
    prNo: r.prNo, requestDate: flowDate(r.createdAt), requestedBy: r.createdBy, department: r.department,
    purpose: r.purpose, payee: r.payee, bankName: r.bankName, accountName: r.accountName,
    accountNumber: r.accountNumber, paymentMethod: r.paymentMethod, currency: r.currency || 'PHP',
    amount: r.amount, dueDate: flowDate(r.dueDate), remarks: r.remarks,
  };
}

/** Render the PRF and store it on the record. `background` suppresses the preview tab (used by the
 *  save path). Returns the Drive link, or '' when the Drive save was skipped. */
async function prRenderPdf(r, background) {
  const resp = await fetch('/flow/payment-request-pdf', {
    method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(prPdfPayload(r))
  });
  if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.message || 'PDF generation failed.'); }
  const blob = await resp.blob();
  if (!background) window.open(URL.createObjectURL(blob), '_blank');
  const b64 = await blobToBase64(blob);
  const save = await postFlow('savePaymentRequestPDF', {
    prNo: r.prNo, pdfBase64: b64, fileName: 'Payment_Request_' + r.prNo + '.pdf'
  }).catch(() => null);
  return (save && save.link) || '';
}

/** Silently re-render the stored PDF so it always matches the record. Lossless — the PRF is built
 *  purely from these fields, nothing is attached that could be lost. Best-effort. */
async function prAutoRefreshPdf(no) {
  const r = prList.find(x => String(x.prNo) === String(no));
  if (!r) return false;
  try {
    const link = await prRenderPdf(r, true);
    if (!link) return false;
    r.pdfLink = link;
    r.pdfAt = Date.now();      // local freshness marker for the stale badge
    renderPRs();
    return true;
  } catch (e) { return false; }
}

async function prGenPdf(no) {
  const r = prList.find(x => x.prNo === no); if (!r) return;
  try {
    const link = await prRenderPdf(r, false);
    if (link) { r.pdfLink = link; r.pdfAt = Date.now(); }
    loadPRs();
  } catch (e) { alert(e.message); }
}
