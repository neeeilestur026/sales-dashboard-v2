/* A435 — time in and time out in Code.gs, run for real on the gasload-code stub, with a clock the test sets
   (Code.gs reads the time only through _attNow; Manila = UTC+8). */
const fs = require('fs');
const path = require('path');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const GS = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');

function fresh(extra) {
  const store = Object.assign({
    Users: [['Username', 'Password', 'Role', 'Full Name']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['ESTUR', 'NEIL', 0, 0, 0, 'Active', 'Fixed', 50000, 0, 0, '', 'Neil', ''],
      ['DANDAN', 'CRYSTAL GAYLE', 700, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'admin', ''],
      ['SIMEON', 'ANGELICA', 650, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'hrmarketing', ''],
      ['BLONES', 'KIMBERLYN', 650, 0, 200, 'Active', '', 0, 0, 0, '', 'sales1', ''],
      ['FRANCISCO', 'ROJAN LEO', 650, 0, 200, 'Inactive', 'Hourly', 0, 0, 0, '', 'Acct2', ''],
    ],
    'Payroll Hours': [['Period', 'Employee', 'Date', 'Day Type', 'Hours']],
    'Payroll Holidays': [['Period', 'Date', 'Type']],
    'Payroll Approvals': [['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals JSON', 'Snapshot HTML']],
  }, extra || {});
  seedSession(store, 't-hr', 'hrmarketing', 'Angelica Simeon', 'hr');
  seedSession(store, 't-dir', 'Neil', 'Neil Estur', 'director');
  seedSession(store, 't-adm', 'admin', 'Crystal Gayle', 'admin');
  seedSession(store, 't-mgmt', 'manager', 'Larry Estur', 'management');
  seedSession(store, 't-kim', 'sales1', 'Kimberlyn Blones', 'sales');
  seedSession(store, 't-rojan', 'Acct2', 'Rojan Francisco', 'accounting');
  const ctx = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
  ctx.__store = store;
  return ctx;
}
const get = (ctx, p) => JSON.parse(ctx.doGet({ parameter: p }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
/** Set the server's clock to a Manila date and time ('2027-01-12', '8:40'), plus seconds. */
const at = (ctx, ymd, hm, sec) => { const [h, m] = hm.split(':').map(Number); const ms = Date.parse(ymd + 'T00:00:00Z') + ((h - 8) * 60 + m) * 60000 + (sec || 0) * 1000; ctx._attNow = () => new Date(ms); };
const tap = (ctx, tok, action, extra) => post(ctx, Object.assign({ action, token: tok }, extra || {}));

let ctx = fresh();
sec('0 · the build');
ok('Code.gs is version 13', /var CODE_VERSION = 13;/.test(GS));
ok('a sign-in now lasts 10 hours (one sign-in covers 8:00 to the 5:00 PM time out)', /10 \* 60 \* 60 \* 1000\); \/\/ 10 hours/.test(GS) && !/8 \* 60 \* 60 \* 1000\); \/\/ 8 hours/.test(GS));
ok('the browser drops a sign-in after 10 hours too', /const TEN_HOURS = 10 \* 60 \* 60 \* 1000;/.test(fs.readFileSync(path.join(__dirname, '../../dashboard/js/auth.js'), 'utf8')));
ok('Code.gs reads the time only through _attNow (one clock, the server\'s)', (GS.slice(GS.indexOf('═══ A435'), GS.indexOf('═══ end A435')).match(/new Date\(\)/g) || []).length === 1);

sec('1 · who is on it');
at(ctx, '2027-01-12', '7:50');
let r = get(ctx, { action: 'getMyAttendance', token: 't-kim' });
eq('Kim (hourly, linked) is on it: today in Manila, nothing tapped', [r.success, r.on, r.today, r.day.tin, r.counting, r.workDay], [true, true, '2027-01-12', '', true, true]);
eq('the director (fixed salary) is not', get(ctx, { action: 'getMyAttendance', token: 't-dir' }).on, false);
eq('management (no payroll link) is not', get(ctx, { action: 'getMyAttendance', token: 't-mgmt' }).on, false);
eq('Rojan (inactive) is not', get(ctx, { action: 'getMyAttendance', token: 't-rojan' }).on, false);
eq('no sign-in, no answer', get(ctx, { action: 'getMyAttendance' }).success, false);
ok('a time in sent by GET is refused (POST only)', /POST/.test(get(ctx, { action: 'timeIn', token: 't-kim' }).message || ''));
eq('the director cannot time in (fixed salary)', tap(ctx, 't-dir', 'timeIn').success, false);

