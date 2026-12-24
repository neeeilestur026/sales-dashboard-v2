/* quote-page.js — A452 (Neil, 24 Dec 2026): one quotation on the page (flow-quotations.html). It reads like the paper the client
 * gets; a tap on a part opens that part where it is. The rules are js/quote-model.js (pure, tested), the saving is
 * js/quote-save.js, the list and the start rows are js/quote-start.js over js/flow-quotations.js. The page before this one is
 * flow-quotations-classic.html: it opens by itself while FlowAPI 217 is not pasted, or when FlowSettings quotePage is
 * "classic".
 *
 * QP is the open quotation: q (the page's items, js/quote-model.js), base (its stored form as the server has it, null for a
 * new one), rec (the server's record), mode:
 *   new · edit (draft, sent back) · wait (in approval) · late (approved or with the client: a change becomes the next
 *   version) · latewait (that change is with management) · ordered · closed · read (someone else's)
 * A redraw never touches the part that is open: only what can be seen around it is painted again. */
let QP = null;
let qpForm = { ok: false, seq: 0, year: '', brands: {}, clients: [], oneApproval: true };
let qpBook = null, qpBookFrom = '', qpClientBook = null, qpUsers = null;
const _qp = (id) => document.getElementById(id);
const qpE = (s) => flowEsc(s == null ? '' : s);
const qpP = (n) => flowMoney(n, 'PHP');
const qpDay = (d) => { const x = flowDate(d); return /^\d{4}-\d\d-\d\d/.test(x) ? qDayWord(x.slice(0, 10)) : ''; };
const QP_ICON = {
  ok: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 10.5 3.7 3.7 7.3-8"/></svg>',
  stop: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.2"/><path d="M10 6.2v4.4M10 13.6v.1"/></svg>',
  chev: '<svg class="qp-chev" width="8" height="14" viewBox="0 0 9 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m1.5 1.5 6 6.500-6 6.500"/></svg>',
  back: '<svg width="9" height="15" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.500 1.500 2 8l6.500 6.500"/></svg>'
};

/* ── who may do what ── */
const qpRep = () => flowOwnsRecordsOnly(qSession.role);
function qpMine(rec) { const me = String(qSession.name || '').trim().toLowerCase(); return [rec.createdBy, rec.salesperson].some((x) => String(x || '').trim().toLowerCase() === me && me); }
function qpMayAct(rec) { return ['admin', 'management', 'director'].indexOf(qSession.role) >= 0 || (qpRep() && true) || qpMine(rec); }
/** Whose approval it waits for, and is that this person? A change to an approved quotation is management's alone. */
function qpMayApprove(rec) {
  const st = String(rec.status || ''), r = qSession.role;
  if (rec.revState === 'Waiting') return r === 'management';
  return (r === 'admin' && st === 'Pending Admin') || (r === 'management' && (st === 'Pending Management' || st === 'Pending Director'));
}
function qpModeOf(rec) {
  if (!rec) return 'new';
  const s = qmStage(rec, !!qHasSO[String(rec.quotationNo)]);
  if (s === 'wait') return 'wait';
  if (s === 'waitchange') return 'latewait';
  if (s === 'ordered' || s === 'closed') return s;
  if (s === 'draft' || s === 'back') return qpMayAct(rec) || qSession.role === 'accounting' ? 'edit' : 'read';
  return qpMayAct(rec) ? 'late' : 'read';
}
const qpOpenMode = () => !!QP && ['new', 'edit', 'late'].indexOf(QP.mode) >= 0;
/** The person's own card at the foot of the quotation: what this browser remembers, else their latest quotation. */
function qpMe() {
  const same = (n) => _qmSame(n, qSession.name), d = flowLoadDefaults('quotation') || {};
  if (d.sigName && same(d.sigName)) return { name: d.sigName, title: d.sigDesignation || '', mobile: d.sigMobile || '', viber: d.sigViber || '', email: d.sigEmail || '' };
  const last = (qList || []).filter((q) => same(q.createdBy)).sort((a, b) => String(b.date).localeCompare(String(a.date))).map((q) => _qmJson(qmBase(q, flowDate).docJson)).filter((x) => x.sigName && same(x.sigName))[0];
  return last ? { name: last.sigName, title: last.sigDesignation || '', mobile: last.sigMobile || '', viber: last.sigViber || '', email: last.sigEmail || '' } : { name: qSession.name || '', title: '', mobile: '', viber: '', email: qSession.email || '' };
}

/* ── opening ── */
function qpStart(q, o) {
  QP = Object.assign({ q, base: null, was: null, rec: null, no: '', mode: 'new', open: '', photos: {}, docs: {}, dirtyPhoto: {}, files: [], filesWere: [], checks: [], busy: '', ref: flowClientRef(), key: 'new', pr: null, versions: null, notice: null, loading: 0, bookPhotos: {} }, o || {});
  document.body.classList.add('qp-open');
  _qp('qpList').hidden = true; _qp('qpQuote').hidden = false;
  document.title = (QP.no || 'New quotation') + ' | Quotations';
  QP.at = location.search; qpDraw(); window.scrollTo(0, 0);
}
/** A quotation that has a number. The list's copy opens at once; the newest is read behind it. */
async function qpOpenNo(no, o) {
  o = o || {};
  let rec = (qList || []).filter((x) => String(x.quotationNo) === String(no))[0];
  if (!rec) {
    const r = await fetchFlow('getQuotations', qIsOversight ? {} : { createdBy: qSession.name }, { fresh: true }).catch(() => null);
    if (r && r.data) qList = r.data;
    rec = (qList || []).filter((x) => String(x.quotationNo) === String(no))[0];
  }
  if (!rec) { hxToast('Quotation ' + no + ' is not in your list.', { tone: 'error' }); return qpClose(true); }
  if (!o.quiet) qpGo('?q=' + encodeURIComponent(no));
  qpShowRec(rec);
  await qpRestore();
  qpLoadPhotos(no);
  qpLoadRest(rec);
}
/** What a record looks like on the page: its stored form, or the version that waits. */
function qpShowRec(rec, keep) {
  const base = qmBase(rec, flowDate), mode = qpModeOf(rec), ver = mode === 'latewait' && QP && QP.no === rec.quotationNo && QP.versions ? QP.versions.filter((v) => v.state === 'Waiting')[0] : null;
  const pics = keep && QP ? { photos: QP.photos, docs: QP.docs, files: QP.files, filesWere: QP.filesWere, versions: QP.versions, pr: QP.pr, dirtyPhoto: {} } : {};
  qpStart(qmOpen(ver ? ver.quote : base), Object.assign({ base, was: qmOpen(base), rec, no: String(rec.quotationNo), mode, key: 'no:' + rec.quotationNo }, pics));
}
async function qpLoadRest(rec) {
  const no = String(rec.quotationNo), here = () => QP && QP.no === no;
  if (_qmN(rec.rev) > 0 || rec.revState) {
    const r = await postFlow('getQuotationVersions', { quotationNo: no }).catch(() => null);
    if (here() && r && r.success) {
      QP.versions = r.data || [];
      if (QP.mode === 'latewait') { const v = QP.versions.filter((x) => x.state === 'Waiting')[0]; if (v && v.quote) QP.q = qmOpen(v.quote); }
      qpPaint();
    }
  }
  if (rec.prNo && here()) {
    const pr = await qpPr(rec.prNo);
    if (here() && pr) { QP.pr = pr; if (QP.mode === 'edit') qpLockPrices(); qpPaint(); }
  }
}
/** Management's prices beside the lines that came from a request: the ones still the same stay locked. */
function qpLockPrices() {
  const by = {}; ((QP.pr && QP.pr.items) || []).forEach((l) => { by[+l.line] = l; });
  QP.q.items.forEach((i) => {
    const l = by[i.prLine]; if (!l || !flowPrLinePricedHere(l)) return;
    i.prPrice = _qmR2(_qmN(l.finalPrice)); i.prQty = _qmN(l.qty);
    if (Math.abs(_qmN(i.price) - i.prPrice) > 0.004) i.free = true;
  });
}
const flowPrLinePricedHere = (l) => _qmN(l.finalPrice) > 0;
let qpPrMemo = {};
async function qpPr(no) {
  if (qPrByNo[String(no)]) return qPrByNo[String(no)];
  if (!qpPrMemo[no]) {
    const r = await fetchFlow('getPricingRequests', qpRep() ? { requestedBy: qSession.name } : {}).catch(() => null);
    ((r && r.data) || []).forEach((p) => { if (p && p.prNo) qpPrMemo[String(p.prNo)] = p; });
  }
  return qpPrMemo[String(no)] || null;
}
async function qpNewFromPr(no, o) {
  if (!(o && o.quiet)) qpGo('?fromPR=' + encodeURIComponent(no));
  qpStart(qmNew(qpMe(), flowToday()), { key: 'pr:' + no, busy: 'Opening ' + no });
  const pr = await qpPr(no), left = pr ? flowPrRemaining(pr, {}) : null;
  await qpNeedBook();
  if (!QP || QP.key !== 'pr:' + no) return;
  QP.busy = '';
  if (!pr) { QP.notice = ['bad', 'Request ' + no + ' could not be read. Reload the page, or start from a blank page.']; return qpDraw(); }
  if (!left.ready.length) {
    QP.notice = ['warn', left.quoted.length ? 'Every priced item of ' + no + ' is already on a quotation.' : no + ' has no price from management yet.'];
    return qpDraw();
  }
  QP.pr = pr;
  QP.q = qmFromPr(QP.q, pr, left.ready, qpBook || []);
  if (left.unpriced.length) QP.notice = ['calm', left.unpriced.length + (left.unpriced.length > 1 ? ' items of ' + no + ' still wait for a price. You can quote them' : ' item of ' + no + ' still waits for a price. You can quote it') + ' later on another quotation.'];
  qpClientFacts();
  if (!await qpRestore()) qpDraw();
  QP.q.items.forEach((i) => qpBookFacts(i));
}
async function qpNewCopy(no, o) {
  const rec = (qList || []).filter((x) => String(x.quotationNo) === String(no))[0];
  if (!rec) return hxToast('Quotation ' + no + ' is not in your list.', { tone: 'error' });
  if (!(o && o.quiet)) qpGo('?copy=' + encodeURIComponent(no));
  const base = qmBase(rec, flowDate), old = qmOpen(base), q = qmCopy(base, qpMe(), flowToday(), String(no));
  qpStart(q, { key: 'copy:' + no });
  if (await qpRestore()) return;
  qpOpen('client');
  // the old photos come along, filed again under the new lines
  const got = await qpReadPhotos(no).catch(() => null);
  if (!got || !QP || QP.key !== 'copy:' + no) return;
  old.items.forEach((i, n) => { const p = got.by[i.key], to = QP.q.items[n]; if (p && to && !QP.photos[to.key]) { QP.photos[to.key] = p.url; QP.dirtyPhoto[to.key] = true; } });
  qpPaint();
}
function qpNewBlank(o) { if (!(o && o.quiet)) qpGo('?new=1'); qpStart(qmNew(qpMe(), flowToday()), { key: 'new' }); qpRestore().then((back) => { if (!back) qpOpen('client'); }); }
function qpNewExtra() {
  const no = QP.no, q = qmExtra(QP.base, flowToday(), no);
  q.salesperson = QP.rec.salesperson || '';
  qpGo('?new=1'); qpStart(q, { key: 'extra:' + no }); qpOpen('add');
}
let qpDepth = 0;   // how many screens were opened from inside this page: Back goes through them, and to the list when there are none
function qpGo(url) { try { history.pushState({ qp: 1 }, '', 'flow-quotations.html' + url); qpDepth++; } catch (e) { /* a preview without history */ } }
function qpClose(quiet) {
  qpKeepNow();
  QP = null; document.body.classList.remove('qp-open');
  _qp('qpQuote').hidden = true; _qp('qpQuote').innerHTML = ''; _qp('qpList').hidden = false; document.title = 'Quotations';
  if (!quiet) { qpGo(''); qpDepth = 0; }
  if (typeof qpStartRows === 'function') qpStartRows();
}

