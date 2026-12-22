/* A439 — clients for today linked with the calendar, and a visit marked done in the daily report (FlowAPI 214).
 *
 * Run:  node tests/flow/clients-today-links.js
 *
 * Neil, 22 Dec 2026: "can we connect this or link this to others like the calendar if selected as the purpose for
 * presentation or visit". One visit is one VisitPlans row and one row on the rep's list, whichever page made it; moving,
 * taking off, marking done and Undo go both ways; the director's approval is never skipped. Made-up clients.
 */
const { load, call } = require('./gasload');
const path = require('path');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, a, b) => ok(l, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sec = (t) => console.log('\n== ' + t + ' ==');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const who = (role, name, user) => ({ actorRole: role, actorName: name, actorUsername: user });
const REP = 'Ana Reyes', ANA = who('sales', REP, 'sales'), BEN = who('sales', 'Ben Cruz', 'sales2'), DIR = who('director', 'Dan Ramos', 'director'), HR = who('hr', 'Hana Reyes', 'hr');
function open(settings, extra) {
  const cb = [];
  for (let i = 1; i <= 25; i++) cb.push({ 'Client No': 'CB-' + i, 'Company': 'Client ' + i, 'Owner': REP, 'Archived At': '', 'Tier': 'Minor', 'Site Address': 'Plant ' + i + ', Laguna', 'Head Office Address': 'Office ' + i + ', Makati',
    'Contacts JSON': JSON.stringify([{ id: 'P' + i, name: 'Person ' + i, position: 'Buyer', primary: true, phones: ['0900'], emails: ['p' + i + '@example.com'] }]) });
  cb.push({ 'Client No': 'CB-90', 'Company': 'Ben Client', 'Owner': 'Ben Cruz', 'Archived At': '', 'Site Address': 'X' });
  const store = Object.assign({ ClientBook: cb, Quotations: [], VisitPlans: [], VisitPlanLog: [], ProofReports: [], ClientDay: [], ClientDayLog: [] }, extra || {});
  const set = Object.assign({ clientsTodayStart: '2027-01-04' }, settings || {});
  store.FlowSettings = Object.keys(set).map(k => ({ 'Key': k, 'Value': set[k] }));
  const c = load(GS, store); c.store = store;
  const VD = require('vm').runInContext('Date', c);   // the script's own Date: _dateStr asks instanceof
  c.at = (y, m, d, h, mi) => { const t = new Date(y, m - 1, d, h === undefined ? 10 : h, mi || 0); c._now = () => new VD(t.getTime()); require('vm').runInContext('Date', c).now = () => t.getTime(); };
  c.at(2027, 1, 4); return c;
}
const get = (c, a, more) => call(c, 'getClientDay', Object.assign({}, a || ANA, more || {}));
const chk = (c, a, more) => call(c, 'checkClientDay', Object.assign({}, a || ANA, more || {}));
const save = (c, e, a) => call(c, 'saveClientDay', Object.assign({ entries: JSON.stringify([].concat(e)) }, a || ANA));
const cal = (c, a) => call(c, 'getCalendar', Object.assign({ from: '2027-01-01', to: '2027-02-28' }, a || ANA)).visits;
let REF = 0;
const log = (c, no, via, outcome, more, a) => call(c, 'logClientDay', Object.assign({ no, via, outcome, clientRef: 'r' + (++REF) }, a || ANA, more || {}));
const add = (n, date, purpose, more) => Object.assign({ op: 'add', clientNo: 'CB-' + n, date, purpose: purpose || 'Reconnect', clientRef: 'a' + (++REF) }, more || {});
const plan = (c, o, a) => call(c, 'saveVisitPlan', Object.assign({ light: true }, o, a || ANA));
const entry = (c, n, date, kind, time) => plan(c, { plan: 'planned', entries: JSON.stringify([{ clientNo: 'CB-' + n, date, kind: kind || 'Plant visit', time: time || '', clientRef: 'e' + (++REF) }]) });
const vis = (c, no) => cal(c).find(v => v.no === no);
const byClient = (r, n) => r.rows.filter(x => x.clientNo === 'CB-' + n && x.status !== 'Undone').map(x => [x.planned, x.status, x.purpose]);
const lines = (c, day) => { const r = call(c, 'getProofReports', Object.assign({ from: day, to: day }, ANA)).data || []; return r[0] ? r[0].report.lines.filter(l => !l.voidedAt) : []; };

sec('a visit planned on the list is on the calendar');
{
  const c = open();
  let r = save(c, [add(1, '2027-01-05', 'Plant visit', { time: '09:30' }), add(2, '2027-01-06', 'Online presentation'), add(3, '2027-01-05')]);
  eq('three saved', [r.success, r.saved, r.message], [true, 3, 'Saved.']);
  const v = cal(c), a = r.results[0].row;
  eq('two calendar entries, both planned; the ordinary client makes none', v.map(x => [x.date, x.time, x.kind, x.company, x.state]), [['2027-01-05', '09:30', 'Plant visit', 'Client 1', 'planned'], ['2027-01-06', '', 'Online presentation', 'Client 2', 'planned']]);
  eq('each knows the other', [a.visit.no, a.visit.time, a.visit.state, v[0].onList], [v[0].no, '09:30', 'planned', a.no]);
  eq('retried: nothing doubled', [save(c, Object.assign(add(1, '2027-01-05', 'Plant visit'), { clientRef: 'a1' })).success, cal(c).length], [true, 2]);
  ok('the same visit again that day is refused', /on your list already/.test(save(c, add(1, '2027-01-05', 'Office visit')).message));
  ok('the same client may still be called that week', save(c, add(1, '2027-01-07')).success);
  const h = get(c, HR); ok('HR sees the visit, no amount', h.rows.find(x => x.no === a.no).visit.kind === 'Plant visit' && !('amount' in h.rows[0]), h.rows[0]);
  // a customer outside the Client Book
  const c2 = open(null, { Quotations: [{ 'Quotation No': 'Q-1', 'Customer': 'Outside Co.', 'Created By': REP, 'Salesperson': REP, 'Status': 'Sent', 'Total': 5 }] });
  ok('not in the Client Book: asked to add it first', /Client Book first/.test(save(c2, { op: 'add', clientNo: '', quotes: ['Q-1'], date: '2027-01-05', purpose: 'Plant visit', clientRef: 'z' }).message));
}

sec('a visit already on the calendar that day is used, not doubled');
{
  const c = open({ clientsToday: 'off' });
  const e = entry(c, 1, '2027-01-05', 'Office visit');
  ok('made on the calendar while the list is off', e.success, e);
  c.store.FlowSettings.forEach(s => { if (s.Key === 'clientsToday') s.Value = 'on'; });
  const r = save(c, add(1, '2027-01-05', 'Office visit'));
  eq('linked to it', [r.success, cal(c).length, r.results[0].row.visit.no], [true, 1, cal(c)[0].no]);
  save(c, { op: 'drop', no: r.results[0].no });
  eq('Undo of the add leaves the entry it did not make', cal(c)[0].state, 'planned');
  const r2 = save(c, add(2, '2027-01-05', 'Plant visit'));
  save(c, { op: 'drop', no: r2.results[0].no });
  eq('Undo of an add that made its entry takes it off the calendar', cal(c).filter(v => v.clientNo === 'CB-2' && v.state !== 'cancelled').length, 0);
}

sec('a visit planned on the calendar is on the list');
{
  const c = open();
  entry(c, 1, '2027-01-06'); entry(c, 2, '2027-01-20', 'Online presentation');
  let l = get(c);
  eq('this week: on the list at once; two weeks on: not yet', [byClient(l, 1), byClient(l, 2)], [[['2027-01-06', 'Open', 'Plant visit']], []]);
  eq('marked as from the calendar', l.rows[0].source, 'Calendar');
  c.at(2027, 1, 11); l = chk(c);
  eq('when its week can be planned, the check brings it', byClient(l, 2), [['2027-01-20', 'Open', 'Online presentation']]);
  eq('checked again: once', byClient(chk(c), 2).length, 1);
  c.at(2027, 1, 20);
  eq('a visit alone does not stop the day from being filled, and it is inside the 10', [chk(c, ANA, { fill: true }).filled, get(c).rows.filter(x => x.planned === '2027-01-20').length], [9, 10]);
  eq('another rep sees nothing of it', get(c, BEN).rows.length, 0);
}

sec('one row per client and day: a visit takes the place of what was planned');
{
  const c = open();
  save(c, [add(1, '2027-01-06'), add(2, '2027-01-04')]);
  ok('added on the list for the same day: told to change the purpose', /on that day already\. Change its purpose to Plant visit/.test(save(c, add(1, '2027-01-06', 'Plant visit')).message) && !cal(c).length);
  const e = entry(c, 1, '2027-01-06', 'Office visit', '09:00');
  eq('planned on the calendar for the same day: the same row, now the visit', [e.success, byClient(get(c), 1), get(c).rows.find(x => x.clientNo === 'CB-1').visit.time], [true, [['2027-01-06', 'Open', 'Office visit']], '09:00']);
  c.at(2027, 1, 5); entry(c, 2, '2027-01-05', 'Plant visit');
  eq('waiting from yesterday, visited today: one row, still waiting from yesterday', byClient(get(c), 2), [['2027-01-04', 'Open', 'Plant visit']]);
  // a visit logged in the daily report itself
  const v = c.store.VisitPlans.find(x => x['Client No'] === 'CB-2'); v.Status = 'Approved';
  c.store.ProofReports.push({ 'Report No': 'P1', 'Date': '2027-01-05', 'User': REP, 'Role': 'sales', 'Kind': '', 'Updated At': new Date(2027, 0, 5, 9), 'Report JSON': JSON.stringify({ v: 2, visits: [], lines: [
    { id: 'x', loggedAt: new Date(2027, 0, 5, 9).toISOString(), type: 'Visit', company: 'Client 2', linkType: 'client', linkId: 'CB-2', result: 'Reached', note: 'Saw the kiln' }] }) });
  chk(c);
  eq('a visit logged in the daily report: done on the list and on the calendar', [byClient(get(c), 2)[0][1], vis(c, v['Visit Plan No']).state, v.Result], ['Done', 'done', v.Result]);
}

sec('moving goes both ways');
{
  const c = open();
  const r = save(c, add(1, '2027-01-06', 'Plant visit')), no = r.results[0].no, vno = r.results[0].row.visit.no;
  save(c, { op: 'move', no, date: '2027-01-07' });
  eq('moved on the list: the calendar follows', [vis(c, vno).date, vis(c, vno).onList], ['2027-01-07', no]);
  ok('Undo puts both back', save(c, { op: 'back', no }).success && vis(c, vno).date === '2027-01-06' && byClient(get(c), 1)[0][0] === '2027-01-06', [vis(c, vno), get(c).rows]);
  let m = plan(c, { visitPlanNo: vno, moveTo: '2027-01-08' });
  eq('moved on the calendar: the list follows, the same row', [m.success, byClient(get(c), 1)], [true, [['2027-01-08', 'Open', 'Plant visit']]]);
  c.at(2027, 1, 8);
  m = plan(c, { visitPlanNo: vno, moveTo: '2027-01-11' });
  eq('on its day: today keeps it as moved, the new day has it', [m.success, byClient(get(c), 1)], [true, [['2027-01-08', 'Moved', 'Plant visit'], ['2027-01-11', 'Open', 'Plant visit']]]);
  c.at(2027, 1, 13);
  const x = get(c).rows.find(z => z.clientNo === 'CB-1' && z.status === 'Open');
  eq('two days with no update: still waiting, from Monday', x.planned, '2027-01-11');
  save(c, { op: 'move', no: x.no, date: '2027-01-14', reason: 'Plant shutdown' });
  eq('moved from the list with a reason', [vis(c, vno).date, byClient(get(c), 1).pop()], ['2027-01-14', ['2027-01-14', 'Open', 'Plant visit']]);
  // confirmed by the client
  const sent = plan(c, { visitPlanNo: vno, clientNo: 'CB-1', kind: 'Plant visit', date: '2027-01-14', location: 'Plant', contactIds: '["P1"]', send: true });
  const st = c.store.VisitPlans[0].Status, y = get(c).rows.find(z => z.clientNo === 'CB-1' && z.status === 'Open');
  if (c._vpActual(st)) {
    ok('confirmed: a move asks why', save(c, { op: 'move', no: y.no, date: '2027-01-15' }).needsReason === true);
    save(c, { op: 'move', no: y.no, date: '2027-01-15', reason: 'Client asked' });
    eq('and it is planned again, to be confirmed for the new day', [vis(c, vno).date, vis(c, vno).state], ['2027-01-15', 'planned']);
  } else ok('the entry could be sent to the director', false, sent);
  // a clash
  entry(c, 1, '2027-01-18');
  const z = get(c).rows.find(q => q.clientNo === 'CB-1' && q.status === 'Open' && q.planned === '2027-01-15');
  ok('a day that has a visit to the same client already is refused', /already have a visit/.test(save(c, { op: 'move', no: z.no, date: '2027-01-18', reason: 'x y z' }).message));
}

sec('taking off and putting back go both ways');
{
  const c = open();
  const a = save(c, [add(1, '2027-01-06', 'Plant visit'), add(2, '2027-01-04', 'Office visit')]).results, v1 = a[0].row.visit.no, v2 = a[1].row.visit.no;
  save(c, { op: 'off', no: a[0].no });
  ok('taken off the list: off the calendar', !vis(c, v1) || vis(c, v1).state === 'cancelled', vis(c, v1));
  ok('Undo: on both again', save(c, { op: 'back', no: a[0].no }).success && vis(c, v1).state === 'planned');
  const x = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: v1 }, ANA));
  eq('removed on the calendar: taken off the list', [x.success, byClient(get(c), 1)[0][1]], [true, 'Taken off']);
  const y = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: v1, restore: true }, ANA));
  eq('restored there: back here', [y.success, byClient(get(c), 1)[0][1]], [true, 'Open']);
  eq('today\'s visit needs a reason', save(c, { op: 'off', no: a[1].no }).needsReason, true);
  save(c, { op: 'off', no: a[1].no, reason: 'Client is sick' });
  eq('the reason is on the calendar', c.store.VisitPlans.find(r => r['Visit Plan No'] === v2)['Cancel Reason'], 'Client is sick');
  c.at(2027, 1, 4, 10, 1); plan(c, { visitPlanNo: v1, moveTo: '2027-01-07' });
  save(c, { op: 'off', no: a[0].no }); c.store.VisitPlans.find(r => r['Visit Plan No'] === v1)['Updated At'] = new Date(2027, 0, 4, 10, 3);
  ok('changed on the calendar since: Undo is refused with the reason', /changed since/.test(save(c, { op: 'back', no: a[0].no }).message));
}