sec('2 · time in');
at(ctx, '2027-01-12', '4:59');
ok('before 5:00 AM: refused', /5:00 AM/.test(tap(ctx, 't-kim', 'timeIn').message));
at(ctx, '2027-01-12', '8:40', 37);
r = tap(ctx, 't-kim', 'timeIn', { at: '2027-01-12T00:00:00Z', time: '7:00' });
eq('8:40:37 → "8:40" from the server\'s clock (anything the page sends about time is ignored)', [r.success, r.day.tin, r.message], [true, '8:40', 'Timed in at 8:40.']);
at(ctx, '2027-01-12', '8:41');
r = tap(ctx, 't-kim', 'timeIn');
eq('a second time in the same day: refused, with the day as it is', [r.success, r.day.tin], [false, '8:40']);
eq('the sheet holds one row for Kim today', ctx.__store.Attendance.filter(x => x[2] === 'sales1').length, 1);
at(ctx, '2027-01-12', '17:00');
ok('Gayle at 5:00 PM: a time in is not taken', /past 5:00 PM/.test(tap(ctx, 't-adm', 'timeIn').message));

sec('3 · the place follows the tap');
at(ctx, '2027-01-12', '8:42');
r = tap(ctx, 't-kim', 'attachTapLocation', { which: 'in', lat: 14.5547123456, lng: 121.0244, acc: 18.6, device: 'phone<script>' });
eq('Kim\'s place joins her time in (rounded, precision in whole metres, the device word cleaned)', r.place, { lat: 14.554712, lng: 121.0244, acc: 19, device: 'phonescript' });
ok('  a second place for the same tap: refused', /already has its place/.test(tap(ctx, 't-kim', 'attachTapLocation', { which: 'in', lat: 1, lng: 1, acc: 5 }).message));
ok('  no place for a time out that does not exist', /no time out/.test(tap(ctx, 't-kim', 'attachTapLocation', { which: 'out', lat: 1, lng: 1 }).message));
ok('  not a place: refused', /not a place/.test(post(ctx, { action: 'attachTapLocation', token: 't-hr', which: 'in', lat: 200, lng: 1 }).message) ||
   /no time in/.test(post(ctx, { action: 'attachTapLocation', token: 't-hr', which: 'in', lat: 200, lng: 1 }).message));
at(ctx, '2027-01-12', '9:00');
eq('Angelica times in at 9:00 (Late on the record)', tap(ctx, 't-hr', 'timeIn').day.tin, '9:00');
at(ctx, '2027-01-12', '9:03', 1);
ok('  her place 3 minutes and 1 second later: too late', /Too late/.test(tap(ctx, 't-hr', 'attachTapLocation', { which: 'in', lat: 14.6, lng: 121, acc: 900 }).message));
at(ctx, '2027-01-12', '9:01');
ok('  a refused location is recorded as such', tap(ctx, 't-hr', 'attachTapLocation', { which: 'in', none: 'refused' }).place.none === 'none: refused');

sec('4 · time out, and its undo');
at(ctx, '2027-01-12', '15:20');
r = tap(ctx, 't-kim', 'timeOut');
eq('Kim times out at 3:20 PM; the undo is open', [r.success, r.day.tout, r.canUndo], [true, '15:20', true]);
at(ctx, '2027-01-12', '15:24');
r = tap(ctx, 't-kim', 'undoTimeOut');
eq('  undone within 5 minutes: no time out, the undo noted', [r.success, r.day.tout, r.day.flags], [true, '', 'time out 15:20 undone']);
ok('  nothing left to undo', /no time out to undo/.test(tap(ctx, 't-kim', 'undoTimeOut').message));
at(ctx, '2027-01-12', '17:05');
eq('  out again at 5:05 PM', tap(ctx, 't-kim', 'timeOut').day.tout, '17:05');
ok('  a second time out: refused', /already timed out/.test(tap(ctx, 't-kim', 'timeOut').message));
at(ctx, '2027-01-12', '17:10', 1);
ok('  undo after 5 minutes: refused, HR corrects it', /5 minutes to undo have passed/.test(tap(ctx, 't-kim', 'undoTimeOut').message));
ok('a time out with no time in: refused', /Time in first/.test(tap(ctx, 't-adm', 'timeOut').message));

