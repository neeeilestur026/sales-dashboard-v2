/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   attendance-model.js — A435 · the pure rules behind time in and time out. No DOM, no fetch.

   Neil, 21 Dec 2026: each hourly person taps their own time in and time out; from the start date the taps fill
   their daily time record. The hours are NOT counted here: a tap becomes a DTR day through dtrTapDay
   (dtr-model.js, copied verbatim into Code.gs), so the card's preview, HR's board and the record agree.

   Here: the words for a tap's place (Office · Away 2.3 km · Not precise · No location), the distance, the state
   of a person's day, when the card reminds, and HR's board for one day.
   Needs dtr-model.js loaded first.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
var ATT_VAGUE_M = 250;               // a reading less precise than this is "Not precise" (office computers: 100 m to km)
var ATT_OPEN = 300, ATT_CLOSE = 1020, ATT_REMIND = 1015;   // 5:00 AM, 5:00 PM, 4:55 PM (minutes in Manila)

/** '8:05' → '8:05 AM', '17:05' → '5:05 PM'. */
function attClock(hm) {
  var m = dtrMin(hm);
  if (m == null) return '';
  var h = Math.floor(m / 60), mi = m % 60;
  return ((h % 12) || 12) + ':' + dtrPad(mi) + (h < 12 ? ' AM' : ' PM');
}
/** Minutes since midnight in Manila for a moment (ms). */
function attManilaMin(ms) { var d = new Date(ms + 8 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
function attManilaYmd(ms) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); }

/** The hours a day would count, as the record will: { hours, late }. out: 'H:MM' or '' (none yet: no hours yet,
    but Late is known from the time in alone). 2000-01-03 is any Monday — only the times matter. */
function attPreview(tin, tout) {
  if (!tin) return { hours: 0, late: false };
  var late = dtrTapDay('2000-01-03', { 'in': tin, out: '17:00' }, true, '', false).late;
  if (!tout) return { hours: 0, late: late };
  return { hours: dtrTapDay('2000-01-03', { 'in': tin, out: tout }, true, '', false).hours, late: late };
}

