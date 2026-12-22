/* clients-today-model.js — A438 · clients for today (clients-today.html and the homes' card). Pure: no DOM, no reads.
 * Tested by tests/flow/clients-today-model.js.
 *
 * A row is one client planned for one day (FlowAPI 213, ClientDay). Nothing moves a row: one that is still open and whose
 * day has come IS on today's list. So a day's list is worked out here from Planned For, Status and Done On, for today, a
 * past day or a coming one. */
const CTM_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], CTM_DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CTM_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CTM_VIAS = ['Call', 'Email', 'Viber', 'Visit', 'Online'];
const CTM_PURPOSES = ['Follow up quotation', 'New requirement', 'Set a visit or presentation', 'Plant visit', 'Office visit', 'Online presentation', 'Accreditation', 'Introduce a product', 'Reconnect', 'Other'];
const CTM_VISITS = ['Plant visit', 'Office visit', 'Online presentation'];   // A439 — these are on the calendar too (FlowAPI 214)

function ctmIsDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
function _ctmD(s) { return new Date(String(s) + 'T00:00:00Z'); }
function ctmAdd(s, n) { const d = _ctmD(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function ctmDow(s) { return CTM_DOW[_ctmD(s).getUTCDay()]; }
function ctmMonday(s) { const w = _ctmD(s).getUTCDay(); return ctmAdd(s, w === 0 ? -6 : 1 - w); }
function ctmShort(s) { return ctmIsDate(s) ? Number(s.slice(8)) + ' ' + CTM_MON[Number(s.slice(5, 7)) - 1] : ''; }
/** "Today", "Tomorrow", "Yesterday", else "Thursday 7 Jan". */
function ctmDayLabel(s, today) {
  if (!ctmIsDate(s)) return '';
  if (s === today) return 'Today';
  if (ctmIsDate(today) && s === ctmAdd(today, 1)) return 'Tomorrow';
  if (ctmIsDate(today) && s === ctmAdd(today, -1)) return 'Yesterday';
  return CTM_DOW_LONG[_ctmD(s).getUTCDay()] + ' ' + ctmShort(s);
}
/** meta: {workdays: ['Mon', …], holidays: ['yyyy-mm-dd', …]} as the server sends them. */
function ctmWorkday(s, meta) {
  const w = (meta && meta.workdays) || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  return w.indexOf(ctmDow(s)) >= 0 && !((meta && meta.holidays) || []).includes(s);
}
/** The next (dir 1) or previous (dir -1) working day; `same` counts the day itself. */
function ctmStep(s, dir, meta, same) {
  let d = same ? s : ctmAdd(s, dir);
  for (let i = 0; i < 21 && !ctmWorkday(d, meta); i++) d = ctmAdd(d, dir);
  return d;
}
/** The working days of the week holding `s`. */
function ctmWeek(s, meta) { const m = ctmMonday(s); return [0, 1, 2, 3, 4, 5, 6].map(i => ctmAdd(m, i)).filter(d => ctmWorkday(d, meta)); }
/** How many working days a client has been waiting on `day` since the day it was planned for. */
function ctmWait(planned, day, meta) { let n = 0; for (let d = planned; d < day && n < 99; d = ctmAdd(d, 1)) if (ctmWorkday(ctmAdd(d, 1), meta) && ctmAdd(d, 1) <= day) n++; return n; }
function ctmMovedWord(planned, day) { return 'Moved from ' + (planned >= ctmAdd(day, -6) ? ctmDow(planned) : ctmShort(planned)); }

/** The day the list is worked on now: today, or on a weekend or holiday the next working day. */
function ctmListDay(today, meta) { return ctmStep(today, 1, meta, true); }
/** One rep's list for a day → {moved, planned, done, out, total, updated, waiting}. moved: from an earlier day, still open
 *  then; done: updated that day; out: moved on or taken off that day, with the reason. A coming day holds only what is planned. */
function ctmDay(rows, day, today, meta) {
  const now = ctmListDay(today, meta), out = { moved: [], planned: [], done: [], out: [] };
  (rows || []).forEach(r => {
    if (!r || r.status === 'Undone' || r.left) return;
    if (r.planned > day) return;
    if (r.status === 'Open') {
      if (r.planned === day) out.planned.push(r); else if (day <= now) out.moved.push(r);
      return;
    }
    const end = (r.doneOn || r.planned) > r.planned ? r.doneOn : r.planned;   // updated early counts on its own day
    if (end < day) return;
    if (end > day) { (r.planned === day ? out.planned : out.moved).push(r); return; }
    if (r.status === 'Done') out.done.push(r); else if (r.statusNote) out.out.push(r);
  });
  const byDay = (a, b) => a.planned.localeCompare(b.planned) || String(a.no).localeCompare(String(b.no));
  out.moved.sort(byDay); out.planned.sort(byDay); out.done.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  out.waiting = out.moved.length + out.planned.length;
  out.updated = out.done.length; out.total = out.waiting + out.updated;
  return out;
}
/** The clients that take a place on a day: planned for it and not moved away or taken off. */
function ctmCount(rows, day) { return (rows || []).filter(r => r.planned === day && !r.left && (r.status === 'Open' || r.status === 'Done')).length; }
/** Did the rep (or the portal, for them) plan this day? A promised or moved client, or a visit from the calendar, alone is not a plan. */
function ctmPlanned(rows, day) { return (rows || []).some(r => r.planned === day && r.status !== 'Undone' && ['Next date', 'Moved', 'Calendar'].indexOf(r.source) < 0); }
/** One line per rep for the four reading roles. */
function ctmPeople(rows, people, day, today, meta) {
  return (people || []).map(u => {
    const k = String(u).trim().toLowerCase(), mine = (rows || []).filter(r => String(r.owner).trim().toLowerCase() === k), d = ctmDay(mine, day, today, meta);
    const wait = d.moved.concat(d.planned);
    return { user: u, day: d, total: d.total, updated: d.updated, moved: d.moved.length, noAnswer: wait.filter(r => r.tries > 0).length, planned: ctmPlanned(mine, day),
             long: wait.filter(r => ctmWait(r.planned, day, meta) >= 3).length };
  });
}

/** Fill the empty places: each day up to perDay, best suggestion first, one that is due later not before its day.
 *  → [{suggestion, date}]. */
function ctmFill(days, rows, suggestions, perDay) {
  const left = (suggestions || []).slice(), out = [];
  days.forEach(day => {
    let free = perDay - ctmCount(rows, day);
    for (let i = 0; i < left.length && free > 0;) {
      if (left[i].due && left[i].due > day) { i++; continue; }
      out.push({ suggestion: left[i], date: day }); left.splice(i, 1); free--;
    }
  });
  return out;
}
/** Where Add puts a client: the chosen day while it has a place, else the first later day of the week that has one. */
function ctmPlace(days, rows, day, perDay) {
  if (days.indexOf(day) >= 0 && ctmCount(rows, day) < perDay) return day;
  return days.filter(d => d > day && ctmCount(rows, d) < perDay)[0] || days.filter(d => ctmCount(rows, d) < perDay)[0] || (days.indexOf(day) >= 0 ? day : days[days.length - 1] || '');
}

/** The outcomes a way of reaching out can have: [stored value, the words on the page]. */
function ctmOutcomes(via) {
  if (via === 'Email' || via === 'Viber') return [['Message sent', 'Sent, no reply yet'], ['Reached', 'They replied'], ['Asked for a quotation', 'Asked for a quotation'], ['Booked', 'Booked a visit or presentation'], ['No requirement now', 'No requirement now']];
  return [['Reached', via === 'Call' ? 'Reached' : 'Met them'], ['Asked for a quotation', 'Asked for a quotation'], ['Booked', 'Booked a visit or presentation'], ['Call back', 'Call back on a date'], ['No requirement now', 'No requirement now'], ['No answer', via === 'Call' ? 'No answer' : 'Nobody there']];
}
function ctmNeedsDate(outcome) { return outcome === 'Message sent' || outcome === 'Call back'; }
/** The quick next dates: tomorrow, in 3 days, next week, each on a working day. */
function ctmNextDates(today, meta) {
  const seen = {}, out = [];
  [['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]].forEach(x => { const d = ctmStep(ctmAdd(today, x[1]), 1, meta, true); if (!seen[d]) { seen[d] = 1; out.push({ date: d, label: x[1] === 1 && d !== ctmAdd(today, 1) ? ctmDow(d) : x[0], sub: ctmDow(d) + ' ' + ctmShort(d) }); } });
  return out;
}
/** What the Update sheet holds → the call's params, or {error}. */
function ctmLogParams(f, today) {
  if (CTM_VIAS.indexOf(f.via) < 0) return { error: 'Choose how you reached out.' };
  if (!ctmOutcomes(f.via).some(o => o[0] === f.outcome)) return { error: 'Choose what happened.' };
  const b = f.outcome === 'Booked' && f.booked;   // A439 — what was booked goes on the calendar
  if (b && CTM_VISITS.indexOf(b.kind) < 0) return { error: 'Choose what was booked.' };
  if (b && (!ctmIsDate(b.date) || b.date < today)) return { error: b.date ? 'That day has passed.' : 'Choose the day of the ' + ctmVisitNoun(b.kind) + '.' };
  const next = f.outcome === 'No answer' || b ? '' : String(f.nextDate || '');
  if (ctmNeedsDate(f.outcome) && !next) return { error: 'Choose when to reach out again.' };
  if (next && (!ctmIsDate(next) || next <= today)) return { error: 'The next date is after today.' };
  const more = b ? { booked: JSON.stringify({ kind: b.kind, date: b.date, time: b.time || '' }) } : {};
  return { params: Object.assign({ no: f.no, via: f.via, outcome: f.outcome, person: String(f.person || '').trim(), note: String(f.note || '').trim(), nextDate: next,
                     quotes: JSON.stringify(f.outcome === 'No answer' ? [] : f.quotes || []), followUpStatus: f.followUpStatus || '', clientRef: f.clientRef }, more) };
}
/** "Call · Reached · Sent the price list" for an updated row. */
function ctmWhat(r) {
  const o = (ctmOutcomes(r.via).find(x => x[0] === r.outcome) || ['', r.outcome])[1];
  return [r.via, o, r.note].filter(Boolean).join(' · ');
}
/* A439 — the calendar entry a row is for: r.visit = {no, kind, date, time, status, state}. */
function ctmIsVisit(p) { return CTM_VISITS.indexOf(p) >= 0; }
function ctmVisitNoun(k) { return k === 'Online presentation' ? 'presentation' : 'visit'; }
function ctmClock(t) { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? (+m[1] % 12 || 12) + ':' + m[2] + (+m[1] < 12 ? ' AM' : ' PM') : ''; }
/** Where the visit stands, in the calendar's own words. */
function ctmVisitState(v) {
  if (!v || !v.status) return '';
  return { Draft: 'Planned', Rejected: 'Sent back by the director', 'Pending Director': 'Waiting for the director', Approved: 'Approved', Confirmed: 'Client confirmed', Done: 'Done', Cancelled: 'Cancelled' }[v.status] || v.status;
}
/** "Tue 5 Jan, 9:30 AM. Planned": when it is, when its day is not the row's, then where it stands. */
function ctmVisitWord(r) {
  const v = r && r.visit; if (!v) return '';
  return [[v.date && v.date !== r.planned ? ctmDow(v.date) + ' ' + ctmShort(v.date) : '', ctmClock(v.time)].filter(Boolean).join(', '), ctmVisitState(v)].filter(Boolean).join(' · ');
}
/** The visit is settled with the client: moving it or taking it off needs a reason, and the calendar asks for a new confirmation. */
function ctmVisitSet(r) { return !!(r && r.visit && r.visit.state === 'actual'); }
/** One rep's day for the daily reports: the counts and every client with what came of it. null before the start day. */
function ctmReport(d, user, day) {
  if (!d || !Array.isArray(d.rows) || (d.start && day < d.start)) return null;
  const k = String(user || '').trim().toLowerCase(), x = ctmDay(d.rows.filter(r => String(r.owner || '').trim().toLowerCase() === k), day, d.today, d), wait = x.moved.concat(x.planned);
  const flag = (r) => [r.planned < day ? ctmMovedWord(r.planned, day) : '', r.tries ? (r.tries === 1 ? 'No answer once' : 'No answer ' + r.tries + ' times') : ''].filter(Boolean).join(' · ');
  return { total: x.total, updated: x.updated, moved: x.moved.length, noAnswer: wait.filter(r => r.tries > 0).length, noUpdate: wait.filter(r => !r.tries).length, off: x.out.length,
    list: x.done.map(r => ({ no: r.no, state: 'done', company: r.company, purpose: ctmPurpose(r), text: (ctmWhat(r) || 'Updated') + (r.nextDate ? '. Next: ' + ctmDayLabel(r.nextDate, d.today) : ''), visit: r.visit, planned: r.planned }))
      .concat(wait.map(r => ({ no: r.no, state: 'wait', company: r.company, purpose: ctmPurpose(r), text: flag(r), visit: r.visit, planned: r.planned })),
              x.out.map(r => ({ no: r.no, state: 'off', company: r.company, purpose: ctmPurpose(r), text: (r.status === 'Moved' && r.nextDate ? 'Moved to ' + ctmDow(r.nextDate) + ' ' + ctmShort(r.nextDate) : r.status) + (r.statusNote ? ': ' + r.statusNote : ''), visit: r.visit, planned: r.planned }))) };
}
/** What the 4:30 report fixes of it. */
function ctmReportSnap(x) { return x ? { total: x.total, updated: x.updated, moved: x.moved, noAnswer: x.noAnswer, noUpdate: x.noUpdate } : null; }
/** The purpose in words: the typed one for Other. */
function ctmPurpose(r) { return r.purpose === 'Other' ? r.purposeNote || 'Other' : [r.purpose, r.purposeNote].filter(Boolean).join(': '); }
function ctmMoney(n) { return n > 0 ? '₱' + Math.round(n).toLocaleString('en-US') : ''; }
function ctmTel(p) { return String(p || '').replace(/(?!^\+)[^\d]/g, ''); }

if (typeof module !== 'undefined' && module.exports) module.exports = { ctmIsDate, ctmAdd, ctmDow, ctmMonday, ctmShort, ctmDayLabel, ctmWorkday, ctmStep, ctmWeek, ctmWait, ctmMovedWord, ctmListDay, ctmDay, ctmCount, ctmPlanned, ctmPeople,
  ctmFill, ctmPlace, ctmOutcomes, ctmNeedsDate, ctmNextDates, ctmLogParams, ctmWhat, ctmPurpose, ctmMoney, ctmTel, CTM_PURPOSES, CTM_VIAS, CTM_VISITS, ctmIsVisit, ctmVisitNoun, ctmClock, ctmVisitState, ctmVisitWord, ctmVisitSet, ctmReport, ctmReportSnap };
