/* A439 — clients for today in the daily reports and the sheets that put a visit on the calendar: the pure half.
 *
 * Run:  node tests/flow/clients-today-report.js
 *
 * What it proves: a rep's day in the report counts exactly as the list itself does; nothing before the start day; no
 * amounts anywhere; text is escaped; only the rep, today, gets Update; what the 4:30 report fixed is shown when it differs;
 * Booked asks for its day; the wiring (one read, after the report is drawn, quiet when refused). Made-up names.
 */
const fs = require('fs'), path = require('path');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/', read = (f) => fs.readFileSync(D + f, 'utf8');
const m = require(D + 'js/clients-today-model.js');
Object.assign(global, m);
const { ctrHtml, ctrRead } = require(D + 'js/clients-today-report.js');
let N = 0, FAIL = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const eq = (l, a, b) => ok(l, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const R = (no, o) => Object.assign({ no, owner: 'Ana Reyes', company: 'Client ' + no, planned: '2027-01-05', purpose: 'Reconnect', status: 'Open', doneOn: '', tries: 0, via: '', outcome: '', note: '', nextDate: '', statusNote: '', source: 'Rep', amount: 245000 }, o || {});
const V = { no: 'VP-1', kind: 'Plant visit', date: '2027-01-05', time: '13:30', status: 'Draft', state: 'planned' };
const d = { success: true, today: '2027-01-05', start: '2027-01-04', workdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], holidays: [], people: ['Ana Reyes', 'Ben Cruz'], rows: [
  R('1', { status: 'Done', doneOn: '2027-01-05', via: 'Call', outcome: 'Reached', note: 'Wants <b>price</b>', nextDate: '2027-01-11' }), R('2', { planned: '2027-01-04', tries: 2 }), R('3', { purpose: 'Plant visit', visit: V }),
  R('4', { status: 'Taken off', doneOn: '2027-01-05', statusNote: 'Plant is closed' }), R('5', { status: 'Moved', doneOn: '2027-01-05', nextDate: '2027-01-08', statusNote: 'Asked' }), R('6', { planned: '2027-01-06' }), R('7', { owner: 'Ben Cruz' }), R('8', { status: 'Undone' })] };

const x = m.ctmReport(d, 'ana reyes', '2027-01-05'), day = m.ctmDay(d.rows.filter(r => r.owner === 'Ana Reyes'), '2027-01-05', d.today, d);
eq('the counts are the list\'s own', [x.total, x.updated, x.moved, x.noAnswer, x.off], [day.total, day.updated, day.moved.length, 1, 2]);
eq('  3 clients, 1 updated, 1 moved from Monday', [x.total, x.updated, x.moved], [3, 1, 1]);
ok('before the start day: nothing', m.ctmReport(d, 'Ana Reyes', '2026-12-30') === null && m.ctmReport(null, 'Ana Reyes', '2027-01-05') === null);
eq('what the 4:30 report fixes', m.ctmReportSnap(x), { total: 3, updated: 1, moved: 1, noAnswer: 1, noUpdate: 1 });

