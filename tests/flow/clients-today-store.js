/* A438 — clients for today, the store (FlowAPI 213: getClientDay, checkClientDay, saveClientDay, logClientDay, undoClientDay).
 *
 * Run:  node tests/flow/clients-today-store.js
 *
 * Neil, 22 Dec 2026: 10 clients a day with a purpose and an outcome; a client with no answer or no update is on the next
 * day's list too ("for the next it will be 12 not just 10 until everything has an update"). Runs the real FlowAPI.gs through
 * its dispatcher and moves the clock day by day. Made-up clients.
 */
const { load, call } = require('./gasload');
const path = require('path');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, a, b) => ok(l, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sec = (t) => console.log('\n== ' + t + ' ==');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const who = (role, name, user) => ({ actorRole: role, actorName: name, actorUsername: user });
const GER = who('sales', 'Gerald Lucena', 'sales2'), KIM = who('sales', 'Kimberlyn Blones', 'sales1'), NEIL = who('director', 'Neil Estur', 'neil');
const HR = who('hr', 'Hana Reyes', 'hr'), ADMIN = who('admin', 'Ada Cruz', 'admin'), MGMT = who('management', 'Larry Estur', 'mgmt');
const T = (y, m, d, h, mi) => new Date(y, m - 1, d, h === undefined ? 10 : h, mi || 0);
const REP = 'Gerald Lucena';

function world(extra, settings) {
  const cb = [];
  for (let i = 1; i <= 30; i++) cb.push({ 'Client No': 'CB-' + i, 'Company': 'Client ' + String(i).padStart(2, '0') + ' Corp.', 'Owner': REP, 'Archived At': '', 'Tier': i <= 5 ? 'Major' : i <= 15 ? 'Minor' : 'Developing', 'Status': '',
    'Contacts JSON': JSON.stringify([{ name: 'Second', phones: [], emails: [] }, { name: 'Ana ' + i, position: 'Buyer', primary: true, phones: ['+63 900 000 00' + i], emails: ['ana' + i + '@example.com'] }]) });
  cb.push({ 'Client No': 'CB-90', 'Company': 'Kim Client', 'Owner': 'Kimberlyn Blones', 'Archived At': '', 'Tier': 'Major' });
  const store = Object.assign({ ClientBook: cb, Quotations: [], SalesOrders: [], PricingRequests: [], ClientBookLog: [], VisitPlans: [], ProofReports: [], QuotationEmails: [], ClientBookLinks: [], SalesCalls: [], ClientVisits: [], FollowUpPlan: [] }, extra || {});
  const set = Object.assign({ clientsTodayStart: '2027-01-04' }, settings || {});
  store.FlowSettings = Object.keys(set).map(k => ({ 'Key': k, 'Value': set[k] }));
  return store;
}
const Q = (no, customer, sent, total, extra) => Object.assign({ 'Quotation No': no, 'Customer': customer, 'Status': 'Sent', 'Total': total || 100000, 'Salesperson': REP, 'Created By': REP, 'Created At': sent, 'Date': sent, 'Sent At': sent, 'Result': '', 'Last Follow Up': '' }, extra || {});
function open(store) { const c = load(GS, store); c.at = (y, m, d, h, mi) => { const t = T(y, m, d, h, mi); c._now = () => new Date(t.getTime()); require('vm').runInContext('Date', c).now = () => t.getTime(); }; return c; }
const get = (c, a, more) => call(c, 'getClientDay', Object.assign({}, a, more || {}));
const chk = (c, a, more) => call(c, 'checkClientDay', Object.assign({}, a, more || {}));
const save = (c, a, entries) => call(c, 'saveClientDay', Object.assign({ entries: JSON.stringify(entries) }, a));
let REF = 0;
const log = (c, a, no, via, outcome, more) => call(c, 'logClientDay', Object.assign({ no, via, outcome, clientRef: 'r' + (++REF) }, a, more || {}));
const add = (n, date, more) => Object.assign({ op: 'add', clientNo: 'CB-' + n, date, purpose: 'Reconnect', clientRef: 'a' + (++REF) }, more || {});
/** The list of day d, as the page works it out: planned for d or before, not finished before d, not taken off before d. */
const onDay = (r, d) => r.rows.filter(x => x.status !== 'Undone' && x.planned <= d && (x.status === 'Open' || (x.doneOn || x.planned) >= d));

sec('10 planned, 2 with nothing or no answer: 12 the next day, and again until each has an update');
{
  const c = open(world()); c.at(2026, 12, 28);
  let r = save(c, GER, Array.from({ length: 10 }, (_, i) => add(i + 1, '2027-01-04')).concat(Array.from({ length: 10 }, (_, i) => add(i + 11, '2027-01-05')), Array.from({ length: 10 }, (_, i) => add(i + 21, '2027-01-08'))));
  eq('planned before the start day: 30 saved', [r.success, r.saved], [true, 30]);
  ok('a day before the start is refused', /starts on 4 Jan/.test(save(c, GER, [add(1, '2026-12-29')]).message));
  ok('before the start nothing can be logged here', /starts on 4 Jan/.test(log(c, GER, r.results[0].no, 'Call', 'Reached').message));
  c.at(2027, 1, 4);
  let l = get(c, GER), day = onDay(l, '2027-01-04');
  eq('Monday: 10', day.length, 10);
  for (let i = 0; i < 8; i++) { const x = log(c, GER, day[i].no, 'Call', 'Reached', { note: 'Talked' }); if (!x.success) ok('log ' + i, false, x); }
  let x = log(c, GER, day[8].no, 'Call', 'No answer');
  eq('No answer: it stays open, one try, last tried today', [x.success, x.row.status, x.row.tries, x.row.lastTry], [true, 'Open', 1, '2027-01-04']);
  c.at(2027, 1, 5); l = get(c, GER); day = onDay(l, '2027-01-05');
  eq('Tuesday: 12, the two first planned on Monday', [day.length, day.filter(z => z.planned < '2027-01-05').length], [12, 2]);
  const miss = day.filter(z => z.planned < '2027-01-05');
  x = log(c, GER, miss.find(z => z.tries === 1).no, 'Call', 'No answer');
  eq('tried twice', x.row.tries, 2);
  eq('Monday reads back as it was: 10 planned, 8 updated that day', [onDay(l, '2027-01-04').length, onDay(l, '2027-01-04').filter(z => z.status === 'Done').length], [10, 8]);
  day.filter(z => z.planned === '2027-01-05').forEach(z => log(c, GER, z.no, 'Visit', 'Reached'));
  c.at(2027, 1, 8); l = get(c, GER); day = onDay(l, '2027-01-08');
  eq('Friday: 10 + the same 2', day.length, 12);
  c.at(2027, 1, 11); l = get(c, GER);
  eq('Friday moves to Monday: all 12 still there', onDay(l, '2027-01-11').length, 12);
}

sec('outcomes: a message needs its next date, and comes back on it, once');
{
  const c = open(world()); c.at(2027, 1, 4);
  const r = save(c, GER, [add(1, '2027-01-04'), add(2, '2027-01-04'), add(3, '2027-01-04')]), no = r.results.map(x => x.no);
  let x = log(c, GER, no[0], 'Email', 'Message sent');
  eq('no next date: asked for', [x.success, x.needsDate], [false, true]);
  ok('a message is not "No answer"', !log(c, GER, no[0], 'Viber', 'No answer').success);
  ok('"Message sent" is not for a call', !log(c, GER, no[0], 'Call', 'Message sent', { nextDate: '2027-01-06' }).success);
  ok('the next date is after today', log(c, GER, no[0], 'Email', 'Message sent', { nextDate: '2027-01-04' }).needsDate === true);
  const p = Object.assign({ no: no[0], via: 'Email', outcome: 'Message sent', nextDate: '2027-01-09', note: 'Sent the brochure', clientRef: 'same' }, GER);
  x = call(c, 'logClientDay', p);
  eq('done today; back on Monday (the 9th is a Saturday), as Next date', [x.row.status, x.row.doneOn, x.next.planned, x.next.source, x.next.status], ['Done', '2027-01-04', '2027-01-11', 'Next date', 'Open']);
  eq('the same save again: nothing doubled', [call(c, 'logClientDay', p).duplicate, get(c, GER).rows.length], [true, 4]);
  ok('a client is on the list once at a time', /on your list already/.test(save(c, GER, [add(1, '2027-01-05')]).message));
  ok('the finished one cannot be updated again', /updated already/.test(log(c, GER, no[0], 'Call', 'Reached').message));
  x = log(c, GER, no[1], 'Call', 'Call back');
  ok('Call back needs its date', x.needsDate === true);
  const same = Object.assign({ op: 'add', clientNo: 'CB-9', date: '2027-01-05', purpose: 'Reconnect', clientRef: 'once' });
  save(c, GER, [same]); const again = save(c, GER, [same]);
  eq('an add retried: the same row', [again.success, again.results[0].duplicate, get(c, GER).rows.filter(z => z.clientNo === 'CB-9').length], [true, true, 1]);
  ok('Other needs its words', /purpose/i.test(save(c, GER, [add(10, '2027-01-05', { purpose: 'Other' })]).message));
}

sec('moving and taking off: a reason once the day has come, Undo, nothing deleted');
{
  const c = open(world()); c.at(2027, 1, 4);
  const no = save(c, GER, [add(1, '2027-01-04'), add(2, '2027-01-06'), add(3, '2027-01-06'), add(4, '2027-01-04')]).results.map(x => x.no);
  let r = save(c, GER, [{ op: 'off', no: no[0] }]);
  eq('today\'s client: a reason is needed', [r.success, r.needsReason], [false, true]);
  r = save(c, GER, [{ op: 'off', no: no[0], reason: 'Plant is closed' }]);
  eq('taken off, with the reason kept', [r.success, r.results[0].row.status, r.results[0].row.statusNote], [true, 'Taken off', 'Plant is closed']);
  r = save(c, GER, [{ op: 'back', no: no[0] }]);
  eq('Undo', [r.success, r.results[0].row.status, r.results[0].row.planned], [true, 'Open', '2027-01-04']);
  r = save(c, GER, [{ op: 'move', no: no[1], date: '2027-01-07' }]);
  eq('a coming client moves freely, the same row', [r.success, r.results[0].row.planned, r.results[0].no], [true, '2027-01-07', no[1]]);
  const dr = save(c, GER, [add(8, '2027-01-04')]).results[0].no;
  eq('an add just made is undone without a reason', [save(c, GER, [{ op: 'drop', no: dr }]).success, get(c, GER).rows.find(z => z.no === dr).status], [true, 'Undone']);
  ok('a weekend is refused', /not a working day/.test(save(c, GER, [{ op: 'move', no: no[1], date: '2027-01-09' }]).message));
  ok('too far ahead is refused', /too far ahead/.test(save(c, GER, [{ op: 'move', no: no[1], date: '2027-01-18' }]).message));
  ok('today\'s client moved: a reason', save(c, GER, [{ op: 'move', no: no[3], date: '2027-01-05' }]).needsReason);
  c.at(2027, 1, 5);
  ok('one waiting from yesterday cannot be moved to today, which would hide the wait', /on today's list already/.test(save(c, GER, [{ op: 'move', no: no[3], date: '2027-01-05', reason: 'Starting over' }]).message));
  c.at(2027, 1, 4);
  r = save(c, GER, [{ op: 'move', no: no[3], date: '2027-01-05', reason: 'Asked me to call tomorrow' }]);
  let l = get(c, GER);
  const m = l.rows.filter(x => x.clientNo === 'CB-4');
  eq('today keeps it as Moved, tomorrow has it as a new row', m.map(x => [x.status, x.planned, x.source]), [['Moved', '2027-01-04', 'Rep'], ['Open', '2027-01-05', 'Moved']]);
  r = save(c, GER, [{ op: 'back', no: no[3] }]); l = get(c, GER);
  eq('Undo of the move: one open row, today', l.rows.filter(x => x.clientNo === 'CB-4' && x.status === 'Open').map(x => x.planned), ['2027-01-04']);
  c.at(2027, 1, 4, 10, 20);
  save(c, GER, [{ op: 'off', no: no[0], reason: 'Closed' }]); c.at(2027, 1, 4, 10, 30);
  ok('after five minutes: too late', /too late/.test(save(c, GER, [{ op: 'back', no: no[0] }]).message));
  const many = save(c, GER, Array.from({ length: 21 }, (_, i) => add(i + 5, '2027-01-08')));
  eq('at most 20 on a day; the rest are told why', [many.saved, /already has 20/.test(many.message)], [20, true]);
}

sec('what is recorded elsewhere finishes a client by itself; a call nobody answered does not');
{
  const line = (id, no, h, more) => Object.assign({ id, loggedAt: T(2027, 1, 4, h).toISOString(), type: 'Call', company: 'x', linkType: 'client', linkId: no, result: 'Reached' }, more || {});
  const w = world({ ProofReports: [{ 'Report No': 'P1', 'Date': '2027-01-04', 'User': REP, 'Role': 'sales', 'Kind': '', 'Updated At': T(2027, 1, 4, 11), 'Report JSON': JSON.stringify({ v: 2, lines: [
    line('a', 'CB-1', 9, { note: 'Asked for a price', nextDate: '2027-01-07' }), line('b', 'CB-2', 9, { result: 'No answer' }), line('c', 'CB-3', 9, { voidedAt: T(2027, 1, 4, 10).toISOString() })], visits: [] }) }],
    PricingRequests: [{ 'PR No': 'PR-1', 'Customer': 'Client 04 Corp.', 'Salesperson': REP, 'Requested By': REP, 'Created At': T(2027, 1, 4, 13), 'Client Book No': 'CB-4' }],
    VisitPlans: [{ 'Visit Plan No': 'VP-1', 'Date': '2027-01-04', 'User': REP, 'Client No': 'CB-5', 'Status': 'Done', 'Done At': T(2027, 1, 4, 14) }] });
  const c = open(w); c.at(2027, 1, 4, 8);
  save(c, GER, [1, 2, 3, 4, 5, 6].map(n => add(n, '2027-01-04')));
  c.at(2027, 1, 4, 15);
  let r = chk(c, GER), by = {};
  r.rows.forEach(x => { if (x.status !== 'Undone' && !(by[x.clientNo] && x.source === 'Next date')) by[x.clientNo] = x; });
  eq('done: the logged call, the new purchase request, the visit', ['CB-1', 'CB-4', 'CB-5'].map(k => [by[k].status, by[k].via, by[k].statusNote]), [['Done', 'Call', 'Recorded elsewhere'], ['Done', 'New PR', 'Recorded elsewhere'], ['Done', 'Visit done', 'Recorded elsewhere']]);
  eq('its next date brings it back', r.rows.filter(x => x.clientNo === 'CB-1' && x.status === 'Open').map(x => x.planned), ['2027-01-07']);
  eq('no answer: still open, one try; a crossed-out line: open', [by['CB-2'].status, by['CB-2'].tries, by['CB-3'].status, by['CB-3'].tries], ['Open', 1, 'Open', 0]);
  r = chk(c, GER);
  eq('checked again: nothing more', [r.settled, r.rows.filter(x => x.clientNo === 'CB-2')[0].tries], [0, 1]);
  r = chk(c, NEIL, { user: REP });
  ok('the director\'s check reads the list and gets no suggestions', r.success && r.suggestions === undefined && r.may.edit === false);
}

sec('the suggestions: a promised date, a quotation due, other open quotations, then the longest not contacted');
{
  const w = world({ Quotations: [
    Q('2026-901', 'Client 06 Corp.', T(2026, 12, 21), 200000),        // day 14 = Mon 4 Jan
    Q('2026-902', 'Client 06 Corp.', T(2026, 12, 30), 90000),         // day 5 = Mon 4 Jan, the same client
    Q('2026-903', 'Client 07 Corp.', T(2026, 12, 21), 900000),        // the same date, a larger amount: first
    Q('2027-001', 'Outside Plant Inc.', T(2027, 1, 1), 50000),        // not in the Client Book; day 3 = Mon 4 Jan
    Q('2026-880', 'Client 08 Corp.', T(2026, 12, 21), 70000, { 'Result': 'Won' }),
    Q('2026-881', 'Client 09 Corp.', T(2026, 12, 21), 70000, { 'Status': 'Lost' })],
    PricingRequests: [{ 'PR No': 'PR-1', 'Customer': 'Client 01 Corp.', 'Salesperson': REP, 'Requested By': REP, 'Created At': T(2026, 12, 30), 'Client Book No': 'CB-1' },
                      { 'PR No': 'PR-2', 'Customer': 'Client 02 Corp.', 'Salesperson': REP, 'Requested By': REP, 'Created At': T(2026, 12, 21), 'Client Book No': 'CB-2' }] });
  w.ClientBook[10 - 1]['Next Step'] = 'Send the 2027 catalogue'; w.ClientBook[10 - 1]['Next Step Date'] = '2027-01-04';
  w.ClientBook[3 - 1].Status = 'On hold'; w.ClientBook[4 - 1].Status = 'No requirement now';
  const c = open(w); c.at(2027, 1, 4, 8);
  let r = chk(c, GER), s = r.suggestions;
  eq('the order', s.slice(0, 5).map(x => x.company), ['Client 10 Corp.', 'Client 07 Corp.', 'Client 06 Corp.', 'Outside Plant Inc.', 'Client 05 Corp.']);
  ok('the promised date says why', /Send the 2027 catalogue · 4 Jan/.test(s[0].reason), s[0]);
  eq('two quotations, one row, both named, the amount added', [s[2].quotes.length, s[2].amount, /^2 open quotations/.test(s[2].reason), s[2].purpose], [2, 290000, true, 'Follow up quotation']);
  eq('a customer outside the Client Book is marked', [s[3].clientNo, s[3].inBook, /2027-001 · day 3/.test(s[3].reason)], ['', false, true]);
  ok('updated in the last 7 days: left out; on hold and no requirement: left out', !s.some(x => ['CB-1', 'CB-3', 'CB-4'].includes(x.clientNo)));
  ok('won and lost quotations make no "Follow up quotation"', !s.some(x => ['CB-8', 'CB-9'].includes(x.clientNo) && x.quotes.length));
  ok('contacted two weeks ago comes after the Major never contacted', s.findIndex(x => x.clientNo === 'CB-2') > s.findIndex(x => x.clientNo === 'CB-5'));
  eq('no list was written by a read without fill', r.rows.length, 0);
  r = chk(c, GER, { fill: true });
  eq('an unplanned day is filled: 10, marked Portal, best first', [r.filled, r.rows.length, r.rows[0].source, r.rows[0].company, r.rows[0].planned], [10, 10, 'Portal', 'Client 10 Corp.', '2027-01-04']);
  ok('a filled client is no longer suggested', !r.suggestions.some(x => x.clientNo === 'CB-10'));
  eq('filled once', chk(c, GER, { fill: true }).filled, 0);
  const out = r.rows.find(x => x.company === 'Outside Plant Inc.');
  let x = log(c, GER, out.no, 'Call', 'Reached', { quotes: JSON.stringify(['2027-001']) });
  eq('its quotation gets the follow-up', [x.success, x.quotesUpdated], [true, ['2027-001']]);
  c.at(2027, 1, 9, 9);
  eq('a Saturday is not filled', chk(c, GER, { fill: true }).filled, 0);
  const c2 = open(world()); c2.at(2026, 12, 29); eq('before the start day nothing is filled', chk(c2, GER, { fill: true }).filled, 0);
  const c3 = open(world()); c3.at(2027, 1, 4); save(c3, GER, [add(30, '2027-01-04')]);
  eq('a day the rep planned (even one client) is left as they made it', chk(c3, GER, { fill: true }).filled, 0);
  const c4 = open(world()); c4.at(2027, 1, 4); chk(c4, NEIL, { fill: true });
  eq('only the rep\'s own opening fills it', get(c4, NEIL).rows.length, 0);
}

sec('the daily report gets the line once; an older open page cannot erase it; Undo');
{
  const w = world({ Quotations: [Q('2026-901', 'Client 01 Corp.', T(2026, 12, 21), 200000, { 'Last Follow Up': T(2026, 12, 28, 0), 'Follow Up Via': 'Call', 'Follow Up Status': 'Client is evaluating', 'Result': 'Pending', 'Result At': T(2026, 12, 28) }),
                                 Q('2026-902', 'Client 01 Corp.', T(2026, 12, 21), 1000, { 'Result': 'Won' })] });
  const c = open(w); c.at(2027, 1, 4, 9);
  const no = save(c, GER, [add(1, '2027-01-04'), add(2, '2027-01-04'), add(3, '2027-01-04')]).results.map(x => x.no);
  const reports = () => call(c, 'getProofReports', Object.assign({ from: '2027-01-04', to: '2027-01-04' }, GER)).data;
  const mine = JSON.stringify({ v: 2, am: { plan: 'My plan' }, pm: { blocker: '' }, bookings: [], lines: [{ id: 'L1', loggedAt: T(2027, 1, 4, 8, 30).toISOString(), type: 'Call', company: 'Typed', linkType: 'none', history: [] }], visits: [] });
  call(c, 'saveProofReport', Object.assign({ date: '2027-01-04', reportJson: mine, portalJson: '{"calls":1}' }, GER));
  let x = log(c, GER, no[0], 'Viber', 'Message sent', { nextDate: '2027-01-07', note: 'Asked for news', quotes: ['2026-901', '2026-902'], followUpStatus: 'Waiting for reply' });
  eq('saved, in the report; only the open quotation is touched', [x.success, x.inReport, x.quotesUpdated], [true, true, ['2026-901']]);
  let rep = reports(), l = rep[0].report.lines;
  eq('one report row, two lines; the new one is a Message for the client', [rep.length, l.length, l[1].type, l[1].result, l[1].linkType, l[1].linkId, l[1].company], [1, 2, 'Message', 'Message sent', 'client', 'CB-1', 'Client 01 Corp.']);
  eq('what the rep typed, and the portal numbers, are kept', [rep[0].report.am.plan, rep[0].portal.calls], ['My plan', 1]);
  const quo = () => call(c, 'getQuotations', NEIL), one = (r, n) => (r.data || []).find(q => String(q.quotationNo || q['Quotation No']) === n);
  let row = c._fugCols('Quotations', ['Quotation No', 'Result', 'Last Follow Up', 'Follow Up Via', 'Follow Up Status']);
  eq('the quotation\'s last follow-up', [c._lgDayOf(row[0]['Last Follow Up']), row[0]['Follow Up Via'], row[0]['Follow Up Status'], row[1]['Result']], ['2027-01-04', 'Viber', 'Waiting for reply', 'Won']);
  const old = call(c, 'saveProofReport', Object.assign({ date: '2027-01-04', reportJson: mine, portalJson: '{}' }, GER));
  eq('an older open page saves: the line is put back and handed to the page', [reports()[0].report.lines.length, old.kept.length, old.kept[0].id], [2, 1, l[1].id]);
  c.at(2027, 1, 4, 9, 3);
  x = call(c, 'undoClientDay', Object.assign({ no: no[0] }, GER));
  eq('Undo: open again, the day it would come back is gone', [x.success, x.row.status, x.row.outcome, get(c, GER).rows.filter(z => z.source === 'Next date' && z.status === 'Open').length], [true, 'Open', '', 0]);
  l = reports()[0].report.lines;
  ok('its line is crossed out, not deleted', l.length === 2 && l[1].voidedAt && /Undone/.test(l[1].voidReason));
  row = c._fugCols('Quotations', ['Quotation No', 'Result', 'Last Follow Up', 'Follow Up Via', 'Follow Up Status']);
  eq('the quotation has its earlier follow-up back', [c._lgDayOf(row[0]['Last Follow Up']), row[0]['Follow Up Via'], row[0]['Follow Up Status']], ['2026-12-28', 'Call', 'Client is evaluating']);
  const stale = JSON.parse(mine); stale.lines.push(Object.assign({}, l[1], { voidedAt: '', voidReason: '' }));
  call(c, 'saveProofReport', Object.assign({ date: '2027-01-04', reportJson: JSON.stringify(stale), portalJson: '{}' }, GER));
  ok('an older page cannot bring the crossed-out line back', !!reports()[0].report.lines.find(z => z.cd).voidedAt);
  log(c, GER, no[1], 'Call', 'Asked for a quotation', { note: 'Two torque wrenches' });
  log(c, GER, no[2], 'Online', 'Booked');
  l = reports()[0].report.lines.slice(-2);
  eq('a call keeps the report\'s own results; online is an online meeting', l.map(z => [z.type, z.result, z.note]), [['Call', 'Reached', 'Asked for a quotation. Two torque wrenches'], ['Online meeting', 'Booked', 'Reconnect']]);
  c.at(2027, 1, 4, 9, 30);
  ok('Undo after five minutes: refused', /too late/.test(call(c, 'undoClientDay', Object.assign({ no: no[1] }, GER)).message));
  const c2 = open(world()); c2.at(2027, 1, 4); const n2 = save(c2, GER, [add(1, '2027-01-04')]).results[0].no;
  log(c2, GER, n2, 'Call', 'Reached');
  eq('no report yet: one is made', call(c2, 'getProofReports', Object.assign({ from: '2027-01-04', to: '2027-01-04' }, GER)).data.map(z => [z.user, z.kind, z.report.lines.length]), [[REP, 'sales', 1]]);
}

sec('who sees what');
{
  const c = open(world({ Quotations: [Q('2026-901', 'Client 01 Corp.', T(2026, 12, 21), 200000)] })); c.at(2027, 1, 4);
  chk(c, GER, { fill: true }); save(c, KIM, [{ op: 'add', clientNo: 'CB-90', date: '2027-01-04', purpose: 'Reconnect', clientRef: 'k' }]);
  eq('a rep: their own only, whoever they name', [...new Set(get(c, KIM, { user: REP }).rows.map(x => x.owner))], ['Kimberlyn Blones']);
  [HR, ADMIN, MGMT, NEIL].forEach(a => { const r = get(c, a); eq(a.actorRole + ': both reps, read only', [r.success, [...new Set(r.rows.map(x => x.owner))].sort(), r.may.edit, r.people.length, r.book === undefined], [true, [REP, 'Kimberlyn Blones'], false, 2, true]);
    ok(a.actorRole + ' cannot change a list', !save(c, a, [add(20, '2027-01-05')]).success && !log(c, a, r.rows[0].no, 'Call', 'Reached').success && !call(c, 'undoClientDay', Object.assign({ no: r.rows[0].no }, a)).success); });
  ok('amounts: the director yes, HR no', get(c, NEIL).rows.some(x => x.amount === 200000) && get(c, HR).rows.every(x => x.amount === undefined));
  ['accounting', 'leadgen', 'marketing', 'warehouse'].forEach(x => ok(x + ' is refused', !get(c, who(x, 'X Y', 'x')).success && !chk(c, who(x, 'X Y', 'x')).success));
  const kimNo = get(c, KIM).rows[0].no;
  ok('a rep cannot touch another rep\'s client', !log(c, GER, kimNo, 'Call', 'Reached').success && !save(c, GER, [{ op: 'off', no: kimNo, reason: 'mine now' }]).success && /not in your Client Book/.test(save(c, GER, [{ op: 'add', clientNo: 'CB-90', date: '2027-01-05', purpose: 'Reconnect', clientRef: 'z' }]).message));
  const row = get(c, GER).rows.find(x => x.clientNo === 'CB-1');
  eq('the main contact is the primary one', [row.contact.name, row.contact.phone], ['Ana 1', '+63 900 000 001']);
}

sec('a client archived or given to another rep leaves; switched off');
{
  const w = world(), c = open(w); c.at(2027, 1, 4);
  save(c, GER, [add(1, '2027-01-04'), add(2, '2027-01-04'), add(3, '2027-01-04')]);
  const sh = c._sheet('ClientBook'), H = c.SCHEMA.ClientBook;
  sh.getRange(2, H.indexOf('Archived At') + 1, 1, 1).setValues([[T(2027, 1, 4)]]); sh.getRange(3, H.indexOf('Owner') + 1, 1, 1).setValues([['Kimberlyn Blones']]);
  eq('marked as left, so the page drops them', get(c, GER).rows.map(x => x.left), [true, true, false]);
  const o = open(world(null, { clientsToday: 'off' })); o.at(2027, 1, 4);
  ok('switched off: says so', /switched off/.test(get(o, GER).message));
}

console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : N + ' checks passed'));
process.exit(FAIL ? 1 : 0);