/** Metres between two points (haversine). */
function attDistance(a, b) {
  if (!a || !b) return null;
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
/** 85 → '90 m', 1534 → '1.5 km', 23456 → '23 km'. */
function attDistText(m) {
  if (m == null || !isFinite(m)) return '';
  if (m < 1000) return Math.max(10, Math.round(m / 10) * 10) + ' m';
  return (m < 10000 ? (Math.round(m / 100) / 10).toFixed(1) : String(Math.round(m / 1000))) + ' km';
}
/** A tap's place in words. p: { lat, lng, acc, device } | { none: 'none: refused' } | null; office: { lat, lng, radius } | null.
    → { kind: 'office'|'away'|'vague'|'saved'|'none', text, short, map } (short: for the narrow card; map: a link for those who may see places). */
function attPlace(p, office) {
  if (!p || p.lat == null || p.lng == null) {
    var why = p && p.none ? String(p.none) : '';
    return { kind: 'none', text: /refused/.test(why) ? 'No location (not allowed)' : 'No location', short: 'No location', map: '' };
  }
  var map = 'https://maps.google.com/?q=' + p.lat + ',' + p.lng;
  if (p.acc != null && p.acc > ATT_VAGUE_M) return { kind: 'vague', text: 'Not precise (about ' + attDistText(p.acc) + ')', short: 'Not precise', map: map };
  if (!office) return { kind: 'saved', text: 'Place saved', map: map };
  var d = attDistance(p, office);
  if (d <= office.radius) return { kind: 'office', text: 'Office', map: map };
  return { kind: 'away', text: 'Away · ' + attDistText(d) + ' from the office', short: 'Away · ' + attDistText(d), map: map };
}

/** The person's day: 'none' (not timed in), 'in' (timed in, not out), 'done' (both). */
function attState(day) { return !day || !day.tin ? 'none' : !day.tout ? 'in' : 'done'; }
/** Is the card asking for a time out now? From 4:55 PM while timed in. */
function attRemind(day, nowMin) { return attState(day) === 'in' && nowMin >= ATT_REMIND; }
/** Does a time out now shorten the paid day (before 5:00 PM)? Then the card asks first. */
function attEarly(nowMin) { return nowMin < ATT_CLOSE; }
/** Is a time in taken now? */
function attCanTimeIn(nowMin) { return nowMin >= ATT_OPEN && nowMin < ATT_CLOSE; }

/** What a screen reader says for the day. */
function attSpoken(day, office) {
  var st = attState(day);
  if (st === 'none') return 'Not timed in yet today.';
  var p = attPreview(day.tin, day.tout), place = function (x) { var w = attPlace(x, office); return w.kind === 'none' ? '' : ', ' + (w.kind === 'office' ? 'at the office' : w.text.toLowerCase()); };
  var s = 'Timed in at ' + attClock(day.tin) + (p.late ? ', late' : '') + place(day.inPlace) + '.';
  if (st === 'done') s += ' Timed out at ' + attClock(day.tout) + place(day.outPlace) + '. ' + dtrHoursText(p.hours) + ' hours.';
  return s;
}

/** HR's board for one day. people: [{ employee, username, workDays }]; rows: that day's taps; holidays: { ymd: name }.
    → { list: [{ employee, name, username, expected, tin, tout, late, hours, inPlace, outPlace, flags, status }], summary } */
function attBoard(ymd, people, rows, holidays, office, nowYmd) {
  var byUser = {};
  (rows || []).forEach(function (r) { if (r.date === ymd) byUser[String(r.username || '').toLowerCase()] = r; });
  var hol = (holidays || {})[ymd] || '', past = !!nowYmd && ymd < nowYmd;
  var list = (people || []).map(function (p) {
    var r = byUser[String(p.username || '').toLowerCase()] || null, parts = String(p.employee || '').split(',');
    var expected = !hol && dtrWorkDays(p.workDays || '').indexOf(dtrDow(ymd)) >= 0;
    var tin = r ? r.tin : '', tout = r ? r.tout : '', pv = attPreview(tin, tout || (past ? '17:00' : ''));
    var status = tin ? (tout ? 'out' : past ? 'noout' : 'in') : (expected ? (past ? 'missing' : 'waiting') : (hol ? 'holiday' : 'rest'));
    return { employee: p.employee, name: dtrPersonName(parts[0], (parts[1] || '').trim()), username: p.username, expected: expected,
             tin: tin, tout: tout, late: !!tin && pv.late, hours: tin ? pv.hours : 0, status: status, flags: r ? r.flags : '',
             inPlace: r && r.inPlace !== undefined ? attPlace(r.inPlace, office) : null, outPlace: r && r.tout && r.outPlace !== undefined ? attPlace(r.outPlace, office) : null };
  });
  var expected = list.filter(function (x) { return x.expected || x.tin; });
  return { list: list, holiday: hol, summary: { in: expected.filter(function (x) { return x.tin; }).length, of: expected.length,
           late: list.filter(function (x) { return x.late; }).length, out: list.filter(function (x) { return x.tout; }).length } };
}
/** 'Today: 5 of 6 in · 1 late' (the home line for HR and the director). */
function attSummaryText(s, isToday) {
  if (!s || !s.of) return (isToday ? 'Today' : 'That day') + ': nobody is expected';
  return (isToday ? 'Today' : 'That day') + ': ' + s.in + ' of ' + s.of + ' in' + (s.late ? ' · ' + s.late + ' late' : '');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { attClock: attClock, attManilaMin: attManilaMin, attManilaYmd: attManilaYmd, attPreview: attPreview, attDistance: attDistance,
    attDistText: attDistText, attPlace: attPlace, attState: attState, attRemind: attRemind, attEarly: attEarly, attCanTimeIn: attCanTimeIn,
    attSpoken: attSpoken, attBoard: attBoard, attSummaryText: attSummaryText, ATT_VAGUE_M: ATT_VAGUE_M };
}
