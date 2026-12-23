/* clients-today.js — A438 · clients for today (clients-today.html).
 *
 * Neil, 22 Dec 2026: each sales rep plans the clients to reach out to this week, 10 a day, with a purpose and an outcome;
 * open quotations are suggested first; a client with no answer or no update is on the next day's list too, until it has an
 * update. A rep sees and changes their own; HR, admin, management and the director read everyone's.
 *
 * Two reads: getClientDay (fast: the rows) is drawn first, over this browser's last copy; checkClientDay (seconds) then
 * finishes what was recorded elsewhere, brings the suggestions and, for the rep, fills an unplanned day. The rules are
 * js/clients-today-model.js; the sheets are the calendar's (shdSheet, js/shutdown-sheets.js); styles css/clients-today.css.
 * Adding, filling and moving show at once and save in order behind; Undo instead of "Are you sure?". No filter is
 * remembered (A408: a remembered filter hid rows). */
const CTD = { s: null, own: false, d: null, rows: [], sug: null, quotesBy: {}, view: 'day', day: '', pick: '', rep: '', long: false, today: '', tmp: 0, rev: 0,
              chain: Promise.resolve(), saving: 0, checking: false, checkedAt: 0, old: false, drag: null, fresh: '', open: '' };
const CTD_VIEWS = [['day', 'Day'], ['week', 'Week']];

function _ctE(s) { return typeof flowEsc === 'function' ? flowEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _ctId(id) { return document.getElementById(id); }
function _ctToast(t, tone) { if (typeof hxToast === 'function') hxToast(t, { tone: tone }); }
function _ctSnack(t, undo) { if (typeof hxSnackbar === 'function' && undo) hxSnackbar(t, { action: 'Undo', onAction: undo }); else _ctToast(t, 'ok'); }
function _ctFail(e) { return { success: false, message: String((e && e.message) || e || 'No answer.') }; }
function _ctKey() { return 'hx_ctd1:' + String((CTD.s && (CTD.s.username || CTD.s.name)) || ''); }
function _ctPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
function _ctRef() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
/** A day inside a sentence: "tomorrow", "Friday 8 Jan". */
function _ctIn(d) { return ctmDayLabel(d, CTD.today).replace(/^(Today|Tomorrow|Yesterday)$/, x => x.toLowerCase()); }

document.addEventListener('DOMContentLoaded', async () => {
  const s = typeof requireClientsTodayAccess === 'function' ? requireClientsTodayAccess() : null;
  if (!s) return;
  CTD.s = s; CTD.own = String(s.role || '').toLowerCase() === 'sales';
  if (typeof renderNavbar === 'function') renderNavbar('clients-today');
  CTD.today = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10);
  const q = new URLSearchParams(location.search || '');
  if (q.get('view') === 'week') CTD.view = 'week';
  if (ctmIsDate(q.get('day'))) CTD.day = q.get('day');
  if (!CTD.own) CTD.rep = String(q.get('user') || '');
  CTD.open = q.get('no') || '';
  _ctId('ctLede').textContent = CTD.own ? 'The clients to reach out to, with a purpose. One without an update stays on your list the next day.' : 'Who each sales rep is reaching out to, why, and what came of it. A client without an update moves to the next day.';
  ctWire();
  try { const c = JSON.parse(localStorage.getItem(_ctKey()) || 'null'); if (c && c.success && c.today === CTD.today) ctTake(c, true); } catch (e) {}
  if (!CTD.d) _ctId('ctBody').innerHTML = '<div class="ct-skel" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  await ctRead();
  if (typeof hxDeepLink === 'function') hxDeepLink(() => { if (CTD.own && !CTD.old) ctAddSheet(null, ''); });
  ctCheck(true);
});

/* ── reading ───────────────────────────────────────────────────────────────────────────────── */

async function ctRead() {
  const rev = CTD.rev, r = await postFlow('getClientDay', ctRange()).catch(_ctFail);
  if (r && r.success) { if (rev === CTD.rev) ctTake(r, false); return true; }
  ctNotice(r); return false;
}
/** A past day or week further back than last week's Monday is asked for by its dates. */
function ctRange() {
  if (!CTD.d || !CTD.day) return {};
  const mon = ctmMonday(CTD.day), usual = ctmAdd(ctmMonday(CTD.today), -7);
  return mon < usual ? { from: mon } : {};
}
async function ctCheck(fill) {
  if (CTD.checking || CTD.old) return;
  CTD.checking = true; ctSync();
  const rev = CTD.rev, r = await postFlow('checkClientDay', Object.assign(ctRange(), fill && CTD.own ? { fill: true } : {})).catch(_ctFail);
  CTD.checking = false; CTD.checkedAt = Date.now();
  if (r && r.success) {
    if (rev === CTD.rev && !CTD.saving) ctTake(r, false);
    else { CTD.sug = (r.suggestions || []).filter(x => !CTD.rows.some(y => y.key === x.key && y.status === 'Open')); CTD.quotesBy = r.quotesBy || CTD.quotesBy; await ctRead(); }
    if (r.filled) _ctToast('Your day had no plan, so ' + _ctPlural(r.filled, 'client was', 'clients were') + ' added from the suggestions.', 'info');
  } else if (CTD.own && !CTD.sug) CTD.sug = [];
  ctRender();
}
function ctNotice(r) {
  const old = /unknown action|not a secured action/i.test(String(r && r.message));
  if (old) { CTD.old = true; if (!CTD.d) _ctId('ctBody').innerHTML = ''; }
  _ctId('ctNotice').innerHTML = '<p class="ct-notice' + (old ? '' : ' bad') + '" role="status">' + _ctE(old ? 'Clients for today needs FlowAPI 213. Paste it in Apps Script and make a new deployment, then reload this page.'
    : (r && r.message) || 'The list could not be read.') + '</p>';
}
function ctTake(r, cached) {
  CTD.d = Object.assign({}, r, { people: flowShown(r.people) }); if (r.today) CTD.today = r.today;
  const pending = CTD.rows.filter(x => x.pending);
  CTD.rows = (r.rows || []).concat(pending.filter(p => !(r.rows || []).some(x => x.key === p.key && x.status === 'Open' && x.planned === p.planned)));
  if (r.suggestions) { CTD.sug = r.suggestions; CTD.quotesBy = r.quotesBy || {}; }
  if (!CTD.day) CTD.day = ctHome();
  if (!CTD.pick || ctmMonday(CTD.pick) !== ctmMonday(CTD.day)) CTD.pick = ctFreeDay();
  if (ctBefore() && CTD.own && !CTD.started) { CTD.view = 'week'; }
  CTD.started = true;
  _ctId('ctNotice').innerHTML = '';
  _ctId('ctAdd').hidden = !CTD.own;
  if (!cached) ctStore();
  ctRender();
  if (CTD.open) { const x = CTD.rows.find(z => z.no === CTD.open); CTD.open = ''; if (x && CTD.own && x.status === 'Open') ctUpdateSheet(x, null); }
}
/** This browser's copy of today: the first paint, the home's card and "Needs you" (js/auth.js) read it. */
function ctStore() {
  if (!CTD.d) return;
  try { localStorage.setItem(_ctKey(), JSON.stringify(Object.assign({}, CTD.d, { rows: CTD.rows.filter(x => !x.pending), suggestions: undefined, quotesBy: undefined }))); } catch (e) {}
}
/** The day the page opens on: the working day the list is on now, or the first day that counts. */
function ctHome() { const d = ctmListDay(CTD.today, CTD.d), st = CTD.d && CTD.d.start; return st && st > d ? st : d; }
function ctBefore() { return !!(CTD.d && CTD.d.start && CTD.today < CTD.d.start); }
function ctMine(rep) { const k = String(rep || '').trim().toLowerCase(); return CTD.own ? CTD.rows : CTD.rows.filter(r => String(r.owner).trim().toLowerCase() === k); }
function ctRow(no) { return CTD.rows.find(x => x.no === no); }
function ctPut(row) { const i = CTD.rows.findIndex(x => x.no === row.no); if (i < 0) CTD.rows.push(row); else CTD.rows[i] = row; }

