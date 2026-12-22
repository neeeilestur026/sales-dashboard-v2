/* A440 — the Salary Adjustment Notice and the salary by cutoff: Code.gs, run for real on the gasload-code stub. */
const vm = require('vm');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const SECRET = 'server-secret';
const PNG = tag => 'iVBORw0KGgo' + Buffer.from('made-up signature of ' + tag).toString('base64');

function fresh() {
  const store = {
    Users: [['Username', 'Password', 'Role', 'Full Name'], ['hr9', 'x', 'hr', 'Ana Lim'], ['dir9', 'x', 'director', 'Ben Tan'], ['admin9', 'x', 'admin', 'Carla Go'],
      ['acct9', 'x', 'accounting', 'Mae Cruz'], ['sales9', 'x', 'sales', 'Tino Reyes']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['CRUZ', 'MAE', 575, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'acct9', ''],
      ['REYES', 'TINO', 650, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'sales9', ''],
      ['LIM', 'ANA', 700, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'hr9', ''],
      ['SANTOS', 'JUN', 0, 0, 0, 'Active', 'Fixed', 15000, 0, 0, '', '', ''],
    ],
    'Payroll Rate History': [['Recorded At', 'Employee', 'Field', 'Old Value', 'New Value', 'Change', 'Effective Date', 'Reason', 'Changed By'],
      ['2026-06-01T02:00:00.000Z', 'REYES, TINO', 'Daily Rate', 600, 650, 50, '2026-06-01', 'annual', 'Ben Tan']],
    'Payroll Approvals': [['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals JSON', 'Snapshot HTML']],
    'Employee Masterlist': [['Employee Name', 'Position', 'Department', 'Date Hired'], ['Mae D. Cruz', 'Accounting Associate', 'Accounting', ''], ['Tino Reyes', 'Sales Executive', 'Sales', '']],
  };
  seedSession(store, 't-hr', 'hr9', 'Ana Lim', 'hr');
  seedSession(store, 't-dir', 'dir9', 'Ben Tan', 'director');
  seedSession(store, 't-adm', 'admin9', 'Carla Go', 'admin');
  seedSession(store, 't-mae', 'acct9', 'Mae Cruz', 'accounting');
  seedSession(store, 't-tino', 'sales9', 'Tino Reyes', 'sales');
  const ctx = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: SECRET });
  ctx.__store = store;
  return ctx;
}
const get = (ctx, p) => JSON.parse(ctx.doGet({ parameter: p }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
const viaFlask = (ctx, b) => post(ctx, Object.assign({ sharedSecret: SECRET }, b));
const emp = (ctx, name) => get(ctx, { action: 'getPayrollEmployees', token: 't-dir' }).data.find(e => e.name === name);
const change = (ctx, name, over) => {
  for (const t = Date.now(); Date.now() < t + 3;) ;                        // two saves never share a time
  const e = emp(ctx, name);
  return post(ctx, Object.assign({ action: 'savePayrollEmployee', token: 't-dir', id: e.id, expectName: e.name, lastName: e.lastName, firstName: e.firstName, dailyRate: e.dailyRate,
    otherIncome: e.otherIncome, hdmfAmount: e.hdmfAmount, status: e.status, payType: e.payType, fixedAmount: e.fixedAmount, sssAmount: e.sssAmount, philhealthAmount: e.philhealthAmount, username: e.username }, over));
};
/* what the page does with rateSteps: the last step that has started by that cutoff */
const at = (e, field, period) => { const s = (e.rateSteps || {})[field]; return s ? s.filter(x => x.from <= period).pop().value : e[field]; };
const move = (ctx, t, no, act, note) => post(ctx, { action: 'moveSalaryNotice', token: t, no, act, note });
const list = (ctx, t) => get(ctx, { action: 'getSalaryNotices', token: t || 't-dir' });
const mine = (ctx, t) => get(ctx, { action: 'getMySalaryNotices', token: t }).data;

const ctx = fresh(), S = ctx.__store;
const L = list(ctx), THIS = L.thisCutoff, NEXT = L.nextCutoff, PREV = '2020-01-A';
const MAE = 'CRUZ, MAE', TINO = 'REYES, TINO', ANA = 'LIM, ANA', JUN = 'SANTOS, JUN';

sec('1 · the salary starts with a cutoff');
ok('this and next are neighbouring cutoffs', /^\d{4}-\d{2}-[AB]$/.test(THIS) && THIS < NEXT, L);
ok('a change recorded before this version has no steps: every cutoff as before', !emp(ctx, TINO).rateSteps);
let r = change(ctx, MAE, { dailyRate: 600, effectiveCutoff: NEXT, reason: 'annual', effectiveDate: '2026-01-01' });
eq('the save answers with what a notice would say', [r.success, r.salaryChange.employee, r.salaryChange.prevAmount, r.salaryChange.newAmount, r.salaryChange.newUnit, r.salaryChange.cutoff], [true, MAE, 575, 600, 'day', NEXT]);
const maeChange = r.salaryChange;
let e = emp(ctx, MAE);
eq('the row holds the new rate; the open cutoff keeps the old one, the next has the new', [e.dailyRate, at(e, 'dailyRate', PREV), at(e, 'dailyRate', THIS), at(e, 'dailyRate', NEXT), at(e, 'dailyRate', '2099-01-A')], [600, 575, 575, 600, 600]);
const hist = get(ctx, { action: 'getPayrollRateHistory', token: 't-dir', employee: MAE }).data[0];
eq('the history names the cutoff and its first day', [hist.effectiveCutoff, hist.effectiveDate], [NEXT, ctx.dtrPeriodRange(NEXT).from]);
r = change(ctx, MAE, { dailyRate: 620, effectiveCutoff: THIS });
e = emp(ctx, MAE);
eq('a later decision for this cutoff overtakes the one for the next', [at(e, 'dailyRate', PREV), at(e, 'dailyRate', THIS), at(e, 'dailyRate', NEXT)], [575, 620, 620]);
change(ctx, MAE, { dailyRate: 600, effectiveCutoff: NEXT });
e = emp(ctx, MAE);
eq('and another for the next adds to it', [at(e, 'dailyRate', PREV), at(e, 'dailyRate', THIS), at(e, 'dailyRate', NEXT)], [575, 620, 600]);
r = change(ctx, TINO, { payType: 'Fixed', fixedAmount: 18000, effectiveCutoff: NEXT });
e = emp(ctx, TINO);
eq('hourly to fixed from the next cutoff: this one is still hourly', [e.payType, at(e, 'payType', THIS), at(e, 'fixedAmount', THIS), at(e, 'payType', NEXT), at(e, 'fixedAmount', NEXT)], ['Fixed', 'Hourly', 0, 'Fixed', 18000]);
eq('  and the notice would say per day, then per cutoff', [r.salaryChange.prevAmount, r.salaryChange.prevUnit, r.salaryChange.newAmount, r.salaryChange.newUnit], [650, 'day', 18000, 'cutoff']);
ok('  its payslip for this cutoff still goes out', ctx._payTypeAt(ctx._rateSteps(), TINO, 'Fixed', THIS) === 'Hourly' && ctx._payTypeAt(ctx._rateSteps(), TINO, 'Fixed', NEXT) === 'Fixed');
const rowOf = n => S['Payroll Employees'].find(x => x[0] + ', ' + x[1] === n);
rowOf(TINO)[7] = 19000;
ok('a rate typed by hand in the sheet wins over the steps', !(emp(ctx, TINO).rateSteps || {}).fixedAmount); rowOf(TINO)[7] = 18000;
S['Payroll Approvals'].push([THIS, '', 'Ben Tan', '', 'Approved', 'M', '', '', '', '']);
r = change(ctx, JUN, { fixedAmount: 16000, effectiveCutoff: THIS });
ok('a cutoff whose payroll is approved is refused, and nothing is saved', r.success === false && r.approvedCutoff && emp(ctx, JUN).fixedAmount === 15000, r);
r = change(ctx, JUN, { fixedAmount: 16000, effectiveCutoff: NEXT });
eq('the next one is fine', [r.success, r.salaryChange.prevUnit, at(emp(ctx, JUN), 'fixedAmount', THIS)], [true, 'cutoff', 15000]);
const junChange = r.salaryChange;
S['Payroll Approvals'].pop();
r = change(ctx, ANA, { sssAmount: 500, effectiveCutoff: THIS });
ok('a contribution change offers no notice', r.success && !r.salaryChange, r);
r = change(ctx, ANA, { dailyRate: 720 });
ok('an older page (no cutoff sent) works as before', r.success && !(emp(ctx, ANA).rateSteps || {}).dailyRate);

sec('2 · the director fills it');
const P = list(ctx).people;
eq('the form fills by itself: position and department from the masterlist, never the title', [P[MAE].title, P[MAE].position, P[MAE].department, P[MAE].signer], ['', 'Accounting Associate', 'Accounting', 'hr']);
eq('HR\'s own notice is for the director to sign; someone without a login is marked', [P[ANA].signer, P[JUN].hasLogin], ['director', false]);
const body = Object.assign({ action: 'saveSalaryNotice', token: 't-dir' }, maeChange, { employee: MAE, prevAmount: 575, newAmount: 600, cutoff: NEXT, position: 'Accounting Associate', department: 'Accounting', type: 'merit' });
ok('HR cannot write one', post(ctx, Object.assign({}, body, { token: 't-hr' })).success === false);
ok('nor accounting', post(ctx, Object.assign({}, body, { token: 't-mae' })).success === false);
ok('the same salary twice is no notice', /same/.test(post(ctx, Object.assign({}, body, { newAmount: 575 })).message));
r = post(ctx, body);
eq('kept as a draft, numbered, saying what it lacks', [r.success, /^SAN-\d{4}-001$/.test(r.no), r.notice.status, r.lacks], [true, true, 'Draft', 'Choose Mr. or Ms. for the greeting.']);
const no = r.no;
eq('it cannot go without the greeting', move(ctx, 't-dir', no, 'send').message, 'Choose Mr. or Ms. for the greeting.');
r = post(ctx, Object.assign({}, body, { no, title: 'Ms.', type: 'other', typeOther: '=1+1' }));
eq('the draft is corrected, not doubled', [r.no, S['Salary Notices'].length, r.lacks], [no, 2, '']);
ok('typed text never becomes a formula', S['Salary Notices'][1][12] === "'=1+1");
post(ctx, Object.assign({}, body, { no, title: 'Ms.', type: 'merit' }));
ok('nobody else sees a draft', list(ctx, 't-hr').data.length === 0 && mine(ctx, 't-mae').length === 0);
ok('admin, accounting and sales cannot read the list', ['t-adm', 't-mae', 't-tino'].every(t => list(ctx, t).success === false));

sec('3 · HR signs and forwards');
ok('HR cannot sign what was not sent', move(ctx, 't-hr', no, 'sign').success === false);
r = move(ctx, 't-dir', no, 'send');
eq('sent to HR', [r.success, r.status, r.message], [true, 'With HR', 'Sent to HR.']);
let h = list(ctx, 't-hr').data[0];
eq('HR sees it, dated today, with no signature yet', [h.no, h.letterDate, Object.keys(h.sig)], [no, L.today, []]);
ok('the employee does not see it yet', mine(ctx, 't-mae').length === 0);
ok('and cannot open it', viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: 't-mae', no }).success === false);
r = move(ctx, 't-dir', no, 'recall'); eq('the director takes it back', r.status, 'Draft');
move(ctx, 't-dir', no, 'send');
r = move(ctx, 't-hr', no, 'sign');
ok('without a signature picture HR is asked for one', r.success === false && r.needSignature === true, r);
eq('the picture works for notices while the DTR switch is off', [get(ctx, { action: 'getMySignature', token: 't-hr' }).on, get(ctx, { action: 'getMySignature', token: 't-hr', use: 'notice' }).on], [false, true]);
eq('  saved through Flask only', [post(ctx, { action: 'saveMySignature', token: 't-hr', use: 'notice', image: PNG('ana'), consent: '1' }).success, viaFlask(ctx, { action: 'saveMySignature', token: 't-hr', use: 'notice', image: PNG('ana'), consent: '1' }).success], [false, true]);
ok('the director cannot sign for HR', move(ctx, 't-dir', no, 'sign').success === false);
r = move(ctx, 't-hr', no, 'return', '');
ok('returning needs a note', r.success === false);
r = move(ctx, 't-hr', no, 'return', 'The position is Senior Associate');
eq('returned to the director with the note', [r.status, list(ctx).data[0].note], ['Returned to director', 'The position is Senior Associate']);
post(ctx, Object.assign({}, body, { no, title: 'Ms.', position: 'Senior Associate' }));
move(ctx, 't-dir', no, 'send');
r = move(ctx, 't-hr', no, 'sign');
eq('HR signs: it is with the employee', [r.success, r.status, r.message, r.signed.by, r.signed.state, r.undoMs > 0], [true, 'With employee', 'Signed and forwarded to Mae Cruz.', 'Ana Lim', 'valid', true]);
eq('the signer\'s name is on it', list(ctx).data[0].signerName, 'Ana Lim');
r = move(ctx, 't-hr', no, 'undo');
eq('undone within 5 minutes', [r.status, mine(ctx, 't-mae').length], ['With HR', 0]);
move(ctx, 't-hr', no, 'sign');
ok('signing twice is refused', move(ctx, 't-hr', no, 'sign').success === false);
ok('the director cannot change it now', post(ctx, Object.assign({}, body, { no, title: 'Mr.' })).success === false);

