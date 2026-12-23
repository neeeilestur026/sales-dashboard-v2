/* calendar.js — A434 · the calendar (calendar.html): client visits, online presentations and plant shutdowns, for everyone.
 *
 * Neil, 21 Dec 2026: one calendar for next year; sales, admin, HR, management and the director see it; a rep plans a monthly
 * or weekly itinerary and turns an entry from planned to actual once the client confirms. His answers: the director still
 * approves a confirmed plant or office visit; a planned entry always has a day; everyone sees every rep's entries.
 *
 * One read per year shown (FlowAPI 212 getCalendar), drawn at once from this tab's last copy, then refreshed. A rep's
 * planned entries go into a queue and save in the background, several at a time (saveVisitPlan entries); a retried line is
 * recognised by the server (the twin answer), so nothing is saved twice. Views Year / Month / Week / List (js/calendar-model.js);
 * the shutdown sheets are js/shutdown-sheets.js; styles css/calendar.css (the apple-design skill: planned is a dashed
 * outline, actual is filled; Undo instead of a confirm; a dragged entry stays under the pointer). Filters are not
 * remembered (A408: a remembered filter hid new rows); only the view is.
 */
const CAL = { s: null, role: '', today: '', lastDay: '', may: {}, years: {}, visits: [], shutdowns: [], reps: [], view: 'month', anchor: '',
              f: { types: {}, show: 'all', rep: '', q: '' }, book: null, bookAsked: false, queue: [], flushing: false, tmp: 0, retry: 0, drag: null, old: false };
const CAL_VIEWS = [['year', 'Year'], ['month', 'Month'], ['week', 'Week'], ['list', 'List']];
const CAL_VIEW_KEY = 'hx_cal_view';

function _calE(s) { return typeof flowEsc === 'function' ? flowEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _calId(id) { return document.getElementById(id); }
function _calToast(t, tone) { if (typeof hxToast === 'function') hxToast(t, { tone: tone }); }
function _calFail(e) { return { success: false, message: String((e && e.message) || e || 'No answer.') }; }
function _calTown(a) { return String(a || '').split(',').map(x => x.trim()).filter(Boolean).slice(-2).join(', '); }
/** "Ben Cruz" → "BC": another rep's mark on a month chip (the full name is in its label and its sheet). */
function _calInitials(n) { return String(n || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''); }
function _calPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }

document.addEventListener('DOMContentLoaded', async () => {
  const s = typeof requireCalendarAccess === 'function' ? requireCalendarAccess() : null;
  if (!s) return;
  CAL.s = s; CAL.role = String(s.role || '').toLowerCase();
  if (typeof renderNavbar === 'function') renderNavbar('calendar');
  CAL.today = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10);
  const q = new URLSearchParams(location.search || '');
  let saved = '';
  try { saved = localStorage.getItem(CAL_VIEW_KEY) || ''; } catch (e) {}
  const asked = q.get('view'), known = (v) => CAL_VIEWS.some(x => x[0] === v);
  CAL.view = known(asked) ? asked : known(saved) ? saved : _calPhone() ? 'list' : 'month';
  CAL.anchor = calIsDate(q.get('date')) ? q.get('date') : CAL.today;
  SHD.s = s; SHD.today = CAL.today; SHD.reload = calShdReload;
  calWire();
  await calRead();
  if (typeof hxDeepLink === 'function') hxDeepLink((v) => { if (v === 'shutdown') { if (CAL.may.shutdowns) shdEdit(null, null); } else if (CAL.may.plan) calPlanSheet(CAL.today, null); });
  const id = q.get('id'), shd = q.get('shd');
  if (id) { const v = CAL.visits.find(x => x.no === id); if (v) calEntrySheet(v, null); }
  if (shd) { const it = CAL.shutdowns.find(x => x.shutdownNo === shd); if (it) shdDetail(it, null); }
});

function calWire() {
  _calId('calSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) calSetView(b.getAttribute('data-view')); });
  _calId('calSeg').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = CAL_VIEWS.findIndex(v => v[0] === CAL.view), n = CAL_VIEWS[(i + (e.key === 'ArrowRight' ? 1 : CAL_VIEWS.length - 1)) % CAL_VIEWS.length][0];
    calSetView(n);
    const b = document.querySelector('#calSeg [data-view="' + n + '"]'); if (b) b.focus();
  });
  _calId('calStep').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]'); if (!b) return;
    const st = b.getAttribute('data-step');
    calGo(st === 'today' ? CAL.today : calStep(CAL.view, CAL.anchor, st === 'next' ? 1 : -1), st === 'next' ? 1 : st === 'prev' ? -1 : 0);
  });
  _calId('calQ').addEventListener('input', (e) => { CAL.f.q = e.target.value; calRender(); });
  _calId('calFilters').addEventListener('click', (e) => {
    const t = e.target.closest('[data-type]'), sh = e.target.closest('[data-show]');
    if (t) {
      const k = t.getAttribute('data-type'), on = CAL.f.types[k] !== false;
      CAL.f.types[k] = !on;
      if (!CAL_TYPES.some(x => CAL.f.types[x[0]] !== false)) CAL_TYPES.forEach(x => { CAL.f.types[x[0]] = true; });   // never nothing at all
      calRender();
    }
    if (sh) { CAL.f.show = sh.getAttribute('data-show'); calRender(); }
  });
  _calId('calFilters').addEventListener('change', (e) => { if (e.target.id === 'calRep') { CAL.f.rep = e.target.value; calRender(); } });
  _calId('calAdd').addEventListener('click', (e) => calPlanSheet(CAL.view === 'list' ? CAL.today : calAnchorDay(), e.currentTarget));
  _calId('calAddShd').addEventListener('click', (e) => shdEdit(null, e.currentTarget));
  _calId('calPrint').addEventListener('click', () => window.print());
  const body = _calId('calBody');
  body.addEventListener('click', calBodyClick);
  body.addEventListener('keydown', calGridKeys);
  body.addEventListener('pointerdown', calDragStart);
}
/** The day a new entry starts on: the anchor if it can be planned, else today. */
function calAnchorDay() { return CAL.anchor >= CAL.today && (!CAL.lastDay || CAL.anchor <= CAL.lastDay) ? CAL.anchor : CAL.today; }
function calSetView(v) {
  if (v === CAL.view) return;
  CAL.view = v;
  try { localStorage.setItem(CAL_VIEW_KEY, v); } catch (e) {}
  calEnsure().then(calRender);
  calRender();
}
/** Go to a day (the month, week or year it is in); dir slides the new period in from where it is coming. */
function calGo(day, dir) {
  CAL.anchor = day;
  const b = _calId('calBody');
  b.classList.remove('from-l', 'from-r');
  if (dir) { void b.offsetWidth; b.classList.add(dir > 0 ? 'from-r' : 'from-l'); }
  calEnsure().then(calRender);
  calRender();
}

/* ── reading ───────────────────────────────────────────────────────────────────────────────── */