sec('5 · who sees what');
at(ctx, '2027-01-12', '17:20');
eq('sales cannot read the board', get(ctx, { action: 'getAttendance', token: 't-kim' }).success, false);
let hr = get(ctx, { action: 'getAttendance', token: 't-hr' });
eq('HR: today, the six-of-the-record list, places', [hr.from, hr.people.length, hr.places, hr.rows.length], ['2027-01-12', 3, true, 2]);
eq('  Kim\'s row with her place', [hr.rows.find(x => x.username === 'sales1').tin, hr.rows.find(x => x.username === 'sales1').inPlace.lat], ['8:40', 14.554712]);
for (const t of ['t-adm', 't-mgmt']) {
  const v = get(ctx, { action: 'getAttendance', token: t });
  ok(t + ': the times, never a place or the office', v.success && !v.places && v.office === null && v.rows.every(x => x.inPlace === null && x.outPlace === null) && !/14\.55/.test(JSON.stringify(v)));
}
ok('more than two months at once: refused', /two months/.test(get(ctx, { action: 'getAttendance', token: 't-dir', from: '2027-01-01', to: '2027-04-01' }).message));
ok('admin cannot set the office', !tap(ctx, 't-adm', 'saveAttendanceSettings', { office: { lat: 14.55, lng: 121.02 } }).success);
r = tap(ctx, 't-hr', 'saveAttendanceSettings', { office: JSON.stringify({ lat: 14.5547, lng: 121.0244, radius: 20 }) });
eq('HR sets the office point (radius at least 50 m)', r.office, { lat: 14.5547, lng: 121.0244, radius: 50 });
eq('  the director sees it on the board', get(ctx, { action: 'getAttendance', token: 't-dir' }).office, { lat: 14.5547, lng: 121.0244, radius: 50 });

sec('6 · the taps fill the record from the start date');
ctx = fresh();
const days = (who, list) => list.forEach(([d, i, o]) => { at(ctx, d, i); tap(ctx, who, 'timeIn'); if (o) { at(ctx, d, o); tap(ctx, who, 'timeOut'); } });
days('t-kim', [['2027-01-08', '8:00', '17:00'],                       // before the start: a trial, not counted
               ['2027-01-11', '6:10', '17:30'], ['2027-01-12', '8:40', '17:00'], ['2027-01-13', '12:30', '17:00'],
               ['2027-01-14', '8:00', '15:20'], ['2027-01-15', '8:05', null],   // no time out
               ['2027-01-16', '8:00', '12:00']]);                      // Saturday: a rest day she worked
at(ctx, '2027-01-26', '9:00');
r = tap(ctx, 't-hr', 'startDtrs', { period: '2027-01-B' });
const rec = () => get(ctx, { action: 'getDtrs', period: '2027-01-B', token: 't-hr' }).data.find(d => d.username === 'sales1');
let k = rec(), byD = d => k.days.find(x => x.date === d);
const row = d => { const x = byD(d); return [x.type, x.in1, x.out1, x.in2, x.out2, x.hours, x.late, x.remark, x.src]; };
eq('Mon 11: 6:10 → 17:30 counts 8:00–5:00', row('2027-01-11'), ['work', '6:10', '', '', '17:30', 8, false, '', 'tap']);
eq('Tue 12: 8:40 → Late, still 8 h', row('2027-01-12'), ['work', '8:40', '', '', '17:00', 8, true, '', 'tap']);
eq('Wed 13: in at 12:30 → from 1:00 PM, 4 h', row('2027-01-13'), ['work', '', '', '12:30', '17:00', 4, false, '', 'tap']);
eq('Thu 14: out at 3:20 PM → 6.33 h', row('2027-01-14'), ['work', '8:00', '', '', '15:20', 6.33, false, '', 'tap']);
eq('Fri 15: no time out → to 5:00, NO TIME OUT', row('2027-01-15'), ['work', '8:05', '', '', '17:00', 8, false, 'NO TIME OUT', 'tap']);
eq('Sat 16: a tap on a rest day is a work day (out at noon: 4 h)', row('2027-01-16'), ['work', '8:00', '12:00', '', '', 4, false, '', 'tap']);
eq('Sun 17: rest', row('2027-01-17').slice(0, 1), ['rest']);
eq('Mon 18: no time in → left open for HR (NO TIME IN, no hours)', row('2027-01-18'), ['work', '', '', '', '', 0, false, 'NO TIME IN', 'tap']);
eq('the original taps are kept on the day', byD('2027-01-14').tap, { in: '8:00', out: '15:20' });
ok('the record cannot be sent while a day is open', /Fix \d+ day/.test(tap(ctx, 't-hr', 'sendDtr', { dtrNo: k.dtrNo }).message || ''));
const a = get(ctx, { action: 'getDtrs', period: '2027-01-A', token: 't-hr' });
r = tap(ctx, 't-hr', 'startDtrs', { period: '2027-01-A' });
const ka = get(ctx, { action: 'getDtrs', period: '2027-01-A', token: 't-hr' }).data.find(d => d.username === 'sales1');
eq('before the start (cutoff Dec 26 – Jan 10): the standard 8:00–5:00, the trial tap of Jan 8 not used', [ka.days.find(x => x.date === '2027-01-08').in1, ka.days.find(x => x.date === '2027-01-08').out1, ka.days.some(x => x.src)], ['8:00', '12:00', false]);