const mine = ctrHtml(x, { own: true, name: 'Ana Reyes', day: '2027-01-05', today: '2027-01-05' }), hr = ctrHtml(x, { rep: true, name: 'Ana Reyes', day: '2027-01-05', today: '2027-01-05', sent: { total: 4, updated: 0 } });
ok('the rep, today: Update on each client still waiting', (mine.match(/class="sr-ctup"/g) || []).length === 2 && /clients-today\.html\?no=2"/.test(mine));
ok('a reader: no Update, the link opens that rep\'s list', !/sr-ctup/.test(hr) && /clients-today\.html\?user=Ana%20Reyes"/.test(hr));
ok('no amount in either', !/245|₱/.test(mine + hr));
ok('typed text is escaped', /Wants &lt;b&gt;price/.test(mine) && !/<b>price/.test(mine));
ok('the visit links to its calendar entry, with its time and where it stands', /calendar\.html\?date=2027-01-05&amp;id=VP-1">On the calendar<\/a> 1:30 PM · Planned/.test(mine));
ok('moved, no answer, taken off with the reason, moved on', /Moved from Mon · No answer 2 times/.test(mine) && /Taken off: Plant is closed/.test(mine) && /Moved to Fri 8 Jan: Asked/.test(mine));
ok('the 4:30 numbers when they differ', /When the 4:30 report was submitted: 0 of 4 updated/.test(hr) && !/submitted/.test(mine));
const past = ctrHtml(m.ctmReport(Object.assign({}, d, { today: '2027-01-06' }), 'Ana Reyes', '2027-01-05'), { own: true, name: 'Ana Reyes', day: '2027-01-05', today: '2027-01-06' });
ok('a past day: no Update, and the link opens that day', !/sr-ctup/.test(past) && /clients-today\.html\?day=2027-01-05"/.test(past) && /No update that day/.test(past));
const none = m.ctmReport(d, 'Mia Santos', '2027-01-05');
ok('nothing planned: the rep and a reader are told; someone without a list sees no section', /No clients planned for today yet/.test(ctrHtml(none, { own: true, day: '2027-01-05', today: '2027-01-05' })) &&
   /Nothing planned for this day/.test(ctrHtml(none, { rep: true, day: '2027-01-05', today: '2027-01-05' })) && ctrHtml(none, { day: '2027-01-05', today: '2027-01-05' }) === '' && ctrHtml(null, {}) === '');

const f = { no: '1', via: 'Call', outcome: 'Booked', clientRef: 'r' };
eq('Booked: what, then which day', [m.ctmLogParams(Object.assign({ booked: { kind: '', date: '' } }, f), d.today).error, m.ctmLogParams(Object.assign({ booked: { kind: 'Plant visit', date: '' } }, f), d.today).error,
  m.ctmLogParams(Object.assign({ booked: { kind: 'Online presentation', date: '2027-01-04' } }, f), d.today).error], ['Choose what was booked.', 'Choose the day of the visit.', 'That day has passed.']);
eq('  then it is sent with the update', JSON.parse(m.ctmLogParams(Object.assign({ nextDate: '2027-01-09', booked: { kind: 'Plant visit', date: '2027-01-12', time: '09:30' } }, f), d.today).params.booked), { kind: 'Plant visit', date: '2027-01-12', time: '09:30' });
ok('  another outcome sends no booking; a client outside the Client Book books without the calendar', !('booked' in m.ctmLogParams(Object.assign({}, f, { outcome: 'Reached', booked: { kind: 'Plant visit' } }), d.today).params) && !m.ctmLogParams(f, d.today).error);
ok('a visit from the calendar is not a plan of the day', !m.ctmPlanned([R('9', { source: 'Calendar' })], '2027-01-05') && m.ctmPlanned([R('9')], '2027-01-05'));
eq('the visit in words: its own day when the client waits from another', m.ctmVisitWord(R('9', { planned: '2027-01-04', visit: Object.assign({}, V, { status: 'Approved' }) })), 'Tue 5 Jan, 1:30 PM · Approved');

const gs = read('../apps-script/FlowAPI.gs'), list = (s) => (s.match(/\[([^\]]*)\]/) || [])[1].replace(/\s+/g, ' ');
eq('the page and the server know the same purposes', list(read('js/clients-today-model.js').match(/const CTM_PURPOSES = \[[^\]]*\]/)[0]), list(gs.match(/var CTD_PURPOSES = \[[^\]]*\]/)[0]));
const sr = read('js/sales-report.js'), td = read('js/team-daily-reports.js'), css = read('css/daily-report.css');
ok('one read, after the report is drawn; the team list reads only the day', /_srOpenDay\(SR_UI\.day\);\n  _srClientsRead\(\);/.test(sr) && (sr.match(/ctrRead\(/g) || []).length === 1 && /tdrRender\(\);\n  tdrLoadClients\(seq, day\);/.test(td) && /ctrRead\(\{ from: day, to: day \}\)/.test(td));
ok('the 4:30 report fixes the numbers', /_srWithClients\(srSnapshot\(n\.portal, n\.mine, day, SR_UI\.state\)\)/.test(sr));
ok('styles: under body.dh, no new colour, reduced motion and print kept', !/(^|\})\s*\.sr-ct/m.test(css) && !/#[0-9a-f]{3,6}/i.test(css.slice(css.indexOf('/* A439'))) && /prefers-reduced-motion[^}]*\.sr-ctbar/.test(css));
(async () => {
  global.postFlow = () => Promise.resolve({ success: false, message: 'Unknown action: getClientDay' });
  ok('refused or not deployed: quiet', await ctrRead({}) === null);
  global.postFlow = () => Promise.reject(new Error('x')); ok('no answer: quiet', await ctrRead({}) === null);
  console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : N + ' checks passed')); process.exit(FAIL ? 1 : 0);
})();