function _calCacheKey(y) { return 'hx_cal_y_' + y + '_' + String(CAL.s && CAL.s.username || ''); }
/** The first read: the years the view needs, from this tab's last copy at once, then from the server. */
async function calRead() {
  const years = calYearsFor(CAL.view, CAL.anchor, CAL.today);
  let painted = false;
  years.forEach(y => {
    try { const c = JSON.parse(sessionStorage.getItem(_calCacheKey(y)) || 'null'); if (c && c.r) { calTake(y, c.r, true); painted = true; } } catch (e) {}
  });
  if (painted) calRender(); else _calId('calBody').innerHTML = '<p class="cal-empty">Reading the calendar…</p>';
  await calEnsure(true);
  calRender();
  if (CAL.may.plan) calBook();
  if (CAL.may.shutdowns && typeof shdSuggestions === 'function') shdSuggestions();
}
/** Read every year the view needs that is not read yet (or all of them again, when fresh). */
async function calEnsure(fresh) {
  const years = calYearsFor(CAL.view, CAL.anchor, CAL.today).filter(y => fresh || !CAL.years[y] || CAL.years[y].cached);
  if (!years.length || CAL.old) return;
  const answers = await Promise.all(years.map(y => postFlow('getCalendar', calYearRange(y)).catch(_calFail)));
  answers.forEach((r, i) => {
    if (r && r.success) { calTake(years[i], r, false); try { sessionStorage.setItem(_calCacheKey(years[i]), JSON.stringify({ t: Date.now(), r })); } catch (e) {} }
    else calNotice(r);
  });
}
function calNotice(r) {
  const old = /unknown action|not a secured action/i.test(String(r && r.message));
  if (old) CAL.old = true;
  _calId('calNotice').innerHTML = '<p class="cal-notice' + (old ? '' : ' bad') + '" role="status">' + _calE(old
    ? 'The calendar needs FlowAPI 212. Paste it in Apps Script and make a new deployment, then reload this page.'
    : (r && r.message) || 'The calendar could not be read.') + '</p>';
}
/** One year's answer into the page: its visits and shutdowns (deduplicated across years), the reps, what this person may do. */
function calTake(y, r, cached) {
  CAL.years[y] = { visits: r.visits || [], shutdowns: r.shutdowns || [], cached };
  if (r.today) CAL.today = r.today;
  if (r.lastDay) CAL.lastDay = r.lastDay;
  if (r.may) CAL.may = r.may;
  if (r.shutdownLists) SHD.lists = r.shutdownLists;
  SHD.today = CAL.today; SHD.may = { add: !!CAL.may.shutdowns };
  const reps = {};
  (CAL.reps || []).concat(r.reps || []).forEach(n => { if (n) reps[String(n).toLowerCase()] = n; });
  CAL.reps = flowShown(Object.keys(reps).map(k => reps[k])).sort();   // A446
  calMerge();
  _calId('calNotice').innerHTML = '';
  _calId('calAdd').hidden = !CAL.may.plan;
  _calId('calAddShd').hidden = !CAL.may.shutdowns;
}
/** All read years into one list of visits and one of shutdowns; the queue's entries not saved yet stay in. */
function calMerge() {
  const vs = {}, ss = {};
  Object.keys(CAL.years).forEach(y => { CAL.years[y].visits.forEach(v => { vs[v.no] = v; }); CAL.years[y].shutdowns.forEach(s => { ss[s.shutdownNo] = s; }); });
  CAL.visits.filter(v => v.pending).forEach(v => { vs[v.no] = v; });
  CAL.visits = Object.keys(vs).map(k => vs[k]);
  CAL.shutdowns = Object.keys(ss).map(k => ss[k]);
}
/** After a change: the visit into (or out of) the year lists, so the next merge and this tab's copy keep it. */
function calPut(v, gone) {
  Object.keys(CAL.years).forEach(y => {
    const Y = CAL.years[y];
    Y.visits = Y.visits.filter(x => x.no !== (v && v.no) && !(v && v.was && x.no === v.was));
    if (!gone && v && v.date && calYearRange(y).from <= v.date && v.date <= calYearRange(y).to) Y.visits.push(v);
    try { const c = JSON.parse(sessionStorage.getItem(_calCacheKey(y)) || 'null'); if (c && c.r) { c.r.visits = Y.visits; sessionStorage.setItem(_calCacheKey(y), JSON.stringify(c)); } } catch (e) {}
  });
  if (v && v.was) delete v.was;
  CAL.visits = CAL.visits.filter(x => x.no !== (v && v.no));
  calMerge();
}
async function calShdReload(item) {
  try { sessionStorage.removeItem('hx_shd_n'); } catch (e) {}
  SHD.logRead = false;
  await calEnsure(true);
  if (item && item.start && CAL.view !== 'list' && item.start.slice(0, 4) !== CAL.anchor.slice(0, 4)) CAL.anchor = item.start;
  calRender();
}
/** The rep's own Client Book, to plan from (read once). */
async function calBook() {
  if (CAL.bookAsked) return CAL.book;
  CAL.bookAsked = true;
  const r = await postFlow('getClientBook', {}).catch(_calFail);
  CAL.book = r && r.success ? r : null;
  if (!CAL.book) CAL.bookAsked = false;
  return CAL.book;
}
function calClients() {
  const me = String(CAL.s && CAL.s.name || '').trim().toLowerCase();
  return ((CAL.book && CAL.book.clients) || []).filter(c => c && !c.archivedAt && String(c.owner || '').trim().toLowerCase() === me)
    .sort((a, b) => String(a.company || '').localeCompare(String(b.company || '')));
}
function calClient(no) { return calClients().find(c => c.clientNo === no) || null; }

/* ── drawing ───────────────────────────────────────────────────────────────────────────────── */

