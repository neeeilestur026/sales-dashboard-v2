/* A440 — the Salary Adjustment Notice on the pages: the letter's words, whose turn it is, the salary of a cutoff on the
   payroll page, the notice a history row would make, and what the source must never do. */
const fs = require('fs'), path = require('path'), vm = require('vm');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(typeof e === 'string' ? e : JSON.stringify(e)).slice(0, 700))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '../../dashboard/'), read = f => fs.readFileSync(D + f, 'utf8');
const text = h => h.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '|').replace(/&amp;/g, '&').replace(/\|+/g, '|').replace(/\s+/g, ' ');

const ctx = { console, setTimeout, Promise, Date, matchMedia: () => ({ matches: true }), getSession: () => ({ role: 'director', name: 'Paolo Lim' }),
  document: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: function () {} };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(read('js/dtr-model.js'), ctx);
vm.runInContext(read('js/salary-notice.js'), ctx);
const base = { no: 'SAN-2026-001', employee: 'DELA CRUZ, MAE', title: 'Ms.', position: 'Accounting Associate', department: 'Accounting', prevAmount: 575, prevUnit: 'day', newAmount: 16250.5, newUnit: 'cutoff',
  cutoff: '2027-01-A', type: 'merit', typeOther: '', letterDate: '2026-12-28', signerRole: 'hr', signerName: '', status: 'With HR', hasLogin: true, undoMs: 0, sig: {} };
const N1 = o => Object.assign({}, base, o);

sec('1 · the letter');
let h = ctx.snPaper(base), t = text(h);
ok('the words of the design', ['H.O. Estur Corporation', 'Blk 90 Lot 2 & 4 Ph 1 University Heights', 'Brgy Kaypian, San Jose del Monte, Bulacan', 'www.hiescorp.com', 'Salary Adjustment Notice',
  'your salary will be adjusted as follows:', 'This adjustment is based on performance evaluation, company policy, and/or business considerations. All other terms and conditions of your employment remain unchanged.',
  'We appreciate your continued contribution to the company and encourage you to maintain a high level of performance.', 'Sincerely,', 'HR Department, Hi-Escorp', 'Acknowledgment',
  'I acknowledge receipt of this Salary Adjustment Notice.', 'Employee signature', 'Printed name'].every(w => t.indexOf(w) >= 0), t);
ok('greeting, name, date', /Dear \|Ms\. Dela Cruz\|,/.test(t) && /Mae Dela Cruz/.test(t) && /December 28, 2026/.test(t), t.slice(0, 500));
ok('the unit is on both salaries', /575\.00 per day/.test(t) && /16,250\.50 per cutoff/.test(t));
ok('effective is the cutoff, across the year', (t.match(/December 26, 2026 – January 10, 2027 cutoff/g) || []).length === 2);
eq('and inside one month', ctx.snCutoffText('2027-01-B'), 'January 11 – 25, 2027 cutoff');
ok('one box is ticked', (h.match(/snp-tick on/g) || []).length === 1 && /Merit Increase\| \(chosen\)/.test(t));
ok('what is still missing is a blank line, never a guess', /<i class="snp-gap"/.test(ctx.snPaper(N1({ title: '' }))) && !/Mr\.|Ms\./.test(text(ctx.snPaper(N1({ title: '' })))));
ok('before the signature: no printed name, no date', !/snp-ink|snp-sgd/.test(h) && !/Printed name[\s\S]*Mae Dela Cruz/.test(t));
const sig = { state: 'valid', at: '2027-01-05T06:14:00.000Z', ref: 'K7AB-C2D3' };
t = text(ctx.snPaper(N1({ signerName: 'Hana Lopez', sig: { issued: sig, received: sig } })));
ok('after it: signed, the name and the day, with the Ref', (t.match(/Signed electronically Jan 5, 2027, 2:14 PM Ref K7AB-C2D3/g) || []).length === 2 && /Mae Dela Cruz\|Printed name/.test(t) && /January 5, 2027\|Date/.test(t), t.slice(-500));
ok('a changed notice says so instead of showing a signature', /Changed after signing/.test(text(ctx.snPaper(N1({ sig: { issued: { state: 'changed' } } })))));
ok('the director\'s line', /Director, Hi-Escorp/.test(text(ctx.snPaper(N1({ signerRole: 'director', signerName: 'Paolo Lim' })))));
ok('typed text is text', ctx.snPaper(N1({ position: '<img src=x onerror=1>', type: 'other', typeOther: '<b>x</b>' })).indexOf('<img src=x') < 0 && ctx.snPaper(N1({ type: 'other', typeOther: '<b>x</b>' })).indexOf('<b>x</b>') < 0);
ok('only a real picture is drawn', !/snp-ink/.test(ctx.snPaper(N1({ sig: { issued: sig } }), { issued: '"><script>' })) && /snp-ink/.test(ctx.snPaper(N1({ sig: { issued: sig } }), { issued: 'iVBORw0KGgo=' })));

