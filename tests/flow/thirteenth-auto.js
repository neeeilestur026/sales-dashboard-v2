/* A431 — the 13th month worked out from approved payroll (Code.gs 11).
 *
 * Run:  node tests/flow/thirteenth-auto.js
 *
 * Neil, 20 Dec 2026: "make sure since start of dec 1st cutoff of 2026, till nov 2027 2nd cutoff, we are
 * automatically computing the 13th month right".
 *
 *   1. The year: 24 cutoffs by pay date, 15 December … 30 November (2027 = 2026-12-A … 2027-11-B).
 *   2. What counts: approved cutoffs only, basic pay only, ÷ 12; the rest named, never added.
 *   3. What is approved is what was sent: a submission carries its register rows, an approval is refused
 *      when the register changed afterwards, and the 13th month reads the approved rows.
 *   4. The finished year becomes the slips (the A425 rows), released as before.
 *
 * Runs the real Code.gs on gasload-code: no live sheet is read or written.
 */
const fs = require('fs');
const path = require('path');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const GS = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');

const REG_HEAD = ['Period', 'Employee', 'Basic Pay', 'Holiday Pay', 'OT Pay', 'Other Income', 'Gross Pay', 'Pag-IBIG', 'SSS', 'PhilHealth',
  'Advances', 'WTax', 'Total Deductions', 'Net Pay', 'Incentive', 'Salary Deduction'];
const APPR_HEAD = ['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals JSON', 'Snapshot HTML'];
/* a register row: basic, holiday pay and overtime kept apart, as the pay grid saves them */
const reg = (period, emp, basic, hol, ot) => [period, emp, basic, hol || 0, ot || 0, 0, basic + (hol || 0) + (ot || 0), 100, 0, 0, 0, 0, 100, basic + (hol || 0) + (ot || 0) - 100, 0, 0];
const appr = (period, status, rowsJson) => {
  const r = [period, 'Cutoff', 'Neil Estur', '2026-12-11 09:00:00', status, status === 'For Approval' ? '' : 'Larry Estur', status === 'For Approval' ? '' : '2026-12-12 10:00:00', '', '{}', '<p>paper</p>'];
  if (rowsJson !== undefined) r.push('', '', '', '', rowsJson);
  return r;
};
const ANG = 'SIMEON, ANGELICA', STEVE = 'JEPOLLO, JOHN STEVE', GER = 'LUCENA, GERALD', MIKA = 'RUFINO, CHLOE MIKAELLA', JAY = 'JEPOLLO, JAY RALPH', OLD = 'FRANCISCO, ROJAN LEO';

function fresh(register, approvals, extra) {
  const store = {
    Users: [['Username', 'Password', 'Role', 'Full Name'], ['sales4', 'x', 'sales', 'Mikaella Chloe Rufino'], ['sales2', 'x', 'sales', 'Gerald Lucena'], ['hrmarketing', 'x', 'hr', 'Angelica Simeon']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['SIMEON', 'ANGELICA', 675, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'hrmarketing', ''],
      ['JEPOLLO', 'JOHN STEVE', 923, 0, 0, 'Active', 'Fixed', 12000, 0, 0, '', '', ''],
      ['LUCENA', 'GERALD', 575, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'sales2', ''],
      ['RUFINO', 'CHLOE MIKAELLA', 550, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'sales4', ''],
      ['JEPOLLO', 'JAY RALPH', 675, 0, 200, 'Inactive', 'Hourly', 0, 0, 0, '', 'acct', ''],     // left during the year
      ['FRANCISCO', 'ROJAN LEO', 600, 0, 200, 'Inactive', 'Hourly', 0, 0, 0, '', '', ''],       // left before it began
    ],
    'Payroll Register': [REG_HEAD].concat(register || []),
    'Payroll Approvals': [APPR_HEAD].concat(approvals || []),
  };
  Object.assign(store, extra || {});            // a sheet must be in the store before the file loads
  seedSession(store, 't-dir', 'Neil', 'Neil Estur', 'director');
  seedSession(store, 't-mgmt', 'manager', 'Larry Estur', 'management');
  seedSession(store, 't-ger', 'sales2', 'Gerald Lucena', 'sales');
  seedSession(store, 't-mika', 'sales4', 'Mikaella Chloe Rufino', 'sales');
  const ctx = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
  ctx.__store = store;
  return ctx;
}
const get = (ctx, q) => JSON.parse(ctx.doGet({ parameter: q }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
/* run fn as if today were `iso` (the handlers called directly: a session's expiry is real time) */
function on(ctx, iso, fn) {
  const Real = ctx.Date, ms = new Real(iso + 'T10:00:00+08:00').getTime();
  ctx.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(ms); } static now() { return ms; } };
  try { return fn(); } finally { ctx.Date = Real; }
}
const person = (r, name) => (r.data || []).find(x => x.name === name);
const state = (r, p) => (r.periods.find(x => x.period === p) || {}).state;

