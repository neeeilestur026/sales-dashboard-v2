/* A422 — the daily time record store in Code.gs, run for real on the gasload-code stub. */
const fs = require('fs');
const path = require('path');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');

const GS = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const MODEL = fs.readFileSync(path.join(__dirname, '../../dashboard/js/dtr-model.js'), 'utf8');

sec('0 · Code.gs counts hours with the very same rules as the page');
{
  const a = GS.indexOf('// >>> dtr-model.js\n'), b = GS.indexOf('// <<< dtr-model.js');
  const copy = GS.slice(a + '// >>> dtr-model.js\n'.length, b).trim();
  const src = MODEL.slice(MODEL.indexOf('var DTR_TYPES'), MODEL.indexOf("if (typeof module !== 'undefined'")).trim();
  ok('the block between the markers is dtr-model.js, verbatim (re-copy it after changing the model)', a > 0 && b > a && copy === src);
}

function fresh() {
  const store = {
    Users: [['Username', 'Password', 'Role', 'Full Name']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['ESTUR', 'NEIL', 0, 0, 0, 'Active', 'Fixed', 50000, 0, 0, '', '', ''],
      ['DANDAN', 'CRYSTAL GAYLE', 700, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'admin', ''],
      ['SIMEON', 'ANGELICA', 650, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'hrmarketing', ''],
      ['BLONES', 'KIMBERLYN', 650, 0, 200, 'Active', '', 0, 0, 0, '', 'sales1', ''],
      ['FRANCISCO', 'ROJAN LEO', 650, 0, 200, 'Inactive', 'Hourly', 0, 0, 0, '', 'Acct2', ''],
      ['JULIAN', 'MARC KHENT', 600, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', '', ''],
    ],
    'Payroll Hours': [['Period', 'Employee', 'Date', 'Day Type', 'Hours'],
      ['2026-12-A', 'BLONES, KIMBERLYN', '2026-11-26', 'Regular', 5],          // to be replaced when Kim's DTR is filed
      ['2026-12-A', 'JULIAN, MARC KHENT', '2026-11-26', 'Regular', 8],         // someone else's: untouched
      ['2026-11-B', 'BLONES, KIMBERLYN', '2026-11-20', 'Regular', 8]],         // another cutoff: untouched
    'Payroll Holidays': [['Period', 'Date', 'Type'], ['2026-12-A', '2026-11-30', 'Regular']],
    'Payroll Approvals': [['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals JSON', 'Snapshot HTML']],
  };
  seedSession(store, 't-hr', 'hrmarketing', 'Angelica Simeon', 'hr');
  seedSession(store, 't-dir', 'Neil', 'Neil Estur', 'director');
  seedSession(store, 't-adm', 'admin', 'Crystal Gayle', 'admin');
  seedSession(store, 't-mgmt', 'manager', 'Larry Estur', 'management');
  seedSession(store, 't-kim', 'sales1', 'Kimberlyn Blones', 'sales');
  seedSession(store, 't-ger', 'sales2', 'Gerald Lucena', 'sales');
  const ctx = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
  ctx.__store = store;
  return ctx;
}
const get = (ctx, p) => JSON.parse(ctx.doGet({ parameter: p }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
const P = '2026-12-A';

const ctx = fresh(), S = ctx.__store;
sec('1 · who may read and start');
eq('a sales login cannot list the cutoff', get(ctx, { action: 'getDtrs', period: P, token: 't-kim' }).success, false);
eq('a write sent by GET is refused (POST only)', /POST/.test(get(ctx, { action: 'startDtrs', period: P, token: 't-hr' }).message || ''), true);
let r = post(ctx, { action: 'saveDtrSettings', token: 't-hr', rows: JSON.stringify([{ employee: 'DANDAN, CRYSTAL GAYLE', position: 'Purchasing Officer', workDays: 'Mon,Tue,Wed,Thu,Fri,Sat' }]) });
eq('HR saves Gayle\'s position and work days', r.success, true);
r = post(ctx, { action: 'startDtrs', period: P, token: 't-hr' });
eq('HR starts the cutoff: one draft per active hourly employee with a login (not the fixed, the inactive or the login-less)', r.made.length, 3);
eq('  starting again makes nothing (never two for one person and cutoff)', post(ctx, { action: 'startDtrs', period: P, token: 't-hr' }).made.length, 0);
let list = get(ctx, { action: 'getDtrs', period: P, token: 't-mgmt' });
eq('management reads them', list.data.map(d => d.employee).sort(), ['BLONES, KIMBERLYN', 'DANDAN, CRYSTAL GAYLE', 'SIMEON, ANGELICA']);
const dtr = name => get(ctx, { action: 'getDtrs', period: P, token: 't-dir' }).data.find(d => d.employee === name);
const gay = dtr('DANDAN, CRYSTAL GAYLE'), kim = dtr('BLONES, KIMBERLYN');
eq('Gayle works Mon–Sat: only the Sundays (Nov 29, Dec 6) are rest days', gay.days.filter(d => d.type === 'rest').map(d => d.date), ['2026-11-29', '2026-12-06']);
eq('  her position came from the settings', gay.position, 'Purchasing Officer');
eq('Kim (blank work days = Mon–Fri) rests on weekends', kim.days.filter(d => d.type === 'rest').length, 4);
eq('the payroll holiday (Nov 30) comes in named', kim.days.find(d => d.date === '2026-11-30').remark, 'REGULAR HOLIDAY');
eq('Kim\'s draft: 10 work days, the holiday unworked = 80 h', [kim.daysPresent, kim.totalHours], [10, 80]);
eq('a draft is not on Kim\'s own list yet', get(ctx, { action: 'getMyDtrs', token: 't-kim' }).data.length, 0);

sec('2 · HR edits, sends; the employee answers');
const kdays = kim.days.map(d => Object.assign({}, d));
kdays.find(d => d.date === '2026-12-01').in1 = '8:40';                                          // late
Object.assign(kdays.find(d => d.date === '2026-12-02'), { type: 'leave', remark: 'SERVICE INCENTIVE LEAVE' });
Object.assign(kdays.find(d => d.date === '2026-12-03'), { out2: '15:20' });
r = post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(kdays), position: 'Sales Executive' });
eq('HR saves: the server counts it (late still 8, leave 8, early out 6.33)', r.totals.hours, 78.33);
eq('  the position is remembered for next time', get(ctx, { action: 'getDtrs', period: P, token: 't-hr' }).eligible.find(e => e.employee === 'BLONES, KIMBERLYN').position, 'Sales Executive');
eq('a save missing a day is refused', post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(kdays.slice(1)) }).success, false);
const bad = kdays.map(d => Object.assign({}, d)); bad[0].out1 = '';
post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(bad) });
r = post(ctx, { action: 'sendDtr', token: 't-hr', dtrNo: kim.dtrNo });
eq('a record with a problem day cannot be sent', [r.success, r.problems.length], [false, 1]);
post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(kdays) });
eq('fixed, it is sent', post(ctx, { action: 'sendDtr', token: 't-hr', dtrNo: kim.dtrNo }).status, 'With employee');
eq('HR cannot change it while it is with the employee', post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(kdays) }).success, false);
eq('Kim now sees it on her own list', get(ctx, { action: 'getMyDtrs', token: 't-kim' }).data.map(d => d.dtrNo), [kim.dtrNo]);
eq('Gerald cannot answer Kim\'s record', post(ctx, { action: 'answerDtr', token: 't-ger', dtrNo: kim.dtrNo, answer: 'confirm' }).success, false);
eq('identity is the token\'s: naming another username changes nothing', post(ctx, { action: 'answerDtr', token: 't-ger', dtrNo: kim.dtrNo, answer: 'confirm', username: 'sales1', actorUsername: 'sales1' }).success, false);
eq('asking for a correction needs a note', post(ctx, { action: 'answerDtr', token: 't-kim', dtrNo: kim.dtrNo, answer: 'correct' }).success, false);
eq('Kim confirms', post(ctx, { action: 'answerDtr', token: 't-kim', dtrNo: kim.dtrNo, answer: 'confirm' }).status, 'Confirmed');

