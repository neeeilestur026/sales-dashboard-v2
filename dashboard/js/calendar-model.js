/* calendar-model.js — A434 · the calendar (calendar.html). Pure: no DOM, no reads. Tested by tests/flow/calendar-model.js.
 *
 * Neil, 21 Dec 2026: one calendar for next year with plant visits, office visits, online presentations and client
 * shutdowns, seen by sales, admin, HR, management and the director; a rep plans a monthly or weekly itinerary and turns an
 * entry from planned to actual once the client confirms. FlowAPI 212 getCalendar gives:
 *   visits:    { no, date, time, user, clientNo, company, kind, location, address, people: [{id, name, position}], someoneElse,
 *                purpose, status, state: planned | sentback | actual | done, note, result, doneAt, confirmedAt, updatedAt, mine }
 *   shutdowns: the A391 shape (shutdownNo, company, site, start, end, status, offer, canEdit, mine, …)
 * The shutdown month bars come from js/shutdown-calendar-model.js (shdmMonthGrid), loaded before this file. */

const CAL_KINDS = ['Plant visit', 'Office visit', 'Online presentation'];
const CAL_TYPES = [['plant', 'Plant visits'], ['office', 'Office visits'], ['online', 'Online presentations'], ['shutdown', 'Shutdowns']];
const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CAL_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CAL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CAL_CHIPS = 3;   // visits shown in a month day before "+N more"
const CAL_PAD = 7;     // a year is read with a week either side, for the month grid's spill

const _calShdm = typeof shdmMonthGrid === 'function' ? null : (typeof require === 'function' ? require('./shutdown-calendar-model.js') : null);
function _calGrid(ym, items, o) { return (typeof shdmMonthGrid === 'function' ? shdmMonthGrid : _calShdm.shdmMonthGrid)(ym, items, o); }
function _calRange(s, e, t) { return (typeof shdmRangeLabel === 'function' ? shdmRangeLabel : _calShdm.shdmRangeLabel)(s, e, t); }

function _calS(v) { return String(v == null ? '' : v).trim(); }
function _calUtc(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }
function calIsDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(_calS(d)) && !isNaN(_calUtc(_calS(d))); }
function calAdd(d, n) { return new Date(_calUtc(d) + n * 86400000).toISOString().slice(0, 10); }
function calDiff(a, b) { return Math.round((_calUtc(b) - _calUtc(a)) / 86400000); }
function calMonday(d) { return calAdd(d, -((new Date(_calUtc(d)).getUTCDay() + 6) % 7)); }
function calDow(d) { return new Date(_calUtc(d)).getUTCDay(); }
function calStepMonth(ym, n) { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); }

/* ── words ─────────────────────────────────────────────────────────────────────────────────── */

function calMonthLabel(ym) { return CAL_MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); }
/** "Today", "Tomorrow", "Yesterday", else "Tue 2 Mar" (with the year when it is not today's). */
function calDayLabel(d, today) {
  if (!calIsDate(d)) return _calS(d);
  if (today) { const n = calDiff(today, d); if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday'; }
  return CAL_DOW[calDow(d)] + ' ' + (+d.slice(8, 10)) + ' ' + CAL_MON[+d.slice(5, 7) - 1] + (today && d.slice(0, 4) !== today.slice(0, 4) ? ' ' + d.slice(0, 4) : '');
}
/** "Tuesday 2 March 2027" — for spoken labels and sheet titles. */
function calLongDay(d) { return calIsDate(d) ? CAL_DAYS[calDow(d)] + ' ' + (+d.slice(8, 10)) + ' ' + CAL_MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4) : _calS(d); }
/** "1 – 7 Mar 2027", "29 Mar – 4 Apr 2027", "28 Dec 2026 – 3 Jan 2027". */
function calWeekLabel(monday) {
  const sun = calAdd(monday, 6), a = +monday.slice(8, 10), b = +sun.slice(8, 10), ma = CAL_MON[+monday.slice(5, 7) - 1], mb = CAL_MON[+sun.slice(5, 7) - 1];
  if (monday.slice(0, 4) !== sun.slice(0, 4)) return a + ' ' + ma + ' ' + monday.slice(0, 4) + ' – ' + b + ' ' + mb + ' ' + sun.slice(0, 4);
  return (ma === mb ? a : a + ' ' + ma) + ' – ' + b + ' ' + mb + ' ' + sun.slice(0, 4);
}
/** "9:30 AM" from "09:30"; '' when there is no time. */
function calClock(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(_calS(t));
  if (!m) return '';
  const h = +m[1];
  return (h % 12 || 12) + ':' + m[2] + (h < 12 ? ' AM' : ' PM');
}
/** The first name, for a chip ("Gerald"). */
function calFirst(name) { return _calS(name).split(/\s+/)[0] || ''; }