/* ── drawing ───────────────────────────────────────────────────────────────────────────────── */

function ctSync() { const e = _ctId('ctSync'); if (e) e.textContent = CTD.saving ? 'Saving…' : CTD.checking ? 'Checking what you recorded elsewhere…' : ''; }
function ctRender() {
  if (!CTD.d) return;
  const seg = _ctId('ctSeg'), wk = CTD.view === 'week', first = !seg.querySelector('.ct-thumb');
  if (first) seg.innerHTML = '<span class="ct-thumb now" aria-hidden="true"></span>' + CTD_VIEWS.map(v => '<button type="button" role="tab" class="ct-segb" data-view="' + v[0] + '">' + v[1] + '</button>').join('');
  seg.querySelectorAll('.ct-segb').forEach(b => { const on = b.getAttribute('data-view') === CTD.view; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  ctThumb(first);
  const days = ctmWeek(CTD.day, CTD.d);
  _ctId('ctTitle').textContent = wk ? ctWeekTitle(days) : ctmDayLabel(CTD.day, CTD.today);
  const now = _ctId('ctNow'); now.textContent = wk ? 'This week' : 'Today'; now.hidden = wk ? days.indexOf(ctHome()) >= 0 : CTD.day === ctHome();
  _ctId('ctWho').innerHTML = CTD.own ? '' : '<label class="ct-rep"><span class="shd-sr">Sales rep</span><select id="ctRep"><option value="">Everyone</option>' + (CTD.d.people || []).map(n => '<option' + (n.toLowerCase() === CTD.rep.toLowerCase() ? ' selected' : '') + '>' + _ctE(n) + '</option>').join('') + '</select></label>';
  const all = !CTD.own && !CTD.rep;
  _ctId('ctBody').innerHTML = (ctBefore() ? '<p class="ct-start">' + (CTD.own ? 'Counting starts on ' + _ctE(ctmDayLabel(CTD.d.start, '')) + '. Plan that week now; nothing is late before then.' : 'Counting starts on ' + _ctE(ctmDayLabel(CTD.d.start, '')) + '. Until then you see what each rep has planned.') + '</p>' : '') +
    (all ? (wk ? ctTeamWeekHtml(days) : ctTeamHtml()) : wk ? ctWeekHtml(days) : ctDayHtml(ctMine(CTD.rep))) + '<p class="ct-sync" id="ctSync" role="status"></p>';
  document.body.setAttribute('data-ctview', all ? 'team' : CTD.view);
  CTD.fresh = '';
  ctSync();
}
function ctThumb(instant) {
  const seg = _ctId('ctSeg'), th = seg && seg.querySelector('.ct-thumb'), on = seg && seg.querySelector('[aria-selected="true"]');
  if (!th || !on || typeof on.offsetLeft !== 'number') return;
  if (instant) th.classList.add('now');
  th.style.width = on.offsetWidth + 'px'; th.style.transform = 'translateX(' + on.offsetLeft + 'px)';
  if (instant) { void th.offsetWidth; th.classList.remove('now'); }
}
function ctWeekTitle(days) { return days.length ? ctmShort(days[0]) + ' to ' + ctmShort(days[days.length - 1]) : ''; }
function _ctBar(done, total) { return '<span class="ct-bar" aria-hidden="true"><i style="transform:scaleX(' + (total ? done / total : 0).toFixed(3) + ')"></i></span>'; }
function _ctTag(r) { return (r.label ? '<span class="ct-tag">' + _ctE(r.label) + '</span>' : '') + (r.inBook === false ? '<span class="ct-tag out">Not in ' + (CTD.own ? 'your' : 'the') + ' Client Book</span>' : ''); }
/** "Moved from Mon" and "Tried 2 times": a word in orange, never only a colour. */
function _ctFlags(r, day) {
  const out = [];
  if (r.status === 'Open' && r.planned < day && !(ctBefore())) out.push(ctmMovedWord(r.planned, day));
  if (r.tries > 0) out.push(r.tries === 1 ? 'No answer once' : 'No answer ' + r.tries + ' times');
  return out.length ? '<span class="ct-flag">' + _ctE(out.join(' · ')) + '</span>' : '';
}
function _ctWhy(r) { const m = r.amount > 0 ? ctmMoney(r.amount) : ''; return [ctmPurpose(r), r.reason, m].filter(Boolean).join(' · '); }
function _ctContact(r) {
  const c = r.contact; if (!c || !(c.name || c.phone || c.email)) return '';
  return '<span class="ct-con">' + _ctE([c.name, c.position].filter(Boolean).join(', ')) + (c.phone ? ' <a href="tel:' + _ctE(ctmTel(c.phone)) + '" aria-label="Call ' + _ctE((c.name || r.company) + ', ' + c.phone) + '">' + _ctE(c.phone) + '</a>' : '') +
    (c.email ? ' <a href="mailto:' + _ctE(c.email) + '" aria-label="Email ' + _ctE((c.name || r.company) + ', ' + c.email) + '">' + _ctE(c.email) + '</a>' : '') + '</span>';
}
/** A439 — FlowAPI 214 and later: a visit or presentation is on the calendar too. */
function ctLinks() { return !!(CTD.d && (CTD.d.purposes || []).indexOf('Plant visit') >= 0); }
/** Its calendar entry, as a link: the day (when it is another), the time, and where it stands. */
function _ctVisit(r) {
  return r.visit ? '<a class="ct-cal" href="calendar.html?date=' + _ctE(r.visit.date || r.planned) + '&amp;id=' + encodeURIComponent(r.visit.no) + '" aria-label="' + _ctE('Open the ' + ctmVisitNoun(r.visit.kind) + ' to ' + r.company + ' on the calendar') + '">On the calendar</a><span class="ct-calw"> ' + _ctE(ctmVisitWord(r)) + '</span>' : '';
}
function ctRowHtml(r, day, live) {
  const early = r.visit && r.visit.date > CTD.today;   // a visit is updated on its day
  const act = CTD.own && live && r.status === 'Open' && !r.pending;
  return '<li class="ct-row' + (r.pending ? ' saving' : '') + '" data-no="' + _ctE(r.no) + '"><div class="ct-rb"><span class="ct-r1"><b>' + _ctE(r.company) + '</b>' + _ctTag(r) + _ctFlags(r, day) + '</span>' +
    '<span class="ct-r2">' + _ctE(_ctWhy(r)) + '</span>' + (r.tries && r.note ? '<span class="ct-r2">' + _ctE(r.note) + '</span>' : '') + (r.visit ? '<span class="ct-r2">' + _ctVisit(r) + '</span>' : '') + _ctContact(r) + '</div>' +
    (act ? '<div class="ct-ra"><button type="button" class="ct-more" data-more aria-label="Move, take off or change ' + _ctE(r.company) + '">•••</button>' + (early ? '' : '<button type="button" class="ct-up" data-up aria-label="Update ' + _ctE(r.company) + '">Update</button>') + '</div>'
         : r.pending ? '<span class="ct-st">Saving</span>' : live ? '' : '<span class="ct-st wait">' + (r.lastTry === day ? 'No answer' : 'No update') + '</span>') + '</li>';
}
function ctDoneHtml(r) {
  const undo = CTD.own && r.undoUntil && new Date(r.undoUntil).getTime() > Date.now();
  return '<li class="ct-row done' + (CTD.fresh === r.no ? ' fresh' : '') + '" data-no="' + _ctE(r.no) + '"><span class="ct-ck" aria-hidden="true">✓</span><div class="ct-rb"><span class="ct-r1"><b>' + _ctE(r.company) + '</b>' +
    (r.statusNote ? '<span class="ct-tag">' + _ctE(r.statusNote) + '</span>' : '') + '</span><span class="ct-r2">' + _ctE(ctmWhat(r) || 'Updated') + (r.nextDate ? '. Next: ' + _ctE(ctmDayLabel(r.nextDate, CTD.today)) : '') + '</span></div>' +
    (undo ? '<div class="ct-ra"><button type="button" class="ct-lnk" data-undo>Undo</button></div>' : '') + '</li>';
}
function ctSec(title, n, list, cls) { return list ? '<section class="ct-sec' + (cls ? ' ' + cls : '') + '"><h3>' + title + ' <span>' + n + '</span></h3><ul class="ct-list">' + list + '</ul></section>' : ''; }
function ctDayHtml(rows) {
  const day = CTD.day, d = ctmDay(rows, day, CTD.today, CTD.d), live = day === ctmListDay(CTD.today, CTD.d) && !ctBefore(), past = day < ctmListDay(CTD.today, CTD.d), coming = !live && !past;
  const who = CTD.own ? '' : '<p class="ct-crumb"><button type="button" class="ct-lnk" data-all>Everyone</button> <span>' + _ctE(CTD.rep) + '</span></p>';
  const plannedBy = ctmPlanned(rows, day), words = [];
  if (d.moved.length) words.push(d.moved.length + ' moved from earlier days');
  if (live && !plannedBy) words.push(CTD.own ? 'no plan made for today yet' : 'not planned yet');
  const sum = d.total || !coming ? '<div class="ct-sum"><p class="ct-big"><b' + (CTD.fresh ? ' class="bump"' : '') + '>' + (coming ? d.total : d.updated) + '</b> ' + (coming ? 'planned' : 'of ' + d.total + ' updated') + '</p>' + (coming ? '' : _ctBar(d.updated, d.total)) +
    (words.length ? '<p class="ct-subl">' + _ctE(words.join('. ').replace(/^./, c => c.toUpperCase())) + '.</p>' : '') + '</div>' : '';
  const row = (r) => ctRowHtml(r, day, live || coming);
  let body = ctSec('Moved from earlier', d.moved.length, d.moved.map(row).join(''), 'moved') + ctSec(live ? 'Today\'s clients' : 'Planned', d.planned.length, d.planned.map(row).join('')) +
    ctSec('Updated', d.done.length, d.done.map(ctDoneHtml).join('')) +
    ctSec('Moved on or taken off', d.out.length, d.out.map(r => '<li class="ct-row off"><div class="ct-rb"><span class="ct-r1"><b>' + _ctE(r.company) + '</b><span class="ct-tag">' + _ctE(r.status === 'Moved' && r.nextDate ? 'Moved to ' + ctmShort(r.nextDate) : r.status) +
      '</span></span><span class="ct-r2">' + _ctE(r.statusNote) + '</span></div></li>').join(''));
  if (d.total && !d.waiting && !coming) body = '<p class="ct-all">All clients updated.</p>' + body;
  if (!d.total) body = '<p class="ct-empty">' + (CTD.own ? (past ? 'Nothing was planned for this day.' : CTD.checking && live ? 'No clients yet. Looking for suggestions…' : 'No clients planned for this day yet.') : _ctE(CTD.rep) + ' has nothing planned for this day.') + '</p>' + body;
  const plan = CTD.own && !past ? '<div class="ct-foot"><button type="button" class="btn btn-secondary" data-week>Plan the week</button></div>' : '';
  return who + sum + body + plan;
}

/* Everyone: one panel per rep */
function ctTeamHtml() {
  const day = CTD.day, live = day === ctmListDay(CTD.today, CTD.d) && !ctBefore(), coming = day > ctmListDay(CTD.today, CTD.d) || ctBefore(), ps = ctmPeople(CTD.rows, CTD.d.people, day, CTD.today, CTD.d);
  if (!ps.length) return '<p class="ct-empty">No sales rep has a Client Book yet.</p>';
  const nLong = ps.reduce((a, p) => a + p.long, 0);
  const chip = coming ? '' : '<div class="ct-chips"><button type="button" class="ct-chip' + (CTD.long ? ' on' : '') + '" data-long aria-pressed="' + CTD.long + '">Waiting 3 days or more <span>' + nLong + '</span></button></div>';
  if (CTD.long && !coming) {
    const secs = ps.map(p => { const l = p.day.moved.filter(r => ctmWait(r.planned, day, CTD.d) >= 3); return ctSec(_ctE(p.user), l.length, l.map(r => ctRowHtml(r, day, live)).join('')); }).join('');
    return chip + (secs || '<p class="ct-empty">No client has been waiting 3 days or more.</p>');
  }
  return chip + '<div class="ct-team">' + ps.map(p => {
    const wait = p.day.moved.concat(p.day.planned).slice(0, 4), bits = [];
    if (p.moved) bits.push(p.moved + ' moved from earlier'); if (p.noAnswer) bits.push(p.noAnswer + ' with no answer');
    return '<button type="button" class="ct-panel" data-rep="' + _ctE(p.user) + '"><span class="ct-ph"><b>' + _ctE(p.user) + '</b>' + (p.planned || p.total ? '<span class="ct-pn"><strong>' + (coming ? p.total : p.updated) + '</strong> ' + (coming ? 'planned' : 'of ' + p.total + ' updated') + '</span>' : '<span class="ct-pn none">Not planned yet</span>') + '</span>' +
      (coming ? '' : _ctBar(p.updated, p.total)) + (bits.length || (!p.planned && p.total) ? '<span class="ct-pb">' + _ctE([!p.planned && p.total ? 'Not planned yet' : ''].concat(bits).filter(Boolean).join(' · ')) + '</span>' : '') +
      (wait.length ? '<span class="ct-pl">' + wait.map(r => '<span><i>' + _ctE(r.company) + '</i> ' + (_ctFlags(r, day) || '<em>' + _ctE(ctmPurpose(r)) + '</em>') + '</span>').join('') + (p.day.waiting > 4 ? '<span class="ct-pm">' + (p.day.waiting - 4) + ' more</span>' : '') + '</span>'
        : p.total ? '<span class="ct-pl"><span class="ct-ok">All clients updated</span></span>' : '') + '</button>';
  }).join('') + '</div>';
}
function ctTeamWeekHtml(days) {
  const home = ctmListDay(CTD.today, CTD.d);
  return '<div class="ct-tw" role="table" aria-label="The week, by sales rep"><div class="ct-twr head" role="row"><span role="columnheader">Sales rep</span>' + days.map(d => '<span role="columnheader"' + (d === home ? ' class="today"' : '') + '>' + ctmDow(d) + ' <b>' + Number(d.slice(8)) + '</b></span>').join('') + '</div>' +
    (CTD.d.people || []).map(u => { const mine = ctMine(u);
      return '<button type="button" class="ct-twr" role="row" data-repw="' + _ctE(u) + '"><span role="cell"><b>' + _ctE(u) + '</b></span>' + days.map(d => {
        const x = ctmDay(mine, d, CTD.today, CTD.d), coming = d > home || ctBefore();
        return '<span role="cell">' + (!x.total ? '<em>None</em>' : coming ? x.total + ' <em>planned</em>' : x.updated + ' <em>of ' + x.total + '</em>') + '</span>'; }).join('') + '</button>'; }).join('') + '</div>';
}

/* the week: a column per working day, and beside them the suggestions */
function ctDayOpen(d) { return CTD.own && d >= CTD.d.first && d <= CTD.d.last; }
function ctCardHtml(r) {
  const st = r.status === 'Done' ? 'done' : r.status === 'Open' ? (r.planned < ctmListDay(CTD.today, CTD.d) && !ctBefore() ? 'wait' : '') : 'gone';
  const drag = CTD.own && r.status === 'Open' && !r.pending && r.planned > CTD.today && !ctmVisitSet(r);   // A439 — a confirmed visit asks why, in its sheet
  return '<button type="button" class="ct-card ' + st + (r.pending ? ' saving' : '') + (drag ? ' drag' : '') + '" data-card="' + _ctE(r.no) + '"><b>' + (st === 'done' ? '<span aria-hidden="true">✓ </span><span class="shd-sr">Updated: </span>' : '') + _ctE(r.company) + '</b><span>' +
    _ctE(st === 'done' ? ctmWhat(r) || 'Updated' : st === 'gone' ? (r.status === 'Moved' ? 'Moved to ' + ctmShort(r.nextDate) : r.status) : [r.visit ? ctmClock(r.visit.time) : '', ctmPurpose(r)].filter(Boolean).join(' · ')) + '</span>' + (st === 'wait' ? '<span class="ct-flag">' + (r.tries ? 'No answer yet' : 'No update yet') + '</span>' : '') + '</button>';
}
function ctWeekHtml(days) {
  const rows = ctMine(CTD.rep), per = CTD.d.perDay, home = ctmListDay(CTD.today, CTD.d), who = CTD.own ? '' : '<p class="ct-crumb"><button type="button" class="ct-lnk" data-all>Everyone</button> <span>' + _ctE(CTD.rep) + '</span></p>';
  if (days.indexOf(CTD.pick) < 0 || (CTD.own && !ctDayOpen(CTD.pick))) CTD.pick = (CTD.own ? days.filter(ctDayOpen)[0] : days.indexOf(home) >= 0 ? home : '') || days[0] || '';
  const cols = days.map(d => {
    const list = rows.filter(r => r.planned === d && !r.left && r.status !== 'Undone' && (r.status === 'Open' || r.status === 'Done' || r.statusNote)), n = ctmCount(rows, d), done = list.filter(r => r.status === 'Done').length;
    list.sort((a, b) => (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1) || String(a.no).localeCompare(String(b.no)));
    return { d, list, n, done, past: d < home && !ctBefore(), today: d === home && !ctBefore() };
  });
  const cnt = (c) => c.past ? c.done + ' of ' + c.n + ' updated' : c.n + ' of ' + per;
  const strip = '<div class="ct-days" role="tablist" aria-label="Day">' + cols.map(c => '<button type="button" role="tab" aria-selected="' + (c.d === CTD.pick) + '" data-pick="' + c.d + '">' + ctmDow(c.d) + '<b>' + Number(c.d.slice(8)) + '</b><span>' + c.n + '</span></button>').join('') + '</div>';
  const grid = '<div class="ct-cols n' + cols.length + '">' + cols.map(c => '<section class="ct-col' + (c.today ? ' today' : '') + (c.past ? ' past' : '') + (c.d === CTD.pick ? ' on' : '') + (ctDayOpen(c.d) ? ' open' : '') + '" data-day="' + c.d + '">' +
    '<h3><button type="button" data-pick="' + c.d + '" aria-pressed="' + (c.d === CTD.pick) + '" aria-label="' + _ctE(ctmDayLabel(c.d, CTD.today) + ', ' + cnt(c) + (ctDayOpen(c.d) ? '. Add clients to this day' : '')) + '">' + ctmDow(c.d) + ' <b>' + Number(c.d.slice(8)) + '</b><span>' + cnt(c) + '</span></button></h3>' +
    (c.list.map(ctCardHtml).join('') || '<p class="ct-none">Nothing planned</p>') + '</section>').join('') + '</div>';
  return who + (CTD.own ? '<div class="ct-plan"><div>' + strip + grid + '</div>' + ctSugHtml(days) + '</div>' : strip + grid);
}
function ctSugHtml(days) {
  const open = days.filter(ctDayOpen), rows = CTD.rows, per = CTD.d.perDay;
  if (!open.length) return '<aside class="ct-side"><h3>Suggestions</h3><p class="ct-none">' + (days[0] > CTD.d.last ? 'This week can be planned from the week before it.' : 'This week is over.') + '</p></aside>';
  const free = open.reduce((a, d) => a + Math.max(0, per - ctmCount(rows, d)), 0), fill = CTD.sug ? ctmFill(open, rows, CTD.sug, per) : [];
  const to = ctmPlace(open, rows, CTD.pick, per), end = days[days.length - 1], late = (x) => x.due && x.due > end ? 1 : 0,
    list = (CTD.sug || []).slice().sort((a, b) => late(a) - late(b)).slice(0, 40);
  return '<aside class="ct-side"><div class="ct-sh"><h3>Suggestions</h3>' + (fill.length ? '<button type="button" class="btn btn-primary primary" data-fill>Fill my week</button>' : '') + '</div>' +
    '<p class="ct-none">' + (CTD.sug === null ? 'Reading your quotations and Client Book…' : !list.length ? 'Nothing to suggest. Every client is planned or was updated in the last 7 days.' : free ? 'Add puts a client on ' + _ctE(_ctIn(to)) + '. Choose another day at its heading' + '<span class="ct-dragw">, or drag</span>.' : 'Every day has its ' + per + ' clients. You can still add more.') + '</p>' +
    (list.length ? '<ul class="ct-sugs">' + list.map(x => '<li class="ct-sug" data-key="' + _ctE(x.key) + '"><div><b>' + _ctE(x.company) + '</b>' + _ctTag(x) + '<span>' + _ctE([x.reason, x.due > CTD.today && x.reason.indexOf(ctmShort(x.due)) < 0 ? 'due ' + ctmDow(x.due) + ' ' + ctmShort(x.due) : '', ctmMoney(x.amount)].filter(Boolean).join(' · ')) + '</span></div><button type="button" class="ct-addb" data-addsug aria-label="Add ' + _ctE(x.company) + ' to ' + _ctE(ctmDayLabel(x.due && x.due > to ? ctmPlace(open, rows, x.due, per) : to, CTD.today)) + '">Add</button></li>').join('') + '</ul>' : '') + '</aside>';
}

/* ── wiring ────────────────────────────────────────────────────────────────────────────────── */

function ctWire() {
  _ctId('ctSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) ctView(b.getAttribute('data-view')); });
  _ctId('ctSeg').addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); ctView(CTD.view === 'day' ? 'week' : 'day'); const b = document.querySelector('#ctSeg [aria-selected="true"]'); if (b) b.focus(); });
  _ctId('ctStep').addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b && CTD.d) ctStep(b.getAttribute('data-step')); });
  _ctId('ctWho').addEventListener('change', (e) => { if (e.target.id === 'ctRep') ctRep(e.target.value); });
  _ctId('ctAdd').addEventListener('click', (e) => { if (CTD.d) ctAddSheet(e.currentTarget, ''); });
  const body = _ctId('ctBody');
  body.addEventListener('click', ctClick);
  body.addEventListener('pointerdown', ctDragStart);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible' || CTD.old || !CTD.d) return; if (Date.now() - CTD.checkedAt > 3 * 60 * 1000) ctCheck(true); else ctRead(); });
  if (typeof window.addEventListener === 'function') window.addEventListener('resize', typeof hxRaf === 'function' ? hxRaf(() => ctThumb(true)) : () => ctThumb(true));
}
/** The day Add starts from: the one shown while it has a place, else the next that has. */
function ctFreeDay() { const o = ctmWeek(CTD.day, CTD.d).filter(ctDayOpen); return CTD.own && o.length ? ctmPlace(o, CTD.rows, CTD.day, CTD.d.perDay) : CTD.day; }
function ctView(v) { if (v === CTD.view || !CTD.d) return; CTD.view = v; if (v === 'week') CTD.pick = ctFreeDay(); else if (ctmWeek(CTD.day, CTD.d).indexOf(ctHome()) >= 0) CTD.day = ctHome(); ctRender(); }
function ctSlide(dir) { const b = _ctId('ctBody'); b.classList.remove('from-l', 'from-r'); if (dir) { void b.offsetWidth; b.classList.add(dir > 0 ? 'from-r' : 'from-l'); } }
async function ctStep(st) {
  const dir = st === 'next' ? 1 : st === 'prev' ? -1 : 0, was = CTD.day;
  CTD.day = !dir ? ctHome() : CTD.view === 'week' ? ctmStep(ctmAdd(ctmMonday(CTD.day), 7 * dir), 1, CTD.d, true) : ctmStep(CTD.day, dir, CTD.d);
  if (dir === 1 && CTD.day > ctmAdd(CTD.d.last, CTD.own ? 0 : 7)) CTD.day = was;
  CTD.pick = ctFreeDay();
  ctSlide(CTD.day === was ? 0 : dir); ctRender();
  if (CTD.d.from && ctmMonday(CTD.day) < CTD.d.from) ctRead();
}
function ctRep(name) {
  CTD.rep = name; CTD.long = false;
  try { history.replaceState(null, '', 'clients-today.html' + (name ? '?user=' + encodeURIComponent(name) : '')); } catch (e) {}
  ctRender();
}
function ctClick(e) {
  if (CTD.drag && CTD.drag.moved) return;
  const t = (s) => e.target.closest(s);
  let b;
  if (t('a')) return;
  if (t('[data-all]')) return ctRep('');
  if ((b = t('[data-rep]'))) return ctRep(b.getAttribute('data-rep'));
  if ((b = t('[data-repw]'))) return ctRep(b.getAttribute('data-repw'));
  if (t('[data-long]')) { CTD.long = !CTD.long; return ctRender(); }
  if (t('[data-week]')) return ctView('week');
  if ((b = t('[data-pick]'))) { CTD.pick = b.getAttribute('data-pick'); const f = b.closest('.ct-days') ? '.ct-days' : '.ct-cols'; ctRender(); const n = document.querySelector(f + ' [data-pick="' + CTD.pick + '"]'); if (n) n.focus({ preventScroll: true }); return; }
  if ((b = t('[data-fill]'))) return ctFillWeek();
  if ((b = t('[data-addsug]'))) { const x = (CTD.sug || []).find(z => z.key === b.closest('[data-key]').getAttribute('data-key')); if (x) ctAddSug(x, ''); return; }
  if ((b = t('[data-card]'))) { const r = ctRow(b.getAttribute('data-card')); if (r) ctCardSheet(r, b); return; }
  const li = t('[data-no]'), r = li && ctRow(li.getAttribute('data-no'));
  if (!r) return;
  if (t('[data-up]')) return ctUpdateSheet(r, t('[data-up]'));
  if (t('[data-more]')) return ctCardSheet(r, t('[data-more]'));
  if (t('[data-undo]')) return ctUndoLog(r);
}