sec('the purpose changed to, between and from visits');
{
  const c = open();
  const no = save(c, add(1, '2027-01-05')).results[0].no;
  let r = save(c, { op: 'purpose', no, purpose: 'Plant visit', time: '14:00' });
  eq('to a visit: on the calendar', [r.success, cal(c).map(v => [v.date, v.time, v.kind])], [true, [['2027-01-05', '14:00', 'Plant visit']]]);
  r = save(c, { op: 'purpose', no, purpose: 'Online presentation' });
  eq('to another kind: the same entry', [r.success, cal(c).map(v => v.kind)], [true, ['Online presentation']]);
  r = save(c, { op: 'purpose', no, purpose: 'Reconnect' });
  eq('to a call: off the calendar, still on the list', [r.success, cal(c).filter(v => v.state === 'planned').length, r.results[0].row.visit || null, r.results[0].row.status], [true, 0, null, 'Open']);
}

sec('Booked: what the client agreed to goes on the calendar');
{
  const c = open();
  const a = save(c, [add(1, '2027-01-04', 'Set a visit or presentation'), add(2, '2027-01-04'), add(3, '2027-01-04')]).results;
  ok('a kind is needed', /what was booked/.test(log(c, a[0].no, 'Call', 'Booked', { booked: '{"date":"2027-01-07"}' }).message));
  ok('so is a day', !log(c, a[0].no, 'Call', 'Booked', { booked: '{"kind":"Plant visit"}' }).success && cal(c).length === 0);
  let r = log(c, a[0].no, 'Call', 'Booked', { booked: JSON.stringify({ kind: 'Plant visit', date: '2027-01-07', time: '10:00' }), note: 'Meet the planner' });
  eq('done, booked, on both pages', [r.success, r.row.status, r.booked.kind, r.booked.made, cal(c).map(v => [v.date, v.time, v.kind, v.state]), [r.next.planned, r.next.purpose, r.next.visit.no === r.booked.no]],
     [true, 'Done', 'Plant visit', true, [['2027-01-07', '10:00', 'Plant visit', 'planned']], ['2027-01-07', 'Plant visit', true]]);
  eq('the report line says when', lines(c, '2027-01-04').map(l => [l.type, l.result, l.nextDate, l.nextAction]), [['Call', 'Booked', '2027-01-07', 'Plant visit']]);
  const u = call(c, 'undoClientDay', Object.assign({ no: a[0].no }, ANA));
  eq('Undo: open again, off the calendar and off the list', [u.success, u.row.status, cal(c).filter(v => v.state === 'planned').length, byClient(get(c), 1), u.removed === r.next.no, lines(c, '2027-01-04').length], [true, 'Open', 0, [['2027-01-04', 'Open', 'Set a visit or presentation']], true, 0]);
  r = log(c, a[1].no, 'Call', 'Booked', { booked: JSON.stringify({ kind: 'Online presentation', date: '2027-02-10' }) });
  eq('far ahead: on the calendar now, on the list when its week comes', [r.success, r.next, cal(c).some(v => v.date === '2027-02-10')], [true, null, true]);
  r = log(c, a[2].no, 'Call', 'Booked');
  eq('an older page without the booking still saves', [r.success, r.booked], [true, null]);
}