/* ── a visit, read ─────────────────────────────────────────────────────────────────────────── */

/** plant | office | online — from the kind, or (rows before A434) from the place. */
function calKey(v) {
  const k = _calS(v && v.kind).toLowerCase(), loc = _calS(v && v.location).toLowerCase();
  if (k.indexOf('online') === 0 || loc === 'online') return 'online';
  if (k.indexOf('plant') === 0) return 'plant';
  if (k.indexOf('office') === 0) return 'office';
  return loc === 'plant' ? 'plant' : 'office';
}
function calKind(v) { return { plant: 'Plant visit', office: 'Office visit', online: 'Online presentation' }[calKey(v)]; }
/** planned | sentback | actual | done — what the server says, else from the status. */
function calState(v) {
  const st = _calS(v && v.state);
  if (st) return st;
  const s = _calS(v && v.status);
  return s === 'Done' ? 'done' : s === 'Rejected' ? 'sentback' : (s === 'Pending Director' || s === 'Approved' || s === 'Confirmed') ? 'actual' : 'planned';
}
/** The words of a visit's state: { text, tone, more } — more says what happens next. */
function calStatus(v) {
  const s = _calS(v && v.status), st = calState(v);
  if (st === 'done') return { text: 'Done', tone: 'done', more: _calS(v.result) };
  if (st === 'sentback') return { text: 'Sent back', tone: 'bad', more: _calS(v.note) ? 'The director: ' + _calS(v.note) : 'The director sent it back.' };
  if (st === 'actual') {
    if (s === 'Pending Director') return { text: 'Actual', tone: 'actual', more: 'The client confirmed. With the director for approval.' };
    if (s === 'Approved') return { text: 'Actual', tone: 'actual', more: 'The client confirmed. Approved by the director.' };
    return { text: 'Actual', tone: 'actual', more: 'The client confirmed.' };
  }
  return { text: 'Planned', tone: 'planned', more: 'Not confirmed with the client yet.' };
}
/** Who is to be seen, in words. */
function calPeople(v) { return ((v && v.people) || []).map(c => _calS(c && c.name)).concat(_calS(v && v.someoneElse)).filter(Boolean).join(', '); }
/** A chip's full spoken label: "Planned plant visit, Northpoint Cement, Tuesday 2 March 2027, 9:30 AM, Gerald Lucena". */
function calSpoken(v) {
  const st = calStatus(v), kind = calKind(v).toLowerCase();
  return [st.text + ' ' + kind, _calS(v.company), calLongDay(v.date), calClock(v.time), _calS(v.user)].filter(Boolean).join(', ');
}
/** A plan as saveVisitPlan answers it (_vpOut) → the calendar's shape. */
function calFromPlan(p, me) {
  const x = p || {}, role = _calS(me && me.role).toLowerCase();
  const v = { no: _calS(x.visitPlanNo || x.no), date: _calS(x.date), time: _calS(x.time), user: _calS(x.user), clientNo: _calS(x.clientNo), company: _calS(x.company),
              kind: _calS(x.kind), location: _calS(x.location), address: _calS(x.address), people: (x.contacts || x.people || []).map(c => ({ id: _calS(c.id), name: _calS(c.name), position: _calS(c.position) })),
              someoneElse: _calS(x.someoneElse), purpose: _calS(x.purpose), status: _calS(x.status), note: _calS(x.status) === 'Rejected' ? _calS(x.decisionNote || x.note) : '',
              result: _calS(x.result), doneAt: _calS(x.doneAt), confirmedAt: _calS(x.clientConfirmedAt || x.confirmedAt), updatedAt: _calS(x.updatedAt),
              mine: role === 'sales' && _calS(x.user).toLowerCase() === _calS(me && me.name).toLowerCase() };
  v.kind = calKind(v);
  v.state = calState({ status: v.status });
  return v;
}