post(ctx, { action: 'sendDtr', token: 't-hr', dtrNo: gay.dtrNo });
eq('Gayle asks for a correction, with her note', post(ctx, { action: 'answerDtr', token: 't-adm', dtrNo: gay.dtrNo, answer: 'correct', note: 'Dec 5 I was on leave' }).status, 'Correction asked');
eq('  then HR can change it again', post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: gay.dtrNo, days: JSON.stringify(gay.days) }).success, true);

sec('3 · filing fills the payroll hours (that employee, that cutoff, nothing else)');
eq('filing something not confirmed files nothing at all', post(ctx, { action: 'fileDtrs', token: 't-hr', dtrNos: JSON.stringify([kim.dtrNo, gay.dtrNo]) }).success, false);
eq('  (Kim is still Confirmed)', dtr('BLONES, KIMBERLYN').status, 'Confirmed');
r = post(ctx, { action: 'fileDtrs', token: 't-hr', dtrNos: JSON.stringify([kim.dtrNo]) });
eq('HR files Kim\'s', r.filed, [kim.dtrNo]);
const hrs = () => S['Payroll Hours'].slice(1);
const kimA = hrs().filter(x => x[0] === P && x[1] === 'BLONES, KIMBERLYN');
eq('Kim\'s Payroll Hours for the cutoff are now the DTR (10 days with hours; the 5 h row is gone)', [kimA.length, kimA.reduce((t, x) => t + x[4], 0)], [10, 78.33]);
ok('  Dec 3 is 6.33, Dec 1 (late) is 8, the leave day is 8', kimA.find(x => x[2] === '2026-12-03')[4] === 6.33 && kimA.find(x => x[2] === '2026-12-01')[4] === 8 && kimA.find(x => x[2] === '2026-12-02')[4] === 8);
ok('  someone else\'s row and Kim\'s other cutoff are untouched', hrs().some(x => x[1] === 'JULIAN, MARC KHENT' && x[4] === 8) && hrs().some(x => x[0] === '2026-11-B' && x[1] === 'BLONES, KIMBERLYN'));
eq('HR cannot change a filed record', /only the director/.test(post(ctx, { action: 'saveDtr', token: 't-hr', dtrNo: kim.dtrNo, days: JSON.stringify(kdays) }).message), true);
const dfix = kdays.map(d => Object.assign({}, d)); dfix.find(d => d.date === '2026-12-03').out2 = '17:00';
r = post(ctx, { action: 'saveDtr', token: 't-dir', dtrNo: kim.dtrNo, days: JSON.stringify(dfix) });
eq('the director can, and the payroll hours follow', [r.success, hrs().find(x => x[1] === 'BLONES, KIMBERLYN' && x[2] === '2026-12-03')[4]], [true, 8]);