sec('1 · the 13th month year is 24 cutoffs by pay date');
{
  const ctx = fresh();
  ok('CODE_VERSION is 16 (A441 and A440 carry A437, A435, A432)', /var CODE_VERSION = 16;/.test(GS));
  const w = ctx._m13Window(2027);
  eq('24 cutoffs', w.length, 24);
  eq('the first is the December 1st cutoff of 2026', [w[0].period, w[0].from, w[0].to, w[0].label], ['2026-12-A', '2026-11-26', '2026-12-10', 'Dec 2026 · 15th']);
  eq('then December 2nd cutoff', [w[1].period, w[1].from, w[1].to, w[1].label], ['2026-12-B', '2026-12-11', '2026-12-25', 'Dec 2026 · 30th']);
  eq('January 1st cutoff starts 26 December', [w[2].period, w[2].from, w[2].to], ['2027-01-A', '2026-12-26', '2027-01-10']);
  eq('the last is the November 2nd cutoff of 2027', [w[23].period, w[23].from, w[23].to, w[23].label], ['2027-11-B', '2027-11-11', '2027-11-25', 'Nov 2027 · 30th']);
  ok('December 2027 is NOT in 2027 (it opens 2028)', !w.some(x => /^2027-12/.test(x.period)) && ctx._m13Window(2028)[0].period === '2027-12-A');
  ok('no cutoff twice, in pay-date order', new Set(w.map(x => x.period)).size === 24 && w.every((x, i) => !i || w[i - 1].to < x.from));
  eq('coverage reads as dates', ctx._m13Coverage(2027), '26 Nov 2026 – 25 Nov 2027');
  eq('the labels are the ones the 2026 slips used', ctx._m13Window(2026)[0].label, 'Dec 2025 · 15th');
  eq('which year a day is in: 25 Nov closes one, 26 Nov opens the next', [ctx._m13YearOf('2026-11-25'), ctx._m13YearOf('2026-11-26'), ctx._m13YearOf('2026-12-20'), ctx._m13YearOf('2027-01-05'), ctx._m13YearOf('2027-11-25'), ctx._m13YearOf('2027-11-26')], [2026, 2027, 2027, 2027, 2027, 2028]);
}

sec('2 · who may read it and make the slips');
{
  const ctx = fresh();
  eq('a sales login cannot read it', get(ctx, { action: 'get13thMonthPay', year: '2027', token: 't-ger' }).success, false);
  eq('management cannot either', get(ctx, { action: 'get13thMonthPay', year: '2027', token: 't-mgmt' }).success, false);
  const r = get(ctx, { action: 'get13thMonthPay', year: '2027', token: 't-dir' });
  ok('the director reads it', r.success === true && r.year === 2027 && r.basis === 'approved' && r.coverage === '26 Nov 2026 – 25 Nov 2027' && r.periods.length === 24, r);
  ok('making the slips by GET is refused (POST only)', /POST/.test(get(ctx, { action: 'save13thMonthFromPayroll', year: '2027', token: 't-dir' }).message || ''));
  eq('a sales login cannot make the slips', post(ctx, { action: 'save13thMonthFromPayroll', year: 2027, token: 't-ger' }).success, false);
  eq('management cannot either', post(ctx, { action: 'save13thMonthFromPayroll', year: 2027, token: 't-mgmt' }).success, false);
  ok('with no year it answers for the year today is in', on(ctx, '2026-12-20', () => ctx.handleGet13thMonthPay({})).year === 2027 &&
     on(ctx, '2026-11-25', () => ctx.handleGet13thMonthPay({})).year === 2026);
}