/* ── what each person may do (the server checks every one again) ──────────────────────────── */

function calCan(v, may, today) {
  const st = calState(v), s = _calS(v && v.status), mine = !!(v && v.mine), d = _calS(v && v.date), future = d >= today, m = may || {};
  return {
    move: mine && (st === 'planned' || st === 'sentback') && future,
    confirm: mine && (st === 'planned' || st === 'sentback') && future,
    change: mine && st === 'actual' && future,
    back: mine && st === 'actual',
    done: mine && (s === 'Approved' || s === 'Confirmed') && d <= today,
    remove: mine && (st === 'planned' || st === 'sentback'),
    cancel: st === 'actual' && (mine || !!m.decide),
    decide: !!m.decide && s === 'Pending Director'
  };
}

/* ── filters ───────────────────────────────────────────────────────────────────────────────── */

/** f = { types: {plant, office, online, shutdown} (a type left out or true = shown), show: all | planned | actual, rep, q }.
 *  The rep and Planned / Actual narrow the visits; shutdowns are the clients', so only the type and the search touch them. */
function calFilter(visits, shutdowns, f) {
  const x = f || {}, types = x.types || {}, on = (k) => types[k] !== false, q = _calS(x.q).toLowerCase(), rep = _calS(x.rep).toLowerCase(), show = x.show || 'all';
  const hit = (parts) => !q || parts.join(' ').toLowerCase().indexOf(q) >= 0;
  const vs = (visits || []).filter(v => {
    if (!v || !on(calKey(v))) return false;
    if (rep && _calS(v.user).toLowerCase() !== rep) return false;
    const st = calState(v);
    if (show === 'planned' && st !== 'planned' && st !== 'sentback') return false;
    if (show === 'actual' && st !== 'actual' && st !== 'done') return false;
    return hit([v.company, v.user, v.purpose, v.address, calKind(v), calPeople(v), v.no]);
  });
  const ss = on('shutdown') ? (shutdowns || []).filter(s => s && !s.archived && hit([s.company, s.site, s.scope, s.opportunity, s.followUpBy, s.createdBy, s.status, 'shutdown'])) : [];
  return { visits: vs, shutdowns: ss };
}
/** The count line for a period: "5 planned · 3 actual · 1 done · 2 shutdowns" (only what is there). */
function calCountLine(visits, shutdowns, from, to) {
  const c = { planned: 0, actual: 0, done: 0 };
  (visits || []).forEach(v => { if (v.date < from || v.date > to) return; const st = calState(v); c[st === 'sentback' ? 'planned' : st]++; });
  const sh = (shutdowns || []).filter(s => s && !s.archived && s.start <= to && (s.end || s.start) >= from).length;
  const parts = [];
  if (c.planned) parts.push(c.planned + ' planned');
  if (c.actual) parts.push(c.actual + ' actual');
  if (c.done) parts.push(c.done + ' done');
  if (sh) parts.push(sh + ' shutdown' + (sh === 1 ? '' : 's'));
  return parts.length ? parts.join(' · ') : 'Nothing on the calendar';
}
function _calByTime(a, b) { return (a.time || '99').localeCompare(b.time || '99') || _calS(a.user).localeCompare(_calS(b.user)) || _calS(a.company).localeCompare(_calS(b.company)); }
function _calOnDay(visits) { const m = {}; (visits || []).forEach(v => { (m[v.date] = m[v.date] || []).push(v); }); Object.keys(m).forEach(k => m[k].sort(_calByTime)); return m; }

/* ── the views ─────────────────────────────────────────────────────────────────────────────── */

