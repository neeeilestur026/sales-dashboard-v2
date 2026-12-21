/* A434 — the calendar's pure model (dashboard/js/calendar-model.js): the four views, the filters, the words, who may do what,
 * the forms. Run:  node tests/flow/calendar-model.js
 */
const M = require('../../dashboard/js/calendar-model.js');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const T = '2027-03-02';   // a Tuesday
const LAST = '2027-12-31';
const V = (no, date, o) => Object.assign({ no, date, time: '', user: 'Gerald Lucena', clientNo: 'CB-1', company: no + ' Co', kind: 'Plant visit', location: 'Plant', status: 'Draft', state: 'planned', people: [], mine: true }, o || {});
const S = (no, start, end, o) => Object.assign({ shutdownNo: no, company: no + ' Mills', start, end, status: 'Confirmed', offer: [] }, o || {});

sec('1 · words');
{
  ok('day labels: today, tomorrow, yesterday, else short with the year only when it differs', M.calDayLabel(T, T) === 'Today' && M.calDayLabel('2027-03-03', T) === 'Tomorrow' &&
     M.calDayLabel('2027-03-01', T) === 'Yesterday' && M.calDayLabel('2027-03-09', T) === 'Tue 9 Mar' && M.calDayLabel('2028-01-04', T) === 'Tue 4 Jan 2028');
  ok('the long day for spoken labels', M.calLongDay(T) === 'Tuesday 2 March 2027');
  ok('week labels in one month, across months, across years', M.calWeekLabel('2027-03-01') === '1 – 7 Mar 2027' && M.calWeekLabel('2027-03-29') === '29 Mar – 4 Apr 2027' &&
     M.calWeekLabel('2027-12-27') === '27 Dec 2027 – 2 Jan 2028', [M.calWeekLabel('2027-03-01'), M.calWeekLabel('2027-03-29'), M.calWeekLabel('2027-12-27')]);
  ok('the clock', M.calClock('09:30') === '9:30 AM' && M.calClock('13:05') === '1:05 PM' && M.calClock('00:15') === '12:15 AM' && M.calClock('') === '');
  ok('the kind from Kind, else from the place (rows before A434)', M.calKey({ kind: 'Online presentation' }) === 'online' && M.calKey({ kind: '', location: 'Plant' }) === 'plant' &&
     M.calKey({ location: 'Head office' }) === 'office' && M.calKey({ location: 'Other' }) === 'office' && M.calKey({ location: 'Online' }) === 'online');
  ok('states in words: Planned, Sent back (with the note), Actual (with the director / approved / confirmed), Done',
     M.calStatus(V('a', T)).text === 'Planned' && M.calStatus(V('a', T, { status: 'Rejected', state: 'sentback', note: 'Wrong week' })).more === 'The director: Wrong week' &&
     /With the director/.test(M.calStatus(V('a', T, { status: 'Pending Director', state: 'actual' })).more) && /Approved/.test(M.calStatus(V('a', T, { status: 'Approved', state: 'actual' })).more) &&
     M.calStatus(V('a', T, { status: 'Confirmed', state: 'actual', kind: 'Online presentation' })).text === 'Actual' && M.calStatus(V('a', T, { status: 'Done', state: 'done' })).tone === 'done');
  ok('a chip speaks in full', M.calSpoken(V('North', T, { time: '09:30', company: 'Northpoint Cement' })) === 'Planned plant visit, Northpoint Cement, Tuesday 2 March 2027, 9:30 AM, Gerald Lucena');
  const p = M.calFromPlan({ visitPlanNo: 'VP-1', date: T, user: 'Gerald Lucena', clientNo: 'CB-1', company: 'X', location: 'Online', kind: '', contacts: [{ id: 'P1', name: 'R. Cruz' }], status: 'Confirmed' },
                          { role: 'sales', name: 'gerald lucena' });
  ok('a saved plan becomes a calendar entry (kind from the place, mine by name, state from status)', p.no === 'VP-1' && p.kind === 'Online presentation' && p.mine && p.state === 'actual' && p.people[0].name === 'R. Cruz', p);
}