sec('4 · who may print; the lock; the settings; the switch');
eq('Kim prints her own', get(ctx, { action: 'getDtrForPdf', dtrNo: kim.dtrNo, token: 't-kim' }).success, true);
eq('Gerald cannot print Kim\'s', get(ctx, { action: 'getDtrForPdf', dtrNo: kim.dtrNo, token: 't-ger' }).success, false);
eq('admin and management can', [get(ctx, { action: 'getDtrForPdf', dtrNo: kim.dtrNo, token: 't-adm' }).success, get(ctx, { action: 'getDtrForPdf', period: P, token: 't-mgmt' }).data.length], [true, 3]);
eq('a rep cannot print a whole cutoff', get(ctx, { action: 'getDtrForPdf', period: P, token: 't-kim' }).success, false);
eq('the sign-off names default to Neil Estur / Hilario Estur', get(ctx, { action: 'getDtrForPdf', dtrNo: kim.dtrNo, token: 't-adm' }).signOffs, { checkedBy: 'Neil Estur', approvedBy: 'Hilario Estur' });
eq('only the director changes them', [post(ctx, { action: 'saveDtrSettings', token: 't-hr', rows: '[]', checkedBy: 'X' }).success, post(ctx, { action: 'saveDtrSettings', token: 't-dir', rows: '[]', approvedBy: 'Hilario Estur Sr.' }).signOffs.approvedBy], [false, 'Hilario Estur Sr.']);
S['Payroll Approvals'].push([P, 'Nov 26 – Dec 10', 'Neil', '', 'Approved', 'Larry', '', '', '{}', '']);
eq('once the cutoff\'s payroll is approved, even the director cannot change it', post(ctx, { action: 'saveDtr', token: 't-dir', dtrNo: kim.dtrNo, days: JSON.stringify(dfix) }).locked, true);
eq('  and the list says locked', get(ctx, { action: 'getDtrs', period: P, token: 't-hr' }).locked, true);
ok('every step left a DTR Log row', S['DTR Log'].length >= 10, S['DTR Log'].length);
const off = makeCtx(Object.assign({}, S), { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret', dtr: 'off' });
eq('dtr=off: the list answers switched off', get(off, { action: 'getDtrs', period: P, token: 't-hr' }).off, true);

console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
process.exit(FAIL ? 1 : 0);