/** Month: the weeks of shdmMonthGrid (shutdown bars in three lanes), each day with its visits (CAL_CHIPS shown, the rest
 *  counted). A day knows whether a rep may drop a planned entry on it (today to lastDay). */
function calMonth(ym, visits, shutdowns, o) {
  o = o || {};
  const today = o.today || '', last = o.lastDay || '', max = o.chips || CAL_CHIPS, by = _calOnDay(visits);
  const g = _calGrid(ym, shutdowns || [], { today });
  g.weeks.forEach(w => w.days.forEach(d => {
    const list = by[d.date] || [];
    d.visits = list.slice(0, max); d.hidden = Math.max(0, list.length - max); d.total = list.length;
    d.past = !!today && d.date < today; d.open = !!today && d.date >= today && (!last || d.date <= last);
  }));
  return g;
}
/** Week: seven days from Monday, each with every visit and the shutdowns on it. */
function calWeek(monday, visits, shutdowns, o) {
  o = o || {};
  const today = o.today || '', last = o.lastDay || '', by = _calOnDay(visits), days = [];
  for (let i = 0; i < 7; i++) {
    const d = calAdd(monday, i);
    days.push({ date: d, dow: CAL_DOW[calDow(d)], day: +d.slice(8, 10), today: d === today, past: !!today && d < today, open: !!today && d >= today && (!last || d <= last),
                visits: by[d] || [], shutdowns: (shutdowns || []).filter(s => s.start <= d && (s.end || s.start) >= d) });
  }
  return { monday, label: calWeekLabel(monday), days };
}
/** Year: twelve small months; a day says how many visits, which kinds, and whether a shutdown runs on it. */
function calYear(year, visits, shutdowns, o) {
  o = o || {};
  const today = o.today || '', by = _calOnDay(visits), months = [];
  for (let m = 1; m <= 12; m++) {
    const ym = year + '-' + String(m).padStart(2, '0'), first = ym + '-01', last = calAdd(calStepMonth(ym, 1) + '-01', -1), weeks = [];
    let planned = 0, actual = 0;
    for (let ws = calMonday(first); ws <= last; ws = calAdd(ws, 7)) {
      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = calAdd(ws, i), list = by[d] || [], inMonth = d.slice(0, 7) === ym;
        const kinds = []; list.forEach(v => { const k = calKey(v); if (kinds.indexOf(k) < 0) kinds.push(k); });
        if (inMonth) list.forEach(v => { const st = calState(v); if (st === 'planned' || st === 'sentback') planned++; else actual++; });
        days.push({ date: d, day: +d.slice(8, 10), inMonth, today: d === today, n: inMonth ? list.length : 0, kinds: inMonth ? kinds.sort() : [],
                    shut: inMonth && (shutdowns || []).some(s => s.start <= d && (s.end || s.start) >= d) });
      }
      weeks.push(days);
    }
    months.push({ ym, label: CAL_MONTHS[m - 1], weeks, planned, actual });
  }
  return { year: String(year), months };
}
/** List: what needs the rep (their own actual visits whose day has passed, not marked done), then from `from` on: today,
 *  the rest of this week, next week, then by month. A shutdown is listed on its first day (or on `from` if under way). */