function _calSegDraw(seg, buttonsHtml) {
  let th = seg.querySelector('.cal-thumb');
  const first = !th;
  Array.prototype.slice.call(seg.children).forEach(c => { if (c !== th) c.remove(); });
  seg.insertAdjacentHTML('beforeend', buttonsHtml);
  if (first) { th = document.createElement('span'); th.className = 'cal-thumb now'; th.setAttribute('aria-hidden', 'true'); seg.insertBefore(th, seg.firstChild); }
  const on = seg.querySelector('[aria-selected="true"]');
  if (on && typeof on.offsetLeft === 'number') { th.style.width = on.offsetWidth + 'px'; th.style.transform = 'translateX(' + on.offsetLeft + 'px)'; }
  if (first) { void th.offsetWidth; th.classList.remove('now'); }
}
function calShown() { return calFilter(CAL.visits, CAL.shutdowns, CAL.f); }
function calRender() {
  _calSegDraw(_calId('calSeg'), CAL_VIEWS.map(v => '<button type="button" role="tab" class="cal-segb" data-view="' + v[0] + '" aria-selected="' + (CAL.view === v[0]) +
    '" tabindex="' + (CAL.view === v[0] ? 0 : -1) + '">' + v[1] + '</button>').join(''));
  _calId('calStep').hidden = CAL.view === 'list';
  _calId('calTitle').textContent = calTitle(CAL.view, CAL.anchor);
  document.body.setAttribute('data-view', CAL.view);
  calFiltersRender();
  const shown = calShown(), sp = calSpan(CAL.view, CAL.anchor, CAL.today);
  _calId('calCount').textContent = calCountLine(shown.visits, shown.shutdowns, sp.from, sp.to);
  const html = CAL.view === 'year' ? calYearHtml(shown) : CAL.view === 'week' ? calWeekHtml(shown) : CAL.view === 'list' ? calListHtml(shown) : calMonthHtml(shown);
  _calId('calBody').innerHTML = html;
}
function calFiltersRender() {
  const types = CAL_TYPES.map(t => {
    const on = CAL.f.types[t[0]] !== false;
    return '<button type="button" class="cal-type k-' + t[0] + (on ? ' on' : '') + '" data-type="' + t[0] + '" aria-pressed="' + on + '"><i aria-hidden="true"></i>' + _calE(t[1]) + '</button>';
  }).join('');
  const show = [['all', 'All'], ['planned', 'Planned'], ['actual', 'Actual']].map(x => '<button type="button" class="cal-show s-' + x[0] + (CAL.f.show === x[0] ? ' on' : '') + '" data-show="' + x[0] +
    '" aria-pressed="' + (CAL.f.show === x[0]) + '">' + (x[0] === 'all' ? '' : '<i aria-hidden="true"></i>') + x[1] + '</button>').join('');
  const reps = CAL.reps.length > 1 ? '<label class="cal-rep"><span class="shd-sr">Rep</span><select id="calRep">' + '<option value="">All reps</option>' +
    CAL.reps.map(n => '<option value="' + _calE(n) + '"' + (CAL.f.rep.toLowerCase() === n.toLowerCase() ? ' selected' : '') + '>' + _calE(n) + '</option>').join('') + '</select></label>' : '';
  _calId('calFilters').innerHTML = '<div class="cal-types">' + types + '</div><div class="cal-shows" role="group" aria-label="Planned or actual">' + show + '</div>' + reps;
}
/** A visit chip in the month grid (a dot on a phone): the client first, then the time, and another rep's initials. */
function calChip(v) {
  const st = calState(v), can = calCan(v, CAL.may, CAL.today), who = !v.mine && !CAL.f.rep ? calFirst(v.user) : '';
  const cls = 'cal-chip k-' + calKey(v) + ' st-' + st + (v.mine ? ' mine' : '') + (can.move && !v.pending ? ' drag' : '') + (v.pending ? ' saving' : '');
  return '<button type="button" class="' + cls + '" data-v="' + _calE(v.no) + '" aria-label="' + _calE(calSpoken(v) + (v.pending ? ', saving' : '')) + '">' +
    (st === 'done' ? '<span class="cal-ck" aria-hidden="true">✓</span>' : st === 'sentback' ? '<span class="cal-warn" aria-hidden="true">!</span>' : '') +
    '<span class="cal-cn">' + _calE(v.company) + '</span>' + (v.time ? '<span class="cal-ct">' + _calE(calClock(v.time) || v.time) + '</span>' : '') +
    (who ? '<span class="cal-cr" title="' + _calE(v.user) + '">' + _calE(_calInitials(v.user)) + '</span>' : '') + '</button>';
}
function calBarHtml(b) {
  const st = String(b.item.status || 'Tentative').toLowerCase();
  return '<button type="button" class="cal-bar k-shutdown c' + (b.col + 1) + ' s' + b.span + ' l' + b.lane + ' st-' + _calE(st) + (b.contL ? ' cl' : '') + (b.contR ? ' cr' : '') +
    '" data-shd="' + _calE(b.no) + '" aria-label="' + _calE('Shutdown, ' + b.item.company + (b.item.site ? ', ' + b.item.site : '') + ', ' + _calRangeWords(b.item) + ', ' + b.item.status) + '">' +
    '<span>' + _calE(b.item.company) + (b.item.site ? ' · ' + _calE(b.item.site) : '') + '</span></button>';
}
function _calRangeWords(s) { return typeof shdmRangeLabel === 'function' ? shdmRangeLabel(s.start, s.end || s.start, CAL.today) : s.start; }
function _calDayWords(d, nv, ns) {
  return calLongDay(d.date) + (nv ? ', ' + nv + ' visit' + (nv === 1 ? '' : 's') : '') + (ns ? ', ' + ns + ' shutdown' + (ns === 1 ? '' : 's') : '') +
    (CAL.may.plan && d.open ? '. Plan a visit' : '');
}
function calMonthHtml(shown) {
  const g = calMonth(CAL.anchor.slice(0, 7), shown.visits, shown.shutdowns, { today: CAL.today, lastDay: CAL.lastDay });
  const head = '<div class="cal-dow" aria-hidden="true">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => '<span>' + d + '</span>').join('') + '</div>';
  const weeks = g.weeks.map(w => '<div class="cal-week" role="row">' +
    w.days.map((d, i) => '<button type="button" role="gridcell" class="cal-cell d' + (i + 1) + (d.inMonth ? '' : ' out') + (d.today ? ' today' : '') + (d.past ? ' past' : '') +
      (d.open ? ' open' : '') + '" data-day="' + d.date + '" tabindex="' + (d.date === CAL.anchor || (CAL.anchor.slice(0, 7) !== d.date.slice(0, 7) && d.today) ? 0 : -1) + '" aria-label="' +
      _calE(_calDayWords(d, d.total, d.count)) + '"><span class="cal-dn">' + d.day + '</span>' +
      (d.total ? '<span class="cal-dots" aria-hidden="true">' + d.visits.map(v => '<i class="k-' + calKey(v) + ' st-' + calState(v) + '"></i>').join('') + '</span>' : '') + '</button>').join('') +
    w.bars.map(calBarHtml).join('') +
    w.days.map((d, i) => d.total ? '<div class="cal-stack d' + (i + 1) + '">' + d.visits.map(calChip).join('') +
      (d.hidden ? '<button type="button" class="cal-more" data-dayopen="' + d.date + '">+' + d.hidden + ' more</button>' : '') + '</div>' : '').join('') +
    w.more.map((n, i) => n ? '<button type="button" class="cal-more cal-shmore c' + (i + 1) + '" data-dayopen="' + w.days[i].date + '">+' + n + ' shutdown' + (n === 1 ? '' : 's') + '</button>' : '').join('') +
    '</div>').join('');
  const empty = !shown.visits.length && !shown.shutdowns.length;
  return '<div class="cal-month" role="grid" aria-label="' + _calE(g.label) + '">' + head + weeks + '</div>' + (empty ? calEmptyHtml() : '');
}
function calEmptyHtml() {
  if (CAL.f.q || CAL.f.rep || CAL.f.show !== 'all' || CAL_TYPES.some(t => CAL.f.types[t[0]] === false)) return '<p class="cal-empty">Nothing matches what is chosen above.</p>';
  return '<p class="cal-empty">' + (CAL.may.plan ? 'Nothing planned here yet. Tap a day, or Plan a visit, to start your itinerary.' : 'Nothing on the calendar here yet.') + '</p>';
}
/** The status in words for this person: the director sees "To approve" on a confirmed visit waiting for them. */
function _calSt(v) { return CAL.may.decide && v.status === 'Pending Director' ? { text: 'To approve', tone: 'wait', more: calStatus(v).more } : calStatus(v); }
function calCardHtml(v) {
  const st = _calSt(v), can = calCan(v, CAL.may, CAL.today);
  const place = calKey(v) === 'online' ? (v.address || 'Online') : [v.location === 'Other' ? '' : v.location, _calTown(v.address)].filter(Boolean).join(' · ');
  return '<button type="button" class="cal-card k-' + calKey(v) + ' st-' + calState(v) + (can.move && !v.pending ? ' drag' : '') + (v.pending ? ' saving' : '') + '" data-v="' + _calE(v.no) + '" aria-label="' + _calE(calSpoken(v)) + '">' +
    '<span class="cal-k1">' + _calE(v.time ? calClock(v.time) : 'Any time') + '</span>' +
    (st.tone === 'bad' || st.tone === 'done' || st.tone === 'wait' ? '<span class="cal-pill st-' + _calE(st.tone) + '">' + _calE(st.text) + '</span>' : '') +   // planned / actual: the outline says it
    '<b>' + _calE(v.company) + '</b><span class="cal-k2">' + _calE(calKind(v)) + (place ? ' · ' + _calE(place) : '') + '</span>' +
    (calPeople(v) ? '<span class="cal-k3">' + _calE(calPeople(v)) + '</span>' : '') + (!v.mine ? '<span class="cal-k3 cal-by">' + _calE(v.user) + '</span>' : '') + '</button>';
}
function calWeekHtml(shown) {
  const mon = calMonday(CAL.anchor), w = calWeek(mon, shown.visits, shown.shutdowns, { today: CAL.today, lastDay: CAL.lastDay });
  const g = calMonth(mon.slice(0, 7), [], shown.shutdowns, { today: CAL.today }), row = g.weeks.find(x => x.start === mon);
  const bars = row && row.bars.length ? '<div class="cal-wbars" aria-label="Shutdowns this week">' + row.bars.map(calBarHtml).join('') + '</div>' : '';
  return '<div class="cal-weekv">' + bars + '<div class="cal-wcols">' + w.days.map(d => '<section class="cal-wday' + (d.today ? ' today' : '') + (d.past ? ' past' : '') + (d.open ? ' open' : '') + '" data-day="' + d.date + '">' +
    '<h3><button type="button" class="cal-wdh" data-dayopen="' + d.date + '" aria-label="' + _calE(_calDayWords(d, d.visits.length, d.shutdowns.length)) + '">' + d.dow + ' <b>' + d.day + '</b></button></h3>' +
    d.shutdowns.map(x => '<button type="button" class="cal-wshd k-shutdown" data-shd="' + _calE(x.shutdownNo) + '">Shutdown · ' + _calE(x.company) + (x.site ? ' · ' + _calE(x.site) : '') + '</button>').join('') +
    (d.visits.length ? d.visits.map(calCardHtml).join('') : '') +
    (CAL.may.plan && d.open ? '<button type="button" class="cal-wadd" data-plan="' + d.date + '">Plan a visit</button>' : !d.visits.length ? '<p class="cal-wnone">Nothing planned</p>' : '') +
    '</section>').join('') + '</div></div>';
}
function calYearHtml(shown) {
  const y = calYear(CAL.anchor.slice(0, 4), shown.visits, shown.shutdowns, { today: CAL.today });
  return '<div class="cal-year">' + y.months.map(m => '<section class="cal-ym"><button type="button" class="cal-ymh" data-month="' + m.ym + '"><b>' + m.label + '</b><span>' +
    _calE([m.planned ? m.planned + ' planned' : '', m.actual ? m.actual + ' actual' : ''].filter(Boolean).join(' · ') || '—') + '</span></button>' +
    '<div class="cal-ydow" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="cal-ygrid">' +
    m.weeks.map(wk => wk.map(d => d.inMonth ? '<button type="button" class="cal-yd' + (d.today ? ' today' : '') + (d.shut ? ' shut' : '') + (d.n ? ' has' : '') + '" data-dayopen="' + d.date + '" aria-label="' +
      _calE(calLongDay(d.date) + (d.n ? ', ' + d.n + ' visit' + (d.n === 1 ? '' : 's') : '') + (d.shut ? ', a shutdown' : '')) + '"><span>' + d.day + '</span>' +
      (d.kinds.length ? '<span class="cal-ydots">' + d.kinds.map(k => '<i class="k-' + k + '"></i>').join('') + '</span>' : '') + '</button>' : '<span class="cal-yd out"></span>').join('')).join('') +
    '</div></section>').join('') + '</div>';
}
function calRowHtml(it, withDay) {
  if (it.shutdown) {
    const s = it.shutdown;
    return '<li><button type="button" class="cal-row k-shutdown" data-shd="' + _calE(s.shutdownNo) + '"><span class="cal-rt">' + _calE(it.range) + '</span><span class="cal-rb"><b>' + _calE(s.company) + '</b>' +
      '<span>Shutdown' + (s.site ? ' · ' + _calE(s.site) : '') + (s.scope ? ' · ' + _calE(s.scope) : '') + '</span></span><span class="cal-rs"><span class="shd-st st-' + _calE(String(s.status).toLowerCase()) + '">' +
      _calE(s.status) + '</span></span></button></li>';
  }
  const v = it.visit, st = _calSt(v), place = calKey(v) === 'online' ? 'Online' : _calTown(v.address) || v.location;
  return '<li><button type="button" class="cal-row k-' + calKey(v) + ' st-' + calState(v) + (v.pending ? ' saving' : '') + '" data-v="' + _calE(v.no) + '" aria-label="' + _calE(calSpoken(v)) + '">' +
    '<span class="cal-rt">' + _calE(withDay ? calDayLabel(v.date, CAL.today) : v.time ? calClock(v.time) : 'Any time') + '</span>' +
    '<span class="cal-rb"><b>' + _calE(v.company) + '</b><span>' + _calE([calKind(v), place, calPeople(v)].filter(Boolean).join(' · ')) + '</span></span>' +
    '<span class="cal-rs"><span class="cal-pill st-' + _calE(st.tone) + '">' + _calE(v.pending ? 'Saving' : st.text) + '</span>' + (!v.mine ? '<span class="cal-by">' + _calE(calFirst(v.user)) + '</span>' : '') + '</span></button></li>';
}
function calListHtml(shown) {
  const groups = calList(shown.visits, shown.shutdowns, { today: CAL.today });
  const arch = CAL.may.shutdowns ? '<div class="cal-archq"><button type="button" class="shd-link" data-archived>Archived shutdowns</button><div id="calArch"></div></div>' : '';
  if (!groups.length) return calEmptyHtml() + arch;
  return groups.map(g => '<section class="cal-group' + (g.key === 'due' ? ' due' : '') + '"><h2>' + _calE(g.label) + '</h2>' + g.days.map(d =>
    /* "Today" under "Today" says nothing new */ (d.date && d.label !== g.label ? '<h3 class="cal-lday">' + _calE(d.label) + '</h3>' : '') + '<ol class="cal-list">' + d.items.map(it => calRowHtml(it, !d.date)).join('') + '</ol>').join('') + '</section>').join('') + arch;
}