sec('done: finished by the visit itself, approval never skipped, both ways');
{
  const c = open();
  const a = save(c, [add(1, '2027-01-04', 'Plant visit'), add(2, '2027-01-04', 'Online presentation'), add(3, '2027-01-06', 'Office visit'), add(4, '2027-01-04', 'Online presentation')]).results, V = a.map(x => x.row.visit.no);
  ok('a call does not finish a visit', /Say how the visit went/.test(log(c, a[0].no, 'Call', 'Reached').message));
  ok('nor before its day', /has not come yet/.test(log(c, a[2].no, 'Visit', 'Reached').message));
  let r = log(c, a[1].no, 'Online', 'Reached', { note: 'Good demo' });
  eq('an online presentation: done on the calendar', [r.success, vis(c, V[1]).state, c.store.VisitPlans.find(x => x['Visit Plan No'] === V[1]).Result], [true, 'done', 'Good demo']);
  const u = call(c, 'undoClientDay', Object.assign({ no: a[1].no }, ANA));
  eq('Undo: planned again', [u.success, vis(c, V[1]).state], [true, 'planned']);
  r = log(c, a[0].no, 'Visit', 'Reached', { note: 'Saw the plant' });
  eq('a plant visit never approved: done here, still planned there, and it says so', [r.success, r.row.status, vis(c, V[0]).state, /director's approval/.test(r.message)], [true, 'Done', 'planned', true]);
  // marked done on the calendar
  const row = c.store.VisitPlans.find(x => x['Visit Plan No'] === V[3]); row.Status = 'Confirmed';
  const before = lines(c, '2027-01-04').length;
  r = call(c, 'markVisitPlanDone', Object.assign({ visitPlanNo: V[3], result: 'Asked for a price' }, ANA));
  eq('marked done on the calendar: done on the list', [r.success, byClient(get(c), 4)], [true, [['2027-01-04', 'Done', 'Online presentation']]]);
  const l = lines(c, '2027-01-04').filter(x => x.company === 'Client 4');
  eq('and one line in the daily report', [r.inReport, lines(c, '2027-01-04').length - before, l.map(x => [x.type, x.result, x.note, x.linkId])], [true, 1, [['Online meeting', l[0] && l[0].result, 'Asked for a price', 'CB-4']]]);
  eq('checked again: nothing changes', [chk(c).settled, lines(c, '2027-01-04').length - before], [0, 1]);
}

sec('a call logged elsewhere does not finish a visit; a visit from before FlowAPI 214 is brought in');
{
  const c = open(null, { VisitPlans: [{ 'Visit Plan No': 'VP-old', 'Date': '2027-01-05', 'User': REP, 'Client No': 'CB-5', 'Company': 'Client 5', 'Location': 'Plant', 'Status': 'Approved', 'Kind': '' },
      { 'Visit Plan No': 'VP-gone', 'Date': '2027-01-05', 'User': REP, 'Client No': 'CB-6', 'Company': 'Client 6', 'Location': 'Plant', 'Status': 'Cancelled', 'Kind': '' },
      { 'Visit Plan No': 'VP-dec', 'Date': '2026-12-29', 'User': REP, 'Client No': 'CB-7', 'Company': 'Client 7', 'Location': 'Plant', 'Status': 'Approved', 'Kind': '' }] });
  let l = chk(c);
  eq('the approved visit is on the list; the cancelled one and one before the start day are not', l.rows.map(x => [x.company, x.planned, x.purpose, x.visit.state]), [['Client 5', '2027-01-05', 'Plant visit', 'actual']]);
  eq('the director\'s check brings nothing twice', chk(c, DIR).rows.length, 1);
  c.at(2027, 1, 5);
  c.store.ProofReports.push({ 'Report No': 'P1', 'Date': '2027-01-05', 'User': REP, 'Role': 'sales', 'Kind': '', 'Updated At': new Date(2027, 0, 5, 9), 'Report JSON': JSON.stringify({ v: 2, visits: [], lines: [
    { id: 'x', loggedAt: new Date(2027, 0, 5, 9).toISOString(), type: 'Call', company: 'Client 5', linkType: 'client', linkId: 'CB-5', result: 'Reached' }] }) });
  eq('the call: still open', chk(c).rows.filter(x => x.clientNo === 'CB-5').map(x => x.status), ['Open']);
  const no = get(c).rows[0].no, r = log(c, no, 'Visit', 'Reached', { note: 'Walked the line' });
  eq('an approved visit is marked done on the calendar', [r.success, vis(c, 'VP-old').state], [true, 'done']);
}

sec('rows made before the new column read and save as before');
{
  const c = open(null, { ClientDay: [{ 'No': 'CD-1', 'Owner': REP, 'Client No': 'CB-1', 'Company': 'Client 1', 'Planned For': '2027-01-04', 'Purpose': 'Reconnect', 'Status': 'Open', 'Source': 'Suggested', 'Created At': new Date(2026, 11, 22) }] });
  eq('no visit on it', 'visit' in get(c).rows[0], false);
  ok('updated as before', log(c, 'CD-1', 'Call', 'Reached').success);
  const off = open({ clientsToday: 'off' }); ok('switched off: the calendar works alone', entry(off, 1, '2027-01-05').success && !off.store.ClientDay.length);
}
console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : N + ' checks passed')); process.exit(FAIL ? 1 : 0);