function calList(visits, shutdowns, o) {
  o = o || {};
  const today = o.today || '', from = o.from || today, to = o.to || '9999-12-31', groups = [];
  const due = (visits || []).filter(v => v.mine && calCan(v, {}, today).done && v.date < today).sort((a, b) => a.date.localeCompare(b.date) || _calByTime(a, b));
  if (due.length) groups.push({ key: 'due', label: 'To mark done', days: [{ date: '', items: due.map(v => ({ visit: v })) }] });
  const items = [];
  (visits || []).forEach(v => { if (v.date >= from && v.date <= to) items.push({ date: v.date, time: v.time || '99', visit: v }); });
  (shutdowns || []).forEach(s => { const e = s.end || s.start; if (e >= from && s.start <= to) items.push({ date: s.start < from ? from : s.start, time: '00', shutdown: s }); });
  items.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || (a.visit ? _calByTime(a.visit, b.visit || {}) : 0));
  const sunday = today ? calAdd(calMonday(today), 6) : '', nextSunday = sunday ? calAdd(sunday, 7) : '';
  const bucket = (d) => d === today ? ['today', 'Today'] : d <= sunday ? ['week', 'This week'] : d <= nextSunday ? ['next', 'Next week'] : ['m' + d.slice(0, 7), calMonthLabel(d.slice(0, 7))];
  items.forEach(it => {
    const b = bucket(it.date);
    let g = groups[groups.length - 1];
    if (!g || g.key !== b[0]) { g = { key: b[0], label: b[1], days: [] }; groups.push(g); }
    let day = g.days[g.days.length - 1];
    if (!day || day.date !== it.date) { day = { date: it.date, label: calDayLabel(it.date, today), items: [] }; g.days.push(day); }
    day.items.push(it.visit ? { visit: it.visit } : { shutdown: it.shutdown, range: _calRange(it.shutdown.start, it.shutdown.end || it.shutdown.start, today) });
  });
  return groups;
}

/* ── moving about ──────────────────────────────────────────────────────────────────────────── */

/** The view's title: "March 2027", "1 – 7 Mar 2027", "2027", "From today". */
function calTitle(view, anchor) {
  if (view === 'year') return anchor.slice(0, 4);
  if (view === 'week') return calWeekLabel(calMonday(anchor));
  if (view === 'list') return 'Coming up';
  return calMonthLabel(anchor.slice(0, 7));
}
/** The anchor day one step on (n = 1) or back (n = -1). */
function calStep(view, anchor, n) {
  if (view === 'year') return (+anchor.slice(0, 4) + n) + anchor.slice(4, 7) + '-01';
  if (view === 'week') return calAdd(calMonday(anchor), 7 * n);
  return calStepMonth(anchor.slice(0, 7), n) + '-01';
}
/** The days a view shows, for its count line. */
function calSpan(view, anchor, today) {
  if (view === 'year') return { from: anchor.slice(0, 4) + '-01-01', to: anchor.slice(0, 4) + '-12-31' };
  if (view === 'week') { const m = calMonday(anchor); return { from: m, to: calAdd(m, 6) }; }
  if (view === 'list') return { from: today, to: calAdd(today, 400) };
  const ym = anchor.slice(0, 7);
  return { from: ym + '-01', to: calAdd(calStepMonth(ym, 1) + '-01', -1) };
}
/** What to read for a year: 1 January to 31 December with a week either side (379 days; the server takes up to 400). */
function calYearRange(year) { return { from: calAdd(year + '-01-01', -CAL_PAD), to: calAdd(year + '-12-31', CAL_PAD) }; }
/** The years a view needs: one, or two when a week or the month grid runs over New Year, or the list's next 13 months. */
function calYearsFor(view, anchor, today) {
  const sp = view === 'month' ? { from: calMonday(anchor.slice(0, 7) + '-01'), to: calAdd(calMonday(calAdd(calStepMonth(anchor.slice(0, 7), 1) + '-01', -1)), 6) } : calSpan(view, anchor, today);
  const a = +sp.from.slice(0, 4), b = +sp.to.slice(0, 4), out = [];
  for (let y = a; y <= Math.min(b, a + 1); y++) out.push(String(y));
  return out;
}

/* ── the forms (the server checks all of it again) ─────────────────────────────────────────── */