/* ── tapping, keys, dragging ───────────────────────────────────────────────────────────────── */

function calBodyClick(e) {
  if (CAL.drag && CAL.drag.moved) return;
  const v = e.target.closest('[data-v]');
  if (v) { const x = CAL.visits.find(z => z.no === v.getAttribute('data-v')); if (x) calEntrySheet(x, v); return; }
  const sh = e.target.closest('[data-shd]');
  if (sh) { const it = CAL.shutdowns.find(z => z.shutdownNo === sh.getAttribute('data-shd')); if (it) shdDetail(it, sh); return; }
  const m = e.target.closest('[data-month]');
  if (m) { CAL.view = 'month'; try { localStorage.setItem(CAL_VIEW_KEY, 'month'); } catch (err) {} calGo(m.getAttribute('data-month') + '-01', 0); return; }
  const p = e.target.closest('[data-plan]');
  if (p) { calPlanSheet(p.getAttribute('data-plan'), p); return; }
  if (e.target.closest('[data-archived]')) { calArchived(); return; }
  const o = e.target.closest('[data-dayopen]');
  if (o) { calDaySheet(o.getAttribute('data-dayopen'), o); return; }
  const c = e.target.closest('.cal-cell');
  if (c) {
    const d = c.getAttribute('data-day');
    CAL.anchor = d;
    if (CAL.may.plan && c.classList.contains('open') && !_calPhone()) calPlanSheet(d, c); else calDaySheet(d, c);
  }
}
/** Arrow keys move between the month's days; Enter opens the day; past the grid's edge the month turns. */
function calGridKeys(e) {
  const c = e.target.closest && e.target.closest('.cal-cell');
  if (!c) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  if (!step) return;
  e.preventDefault();
  const to = calAdd(c.getAttribute('data-day'), step), next = document.querySelector('.cal-cell[data-day="' + to + '"]');
  if (next) { next.focus(); CAL.anchor = to; return; }
  calGo(to, step > 0 ? 1 : -1);
  const f = document.querySelector('.cal-cell[data-day="' + to + '"]'); if (f) f.focus();
}
/* A planned entry is dragged to another day (a computer's month or week): it stays under the pointer from where it was
   grabbed; over a day it may go to, the day lights; let go there and it moves (with Undo); anywhere else it goes back. */