sec('4 · the employee acknowledges');
let m = mine(ctx, 't-mae')[0];
eq('Mae sees her notice, signed', [m.no, m.status, m.sig.issued.state, m.newAmount, m.position], [no, 'With employee', 'valid', 600, 'Senior Associate']);
ok('  without the note between HR and the director', m.note === undefined && m.key === undefined);
ok('Tino sees nothing and cannot touch it', mine(ctx, 't-tino').length === 0 && move(ctx, 't-tino', no, 'acknowledge').success === false);
ok('HR and the director cannot acknowledge for her', move(ctx, 't-hr', no, 'acknowledge').success === false && move(ctx, 't-dir', no, 'acknowledge').success === false);
r = move(ctx, 't-mae', no, 'ask', 'Does this start this month?');
eq('she asks HR', [r.status, list(ctx, 't-hr').data[0].question], ['Question', 'Does this start this month?']);
r = move(ctx, 't-hr', no, 'reply', 'It starts with the next cutoff.');
eq('HR answers and it waits for her again', [r.status, mine(ctx, 't-mae')[0].reply], ['With employee', 'It starts with the next cutoff.']);
ok('she needs a picture first', move(ctx, 't-mae', no, 'acknowledge').needSignature === true);
viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', use: 'notice', image: PNG('mae'), consent: '1' });
r = move(ctx, 't-mae', no, 'acknowledge');
eq('she signs', [r.success, r.status, r.signed.by], [true, 'Acknowledged', 'Mae Cruz']);
r = move(ctx, 't-mae', no, 'undo'); eq('she may undo it', [r.status, r.notice.sig.received], ['With employee', undefined]);
r = move(ctx, 't-mae', no, 'acknowledge');
ok('a finished notice cannot be cancelled', move(ctx, 't-dir', no, 'cancel').success === false);
let pdf = viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: 't-dir', no });
eq('Flask gets both pictures for the PDF', [Object.keys(pdf.images).length, pdf.data.sig.issued.state, pdf.data.sig.received.state], [2, 'valid', 'valid']);
eq('a browser asking the script itself gets none', Object.keys(post(ctx, { action: 'getSalaryNoticeForPdf', token: 't-dir', no }).images).length, 0);
eq('Mae gets hers; Tino, admin do not', ['t-mae', 't-tino', 't-adm'].map(t => viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: t, no }).success), [true, false, false]);
const ref = pdf.data.sig.received.ref;
r = get(ctx, { action: 'verifyDtrSign', token: 't-hr', ref });
eq('the Ref can be checked by HR', [r.found, r.state, r.by, r.role, r.notice], [true, 'valid', 'Mae Cruz', 'received', true]);
eq('  not by admin (pay)', get(ctx, { action: 'verifyDtrSign', token: 't-adm', ref }).found, false);
const row = S['Salary Notices'][1], was = row[8];
row[8] = 6000;
eq('an amount changed by hand in the sheet breaks both signatures', Object.values(viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: 't-dir', no }).data.sig).map(x => x.state), ['changed', 'changed']);
row[8] = was;
change(ctx, MAE, { lastName: 'CRUZ-DIAZ' });
eq('a new surname: the history follows, the signed notice keeps the old name and its signatures', [get(ctx, { action: 'getPayrollRateHistory', token: 't-dir', employee: 'CRUZ-DIAZ, MAE' }).data.length, mine(ctx, 't-mae')[0].employee, mine(ctx, 't-mae')[0].sig.issued.state, at(emp(ctx, 'CRUZ-DIAZ, MAE'), 'dailyRate', THIS)], [3, MAE, 'valid', 620]);

