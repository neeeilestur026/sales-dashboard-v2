/* ═══════════════════════════════════════════════════════════════════════════════════════════════════
   dtr-model.js — A422. The pure rules behind the daily time record (DTR). No DOM, no fetch.

   Neil, 9 Dec 2026: HR enters each hourly employee's DTR per payroll cutoff, the employee confirms it, HR files
   it with the director, and the filed hours fill the payroll. These rules are the ONE place hours are counted:
   the page and the card use this file, and Code.gs carries a copy (_dtr* functions) that
   tests/flow/dtr-store.js runs against this file on the same cases, so the two can never drift.

   ── COUNTING (Neil's own answers for the A415 timesheet, 28 Nov 2026) ──────────────────────────────
   • The counted day is 8:00–12:00 and 13:00–17:00: at most 8 hours, never overtime.
   • A time in up to 8:15 counts from 8:00. A later time in ALSO counts from 8:00, and the day is marked Late.
     The afternoon is the same from 13:00 (13:15 grace).
   • A time out before the end of its half counts to the minute; at or after it, to 12:00 / 17:00.
   • Day types: work (the times) · rest (no hours) · leave (paid, 8 h, its remark required, e.g. SERVICE
     INCENTIVE LEAVE) · absent (0 h) · holiday (hours only if times are entered).
   • Days present = the days with hours. Neil's sample (Gayle, Sep 26 – Oct 10): 13 days, 104 hours.

   ── CUTOFFS ─────────────────────────────────────────────────────────────────────────────────────────
   The payroll's own periods: 'YYYY-MM-A' = the 26th of the month before → the 10th; 'YYYY-MM-B' = 11th → 25th.

   ── TIME IN AND OUT (A435, Neil 21 Dec 2026) ───────────────────────────────────────────────────────
   From the start date (11 Jan 2027) a new record's days come from each person's own taps (dtrTapDay):
   tapped in and out → those times; no time out → counted to 17:00, NO TIME OUT; no time in on a work day →
   left open (NO TIME IN) for HR to settle; a tap on a rest day → a work day. A tapped day keeps its taps
   (day.tap) and src 'tap'; a day HR changes becomes src 'hr' and is never refreshed from the taps again.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════ */
var DTR_TYPES = ['work', 'rest', 'leave', 'absent', 'holiday'];
var DTR_STD = { in1: '8:00', out1: '12:00', in2: '13:00', out2: '17:00' };
var DTR_DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var DTR_DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var DTR_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var DTR_AM = [480, 720], DTR_PM = [780, 1020], DTR_GRACE = 15;