sec('2 · who may do what');
{
  const can = (v, may) => M.calCan(v, may || {}, T);
  const planned = can(V('a', '2027-03-05'));
  ok('the rep\'s planned entry: move, confirm, remove; no done', planned.move && planned.confirm && planned.remove && !planned.done && !planned.back && !planned.cancel);
  const other = can(V('a', '2027-03-05', { mine: false }));
  ok('someone else\'s: nothing', !Object.keys(other).some(k => other[k]));
  const past = can(V('a', '2027-03-01'));
  ok('a planned entry whose day passed: remove only', !past.move && !past.confirm && past.remove);
  const sent = can(V('a', '2027-03-05', { status: 'Pending Director', state: 'actual' }), { decide: false });
  ok('actual, with the director: change, back to planned, cancel; no remove', sent.change && sent.back && sent.cancel && !sent.remove && !sent.move && !sent.done);
  const dir = can(V('a', '2027-03-05', { status: 'Pending Director', state: 'actual', mine: false }), { decide: true });
  ok('the director on a confirmed visit: decide and cancel', dir.decide && dir.cancel && !dir.back && !dir.change);
  ok('done from Approved or Confirmed once the day has come', can(V('a', T, { status: 'Approved', state: 'actual' })).done && can(V('a', '2027-03-01', { status: 'Confirmed', state: 'actual' })).done &&
     !can(V('a', '2027-03-05', { status: 'Approved', state: 'actual' })).done && !can(V('a', T, { status: 'Pending Director', state: 'actual' })).done);
  ok('a done visit: nothing', !Object.values(can(V('a', T, { status: 'Done', state: 'done' }))).some(Boolean));
}

sec('3 · filters and the count line');
{
  const vs = [V('a', T), V('b', T, { kind: 'Office visit', user: 'Kim Reyes', mine: false, status: 'Approved', state: 'actual' }), V('c', T, { kind: 'Online presentation', status: 'Done', state: 'done', purpose: 'Torque demo' }),
              V('d', T, { status: 'Rejected', state: 'sentback' })];
  const ss = [S('s1', '2027-03-01', '2027-03-04', { site: 'Kiln 2' }), S('s2', '2027-03-20', '2027-03-21', { archived: true })];
  const f = (o) => M.calFilter(vs, ss, o);
  ok('nothing chosen: every visit and the live shutdown', f({}).visits.length === 4 && f({}).shutdowns.length === 1);
  ok('types off: plant visits and shutdowns hidden', f({ types: { plant: false, shutdown: false } }).visits.map(v => v.no).join() === 'b,c' && !f({ types: { shutdown: false } }).shutdowns.length);
  ok('Planned = planned and sent back; Actual = actual and done', f({ show: 'planned' }).visits.map(v => v.no).join() === 'a,d' && f({ show: 'actual' }).visits.map(v => v.no).join() === 'b,c');
  ok('one rep narrows the visits, not the shutdowns', f({ rep: 'kim reyes' }).visits.map(v => v.no).join() === 'b' && f({ rep: 'kim reyes' }).shutdowns.length === 1);
  ok('search: purpose, kind words, the shutdown site', f({ q: 'torque' }).visits.map(v => v.no).join() === 'c' && f({ q: 'online' }).visits.length === 1 && f({ q: 'kiln' }).shutdowns.length === 1 && !f({ q: 'kiln' }).visits.length);
  ok('the count line', M.calCountLine(vs, ss, '2027-03-01', '2027-03-31') === '2 planned · 1 actual · 1 done · 1 shutdown' && M.calCountLine([], [], T, T) === 'Nothing on the calendar',
     M.calCountLine(vs, ss, '2027-03-01', '2027-03-31'));
}