function calDragStart(e) {
  if (e.button !== 0 || e.pointerType === 'touch' || _calPhone() || (CAL.view !== 'month' && CAL.view !== 'week')) return;   // a finger scrolls; the entry's Move to is the touch way
  const chip = e.target.closest('.drag[data-v]');
  if (!chip) return;
  const v = CAL.visits.find(z => z.no === chip.getAttribute('data-v'));
  if (!v) return;
  const r = chip.getBoundingClientRect();
  CAL.drag = { v, chip, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, rect: r, moved: false, ghost: null, over: null, id: e.pointerId };
  document.addEventListener('pointermove', calDragMove);
  document.addEventListener('pointerup', calDragEnd);
  document.addEventListener('pointercancel', calDragCancel);
  document.addEventListener('keydown', calDragKey);
}
function calDragMove(e) {
  const d = CAL.drag;
  if (!d) return;
  if (!d.moved) {
    if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 8) return;   // a tap, until it travels
    d.moved = true;
    d.ghost = d.chip.cloneNode(true);
    d.ghost.className += ' cal-ghost';
    d.ghost.removeAttribute('data-v');
    d.ghost.setAttribute('aria-hidden', 'true');
    d.ghost.style.width = d.rect.width + 'px';
    document.body.appendChild(d.ghost);
    d.chip.classList.add('lifted');
    document.body.classList.add('cal-dragging');
  }
  d.ghost.style.transform = 'translate(' + (e.clientX - d.dx) + 'px,' + (e.clientY - d.dy) + 'px)';
  const cell = calDayAt(e.clientX, e.clientY);
  if (d.over && d.over !== cell) d.over.classList.remove('drop-ok', 'drop-no');
  d.over = cell || null;
  if (cell) cell.classList.add(calMoveCheck(d.v, cell.getAttribute('data-day'), CAL.today, CAL.lastDay, CAL.visits) ? 'drop-no' : 'drop-ok');
}
/** The day under a point: by the days' own boxes, so an entry or a shutdown bar on top of a day does not hide it. */
function calDayAt(x, y) {
  const days = document.querySelectorAll('#calBody .cal-cell, #calBody .cal-wday');
  for (let i = 0; i < days.length; i++) { const r = days[i].getBoundingClientRect(); if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return days[i]; }
  return null;
}
function calDragOff() {
  document.removeEventListener('pointermove', calDragMove);
  document.removeEventListener('pointerup', calDragEnd);
  document.removeEventListener('pointercancel', calDragCancel);
  document.removeEventListener('keydown', calDragKey);
  document.body.classList.remove('cal-dragging');
}
/** Not dropped on a day it may go to: the ghost flies back to where it came from, then the entry is itself again. */
function calDragBack(d) {
  if (d.over) d.over.classList.remove('drop-ok', 'drop-no');
  if (!d.ghost) return;
  d.ghost.classList.add('back');
  d.ghost.style.transform = 'translate(' + d.rect.left + 'px,' + d.rect.top + 'px)';
  const done = () => { if (d.ghost) d.ghost.remove(); d.chip.classList.remove('lifted'); };
  d.ghost.addEventListener('transitionend', done, { once: true });
  setTimeout(done, 450);
}
function calDragEnd(e) {
  const d = CAL.drag;
  calDragOff();
  if (!d) return;
  setTimeout(() => { CAL.drag = null; }, 0);   // the click that follows a drag is not a tap
  if (!d.moved) { CAL.drag = null; return; }
  const day = d.over && d.over.getAttribute('data-day'), why = day ? calMoveCheck(d.v, day, CAL.today, CAL.lastDay, CAL.visits) : 'no day';
  if (!day || why || day === d.v.date) { if (day && why && why !== 'no day' && day !== d.v.date) _calToast(why, 'warn'); calDragBack(d); return; }
  d.over.classList.remove('drop-ok', 'drop-no');
  if (d.ghost) d.ghost.remove();
  calMove(d.v, day, true);
}
function calDragCancel() { const d = CAL.drag; calDragOff(); if (d && d.moved) calDragBack(d); CAL.drag = null; }
function calDragKey(e) { if (e.key === 'Escape') calDragCancel(); }

/* ── changing entries ──────────────────────────────────────────────────────────────────────── */

/** Move a planned entry to another day at once (the page first, then the server); undoable puts an Undo on the snackbar. */
async function calMove(v, day, undoable) {
  const from = v.date;
  v.date = day; calPut(v); calRender();
  const r = await postFlow('saveVisitPlan', { visitPlanNo: v.no, moveTo: day }).catch(_calFail);
  if (!r || !r.success) { v.date = from; calPut(v); calRender(); return _calToast((r && r.message) || 'Not moved.', 'error'); }
  if (r.plan) { const nv = calFromPlan(r.plan, CAL.s); calPut(nv); calRender(); }
  const words = 'Moved to ' + calDayLabel(day, CAL.today) + '.';
  if (undoable && typeof hxSnackbar === 'function') hxSnackbar(words, { action: 'Undo', onAction: () => { const x = CAL.visits.find(z => z.no === v.no); if (x) calMove(x, from, false); } });
  else _calToast(words, 'ok');
}
/** Run one action on a visit; the reply's plan (when it gives one) or `local` updates the page. */
async function calDo(action, params, local, said) {
  const r = await postFlow(action, params).catch(_calFail);
  if (!r || !r.success) { _calToast((r && r.message) || 'Not saved.', 'error'); return null; }
  if (r.plan) calPut(calFromPlan(r.plan, CAL.s));
  else if (local) local(r);
  calRender();
  if (said !== false) _calToast(said || r.message, 'ok');
  return r;
}
function calRemove(v) {
  shdClose();
  calPut(v, true); calRender();
  postFlow('cancelVisitPlan', { visitPlanNo: v.no }).catch(_calFail).then(r => {
    if (!r || !r.success) { calPut(v); calRender(); return _calToast((r && r.message) || 'Not removed.', 'error'); }
    if (typeof hxSnackbar === 'function') hxSnackbar(v.company + ' removed from the calendar.', { action: 'Undo', onAction: () => calDo('cancelVisitPlan', { visitPlanNo: v.no, restore: true }, null, 'Back on the calendar.') });
    else _calToast('Removed from the calendar.', 'ok');
  });
}

/* ── the sheets (one overlay: shdSheet in js/shutdown-sheets.js) ───────────────────────────── */