sec('2 · whose turn it is');
const st = (o, who) => (ctx.snListHtml([N1(o)], { who }).match(/snl-st ([a-z]+)">([^<]*)</) || []).slice(1).join(' ');
eq('with HR', [st({}, 'hr'), st({}, 'director')], ['now Waiting for your signature', 'on With HR to sign']);
eq('with the employee', [st({ status: 'With employee' }, ''), st({ status: 'With employee' }, 'hr')], ['now Waiting for your signature', 'on With Mae to acknowledge']);
eq('no login: HR prints it', st({ status: 'With employee', hasLogin: false }, 'hr'), 'now Print it for Mae to sign');
eq('a question waits for the one who signed', [st({ status: 'Question' }, 'hr'), st({ status: 'Question' }, 'director'), st({ status: 'Question', signerRole: 'director' }, 'director')], ['now Mae asked a question', 'on Mae asked a question', 'now Mae asked a question']);
eq('returned waits for the director', [st({ status: 'Returned to director' }, 'director'), st({ status: 'Returned to director' }, 'hr')], ['now HR returned it', 'on Returned to the director']);
eq('done', [st({ status: 'Acknowledged', answeredAt: sig.at }, 'hr'), st({ status: 'Acknowledged', answeredAt: sig.at, how: 'paper' }, 'hr')], ['ok Acknowledged Jan 5', 'ok Signed on paper Jan 5']);

ok('A441: the employee is told before signing that HR keeps it, and no text promises it stays', /After you sign, HR keeps this notice and it leaves your portal/.test(read('js/salary-notice.js')) && /HR keeps the signed copy/.test(read('js/salary-notice-card.js')) && !/stays under My payslips/.test(read('js/salary-notice-card.js')));

sec('3 · the salary of a cutoff, on the payroll page');
const el = () => ({ innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, addEventListener() {}, setAttribute() {}, getAttribute: () => null });
const p = Object.assign({ console, Date, document: { addEventListener() {}, getElementById: () => el(), querySelectorAll: () => [], createElement: el, body: el() }, localStorage: { getItem: () => null, setItem() {} }, location: { origin: 'x' }, window: {} });
p.snOpenNew = () => {}; p.snCutoffShort = ctx.snCutoffShort; vm.createContext(p); require('./hxutil').load(p);
vm.runInContext(read('js/dtr-model.js'), p); vm.runInContext(read('js/payslip.js'), p);
vm.runInContext(read('js/director-home.js') + `
this.__t = { at: _empAt, earn: _payEarnings, ded: _payDeductions, slip: _computePaySlip, change: _rhChange, btn: _rhNoticeBtn,
  set(e, h, y, m, hb) { _employees = e; _hoursA = h; _hoursB = hb || h; _holidaysA = {}; _holidaysB = {}; _registerA = {}; _registerB = {}; _currentYear = y; _currentMonth = m; _cutoffRates = true; _snNotices = []; } };`, p);
const T = p.__t;
const MAE = { lastName: 'CRUZ', firstName: 'MAE', payType: 'Hourly', dailyRate: 600, hourlyRate: 75, fixedAmount: 0, otherIncome: 0, hdmfAmount: 200, sssAmount: 600, philhealthAmount: 200,
  rateSteps: { dailyRate: [{ from: '', value: 575 }, { from: '2027-01-B', value: 600 }] } };
const TINO = { lastName: 'REYES', firstName: 'TINO', payType: 'Fixed', dailyRate: 650, hourlyRate: 81.25, fixedAmount: 18000, otherIncome: 0, hdmfAmount: 200, sssAmount: 600, philhealthAmount: 200,
  rateSteps: { payType: [{ from: '', value: 'Hourly' }, { from: '2027-01-B', value: 'Fixed' }], fixedAmount: [{ from: '', value: 0 }, { from: '2027-01-B', value: 18000 }] } };
const PLAIN = { lastName: 'TAN', firstName: 'LIA', payType: 'Hourly', dailyRate: 550, hourlyRate: 68.75, otherIncome: 0, hdmfAmount: 200 };
const day = (who, d) => ({ [who + '|' + d]: { employee: who, date: d, dayType: 'Regular', hours: 8 } });
T.set([MAE, TINO, PLAIN], Object.assign({}, day('CRUZ, MAE', '2026-12-28'), day('REYES, TINO', '2026-12-28')), 2027, '01', day('CRUZ, MAE', '2027-01-12'));
eq('Mae: the open cutoff at the old rate, the next at the new', [T.earn(MAE, 'A').basicPay, T.earn(MAE, 'B').basicPay], [575, 600]);
eq('  the same on the payslip', [T.slip(MAE, 'A').dailyRate, T.slip(MAE, 'A').basicPay, T.slip(MAE, 'B').dailyRate], [575, 575, 600]);
eq('Tino: hourly now, fixed from the next cutoff', [T.earn(TINO, 'A').isFixed, T.earn(TINO, 'A').grossPay, T.earn(TINO, 'B').isFixed, T.earn(TINO, 'B').grossPay], [false, 650, true, 18000]);
ok('  so the deductions follow the pay type of the cutoff', T.ded(TINO, 'A').pagibig === 200 && T.ded(TINO, 'B').sss === 0);
ok('someone without steps is untouched', T.at(PLAIN, 'A') === PLAIN && T.at(MAE, 'B') === MAE);
T.set([MAE], {}, 2026, '12'); eq('an older cutoff opened again', T.at(MAE, 'B').dailyRate, 575);
T.set([MAE], {}, 2027, '03'); eq('a later one', T.at(MAE, 'A').dailyRate, 600);
const src = read('js/director-home.js');
ok('every list of the payroll asks for the cutoff\'s salary first', (src.match(/emp = _empAt\(emp, cutoff\);/g) || []).length === 6);

sec('4 · Make notice, from the salary history');
T.set([MAE, TINO, PLAIN], {}, 2027, '01');
const row = o => Object.assign({ recordedAt: '2026-12-28T01:00:00.000Z', employee: 'CRUZ, MAE', field: 'Daily Rate', oldValue: 575, newValue: 600, change: 25, effectiveDate: '2027-01-11', effectiveCutoff: '2027-01-B' }, o);
eq('a daily rate', T.change(row(), [row()]), { employee: 'CRUZ, MAE', key: '2026-12-28T01:00:00.000Z', cutoff: '2027-01-B', prevAmount: 575, prevUnit: 'day', newAmount: 600, newUnit: 'day' });
eq('an older row: the cutoff of its effective date', T.change(row({ effectiveCutoff: '', effectiveDate: '2026-11-10' }), []).cutoff, '2026-11-A');
const pair = [row({ employee: 'REYES, TINO', field: 'Fixed Amount', oldValue: 0, newValue: 18000 }), row({ employee: 'REYES, TINO', field: 'Pay Type', oldValue: 'Hourly', newValue: 'Fixed', change: '' })];
const c = T.change(pair[0], pair); eq('hourly to fixed: per day, then per cutoff', [c.prevAmount, c.prevUnit, c.newAmount, c.newUnit], [650, 'day', 18000, 'cutoff']);
ok('none for a contribution, a first record, or someone who left', !T.change(row({ field: 'SSS Amount' }), []) && !T.change(row({ oldValue: '' }), []) && !T.change(row({ employee: 'GONE, X' }), []));
ok('the button', /Make notice/.test(T.btn(row(), [row()])));

sec('5 · by the source');
const S = read('js/salary-notice.js'), C = read('js/salary-notice-card.js'), P = read('js/salary-notices-page.js'), API = read('js/api.js'), HTML = read('salary-notices.html'), CSS = read('css/salary-notice.css'), PY = fs.readFileSync(path.join(__dirname, '../../blueprints/dtr.py'), 'utf8');
ok('nothing about a salary is kept in the browser', !/(local|session)Storage/.test(S + C + P));
ok('the steps are POSTs and the reads are never cached', /'saveSalaryNotice', 'moveSalaryNotice',/.test(API) && /NO_CACHE_READS = \['getSalaryNotices', 'getMySalaryNotices'/.test(API));
ok('the home card names no amount', !/prevAmount|newAmount|snMoney/.test(C));
ok('signing sends the number and the step, never who', /apiMoveSalaryNotice\(n\.no, a\)/.test(S) && /apiMoveSalaryNotice\(no, 'send'\)/.test(S));
ok('the page is for HR and the director', /requireSalaryNoticeAccess\(\)/.test(P) && /\['hr', 'director'\]\.includes\(session\.role\)/.test(read('js/auth.js')));
ok('the PDF route needs a session and is not stored', /salary-notice-pdf", methods=\["POST"\]\)\n@require_session\(\)/.test(PY) && /Salary_Adjustment_Notice[\s\S]{0,200}no-store/.test(PY));
ok('reduced motion is honoured, and the phone rule stays on phones', /prefers-reduced-motion: reduce/.test(CSS) && /@media \(max-width: 640px\) \{ html\[data-phone="on"\]\.ap-shell #hxSalary/.test(CSS));
ok('theme.js is first in the body; the model before the notice', /<body>\s*<script src="js\/theme\.js">/.test(HTML) && /dtr-model\.js[\s\S]*salary-notice\.js[\s\S]*salary-notices-page\.js/.test(HTML));
console.log(FAIL ? '\n' + FAIL + ' of ' + N + ' FAILED' : '\nall ' + N + ' passed');
process.exit(FAIL ? 1 : 0);