/* ── the client's own facts ── */
function qpBookClient() { const q = QP.q; return (qpClientBook || []).filter((c) => (q.clientNo && String(c.clientNo) === String(q.clientNo)) || (!q.clientNo && cpKey(c.company) === cpKey(q.customer)))[0] || null; }
function qpClientRec() {
  const q = QP.q, f = qpForm.clients.filter((c) => (q.clientNo && c.clientNo === String(q.clientNo)) || cpKey(c.company) === cpKey(q.customer)), b = qpBookClient();
  const tax = f.filter((c) => c.vatType)[0] || f[0];
  return q.customer ? { vatType: (tax && tax.vatType) || '', terms: (f.filter((c) => c.terms)[0] || {}).terms || '', places: b ? qmPlaces([b.siteAddress, b.headOfficeAddress].join(' ')) : [] } : null;
}
const QP_VAT_OF = { 'VAT-12': 'inclusive', 'VAT-0': 'zero', 'VAT-EX': 'exclusive' };
/** Tax type, payment, address and contact from the client's record. What is typed already stays. */
function qpClientFacts(fresh) {
  const q = QP.q, r = qpClientRec(), b = qpBookClient();
  if (!r) return;
  if ((fresh || !q.vatOption) && r.vatType) { q.vatOption = QP_VAT_OF[r.vatType] || ''; q.vatReason = ''; }
  if ((fresh || !q.doc.payment) && r.terms) q.doc.payment = r.terms;
  if (b) {
    if (fresh || !q.doc.address) q.doc.address = b.headOfficeAddress || b.siteAddress || q.doc.address;
    if (fresh || !q.plantSite) q.plantSite = b.siteAddress || q.plantSite;
    const c = (b.contacts || []).filter((x) => x.primary)[0] || (b.contacts || [])[0];
    if (c && (fresh || !q.doc.attention)) qpContact(c);
  }
}
function qpContact(c) { const d = QP.q.doc; d.attention = c.name || ''; d.designation = c.position || ''; d.email = (c.emails || [])[0] || ''; }
function qpClientChosen(c) {
  const q = QP.q;
  if (!c) { q.customer = ''; q.clientNo = ''; return qpTouch(); }
  if (_qmSame(q.customer, c.company) && String(q.clientNo) === String(c.clientNo || '')) return;
  q.customer = c.company; q.clientNo = String(c.clientNo || '');
  if (!q.from.pr) qpClientFacts(true); else qpClientFacts();
  qpTouch(); qpRefold();
}

/* ── the Item Book ── */
async function qpNeedBook() {
  if (qpBook) return qpBook;
  const r = await postFlow('getItemBook', {}).catch(() => null);
  if (r && r.success) { qpBookFrom = 'Item Book'; qpBook = (r.items || []).map((i) => ({ itemId: i.itemId, itemNo: i.itemNo, name: i.displayName || i.name, brand: i.brand, model: i.model, photos: i.photos, codes: i.codes || [] })); }
  else {
    const v = await fetchFlow('getInventory').catch(() => null);
    qpBookFrom = 'inventory'; qpBook = ((v && v.data) || []).map((i) => ({ itemId: i.itemId || '', itemNo: i.itemNo, name: i.description, brand: '', model: '', photos: 0, codes: [] }));
  }
  return qpBook;
}
function qpBookFind(text) {
  const w = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  return (qpBook || []).filter((b) => { const h = [b.name, b.brand, b.model, b.itemNo].concat(b.codes).join(' ').toLowerCase(); return w.every((x) => h.indexOf(x) >= 0); });
}
/** What an item was last quoted at, from the quotations this person can see. */
function qpLast(b) {
  let hit = null;
  (qList || []).forEach((q) => (q.items || []).forEach((i) => {
    const same = (b.itemId && String(i.itemId) === String(b.itemId)) || (!_qmBlank(b.itemNo) && _qmCode(i.itemNo) === _qmCode(b.itemNo));
    if (same && _qmN(i.price) > 0 && (!hit || String(q.date) > String(hit.date))) hit = { price: _qmN(i.price), date: q.date, uom: i.uom };
  }));
  return hit;
}
function qpAddBook(b) {
  const s = qmSplit(b.name), last = qpLast(b), no = _qmBlank(b.itemNo) ? '' : String(b.itemNo);
  const i = qmItem({ itemId: b.itemId, itemNo: no, name: s.name, brand: b.brand || s.brand, model: b.model || s.model || no, specs: s.specs, price: '', uom: (last && last.uom) || 'pc' });
  QP.q.items.push(i); qmSetKind(QP.q, QP.q.quoteType);
  qpTouch(); qpOpen('i:' + i.key, 'qty'); qpBookFacts(i);
}
/** The photo and the details of an item's card. Nothing the rep typed is replaced. */
async function qpBookFacts(i) {
  if (!i.itemId || qpBookFrom !== 'Item Book') return;
  const here = QP, r = await postFlow('getItemCard', { itemId: i.itemId }).catch(() => null);
  if (!r || !r.success || !r.item || QP !== here) return;
  const it = r.item, sp = (it.specs || []).map((x) => (typeof x === 'string' ? x : [x.k || x.name || x[0], x.v || x.value || x[1]].filter(Boolean).join(': '))).filter(Boolean);
  if (!i.brand) i.brand = it.brand || '';
  if (!i.model || _qmSame(i.model, i.code)) i.model = it.model || i.model;
  if (!i.specs.length) i.specs = sp;
  const show = () => { qpPaint(); if (QP === here && QP.open === 'i:' + i.key) qpRefold(); };
  show();
  const ids = (r.photos || []).filter((p) => !p.hidden).map((p) => p.docId).slice(0, 1);
  if (!ids.length || QP.photos[i.key]) return;
  const p = await postFlow('getItemPhotos', { itemId: i.itemId, docIds: JSON.stringify(ids), size: 'full' }).catch(() => null), f = p && p.data && p.data[0];
  if (!f || QP !== here || QP.photos[i.key]) return;
  QP.photos[i.key] = await qpSmaller('data:' + f.mimeType + ';base64,' + f.base64); QP.dirtyPhoto[i.key] = true;
  show();
}

/* ── the page: a frame, and what is painted into it ── */
const qpSec = (id) => '<div class="qp-sec" data-sec="' + qpE(id) + '"><button type="button" class="qp-view" data-act="open" data-v="' + qpE(id) + '" aria-expanded="false"></button><div class="qp-fold" inert><div></div></div></div>';
function qpDraw() {
  const h = _qp('qpQuote'); if (!QP) return;
  h.innerHTML = '<div class="qp-bar"><button type="button" class="qp-back" data-act="back">' + QP_ICON.back + 'Quotations</button><h1 class="qp-num" id="qpNo"></h1><span class="qp-state" id="qpState" role="status"></span><span class="qp-grow"></span><span class="qp-btns" id="qpBtns"></span></div>' +
    '<div id="qpNote"></div><div class="qp-wrap" id="qpWrap"><section class="qp-sheet" aria-label="The quotation"><div class="qp-top" id="qpTop"></div>' + qpSec('client') + '<div id="qpItems"></div>' +
    '<div class="qp-sec" data-sec="add"><div class="qp-add"><button type="button" class="qp-btn" data-act="open" data-v="add" aria-expanded="false" id="qpAddBtn"></button></div><div class="qp-fold" inert><div></div></div></div>' +
    qpSec('total') + qpSec('terms') + qpSec('more') + '<div class="qp-review" id="qpReview" hidden></div></section><aside class="qp-rail" id="qpRail"></aside></div><div class="qp-dock" id="qpDock"></div>';
  qpPaint();
}
/** innerHTML only when it is different, and the focus stays on the same button. */
function qpHtml(el, html) {
  if (!el || el._qp === html) return;
  const a = document.activeElement, key = a && el !== a && el.contains(a) ? [a.dataset.act, a.dataset.v, a.dataset.n, a.id].join('|') : '';
  el._qp = html; el.innerHTML = html;
  if (key) { const b = Array.from(el.querySelectorAll('button,input,select')).filter((x) => [x.dataset.act, x.dataset.v, x.dataset.n, x.id].join('|') === key)[0]; if (b) b.focus({ preventScroll: true }); }
}
let qpPaintSoon = 0;
function qpLater() { if (!qpPaintSoon) qpPaintSoon = requestAnimationFrame(() => { qpPaintSoon = 0; qpPaint(); }); }
function qpTouch() { if (!QP) return; QP.dirty = true; qpKeep(); qpLater(); }
const qpSide = () => { const n = document.querySelector('.l-side, .l-rail, aside.ledger-side'); return n && getComputedStyle(n).position === 'fixed' && n.getBoundingClientRect().left >= 0 ? n.getBoundingClientRect().right : 0; };