sec('3 · only approved cutoffs count, basic pay only');
{
  const rows = [
    reg('2026-11-B', ANG, 9999), reg('2026-11-B', MIKA, 5500),                 // approved, but it is the LAST cutoff of 2026
    reg('2026-12-A', ANG, 6750, 675, 300), reg('2026-12-A', STEVE, 12000), reg('2026-12-A', GER, 5750), reg('2026-12-A', MIKA, 5500), reg('2026-12-A', JAY, 3375),
    reg('2026-12-B', ANG, 7000), reg('2026-12-B', STEVE, 12000), reg('2026-12-B', GER, 6000), reg('2026-12-B', MIKA, 5500),   // sent, waiting
    reg('2027-01-A', ANG, 6500), reg('2027-01-A', GER, 5000),                   // saved, never sent
    reg('2027-01-B', ANG, 6100),                                                // sent back
    reg('2027-12-A', ANG, 8888),                                                // approved, but it opens 2028
  ];
  const ctx = fresh(rows, [appr('2026-11-B', 'Approved'), appr('2026-12-A', 'Approved'), appr('2026-12-B', 'For Approval'),
    appr('2027-01-B', 'Rejected'), appr('2027-12-A', 'Approved')]);
  const r = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  ok('it answers', r.success === true, r);
  eq('one cutoff is approved, of 24', [r.approvedCutoffs, r.cutoffs, r.complete], [1, 24, false]);
  eq('each cutoff says where it stands', ['2026-12-A', '2026-12-B', '2027-01-A', '2027-01-B', '2027-02-A', '2027-02-B', '2027-11-B'].map(p => state(r, p)),
    ['approved', 'pending', 'saved', 'rejected', 'missing', 'future', 'future']);
  const a = person(r, ANG);
  eq('Angelica: the approved cutoff only (6,750), not holiday pay or overtime', [a.totalBasicPay, a.thirteenthMonth, a.periodsCount, a.monthsWorked], [6750, 562.5, 1, 1]);
  eq('  what is waiting is shown apart: 7,000 + 6,500 + 6,100 over 3 cutoffs', [a.waitingBasic, a.waitingCutoffs], [19600, 3]);
  eq('  her lines name the cutoff', a.lines, [{ period: '2026-12-A', label: 'Dec 2026 · 15th', basic: 6750 }]);
  ok('  November 2026 and December 2027 are not hers this year', a.totalBasicPay !== 6750 + 9999 && a.totalBasicPay !== 6750 + 8888);
  eq('a fixed salary is its own basic pay', [person(r, STEVE).totalBasicPay, person(r, STEVE).thirteenthMonth, person(r, STEVE).payType], [12000, 1000, 'Fixed']);
  eq('Mika: 5,500 ÷ 12', [person(r, MIKA).totalBasicPay, person(r, MIKA).thirteenthMonth], [5500, 458.33]);
  ok('someone who left during the year keeps what they earned', person(r, JAY) && person(r, JAY).thirteenthMonth === 281.25 && person(r, JAY).status === 'Inactive', person(r, JAY));
  ok('someone who left before it began is not listed', !person(r, OLD));
  eq('active people first, then by last name', r.data.map(x => x.lastName), ['JEPOLLO', 'LUCENA', 'RUFINO', 'SIMEON', 'JEPOLLO']);
  eq('the total is the sum of what is counted', r.total, Math.round((562.5 + 1000 + 479.17 + 458.33 + 281.25) * 100) / 100);
  eq('the approved cutoff totals its people and basic pay', [r.periods[0].people, r.periods[0].basic, r.periods[0].source], [5, 33375, 'register']);
  eq('  and says its dates', r.periods[0].range, '26 Nov 2026 – 10 Dec 2026');
  /* the old way read 2027-01-A … 2027-12-B, whatever the approval */
  const old = 6500 + 6100 + 8888;
  ok('the old calendar-year sum (' + old + ') is gone', a.totalBasicPay !== old);
  const r26 = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2026 }));
  eq('the same cutoff seen from 2026: November 2nd is its last', [state(r26, '2026-11-B'), person(r26, ANG).totalBasicPay, r26.coverage], ['approved', 9999, '26 Nov 2025 – 25 Nov 2026']);
  ok('a paid name not on the employee list is still counted', (() => {
    const c2 = fresh([reg('2026-12-A', 'GHOST, PERSON', 1200)], [appr('2026-12-A', 'Approved')]);
    const g = person(on(c2, '2027-02-20', () => c2.handleGet13thMonthPay({ year: 2027 })), 'GHOST, PERSON');
    return g && g.totalBasicPay === 1200 && g.status === 'Unknown';
  })());
}