sec('4b · A441: signed, it leaves her portal');
const H = S['Salary Notices'][0], c = k => H.indexOf(k), mr = S['Salary Notices'].find(x => String(x[c('Notice No')]) === no), at0 = mr[c('Answered At')];
eq('while it can be undone she still has it', mine(ctx, 't-mae').length, 1);
mr[c('Answered At')] = new Date(Date.now() - 6 * 60000).toISOString();
eq('after 5 minutes it is gone from her list', mine(ctx, 't-mae').length, 0);
r = viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: 't-mae', no });
eq('  the PDF too, and she is told who has it', [r.success, r.message, r.data], [false, 'HR keeps your signed salary notice. Ask HR for a copy.', undefined]);
eq('  and no step on it', ['undo', 'ask', 'acknowledge'].map(a => move(ctx, 't-mae', no, a, 'x').success), [false, false, false]);
eq('HR and the director keep it, signatures and PDF', ['t-hr', 't-dir'].map(t => [list(ctx, t).data.some(x => x.no === no && x.sig.received.state === 'valid'), viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: t, no }).success]), [[true, true], [true, true]]);
ok('someone else learns nothing from the message', /not your salary notice/.test(viaFlask(ctx, { action: 'getSalaryNoticeForPdf', token: 't-tino', no }).message));
vm.runInContext('SN_HIDE_SIGNED = false', ctx); eq('one switch brings it back', mine(ctx, 't-mae').length, 1); vm.runInContext('SN_HIDE_SIGNED = true', ctx);
mr[c('Answered At')] = at0;