sec('7 · HR settles the open days; a refresh never undoes HR');
const edited = k.days.map(d => Object.assign({}, d));
edited.filter(d => d.remark === 'NO TIME IN').forEach(d => { d.type = 'absent'; d.remark = ''; });
Object.assign(edited.find(d => d.date === '2027-01-14'), { tap: { in: '6:00', out: '20:00' }, src: 'tap' });   // what a page sends about taps is not trusted
r = tap(ctx, 't-hr', 'saveDtr', { dtrNo: k.dtrNo, days: JSON.stringify(edited) });
k = rec(); byD = d => k.days.find(x => x.date === d);
eq('saved: the open days are absent, marked HR\'s', [r.success, byD('2027-01-18').type, byD('2027-01-18').src], [true, 'absent', 'hr']);
eq('  the taps stay the server\'s', byD('2027-01-14').tap, { in: '8:00', out: '15:20' });
eq('  an unchanged tapped day stays a tapped day', byD('2027-01-14').src, 'tap');
eq('  and now it can be sent', tap(ctx, 't-hr', 'sendDtr', { dtrNo: k.dtrNo }).success, true);
ok('a sent record takes no new taps', /Only a draft/.test(tap(ctx, 't-hr', 'refreshDtrFromTaps', { dtrNo: k.dtrNo }).message));

ctx = fresh();
at(ctx, '2027-01-20', '7:00');
tap(ctx, 't-hr', 'startDtrs', { period: '2027-01-B' });                    // HR starts early, on the 20th
k = rec(); byD = d => k.days.find(x => x.date === d);
eq('started mid-cutoff: the days from today on are open with no "NO TIME IN" yet', [byD('2027-01-19').remark, byD('2027-01-20').remark, byD('2027-01-21').remark], ['NO TIME IN', '', '']);
const e2 = k.days.map(d => Object.assign({}, d)); Object.assign(e2.find(d => d.date === '2027-01-19'), { type: 'leave', remark: 'SICK LEAVE' });
tap(ctx, 't-hr', 'saveDtr', { dtrNo: k.dtrNo, days: JSON.stringify(e2) });
at(ctx, '2027-01-21', '8:02'); tap(ctx, 't-kim', 'timeIn'); at(ctx, '2027-01-21', '17:01'); tap(ctx, 't-kim', 'timeOut');
at(ctx, '2027-01-26', '9:00');
r = tap(ctx, 't-hr', 'refreshDtrFromTaps', { dtrNo: k.dtrNo });
k = rec(); byD = d => k.days.find(x => x.date === d);
eq('"Update from time in and out" brings in the later taps', [r.success, byD('2027-01-21').in1, byD('2027-01-21').out2, byD('2027-01-22').remark], [true, '8:02', '17:01', 'NO TIME IN']);
eq('  the day HR changed (sick leave) is left alone', [byD('2027-01-19').type, byD('2027-01-19').remark, byD('2027-01-19').src], ['leave', 'SICK LEAVE', 'hr']);
eq('  a second update finds nothing new', tap(ctx, 't-hr', 'refreshDtrFromTaps', { dtrNo: k.dtrNo }).changed, 0);
eq('  management cannot update a record', tap(ctx, 't-mgmt', 'refreshDtrFromTaps', { dtrNo: k.dtrNo }).success, false);

sec('8 · the switch');
ctx = fresh({ 'Attendance Settings': [['Key', 'Value', 'Updated By', 'Updated At'], ['switch', 'off', 'Neil', '']] });
at(ctx, '2027-01-12', '8:00');
eq('switch off: no card', get(ctx, { action: 'getMyAttendance', token: 't-kim' }).on, false);
eq('  and no time in', tap(ctx, 't-kim', 'timeIn').off, true);
at(ctx, '2027-01-26', '9:00');
tap(ctx, 't-hr', 'startDtrs', { period: '2027-01-B' });
k = rec();
eq('  the record is the standard 8:00–5:00, as before A435', [k.days.find(x => x.date === '2027-01-18').in1, k.days.some(x => x.src)], ['8:00', false]);
ctx = fresh({ 'Attendance Settings': [['Key', 'Value', 'Updated By', 'Updated At'], ['start', new Date(2027, 1, 1), 'Neil', '']] });   // Sheets turned the text into a date
at(ctx, '2027-01-26', '9:00');
tap(ctx, 't-hr', 'startDtrs', { period: '2027-01-B' });
eq('a later start date (read back from a date cell): 2027-01-B is standard', rec().days.some(x => x.src), false);

console.log('\n' + (FAIL ? 'FAIL — ' + FAIL + ' of ' + N : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