sec('4 · what is approved is what was sent');
{
  const ctx = fresh();
  const save = (basic) => post(ctx, { action: 'savePayrollRegister', token: 't-dir', period: '2026-12-B',
    rows: JSON.stringify([{ employee: ANG, basicPay: basic, holidayPay: 0, otPay: 0, otherIncome: 0, pagibig: 100, sss: 0, philhealth: 0, advances: 0, wtax: 0 },
                          { employee: GER, basicPay: 6000, holidayPay: 0, otPay: 0, otherIncome: 0, pagibig: 100, sss: 0, philhealth: 0, advances: 0, wtax: 0 }]) });
  const submit = () => post(ctx, { action: 'submitPayrollForApproval', token: 't-dir', period: '2026-12-B', cutoffLabel: '2nd Cutoff', submittedBy: 'Neil Estur', totalsJSON: '{}', snapshotHtml: '<p>x</p>' });
  const decide = (d) => post(ctx, { action: 'decidePayrollApproval', token: 't-mgmt', rowIndex: ctx.__store['Payroll Approvals'].length, decision: d, approvedBy: 'Larry Estur', period: '2026-12-B', notes: '' });
  const A = () => ctx.__store['Payroll Approvals'];

  let s = save(7000);
  ok('saving a cutoff nobody sent: nothing to resubmit', s.success === true && s.resubmit === false, s);
  ok('submitting keeps the register rows with the paper (column 15)', submit().success === true && A()[0][14] === 'Pay Rows JSON' && JSON.parse(A()[1][14]).length === 2, A()[1]);
  eq('  the rows are the figures, by name', JSON.parse(A()[1][14]).map(x => [x.employee, x.basicPay, x.netPay]), [[GER, 6000, 5900], [ANG, 7000, 6900]]);
  ok('  the paid columns keep their places (11–14)', A()[0].slice(10, 14).join() === 'Paid Date,Paid Bank,Paid By,Paid At');

  s = save(7400);
  ok('saving it again while it waits says: submit it again', s.success === true && s.resubmit === true, s);
  let d = decide('Approved');
  ok('approving is refused: the register changed after it was sent', d.success === false && d.code === 'registerChanged' && /submit it again/.test(d.message), d);
  eq('  it is still waiting, nothing decided', [A()[1][4], A()[1][5], A()[1][6]], ['For Approval', '', '']);
  const mid = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  eq('  and the 13th month does not count it', [state(mid, '2026-12-B'), person(mid, ANG).totalBasicPay, person(mid, ANG).waitingBasic], ['pending', 0, 7400]);

  ok('submitted again', submit().success === true && A().length === 2 && JSON.parse(A()[1][14])[1].basicPay === 7400, A());
  s = save(7400);
  ok('saving the same figures again changes nothing to resubmit', s.resubmit === false, s);
  d = decide('Approved');
  ok('now it is approved', d.success === true && A()[1][4] === 'Approved', d);
  const done = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  eq('the 13th month counts the approved figures', [state(done, '2026-12-B'), person(done, ANG).totalBasicPay, person(done, ANG).thirteenthMonth, done.periods[1].source], ['approved', 7400, 616.67, 'approved']);
  ok('an approved cutoff can no longer be saved', /approved/.test(save(9000).message || ''));

  /* a hand edit in the spreadsheet after approval: the approved figures stand, and it is said */
  const R = ctx.__store['Payroll Register'];
  R.find(x => x[0] === '2026-12-B' && x[1] === ANG)[2] = 5000;
  const edited = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  eq('the register edited by hand after approval: still 7,400, and flagged', [person(edited, ANG).totalBasicPay, edited.periods[1].registerDiffers], [7400, true]);
  ok('  an untouched approved cutoff is not flagged', done.periods[1].registerDiffers === undefined);
}