function qpPaint() {
  if (!QP || !_qp('qpWrap')) return;
  const q = QP.q, st = qmStored(q, qpForm.brands), can = qpOpenMode() && !QP.busy;
  QP.st = st;
  QP.changes = QP.mode === 'late' && QP.base ? qpChanges(st) : [];
  QP.checks = QP.mode === 'late' ? (QP.changes.length ? qmLateChecks(q, QP.was, qpCtx()) : []) : (QP.mode === 'new' || QP.mode === 'edit') ? qmChecks(q, qpCtx()) : [];
  _qp('qpWrap').classList.toggle('qp-locked', !can);
  _qp('qpNo').textContent = qpNoText(); _qp('qpState').textContent = qpStateText();
  qpHtml(_qp('qpNote'), qpNoteHtml());
  qpHtml(_qp('qpTop'), qpTopHtml(can));
  // the items: one part each, kept in place while the others move around it
  const box = _qp('qpItems'), have = {}; Array.from(box.children).forEach((n) => { have[n.dataset.sec] = n; });
  q.items.forEach((i, n) => {
    const id = 'i:' + i.key; let el = have[id];
    if (!el) { const t = document.createElement('div'); t.innerHTML = qpSec(id); el = t.firstChild; }
    delete have[id];
    if (box.children[n] !== el) box.insertBefore(el, box.children[n] || null);
  });
  Object.keys(have).forEach((k) => have[k].remove());
  const t = _qmTotals(st);
  document.querySelectorAll('#qpWrap .qp-sec').forEach((el) => {
    const id = el.dataset.sec, v = el.querySelector(':scope > .qp-view'); if (!v) return;
    v.disabled = !can;
    qpHtml(v, id === 'client' ? qpViewClient() : id === 'total' ? qpViewTotal(st, t) : id === 'terms' ? qpViewTerms(st) : id === 'more' ? qpViewMore() : qpViewItem(q.items.filter((i) => 'i:' + i.key === id)[0], st));
  });
  _qp('qpAddBtn').textContent = q.items.length ? 'Add an item' : 'Pick an item';
  qpHtml(_qp('qpRail'), qpRailHtml());
  const b = qpMain(), btns = (b.also || '') + '<button type="button" class="qp-btn" data-act="pdf">See the PDF</button>' + (b.t ? '<button type="button" class="qp-btn main" data-act="main"' + (b.off ? ' disabled' : '') + '>' + qpE(b.t) + '</button>' : '');
  qpHtml(_qp('qpBtns'), btns); qpHtml(_qp('qpDock'), btns.replace('>See the PDF<', '>PDF<'));
  _qp('qpDock').style.setProperty('--qp-side', qpSide() + 'px');
  if (typeof qpReviewPaint === 'function') qpReviewPaint();
}
/** What the checks know about this client, the brands and the photos. */
function qpCtx() {
  const ph = QP.photos;
  return { client: qpClientRec(), brands: qpForm.brands, day: qpDay, photo: (i) => QP.loading > 0 || !!ph[i.key],
    sameAs: (i) => { const me = QP.q.items.indexOf(i); return ph[i.key] ? QP.q.items.filter((x, n) => n < me && ph[x.key] === ph[i.key] && !_qmSame(x.name, i.name))[0] : null; } };
}
/** What is different from the version the client has: the same list the server makes, and the photos and brochures. */
function qpChanges(st) {
  const c = _qmChanges(QP.base, st), media = qpMedia();
  return c.concat(media.map((m) => ({ k: 'media', what: m, from: '', to: 'changed', big: false })));
}
function qpMedia() {
  const out = [], its = QP.q.items;
  its.forEach((i, n) => { if (QP.dirtyPhoto[i.key] && QP.was && QP.was.items.some((x) => x.key === i.key)) out.push('Photo of item ' + (n + 1)); });
  if (QP.files.map((f) => f.name).join('|') !== QP.filesWere.join('|')) out.push('Brochures');
  return out;
}
const qpRevNext = () => _qmN(QP.rec && QP.rec.rev) + 1;
function qpNoText() {
  if (!QP.no) return QP.mode === 'new' ? 'New quotation' : '';
  const r = QP.rec ? _qmN(QP.rec.rev) : 0, n = QP.mode === 'latewait' ? r + 1 : r + (QP.changes && QP.changes.length ? 1 : 0);
  return QP.no + (n ? ' Rev ' + n : '');
}
function qpStateText() {
  if (QP.busy) return QP.busy + '…';
  const r = QP.rec || {}, day = (d) => (d ? qpDay(d) : '');
  return { new: QP.kept ? 'Draft, kept on this computer' : 'Not sent yet', edit: r.status === 'Rejected' ? 'Sent back to you' : (QP.dirty ? 'Draft, changes kept on this computer' : 'Draft'),
    wait: r.status === 'Pending Admin' ? 'Waiting for admin' : 'Waiting for management', latewait: 'Waiting for management',
    late: QP.changes && QP.changes.length ? 'Not sent yet' : r.status === 'Approved' ? 'Approved, ready to send' : 'With the client' + (r.sentAt ? ' since ' + day(flowDate(r.sentAt)) : ''),
    ordered: 'The client already ordered', closed: r.status || 'Closed', read: r.status || '' }[QP.mode] || '';
}
function qpNoteHtml() {
  const r = QP.rec || {}, out = [];
  if (QP.notice) out.push('<div class="qp-note ' + QP.notice[0] + '">' + qpE(QP.notice[1]) + (QP.notice[2] || '') + '</div>');
  if (r.status === 'Rejected' && r.approvalNote) out.push('<div class="qp-note bad"><b>Sent back:</b> ' + qpE(r.approvalNote) + '</div>');
  if (QP.mode === 'late' && r.revState === 'Sent back') out.push('<div class="qp-note bad"><b>Management sent your change back' + (r.change && r.change.note ? ':</b> ' + qpE(r.change.note) : '.</b>') + '<button type="button" class="qp-lnk" data-act="again">Continue with your change</button></div>');
  if (QP.restored) out.push('<div class="qp-note calm">Your unfinished work is back.<button type="button" class="qp-lnk" data-act="forget">Start over</button></div>');
  if (QP.mode === 'wait' && QP.q.doc.askMgmt) out.push('<div class="qp-note"><b>' + qpE(r.createdBy || 'Sales') + ' asks:</b> ' + qpE(QP.q.doc.askMgmt) + '</div>');
  return out.join('');
}
const qpSegHtml = (k, opts, cur, off) => '<span class="qp-seg" role="group">' + opts.map((o) => '<button type="button" data-act="seg" data-v="' + k + ':' + o[0] + '" aria-pressed="' + (o[0] === cur) + '"' + (off ? ' disabled' : '') + '>' + o[1] + '</button>').join('') + '</span>';
function qpTopHtml(can) {
  const q = QP.q, f = q.from || {}, r = QP.rec || {}, pr = f.pr || r.prNo;
  return qpSegHtml('kind', [['', 'Sale'], ['Service', 'Hire']], q.quoteType, !can) + qpSegHtml('budget', [['', 'To order'], ['1', 'Budget only']], q.budget ? '1' : '', !can) +
    (pr ? '<span class="qp-quiet">From <a class="qp-lnk" href="flow-pricing-request.html?pr=' + encodeURIComponent(pr) + '">' + qpE(pr) + '</a>' + (f.total > q.items.length ? ', ' + q.items.filter((i) => i.prLine).length + ' of ' + f.total + ' items' : '') + '</span>' : '') +
    (f.copy ? '<span class="qp-quiet">Copied from ' + qpE(f.copy) + '</span>' : '') + (f.extra ? '<span class="qp-quiet">Extra items after ' + qpE(f.extra) + '</span>' : '');
}
const qpPen = (t) => '<span class="qp-pen" aria-hidden="true">' + (t || 'Change') + '</span>';
const qpCame = (q) => (q.cameBy === 'RFQ' || !q.cameBy ? (q.clientRefNo ? q.clientRefNo : q.cameBy ? 'No RFQ number yet' : 'Not said') : 'By ' + (q.cameBy === 'Viber' ? 'Viber' : q.cameBy.toLowerCase()) + (q.clientRefNo ? ', ' + q.clientRefNo : ''));
function qpViewClient() {
  const q = QP.q, d = q.doc;
  if (!q.customer) return '<span class="b qp-client qp-quiet">Who is it for?</span>';
  return qpPen() + '<span class="b qp-two"><span><span class="b qp-client">' + qpE(q.customer) + '</span>' + (d.address ? '<span class="b qp-muted">' + qpE(d.address) + '</span>' : '') +
    (d.attention ? '<span class="b qp-muted">' + qpE(d.attention) + (d.designation ? ', ' + qpE(d.designation) : '') + '</span>' : '') + (d.email ? '<span class="b qp-quiet">' + qpE(d.email) + '</span>' : '') + '</span>' +
    '<span class="qp-kv"><span>Request</span><span>' + qpE(qpCame(q)) + '</span><span>Deliver to</span><span>' + qpE(q.plantSite || 'Not said') + '</span><span>Date</span><span>' + qpE(q.date === flowToday() ? 'Today' : qpDay(q.date)) + '</span></span></span>';
}
function qpViewItem(i, st) {
  if (!i) return '';
  const s = st.items.filter((x) => x.lineKey === i.key)[0], ph = QP.photos[i.key], hire = qmHire(QP.q), span = hire && qmTimed(i) ? _qmSpan(s) : 0, d3 = qmDesign(QP.q) >= 3, long = !d3 || qmLong(i);
  const tags = (i.opt ? '<span class="qp-tag' + (QP.q.recommendedOption === i.opt ? ' on' : '') + '">Option ' + qpE(i.opt) + (QP.q.recommendedOption === i.opt ? ', recommended' : '') + '</span>' : '') + (i.group ? '<span class="qp-tag">' + qpE(i.group) + '</span>' : '') +
    (hire && i.charge && i.charge !== 'Rental' ? '<span class="qp-tag">' + qpE(i.charge) + '</span>' : '') + (i.hide ? '<span class="qp-tag">Price not shown</span>' : '');
  const specs = QP.q.doc.descMode === 'short' ? [] : (i.specs || []).map(_qmTxt).filter(Boolean), extra = [i.scope ? 'What is included' : '', (i.blocks || []).length ? (i.blocks.length > 1 ? i.blocks.length + ' notes' : '1 note') : ''].filter(Boolean).join(', ');
  return '<span class="b qp-item"><span class="qp-ph' + (ph || QP.loading ? '' : ' none') + '">' + (ph ? '<img alt="" src="' + ph + '">' : QP.loading ? 'Photo…' : 'No photo') + '</span><span>' + tags +
    (i.ask ? '<span class="qp-ask">Client asked for: ' + qpE(_qmCut(i.ask, 160)) + '</span>' : '') + '<span class="qp-nm' + (long ? ' pre' : '') + '">' + (qpE(i.name) || 'New item') + '</span>' +
    (i.brand || i.model || i.code ? '<span class="qp-sub">' + qpE([i.brand, i.model].filter(Boolean).join(' ')) + (i.code ? '<span class="qp-quiet">' + (i.brand || i.model ? ', ' : '') + 'client code ' + qpE(i.code) + '</span>' : '') + '</span>' : '') +
    (specs.length ? '<span class="qp-specs">' + specs.slice(0, 6).map((x) => '<span>• ' + qpE(x) + '</span>').join('') + (specs.length > 6 ? '<span class="qp-quiet">and ' + (specs.length - 6) + ' more</span>' : '') + '</span>' : '') +
    (extra ? '<span class="qp-sub qp-quiet">' + extra + '</span>' : '') + '</span>' +
    '<span class="qp-amt qp-num"><small>' + qpE(i.qty || 0) + ' ' + qpE(i.uom) + ' × ' + qpP(_qmN(i.price)) + (span ? ' × ' + span + ' ' + qpBasis(i.basis, span) : '') + '</small><b>' + qpP(_qmLine(s)) + '</b>' + (i.prPrice !== null ? '<small class="lk">' + (qpLocked(i) ? 'Price from management' : Math.abs(_qmN(i.price) - i.prPrice) > 0.004 ? 'Management: ' + qpP(i.prPrice) : 'Price from management') + '</small>' : '') + '</span></span>';
}
const qpBasis = (b, n) => { const w = _qmTxt(b).toLowerCase(); return n === 1 ? w.replace(/s$/, '') : w; };
const qpLocked = (i) => i.prPrice !== null && !i.free;
function qpViewTotal(st, t) {
  const q = QP.q, vat = q.vatOption, V = vat === 'inclusive' ? ['VAT 12%', qpP(t.vat)] : vat === 'zero' ? ['VAT, zero-rated', qpP(0)] : vat === 'exclusive' ? ['VAT', 'not included'] : ['VAT', q.customer ? 'choose the tax type' : 'from the client'];
  return qpPen(t.disc || QP.mode === 'late' ? 'Change' : 'Discount, tax') + '<span class="b qp-total qp-num"><span class="qp-muted">Subtotal</span><span>' + qpP(t.gross) + '</span>' + (t.disc ? '<span class="qp-muted">Discount ' + _qmN(q.discountPct) + '%</span><span>- ' + qpP(t.disc) + '</span>' : '') +
    '<span class="qp-muted">' + V[0] + '</span><span' + (vat === 'inclusive' || vat === 'zero' ? '' : ' class="qp-quiet"') + '>' + V[1] + '</span><span class="big">' + (vat ? 'Total' : 'Total before tax') + '</span><span class="big">' + qpP(vat ? t.total : t.net) + '</span></span>';
}
function qpViewTerms(st) {
  const d = QP.q.doc, w = _qmJson(st.docJson).warranty, one = (l, v) => '<span><small>' + l + '</small>' + (v ? qpE(v) : '<span class="qp-quiet">Not said yet</span>') + '</span>', hire = qmHire(QP.q);
  return qpPen() + '<span class="b qp-terms">' + one('Valid for', d.validity) + one(hire ? 'Available' : 'Delivery', d.delivery) + one('Payment', d.payment) + one(hire ? 'Support' : 'Warranty', w) + '</span>';
}
function qpViewMore() {
  const q = QP.q, l = q.lay, has = [];
  if (QP.files.length) has.push(QP.files.length > 1 ? QP.files.length + ' brochures' : '1 brochure');
  if (_qmTxt(q.doc.note)) has.push('note'); if (_qmTxt(l.scope)) has.push('scope'); if (_qmTxt(l.exclusions)) has.push('not included'); if (_qmTxt(l.options)) has.push('extra offers'); if (_qmTxt(l.serviceTerms)) has.push('rental terms');
  return qpPen('Open') + '<span class="b" style="padding-right:56px">More<span class="qp-quiet">, ' + (has.length ? qpE(has.join(', ')) : 'brochure, note, scope, extra offers, who signs it') + '</span></span>';
}

