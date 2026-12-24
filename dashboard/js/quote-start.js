/* quote-start.js — A452 · the first screen of flow-quotations.html: what to quote next, what waits for this person, and the list
 * (js/flow-quotations.js draws the list; here each of its rows gets one next step and a More button). It also decides which
 * page opens: this one, or the page before it (flow-quotations-classic.html) while FlowAPI 217 is not pasted. */
let qpReady = null, qpDrafts = [], qpAllReady = false;

/** Called by js/flow-quotations.js instead of the old builder. */
async function qpInit(o) {
  const [v, cfg] = await Promise.all([flowVersionAtLeast(217).catch(() => false), fetchFlow('getFlowSettings').catch(() => null)]);
  if (!v || String(((cfg && cfg.data) || {}).quotePage || '') === 'classic') { location.replace('flow-quotations-classic.html' + location.search); return; }
  qpWire(); qpWireSave();
  if (['admin', 'director'].indexOf(qSession.role) >= 0) _qp('qpBrandBtn').style.display = '';
  const list = loadQuotations().then(() => {
    if (typeof flowRefreshKpis === 'function') flowRefreshKpis(); qpStartRows();
    const d = QP && QP.mode === 'new' && QP.q.doc, me = d && !d.sigDesignation && _qmSame(d.sigName, qSession.name) ? qpMe() : null;   // the signature of their latest quotation, once the list is here
    if (me && me.title) { d.sigDesignation = me.title; d.sigMobile = d.sigMobile || me.mobile; d.sigViber = d.sigViber || me.viber; d.sigEmail = me.email || d.sigEmail; qpLater(); }
  });
  if (qCanSeeCosts) qLoadPricingRefs().then(() => { if (QP) { qpLater(); } }).catch(() => null);
  postFlow('getQuoteForm', {}).then((r) => { if (r && r.success) { qpForm = Object.assign({ ok: true }, r); if (QP && qpOpenMode() && QP.mode !== 'late') { qpClientFacts(); qpLater(); } } }).catch(() => null);
  qpNeedClients().then(() => { if (QP && QP.mode === 'new') { qpClientFacts(); qpLater(); } });
  const p = o.params;
  if (p.get('review') || p.get('q') || p.get('copy')) { await list; }
  await qpRoute(p);
  if (!p.get('fromPR')) qpReadReady();
}
/** The page an address asks for. */
async function qpRoute(p) {
  const no = p.get('q') || p.get('review'), pr = p.get('fromPR');
  if (no) return qpOpenNo(no, { quiet: true });
  if (pr) return qpNewFromPr(pr, { quiet: true });
  if (p.get('copy')) return qpNewCopy(p.get('copy'), { quiet: true });
  if (p.get('new')) return qpNewBlank({ quiet: true });
  if (QP) qpClose(true);
}