function dtrPad(n) { return (n < 10 ? '0' : '') + n; }
function dtrYmd(y, m, d) { var t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() + '-' + dtrPad(t.getUTCMonth() + 1) + '-' + dtrPad(t.getUTCDate()); }
function dtrParts(ymd) { var p = String(ymd || '').split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
function dtrDow(ymd) { var p = dtrParts(ymd); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }

/** 'YYYY-MM-A' | 'YYYY-MM-B' → { from, to } (inclusive dates), or null. */
function dtrPeriodRange(period) {
  var m = /^(\d{4})-(\d{2})-([AB])$/.exec(String(period || '').trim());
  if (!m) return null;
  var y = +m[1], mo = +m[2];
  if (mo < 1 || mo > 12) return null;
  return m[3] === 'A' ? { from: dtrYmd(y, mo - 1, 26), to: dtrYmd(y, mo, 10) } : { from: dtrYmd(y, mo, 11), to: dtrYmd(y, mo, 25) };
}
/** Every date of a cutoff, in order. */
function dtrDays(period) {
  var r = dtrPeriodRange(period);
  if (!r) return [];
  var out = [], p = dtrParts(r.from), d = new Date(Date.UTC(p.y, p.m - 1, p.d)), end = r.to;
  for (var i = 0; i < 40; i++) {
    var s = d.getUTCFullYear() + '-' + dtrPad(d.getUTCMonth() + 1) + '-' + dtrPad(d.getUTCDate());
    out.push(s);
    if (s === end) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
/** The cutoff a date belongs to. */
function dtrPeriodOf(ymd) {
  var p = dtrParts(ymd);
  if (!p.y) return '';
  if (p.d >= 26) { var n = new Date(Date.UTC(p.y, p.m, 1)); return n.getUTCFullYear() + '-' + dtrPad(n.getUTCMonth() + 1) + '-A'; }
  return p.y + '-' + dtrPad(p.m) + '-' + (p.d <= 10 ? 'A' : 'B');
}

/** 'H:MM' / 'HH:MM' (24 h) → minutes, or null. */
function dtrMin(t) {
  var m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(t == null ? '' : t));
  if (!m) return null;
  var h = +m[1], mi = +m[2];
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
/** minutes → 'H:MM' (no leading zero on the hour, as on the printed record). */
function dtrFmt(min) { return min == null ? '' : Math.floor(min / 60) + ':' + dtrPad(min % 60); }
/** A typed time tidied to 'H:MM', or '' when it is not a time. */
function dtrTidy(t) { var m = dtrMin(t); return m == null ? '' : dtrFmt(m); }
function dtrR2(n) { return Math.round(n * 100) / 100; }

/** One half of the day, counted: [start, end] inside the window [w0, w1], with the grace rule on the start. */
function _dtrHalf(a, b, w) {
  if (a == null || b == null) return { mins: 0, late: false };
  var late = a > w[0] + DTR_GRACE && a < w[1];
  var s = a < w[1] ? w[0] : a;                // any time in before the half ends counts from its start (Neil, A415)
  var e = Math.min(b, w[1]);
  return { mins: Math.max(0, e - Math.max(s, w[0])), late: late };
}

/** One day's hours and what is wrong with it. day: { type, in1, out1, in2, out2, remark }. */
function dtrDayHours(day) {
  day = day || {};
  var type = DTR_TYPES.indexOf(day.type) >= 0 ? day.type : 'work';
  var problems = [];
  if (type === 'rest') return { hours: 0, counted: false, late: false, problems: problems };
  if (type === 'absent') return { hours: 0, counted: true, late: false, problems: problems };
  if (type === 'leave') {
    if (!String(day.remark || '').trim()) problems.push('Say which leave in the remarks.');
    return { hours: 8, counted: true, late: false, problems: problems };
  }
  var t = { in1: dtrMin(day.in1), out1: dtrMin(day.out1), in2: dtrMin(day.in2), out2: dtrMin(day.out2) };
  ['in1', 'out1', 'in2', 'out2'].forEach(function (k) {
    if (String(day[k] || '').trim() && t[k] == null) problems.push('"' + day[k] + '" is not a time (use 24-hour, e.g. 8:00 or 13:00).');
  });
  var segs = [];
  // straight through: a time in and a final time out with nothing between
  if (t.in1 != null && t.out1 == null && t.in2 == null && t.out2 != null) segs.push([t.in1, t.out2]);
  else {
    if ((t.in1 == null) !== (t.out1 == null)) problems.push('The morning needs both a time in and a time out.');
    else if (t.in1 != null) segs.push([t.in1, t.out1]);
    if ((t.in2 == null) !== (t.out2 == null)) problems.push('The afternoon needs both a time in and a time out.');
    else if (t.in2 != null) segs.push([t.in2, t.out2]);
  }
  var mins = 0, late = false;
  segs.forEach(function (s) {
    if (s[1] <= s[0]) { problems.push('Time out ' + dtrFmt(s[1]) + ' is not after time in ' + dtrFmt(s[0]) + '.'); return; }
    // a segment that starts in the morning window is counted against the morning, the rest against the afternoon
    var am = s[0] < DTR_AM[1] ? _dtrHalf(s[0], s[1], DTR_AM) : { mins: 0, late: false };
    var pmStart = s[0] < DTR_PM[0] ? (s[1] > DTR_PM[0] ? DTR_PM[0] : null) : s[0];
    var pm = pmStart != null && s[1] > DTR_PM[0] ? _dtrHalf(pmStart, s[1], DTR_PM) : { mins: 0, late: false };
    mins += am.mins + pm.mins;
    late = late || am.late || (s[0] >= DTR_AM[1] && pm.late);
  });
  if (type === 'holiday' && !segs.length) return { hours: 0, counted: false, late: false, problems: problems };
  if (type === 'work' && !segs.length && !problems.length) problems.push('Enter the times, or choose rest day, leave or absent.');
  return { hours: dtrR2(Math.min(8, mins / 60)), counted: true, late: late, problems: problems };
}

/** A day as it is stored: the type, tidy times (none for rest/leave/absent), the remark, and its hours. */
function dtrNormDay(day) {
  var d = day || {}, type = DTR_TYPES.indexOf(d.type) >= 0 ? d.type : 'work', timed = type === 'work' || type === 'holiday';
  var out = { date: String(d.date || ''), type: type, in1: timed ? dtrTidy(d.in1) : '', out1: timed ? dtrTidy(d.out1) : '',
              in2: timed ? dtrTidy(d.in2) : '', out2: timed ? dtrTidy(d.out2) : '', remark: String(d.remark || '').trim().slice(0, 80) };
  if (d.src === 'tap' || d.src === 'hr') out.src = d.src;                                       // A435 — where the day came from
  if (d.tap && (dtrTidy(d.tap['in']) || dtrTidy(d.tap.out))) out.tap = { 'in': dtrTidy(d.tap['in']), out: dtrTidy(d.tap.out) };
  var h = dtrDayHours(out);
  out.hours = h.hours; out.late = h.late;
  return out;
}

/** 'Mon,Tue,…' → [1,2,…] (Sunday = 0). Blank → Monday to Friday. */
function dtrWorkDays(s) {
  var list = String(s || '').split(/[\s,]+/).map(function (x) { return DTR_DOW3.indexOf(x.slice(0, 1).toUpperCase() + x.slice(1, 3).toLowerCase()); })
    .filter(function (i) { return i >= 0; });
  return list.length ? list : [1, 2, 3, 4, 5];
}
/** A435 — one day from the person's taps. tap: { in: 'H:MM', out: 'H:MM' } or null; work: a work day for them;
    holiday: the payroll holiday's name or ''; open: the day is today or later (not over yet: nothing is marked missing). */
function dtrTapDay(ymd, tap, work, holiday, open) {
  var tin = tap ? dtrMin(tap['in']) : null, tout = tap ? dtrMin(tap.out) : null, hol = String(holiday || '').toUpperCase();
  if (tin == null) {
    if (hol) return dtrNormDay({ date: ymd, type: 'holiday', remark: hol, src: 'tap' });
    if (!work) return dtrNormDay({ date: ymd, type: 'rest', src: 'tap' });
    return dtrNormDay({ date: ymd, type: 'work', remark: open ? '' : 'NO TIME IN', src: 'tap' });   // left for HR: absent, leave or the times
  }
  var noOut = tout == null, end = noOut ? (open ? null : DTR_PM[1]) : tout;
  var day = { date: ymd, type: hol ? 'holiday' : 'work', src: 'tap', tap: { 'in': dtrFmt(tin), out: noOut ? '' : dtrFmt(tout) },
              remark: [hol, noOut && !open ? 'NO TIME OUT' : ''].filter(Boolean).join(' · ') };
  if (tin < DTR_AM[1]) {                                    // a morning time in: straight through, or a morning only
    day.in1 = dtrFmt(tin);
    if (end != null) { if (end <= DTR_PM[0]) day.out1 = dtrFmt(end); else day.out2 = dtrFmt(end); }
  } else {                                                  // from noon: the afternoon
    day.in2 = dtrFmt(tin);
    if (end != null) day.out2 = dtrFmt(end);
  }
  return dtrNormDay(day);
}
/** A new DTR's days: standard times on work days, rest days off, payroll holidays named. holidays: { 'YYYY-MM-DD': name }.
    taps (A435, optional): { from: 'YYYY-MM-DD', today: 'YYYY-MM-DD', days: { 'YYYY-MM-DD': { in, out } } } — the person's
    taps; from the start date on, each day comes from them (dtrTapDay). Without taps, or before the start: as before. */
function dtrPrefill(period, workDays, holidays, taps) {
  var wd = dtrWorkDays(workDays), hol = holidays || {}, t = taps && taps.from ? taps : null;
  return dtrDays(period).map(function (ymd) {
    var work = wd.indexOf(dtrDow(ymd)) >= 0;
    if (t && ymd >= t.from) return dtrTapDay(ymd, (t.days || {})[ymd] || null, work, hol[ymd] || '', !!t.today && ymd >= t.today);
    if (hol[ymd]) return dtrNormDay({ date: ymd, type: 'holiday', remark: String(hol[ymd]).toUpperCase() });
    return work ? dtrNormDay({ date: ymd, type: 'work', in1: DTR_STD.in1, out1: DTR_STD.out1, in2: DTR_STD.in2, out2: DTR_STD.out2 })
                : dtrNormDay({ date: ymd, type: 'rest' });
  });
}
/** Totals: hours, days present (days with hours), late days, problems by date. */
function dtrTotals(days) {
  var hours = 0, present = 0, late = 0, problems = [];
  (days || []).forEach(function (d) {
    var h = dtrDayHours(d);
    hours += h.hours;
    if (h.hours > 0) present++;
    if (h.late) late++;
    h.problems.forEach(function (p) { problems.push({ date: d.date, problem: p }); });
  });
  return { hours: dtrR2(hours), present: present, late: late, problems: problems };
}
/** Hours as printed: whole numbers bare (8, 104), otherwise two decimals (6.33). */
function dtrHoursText(n) { var v = dtrR2(+n || 0); return v === Math.round(v) ? String(Math.round(v)) : v.toFixed(2); }

/** The words a cutoff prints as. */
function dtrLabels(period) {
  var r = dtrPeriodRange(period);
  if (!r) return { pill: '', covered: '', year: '', short: '' };
  var a = dtrParts(r.from), b = dtrParts(r.to), A = DTR_MONTHS[a.m - 1], B = DTR_MONTHS[b.m - 1];
  var cross = a.y !== b.y;
  return {
    pill: 'ATTENDANCE · ' + (A.slice(0, 3) + ' ' + a.d + (cross ? ', ' + a.y : '') + ' – ' + B.slice(0, 3) + ' ' + b.d + ', ' + b.y).toUpperCase(),
    covered: (A + ' ' + a.d + ' – ' + B + ' ' + b.d).toUpperCase(),
    year: cross ? a.y + '–' + b.y : String(b.y),
    short: A.slice(0, 3) + ' ' + a.d + ' – ' + B.slice(0, 3) + ' ' + b.d + (cross ? ', ' + b.y : '')
  };
}
/** 'DANDAN', 'CRYSTAL GAYLE' → 'Crystal Gayle Dandan'. */
function dtrPersonName(last, first) {
  var cap = function (s) { return String(s || '').toLowerCase().replace(/(^|[\s\-'])([a-zñ])/g, function (m0, p, c) { return p + c.toUpperCase(); }).trim(); };
  return (cap(first) + ' ' + cap(last)).trim();
}
/** A date as the record prints it: { weekday: 'Saturday', date: '26 September 2026' }. */
function dtrDateLabel(ymd) {
  var p = dtrParts(ymd);
  return { weekday: DTR_DOW[dtrDow(ymd)], date: p.d + ' ' + DTR_MONTHS[p.m - 1] + ' ' + p.y };
}

/** A437 — what a signature is tied to: one text of only what the record prints (a rest day prints nothing but the
    date). Where a day came from (src, tap) and the position are left out: they never break a signature. */
function dtrContentKey(period, employee, days) {
  return ['DTR', String(period || ''), String(employee || '')].concat((days || []).map(function (d) {
    if (d.type === 'rest') return [d.date, 'rest'].join('|');
    return [d.date, d.type, d.in1 || '', d.out1 || '', d.in2 || '', d.out2 || '', dtrHoursText(d.hours), d.late ? 'late' : '', String(d.remark || '').replace(/[|\n]/g, ' ')].join('|');
  })).join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DTR_TYPES: DTR_TYPES, DTR_STD: DTR_STD, dtrPeriodRange: dtrPeriodRange, dtrDays: dtrDays, dtrPeriodOf: dtrPeriodOf,
    dtrMin: dtrMin, dtrFmt: dtrFmt, dtrTidy: dtrTidy, dtrDayHours: dtrDayHours, dtrNormDay: dtrNormDay, dtrWorkDays: dtrWorkDays,
    dtrPrefill: dtrPrefill, dtrTapDay: dtrTapDay, dtrTotals: dtrTotals, dtrHoursText: dtrHoursText, dtrLabels: dtrLabels, dtrPersonName: dtrPersonName,
    dtrDateLabel: dtrDateLabel, dtrDow: dtrDow, dtrContentKey: dtrContentKey };
}