/* ── a part that is open ── */
const qpIn = (label, f, v, cls, o) => { o = o || {}; const a = ' data-f="' + qpE(f) + '"' + (o.ro ? ' readonly' : '') + (o.ph ? ' placeholder="' + qpE(o.ph) + '"' : '') + (o.mode ? ' inputmode="' + o.mode + '"' : '') + (o.type ? ' type="' + o.type + '"' : '');
  return '<label class="' + (cls || 'w3') + '">' + label + (o.rows ? '<textarea' + a + (o.rows === 1 ? ' class="one" rows="1"' : ' rows="' + o.rows + '"') + '>' + qpE(v) + '</textarea>' : '<input autocomplete="off"' + a + ' value="' + qpE(v) + '">') + (o.hint ? '<span class="hint">' + o.hint + '</span>' : '') + '</label>'; };
const qpSel = (label, f, opts, v, cls) => '<label class="' + (cls || 'w2') + '">' + label + '<select data-f="' + qpE(f) + '">' + opts.map((o) => '<option value="' + qpE(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + qpE(o[1]) + '</option>').join('') + '</select></label>';
const qpPicks = (k, opts, cur) => '<div class="qp-picks">' + opts.map((o) => { const v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; return '<button type="button" class="qp-pick" data-act="pick" data-v="' + qpE(k + ':' + v) + '" aria-pressed="' + (String(v) === String(cur)) + '">' + qpE(t) + '</button>'; }).join('') + '</div>';
const qpDone = (more) => '<div class="qp-done"><button type="button" class="qp-btn main" data-act="done">Done</button>' + (more || '') + '</div>';
const qpOwn = (k, opts, v, label) => '<div class="qp-f">' + qpIn(label || 'Or type your own', k, opts.indexOf(v) >= 0 ? '' : v, 'w4') + '</div>';

const qpEdits = {
  client() {
    const q = QP.q, d = q.doc, b = qpBookClient(), late = QP.mode === 'late', fixed = late || (q.from.pr && q.from.prClient), people = (b && b.contacts) || [], sites = b ? [b.siteAddress, b.headOfficeAddress].filter(Boolean).filter((x, n, a) => a.indexOf(x) === n) : [];
    return (fixed ? (late ? '<p class="qp-say">Another client needs its own quotation: use Copy to a new quotation.</p>' : '') : '<div id="qpClientPick" class="qp-f" style="display:block"></div>') +
      (q.customer ? (people.length > 1 ? '<span class="qp-lbl">Contact person</span>' + qpPicks('contact', people.map((c, n) => [n, c.name || (c.emails || [])[0]]), people.findIndex((c) => c.name && c.name === d.attention)) : '') +
        '<div class="qp-f">' + qpIn('Contact person', 'doc.attention', d.attention, 'w2') + qpIn('Position', 'doc.designation', d.designation, 'w2') + qpIn('Email', 'doc.email', d.email, 'w2', { type: 'email' }) + qpIn('Address on the quotation', 'doc.address', d.address, 'w6') + '</div>' +
        '<span class="qp-lbl">How did they ask?</span>' + qpPicks('q.cameBy', QM_CAME, q.cameBy) + '<div class="qp-f">' + qpIn(q.cameBy === 'RFQ' ? 'RFQ number' : 'Their reference, if any', 'q.clientRefNo', q.clientRefNo, 'w3') + qpIn('Date on the quotation', 'q.date', q.date, 'w3', { type: 'date' }) + '</div>' +
        (sites.length ? '<span class="qp-lbl">Deliver to</span>' + qpPicks('q.plantSite', sites, q.plantSite) : '') + '<div class="qp-f">' + qpIn(sites.length ? 'Or type the site' : 'Deliver to', 'q.plantSite', sites.indexOf(q.plantSite) >= 0 ? '' : q.plantSite, 'w6') + '</div>' + qpDone() : '');
  },
  add() {
    const left = qpLeft();
    return (left.length ? '<span class="qp-lbl">Still on the request</span><div class="qp-opts">' + left.map((l) => '<button type="button" class="qp-row" data-act="addline" data-v="' + l.line + '"><span><b>' + qpE(_qmCut(qmSplit(l.itemName).name, 90)) + '</b><small>' + _qmN(l.qty) + ' ' + qpE(l.uom || 'pc') + '</small></span><span class="r qp-num">' + qpP(l.finalPrice) + '</span></button>').join('') + '</div>' : '') +
      '<label class="qp-lbl" for="qpFind">From the ' + (qpBookFrom === 'inventory' ? 'inventory' : 'Item Book') + '. Its photo, brand, model and details come with it</label><input class="qp-search" id="qpFind" autocomplete="off" placeholder="Name, brand, model or code"><div class="qp-opts" id="qpFound">' + qpFoundHtml('') + '</div>' +
      '<div class="qp-done"><button type="button" class="qp-btn" data-act="own">Type an item that is not there</button><button type="button" class="qp-btn text" data-act="done">Close</button></div>';
  },
  total() {
    const q = QP.q, groups = Array.from(new Set(q.items.map((i) => _qmTxt(i.opt)).filter(Boolean))), rec = qpClientRec(), want = rec && QP_VAT_OF[rec.vatType];
    return (groups.length > 1 ? '<span class="qp-lbl">Which option do you recommend? The total uses it</span>' + qpPicks('q.recommendedOption', groups.map((g) => [g, 'Option ' + g]), q.recommendedOption) : '') +
      '<span class="qp-lbl">Tax' + (want ? ', the client\'s record says ' + qpE(QM_VATS.filter((x) => x[0] === want)[0][1]) : '') + '</span>' + qpPicks('q.vatOption', QM_VATS, q.vatOption) +
      '<div class="qp-f">' + ((want && want !== q.vatOption) || _qmTxt(q.vatReason) ? qpIn('Why another tax type? Management reads this', 'q.vatReason', q.vatReason, 'w6') : '') + qpIn('Discount in %, off the total before tax', 'q.discountPct', _qmN(q.discountPct) ? q.discountPct : '', 'w3', { mode: 'decimal', ph: '0' }) + '</div>' + qpDone();
  },
  terms() {
    const q = QP.q, d = q.doc, hire = qmHire(q), rec = qpClientRec(), pays = [rec && rec.terms].concat(QM_PAYMENT).filter((x, n, a) => x && a.findIndex((y) => _qmSame(x, y)) === n), dels = hire ? ['Ready now', '1 week after order'] : QM_DELIVERY, byBrand = qmWarranty(Object.assign({}, q, { doc: { warranty: '' } }), qpForm.brands);
    return '<span class="qp-lbl">' + (hire ? 'When is it available?' : 'Delivery') + '</span>' + qpPicks('doc.delivery', dels, d.delivery) + qpOwn('doc.delivery', dels, d.delivery) +
      '<span class="qp-lbl">Payment' + (rec && rec.terms ? ', the first is from the client\'s record' : '') + '</span>' + qpPicks('doc.payment', pays, d.payment) + qpOwn('doc.payment', pays, d.payment) +
      '<span class="qp-lbl">Valid for</span>' + qpPicks('doc.validity', QM_VALID, d.validity) + qpOwn('doc.validity', QM_VALID, d.validity) +
      '<span class="qp-lbl">' + (hire ? 'Support during the hire' : 'Warranty') + (byBrand ? ', from the brand: ' + qpE(byBrand) : '') + '</span>' + (hire ? '' : qpPicks('doc.warranty', (byBrand ? [['', 'As the brand']] : []).concat(QM_WARRANTY.map((w) => [w, w])), d.warranty)) + qpOwn('doc.warranty', QM_WARRANTY, d.warranty) + qpDone();
  },
  more() {
    const q = QP.q, d = q.doc, l = q.lay, hire = qmHire(q), one = (t, v, k, a, b) => '<span class="qp-lbl">' + t + '</span>' + qpPicks(k, [a, b], v);
    return '<span class="qp-lbl">Brochures. They follow the quotation in the same PDF</span>' + (QP.files.length ? '<ul class="qp-files">' + QP.files.map((f, n) => '<li><span>' + qpE(f.name) + '</span><button type="button" class="qp-lnk" data-act="unfile" data-v="' + n + '">Take out</button></li>').join('') + '</ul>' : '') +
      '<div class="qp-picks"><button type="button" class="qp-btn" data-act="file">Attach a PDF</button></div><div class="qp-f">' + qpIn('Note to the client', 'doc.note', d.note, 'w6', { rows: 2 }) + qpIn('Scope of supply, one per line', 'lay.scope', l.scope, 'w3', { rows: 3 }) + qpIn('Not included, one per line', 'lay.exclusions', l.exclusions, 'w3', { rows: 3 }) +
      qpIn('Extra offers, one per line: what it is | PHP 174,150.00', 'lay.options', l.options, 'w6', { rows: 2, hint: 'They are listed under the total and never added to it.' }) + (hire ? qpIn('Rental terms, one per line', 'lay.serviceTerms', l.serviceTerms, 'w6', { rows: 4 }) + qpIn('What kind of hire', 'q.serviceKind', q.serviceKind, 'w3', { ph: 'Tool rental' }) : '') +
      qpIn('Subject', 'q.subject', q.subject, 'w6', { ph: qmSubject(Object.assign({}, q, { subject: '', noSubject: false })) || 'Made from the items', hint: 'Empty is fine: it is made from the items.' }) + '</div>' +
      one('Photos on the PDF', l.photos !== false ? '1' : '', 'lay.photos', ['1', 'Show'], ['', 'Leave out']) + one('Details under each item', d.descMode === 'short' ? 'short' : '', 'doc.descMode', ['', 'Show'], ['short', 'Leave out']) +
      '<span class="qp-lbl">Signed by</span><div class="qp-f">' + qpIn('Name', 'doc.sigName', d.sigName, 'w3') + qpIn('Title', 'doc.sigDesignation', d.sigDesignation, 'w3') + qpIn('Mobile', 'doc.sigMobile', d.sigMobile, 'w2', { type: 'tel' }) + qpIn('Viber', 'doc.sigViber', d.sigViber, 'w2', { type: 'tel', ph: 'Same as the mobile' }) + qpIn('Email', 'doc.sigEmail', d.sigEmail, 'w2', { type: 'email' }) + '</div>' +
      (!qpRep() && QP.mode !== 'late' ? '<div class="qp-f"><label class="w3">Whose client is it?<select data-f="q.salesperson" id="qpWho"></select><span class="hint">Their targets and commission count it.</span></label></div>' : '') + qpDone();
  },
  item(i) {
    const q = QP.q, id = 'i.' + i.key + '.', hire = qmHire(q), lock = qpLocked(i), n = q.items.indexOf(i), ph = QP.photos[i.key], F = (l, k, v, c, o) => qpIn(l, id + k, v, c, o), uoms = QM_UNITS.indexOf(i.uom) >= 0 || !i.uom ? QM_UNITS : [i.uom].concat(QM_UNITS), bases = QM_BASES.indexOf(i.basis) >= 0 || !i.basis ? QM_BASES : [i.basis].concat(QM_BASES);
    const more = i.scope || (i.blocks || []).length || i.group || i.opt || i.hide;
    return '<div class="qp-photo"><span class="qp-ph' + (ph ? '' : ' none') + '">' + (ph ? '<img alt="The photo of this item" src="' + ph + '">' : 'No photo') + '</span><span><button type="button" class="qp-lnk" data-act="photo" data-v="' + i.key + '">' + (ph ? 'Change the photo' : 'Choose a photo') + '</button>' + (ph ? '<br><button type="button" class="qp-lnk" data-act="unphoto" data-v="' + i.key + '">Take the photo out</button>' : '<br><span class="qp-quiet" style="font-size:13px">Or paste a copied picture here</span>') + '</span></div>' +
      '<div class="qp-f">' + F('What we offer', 'name', i.name, 'w6', { rows: 1 }) + F('What the client asked for, if it is not the same', 'ask', i.ask, 'w6', { rows: 1 }) + F('Brand', 'brand', i.brand, 'w2') + F('Model number', 'model', i.model, 'w2') + F('Client\'s own item code', 'code', i.code, 'w2') +
      F('Quantity', 'qty', i.qty, 'w2', { mode: 'decimal', ro: lock }) + qpSel('Unit', id + 'uom', uoms.map((u) => [u, u]), i.uom || 'pc') + F(hire && qmTimed(i) ? 'Price per ' + qpBasis(i.basis, 1) : 'Unit price, before tax', 'price', i.price, 'w2', { mode: 'decimal', ro: lock }) +
      (hire ? qpSel('What it is', id + 'charge', QM_CHARGES.map((x) => [x, x]), i.charge || 'Rental') + qpSel('Price is per', id + 'basis', bases.map((x) => [x, _qmTxt(x).charAt(0) + _qmTxt(x).slice(1).toLowerCase()]), i.basis) + (qmTimed(i) ? F('How many ' + _qmTxt(i.basis).toLowerCase(), 'time', i.time, 'w2', { mode: 'decimal' }) : '') : '') +
      F('Details, one per line', 'specs', (i.specs || []).join('\n'), 'w6', { rows: Math.min(10, Math.max(3, (i.specs || []).length + 1)) }) + '</div>' +
      '<details class="qp-more"' + (more ? ' open' : '') + '><summary>Options, notes and what is included</summary><div class="qp-f">' + F('What is included, one per line', 'scope', i.scope, 'w6', { rows: 3 }) + F('Heading above this item', 'group', i.group, 'w3') + F('Option letter, when the client picks one', 'opt', i.opt, 'w3', { ph: 'A, B' }) + '</div>' +
      '<span class="qp-lbl">The price of this item</span>' + qpPicks(id + 'hide', [['', 'Show'], ['1', 'Write "included"']], i.hide ? '1' : '') + (i.blocks || []).map((b, k) => '<div class="qp-blk"><input data-f="' + id + 'blocks.' + k + '.t" value="' + qpE(b.t) + '" placeholder="Title of the note" aria-label="Title of the note"><button type="button" class="qp-lnk" data-act="unblock" data-v="' + i.key + ':' + k + '">Take out</button><textarea data-f="' + id + 'blocks.' + k + '.b" aria-label="The note">' + qpE(b.b) + '</textarea></div>').join('') +
      '<button type="button" class="qp-lnk" data-act="block" data-v="' + i.key + '">Add a note under this item</button></details>' +
      qpDone((lock && QP.mode !== 'late' ? '<button type="button" class="qp-btn text" data-act="free" data-v="' + i.key + '">Ask for another price or quantity</button>' : '') + (i.prPrice !== null && i.free ? '<button type="button" class="qp-btn text" data-act="relock" data-v="' + i.key + '">Use management\'s price</button>' : '') +
        (n > 0 ? '<button type="button" class="qp-btn text" data-act="up" data-v="' + i.key + '">Move up</button>' : '') + (n < q.items.length - 1 ? '<button type="button" class="qp-btn text" data-act="down" data-v="' + i.key + '">Move down</button>' : '') + '<button type="button" class="qp-btn text bad" data-act="out" data-v="' + i.key + '">Take out</button>');
  }
};
function qpEditHtml(id) { if (id.indexOf('i:') === 0) { const i = qpItem(id.slice(2)); return i ? qpEdits.item(i) : ''; } return qpEdits[id] ? qpEdits[id]() : ''; }
const qpItem = (key) => QP.q.items.filter((i) => i.key === key)[0];
/** Lines of the request that are priced and not on this quotation. */
function qpLeft() {
  if (!QP.pr) return [];
  const on = {}; QP.q.items.forEach((i) => { on[i.prLine] = 1; });
  return QP.mode === 'new' ? flowPrRemaining(QP.pr, {}).ready.filter((l) => !on[+l.line]) : [];
}
function qpFoundHtml(text) {
  if (!qpBook) return '<div class="qp-row quiet">Reading the items…</div>';
  const hit = qpBookFind(text);
  if (!hit.length) return '<div class="qp-row quiet">Nothing with that name. Type it as a new item.</div>';
  return hit.slice(0, 8).map((b) => { const l = qpLast(b); return '<button type="button" class="qp-row" data-act="addbook" data-v="' + qpBook.indexOf(b) + '"><span><b>' + qpE(_qmCut(qmSplit(b.name).name, 90)) + '</b><small>' + qpE([b.brand, b.model || (_qmBlank(b.itemNo) ? '' : b.itemNo)].filter(Boolean).join(' ')) + '</small></span>' + (l ? '<span class="r qp-num qp-quiet">last ' + qpP(l.price) + '<small>' + qpE(qpDay(l.date)) + '</small></span>' : '') + '</button>'; }).join('') +
    (hit.length > 8 ? '<div class="qp-row quiet">' + (hit.length - 8) + ' more. Type a few letters.</div>' : '');
}
const qpFold = (id) => { const s = Array.from(document.querySelectorAll('#qpWrap .qp-sec')).filter((x) => x.dataset.sec === id)[0]; return s ? { sec: s, view: s.querySelector('[data-act="open"]'), fold: s.querySelector(':scope > .qp-fold') } : null; };
function qpFill(p, id) {
  const box = p.fold.firstElementChild; box.innerHTML = '<div class="qp-edit">' + qpEditHtml(id) + '</div>'; box.querySelectorAll('textarea.one').forEach(qpGrow);
  if (id === 'client') qpMountClient();
  if (id === 'add') qpNeedBook().then(() => { const f = _qp('qpFind'), l = _qp('qpFound'); if (f && l) l.innerHTML = qpFoundHtml(f.value); });
  if (id === 'more') qpFillWho();
}
function qpOpen(id, field) {
  if (!QP || !qpOpenMode() || QP.busy) return;
  const was = QP.open;
  if (was && was !== id) qpShut();
  const p = qpFold(id); if (!p) { qpPaint(); const again = qpFold(id); if (!again) return; return qpOpen(id, field); }
  if (was !== id) {
    QP.open = id; clearTimeout(p.fold._t); qpFill(p, id);
    p.fold.inert = false; p.view.setAttribute('aria-expanded', 'true');
    void p.fold.offsetHeight; p.fold.classList.add('open');
    p.fold._t = setTimeout(() => p.fold.classList.add('still'), 480);   // a client's list may hang out of the part once it rests
  }
  const find = field && Array.from(p.fold.querySelectorAll('[data-f]')).filter((x) => x.dataset.f === field || x.dataset.f.split('.').slice(-1)[0] === field || x.dataset.f === 'q.' + field)[0];
  const d = find && find.closest('details'); if (d) d.open = true;
  const f = find || (window.innerWidth > 1199 ? p.fold.querySelector('input:not([readonly]):not([type="hidden"]),textarea') : null);
  if (f) setTimeout(() => { f.focus({ preventScroll: !find }); if (find && f.select && f.tagName === 'INPUT') try { f.select(); } catch (e) { /* a date field */ } }, 30);
  setTimeout(() => qpInView(p.sec), 60);
}
function qpInView(el) {
  const r = el.getBoundingClientRect(), top = (parseFloat(hxToken('--l-bar')) || 0) + 64;
  const box = el.querySelector('.qp-fold'), low = box ? box.getBoundingClientRect().top : r.top;   // the boxes to fill in must be seen, not only the part that was tapped
  if (r.top < top || r.top > window.innerHeight * 0.7 || low > window.innerHeight * 0.6) window.scrollTo({ top: window.scrollY + r.top - top - 8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function qpShut(back) {
  const id = QP && QP.open; if (!id) return;
  QP.open = ''; const p = qpFold(id); if (!p) return;
  p.fold.classList.remove('still', 'open'); p.fold.inert = true; p.view.setAttribute('aria-expanded', 'false');
  clearTimeout(p.fold._t); p.fold._t = setTimeout(() => { p.fold.firstElementChild.innerHTML = ''; }, 480);
  if (back) p.view.focus({ preventScroll: true });
}
/** The open part is made again, because a tap changed which boxes it has. The focus stays where it was. */
function qpRefold() {
  const id = QP && QP.open; if (!id) return;
  const p = qpFold(id); if (!p) return;
  const a = document.activeElement, k = a && p.fold.contains(a) ? a.dataset.f || (a.dataset.act || '') + '|' + (a.dataset.v || '') : ''; let at = null; try { at = k && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null; } catch (e) { /* a date box has no caret */ }
  const more = Array.from(p.fold.querySelectorAll('details')).map((d) => d.open);
  qpFill(p, id);
  p.fold.querySelectorAll('details').forEach((d, n) => { if (more[n]) d.open = true; });
  if (k) { const b = Array.from(p.fold.querySelectorAll('[data-f],[data-act]')).filter((x) => (x.dataset.f || (x.dataset.act || '') + '|' + (x.dataset.v || '')) === k)[0]; if (b) { b.focus({ preventScroll: true }); if (at) try { b.setSelectionRange(at[0], at[1]); } catch (e) { /* no caret */ } } }
}
function qpGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(220, t.scrollHeight + 2) + 'px'; }
let qpPick = null;
async function qpMountClient() {
  const root = _qp('qpClientPick'); if (!root) return;
  if (qpRep() && qSession.role === 'sales') {
    if (!qpClientBook) { root.innerHTML = '<p class="qp-say">Reading your Client Book…</p>'; await qpNeedClients(); }
    if (!document.body.contains(root)) return;
    if (qpClientBook) {
      qpPick = cpMount(root, { clients: qpClientBook, lists: qpClientLists, required: true, label: 'Client', onPick: qpClientChosen });
      const now = qpBookClient(); if (qpPick && now) qpPick.pick(now);
      return;
    }
  }
  root.innerHTML = '<label class="qp-lbl" for="qpCq">Client</label><input class="qp-search" id="qpCq" autocomplete="off" placeholder="Type a few letters" value="' + qpE(QP.q.customer) + '"><div class="qp-opts" id="qpCl" hidden></div>';
}
function qpClientRows(text) {
  const k = cpKey(text), hit = qpForm.clients.filter((c) => !k || cpKey(c.company).indexOf(k) >= 0), exact = hit.some((c) => cpKey(c.company) === k);
  return hit.slice(0, 7).map((c) => '<button type="button" class="qp-row" data-act="client" data-v="' + qpForm.clients.indexOf(c) + '"><span><b>' + qpE(c.company) + '</b><small>' + (c.vatType ? qpE(QM_VATS.filter((x) => x[0] === QP_VAT_OF[c.vatType])[0][1]) : 'No tax type on record') + '</small></span></button>').join('') +
    (text.trim() && !exact ? '<button type="button" class="qp-row" data-act="clientnew" data-v="' + qpE(text.trim()) + '"><span><b>Use "' + qpE(text.trim()) + '"</b><small>Not in the list</small></span></button>' : '');
}
let qpClientLists = {};
async function qpNeedClients() {
  if (qpClientBook || !qpRep() || qSession.role !== 'sales') return qpClientBook;
  const b = await cpLoadBook({}); if (b.ok) { qpClientBook = b.clients; qpClientLists = b.lists || {}; }
  return qpClientBook;
}
async function qpFillWho() {
  const s = _qp('qpWho'); if (!s) return;
  if (!qpUsers) { const r = await apiGetUsers().catch(() => null); qpUsers = flowShown((r && r.data) || []).filter((u) => ['sales', 'leadgen', 'admin', 'director', 'management'].indexOf(String(u.role || '').toLowerCase()) >= 0).map((u) => String(u.name || u.fullName || '').trim()).filter(Boolean); }
  const now = QP.q.salesperson || (QP.rec && QP.rec.salesperson) || qSession.name;
  s.innerHTML = Array.from(new Set(qpUsers.concat([now, qSession.name]))).filter(Boolean).sort().map((n) => '<option' + (n === now ? ' selected' : '') + '>' + qpE(n) + '</option>').join('');
}

/* ── the side: checks, what changed, who decides ── */
function qpCheckHtml(x, n) { return '<div class="qp-chk ' + x.lv + '">' + QP_ICON[x.lv] + '<p>' + (x.lv === 'ok' ? qpE(x.t) : '<b>' + qpE(x.t) + '</b>') + '</p>' + (x.fix.length ? '<div class="qp-acts">' + x.fix.map((f, k) => '<button type="button" class="qp-lnk" data-act="fix" data-n="' + qpE(x.id + ':' + k) + '" data-v="' + n + ':' + k + '">' + qpE(f[0]) + '</button>').join('') + '</div>' : '') + '</div>'; }
function qpDiffHtml(list) { return '<ul class="qp-diff">' + qmShowChanges(list).map((c) => '<li><small>' + qpE(c.what) + '</small>' + (c.from ? '<s>' + qpE(c.from) + '</s> ' : '') + '<b>' + qpE(c.to || 'taken out') + '</b></li>').join('') + '</ul>'; }
function qpStepsHtml(at) { return '<ol class="qp-steps">' + ['Draft', 'Waiting for approval', 'Ready to send', 'With the client'].map((s, n) => '<li class="' + (n === at ? 'now' : n < at ? 'was' : '') + '">' + s + '</li>').join('') + '</ol>'; }
function qpVersHtml() {
  const r = QP.rec; if (!r) return '';
  const rows = [], now = _qmN(r.rev), st = r.status === 'Sent' ? 'with the client' + (r.sentAt ? ' since ' + qpDay(flowDate(r.sentAt)) : '') : String(r.status || '').toLowerCase();
  const line = (t, s, link) => '<li><span>' + qpE(t) + '<small>' + qpE(s) + '</small></span>' + (link ? '<button type="button" class="qp-lnk" data-act="see" data-v="' + qpE(link) + '" data-n="' + qpE(t) + '">See it</button>' : '') + '</li>';
  rows.push(line(now ? 'Rev ' + now : 'First version', st, r.pdfLink));
  (QP.versions || []).filter((v) => _qmN(v.rev) < now && v.state !== 'Sent back' && v.state !== 'Taken back' && v.state !== 'Replaced' && v.state !== 'Waiting').forEach((v) => rows.push(line(v.rev ? 'Rev ' + v.rev : 'First version', v.sentAt ? 'sent ' + qpDay(flowDate(v.sentAt)) : 'approved, never sent', v.pdfLink)));
  return '<ul class="qp-vers">' + rows.join('') + '</ul>';
}
function qpRailHtml() {
  const r = QP.rec || {}, M = QP.mode, bad = QP.checks.filter((x) => x.lv === 'stop'), S = '<div class="qp-stack">', L = (a, t, v) => '<button type="button" class="qp-lnk" data-act="' + a + '"' + (v ? ' data-v="' + qpE(v) + '"' : '') + '>' + t + '</button>';
  if (M === 'new' || M === 'edit') return '<h2>' + (bad.length ? bad.length + (bad.length > 1 ? ' things' : ' thing') + ' to finish' : 'Ready to send for approval') + '</h2>' + QP.checks.map(qpCheckHtml).join('') +
    '<div class="qp-stack" style="margin-top:12px">' + L('save', 'Save as a draft') + (QP.pr && M === 'edit' && qpNewPrices().length ? L('reprice', 'Use management\'s new prices') : '') + '</div>' + qpStepsHtml(0);
  if (M === 'wait') return qpMayApprove(r) ? qpDecideHtml() : '<h2>' + (r.status === 'Pending Admin' ? 'Waiting for admin' : 'Waiting for management') + '</h2><p class="qp-say">Nothing can be changed while it waits.</p>' + (qpMayAct(r) ? S + L('takeback', 'Take it back and edit') + '</div>' : '') + qpStepsHtml(1);
  if (M === 'latewait') {
    const c = r.change || {}, n = _qmN(c.rev) || qpRevNext();
    const head = '<h2>Rev ' + n + ' is waiting for approval</h2><p class="qp-say">' + (r.status === 'Sent' ? 'The version the client has still counts until then.' : 'The approved version still counts until then.') + '</p>' + (c.reason ? '<p class="qp-say">"' + qpE(c.reason) + '"</p>' : '') + qpDiffHtml(c.changes || []) + (c.total ? '<p class="qp-say qp-num">New total <b>' + qpP(c.total) + '</b></p>' : '');
    return head + (qpMayApprove(r) ? '<div class="qp-stack wide"><button type="button" class="qp-btn" data-act="reject">Send back</button><button type="button" class="qp-btn main" data-act="approve">Approve</button></div>' : '') + (c.pdfLink ? S + '<button type="button" class="qp-lnk" data-act="see" data-v="' + qpE(c.pdfLink) + '" data-n="Rev ' + n + '">See Rev ' + n + '</button></div>' : '') + (qpMayAct(r) && r && r.change && qSession.role !== 'management' ? S + L('takeback', 'Take it back and edit') + '</div>' : '') + qpVersHtml();
  }
  if (M === 'late') {
    const ch = QP.changes, big = ch.some((c) => c.big);
    if (!ch.length) return (r.status === 'Approved' ? '<h2>' + (_qmN(r.rev) ? 'Rev ' + _qmN(r.rev) + ' is ready' : 'Approved, ready') + ' to send</h2><p class="qp-say">You can still change any part.</p>' : '<h2>Change any part</h2><p class="qp-say">Tap what you want to change. The client keeps this version until you send a new one.</p>') +
      S + L('copyto', 'Copy to a new quotation') + '</div>' + qpVersHtml();
    return '<h2>What changed</h2>' + qpDiffHtml(ch) + '<p class="qp-say">' + (big ? 'Management must approve, because the price or a promise changed.' : 'No new approval needed. Management sees it in the history.') + '</p>' + S + L('putback', 'Put everything back') + '</div>' + bad.map((x) => qpCheckHtml(x, QP.checks.indexOf(x))).join('') + qpVersHtml();
  }
  if (M === 'ordered') return '<h2>The client already ordered this</h2><p class="qp-say">The order follows this quotation, so it stays as the client accepted it.</p>' + S + (['admin', 'accounting', 'management', 'director'].indexOf(qSession.role) >= 0 ? '<a class="qp-lnk" href="flow-sales-orders.html">Change the order</a>' : '') + L('extra', 'Quote extra items') + L('copyto', 'Copy to a new quotation') + '</div>' + (qpRep() ? '<p class="qp-say">A change to the order itself is made by admin.</p>' : '') + qpVersHtml();
  if (M === 'closed') return '<h2>' + qpE(r.status) + '</h2>' + (r.closedReason || r.resultReason ? '<p class="qp-say">' + qpE(r.closedReason || r.resultReason) + '</p>' : '') + S + (qpMayAct(r) ? L('reopen', 'Open it again') : '') + L('copyto', 'Copy to a new quotation') + '</div>' + qpVersHtml();
  return '<h2>' + qpE(r.status || '') + '</h2>' + qpVersHtml();
}
/** Prices management changed on the request after this draft was made. */
function qpNewPrices() { const by = {}; ((QP.pr && QP.pr.items) || []).forEach((l) => { by[+l.line] = _qmR2(_qmN(l.finalPrice)); }); return QP.q.items.filter((i) => i.prLine && by[i.prLine] > 0 && Math.abs(by[i.prLine] - _qmN(i.price)) > 0.004); }
/** The one blue button: {t, off, also}. */
function qpMain() {
  const M = QP.mode, r = QP.rec || {}, bad = QP.checks.filter((x) => x.lv === 'stop').length;
  if (QP.busy) return { t: QP.busy + '…', off: true };
  if (M === 'new' || M === 'edit') return { t: 'Send for approval' };
  if (M === 'late') { const ch = QP.changes; return ch.length ? { t: ch.some((c) => c.big) ? 'Send Rev ' + qpRevNext() + ' for approval' : 'Save as Rev ' + qpRevNext(), off: false && bad } : r.status === 'Approved' ? { t: 'Send to the client' } : { t: 'No changes yet', off: true }; }
  if ((M === 'wait' || M === 'latewait') && !qpMayApprove(r)) return { t: 'Waiting for approval', off: true };
  return { t: '' };
}

/* ── typing and tapping ── */
function qpSet(path, v) {
  const p = path.split('.'), q = QP.q;
  if (p[0] === 'i') {
    const i = qpItem(p[1]); if (!i) return; const k = p[2];
    if (k === 'blocks') { i.blocks[+p[3]][p[4]] = v; return; }
    if (k === 'specs') i.specs = String(v).split('\n');
    else if (k === 'hide') i.hide = !!v;
    else if (k === 'opt') i.opt = _qmTxt(v).toUpperCase();
    else {
      if (k === 'model' && !i.itemId && (_qmBlank(i.itemNo) || i.itemNo === i.model)) i.itemNo = _qmTxt(v);   // an item typed by hand goes by its model number
      i[k] = v;
      if (k === 'basis') i.time = qmTimed(i) ? i.time || 1 : '';
      if (k === 'charge' && v === 'Deposit') { i.basis = 'LOT'; i.time = ''; }
    }
  } else if (p[0] === 'doc') q.doc[p[1]] = v;
  else if (p[0] === 'lay') q.lay[p[1]] = p[1] === 'photos' ? !!v : v;
  else q[p[1]] = v;
}
const QP_FULL = { 'q.cameBy': 1, 'q.vatOption': 1, basis: 1, charge: 1 };   // these change which boxes the part has
function qpAct(a, v, el) {
  const q = QP && QP.q;
  if (a === 'back') return qpDepth > 0 ? history.back() : qpClose();
  if (a === 'open') return QP.open === v ? qpShut(true) : qpOpen(v);
  if (a === 'done') return qpShut(true);
  if (a === 'pdf') return qpSeePdf();
  if (a === 'see') return qpSeeLink(v, el.dataset.n);
  if (a === 'main') return qpGoMain();
  if (qpLate[a]) return qpLate[a](v, el);
  if (!qpOpenMode() || QP.busy) return;
  const i = v && qpItem(String(v).split(':')[0]), at = i ? q.items.indexOf(i) : -1;
  if (a === 'seg') { const k = v.split(':'); if (k[0] === 'kind') qmSetKind(q, k[1]); else q.budget = !!k[1]; q.v = 3; qpRefold(); }
  else if (a === 'pick') {
    const c = v.indexOf(':'), k = v.slice(0, c), x = v.slice(c + 1);
    if (k === 'contact') { qpContact(qpBookClient().contacts[+x]); qpRefold(); } else { qpSet(k, x); if (k === 'q.vatOption') q.vatReason = ''; qpRefold(); }
  } else if (a === 'fix') { const f = v.split(':'), x = QP.checks[+f[0]]; if (x) qpFix(x.fix[+f[1]]); return; }
  else if (a === 'client') { const c = qpForm.clients[+v]; qpClientChosen({ company: c.company, clientNo: c.clientNo }); hxToast(c.company + ': tax type and payment filled in', { tone: 'ok' }); return; }
  else if (a === 'clientnew') { qpClientChosen({ company: v, clientNo: '' }); return; }
  else if (a === 'addbook') return qpAddBook(qpBook[+v]);
  else if (a === 'addline') { const l = qpLeft().filter((x) => String(x.line) === v)[0]; if (l) { const one = qmFromPr(q, QP.pr, [l], qpBook || []).items[0]; q.items.push(one); qmSetKind(q, q.quoteType); qpRefold(); qpBookFacts(one); } }
  else if (a === 'own') { const n = qmItem({ price: '', own: true }); q.items.push(n); qmSetKind(q, q.quoteType); q.v = 3; qpTouch(); qpPaint(); return qpOpen('i:' + n.key, 'name'); }
  else if (a === 'up' || a === 'down') { q.items.splice(at, 1); q.items.splice(at + (a === 'up' ? -1 : 1), 0, i); qpPaint(); qpRefold(); qpInView(qpFold('i:' + i.key).sec); }
  else if (a === 'out') { qpShut(); q.items.splice(at, 1); qpTouch(); hxSnackbar(_qmCut(i.name || 'Item', 40) + ' taken out', { action: 'Undo', onAction: () => { if (QP && QP.q === q) { q.items.splice(at, 0, i); qpTouch(); } } }); return; }
  else if (a === 'free') { i.free = true; qpRefold(); qpOpen('i:' + i.key, 'price'); hxToast('Type the price you need. Management sees both prices in the approval.', { tone: 'info' }); }
  else if (a === 'relock') { i.free = false; i.price = i.prPrice; i.qty = i.prQty || i.qty; qpRefold(); }
  else if (a === 'block') { i.blocks.push({ t: '', b: '' }); qpRefold(); }
  else if (a === 'unblock') { i.blocks.splice(+v.split(':')[1], 1); qpRefold(); }
  else if (a === 'photo') return qpChoosePhoto(i.key);
  else if (a === 'unphoto') { delete QP.photos[i.key]; QP.dirtyPhoto[i.key] = true; qpRefold(); }
  else if (a === 'file') return _qp('qpFile').click();
  else if (a === 'unfile') { QP.files.splice(+v, 1); qpRefold(); }
  else return;
  qpTouch();
}
/** The button beside a check: fixes it, or opens the box where it is fixed. */
function qpFix(f) {
  const q = QP.q, a = f[1], x = f[2], y = f[3], i = x && qpItem(x);
  if (a === 'open') return qpOpen(x, y);
  if (a === 'photo') return qpChoosePhoto(x);
  if (a === 'ok') q.doc.ok = Object.assign({}, q.doc.ok, { [x]: y });
  else if (a === 'vat') { q.vatOption = x; q.vatReason = ''; } else if (a === 'came') q.cameBy = x; else if (a === 'term') q.doc[x] = y; else if (a === 'recommend') q.recommendedOption = x;
  else if (a === 'nooption') { q.items.forEach((k) => { k.opt = ''; }); q.recommendedOption = ''; }
  else if (a === 'tidy') { const n = qmTidy(i), was = Object.assign({}, i); Object.assign(i, n); q.v = 3; qpRefold(); qpTouch(); hxSnackbar('Sorted into name, brand, model and details', { action: 'Undo', onAction: () => { Object.assign(i, was); qpRefold(); qpTouch(); } }); return; }
  else if (a === 'code') { i.code = i.model; if (_qmCode(i.itemNo) === _qmCode(i.model)) i.itemNo = ''; const b = (qpBook || []).filter((k) => i.itemId && k.itemId === i.itemId)[0]; i.model = (b && !_qmSame(b.model, i.code) && b.model) || ''; if (i.model && !i.itemNo) i.itemNo = i.model; hxToast(i.model ? 'Moved. The model is from the Item Book: ' + i.model : 'Moved. Type the real model number if there is one.', { tone: 'ok' }); }
  else if (a === 'askprice') { q.doc.askMgmt = 'please check the prices, they are from ' + q.from.copy + (q.from.on ? ' of ' + qpDay(q.from.on) : ''); q.doc.ok = Object.assign({}, q.doc.ok, { old: q.from.copy }); hxToast('Management is asked to check the prices in the approval.', { tone: 'ok' }); }
  else if (a === 'clean') qpClean();
  qpRefold(); qpTouch();
}
function qpClean() {
  const q = QP.q; ['subject', 'plantSite'].forEach((k) => { q[k] = qmClean(q[k]); });
  ['note', 'delivery', 'payment', 'warranty', 'address'].forEach((k) => { q.doc[k] = qmClean(q.doc[k]); }); ['scope', 'exclusions', 'options', 'serviceTerms'].forEach((k) => { q.lay[k] = qmClean(q.lay[k]); });
  q.items.forEach((i) => { ['name', 'ask', 'brand', 'model', 'scope'].forEach((k) => { i[k] = qmClean(i[k]); }); i.specs = i.specs.map(qmClean); i.blocks.forEach((b) => { b.t = qmClean(b.t); b.b = qmClean(b.b); }); });
}

function qpWire() {
  const root = _qp('qpQuote');
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled && QP) qpAct(b.dataset.act, b.dataset.v, b); });
  root.addEventListener('input', (e) => {
    const t = e.target; if (!QP) return;
    if (t.id === 'qpFind') { _qp('qpFound').innerHTML = qpFoundHtml(t.value); return; }
    if (t.id === 'qpCq') { const l = _qp('qpCl'); l.hidden = false; l.innerHTML = qpClientRows(t.value); return; }
    if (!t.dataset.f || t.tagName === 'SELECT') return;
    if (t.classList.contains('one')) qpGrow(t);
    if (t.closest('.qp-f') && /^(doc\.(delivery|payment|validity|warranty)|q\.plantSite)$/.test(t.dataset.f) && !t.value.trim()) return;   // an emptied "own" box leaves the choice above it
    qpSet(t.dataset.f, t.value); qpTouch();
  });
  root.addEventListener('focusin', (e) => { if (e.target.id === 'qpCq') { const l = _qp('qpCl'); l.hidden = false; l.innerHTML = qpClientRows(''); e.target.select(); } });
  root.addEventListener('change', (e) => {
    const t = e.target, f = t.dataset.f; if (!f || !QP) return;
    if (t.tagName === 'SELECT') qpSet(f, t.value);
    if (/\.(basis|charge)$/.test(f) || /^(doc\.(delivery|payment|validity|warranty)|q\.(plantSite|vatReason))$/.test(f)) setTimeout(qpRefold, 0);
    qpTouch();
  });
  root.addEventListener('paste', (e) => {
    const f = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((x) => /^image\//.test(x.type))[0];
    if (f && QP && QP.open.indexOf('i:') === 0) { e.preventDefault(); qpTakePhoto(QP.open.slice(2), f); }
  });
  document.addEventListener('keydown', (e) => {
    if (!QP || e.defaultPrevented) return;
    if (e.key === 'Escape') { if (qpScrimOn()) qpScrimOff(); else if (QP.open && !document.querySelector('.cp-list:not([hidden])')) qpShut(true); }
    else if (e.key === 'Enter' && e.target.matches && e.target.matches('#qpQuote .qp-edit input[data-f]')) { e.preventDefault(); qpShut(true); }
  });
  window.addEventListener('popstate', () => {
    if (QP ? QP.at === location.search : !location.search) return;   // a phone sheet closing also comes through here: the page is where it was
    qpDepth = Math.max(0, qpDepth - 1); qpScrimOff(); if (QP) qpKeepNow(); qpRoute(new URLSearchParams(location.search));
  });
  window.addEventListener('pagehide', qpKeepNow);
  window.addEventListener('resize', qpLater);
}