/* ── what to do next ── */
async function qpReadReady() {
  const r = await fetchFlow('getPricingRequests', qpRep() ? { requestedBy: qSession.name } : {}).catch(() => null), all = (r && r.data) || [];
  all.forEach((x) => { if (x && x.prNo) qpPrMemo[String(x.prNo)] = x; });
  qpReady = all.filter((x) => !x.archived && ['Returned to Sales', 'Partly Quoted'].indexOf(x.status) >= 0 && (qpRep() || qpMine({ createdBy: x.requestedBy, salesperson: x.salesperson })))
    .map((x) => ({ pr: x, left: flowPrRemaining(x, {}) })).filter((x) => x.left.ready.length).sort((a, b) => String(b.pr.updatedAt || b.pr.date).localeCompare(String(a.pr.updatedAt || a.pr.date)));
  qpStartRows();
}
const qpRow = (act, v, title, sub, right, more) => '<button type="button" class="qp-row stack" data-go="' + act + '" data-v="' + qpE(v || '') + '"><span><b>' + qpE(title) + '</b><small>' + qpE(sub) + '</small></span>' + (right ? '<span class="r qp-num">' + right + (more ? '<small>' + qpE(more) + '</small>' : '') + '</span>' : '') + QP_ICON.chev + '</button>';
async function qpStartRows() {
  const el = _qp('qpStart'); if (!el || QP) return;
  qpDrafts = await qpKept();
  const make = ['sales', 'leadgen', 'admin', 'accounting', 'management', 'director'].indexOf(qSession.role) >= 0, wait = (qList || []).filter((q) => qpMayApprove(q)), ready = qpReady || [], N = qpAllReady ? ready.length : 4, out = [];
  if (wait.length) out.push('<section><h2>Waiting for your approval</h2><div class="qp-list">' + wait.slice(0, 6).map((q) => qpRow('open', q.quotationNo, q.customer, q.quotationNo + (q.revState === 'Waiting' ? ' Rev ' + ((q.change && q.change.rev) || _qmN(q.rev) + 1) + ', a change' : '') + ', by ' + (q.createdBy || ''), qpP(q.revState === 'Waiting' && q.change ? q.change.total : _qmTotals(qmBase(q, flowDate)).total), 'with tax')).join('') +
    (wait.length > 6 ? '<div class="qp-row quiet">' + (wait.length - 6) + ' more in the list below</div>' : '') + '</div></section>');
  if (ready.length || (qpRep() && !wait.length)) out.push('<section><h2>Ready to quote</h2><div class="qp-list">' + (!qpReady ? '<div class="qp-row quiet">Reading your requests…</div>' : !ready.length ? '<div class="qp-row quiet">No priced request is waiting. A request shows here when management returns it with prices.</div>'
    : ready.slice(0, N).map((x) => qpRow('pr', x.pr.prNo, x.pr.customer, x.pr.prNo + ', ' + x.left.ready.length + (x.left.ready.length > 1 ? ' items' : ' item') + (x.left.unpriced.length ? ', ' + x.left.unpriced.length + ' still without a price' : ''), qpP(x.left.readyValue), 'before tax')).join('') + (ready.length > N ? '<button type="button" class="qp-row link" data-go="allready">Show all ' + ready.length + '</button>' : '')) + '</div></section>');
  const mine = qpDrafts.filter((d) => d.key.indexOf('no:') < 0 || (qList || []).some((q) => 'no:' + q.quotationNo === d.key));
  if (make) out.push('<section><h2>New quotation</h2><div class="qp-list">' + mine.slice(0, 3).map((d) => qpRow('kept', d.key, 'Continue: ' + (d.q.customer || 'no client yet'), (d.no || 'Not sent yet') + ', ' + d.q.items.length + (d.q.items.length === 1 ? ' item' : ' items') + ', kept on this computer')).join('') +
    qpRow('copy', '', 'Copy an old quotation', 'The same items for another client') + qpRow('blank', '', 'Start from a blank page', 'Pick the client and the items yourself') + '</div></section>');
  el.classList.toggle('one', out.length < 2); el.innerHTML = out.join('');
}
function qpGoRow(a, v) {
  if (a === 'open') return qpOpenNo(v);
  if (a === 'pr') return qpNewFromPr(v);
  if (a === 'blank') return qpNewBlank();
  if (a === 'allready') { qpAllReady = true; return qpStartRows(); }
  if (a === 'copy') return qpDialog('Copy an old quotation', '<p class="qp-say">The items come along. The client, the date and the number start new.</p><input class="qp-search" id="qpCopyQ" data-first autocomplete="off" aria-label="Find a quotation" placeholder="Client, item or number"><div class="qp-opts" id="qpCopyL">' + qpCopyRows('') + '</div>', '<button type="button" class="qp-btn" data-x="close">Cancel</button>');
  if (a === 'kept') { if (v.indexOf('no:') === 0) return qpOpenNo(v.slice(3)); if (v.indexOf('pr:') === 0) return qpNewFromPr(v.slice(3)); if (v.indexOf('copy:') === 0) return qpNewCopy(v.slice(5)); if (v.indexOf('extra:') === 0) { qpGo('?new=1'); qpStart(qmNew(qpMe(), flowToday()), { key: v }); return qpRestore(); } return qpNewBlank(); }
}
function qpCopyRows(text) {
  const w = String(text || '').toLowerCase().split(/\s+/).filter(Boolean), hit = (qList || []).filter((q) => { const h = [q.quotationNo, q.customer, q.subject].concat((q.items || []).map((i) => i.itemName)).join(' ').toLowerCase(); return w.every((x) => h.indexOf(x) >= 0); }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return hit.slice(0, 7).map((q) => '<button type="button" class="qp-row" data-x="go" data-copy="' + qpE(q.quotationNo) + '"><span><b>' + qpE(_qmCut(qmSplit((q.items[0] || {}).itemName).name || q.subject || q.quotationNo, 70)) + (q.items.length > 1 ? ' and ' + (q.items.length - 1) + ' more' : '') + '</b><small>' + qpE(q.customer + ', ' + q.quotationNo + ', ' + qpDay(q.date)) + '</small></span></button>').join('') || '<div class="qp-row quiet">No quotation with those words.</div>';
}

/* ── the warranty of each brand, set once by admin or the director (FlowSettings brandWarranty): quotations fill it in by themselves ── */
async function qpBrandSheet() {
  await qpNeedBook();
  const set = qpForm.brands || {}, names = {};
  Object.keys(set).concat((qpBook || []).map((i) => i.brand), (qList || []).slice(0, 400).flatMap((q) => (_qmJson(q.layoutJson).itemScopes || []).map((e) => e.br))).forEach((b) => { b = String(b || '').trim(); if (b && !names[b.toLowerCase()]) names[b.toLowerCase()] = b; });
  const l = Object.keys(names).sort().map((k) => names[k]), of = (b) => { const k = Object.keys(set).filter((x) => _qmSame(x, b))[0]; return k ? set[k] : ''; };
  qpDialog('Warranty of each brand', '<p class="qp-say">A quotation takes it from the brand of its items. Empty means the rep chooses each time.</p><div class="qp-brand">' +
    l.map((b, n) => '<label for="qpBr' + n + '">' + qpE(b) + '</label><input class="qp-search" id="qpBr' + n + '" data-brand="' + qpE(b) + '" data-was="' + qpE(of(b)) + '" value="' + qpE(of(b)) + '" list="qpBrL" placeholder="Not set"' + (n ? '' : ' data-first') + '>').join('') +
    '<input class="qp-search" id="qpBrNew" placeholder="Another brand" aria-label="Another brand"' + (l.length ? '' : ' data-first') + '><input class="qp-search" id="qpBrNewW" list="qpBrL" placeholder="Its warranty" aria-label="Its warranty"></div><datalist id="qpBrL">' + QM_WARRANTY.map((w) => '<option>' + qpE(w) + '</option>').join('') + '</datalist>',
    '<button type="button" class="qp-btn" data-x="close">Cancel</button><button type="button" class="qp-btn main" data-x="brands">Save</button>');
}
async function qpBrandSave(btn) {
  const jobs = Array.from(document.querySelectorAll('#qpScrim [data-brand]')).filter((i) => i.value.trim() !== i.dataset.was).map((i) => [i.dataset.brand, i.value.trim()]), nb = _qp('qpBrNew').value.trim(), nw = _qp('qpBrNewW').value.trim();
  if (nb && !nw) { _qp('qpBrNewW').focus(); return hxToast('Say the warranty of ' + nb + '.', { tone: 'info' }); }
  if (nb) jobs.push([nb, nw]);
  if (!jobs.length) return qpScrimOff();
  btn.disabled = true;
  for (const j of jobs) {   // one after the other: they are written in one list
    const r = await postFlow('saveBrandWarranty', { brand: j[0], warranty: j[1] }).catch((e) => ({ success: false, message: e.message }));
    if (!r || !r.success) { btn.disabled = false; return hxToast((r && r.message) || 'The warranty of ' + j[0] + ' was not saved.', { tone: 'error' }); }
    qpForm.brands = r.brands || qpForm.brands;
  }
  qpScrimOff(); hxToast(jobs.length === 1 ? 'The warranty of ' + jobs[0][0] + ' is saved.' : jobs.length + ' warranties are saved.', { tone: 'ok' });
}

/* ── the list's rows: one next step, the rest under More ── */
function qpActions(q) {
  const no = qpE(q.quotationNo), role = qSession.role, st = String(q.status || 'Draft'), s = qmStage(q, !!qHasSO[String(q.quotationNo)]), may = qpMayAct(q), closed = s === 'closed', out = s === 'sent' || s === 'waitchange' || s === 'sentback' || s === 'approved';
  const main = qpMayApprove(q) ? 'Review' : (s === 'draft' || s === 'back') && (may || role === 'accounting') ? (s === 'back' ? 'Correct it' : 'Continue') : s === 'approved' && may ? 'Send' : 'Open';
  const M = (label, fn, danger) => '<button type="button" data-more-item' + (danger ? ' data-danger' : '') + ' hidden onclick=\'' + fn + '\'>' + label + '</button>', items = [];
  if (q.pdfLink) items.push(M('See the PDF', 'qpSeeLink("' + qpE(q.pdfLink) + '","' + no + '")'));
  items.push(M('Copy to a new quotation', 'qpNewCopy("' + no + '")'), M('Files', 'openDocsModal("Quotation","' + no + '")'));
  if (qCanTrack && (out || closed)) { const n = (qLinks[String(q.quotationNo)] || []).filter((l) => String(l.status || 'Active') === 'Active').length; items.push(M(n ? 'Emails (' + n + ')' : 'Link its email', 'qOpenEmailLink("' + no + '")')); }
  if (may && (out || closed)) items.push(M('Update the result', 'location.href="quotation-status.html?q=' + encodeURIComponent(q.quotationNo) + '"'));
  if (st === 'Sent' && (qpMine(q) || qpRep())) items.push(M(flowDate(q.snoozeUntil) && flowDate(q.snoozeUntil) >= flowToday() ? 'Unpark it' : 'Park it', 'qPark("' + no + '")'));
  if (qCanClose && may && s !== 'ordered') items.push(closed ? M('Open it again', 'reopenQuotationAction("' + no + '")') : M('Close it', 'openCloseModal("' + no + '")'));
  if (may && (s === 'draft' || s === 'back') && role !== 'management' && role !== 'director' && !(_qmN(q.rev) > 0) && hxMayDelete()) items.push(M('Delete', 'deleteQuotation("' + no + '")', true));
  return '<button type="button" class="link-btn" onclick=\'qpOpenNo("' + no + '")\'>' + main + '</button> <button type="button" class="link-btn" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More for ' + no + '">More</button>' + items.join('');
}
if (typeof document !== 'undefined') {
  window.quotationActions = qpActions;
  window.editQuotation = window.openReviewModal = window.qcOpen = (no) => qpOpenNo(no);
  document.addEventListener('DOMContentLoaded', () => { const el = _qp('qpStart'); if (el) el.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) qpGoRow(b.dataset.go, b.dataset.v); }); });
}