function _calFact(k, v) { return v ? '<div class="shd-fact"><dt>' + _calE(k) + '</dt><dd>' + _calE(v).replace(/\n/g, '<br>') + '</dd></div>' : ''; }
function calEntrySheet(v, back) {
  if (v.pending) return _calToast('Still saving ' + v.company + '…', 'info');
  const st = _calSt(v), can = calCan(v, CAL.may, CAL.today), kind = calKind(v);
  const where = calKey(v) === 'online' ? (v.address ? 'Online · ' + v.address : 'Online') : [v.location, v.address].filter(Boolean).join(': ');
  const btn = (act, label, primary) => '<button type="button" class="btn ' + (primary ? 'btn-primary primary' : 'btn-secondary') + '" data-act="' + act + '">' + label + '</button>';
  const acts = [];
  if (can.remove) acts.push(btn('remove', 'Remove'));
  if (can.back) acts.push(btn('back', 'Back to planned'));
  if (can.cancel) acts.push(btn('cancel', 'Cancel the visit'));
  if (can.change) acts.push(btn('change', 'Change'));
  if (can.decide) acts.push(btn('reject', 'Send back'), btn('approve', 'Approve', true));
  if (can.done) acts.push(btn('done', 'Mark done', true));
  if (can.confirm) acts.push(btn('confirm', 'Client confirmed', true));
  const box = shdSheet('<h3 id="shdSheetTitle">' + _calE(v.company) + '</h3>' +
    '<p class="shd-sub cal-sub"><span class="cal-pill st-' + _calE(st.tone) + '">' + _calE(st.text) + '</span> <span class="cal-kw k-' + calKey(v) + '"><i aria-hidden="true"></i>' + _calE(kind) + '</span> · ' +
      _calE(calDayLabel(v.date, CAL.today) + (v.time ? ', ' + calClock(v.time) : '')) + '</p>' +
    '<p class="cal-more-txt">' + _calE(st.more) + '</p>' +
    '<dl class="shd-facts">' + _calFact('Where', where) + _calFact('Who', calPeople(v)) + _calFact('Purpose', v.purpose) + _calFact('Rep', v.user) +
      _calFact('Client confirmed', v.confirmedAt ? calDayLabel(String(v.confirmedAt).slice(0, 10), CAL.today) : '') + _calFact('How it went', v.result) + _calFact('Visit no.', v.no) + calListFact(v) + '</dl>' +
    (can.move ? '<form class="cal-moveto" data-move><label>Move to <input type="date" class="shd-in" name="moveTo" value="' + _calE(v.date) + '" min="' + _calE(CAL.today) + '" max="' + _calE(CAL.lastDay) +
      '"></label><button type="submit" class="btn btn-secondary">Move</button></form>' : '') +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button>' + acts.join('') + '</div>', back);
  box.onclick = (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.getAttribute('data-act');
    if (act === 'remove') return calRemove(v);
    if (act === 'confirm' || act === 'change') return calConfirmSheet(v, back);
    if (act === 'approve') { shdClose(); return calDo('decideVisitPlans', { visitPlanNos: [v.no], decision: 'approve' }, () => { v.status = 'Approved'; v.state = 'actual'; calPut(v); }); }
    if (act === 'reject') return calAsk({ title: 'Send it back to ' + calFirst(v.user), label: 'Why', required: true, button: 'Send back' }, back,
      (note) => calDo('decideVisitPlans', { visitPlanNos: [v.no], decision: 'reject', note }, () => { v.status = 'Rejected'; v.state = 'sentback'; v.note = note; calPut(v); }));
    if (act === 'done') return calAsk({ title: 'Mark done', label: 'How did it go?', hint: 'optional', button: 'Mark done' }, back,
      (result) => calDo('markVisitPlanDone', { visitPlanNo: v.no, result }, () => { v.status = 'Done'; v.state = 'done'; v.result = result; calPut(v); }));
    if (act === 'back') return calAsk({ title: 'Back to planned', text: 'The client has not settled the day after all. The entry goes back to planned' +
      (v.status === 'Pending Director' || v.status === 'Approved' ? ', and the director\'s approval is set aside until the client confirms again.' : '.'), label: 'Why', hint: 'optional', button: 'Back to planned' }, back,
      (reason) => calDo('saveVisitPlan', { visitPlanNo: v.no, plan: 'planned', reason }));
    if (act === 'cancel') return calAsk({ title: 'Cancel the visit', label: 'Why is it cancelled?', required: true, button: 'Cancel the visit' }, back,
      (reason) => calDo('cancelVisitPlan', { visitPlanNo: v.no, reason }, () => calPut(v, true)));
  };
  const main = box.querySelector('.modal-actions .btn-primary') || box.querySelector('[data-close]');   // the main action, not the Move to date
  if (main) main.focus();
  const mv = box.querySelector('[data-move]');
  if (mv) mv.addEventListener('submit', (e) => {
    e.preventDefault();
    const day = mv.elements.namedItem('moveTo').value, why = day === v.date ? 'It is on that day already.' : calMoveCheck(v, day, CAL.today, CAL.lastDay, CAL.visits);
    if (why) return _calToast(why, 'warn');
    shdClose(); calMove(v, day, true);
  });
}
/** A439 — the same visit in Clients for today (FlowAPI 214): the day it is on there, as a link. */
function calListFact(v) {
  if (!v.onList || !v.listDay || v.state === 'cancelled') return '';
  const q = [CAL.role === 'sales' ? '' : 'user=' + encodeURIComponent(v.user), v.listDay > CAL.today || v.state === 'done' ? 'day=' + v.listDay : ''].filter(Boolean).join('&');
  return '<div class="shd-fact"><dt>Clients for today</dt><dd><a class="cal-list" href="clients-today.html' + (q ? '?' + _calE(q) : '') + '">' + _calE(v.listDay < CAL.today && v.state !== 'done' ? 'Waiting since ' + calDayLabel(v.listDay, CAL.today) : 'On the list, ' + calDayLabel(v.listDay, CAL.today).replace(/^(Today|Tomorrow|Yesterday)$/, x => x.toLowerCase())) + '</a></dd></div>';
}
/** A short question in the sheet (a reason, a note, a result); on submit, run(text). */
function calAsk(o, back, run) {
  const box = shdSheet('<form class="shd-form cal-ask" novalidate><h3 id="shdSheetTitle">' + _calE(o.title) + '</h3>' + (o.text ? '<p class="shd-sub">' + _calE(o.text) + '</p>' : '') +
    '<label><span class="cal-lt">' + _calE(o.label) + (o.hint ? ' <span class="cal-opt">' + _calE(o.hint) + '</span>' : '') + '</span><textarea class="shd-in" name="t" rows="3" maxlength="500"></textarea></label>' +
    '<p class="shd-msg" aria-live="polite"></p><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Not now</button>' +
    '<button type="submit" class="btn btn-primary primary">' + _calE(o.button) + '</button></div></form>', back);
  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = form.elements.namedItem('t').value.trim();
    if (o.required && !t) { const m = form.querySelector('.shd-msg'); m.textContent = 'Say why, so ' + (CAL.role === 'director' ? 'the rep' : 'the director') + ' knows.'; m.className = 'shd-msg bad'; return; }
    shdClose();
    run(t);
  });
}
function calDaySheet(date, back) {
  CAL.anchor = date;
  const shown = calShown(), vs = shown.visits.filter(v => v.date === date).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const ss = shown.shutdowns.filter(s => s.start <= date && (s.end || s.start) >= date);
  const open = date >= CAL.today && (!CAL.lastDay || date <= CAL.lastDay);
  const rows = vs.map(v => calRowHtml({ visit: v })).concat(ss.map(s => calRowHtml({ shutdown: s, range: _calRangeWords(s) }))).join('');
  const box = shdSheet('<h3 id="shdSheetTitle">' + _calE(calLongDay(date)) + '</h3>' + (rows ? '<ol class="cal-list">' + rows + '</ol>' : '<p class="cal-empty">Nothing on this day.</p>') +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button>' +
    (CAL.may.shutdowns ? '<button type="button" class="btn btn-secondary" data-addshd>Add a shutdown</button>' : '') +
    (CAL.may.plan && open ? '<button type="button" class="btn btn-primary primary" data-plan="' + date + '">Plan a visit</button>' : '') + '</div>', back);
  box.onclick = (e) => {
    const v = e.target.closest('[data-v]'); if (v) { const x = CAL.visits.find(z => z.no === v.getAttribute('data-v')); if (x) calEntrySheet(x, back); return; }
    const sh = e.target.closest('[data-shd]'); if (sh) { const it = CAL.shutdowns.find(z => z.shutdownNo === sh.getAttribute('data-shd')); if (it) shdDetail(it, back); return; }
    if (e.target.closest('[data-addshd]')) return shdEdit({ start: date }, back);
    const p = e.target.closest('[data-plan]'); if (p) calPlanSheet(date, back);
  };
}
function _calKindChips(name, on) {
  return '<fieldset class="shd-field"><legend>Kind</legend><div class="shd-chips cal-kinds">' + CAL_KINDS.map(k => '<label class="shd-cchip cal-kc k-' + calKey({ kind: k }) + '"><input type="radio" name="' + name +
    '" value="' + _calE(k) + '"' + (k === on ? ' checked' : '') + '><span><i aria-hidden="true"></i>' + _calE(k) + '</span></label>').join('') + '</div></fieldset>';
}
/* Plan a visit: the client, the kind and the day (time, purpose and an online link are optional). "Add another" keeps the
   sheet open for the next one, so a month is entered quickly; each entry appears at once and saves in the background. */