/* a card or a suggestion dragged to a day: it stays under the pointer from where it was grabbed; the day it may go to
   lights; let go anywhere else and it flies back. A finger scrolls instead: Add, and the card's Move to, do the same. */
function ctDragStart(e) {
  if (!CTD.own || e.button !== 0 || e.pointerType === 'touch' || CTD.view !== 'week' || e.target.closest('[data-addsug]')) return;
  const el = e.target.closest('.ct-card.drag, .ct-sug');
  if (!el || (window.matchMedia && window.matchMedia('(max-width: 640px)').matches)) return;
  const r = el.getBoundingClientRect(), key = el.getAttribute('data-key');
  CTD.drag = { el, row: key ? null : ctRow(el.getAttribute('data-card')), sug: key ? CTD.sug.find(x => x.key === key) : null, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, rect: r, moved: false, ghost: null, over: null };
  document.addEventListener('pointermove', ctDragMove); document.addEventListener('pointerup', ctDragEnd);
  document.addEventListener('pointercancel', ctDragCancel); document.addEventListener('keydown', ctDragKey);
}
function ctDragMove(e) {
  const d = CTD.drag; if (!d) return;
  if (!d.moved) {
    if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 8) return;
    d.moved = true;
    d.ghost = d.el.cloneNode(true); d.ghost.classList.add('ct-ghost'); d.ghost.removeAttribute('data-card'); d.ghost.setAttribute('aria-hidden', 'true'); d.ghost.style.width = d.rect.width + 'px';
    document.body.appendChild(d.ghost); d.el.classList.add('lifted'); document.body.classList.add('ct-dragging');
  }
  d.ghost.style.transform = 'translate(' + (e.clientX - d.dx) + 'px,' + (e.clientY - d.dy) + 'px)';
  const cols = document.querySelectorAll('#ctBody .ct-col'); let over = null;
  for (let i = 0; i < cols.length; i++) { const r = cols[i].getBoundingClientRect(); if (e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom) over = cols[i]; }
  if (d.over && d.over !== over) d.over.classList.remove('drop-ok', 'drop-no');
  d.over = over;
  if (over) over.classList.add(ctDropBad(d, over.getAttribute('data-day')) ? 'drop-no' : 'drop-ok');
}
function ctDropBad(d, day) { return !ctDayOpen(day) ? 'That day cannot be planned.' : ctmCount(CTD.rows, day) >= CTD.d.maxDay ? 'That day already has ' + CTD.d.maxDay + ' clients.' : ''; }
function ctDragOff() { document.removeEventListener('pointermove', ctDragMove); document.removeEventListener('pointerup', ctDragEnd); document.removeEventListener('pointercancel', ctDragCancel); document.removeEventListener('keydown', ctDragKey); document.body.classList.remove('ct-dragging'); }
function ctDragBack(d) {
  if (d.over) d.over.classList.remove('drop-ok', 'drop-no');
  if (!d.ghost) return;
  d.ghost.classList.add('back'); d.ghost.style.transform = 'translate(' + d.rect.left + 'px,' + d.rect.top + 'px)';
  const done = () => { d.ghost.remove(); d.el.classList.remove('lifted'); };
  d.ghost.addEventListener('transitionend', done, { once: true }); setTimeout(done, 450);
}
function ctDragEnd() {
  const d = CTD.drag; ctDragOff();
  if (!d) return;
  if (!d.moved) { CTD.drag = null; return; }
  setTimeout(() => { CTD.drag = null; }, 0);   // the click that follows a drag is not a tap
  const day = d.over && d.over.getAttribute('data-day'), why = day ? ctDropBad(d, day) : 'none';
  if (why || (d.row && d.row.planned === day)) { if (day && why) _ctToast(why, 'warn'); return ctDragBack(d); }
  d.ghost.remove();
  if (d.sug) ctAddSug(d.sug, day); else ctMove(d.row, day, '');
}
function ctDragCancel() { const d = CTD.drag; ctDragOff(); if (d && d.moved) ctDragBack(d); CTD.drag = null; }
function ctDragKey(e) { if (e.key === 'Escape') ctDragCancel(); }

