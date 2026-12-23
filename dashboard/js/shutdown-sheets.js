/* shutdown-sheets.js — A434 · the shutdown sheets, lifted out of the A391 shutdown page (js/shutdown-calendar.js, retired:
 * shutdown-calendar.html now forwards to calendar.html). The same entry, add/edit and archive sheets, word for word; the
 * page that opens them sets SHD.reload(item?) (read again after a save, an archive or a restore) and the lists below.
 *
 * A391 (Neil, 2 Nov 2026): sales, the director and management add shutdowns; every rep sees every one; only the rep who
 * added it, the director and management change it (the server decides; each entry says canEdit). Archive has an Undo,
 * never a confirm. Styles: css/shutdown-calendar.css (the shd- sheet rules).
 */
const SHD = { s: null, items: [], log: [], logRead: false, today: '', may: {}, lists: { statuses: SHDM_STATUSES, offers: SHDM_OFFERS },
              book: [], master: [], roster: [], back: null, reload: function () { return Promise.resolve(); } };

function _shdE(s) { return typeof flowEsc === 'function' ? flowEsc(s) : String(s == null ? '' : s); }
function _shdId(id) { return document.getElementById(id); }
function _shdToast(t, tone) { if (typeof hxToast === 'function') hxToast(t, { tone: tone }); }
function _shdOld(r) { return /unknown action|not a secured action/i.test(String(r && r.message)); }

async function shdSuggestions() {
  const role = SHD.s.role;
  const [master, book, users] = await Promise.all([
    fetchFlow('getClients').then(r => (r && r.data) || []).catch(() => []),
    role === 'management' ? Promise.resolve([]) : postFlow('getClientBook', {}).then(r => (r && r.success && r.clients) || []).catch(() => []),
    typeof apiGetUsers === 'function' ? apiGetUsers().then(r => (r && (r.data || r.users)) || []).catch(() => []) : Promise.resolve([])
  ]);
  SHD.master = master; SHD.book = book;
  SHD.roster = flowShown(users).filter(u => ['sales', 'director', 'management'].indexOf(String(u.role || '').toLowerCase()) >= 0)
    .map(u => String(u.fullName || u.name || u.username || '').trim()).filter(Boolean).sort();
}

/* ── a row, and the sheets ───────────────────────────────────────────────────────────────────── */