sec('5 · HR\'s own notice, and someone without a login');
r = change(ctx, ANA, { dailyRate: 750, effectiveCutoff: NEXT });
const anaBody = Object.assign({ action: 'saveSalaryNotice', token: 't-dir' }, r.salaryChange, { title: 'Ms.', position: 'HR Officer', department: 'Human Resources', type: 'promotion' });
const anaNo = post(ctx, anaBody).no;
r = move(ctx, 't-dir', anaNo, 'send');
ok('the director needs a signature picture of their own', r.needSignature === true);
viaFlask(ctx, { action: 'saveMySignature', token: 't-dir', use: 'notice', image: PNG('ben'), consent: '1' });
r = move(ctx, 't-dir', anaNo, 'send');
eq('the director signs it: straight to Ana', [r.status, r.signed.by, r.notice.signerRole, r.notice.signerName], ['With employee', 'Ben Tan', 'director', 'Ben Tan']);
ok('it is not in HR\'s list, it is in Ana\'s own', !list(ctx, 't-hr').data.some(x => x.no === anaNo) && mine(ctx, 't-hr')[0].no === anaNo);
ok('Ana cannot sign it as HR', move(ctx, 't-hr', anaNo, 'sign').success === false);
move(ctx, 't-hr', anaNo, 'ask', 'Is the allowance the same?');
eq('her question goes to the director, who answers', [list(ctx).data.find(x => x.no === anaNo).question, move(ctx, 't-dir', anaNo, 'reply', 'Yes.').status], ['Is the allowance the same?', 'With employee']);
eq('Ana acknowledges', move(ctx, 't-hr', anaNo, 'acknowledge').status, 'Acknowledged');
r = post(ctx, Object.assign({ action: 'saveSalaryNotice', token: 't-dir' }, junChange, { title: 'Mr.', position: 'Driver', department: 'Operations', type: 'market' }));
const junNo = r.no;
move(ctx, 't-dir', junNo, 'send');
r = move(ctx, 't-hr', junNo, 'sign');
ok('no login: HR is told to print it', /no login: print it/.test(r.message), r);
eq('and records the paper signature', [move(ctx, 't-hr', junNo, 'paper').status, list(ctx).data.find(x => x.no === junNo).how], ['Acknowledged', 'paper']);