/* ── saving ────────────────────────────────────────────────────────────────────────────────── */

/** Saves run one after another, so an Undo always follows what it undoes. */
function ctPost(action, params) {
  CTD.rev++; CTD.saving++; ctSync();
  const run = CTD.chain.then(() => postFlow(action, params).catch(_ctFail)).then(r => { CTD.saving--; CTD.rev++; if (r && r.success) setTimeout(ctStore, 0); ctSync(); return r || _ctFail(''); });
  CTD.chain = run.then(() => {}, () => {});
  return run;
}
/** Add clients at once on the page, then save them together. items: [{key, clientNo, company, …, date, purpose, source}]. */
async function ctAddMany(items, said) {
  const rows = items.map(x => ({ no: 'tmp' + (++CTD.tmp), key: x.key, clientNo: x.clientNo || '', company: x.company, label: x.label || '', inBook: x.inBook, planned: x.date, purpose: x.purpose, purposeNote: x.purposeNote || '', reason: x.reason || '',
    amount: x.amount || 0, quotes: x.quotes || [], source: x.source, time: x.time || '', status: 'Open', doneOn: '', tries: 0, statusNote: '', owner: CTD.s.name, pending: true, ref: _ctRef() }));
  const taken = {}; items.forEach(x => { taken[x.key] = 1; });
  const gone = (CTD.sug || []).filter(x => taken[x.key]);
  CTD.sug = CTD.sug && CTD.sug.filter(x => !taken[x.key]);
  CTD.rows = CTD.rows.concat(rows); ctRender();
  let saved = null; const put = new Promise(ok => { saved = ok; });
  _ctSnack(said, async () => {
    const nos = await put; if (!nos.length) return;
    const back = {}; CTD.rows.forEach(r => { if (nos.indexOf(r.no) >= 0) back[r.key] = 1; });
    CTD.rows = CTD.rows.filter(r => nos.indexOf(r.no) < 0); if (CTD.sug) CTD.sug = gone.filter(x => back[x.key]).concat(CTD.sug); ctRender();
    const r = await ctPost('saveClientDay', { entries: JSON.stringify(nos.map(no => ({ op: 'drop', no }))) });
    if (!r.success) _ctToast(r.message, 'error');
    if (!r.success || r.saved < nos.length) ctRead();
  });
  const r = await ctPost('saveClientDay', { entries: JSON.stringify(rows.map(x => ({ op: 'add', clientNo: x.clientNo, company: x.company, date: x.planned, purpose: x.purpose, purposeNote: x.purposeNote, reason: x.reason, amount: x.amount, quotes: x.quotes, source: x.source, time: x.time, clientRef: x.ref }))) });
  const res = (r.results || []), nos = [];
  CTD.rows = CTD.rows.filter(x => rows.indexOf(x) < 0);
  rows.forEach((x, i) => { const a = res[i]; if (a && a.ok) { if (a.row) ctPut(a.row); nos.push(a.no); } else if (CTD.sug) { const g = gone.find(z => z.key === x.key); if (g && !(a && a.already)) CTD.sug.unshift(g); } });
  if (nos.length < rows.length) _ctToast(r.message || 'Not saved.', 'error');
  if (res.some(a => a && a.duplicate)) ctRead();
  saved(nos); ctRender();
}
function ctFromSug(x, date) { return Object.assign({}, x, { date, source: 'Suggested' }); }
function ctAddSug(x, day) {
  const open = ctmWeek(CTD.day, CTD.d).filter(ctDayOpen);
  if (!open.length) return;
  const to = day || ctmPlace(open, CTD.rows, x.due && x.due > CTD.pick && open.indexOf(x.due) >= 0 ? x.due : CTD.pick, CTD.d.perDay);
  ctAddMany([ctFromSug(x, to)], x.company + ' added to ' + _ctIn(to) + '.');
}
function ctFillWeek() {
  const open = ctmWeek(CTD.day, CTD.d).filter(ctDayOpen), f = ctmFill(open, CTD.rows, CTD.sug || [], CTD.d.perDay).slice(0, 60);
  if (f.length) ctAddMany(f.map(x => ctFromSug(x.suggestion, x.date)), _ctPlural(f.length, 'client') + ' added to your week.');
}
async function ctEntry(entry) {
  const r = await ctPost('saveClientDay', { entries: JSON.stringify([entry]) }), a = (r.results || [])[0] || {};
  if (!r.success) return { ok: false, message: r.message, needsReason: r.needsReason };
  if (a.row) ctPut(a.row);
  return { ok: true, row: a.row };
}
async function ctMove(r, day, reason) {
  const from = r.planned, due = from <= CTD.today;
  if (!due) { r.planned = day; ctRender(); }
  const a = await ctEntry({ op: 'move', no: r.no, date: day, reason });
  if (!a.ok) { r.planned = from; ctRender(); _ctToast(a.message, 'error'); return a; }
  if (due) await ctRead();
  ctRender();
  _ctSnack(r.company + ' moved to ' + _ctIn(day) + '.', () => ctBack(r.no));
  return a;
}
async function ctBack(no) {
  const a = await ctEntry({ op: 'back', no });
  if (!a.ok) _ctToast(a.message, 'error');
  await ctRead(); ctRender();
}
async function ctUndoLog(r) {
  const a = await ctPost('undoClientDay', { no: r.no });
  if (!a.success) return _ctToast(a.message, 'error');
  if (a.removed) CTD.rows = CTD.rows.filter(x => x.no !== a.removed);
  ctPut(a.row); ctRender(); _ctToast(a.message, 'ok');
}