/** The day of a planned entry: '' when it will do, else what is wrong. */
function calDayCheck(date, today, lastDay) {
  const d = _calS(date);
  if (!calIsDate(d)) return 'Choose the day.';
  if (d < today) return 'That day has passed. Choose today or a later day.';
  if (lastDay && d > lastDay) return 'Planning is open up to ' + calLongDay(lastDay).replace(/^\w+ /, '') + '.';
  return '';
}
function _calTime(t) { const x = _calS(t); return !x || /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? '' : 'The time must be like 09:30.'; }
/** A planned entry: { params } for saveVisitPlan (or one line of entries), or { error }. Client, kind and day are enough. */
function calPlanParams(f, client, today, lastDay) {
  const x = f || {};
  if (!client || !_calS(client.clientNo)) return { error: 'Choose the client.' };
  if (CAL_KINDS.indexOf(_calS(x.kind)) < 0) return { error: 'Choose what kind: a plant visit, an office visit or an online presentation.' };
  const bad = calDayCheck(x.date, today, lastDay) || _calTime(x.time);
  if (bad) return { error: bad };
  const params = { clientNo: _calS(client.clientNo), kind: _calS(x.kind), date: _calS(x.date), time: _calS(x.time), purpose: _calS(x.purpose), light: true };
  if (x.kind === 'Online presentation' && _calS(x.address)) params.address = _calS(x.address);
  return { params, company: _calS(client.company) };
}
/** The places a kind of visit can be at, for a client: the plant visit's plant, the office visit's head office, or Other
 *  (typed); an online presentation has none (a platform or link, optional). */
function calPlaces(kind, client) {
  const c = client || {}, plant = _calS(c.siteAddress), head = _calS(c.headOfficeAddress);
  if (kind === 'Online presentation') return [];
  const own = kind === 'Plant visit' ? { loc: 'Plant', addr: plant, ok: !!plant, why: plant ? '' : 'No plant address in the Client Book' }
                                     : { loc: 'Head office', addr: head, ok: !!head, why: head ? '' : 'No head office address in the Client Book' };
  return [own, { loc: 'Other', addr: '', ok: true, why: '' }];
}
/** Client confirmed: everything the director (or the record) needs. { params } with send: true, or { error }. */
function calConfirmParams(f, client, today, lastDay) {
  const x = f || {};
  const base = calPlanParams(x, client, today, lastDay);
  if (base.error) return base;
  const kind = _calS(x.kind), ids = (x.contactIds || []).map(_calS).filter(Boolean), other = _calS(x.someoneElse);
  const params = { clientNo: base.params.clientNo, kind, date: base.params.date, time: base.params.time, purpose: base.params.purpose, send: true };
  if (kind === 'Online presentation') {
    params.location = 'Online';
    if (_calS(x.address)) params.address = _calS(x.address);
  } else {
    const places = calPlaces(kind, client), place = places.filter(p => p.loc === _calS(x.location))[0] || places[0];   // no choice yet = the kind's own place
    if (!place.ok) return { error: place.why + '. Add it in the Client Book, or choose Other and type the address.' };
    const addr = place.loc === 'Other' ? _calS(x.address) : place.addr;
    if (!addr) return { error: 'Type the address of the visit.' };
    params.location = place.loc;
    if (place.loc === 'Other') params.address = addr;
  }
  if (!ids.length && !other) return { error: 'Choose who you will meet, or type someone else.' };
  params.contactIds = JSON.stringify(ids);
  params.someoneElse = other;
  if (_calS(x.visitPlanNo)) params.visitPlanNo = _calS(x.visitPlanNo);
  return { params };
}
/** A drop or a "Move to" day: '' when the entry may go there, else why not. */
function calMoveCheck(v, date, today, lastDay, all) {
  if (!v || !v.mine) return 'Only the rep who planned it can move it.';
  const st = calState(v);
  if (st !== 'planned' && st !== 'sentback') return 'The client confirmed this one: change its day in the entry, so the director sees it.';
  const bad = calDayCheck(date, today, lastDay);
  if (bad) return bad;
  if ((all || []).some(o => o !== v && o.no !== v.no && o.mine && o.clientNo === v.clientNo && o.date === date && o.status !== 'Cancelled'))
    return 'You already have ' + v.company + ' on that day.';
  return '';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CAL_KINDS, CAL_TYPES, CAL_CHIPS, calIsDate, calAdd, calDiff, calMonday, calStepMonth, calMonthLabel, calDayLabel, calLongDay, calWeekLabel, calClock, calFirst,
                     calKey, calKind, calState, calStatus, calPeople, calSpoken, calFromPlan, calCan, calFilter, calCountLine, calMonth, calWeek, calYear, calList,
                     calTitle, calStep, calSpan, calYearRange, calYearsFor, calDayCheck, calPlanParams, calPlaces, calConfirmParams, calMoveCheck };
}