sec('6 · the notice and the payroll say the same cutoff');
r = change(ctx, TINO, { payType: 'Hourly', dailyRate: 700, effectiveCutoff: NEXT });
const tb = Object.assign({ action: 'saveSalaryNotice', token: 't-dir' }, r.salaryChange, { title: 'Mr.', position: 'Sales Executive', department: 'Sales', type: 'merit' });
const t1 = post(ctx, Object.assign({}, tb, { cutoff: THIS })).no;
eq('choosing This cutoff on the notice moves the payroll too', [at(emp(ctx, TINO), 'dailyRate', THIS), at(emp(ctx, TINO), 'payType', THIS)], [700, 'Hourly']);
move(ctx, 't-dir', t1, 'send');
const t2 = post(ctx, Object.assign({}, tb, { newAmount: 710 })).no;
move(ctx, 't-dir', t2, 'send');
const byNo = {}; list(ctx).data.forEach(x => { byNo[x.no] = x; });
eq('a newer notice replaces the unfinished one, which stays listed', [byNo[t1].status, byNo[t1].note, byNo[t2].status], ['Cancelled', 'Replaced by ' + t2, 'With HR']);
eq('cancelling keeps the salary', [move(ctx, 't-dir', t2, 'cancel', 'wrong amount').status, emp(ctx, TINO).dailyRate], ['Cancelled', 700]);
ok('GET cannot change anything', /POST/.test(get(ctx, { action: 'moveSalaryNotice', token: 't-dir', no: t2, act: 'cancel' }).message));
ok('no row was ever deleted, and every step is in the log', S['Salary Notices'].length === 6 && S['Salary Notice Log'].length > 25, [S['Salary Notices'].length, S['Salary Notice Log'].length]);
ok('Flask without a person signed in reads nothing', ['getSalaryNoticeForPdf', 'getSalaryNotices', 'getMySalaryNotices'].every(a => (a === 'getSalaryNoticeForPdf' ? viaFlask(ctx, { action: a, no }) : get(ctx, { action: a, sharedSecret: SECRET })).success === false));

console.log(FAIL ? '\n' + FAIL + ' FAILURE(S) of ' + N : '\n' + N + '/' + N + ' passed');
process.exit(FAIL ? 1 : 0);