/* ── the sheets ────────────────────────────────────────────────────────────────────────────── */

function _ctRadios(name, list, on) { return '<div class="shd-chips" data-g="' + name + '">' + list.map(x => '<label class="shd-cchip"><input type="radio" name="' + name + '" value="' + _ctE(x[0]) + '"' + (x[0] === on ? ' checked' : '') + '><span>' + _ctE(x[1]) + '</span></label>').join('') + '</div>'; }
function _ctPicked(form, name) { const x = form.querySelector('input[name="' + name + '"]:checked'); return x ? x.value : ''; }
function _ctSay(form, text, bad) { const m = form.querySelector('.shd-msg'); m.textContent = text; m.className = 'shd-msg' + (bad ? ' bad' : ''); }
function _ctDays(name, on, after) {
  const first = after ? ctmAdd(after, 1) : CTD.d.first, last = CTD.d.last, out = [];
  for (let d = first; d <= last; d = ctmAdd(d, 1)) if (ctmWorkday(d, CTD.d)) out.push([d, d === CTD.today ? 'Today' : ctmDow(d) + ' ' + ctmShort(d)]);
  return _ctRadios(name, out, on);
}

/** What happened with a client: how, the outcome, a note, the next date, the quotations it was about. */
function ctUpdateSheet(r, back) {
  const c = r.contact || {}, ref = _ctRef(), qs = CTD.quotesBy[r.key] || r.quotes.map(no => ({ no })), v = r.visit && r.visit.status !== 'Cancelled' ? r.visit : null, noun = v ? ctmVisitNoun(v.kind) : '',
    via0 = v ? (noun === 'visit' ? 'Visit' : 'Online') : c.phone || !c.email ? 'Call' : 'Email', book = ctLinks() && !!r.clientNo, dates = ctmNextDates(CTD.today, CTD.d);
  const box = shdSheet('<form class="shd-form ct-form" novalidate><h3 id="shdSheetTitle">' + _ctE(r.company) + '</h3><p class="shd-sub">' + _ctE(_ctWhy(r)) + '</p>' +
    (v && noun === 'visit' && v.status !== 'Approved' && v.status !== 'Done' ? '<p class="ct-hint">On the calendar this visit is not approved yet, so it stays open there: ' + _ctE(v.status === 'Pending Director' ? 'it waits for the director.' : 'mark that the client confirmed it, and the director approves it.') + '</p>' : '') +
    '<fieldset class="shd-field"' + (v ? ' hidden' : '') + '><legend>How</legend>' + _ctRadios('via', CTM_VIAS.map(x => [x, x === 'Online' ? 'Online meeting' : x]), via0) + '</fieldset>' +
    '<fieldset class="shd-field"><legend>What happened</legend><div data-outs>' + _ctRadios('outcome', ctmOutcomes(via0), '') + '</div></fieldset>' +
    '<fieldset class="shd-field" data-next><legend>Reach out again <span class="ct-opt" data-opt>(optional)</span></legend><div class="ct-next">' + _ctRadios('quick', dates.map(d => [d.date, d.label === d.sub.split(' ')[0] ? d.sub : d.label + ', ' + d.sub]), '') +
      '<input type="date" class="shd-in" name="nextDate" aria-label="Another date" min="' + _ctE(ctmAdd(CTD.today, 1)) + '"></div></fieldset>' +
    (book ? '<fieldset class="shd-field" data-book hidden><legend>What was booked</legend>' + _ctRadios('bkind', CTM_VISITS.map(x => [x, x]), ctmIsVisit(r.purpose) ? r.purpose : '') + '<div class="shd-grid2"><label>Day<input type="date" class="shd-in" name="bdate" min="' + _ctE(CTD.today) + '"></label><label>Time (optional)<input type="time" class="shd-in" name="btime"></label></div>' +
      '<p class="ct-hint">It goes on the calendar as planned, and on your list when its day comes.</p></fieldset>' : '') +
    '<div class="shd-grid2"><label>With<input type="text" class="shd-in" name="person" maxlength="120" autocomplete="off" value="' + _ctE(c.name || '') + '"></label><label>Note<input type="text" class="shd-in" name="note" maxlength="190" autocomplete="off"></label></div>' +
    (qs.length ? '<fieldset class="shd-field" data-quotes><legend>' + (qs.length === 1 ? 'Open quotation' : 'Open quotations') + '</legend><div class="ct-qs">' + qs.map(q => '<label class="ct-q"><input type="checkbox" name="q" value="' + _ctE(q.no) + '" checked><span>' + _ctE(q.no) +
      '<small>' + _ctE([ctmMoney(q.amount), q.sent ? 'sent ' + ctmShort(q.sent) : ''].filter(Boolean).join(' · ')) + '</small></span></label>').join('') + '</div><label>Where ' + (qs.length === 1 ? 'it stands' : 'they stand') + '<select class="shd-in" name="stands">' +
      (CTD.d.followUpStatuses || []).filter(x => x !== 'Other').map(x => '<option>' + _ctE(x) + '</option>').join('') + '</select></label></fieldset>' : '') +
    '<p class="shd-msg" role="status"></p><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-primary primary">Save</button></div></form>', back);
  const form = box.querySelector('form'), stands = form.querySelector('[name="stands"]'); let chose = false;
  const sync = () => {
    const o = _ctPicked(form, 'outcome'), none = o === 'No answer', nx = form.querySelector('[data-next]'), qf = form.querySelector('[data-quotes]'), bf = form.querySelector('[data-book]'), bk = !!bf && o === 'Booked';
    nx.hidden = none || bk; if (bf) bf.hidden = !bk; if (qf) qf.hidden = none;
    form.querySelector('[data-opt]').hidden = ctmNeedsDate(o);
    if (stands && !chose) stands.value = o === 'Call back' ? 'Will call back' : o === 'Asked for a quotation' ? 'Asked for a revised offer' : o === 'Reached' || o === 'Booked' ? 'Client is evaluating' : 'Waiting for reply';
    _ctSay(form, none ? 'It stays on your list, and moves to the next day if there is no answer today.' : '', false);
  };
  form.addEventListener('change', (e) => {
    const n = e.target.name;
    if (n === 'via') { const was = _ctPicked(form, 'outcome'); form.querySelector('[data-outs]').innerHTML = _ctRadios('outcome', ctmOutcomes(e.target.value), was); }
    if (n === 'quick') form.querySelector('[name="nextDate"]').value = e.target.value;
    if (n === 'nextDate') form.querySelectorAll('[name="quick"]').forEach(x => { x.checked = x.value === e.target.value; });
    if (n === 'stands') chose = true;
    sync();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = ctmLogParams({ no: r.no, via: _ctPicked(form, 'via'), outcome: _ctPicked(form, 'outcome'), person: form.querySelector('[name="person"]').value, note: form.querySelector('[name="note"]').value, nextDate: form.querySelector('[name="nextDate"]').value,
      quotes: Array.prototype.map.call(form.querySelectorAll('[name="q"]:checked'), x => x.value), followUpStatus: stands ? stands.value : '', clientRef: ref,
      booked: book && { kind: _ctPicked(form, 'bkind'), date: form.querySelector('[name="bdate"]').value, time: form.querySelector('[name="btime"]').value } }, CTD.today);
    if (p.error) return _ctSay(form, p.error, true);
    const btn = form.querySelector('[type="submit"]'); btn.disabled = true; _ctSay(form, 'Saving…', false);
    const a = await ctPost('logClientDay', p.params);
    btn.disabled = false;
    if (!a.success) return _ctSay(form, a.message || 'Not saved.', true);
    shdClose();
    ctPut(a.row); if (a.next) ctPut(a.next);
    CTD.fresh = a.row.status === 'Done' ? a.row.no : ''; ctRender();
    const nextUp = document.querySelector('#ctBody [data-up]'); if (nextUp && CTD.view === 'day') nextUp.focus({ preventScroll: true });
    _ctSnack(a.message, () => ctUndoLog(a.row));
  });
  const on = form.querySelector(v ? '[name="outcome"]' : '[name="via"]:checked'); if (on) setTimeout(() => on.focus({ preventScroll: true }), 0);
  return box;
}
/** One client's sheet: what it is for, its contact, and (the rep) move it, take it off or change the purpose. */
function ctCardSheet(r, back) {
  if (r.pending) return _ctToast('Still saving ' + r.company + '…', 'info');
  const can = CTD.own && r.status === 'Open', due = r.planned <= CTD.today, c = r.contact || {}, set = ctmVisitSet(r), ask = due || set, early = r.visit && r.visit.date > CTD.today;
  const box = shdSheet('<h3 id="shdSheetTitle">' + _ctE(r.company) + '</h3><p class="shd-sub">' + _ctE(r.status === 'Open' ? 'Planned for ' + _ctIn(r.planned) : r.status === 'Done' ? 'Updated ' + _ctIn(r.doneOn) : r.status) + '</p><dl class="shd-facts">' +
    shdFact('Purpose', ctmPurpose(r)) + shdFact('Why now', r.reason) + shdFact('Quotations', r.quotes.join(', ')) + shdFact('Contact', [c.name, c.position, c.phone, c.email].filter(Boolean).join(', ')) + shdFact('What happened', r.outcome ? ctmWhat(r) : '') +
    shdFact('Next date', r.nextDate ? ctmDayLabel(r.nextDate, CTD.today) : '') + shdFact('Tried', r.tries ? _ctPlural(r.tries, 'time') + ', last on ' + ctmShort(r.lastTry) : '') + shdFact('Reason', r.statusNote) + (r.visit ? '<div class="shd-fact"><dt>Calendar</dt><dd>' + _ctVisit(r) + '</dd></div>' : '') + '</dl>' +
    (can ? '<form class="shd-form ct-form" novalidate><fieldset class="shd-field"><legend>Change</legend>' + _ctRadios('op', [['move', 'Move to another day'], ['purpose', 'Change the purpose'], ['off', 'Take off the list']], '') + '</fieldset><div data-op></div><p class="shd-msg" role="status"></p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button><button type="submit" class="btn btn-secondary" hidden>Save</button>' + (ctBefore() || early ? '' : '<button type="button" class="btn btn-primary primary" data-upd>Update</button>') + '</div></form>'
      : '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Close</button></div>'), back);
  const form = box.querySelector('form'); if (!form) return;
  const u = form.querySelector('[data-upd]'); if (u) u.addEventListener('click', () => ctUpdateSheet(r, back));
  form.addEventListener('change', (e) => {
    if (e.target.name === 'op') {
      const op = e.target.value, why = ask ? (set ? '<p class="ct-hint">The client confirmed this ' + ctmVisitNoun(r.visit.kind) + '. ' + (op === 'move' ? 'On the new day it is planned again, until they confirm it.' : 'It is cancelled on the calendar too.') + '</p>' : '') + '<label>Why<input type="text" class="shd-in" name="reason" maxlength="190" autocomplete="off" placeholder="Management sees this"></label>' : '';
      form.querySelector('[data-op]').innerHTML = op === 'move' ? '<fieldset class="shd-field"><legend>To</legend>' + _ctDays('date', '', due ? CTD.today : '') + '</fieldset>' + why : op === 'off' ? why : ctPurposeHtml(r.purpose, r.purposeNote, !!r.clientNo, r.visit ? r.visit.time : '');
      const s = form.querySelector('[type="submit"]'); s.hidden = false; s.textContent = op === 'move' ? 'Move' : op === 'off' ? 'Take off' : 'Save'; if (u) u.hidden = true;
    }
    ctPurposeSync(form); _ctSay(form, '', false);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const op = _ctPicked(form, 'op'), re = form.querySelector('[name="reason"]'), reason = re ? re.value.trim() : '', date = _ctPicked(form, 'date');
    if (op === 'move' && !date) return _ctSay(form, 'Choose the day.', true);
    if (op !== 'purpose' && ask && reason.length < 3) { _ctSay(form, 'Say why, so management can see it.', true); re.focus(); return; }
    if (op === 'move') { shdClose(); return void ctMove(r, date, reason); }
    const pn = form.querySelector('[name="purposeNote"]'), tm = form.querySelector('[name="time"]');
    _ctSay(form, 'Saving…', false);
    const a = await ctEntry(op === 'off' ? { op, no: r.no, reason } : { op, no: r.no, purpose: _ctPicked(form, 'purpose'), purposeNote: pn ? pn.value.trim() : '', time: tm ? tm.value : '' });
    if (!a.ok) return _ctSay(form, a.message, true);
    shdClose(); ctRender();
    if (op === 'off') _ctSnack(r.company + ' taken off the list.', () => ctBack(r.no)); else _ctToast('Purpose changed.', 'ok');
  });
}
function ctPurposeHtml(on, note, visits, time) {   // visits: the client can go on the calendar
  visits = visits !== false && ctLinks();
  return '<fieldset class="shd-field"><legend>Purpose</legend>' + _ctRadios('purpose', CTM_PURPOSES.filter(x => visits || !ctmIsVisit(x)).map(x => [x, x]), on) + '</fieldset>' +
    (visits ? '<div data-vt hidden><label>Time (optional)<input type="time" class="shd-in" name="time" value="' + _ctE(time || '') + '"></label><p class="ct-hint">It goes on the calendar as planned.</p></div>' : '') + '<label data-pn><span>What for</span><input type="text" class="shd-in" name="purposeNote" maxlength="190" autocomplete="off" value="' + _ctE(note || '') + '"></label>';
}
function ctPurposeSync(form) { const pn = form.querySelector('[data-pn]'); if (pn) pn.querySelector('span').textContent = _ctPicked(form, 'purpose') === 'Other' ? 'What for' : 'Details (optional)'; const vt = form.querySelector('[data-vt]'); if (vt) vt.hidden = !ctmIsVisit(_ctPicked(form, 'purpose')); }
/** Add any client of the rep's Client Book: type a few letters, choose, a purpose, a day. */
function ctAddSheet(back, day) {
  const first = day || (CTD.view === 'week' && ctDayOpen(CTD.pick) ? CTD.pick : ctHome()); let chosen = null;
  const box = shdSheet('<form class="shd-form ct-form" novalidate><h3 id="shdSheetTitle">Add a client</h3><label>Client<input type="search" class="shd-in" name="q" autocomplete="off" placeholder="Search your Client Book"></label><div class="ct-find" role="listbox" aria-label="Clients"></div>' +
    ctPurposeHtml('Reconnect', '') + '<fieldset class="shd-field"><legend>Day</legend>' + _ctDays('date', first) + '</fieldset><p class="shd-msg" role="status"></p>' +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-primary primary">Add</button></div></form>', back);
  const form = box.querySelector('form'), q = form.querySelector('[name="q"]'), find = form.querySelector('.ct-find');
  const draw = () => {
    const t = q.value.trim().toLowerCase(), on = {}; CTD.rows.forEach(r => { if (r.status === 'Open' && !r.left && !r.visit) on[r.key] = r.planned; });
    const l = (CTD.d.book || []).filter(c => !t || c.company.toLowerCase().indexOf(t) >= 0), sug = {}; (CTD.sug || []).forEach((x, i) => { sug[x.clientNo] = i + 1; });
    if (!t) l.sort((a, b) => (sug[a.clientNo] || 999) - (sug[b.clientNo] || 999));
    find.innerHTML = chosen ? '' : l.slice(0, 6).map(c => '<button type="button" role="option" aria-selected="false" data-c="' + _ctE(c.clientNo) + '"' + (on[c.clientNo] && !ctLinks() ? ' disabled' : '') + '><b>' + _ctE(c.company) + '</b><span>' + _ctE(on[c.clientNo] ? 'On your list, ' + ctmDayLabel(on[c.clientNo], CTD.today) : c.label) + '</span></button>').join('') ||
      '<p class="ct-none">No client by that name. Add it in your <a href="director-client-book.html?new=1">Client Book</a> first.</p>';
  };
  q.addEventListener('input', () => { chosen = null; draw(); });
  find.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b || b.disabled) return;
    chosen = CTD.d.book.find(c => c.clientNo === b.getAttribute('data-c')); q.value = chosen.company;
    const s = (CTD.sug || []).find(x => x.clientNo === chosen.clientNo), pick = s && form.querySelector('[name="purpose"][value="' + s.purpose + '"]'); if (pick) pick.checked = true;
    ctPurposeSync(form); draw(); _ctSay(form, '', false);
  });
  form.addEventListener('change', () => ctPurposeSync(form));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const purpose = _ctPicked(form, 'purpose'), note = form.querySelector('[name="purposeNote"]').value.trim(), date = _ctPicked(form, 'date');
    if (!chosen) { _ctSay(form, 'Choose a client from the list.', true); q.focus(); return; }
    if (purpose === 'Other' && note.length < 3) return _ctSay(form, 'Say what the purpose is.', true);
    if (!date) return _ctSay(form, 'Choose the day.', true);
    const had = CTD.rows.find(r => r.key === chosen.clientNo && r.status === 'Open' && !r.left && (ctmIsVisit(purpose) ? r.visit && r.visit.date === date : !r.visit));
    if (had) return _ctSay(form, chosen.company + ' is on your list already, ' + _ctIn(had.planned) + '.', true);
    const tm = form.querySelector('[name="time"]'), both = (d) => d === date || (d <= CTD.today && date <= CTD.today),
      host = ctmIsVisit(purpose) && CTD.rows.find(r => r.key === chosen.clientNo && r.status === 'Open' && !r.left && !r.visit && !r.pending && both(r.planned));
    if (host) {   // on that day already for something else: one row, and the visit is what it is for
      _ctSay(form, 'Saving…', false);
      const a = await ctEntry({ op: 'purpose', no: host.no, purpose, purposeNote: note, time: tm ? tm.value : '' });
      if (!a.ok) return _ctSay(form, a.message, true);
      shdClose(); ctRender(); return _ctToast(chosen.company + ' was on that day already. It is now for the ' + purpose.toLowerCase() + ', and on the calendar.', 'ok');
    }
    const s = (CTD.sug || []).find(x => x.clientNo === chosen.clientNo);
    shdClose();
    ctAddMany([Object.assign({ key: chosen.clientNo, inBook: true }, chosen, s || {}, { date, purpose, purposeNote: note, time: tm && ctmIsVisit(purpose) ? tm.value : '', source: 'Rep' })], chosen.company + ' added to ' + _ctIn(date) + (ctmIsVisit(purpose) ? ', and to the calendar.' : '.'));
  });
  ctPurposeSync(form); draw();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { CTD, ctRender };
