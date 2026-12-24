/* quote-save.js — A452 · what happens to a quotation after it is typed: kept on this computer while it is worked on, its photos
 * and brochures filed, its PDF made, saved, sent for approval, changed after approval, decided, and sent to the client.
 * The PDF is made from the same stored form the server keeps (qmStored), so the two cannot differ, and nothing is called sent
 * before the server says it filed the PDF. */

/* ── work in progress, kept in this browser per person ── */
const QP_DB = { name: 'hx-quotes', store: 'work' };
function qpDb() {
  return new Promise((ok, no) => {
    if (!window.indexedDB) return no(new Error('no store'));
    const r = indexedDB.open(QP_DB.name, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(QP_DB.store); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function qpDbDo(mode, fn) {
  const db = await qpDb();
  try { return await new Promise((ok, no) => { const t = db.transaction(QP_DB.store, mode), r = fn(t.objectStore(QP_DB.store)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
}
const qpKeepKey = (key) => String(qSession.name || '') + '|' + key;
const qpEmpty = () => !QP.q.customer && !QP.q.items.length;
let qpKeepTimer = 0;
function qpKeep() { clearTimeout(qpKeepTimer); qpKeepTimer = setTimeout(qpKeepNow, 700); }
function qpKeepNow() {
  clearTimeout(qpKeepTimer);
  const x = QP; if (!x || !x.dirty || x.busy || !qpOpenMode() || qpEmpty()) return;
  x.dirtyKept = true;
  const val = JSON.parse(JSON.stringify({ q: x.q, ref: x.ref, no: x.no, base: x.base ? _qmStamp(x.base) : '', rev: x.rec ? _qmN(x.rec.rev) : 0, dirtyPhoto: x.dirtyPhoto, at: Date.now(), pr: x.pr ? x.pr.prNo : '' }));
  val.photos = Object.assign({}, x.photos); val.files = x.files.slice();
  qpDbDo('readwrite', (s) => s.put(val, qpKeepKey(x.key))).then(() => { if (QP === x && !x.kept) { x.kept = true; qpLater(); } }).catch(() => { x.kept = false; });
}
function qpForget(key) { return qpDbDo('readwrite', (s) => s.delete(qpKeepKey(key))).catch(() => null); }
/** The work left on this computer, put back. A copy made from an older version than the server's is not used. */
async function qpRestore() {
  const x = QP, got = await qpDbDo('readonly', (s) => s.get(qpKeepKey(x.key))).catch(() => null);
  if (!got || !got.q || QP !== x || !qpOpenMode()) return false;
  if (x.base && (got.base !== _qmStamp(x.base) || got.rev !== _qmN(x.rec.rev))) { qpForget(x.key); return false; }
  Object.assign(x, { q: got.q, ref: got.ref || x.ref, photos: Object.assign({}, x.photos, got.photos), dirtyPhoto: got.dirtyPhoto || {}, files: got.files || [], restored: true, kept: true, dirty: true, notice: null });
  qpDraw(); return true;
}
async function qpKept() {
  const me = qpKeepKey('');
  const keys = await qpDbDo('readonly', (s) => s.getAllKeys()).catch(() => []), out = [];
  for (const k of (keys || []).filter((y) => String(y).indexOf(me) === 0)) { const v = await qpDbDo('readonly', (s) => s.get(k)).catch(() => null); if (v && v.q) out.push(Object.assign({ key: String(k).slice(me.length) }, v)); }
  return out.sort((a, b) => b.at - a.at);
}

/* ── photos and brochures ── */
async function qpSmaller(dataUrl) {
  try { const b = await (await fetch(dataUrl)).blob(); return await flowDownscaleImage(b, 900, 0.85); } catch (e) { return dataUrl; }
}
async function qpReadPhotos(no) {
  const r = await fetchFlow('getQuotationPhotos', { quotationNo: no }, { fresh: true });
  if (!r || r.success === false) throw new Error((r && r.message) || 'The photos could not be read.');
  const by = {}, twice = [];
  (r.data || []).forEach((d) => { const k = String(d.lineKey || ''); if (!k) return; if (by[k]) twice.push(by[k].docId); by[k] = { docId: d.docId, url: 'data:' + (d.mimeType || 'image/jpeg') + ';base64,' + d.base64 }; });
  return { by, twice };
}
/** The filed photos and brochures of a quotation. Until they are read, the PDF is not made again: it would lose them. */
async function qpLoadPhotos(no) {
  const x = QP; if (!x || x.no !== String(no) || x.docsRead) return;
  x.loading++; qpLater();
  try {
    const [p, b] = await Promise.all([qpReadPhotos(no), fetchFlow('getQuotationPhotos', { quotationNo: no, kind: 'Brochure' }, { fresh: true })]);
    Object.keys(p.by).forEach((k) => { x.docs[k] = p.by[k].docId; if (!x.dirtyPhoto[k]) x.photos[k] = p.by[k].url; });
    const had = ((b && b.data) || []).map((d) => ({ name: d.fileName, dataUrl: 'data:application/pdf;base64,' + d.base64, docId: d.docId }));
    if (!x.restored) x.files = had; x.filesWere = had.map((f) => f.name); x.fileDocs = had.map((f) => f.docId);
    x.docsRead = true; x.photoError = '';
  } catch (e) { x.photoError = 'The filed photos could not be read back. Reload the page before you change this quotation.'; if (QP === x) x.notice = ['bad', x.photoError]; }
  x.loading--; if (QP === x) { qpLater(); if (x.open.indexOf('i:') === 0) qpRefold(); }
}
let qpPhotoFor = '';
function qpChoosePhoto(key) { qpPhotoFor = key; const f = _qp('qpPhoto'); f.value = ''; f.click(); }
async function qpTakePhoto(key, file) {
  if (!file || !QP) return;
  if (!/^image\//.test(file.type)) return hxToast('That is not a picture.', { tone: 'error' });
  try { QP.photos[key] = await flowDownscaleImage(file, 900, 0.85); } catch (e) { return hxToast('That picture could not be read.', { tone: 'error' }); }
  QP.dirtyPhoto[key] = true; qpTouch(); qpRefold();
}
async function qpTakeFiles(list) {
  for (const f of Array.from(list || [])) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { hxToast(f.name + ' is not a PDF.', { tone: 'error' }); continue; }
    if (f.size > 8 * 1024 * 1024) { hxToast(f.name + ' is larger than 8 MB. Attach only the pages the client needs.', { tone: 'error' }); continue; }
    try { QP.files.push({ name: f.name, dataUrl: await fileToDataURL(f) }); } catch (e) { hxToast(f.name + ' could not be read.', { tone: 'error' }); }
  }
  qpTouch(); qpRefold();
}
/** File what is new, then take out what it replaces: never the other way round. Says what could not be filed. */
async function qpFileMedia(no, x) {
  const keys = {}, jobs = [], fails = [], b64 = (u) => String(u).split(',')[1] || '', drop = (id) => postFlow('deleteDocument', { docId: id }).catch(() => null);
  x.q.items.forEach((i) => { keys[i.key] = 1; const u = x.photos[i.key], had = x.docs[i.key]; if (u && (!had || x.dirtyPhoto[i.key])) jobs.push(['photo', i.key, u, had]); else if (!u && had && x.docsRead) jobs.push(['gone', i.key, '', had]); });
  if (x.docsRead) Object.keys(x.docs).forEach((k) => { if (!keys[k]) jobs.push(['gone', k, '', x.docs[k]]); });
  x.files.forEach((f) => { if (!f.docId) jobs.push(['file', f.name, f.dataUrl, '', f]); });
  (x.fileDocs || []).forEach((id) => { if (!x.files.some((f) => f.docId === id)) jobs.push(['gone', '', '', id]); });
  let n = 0;
  for (const j of jobs) {
    if (j[0] !== 'gone') qpBusy('Filing ' + (++n) + ' of ' + jobs.filter((k) => k[0] !== 'gone').length, x);
    if (j[0] === 'gone') { await drop(j[3]); if (j[1]) delete x.docs[j[1]]; continue; }
    const mime = j[0] === 'file' ? 'application/pdf' : (/^data:([^;]+)/.exec(j[2]) || [])[1] || 'image/jpeg';
    const r = await postFlow('addDocument', { module: 'Quotation', refNo: no, docType: j[0] === 'file' ? 'Brochure' : 'Item Photo', fileName: j[0] === 'file' ? j[1] : 'photo-' + j[1] + (mime === 'image/png' ? '.png' : '.jpg'), fileBase64: b64(j[2]), mimeType: mime }).catch(() => null);
    if (!r || !r.success) { fails.push(j[0] === 'file' ? j[1] : 'a photo'); continue; }
    if (j[4]) j[4].docId = r.docId; else { x.docs[j[1]] = r.docId; x.dirtyPhoto[j[1]] = false; if (j[3]) await drop(j[3]); }
  }
  x.fileDocs = x.files.map((f) => f.docId).filter(Boolean); x.filesWere = x.files.map((f) => f.name);
  return fails;
}

/* ── the PDF ── */
async function qpMakePdf(st, x, no, rev) {
  if (x.photoError) throw new Error(x.photoError);
  for (let n = 0; x.loading && n < 120; n++) await new Promise((r) => setTimeout(r, 250));   // the filed photos are still being read
  if (x.photoError) throw new Error(x.photoError);
  const body = qmPdfPayload(st, { no, rev, photos: x.photos });
  if (x.files.length) body.brochures = x.files.map((f) => f.dataUrl);
  const res = await fetch('/flow/quotation-pdf', { method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  if (!res.ok) { let m = ''; try { m = (await res.json()).message || ''; } catch (e) { /* no words */ } throw new Error('The PDF could not be made' + (m ? ': ' + m : '. Try again.')); }
  return res.blob();
}
const qpB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onerror = no; r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
const qpPdfName = (no, rev) => 'Quotation_' + no + (rev ? '_Rev' + rev : '') + '.pdf';

/* ── over the page: the paper, and small sheets ── */
let qpBack = null, qpUrl = '';
const qpScrimOn = () => _qp('qpScrim').classList.contains('on');
function qpScrimShow(kind, html, label) {
  const s = _qp('qpScrim'); if (!qpScrimOn()) qpBack = document.activeElement;
  s.className = 'qp-scrim ' + kind; s.setAttribute('aria-label', label); s.innerHTML = html; s.inert = false; void s.offsetHeight; s.classList.add('on'); document.body.style.overflow = 'hidden';
  const f = s.querySelector('[data-first]') || s.querySelector('button'); if (f) f.focus({ preventScroll: true });
}
function qpScrimOff() {
  const s = _qp('qpScrim'); if (!s || !qpScrimOn()) return;
  s.classList.remove('on'); s.inert = true; document.body.style.overflow = '';
  setTimeout(() => { if (!qpScrimOn()) s.innerHTML = ''; }, 260);
  if (qpUrl) { const u = qpUrl; qpUrl = ''; setTimeout(() => URL.revokeObjectURL(u), 60000); }
  if (qpBack && document.body.contains(qpBack)) qpBack.focus({ preventScroll: true });
}
const qpPaperHtml = (t, body, link, name) => '<div class="qp-pbar"><span>' + qpE(t) + '</span><span class="qp-grow"></span>' + (link ? '<a class="qp-btn" target="_blank" rel="noopener" href="' + qpE(link) + '"' + (name ? ' download="' + qpE(name) + '"' : '') + '>' + (name ? 'Download' : 'Open in a new tab') + '</a>' : '') + '<button type="button" class="qp-btn" data-x="close" data-first>Close</button></div>' + body;
/** What the client would receive now: the filed PDF when nothing is different, else a new one that is only shown. */
async function qpSeePdf() {
  const x = QP, r = x.rec, st = qmStored(x.q, qpForm.brands);
  if (r && r.pdfLink && x.mode !== 'latewait' && !_qmChanges(x.base, st).length && !qpMedia().length && qmPdfState(r, x.base) === 'fresh') return qpSeeLink(r.pdfLink, qpNoText());
  if (x.mode === 'latewait' && r.change && r.change.pdfLink) return qpSeeLink(r.change.pdfLink, qpNoText());
  if (!x.q.items.length) return hxToast('Add an item first.', { tone: 'info' });
  qpScrimShow('paper', qpPaperHtml('What the client receives', '<div class="qp-wait" role="status">Making the PDF…</div>'), 'The PDF');
  try {
    const rev = x.rec ? _qmN(x.rec.rev) + (x.mode === 'late' && _qmChanges(x.base, st).length ? 1 : 0) : 0, blob = await qpMakePdf(st, x, x.no || 'DRAFT', rev);
    if (!qpScrimOn()) return;
    qpUrl = URL.createObjectURL(blob);
    qpScrimShow('paper', qpPaperHtml('What the client receives' + (x.no ? '' : ', the number comes when you send it'), '<iframe class="qp-paper" title="The PDF" src="' + qpUrl + '#view=FitH"></iframe>', qpUrl), 'The PDF');
  } catch (e) { qpScrimShow('paper', qpPaperHtml('What the client receives', '<div class="qp-wait" role="alert">' + qpE(e.message) + '</div>'), 'The PDF'); }
}
function qpSeeLink(link, title) {
  const m = /\/d\/([a-zA-Z0-9_-]+)/.exec(link), src = m ? 'https://drive.google.com/file/d/' + m[1] + '/preview' : link;
  qpScrimShow('paper', qpPaperHtml(title || 'The PDF', '<iframe class="qp-paper" title="' + qpE(title || 'The PDF') + '" src="' + qpE(src) + '"></iframe>', link), 'The PDF');
}
const qpDialog = (title, html, foot) => qpScrimShow('sheet', '<div class="qp-dlg" role="document"><h2>' + qpE(title) + '</h2>' + html + '<div class="qp-stack wide">' + foot + '</div></div>', title);

/* ── saving ── */
function qpBusy(t, x) { x = x || QP; x.busy = t; if (QP === x) qpPaint(); }
/** The record as it now is on the server, put in the list at once; the list itself is read again behind it. */
function qpRecNow(x, st, more) {
  const rec = Object.assign({}, x.rec || { createdBy: qSession.name, salesperson: x.q.salesperson || qSession.name, rev: 0, revState: '', total: 0, prNo: (x.q.from && x.q.from.pr) || '' }, { quotationNo: x.no },
    st ? { customer: st.customer, date: st.date, subject: st.subject, discountPct: st.discountPct, vatOption: st.vatOption, vatReason: st.vatReason, budget: st.budget, cameBy: st.cameBy, plantSite: st.plantSite, clientRefNo: st.clientRefNo, type: st.quoteType, serviceKind: st.serviceKind,
      recommendedOption: st.recommendedOption, layoutJson: st.layoutJson, docJson: st.docJson, items: st.items } : {}, more);
  qPatchLocal(rec.quotationNo, rec);
  return qList.filter((q) => String(q.quotationNo) === String(rec.quotationNo))[0];
}
function qpFresh() { return loadQuotations().then(() => { if (typeof flowRefreshKpis === 'function') flowRefreshKpis(); }).catch(() => null); }
/** After something happened on the server: the same quotation, in the mode it is in now. */
function qpNow(x, rec) {
  if (QP !== x) return;
  qpShowRec(rec, true); QP.docsRead = x.docsRead; QP.fileDocs = x.fileDocs; QP.dirtyPhoto = {}; qpPaint();
  try { history.replaceState({ qp: 1 }, '', 'flow-quotations.html?q=' + encodeURIComponent(rec.quotationNo)); QP.at = location.search; } catch (e) { /* no history */ }
}
/** Save the draft; the first save gives it its number. */
async function qpStore(x) {
  const st = qmStored(x.q, qpForm.brands);
  if (!st.customer) throw Object.assign(new Error('Choose the client first.'), { at: 'client' });
  if (!st.items.length) throw Object.assign(new Error('Add at least one item first.'), { at: 'add' });
  const bad = _qmBad(st); if (bad) throw new Error(bad);
  qpBusy('Saving', x);
  let r;
  if (!x.no) {
    const c = qmCreate(x.q, st, x.ref); r = await postFlow(c[0], c[1]);
    if (r && !r.success && r.needClient) throw Object.assign(new Error(r.message), { at: 'client' });
    if (r && r.success && r.duplicate && !r.retried) throw new Error(r.message || 'Every item of that request is already on a quotation.');
  } else r = await postFlow('updateQuotation', Object.assign(qmParams(st), { quotationNo: x.no }, x.q.salesperson ? { salesperson: x.q.salesperson } : {}));
  if (!r || !r.success) throw new Error((r && r.message) || 'It could not be saved. Try again.');
  const first = !x.no;
  if (first) { x.no = String(r.quotationNo); qpForget(x.key); x.key = 'no:' + x.no; }
  x.rec = qpRecNow(x, st, Object.assign({ status: (x.rec && x.rec.status) || 'Draft' }, first ? { approvalNote: '' } : {}));
  x.base = qmBase(x.rec, flowDate); x.was = qmOpen(x.base); x.mode = 'edit'; x.dirty = false; x.st = st;
  const d = x.q.doc; if (_qmSame(d.sigName, qSession.name)) flowSaveDefaults('quotation', Object.assign({}, flowLoadDefaults('quotation'), { sigName: d.sigName, sigDesignation: d.sigDesignation, sigMobile: d.sigMobile, sigViber: d.sigViber, sigEmail: d.sigEmail }));
  return { st, left: r.remaining, status: r.status };
}
async function qpFilePdf(x, st) {
  qpBusy('Making the PDF', x);
  const rev = x.rec ? _qmN(x.rec.rev) : 0, blob = await qpMakePdf(st, x, x.no, rev), data = JSON.stringify(qmPdfData(st, Object.keys(x.photos).length > 0));
  const r = await postFlow('saveQuotationPDF', { quotationNo: x.no, fileName: qpPdfName(x.no, rev), pdfBase64: await qpB64(blob), pdfData: data });
  if (!r || !r.success) throw new Error((r && r.message) || 'The PDF was made but could not be filed. Try again.');
  x.rec = qpRecNow(x, null, { pdfLink: r.link || r.url || r.pdfLink || (x.rec && x.rec.pdfLink) || '', pdfData: data });
}
async function qpRun(fn) {
  const x = QP; if (!x || x.busy) return;
  qpShut(); qpKeepNow(); x.notice = null; x.restored = false;
  try { await fn(x); }
  catch (e) {
    x.busy = ''; if (QP !== x) return;
    if (e.at) { qpPaint(); qpOpen(e.at); return hxToast(e.message, { tone: 'error' }); }
    x.notice = ['bad', (x.no && x.mode !== 'late' ? x.no + ' is saved as a draft. ' : '') + e.message]; x.dirty = true; qpPaint(); qpKeepNow(); window.scrollTo({ top: 0 });
  }
}
const qpSaveDraft = () => qpRun(async (x) => {
  const s = await qpStore(x), fails = await qpFileMedia(x.no, x);
  x.busy = ''; await qpForget(x.key); qpNow(x, x.rec);
  hxToast(x.no + ' is saved as a draft.' + (fails.length ? ' Not filed: ' + fails.join(', ') + '.' : ''), { tone: fails.length ? 'warn' : 'ok' }); qpFresh(); void s;
});
const qpSendForApproval = () => qpRun(async (x) => {
  const s = await qpStore(x), fails = await qpFileMedia(x.no, x);
  await qpFilePdf(x, s.st);
  qpBusy('Sending', x);
  const r = await postFlow('submitQuotationApproval', { quotationNo: x.no });
  if (!r || !r.success) throw new Error((r && r.message) || 'It could not be sent for approval. Try again.');
  x.busy = ''; await qpForget(x.key);
  const st = r.status || 'Pending Admin', no = x.no;
  qpNow(x, qpRecNow(x, null, { status: st, approvalNote: '' }));
  const said = no + (st === 'Approved' ? ' is approved and ready to send.' : ' was sent for approval. ' + (st === 'Pending Admin' ? 'Admin' : 'Management') + ' looks at it next.') + (s.left > 0 ? ' ' + s.left + ' item' + (s.left > 1 ? 's' : '') + ' of the request can be quoted later.' : '') + (fails.length ? ' Not filed: ' + fails.join(', ') + '.' : '');
  if (st === 'Approved') hxToast(said, { tone: 'ok' }); else hxSnackbar(said, { action: 'Take it back', onAction: () => qpTakeBack(no) });
  qpFresh();
});
/** A change to a quotation that is approved or with the client. */
const qpSendChange = () => qpRun(async (x) => {
  const st = qmStored(x.q, qpForm.brands), media = qpMedia(), rev = _qmN(x.rec.rev) + 1, bad = _qmBad(st); if (bad) throw new Error(bad);
  qpBusy('Making the PDF', x);
  const blob = await qpMakePdf(st, x, x.no, rev), data = JSON.stringify(qmPdfData(st, Object.keys(x.photos).length > 0));
  qpBusy('Saving', x);
  const r = await postFlow('saveQuotationChange', Object.assign(qmParams(st), { quotationNo: x.no, ifRev: _qmN(x.rec.rev), media: JSON.stringify(media), fileName: qpPdfName(x.no, rev), pdfBase64: await qpB64(blob), pdfData: data }));
  if (!r || !r.success) {
    if (r && (r.stale || r.locked)) { await qpFresh(); const now = qList.filter((q) => String(q.quotationNo) === x.no)[0]; x.busy = ''; if (now && QP === x) { qpShowRec(now, true); QP.notice = ['bad', r.message]; qpPaint(); } return; }
    throw new Error((r && r.message) || 'The change could not be saved. Try again.');
  }
  const fails = await qpFileMedia(x.no, x);
  x.busy = ''; await qpForget(x.key);
  const no = x.no, note = fails.length ? ' Not filed: ' + fails.join(', ') + '.' : '';
  if (r.applied) { qpNow(x, qpRecNow(x, st, { status: r.status || 'Approved', rev: r.rev, revState: '', change: undefined, pdfLink: r.link, pdfData: data })); hxToast('Saved as Rev ' + r.rev + '. No approval needed, send it to the client.' + note, { tone: 'ok' }); }
  else {
    const rec = qpRecNow(x, null, { revState: 'Waiting', change: { id: r.versionId, rev: r.rev, state: 'Waiting', total: r.total, changes: r.changes, pdfLink: r.link } });
    x.versions = [{ id: r.versionId, rev: r.rev, state: 'Waiting', quote: st, pdfLink: r.link }].concat(x.versions || []);
    qpNow(x, rec); hxSnackbar('Rev ' + r.rev + ' was sent to management.' + note, { action: 'Take it back', onAction: () => qpTakeBack(no) });
  }
  qpFresh().then(() => { if (QP && QP.no === no) { QP.versions = null; qpLoadRest(qList.filter((q) => String(q.quotationNo) === no)[0] || QP.rec); } });
});
function qpGoMain() {
  if (!QP || QP.busy) return;
  const bad = QP.checks.filter((x) => x.lv === 'stop');
  if (QP.mode === 'late' && !QP.changes.length) return QP.rec.status === 'Approved' ? qpSendSheet() : null;
  if (bad.length) {
    hxToast(bad.length > 1 ? bad.length + ' things to finish first.' : bad[0].t + '.', { tone: 'warn' });
    if (window.innerWidth < 1200) window.scrollTo({ top: 0, behavior: 'smooth' });
    const f = _qp('qpRail').querySelector('.qp-chk.stop button'); if (f) f.focus({ preventScroll: true });
    return;
  }
  return QP.mode === 'late' ? qpSendChange() : qpSendForApproval();
}
async function qpTakeBack(no) {
  const r = await postFlow('takeBackQuotation', { quotationNo: no }).catch(() => null);
  if (!r || !r.success) return hxToast((r && r.message) || 'It could not be taken back. Try again.', { tone: 'error' });
  const x = QP && QP.no === no ? QP : null, rec = qList.filter((q) => String(q.quotationNo) === String(no))[0], mine = x && x.mode === 'latewait' ? x.q : null;
  const now = Object.assign({}, rec, r.revState === undefined ? {} : { revState: r.revState, change: undefined }, { status: r.status || (rec && rec.status) });
  qPatchLocal(no, now);
  if (x) { qpNow(x, qList.filter((q) => String(q.quotationNo) === String(no))[0]); if (mine) { QP.q = mine; QP.dirty = true; qpDraw(); qpKeepNow(); } }   // the change is still on the page, ready to be corrected
  hxToast('Back with you. Change it and send it again.', { tone: 'ok' }); qpFresh();
}

/* ── after approval, and what other people do ── */
function qpSendSheet() {
  const r = QP.rec, st = QP.base, d = _qmJson(st.docJson), t = _qmTotals(st), no = qpNoText(), who = d.attention ? 'Dear ' + d.attention + ',' : 'Good day,', name = d.sigName || qSession.name;
  const text = who + '\n\nPlease find attached our ' + (st.budget ? 'budget quotation ' : 'quotation ') + no + ' for ' + (st.subject || 'the items you asked for') + (st.clientRefNo ? ' (your request ' + st.clientRefNo + ')' : '') + '.\n\nTotal: ' + qpP(t.total).replace('₱', 'PHP ') + (st.vatOption === 'inclusive' ? ', VAT included' : st.vatOption === 'zero' ? ', zero-rated' : ', VAT not included') +
    (d.delivery ? '\nDelivery: ' + d.delivery : '') + (d.validity ? '\nThe price is valid for ' + d.validity + '.' : '') + '\n\nThank you,\n' + name + (d.sigDesignation ? '\n' + d.sigDesignation : '') + (d.sigMobile ? '\n' + d.sigMobile : '');
  const link = String(r.pdfLink || ''), m = /\/d\/([a-zA-Z0-9_-]+)/.exec(link), sub = (st.budget ? 'Budget quotation ' : 'Quotation ') + no + (st.clientRefNo ? ', ' + st.clientRefNo : '');
  qpDialog('Send ' + no + ' to the client', '<p class="qp-say">The portal cannot send the email for you. Do it in your own mail, then say it was sent.</p><h3>The PDF</h3><div class="qp-stack"><a class="qp-lnk" data-first target="_blank" rel="noopener" href="' + qpE(m ? 'https://drive.google.com/uc?export=download&id=' + m[1] : link) + '">Download ' + qpE(qpPdfName(QP.no, _qmN(r.rev))) + '</a></div>' +
    '<h3>The message' + (d.email ? ', to ' + qpE(d.email) : '') + '</h3><textarea id="qpMail" aria-label="The message">' + qpE(text) + '</textarea><div class="qp-stack"><button type="button" class="qp-lnk" data-x="copy">Copy the message</button><a class="qp-lnk" id="qpMailto" href="mailto:' + encodeURIComponent(d.email || '') + '?subject=' + encodeURIComponent(sub) + '&body=' + encodeURIComponent(text) + '">Open it in my mail</a></div>',
    '<button type="button" class="qp-btn" data-x="close">Not yet</button><button type="button" class="qp-btn main" data-x="sent">It was sent</button>');
}
async function qpMarkSent() {
  const x = QP, to = _qmJson(x.base.docJson).email || ''; qpScrimOff(); qpBusy('Saving', x);
  const r = await postFlow('sendQuotation', { quotationNo: x.no, sentTo: to }).catch(() => null); x.busy = '';
  if (!r || !r.success) { qpPaint(); return hxToast((r && r.message) || 'It could not be saved. Try again.', { tone: 'error' }); }
  qpNow(x, qpRecNow(x, null, { status: 'Sent', sentAt: flowToday() })); hxToast(qpNoText() + ' is with the client. The follow-up starts counting today.', { tone: 'ok' }); qpFresh();
}
/** The approver's side: what is wrong with it, management's prices for those who see them, and the two buttons. */
function qpDecideHtml() {
  const r = QP.rec, st = qmPdfState(r, QP.base), g = qpGate();
  return '<h2>' + (r.status === 'Pending Admin' ? 'Your approval, then management' : 'Your approval') + '</h2><p class="qp-say">Made by ' + qpE(r.createdBy || '') + (r.salesperson && r.salesperson !== r.createdBy ? ' for ' + qpE(r.salesperson) : '') + (r.prNo ? '' : '. No purchase request, so the prices were typed') + '.</p>' +
    (st === 'fresh' ? '' : '<div class="qp-chk stop">' + QP_ICON.stop + '<p><b>' + (st === 'none' ? 'It has no PDF yet' : 'The PDF does not show these figures') + '</b></p><div class="qp-acts"><button type="button" class="qp-lnk" data-act="remake">Make the PDF again</button></div></div>') +
    (_qmTxt(QP.q.vatReason) ? '<div class="qp-chk stop">' + QP_ICON.stop + '<p><b>Another tax type than the client\'s record:</b> ' + qpE(QP.q.vatReason) + '</p></div>' : '') +
    (g.tick ? '<label class="qp-tick"><input type="checkbox" id="qpTick"' + (QP.ticked ? ' checked' : '') + '><span>I checked the prices management set, under the quotation.</span></label>' : '') +
    '<div class="qp-stack wide"><button type="button" class="qp-btn" data-act="reject">Send back</button><button type="button" class="qp-btn main" data-act="approve"' + (g.ok ? '' : ' disabled') + '>Approve</button></div>' + qpStepsHtml(1) + qpVersHtml();
}
function qpGate() {
  const r = QP.rec, tick = QP.mode === 'wait' && qCanSeeCosts && !!r.prNo && !!qPrByNo[String(r.prNo)];
  return { tick, ok: (QP.mode === 'latewait' || qmPdfState(r, QP.base) === 'fresh') && (!tick || !!QP.ticked) };
}
/** Under the sheet, for those who see costs: how the prices were made, and what differs. */
function qpReviewPaint() {
  const el = _qp('qpReview'), r = QP.rec, pr = r && r.prNo && qCanSeeCosts ? qPrByNo[String(r.prNo)] : null, on = pr && (QP.mode === 'wait' || QP.mode === 'latewait' || QP.mode === 'read');
  el.hidden = !on; if (!on) return;
  const v = flowQuotationPricingReview(Object.assign({}, r, { items: QP.st.items, discountPct: QP.st.discountPct }), pr);
  qpHtml(el, '<h2>What management priced</h2>' + (v.hasPr ? flowDeviationBanner(v) + flowOptionReviewHtml(v) + '<div>' + v.breakdownHtml + '</div>' : '<p class="qp-say">The request has no prices to compare with.</p>'));
}
async function qpDecide(yes) {
  const x = QP, late = x.mode === 'latewait', no = x.no, ver = late && x.rec.change ? { versionId: x.rec.change.id } : {};
  let extra = Object.assign({}, ver, yes && (late || x.ticked) ? { acknowledgeDeviation: true } : {});
  if (!yes) { const why = await flowPrompt('What should be changed? ' + (x.rec.createdBy || 'The rep') + ' reads this.', { value: '' }); if (why === null || QP !== x) return; if (!String(why).trim()) return hxToast('Say what should be changed, so it can be corrected.', { tone: 'warn' }); extra.reason = why; }
  qpBusy(yes ? 'Approving' : 'Sending back', x);
  const ask = () => postFlow(yes ? 'approveQuotation' : 'rejectQuotation', Object.assign({ quotationNo: no }, extra)).catch((e) => ({ success: false, message: e.message }));
  let r = await ask();
  if (yes && r && !r.success && r.needsConfirm) { if (!await flowConfirm(r.message)) { x.busy = ''; return qpPaint(); } extra.acknowledgeDeviation = true; r = await ask(); }
  x.busy = '';
  if (!r || !r.success) { x.notice = ['bad', (r && r.message) || 'It could not be saved. Try again.']; if (QP === x) qpPaint(); return; }
  await qpFresh();
  if (QP === x) { const rec = qList.filter((q) => String(q.quotationNo) === no)[0]; if (rec) qpNow(x, rec); }
  hxToast(no + (yes ? (r.status && /^Pending/.test(r.status) ? ' goes to management now.' : ' is approved.') : ' was sent back.'), { tone: 'ok' });
}
/** The taps that are not about typing. */
const qpLate = {
  save: () => qpSaveDraft(),
  takeback: () => qpTakeBack(QP.no),
  approve: () => qpDecide(true),
  reject: () => qpDecide(false),
  copyto: () => qpNewCopy(QP.no),
  extra: () => qpNewExtra(),
  again: () => { const v = (QP.versions || []).filter((x) => x.state === 'Sent back')[0]; if (!v || !v.quote) return hxToast('The change is still being read. Try again in a moment.', { tone: 'info' }); QP.q = qmOpen(v.quote); QP.dirty = true; qpDraw(); qpKeep(); },
  putback: () => { const x = QP, q = x.q, ph = Object.assign({}, x.photos), dp = x.dirtyPhoto, f = x.files; qpShut(); x.q = qmOpen(x.base); x.dirtyPhoto = {}; x.dirty = false; x.restored = false; qpForget(x.key); x.docsRead = false; qpDraw(); qpLoadPhotos(x.no); hxSnackbar('Everything is back as it was', { action: 'Undo', onAction: () => { if (QP === x) { Object.assign(x, { q, photos: ph, dirtyPhoto: dp, files: f, dirty: true }); qpDraw(); qpKeep(); } } }); },
  forget: () => { const x = QP; qpForget(x.key).then(() => { if (QP !== x) return; x.dirty = false; qpRoute(new URLSearchParams(location.search)); }); },
  reopen: async () => { const no = QP.no, r = await postFlow('reopenQuotation', { quotationNo: no }).catch(() => null); if (!r || !r.success) return hxToast((r && r.message) || 'It could not be opened again.', { tone: 'error' }); await qpFresh(); qpOpenNo(no, { quiet: true }); hxToast(no + ' is open again.', { tone: 'ok' }); },
  reprice: () => { const by = {}; QP.pr.items.forEach((l) => { by[+l.line] = _qmR2(_qmN(l.finalPrice)); }); const list = qpNewPrices(), was = list.map((i) => [i, i.price, i.prPrice, i.free]); list.forEach((i) => { i.price = i.prPrice = by[i.prLine]; i.free = false; }); qpRefold(); qpTouch(); hxSnackbar(list.length + (list.length > 1 ? ' prices' : ' price') + ' taken from the request', { action: 'Undo', onAction: () => { was.forEach((w) => { w[0].price = w[1]; w[0].prPrice = w[2]; w[0].free = w[3]; }); qpRefold(); qpTouch(); } }); },
  remake: () => qpRun(async (x) => { await qpFilePdf(x, x.base); x.busy = ''; qpNow(x, x.rec); hxToast('The PDF is made again and matches the quotation.', { tone: 'ok' }); })
};
function qpWireSave() {
  _qp('qpPhoto').addEventListener('change', (e) => qpTakePhoto(qpPhotoFor, e.target.files[0]));
  _qp('qpFile').addEventListener('change', (e) => { const l = Array.from(e.target.files); e.target.value = ''; qpTakeFiles(l); });
  _qp('qpQuote').addEventListener('change', (e) => { if (e.target.id === 'qpTick') { QP.ticked = e.target.checked; qpPaint(); } });
  _qp('qpScrim').addEventListener('click', (e) => {
    const b = e.target.closest('[data-x]'), x = b && b.dataset.x;
    if (e.target.id === 'qpScrim' || x === 'close') return qpScrimOff();
    if (x === 'sent') return qpMarkSent();
    if (x === 'copy') { const t = _qp('qpMail'); (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(() => hxToast('Copied.', { tone: 'ok' })).catch(() => { t.focus(); t.select(); hxToast('Press Ctrl C or Cmd C to copy it.', { tone: 'info' }); }); }
    if (b && b.dataset.copy) { qpScrimOff(); qpNewCopy(b.dataset.copy); }
    if (x === 'brands') return qpBrandSave(b);
  });
  _qp('qpScrim').addEventListener('input', (e) => {
    if (e.target.id === 'qpMail') { const a = _qp('qpMailto'); a.href = a.href.replace(/&body=.*$/, '&body=' + encodeURIComponent(e.target.value)); }
    if (e.target.id === 'qpCopyQ') _qp('qpCopyL').innerHTML = qpCopyRows(e.target.value);
  });
  _qp('qpScrim').addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const l = Array.from(_qp('qpScrim').querySelectorAll('a[href],button:not([disabled]),input,textarea,iframe')); if (!l.length) return;
    const f = l[0], z = l[l.length - 1]; if (e.shiftKey && document.activeElement === f) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); f.focus(); }
  });
}