sec('4b · rejecting, and a cutoff sent before Code.gs 11');
{
  const ctx = fresh([reg('2026-12-A', ANG, 6750), reg('2026-12-A', GER, 5750)], [appr('2026-12-A', 'For Approval')]);   // no rows kept
  const A = () => ctx.__store['Payroll Approvals'];
  const decide = (d) => post(ctx, { action: 'decidePayrollApproval', token: 't-mgmt', rowIndex: 2, decision: d, approvedBy: 'Larry Estur', period: '2026-12-A', notes: '' });
  ok('saving while an old submission waits: nothing kept to compare, no false alarm', ctx._payPendingChanged('2026-12-A') === false);
  const d = decide('Approved');
  ok('an older submission is approved as before', d.success === true && A()[1][4] === 'Approved', d);
  eq('  and its figures are kept from that moment', JSON.parse(A()[1][14]).map(x => [x.employee, x.basicPay]), [[GER, 5750], [ANG, 6750]]);
  const r = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  eq('  counted from the kept figures', [r.periods[0].source, person(r, ANG).totalBasicPay], ['approved', 6750]);

  const c2 = fresh([reg('2026-12-A', ANG, 6750)], [appr('2026-12-A', 'For Approval', JSON.stringify([{ employee: ANG, basicPay: 1, holidayPay: 0, otPay: 0, otherIncome: 0, grossPay: 1, totalDeductions: 0, netPay: 1, incentive: 0 }]))]);
  const rej = post(c2, { action: 'decidePayrollApproval', token: 't-mgmt', rowIndex: 2, decision: 'Rejected', approvedBy: 'Larry Estur', period: '2026-12-A', notes: 'wrong hours' });
  ok('sending it back is never blocked by a changed register', rej.success === true && c2.__store['Payroll Approvals'][1][4] === 'Rejected', rej);
  const r2 = on(c2, '2027-02-20', () => c2.handleGet13thMonthPay({ year: 2027 }));
  eq('  a cutoff sent back counts nothing', [state(r2, '2026-12-A'), person(r2, ANG).totalBasicPay], ['rejected', 0]);
}