sec('4 · the month');
{
  const vs = [V('a', T, { time: '13:00' }), V('b', T, { time: '09:00' }), V('c', T), V('d', T, { time: '08:00' }), V('e', '2027-03-31')];
  const g = M.calMonth('2027-03', vs, [S('s1', '2027-02-26', '2027-03-03')], { today: T, lastDay: LAST });
  const w1 = g.weeks[0], tue = w1.days[1];
  ok('March 2027 starts on a Monday: 5 rows from 1 March', g.weeks.length === 5 && w1.start === '2027-03-01' && g.label === 'March 2027');
  ok('a day shows three visits by time (no time last), the fourth counted', tue.date === T && tue.visits.map(v => v.no).join() === 'd,b,a' && tue.hidden === 1 && tue.total === 4, tue.visits.map(v => v.no));
  ok('the shutdown bar from February runs in from the left', w1.bars[0].no === 's1' && w1.bars[0].col === 0 && w1.bars[0].span === 3 && w1.bars[0].contL);
  ok('days before today are past; today to 31 Dec next year are open for a drop', w1.days[0].past && !w1.days[0].open && tue.open && tue.today);
  ok('the last day of the month has its visit', g.weeks[4].days[2].date === '2027-03-31' && g.weeks[4].days[2].visits[0].no === 'e');
  const dec = M.calMonth('2027-12', [], [], { today: T, lastDay: LAST });
  ok('nothing can be dropped past 31 December', dec.weeks[dec.weeks.length - 1].days.filter(d => d.date > LAST).every(d => !d.open));
}

sec('5 · the week, the year, the list');
{
  const vs = [V('a', T, { time: '10:00' }), V('b', '2027-03-04', { kind: 'Online presentation' }), V('c', '2027-03-09', { status: 'Approved', state: 'actual' }), V('d', '2027-04-14'),
              V('old', '2027-02-26', { status: 'Approved', state: 'actual' }), V('kim', '2027-02-25', { status: 'Confirmed', state: 'actual', mine: false })];
  const ss = [S('s1', '2027-03-03', '2027-03-05'), S('s2', '2027-02-20', '2027-03-02')];
  const w = M.calWeek('2027-03-01', vs, ss, { today: T, lastDay: LAST });
  ok('the week: Monday to Sunday, today marked, shutdowns on their days', w.days.length === 7 && w.days[1].today && w.days[3].shutdowns.map(s => s.shutdownNo).join() === 's1' &&
     w.days[1].shutdowns.map(s => s.shutdownNo).join() === 's2' && w.days[1].visits[0].no === 'a' && w.label === '1 – 7 Mar 2027');
  const y = M.calYear('2027', vs, ss, { today: T });
  const mar = y.months[2], d4 = mar.weeks[0].find(d => d.date === '2027-03-04');
  ok('the year: 12 months; a day knows its count, kinds and shutdown', y.months.length === 12 && mar.label === 'March' && d4.n === 1 && d4.kinds.join() === 'online' && d4.shut && mar.planned === 2 && mar.actual === 1, [mar.planned, mar.actual, d4]);
  ok('  a day of another month counts nothing', y.months[1].weeks[y.months[1].weeks.length - 1].filter(d => !d.inMonth).every(d => !d.n && !d.shut));
  const l = M.calList(vs, ss, { today: T });
  ok('the list: to mark done first (the rep\'s own passed actual visits only), then today, this week, next week, then by month',
     l.map(g => g.key).join() === 'due,today,week,next,m2027-04' && l[0].days[0].items.map(i => i.visit.no).join() === 'old', l.map(g => g.key + ':' + g.days.map(d => d.date + '/' + d.items.length).join('+')));
  ok('  a shutdown under way shows on today, one starting later on its first day, each with its range', l[1].days[0].items.some(i => i.shutdown && i.shutdown.shutdownNo === 's2' && i.range === '20 Feb – 2 Mar') &&
     l[2].days.find(d => d.date === '2027-03-03').items[0].shutdown.shutdownNo === 's1');
}

sec('6 · moving about and what to read');
{
  ok('titles', M.calTitle('month', T) === 'March 2027' && M.calTitle('week', T) === '1 – 7 Mar 2027' && M.calTitle('year', T) === '2027');
  ok('steps', M.calStep('month', T, 1) === '2027-04-01' && M.calStep('month', '2027-01-15', -1) === '2026-12-01' && M.calStep('week', T, 1) === '2027-03-08' && M.calStep('year', T, -1) === '2026-03-01');
  ok('a year is read with a week either side, inside the 400-day limit', M.calYearRange('2027').from === '2026-12-25' && M.calYearRange('2027').to === '2028-01-07' &&
     M.calDiff(M.calYearRange('2027').from, M.calYearRange('2027').to) <= 400);
  ok('the years a view needs: a month grid over New Year needs two', M.calYearsFor('month', '2027-12-01', T).join() === '2027,2028' && M.calYearsFor('month', '2027-03-01', T).join() === '2027' &&
     M.calYearsFor('week', '2027-12-29', T).join() === '2027,2028' && M.calYearsFor('year', '2027-06-01', T).join() === '2027');
  ok('the list reads this year and next', M.calYearsFor('list', T, T).join() === '2027,2028');
}