function shdRowHtml(it) {
  const soon = shdmSoon(it, SHD.today);
  return '<li><button type="button" class="shd-row" data-open="' + _shdE(it.shutdownNo) + '">' +
    '<span class="shd-r1"><b>' + _shdE(it.company) + '</b><span class="shd-when">' + _shdE(shdmRangeLabel(it.start, it.end, SHD.today)) + '</span></span>' +
    '<span class="shd-r2">' + _shdE([it.site, it.scope].filter(Boolean).join(' · ') || 'No details yet') + '</span>' +
    '<span class="shd-r3"><span class="shd-st st-' + _shdE(String(it.status).toLowerCase()) + '">' + _shdE(it.status) + '</span>' +
    (soon && soon !== 'ended' ? '<span class="shd-soon">' + _shdE(soon) + '</span>' : '') + (it.offer.length ? '<span>' + _shdE(it.offer.join(' · ')) + '</span>' : '') +
    '<span class="shd-who">' + _shdE(it.followUpBy || it.createdBy) + (it.mine ? ' · yours' : '') + '</span></span></button></li>';
}
function shdSheet(html, back) {
  SHD.back = back || document.activeElement;
  let ov = _shdId('shdOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.className = 'modal-overlay shd-overlay'; ov.id = 'shdOverlay';
    ov.innerHTML = '<div class="modal wide shd-modal" role="dialog" aria-modal="true" aria-labelledby="shdSheetTitle"></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov || (e.target.closest && e.target.closest('[data-close]'))) shdClose(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov.classList.contains('open')) shdClose(); });
  }
  const box = ov.querySelector('.shd-modal');
  box.removeAttribute('data-shd'); box.onclick = null;
  box.innerHTML = html;
  ov.classList.add('open');
  const first = box.querySelector('input, textarea, button');
  if (first) first.focus();
  return box;
}
function shdClose() { const ov = _shdId('shdOverlay'); if (ov) ov.classList.remove('open'); if (SHD.back && SHD.back.focus) SHD.back.focus(); }
function shdFact(k, v) { return v ? '<div class="shd-fact"><dt>' + _shdE(k) + '</dt><dd>' + _shdE(v).replace(/\n/g, '<br>') + '</dd></div>' : ''; }
function shdDetail(it, back) {
  if (!SHD.logRead) shdLogRead().then(() => { const box = document.querySelector('#shdOverlay.open .shd-modal'); if (box && box.getAttribute('data-shd') === it.shutdownNo) shdDetail(it, back); });
  const log = SHD.log.filter(l => l.shutdownNo === it.shutdownNo).slice(0, 8);
  const box = shdSheet('<h3 id="shdSheetTitle">' + _shdE(it.company) + '</h3><p class="shd-sub"><span class="shd-st st-' + _shdE(String(it.status).toLowerCase()) + '">' + _shdE(it.status) + '</span> ' +
    _shdE(shdmRangeLabel(it.start, it.end, SHD.today)) + (shdmSoon(it, SHD.today) ? ' · ' + _shdE(shdmSoon(it, SHD.today)) : '') + (it.archived ? ' · archived' : '') + '</p>' +
    '<dl class="shd-facts">' + shdFact('Site', [it.siteKind, it.site].filter(Boolean).join(': ')) + shdFact('Scope', it.scope) + shdFact('We can offer', it.offer.join(', ')) +
      shdFact('The opportunity', it.opportunity) + shdFact('Contact', it.contact) + shdFact('Follow-up', it.followUpBy) + shdFact('Notes', it.notes) +
      shdFact('Added by', it.createdBy) + '</dl>' +
    (log.length ? '<details class="shd-log"><summary>Changes</summary><ol>' + log.map(l => '<li>' + _shdE(l.note || (l.kind + (l.to ? ': ' + l.to : ''))) + ' <span>' +
      _shdE(l.by + ' · ' + String(l.at).slice(0, 10)) + '</span></li>').join('') + '</ol></details>' : '') +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button>' +
    (it.canEdit ? (it.archived ? '<button type="button" class="btn btn-secondary" data-restore>Restore</button>'
      : '<button type="button" class="btn btn-secondary" data-arch>Archive</button><button type="button" class="btn btn-primary primary" data-edit>Edit</button>')
      : '<span class="shd-dim">Only ' + _shdE(it.createdBy) + ', the director or management can change it.</span>') + '</div>', back);
  box.setAttribute('data-shd', it.shutdownNo);
  box.onclick = (e) => {
    if (e.target.closest('[data-edit]')) shdEdit(it, back);
    if (e.target.closest('[data-arch]')) shdArchive(it, false);
    if (e.target.closest('[data-restore]')) shdArchive(it, true);
  };
}
async function shdArchive(it, restore) {
  const r = await postFlow('archiveShutdown', { shutdownNo: it.shutdownNo, restore }).catch(e => ({ success: false, message: String(e && e.message || e) }));
  if (!r || !r.success) return _shdToast((r && r.message) || 'Not saved.', 'error');
  shdClose();
  await SHD.reload(it);
  if (!restore && typeof hxSnackbar === 'function') hxSnackbar(it.company + ' archived.', { action: 'Undo', onAction: () => shdArchive(it, true) });
  else _shdToast(r.message, 'ok');
}
/** Add (it null, or { start }) or edit. A field left as it was is not sent. */
function shdEdit(it, back) {
  const isEdit = !!(it && it.shutdownNo), v = it || {};
  const sugg = shdmSuggest(SHD.book, SHD.master);
  const chip = (name, val, label, on, type) => '<label class="shd-cchip"><input type="' + (type || 'radio') + '" name="' + name + '" value="' + _shdE(val) + '"' + (on ? ' checked' : '') + '><span>' + _shdE(label) + '</span></label>';
  const html = '<form class="shd-form" novalidate><h3 id="shdSheetTitle">' + (isEdit ? 'Edit the shutdown' : 'Add a shutdown') + '</h3>' +
    '<label>Client <input type="text" class="shd-in" name="company" list="shdCos" maxlength="120" autocomplete="off" value="' + _shdE(v.company || '') + '" placeholder="Which client\'s plant is stopping?"></label>' +
    '<datalist id="shdCos">' + sugg.slice(0, 400).map(x => '<option value="' + _shdE(x.name) + '"></option>').join('') + '</datalist>' +
    '<div class="shd-places" data-places></div>' +
    '<label>Site <input type="text" class="shd-in" name="site" maxlength="190" value="' + _shdE(v.site || '') + '" placeholder="Plant, mill or line"></label>' +
    '<div class="shd-grid2"><label>Starts <input type="date" class="shd-in" name="start" value="' + _shdE(v.start || '') + '"></label>' +
    '<label>Ends <input type="date" class="shd-in" name="end" value="' + _shdE(v.end || '') + '"></label></div>' +
    '<label>Scope <textarea class="shd-in" name="scope" rows="2" maxlength="1000" placeholder="What they will work on: kiln relining, mill overhaul, boiler inspection…">' + _shdE(v.scope || '') + '</textarea></label>' +
    '<fieldset class="shd-field"><legend>What we can offer</legend><div class="shd-chips">' + (SHD.lists.offers || SHDM_OFFERS).map(o => chip('offer', o, o, (v.offer || []).indexOf(o) >= 0, 'checkbox')).join('') + '</div></fieldset>' +
    '<label>The opportunity <textarea class="shd-in" name="opportunity" rows="2" maxlength="1000" placeholder="Tools to rent, parts to quote, a service crew…">' + _shdE(v.opportunity || '') + '</textarea></label>' +
    '<label>Contact <input type="text" class="shd-in" name="contact" maxlength="190" value="' + _shdE(v.contact || '') + '"></label>' +
    '<fieldset class="shd-field"><legend>Status</legend><div class="shd-chips">' + (SHD.lists.statuses || SHDM_STATUSES).map(st => chip('status', st, st, (v.status || 'Tentative') === st)).join('') + '</div></fieldset>' +
    '<label>Who follows it up <input type="text" class="shd-in" name="followUpBy" list="shdRoster" maxlength="120" value="' + _shdE(v.followUpBy || (SHD.s.name || '')) + '"></label>' +
    '<datalist id="shdRoster">' + SHD.roster.map(n => '<option value="' + _shdE(n) + '"></option>').join('') + '</datalist>' +
    '<label>Notes <textarea class="shd-in" name="notes" rows="2" maxlength="1000">' + _shdE(v.notes || '') + '</textarea></label>' +
    '<input type="hidden" name="clientNo" value="' + _shdE(v.clientNo || '') + '"><input type="hidden" name="siteKind" value="' + _shdE(v.siteKind || '') + '">' +
    '<p class="shd-msg" aria-live="polite"></p><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
    '<button type="submit" class="btn btn-primary primary">' + (isEdit ? 'Save' : 'Add to the calendar') + '</button></div></form>';
  const box = shdSheet(html, back), form = box.querySelector('form'), msg = box.querySelector('.shd-msg'), fld = (n) => form.elements.namedItem(n);
  const places = () => {
    const name = fld('company').value.trim().toLowerCase(), hit = sugg.find(x => String(x.name).toLowerCase() === name);
    fld('clientNo').value = hit && hit.clientNo ? hit.clientNo : '';
    const host = form.querySelector('[data-places]');
    host.innerHTML = hit && hit.book ? shdmPlaces(hit.book).map(p => '<button type="button" class="shd-place" data-place="' + _shdE(p.kind) + '" data-text="' + _shdE(p.text) + '">' +
      _shdE(p.label) + (p.text ? '<span>' + _shdE(p.text) + '</span>' : '') + '</button>').join('') : '';
  };
  places();
  form.addEventListener('input', (e) => { if (e.target.name === 'company') places(); msg.textContent = ''; msg.className = 'shd-msg'; });
  form.addEventListener('click', (e) => {
    const p = e.target.closest('[data-place]');
    if (!p) return;
    fld('siteKind').value = p.getAttribute('data-place');
    if (p.getAttribute('data-text')) fld('site').value = p.getAttribute('data-text'); else fld('site').focus();
    form.querySelectorAll('[data-place]').forEach(b => b.classList.toggle('on', b === p));
  });
  form.addEventListener('change', (e) => { if (e.target.name === 'start' && !fld('end').value) fld('end').value = e.target.value; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = { company: fld('company').value, site: fld('site').value, siteKind: fld('siteKind').value, clientNo: fld('clientNo').value, start: fld('start').value, end: fld('end').value,
                scope: fld('scope').value, opportunity: fld('opportunity').value, contact: fld('contact').value, followUpBy: fld('followUpBy').value, notes: fld('notes').value,
                status: (form.querySelector('input[name="status"]:checked') || {}).value || 'Tentative',
                offer: Array.from(form.querySelectorAll('input[name="offer"]:checked')).map(x => x.value).join(',') };
    const bad = shdmCheck(f, SHD.today);
    if (bad) { msg.textContent = bad; msg.className = 'shd-msg bad'; return; }
    if (isEdit) {
      Object.keys(f).forEach(k => { const was = k === 'offer' ? (it.offer || []).join(',') : String(it[k] == null ? '' : it[k]); if (String(f[k]) === was) delete f[k]; });
      f.shutdownNo = it.shutdownNo; f.ifUpdatedAt = it.updatedAt;
    } else f.clientRef = typeof flowClientRef === 'function' ? flowClientRef() : String(Date.now());
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true; msg.textContent = 'Saving…'; msg.className = 'shd-msg';
    const r = await postFlow('saveShutdown', f).catch(err => ({ success: false, message: String(err && err.message || err) }));
    btn.disabled = false;
    if (!r || !r.success) {
      msg.className = 'shd-msg bad';
      msg.innerHTML = _shdE((r && r.message) || 'Not saved.') + (r && r.duplicate ? ' <button type="button" class="shd-link" data-twin>Open it</button>' : '');
      if (r && r.duplicate) msg.querySelector('[data-twin]').addEventListener('click', () => shdDetail(Object.assign({}, r.duplicate, { offer: r.duplicate.offer || [] }), back));
      return;
    }
    shdClose();
    _shdToast(r.unchanged ? 'Nothing changed.' : r.message, 'ok');
    try { sessionStorage.removeItem('hx_shd_n'); } catch (err) {}
    SHD.reload(r.item || null);
  });
}

/** The changes log and the archived shutdowns, read once (getShutdowns), for the entry sheet and the Archived list. */
async function shdLogRead() {
  if (SHD.logRead) return;
  SHD.logRead = true;
  const r = await postFlow('getShutdowns', { archived: true, log: true }).catch(() => null);
  if (r && r.success) { SHD.log = r.log || []; SHD.items = r.items || []; }
  else SHD.logRead = false;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { SHD, shdEdit, shdDetail, shdArchive, shdRowHtml };