sec('5 · the finished year becomes the slips');
{
  const win = fresh()._m13Window(2027).map(w => w.period);
  const rows = [], apprs = [];
  win.forEach((p, i) => {
    rows.push(reg(p, ANG, 6750), reg(p, STEVE, 12000), reg(p, GER, 5750 + i));
    if (i >= 20) rows.push(reg(p, MIKA, 5500));              // 4 cutoffs
    if (i < 3) rows.push(reg(p, JAY, 3000));                 // left early
    apprs.push(appr(p, 'Approved'));
  });
  const ctx = fresh(rows, apprs.slice(0, 23), { '13th Month Pay': [['Year', 'Employee', 'Name In File', 'Cutoffs', 'Total Basic', 'Thirteenth Month', 'Remarks', 'Lines JSON', 'Coverage', 'Imported At', 'Imported By', 'Source', 'Released At', 'Released By', 'Username'],
    [2026, MIKA, 'Mikaella Rufino', 1, 5500, 458.33, '', JSON.stringify([{ label: 'Nov 2026 · 30th', basic: 5500 }]), '26 Nov 2025 – 25 Nov 2026', '2026-12-12 19:30:00', 'Neil', '13th Month 2026.xlsx', '2026-12-20 09:14:00', 'Neil Estur (by Claude)', 'sales4']] });   // the last cutoff is not approved yet
  let s = post(ctx, { action: 'save13thMonthFromPayroll', year: 2027, token: 't-dir' });
  ok('refused while a cutoff is not approved, and it names it', s.success === false && s.code === 'incomplete' && s.open.length === 1 && s.open[0].period === '2027-11-B' && /Nov 2027 · 30th/.test(s.message), s);
  eq('  nothing was written', ctx.__store['13th Month Pay'].length, 2);

  ctx.__store['Payroll Approvals'].push(apprs[23]);
  const calc = on(ctx, '2027-11-27', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  eq('all 24 approved', [calc.approvedCutoffs, calc.complete], [24, true]);
  s = post(ctx, { action: 'save13thMonthFromPayroll', year: 2027, token: 't-dir' });
  ok('the slips are made', s.success === true && s.year === 2027 && s.count === 5, s);
  const T = ctx.__store['13th Month Pay'], y27 = T.filter(x => Number(x[0]) === 2027);
  const y26 = T.filter(x => Number(x[0]) === 2026);
  ok('the 2026 rows are untouched, release and all', y26.length === 1 && y26[0][5] === 458.33 && y26[0][12] === '2026-12-20 09:14:00' && y26[0][14] === 'sales4', y26);
  const ang = y27.find(x => x[1] === ANG);
  eq('Angelica: 24 cutoffs, 162,000, 13,500', [ang[3], ang[4], ang[5]], [24, 162000, 13500]);
  eq('  it says where the figures came from, and the dates', [ang[11], ang[8]], ['Approved payroll in the portal', '26 Nov 2026 – 25 Nov 2027']);
  eq('  the lines are the cutoffs in order', [JSON.parse(ang[7]).length, JSON.parse(ang[7])[0], JSON.parse(ang[7])[23]], [24, { label: 'Dec 2026 · 15th', basic: 6750 }, { label: 'Nov 2027 · 30th', basic: 6750 }]);
  eq('Mika: her 4 cutoffs', [y27.find(x => x[1] === MIKA)[3], y27.find(x => x[1] === MIKA)[5]], [4, 1833.33]);
  eq('the fixed salary: 288,000 ÷ 12, marked', [y27.find(x => x[1] === STEVE)[5], y27.find(x => x[1] === STEVE)[6]], [24000, 'Fixed salary']);
  eq('the one who left early: 9,000 ÷ 12', y27.find(x => x[1] === JAY)[5], 750);
  ok('nobody is released yet', y27.every(x => !x[12]));
  eq('the figures saved are the figures shown', y27.map(x => [x[1], x[5]]).sort(), calc.data.map(x => [x.name, x.thirteenthMonth]).sort());

  /* releasing and the employee's dashboard: the A425 path, unchanged */
  const imp = get(ctx, { action: 'get13thMonthImport', year: '2027', token: 't-dir' });
  ok('the saved year reads back like an import', imp.success === true && imp.rows.length === 5 && imp.source === 'Approved payroll in the portal', imp);
  const rel = post(ctx, { action: 'release13thMonth', year: 2027, employees: JSON.stringify([MIKA, GER]), token: 't-dir' });
  ok('released to the two hourly people named', rel.success === true, rel);
  const mine = get(ctx, { action: 'getMyPayslips', with13th: '1', token: 't-mika' });
  const slip = (mine.data || []).find(x => x.period === '2027-13M');
  ok('Mika sees her 2027 slip: 1,833.33 over 4 cutoffs, with the dates', slip && slip.slip.m13.thirteenth === 1833.33 && slip.slip.m13.lines.length === 4 &&
     slip.slip.m13.coverage === '26 Nov 2026 – 25 Nov 2027', mine.data);
  ok('  and still her 2026 one', (mine.data || []).some(x => x.period === '2026-13M' && x.slip.m13.thirteenth === 458.33), mine.data);
  ok('  Angelica, not released, sees none for 2027', (() => { seedSession(ctx.__store, 't-ang', 'hrmarketing', 'Angelica Simeon', 'hr');
     return !(get(ctx, { action: 'getMyPayslips', with13th: '1', token: 't-ang' }).data || []).some(x => x.period === '2027-13M'); })());
  s = post(ctx, { action: 'save13thMonthFromPayroll', year: 2027, token: 't-dir' });
  ok('made again with nothing changed: the releases are kept', s.success === true && s.keptReleases === 2 && s.clearedReleases === 0, s);
}

sec('6 · where it is registered');
{
  ok('the role gate lists it for the director only', /save13thMonthFromPayroll: \['director'\]/.test(GS));
  ok('it is POST only', /release13thMonth save13thMonthFromPayroll saveSalaryNotice moveSalaryNotice'\.split/.test(GS));
  const API = fs.readFileSync(path.join(__dirname, '../../dashboard/js/api.js'), 'utf8');
  ok('api.js sends it as a POST', /'save13thMonthFromPayroll'/.test(API));
  ok('the calendar-year sum is gone from Code.gs', !/yearPrefix/.test(GS.slice(GS.indexOf('function handleGet13thMonthPay'), GS.indexOf('function handleGet13thMonthPay') + 600)));
}

sec('7 · what the director\'s tab says (js/thirteenth-month.js, pure)');
{
  const M = require(path.join(__dirname, '../../dashboard/js/thirteenth-month.js'));
  eq('the year a day is in, as the backend has it', [new Date(2026, 10, 25), new Date(2026, 10, 26), new Date(2026, 11, 20), new Date(2027, 0, 5), new Date(2027, 10, 25), new Date(2027, 10, 26)].map(M.m13YearOf), [2026, 2027, 2027, 2027, 2027, 2028]);
  eq('the source name matches Code.gs', M.M13_PAY_SOURCE, 'Approved payroll in the portal');
  ok('  and Code.gs says the same', GS.indexOf("var M13_PAY_SOURCE = '" + M.M13_PAY_SOURCE + "';") > 0);
  const ctx = fresh([reg('2026-12-A', ANG, 6750), reg('2026-12-B', ANG, 7000), reg('2027-01-A', ANG, 6500), reg('2027-01-B', ANG, 6100), reg('2027-02-B', ANG, 6000)],
    [appr('2026-12-A', 'Approved'), appr('2026-12-B', 'For Approval'), appr('2027-01-B', 'Rejected')]);
  const res = on(ctx, '2027-02-20', () => ctx.handleGet13thMonthPay({ year: 2027 }));
  const sum = M.m13PaySummary(res, '2027-02-20');
  eq('1 of 24 approved, 1 waiting', [sum.approved, sum.of, sum.waiting, sum.complete], [1, 24, 1, false]);
  eq('24 squares, in order, each with its tone', [sum.cells.length, sum.cells.slice(0, 6).map(c => c.tone)], [24, ['ok', 'wait', 'late', 'late', 'late', '']]);
  ok('  a square says its cutoff, dates and standing', sum.cells[0].title === 'Dec 2026 · 15th (26 Nov 2026 – 10 Dec 2026): Approved', sum.cells[0]);
  eq('what is holding the year up, in words', sum.late.map(l => l.label + ': ' + l.says), [
    'Dec 2026 · 30th: sent, waiting for Management to approve it',
    'Jan 2027 · 15th: saved, not sent for approval',
    'Jan 2027 · 30th: sent back by Management, to correct and submit again',
    'Feb 2027 · 15th: no payroll recorded']);
  ok('a cutoff still being worked on (Feb 2nd, saved, not over) is not listed', !sum.late.some(l => /Feb 2027 · 30th/.test(l.label)) && sum.cells[5].tone === '');
  eq('nothing was changed by hand', sum.differs, []);
  eq('an empty answer is an empty summary', [M.m13PaySummary(null, '2027-01-01').of, M.m13PaySummary({}, '2027-01-01').cells.length], [0, 0]);

  const JS = fs.readFileSync(path.join(__dirname, '../../dashboard/js/thirteenth-month.js'), 'utf8');
  const DH = fs.readFileSync(path.join(__dirname, '../../dashboard/js/director-home.js'), 'utf8');
  const MG = fs.readFileSync(path.join(__dirname, '../../dashboard/js/management-home.js'), 'utf8');
  const HTML = fs.readFileSync(path.join(__dirname, '../../dashboard/director-payroll.html'), 'utf8');
  const CSS = fs.readFileSync(path.join(__dirname, '../../dashboard/css/director.css'), 'utf8');
  ok('the new view needs Code.gs 11, and the older backend keeps its own sum', /const AUTO_CODE = 11;/.test(JS) && /if \(code < AUTO_CODE\) \{ bar\(\); return _load13thFromPayroll\(\); \}/.test(JS));
  ok('the slips button shows only when the year is complete', /sum\.complete \? `<span class="m13-acts"><button type="button" class="btn-sm primary" data-m13make>/.test(JS));
  ok('  and it saves through save13thMonthFromPayroll', /action: 'save13thMonthFromPayroll', year: st\.year/.test(JS));
  ok('  replacing a file\'s figures is asked first', /if \(has && !fromPay\(\) && !\(await askReplace\(\)\)\) return;/.test(JS));
  ok('a slip before the year is complete says it is not final', /Not the final slip\./.test(JS));
  ok('the year list opens on the year being earned', /d\.getFullYear\(\) \+ \(m === 11 \|\| \(m === 10 && d\.getDate\(\) >= 26\) \? 1 : 0\)/.test(DH) && /' \(Dec ' \+ \(y - 1\) \+ ' – Nov ' \+ y \+ '\)'/.test(DH));
  ok('saving a cutoff that is waiting says: submit it again (not while submitting)', /if \(res\.resubmit && !submitting\)/.test(DH) && /await saveRegister\(cutoff, true\)/.test(DH));
  ok('Management is told why it was not approved', /res\.code === 'registerChanged'/.test(MG));
  ok('the page\'s note states the rule', /from the December 1st cutoff to the November 2nd cutoff, divided by 12/.test(HTML));
  ok('the strip is styled under body.dh, on the tokens, with no colour of its own', /body\.dh \.m13-strip/.test(CSS) && !/\.m13-(strip|mo|key|open)[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/.test(CSS));
}

console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