sec('7 · the forms');
{
  const client = { clientNo: 'CB-1', company: 'Northpoint Cement', siteAddress: 'Norzagaray, Bulacan', headOfficeAddress: '' };
  const plan = (o) => M.calPlanParams(Object.assign({ kind: 'Plant visit', date: '2027-03-10' }, o), 'client' in (o || {}) ? o.client : client, T, LAST);
  ok('a planned entry needs only the client, the kind and the day', JSON.stringify(plan({}).params) === JSON.stringify({ clientNo: 'CB-1', kind: 'Plant visit', date: '2027-03-10', time: '', purpose: '', light: true }), plan({}));
  ok('  each refusal says what to fix', /Choose the client/.test(M.calPlanParams({ kind: 'Plant visit', date: T }, null, T, LAST).error) && /what kind/.test(plan({ kind: 'Lunch' }).error) &&
     /passed/.test(plan({ date: '2027-03-01' }).error) && /up to 31 December 2027/.test(plan({ date: '2028-01-03' }).error) && /09:30/.test(plan({ time: '9.30' }).error), plan({ date: '2028-01-03' }));
  ok('  an online presentation keeps its link', plan({ kind: 'Online presentation', address: 'Teams' }).params.address === 'Teams');
  const conf = (o) => M.calConfirmParams(Object.assign({ kind: 'Plant visit', date: '2027-03-10', contactIds: ['P1'], visitPlanNo: 'VP-1' }, o), client, T, LAST);
  ok('client confirmed: a plant visit at the plant, the people, send', conf({}).params.location === 'Plant' && conf({}).params.send === true && conf({}).params.contactIds === '["P1"]' && conf({}).params.visitPlanNo === 'VP-1');
  ok('  no people: refused', /who you will meet/.test(conf({ contactIds: [] }).error));
  ok('  an office visit with no head office address: say so, or Other with an address', /No head office address/.test(conf({ kind: 'Office visit' }).error) &&
     conf({ kind: 'Office visit', location: 'Other', address: 'Hotel lobby, Makati' }).params.address === 'Hotel lobby, Makati' && /Type the address/.test(conf({ kind: 'Office visit', location: 'Other' }).error));
  ok('  an online presentation: Online, someone else is enough', conf({ kind: 'Online presentation', contactIds: [], someoneElse: 'The buyer' }).params.location === 'Online');
  ok('places for a kind', M.calPlaces('Plant visit', client).map(p => p.loc + (p.ok ? '' : '!')).join() === 'Plant,Other' && M.calPlaces('Office visit', client).map(p => p.loc + (p.ok ? '' : '!')).join() === 'Head office!,Other' &&
     !M.calPlaces('Online presentation', client).length);
  const a = V('a', '2027-03-05'), b = V('b', '2027-03-08', { clientNo: 'CB-1' });
  ok('a planned entry moves to an open day', M.calMoveCheck(a, '2027-03-09', T, LAST, [a, b]) === '');
  ok('  not onto the same client\'s day, a past day, past the last day, or when it is actual or not mine',
     /already have/.test(M.calMoveCheck(a, '2027-03-08', T, LAST, [a, b])) && /passed/.test(M.calMoveCheck(a, '2027-03-01', T, LAST, [a])) && /up to/.test(M.calMoveCheck(a, '2028-01-04', T, LAST, [a])) &&
     /confirmed/.test(M.calMoveCheck(V('x', '2027-03-05', { status: 'Approved', state: 'actual' }), '2027-03-09', T, LAST, [])) && /Only the rep/.test(M.calMoveCheck(V('x', '2027-03-05', { mine: false }), '2027-03-09', T, LAST, [])));
}

console.log('\n' + (FAIL ? 'FAIL — ' + FAIL + ' of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