async function calPlanSheet(date, back) {
  if (!CAL.may.plan) return;
  if (!CAL.book) {
    shdSheet('<h3 id="shdSheetTitle">Plan a visit</h3><p class="cal-empty">Reading your Client Book…</p>', back);
    await calBook();
    if (!CAL.book) { shdClose(); return _calToast('Your Client Book could not be read. Try again in a moment.', 'error'); }
  }
  const clients = calClients();
  if (!clients.length) return shdSheet('<h3 id="shdSheetTitle">Plan a visit</h3><p class="shd-sub">Your Client Book has no clients yet. Add a client first, then plan the visit.</p>' +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button><a class="btn btn-primary primary" href="director-client-book.html?new=1">Add a client</a></div>', back);
  const day = date && date >= CAL.today && (!CAL.lastDay || date <= CAL.lastDay) ? date : CAL.today;
  const box = shdSheet('<form class="shd-form cal-form" novalidate><h3 id="shdSheetTitle">Plan a visit</h3>' +
    '<p class="shd-sub">It stays planned until the client confirms. You can move it any time.</p>' + _calKindChips('kind', CAL.lastKind || 'Plant visit') +
    '<label>Client <select class="shd-in" name="client"><option value="">Choose a client</option>' + clients.map(c => '<option value="' + _calE(c.clientNo) + '">' + _calE(c.company) + '</option>').join('') + '</select></label>' +
    '<div class="shd-grid2"><label>Day <input type="date" class="shd-in" name="date" value="' + _calE(day) + '" min="' + _calE(CAL.today) + '" max="' + _calE(CAL.lastDay) + '"></label>' +
    '<label><span class="cal-lt">Time <span class="cal-opt">optional</span></span><input type="time" class="shd-in" name="time"></label></div>' +
    '<label data-online' + ((CAL.lastKind || 'Plant visit') === 'Online presentation' ? '' : ' hidden') + '><span class="cal-lt">Platform or link <span class="cal-opt">optional</span></span><input type="text" class="shd-in" name="address" maxlength="300" placeholder="Teams, Zoom, Google Meet or a link"></label>' +
    '<label><span class="cal-lt">Purpose <span class="cal-opt">optional</span></span><input type="text" class="shd-in" name="purpose" maxlength="300" placeholder="What the visit is for"></label>' +
    '<p class="shd-msg" aria-live="polite"></p><ol class="cal-added" aria-live="polite"></ol>' +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Done</button><button type="submit" class="btn btn-secondary" data-another>Add another</button>' +
    '<button type="submit" class="btn btn-primary primary">Add</button></div></form>', back);
  const form = box.querySelector('form'), msg = box.querySelector('.shd-msg'), fld = (n) => form.elements.namedItem(n);
  form.addEventListener('change', (e) => { if (e.target.name === 'kind') { form.querySelector('[data-online]').hidden = e.target.value !== 'Online presentation'; } msg.textContent = ''; msg.className = 'shd-msg'; });
  let another = false;
  form.addEventListener('click', (e) => { if (e.target.closest('[type="submit"]')) another = !!e.target.closest('[data-another]'); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = (form.querySelector('input[name="kind"]:checked') || {}).value || '';
    const client = clients.find(c => c.clientNo === fld('client').value) || null;
    const res = calPlanParams({ kind, date: fld('date').value, time: fld('time').value, purpose: fld('purpose').value, address: fld('address').value }, client, CAL.today, CAL.lastDay);
    if (res.error) { msg.textContent = res.error; msg.className = 'shd-msg bad'; return; }
    if (CAL.visits.some(v => v.mine && v.clientNo === res.params.clientNo && v.date === res.params.date)) { msg.textContent = 'You already have ' + client.company + ' on ' + calDayLabel(res.params.date, CAL.today) + '.'; msg.className = 'shd-msg bad'; return; }
    CAL.lastKind = kind;
    const t = calQueue(res.params, client);
    if (!another) {
      shdClose();
      const sp = calSpan(CAL.view, CAL.anchor, CAL.today);
      if (CAL.view !== 'list' && (t.date < sp.from || t.date > sp.to)) calGo(t.date, t.date > sp.to ? 1 : -1);   // show where it went
      return;
    }
    form.querySelector('.cal-added').insertAdjacentHTML('beforeend', '<li data-t="' + _calE(t.no) + '">' + _calE(client.company + ' · ' + calDayLabel(t.date, CAL.today)) + ' <span>Saving…</span></li>');
    fld('client').value = ''; fld('time').value = ''; fld('purpose').value = ''; fld('address').value = '';
    msg.textContent = 'Added. Next one?'; msg.className = 'shd-msg';
    fld('client').focus();
  });
}
/** Into the queue: an entry on the page at once (saving), saved with the others in one call. */
function calQueue(params, client) {
  const t = { no: 'tmp-' + (++CAL.tmp), pending: true, date: params.date, time: params.time, user: CAL.s.name, clientNo: client.clientNo, company: client.company, kind: params.kind,
              location: params.kind === 'Online presentation' ? 'Online' : '', address: params.address || '', people: [], someoneElse: '', purpose: params.purpose, status: 'Draft', state: 'planned', mine: true };
  CAL.visits.push(t);
  CAL.queue.push({ t, params });
  calRender();
  setTimeout(calFlush, 400);   // a few quick adds travel together
  return t;
}
async function calFlush() {
  if (CAL.flushing || !CAL.queue.length) return;
  CAL.flushing = true;
  const batch = CAL.queue.splice(0, 40);
  const r = await postFlow('saveVisitPlan', { entries: JSON.stringify(batch.map(b => b.params)) }).catch(_calFail);
  CAL.flushing = false;
  if (!r || !r.success || !Array.isArray(r.results)) {
    CAL.queue = batch.concat(CAL.queue);
    CAL.retry++;
    if (CAL.retry === 1 || CAL.retry % 5 === 0) _calToast(((r && r.message) || 'Not saved yet') + ' — trying again.', 'warn');
    setTimeout(calFlush, Math.min(30000, 2000 * CAL.retry));
    return;
  }
  CAL.retry = 0;
  const refused = [];
  r.results.forEach(x => {
    const b = batch[x.index];
    if (!b) return;
    const plan = x.ok ? x.plan : x.twin;
    if (plan) { const v = calFromPlan(plan, CAL.s); v.was = b.t.no; b.t.pending = false; calPut(v); calAddedMark(b.t.no, x.ok ? 'Saved' : 'Already there'); }
    else { CAL.visits = CAL.visits.filter(z => z !== b.t); refused.push(b.t.company + ': ' + String(x.message || 'not saved').replace(/^[^:]+: /, '')); calAddedMark(b.t.no, 'Not saved', true); }
  });
  calRender();
  if (refused.length) _calToast(refused.join(' · '), 'error');
  else if (batch.length > 1) _calToast(batch.length + ' entries planned.', 'ok');
  if (CAL.queue.length) calFlush();
}
function calAddedMark(no, words, bad) {
  const li = document.querySelector('.cal-added [data-t="' + no + '"] span');
  if (li) { li.textContent = words; li.className = bad ? 'bad' : 'ok'; }
}
/* Client confirmed: the day the client agreed to, where, and who. A plant or office visit goes to the director; an online
   presentation is simply confirmed. */
async function calConfirmSheet(v, back) {
  if (!CAL.book) await calBook();
  const client = calClient(v.clientNo);
  if (!client) return shdSheet('<h3 id="shdSheetTitle">Client confirmed</h3><p class="shd-sub">' + _calE(v.company) + ' is no longer in your Client Book, so its places and people cannot be read. ' +
    'Bring it back in the Client Book, or remove this entry and plan another.</p><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button></div>', back);
  const chosen = {};
  (v.people || []).forEach(c => { chosen[c.id] = true; });
  const box = shdSheet('<form class="shd-form cal-form" novalidate><h3 id="shdSheetTitle">Client confirmed</h3><p class="shd-sub">' + _calE(v.company) +
    ': the day the client agreed to, where, and who you will meet.</p>' + _calKindChips('kind', calKind(v)) +
    '<div class="shd-grid2"><label>Day <input type="date" class="shd-in" name="date" value="' + _calE(v.date >= CAL.today ? v.date : CAL.today) + '" min="' + _calE(CAL.today) + '" max="' + _calE(CAL.lastDay) + '"></label>' +
    '<label><span class="cal-lt">Time <span class="cal-opt">optional</span></span><input type="time" class="shd-in" name="time" value="' + _calE(v.time) + '"></label></div>' +
    '<fieldset class="shd-field"><legend data-where-l>Where</legend><div data-where></div></fieldset>' +
    '<fieldset class="shd-field"><legend>Who</legend>' + ((client.contacts || []).length ? '<div class="cal-people">' + client.contacts.map(c => '<label class="cal-person"><input type="checkbox" name="who" value="' + _calE(c.id) + '"' +
      (chosen[c.id] ? ' checked' : '') + '><span>' + _calE(c.name || 'No name') + (c.position ? ' <span class="cal-opt">' + _calE(c.position) + '</span>' : '') + '</span></label>').join('') + '</div>'
      : '<p class="cal-opt">No contact people are saved for this client yet. Type who you will meet below, or add them in the Client Book.</p>') +
    '<label><span class="cal-lt">Someone else <span class="cal-opt">name and position</span></span><input type="text" class="shd-in" name="someoneElse" maxlength="120" value="' + _calE(v.someoneElse) + '"></label></fieldset>' +
    '<label><span class="cal-lt">Purpose <span class="cal-opt">optional</span></span><input type="text" class="shd-in" name="purpose" maxlength="300" value="' + _calE(v.purpose) + '"></label>' +
    '<p class="cal-note" data-note></p><p class="shd-msg" aria-live="polite"></p>' +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Not now</button><button type="submit" class="btn btn-primary primary">Confirm</button></div></form>', back);
  const form = box.querySelector('form'), msg = box.querySelector('.shd-msg'), fld = (n) => form.elements.namedItem(n);
  const kindNow = () => (form.querySelector('input[name="kind"]:checked') || {}).value || calKind(v);
  const where = () => {
    const kind = kindNow(), host = form.querySelector('[data-where]');
    form.querySelector('[data-note]').textContent = kind === 'Online presentation' ? 'An online presentation needs no approval: it is actual as soon as you confirm.'
      : 'A ' + kind.toLowerCase() + ' goes to the director for approval once you confirm.';
    form.querySelector('[data-where-l]').innerHTML = kind === 'Online presentation' ? 'Platform or link <span class="cal-opt">optional</span>' : 'Where';
    if (kind === 'Online presentation') { host.innerHTML = '<label class="cal-solo"><input aria-label="Platform or link" type="text" class="shd-in" name="address" maxlength="300" value="' + _calE(calKey(v) === 'online' ? v.address : '') + '" placeholder="Teams, Zoom, Google Meet or a link"></label>'; return; }
    const places = calPlaces(kind, client), keep = places.some(p => p.loc === v.location && p.ok) ? v.location : (places.filter(p => p.ok)[0] || places[0]).loc;
    host.innerHTML = '<div class="shd-places cal-places">' + places.map(p => '<label class="cal-place' + (p.ok ? '' : ' off') + '"><input type="radio" name="location" value="' + _calE(p.loc) + '"' + (p.loc === keep ? ' checked' : '') + (p.ok ? '' : ' disabled') + '>' +
      '<span><b>' + _calE(p.loc) + '</b><span>' + _calE(p.loc === 'Other' ? 'Type the address below' : p.ok ? p.addr : p.why) + '</span></span></label>').join('') + '</div>' +
      '<label data-other' + (keep === 'Other' ? '' : ' hidden') + '>Address<textarea class="shd-in" name="address" rows="2" maxlength="300">' + _calE(v.location === 'Other' ? v.address : '') + '</textarea></label>';
  };
  where();
  form.addEventListener('change', (e) => {
    if (e.target.name === 'kind') where();
    if (e.target.name === 'location') { const o = form.querySelector('[data-other]'); if (o) o.hidden = e.target.value !== 'Other'; }
    msg.textContent = ''; msg.className = 'shd-msg';
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const loc = form.querySelector('input[name="location"]:checked'), addr = fld('address');
    const res = calConfirmParams({ visitPlanNo: v.no, kind: kindNow(), date: fld('date').value, time: fld('time').value, location: loc ? loc.value : '', address: addr ? addr.value : '',
      contactIds: Array.prototype.map.call(form.querySelectorAll('input[name="who"]:checked'), x => x.value), someoneElse: fld('someoneElse').value, purpose: fld('purpose').value }, client, CAL.today, CAL.lastDay);
    if (res.error) { msg.textContent = res.error; msg.className = 'shd-msg bad'; return; }
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true; msg.textContent = 'Saving…'; msg.className = 'shd-msg';
    const r = await postFlow('saveVisitPlan', res.params).catch(_calFail);
    btn.disabled = false;
    if (!r || !r.success) { msg.textContent = (r && r.message) || 'Not saved.'; msg.className = 'shd-msg bad'; return; }
    shdClose();
    if (r.plan) calPut(calFromPlan(r.plan, CAL.s));
    calRender();
    _calToast(r.message || 'Confirmed.', 'ok');
  });
}
/** The archived shutdowns (read once), each opening its sheet with Restore. */
async function calArchived() {
  const host = _calId('calArch');
  if (!host) return;
  host.innerHTML = '<p class="cal-empty">Reading…</p>';
  await shdLogRead();
  const arch = (SHD.items || []).filter(x => x.archived);
  host.innerHTML = arch.length ? '<ol class="shd-list">' + arch.map(shdRowHtml).join('') + '</ol>' : '<p class="cal-empty">Nothing archived.</p>';
  host.onclick = (e) => { const o = e.target.closest('[data-open]'); if (o) { const it = arch.find(x => x.shutdownNo === o.getAttribute('data-open')); if (it) shdDetail(it, o); } };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { CAL, calRender };
