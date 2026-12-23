/* A425 — the 13th month, imported from the checked workbook and released to each employee's dashboard.
 *
 * Run:  node tests/flow/thirteenth-month.js
 *
 *   1. Reading the workbook (js/thirteenth-month.js, pure): the year from the sheet name, every cutoff
 *      with its month and year (December belongs to the year before), basic pay from the Basic Pay
 *      sheet, totals worked out again, the file's own 13th month as a check, former employees, the
 *      total row skipped, and each name matched to ONE payroll employee.
 *   2. Code.gs 10 (gasload-code): director only, POST only, the totals recomputed from the lines,
 *      importing again keeps a release only where the amount did not change, the release rules
 *      (fixed, former, no login, not imported), and getMyPayslips: the 13th month only with with13th,
 *      only one's own, and a payslip found through the login linked on Payroll Employees.
 *   3. The slip (js/payslip.js): the paid cutoffs, the total, ÷ 12, the amount, no office remarks.
 *   4. The employee's card and My payslips page, and the director page's wiring.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '../../dashboard/');

/* ── a workbook in Neil's layout ─────────────────────────────────────────────────────────────── */
const MONTHS = ['December', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'];
function sheet(title, lastHead, people, scale, extra) {
  const rows = [[title], [null, null], [null, null]];
  MONTHS.forEach(m => { rows[1].push(m, null); rows[2].push('15th', '30th'); });
  rows[2].push(lastHead, 'Remarks');
  people.forEach(p => {
    if (p === 'former') { rows.push(['Former employees']); return; }
    const vals = p.pay.map(v => (v === null ? null : (scale === 1 ? v : v / 12)));
    const sum = p.pay.reduce((t, v) => t + (v || 0), 0) / (scale === 1 ? 1 : 12);
    rows.push([p.first, p.last].concat(vals, [p.m13file !== undefined && scale !== 1 ? p.m13file : sum, p.remarks || null]));
  });
  rows.push([]);
  rows.push([null, null].concat(new Array(23).fill(null), ['Total', 0]));
  return { name: title.indexOf('13th') === 0 ? title : 'Basic Pay', rows: (extra || []).concat(rows) };
}
const full = v => new Array(24).fill(v);
const tail = (n, v) => new Array(24 - n).fill(null).concat(new Array(n).fill(v));
const PEOPLE = [
  { first: 'Angelica', last: 'Simeon', pay: full(4000), remarks: 'HR' },
  { first: 'Steve', last: 'Jepollo', pay: full(12000), remarks: 'Fixed salary' },
  { first: 'Gerald', last: 'Lucena', pay: tail(2, 3737.5), remarks: 'From 11 May 2026', m13file: 999 },
  { first: 'Mikaella', last: 'Rufino', pay: tail(1, 5500), remarks: 'From 11 Nov 2026' },
  { first: 'Pedro', last: 'Penduko', pay: tail(1, 1200) },
  'former',
  { first: 'Jay', last: 'Jepollo', pay: full(3000).map((v, i) => (i < 18 ? v : null)) },
];
const BOOK = [
  sheet('13th Month 2026', '13th month', PEOPLE, 12),
  sheet('Basic pay per cutoff, 26 Nov 2025 – 25 Nov 2026 (₱)', 'Total', PEOPLE, 1),
  { name: 'Summary', rows: [['13th month pay, December 2025 to November 2026']] },
];
const ROSTER = [
  { lastName: 'SIMEON', firstName: 'ANGELICA', status: 'Active', payType: 'Hourly', username: 'hrmarketing' },
  { lastName: 'JEPOLLO', firstName: 'JOHN STEVE', status: 'Active', payType: 'Fixed', username: '' },
  { lastName: 'JEPOLLO', firstName: 'JAY RALPH', status: 'Inactive', payType: 'Hourly', username: 'acct' },
  { lastName: 'LUCENA', firstName: 'GERALD', status: 'Active', payType: 'Hourly', username: 'sales2' },
  { lastName: 'RUFINO', firstName: 'CHLOE MIKAELLA', status: 'Active', payType: 'Hourly', username: 'sales4' },
];

sec('1 · reading the workbook');
const M = require(D + 'js/thirteenth-month.js');
const p = M.m13ParseWorkbook(BOOK, ROSTER);
eq('the year comes from the sheet name', p.year, 2026);
eq('the coverage from the Basic Pay title', p.coverage, '26 Nov 2025 – 25 Nov 2026');
eq('six people (the former-employees heading, the blank and the total row are not people)', p.rows.length, 6);
const by = n => p.rows.find(x => x.nameInFile === n);
const ang = by('Angelica Simeon');
eq('Angelica: 24 cutoffs', ang.cutoffs, 24);
eq('  December is the year before', [ang.lines[0].label, ang.lines[1].label, ang.lines[2].label], ['Dec 2025 · 15th', 'Dec 2025 · 30th', 'Jan 2026 · 15th']);
eq('  the last cutoff', ang.lines[23].label, 'Nov 2026 · 30th');
eq('  basic pay from the Basic Pay sheet, totalled', ang.totalBasic, 96000);
eq('  ÷ 12', ang.thirteenth, 8000);
eq('  matches the file', ang.fileDiffers, false);
eq('  matched to the payroll name', [ang.employee, ang.match], ['SIMEON, ANGELICA', 'payroll']);
eq('  remarks kept for the office', ang.remarks, 'HR');
const st = by('Steve Jepollo');
eq('"Steve" Jepollo is JOHN STEVE, not JAY RALPH', st.employee, 'JEPOLLO, JOHN STEVE');
eq('  and is fixed salary', st.fixed, true);
const ger = by('Gerald Lucena');
eq('Gerald: 2 cutoffs, 7,475.00 ÷ 12', [ger.cutoffs, ger.totalBasic, ger.thirteenth], [2, 7475, 622.92]);
eq('  the file\'s own figure differs and is flagged', [ger.fileM13, ger.fileDiffers], [999, true]);
eq('Mika is RUFINO, CHLOE MIKAELLA', by('Mikaella Rufino').employee, 'RUFINO, CHLOE MIKAELLA');
const ped = by('Pedro Penduko');
eq('a name not on payroll is kept, flagged, never guessed', [ped.employee, ped.match], ['PENDUKO, PEDRO', 'none']);
eq('Jay is under "Former employees"', [by('Jay Jepollo').former, by('Jay Jepollo').employee, by('Jay Jepollo').cutoffs], [true, 'JEPOLLO, JAY RALPH', 18]);
eq('no problems', p.problems, []);
eq('the total', p.total, Math.round((8000 + 24000 + 622.92 + 458.33 + 100 + 4500) * 100) / 100);
eq('two payroll names that fit are not guessed', M.m13Match('J', 'Jepollo', [{ lastName: 'JEPOLLO', firstName: 'J A' }, { lastName: 'JEPOLLO', firstName: 'J B' }]).match, 'two');
eq('a first name alone in a different family does not match', M.m13Match('Gerald', 'Lucenas', ROSTER).match, 'none');
const noBasic = M.m13ParseWorkbook([BOOK[0]], ROSTER);
eq('without a Basic Pay sheet the 13th Month cells ×12 are used', noBasic.rows.find(x => x.nameInFile === 'Angelica Simeon').totalBasic, 96000);
eq('a file with no 13th Month sheet says so', M.m13ParseWorkbook([BOOK[2]], ROSTER).problems, ['There is no "13th Month" sheet in this file.']);
eq('money cells: "₱1,234.50" reads, text does not', [M.m13Num('₱1,234.50'), M.m13Num('HR'), M.m13Num(''), M.m13Num(0)], [1234.5, null, null, 0]);

sec('1b · what the slip column says');
eq('not on payroll', M.m13ReleaseState({ onPayroll: false }).can, false);
eq('fixed salary: download only', M.m13ReleaseState({ onPayroll: true, fixed: true }).text, 'Fixed salary · download only');
eq('former: download only', M.m13ReleaseState({ onPayroll: true, inactive: true }).text, 'Former employee · download only');
eq('no login linked', M.m13ReleaseState({ onPayroll: true, username: '' }).text, 'No login linked');
eq('released', M.m13ReleaseState({ onPayroll: true, username: 'sales2', releasedAt: '2026-12-12 15:40:00' }), { can: true, released: true, text: 'Released 2026-12-12 15:40', short: 'Released 12 Dec' });
eq('  the table says it short', [M.m13ReleaseState({ onPayroll: true, fixed: true }).short, M.m13ReleaseState({ onPayroll: true, username: 'sales2' }).short], ['Download only', '']);

/* ── 2 · Code.gs ──────────────────────────────────────────────────────────────────────────────── */
function fresh() {
  const store = {
    Users: [['Username', 'Password', 'Role', 'Full Name'], ['sales4', 'x', 'sales', 'Mikaella Chloe Rufino'], ['sales2', 'x', 'sales', 'Gerald Lucena'],
            ['hrmarketing', 'x', 'hr', 'Angelica Simeon']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['SIMEON', 'ANGELICA', 675, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'hrmarketing', ''],
      ['JEPOLLO', 'JOHN STEVE', 923, 0, 0, 'Active', 'Fixed', 12000, 0, 0, '', '', ''],
      ['JEPOLLO', 'JAY RALPH', 675, 0, 200, 'Inactive', 'Hourly', 0, 0, 0, '', 'acct', ''],
      ['LUCENA', 'GERALD', 575, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', '', ''],          // no Username: found by the roster name
      ['RUFINO', 'CHLOE MIKAELLA', 550, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'sales4', ''],
      ['JULIAN', 'MARC KHENT', 550, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', '', ''],       // no login at all
    ],
    Payslips: [['Period', 'Employee', 'Username', 'Released At', 'Released By', 'Slip JSON'],
      // released before Mika's login was linked, under another name: she must still get it
      ['2026-11-B', 'RUFINO, CHLOE MIKAELLA', 'mika-old', '2026-11-30 09:30:00', 'Neil', JSON.stringify({ s: { empName: 'RUFINO, CHLOE MIKAELLA', netPay: 5500 }, pr: { label: 'x' } })],
      ['2026-11-B', 'LUCENA, GERALD', 'sales2', '2026-11-30 09:30:00', 'Neil', JSON.stringify({ s: { empName: 'LUCENA, GERALD', netPay: 2837.5 }, pr: { label: 'x' } })]],
  };
  seedSession(store, 't-dir', 'Neil', 'Neil Estur', 'director');
  seedSession(store, 't-mika', 'sales4', 'Mikaella Chloe Rufino', 'sales');
  seedSession(store, 't-ger', 'sales2', 'Gerald Lucena', 'sales');
  seedSession(store, 't-ang', 'hrmarketing', 'Angelica Simeon', 'hr');
  seedSession(store, 't-mgmt', 'manager', 'Larry Estur', 'management');
  const ctx = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
  ctx.__store = store;
  return ctx;
}
const get = (ctx, q) => JSON.parse(ctx.doGet({ parameter: q }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
const rowsOut = () => p.rows.concat([{ employee: 'JULIAN, MARC KHENT', nameInFile: 'Marc Julian', lines: [{ label: 'Nov 2026 · 30th', basic: 1200 }], remarks: '' }])
  .map(x => ({ employee: x.employee, nameInFile: x.nameInFile, lines: x.lines, remarks: x.remarks }));

sec('2 · Code.gs 10: who may import, and how');
let ctx = fresh();
const GS = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
ok('CODE_VERSION is 16 (A441 and A440 carry A437 and A435)', /var CODE_VERSION = 16;/.test(GS));
eq('a sales login cannot read the import', get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-ger' }).success, false);
eq('management cannot either', get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-mgmt' }).success, false);
ok('importing by GET is refused (POST only)', /POST/.test(get(ctx, { action: 'save13thMonthImport', year: '2026', token: 't-dir' }).message || ''));
eq('a sales login cannot import', post(ctx, { action: 'save13thMonthImport', year: 2026, rows: JSON.stringify(rowsOut()), token: 't-ger' }).success, false);
eq('a year that is not a year is refused', post(ctx, { action: 'save13thMonthImport', year: 'abc', rows: JSON.stringify(rowsOut()), token: 't-dir' }).success, false);
eq('a name twice is refused', post(ctx, { action: 'save13thMonthImport', year: 2026, rows: JSON.stringify([rowsOut()[0], rowsOut()[0]]), token: 't-dir' }).success, false);
const tamper = rowsOut(); tamper[0].thirteenth = 99999; tamper[0].totalBasic = 1;
let r = post(ctx, { action: 'save13thMonthImport', year: 2026, source: 'checked.xlsx', coverage: '26 Nov 2025 – 25 Nov 2026', rows: JSON.stringify(tamper), token: 't-dir' });
eq('the director imports 7 people', [r.success, r.count], [true, 7]);
let g = get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-dir' });
const gr = n => g.rows.find(x => x.employee === n);
eq('the totals are worked out from the lines, not taken from the page', [gr('SIMEON, ANGELICA').totalBasic, gr('SIMEON, ANGELICA').thirteenth], [96000, 8000]);
eq('  cutoffs counted', gr('LUCENA, GERALD').cutoffs, 2);
eq('  the import names its file, time and person', [g.source, g.importedBy, g.coverage, g.years], ['checked.xlsx', 'Neil Estur', '26 Nov 2025 – 25 Nov 2026', [2026]]);
eq('  who is who: fixed, former, not on payroll', [gr('JEPOLLO, JOHN STEVE').fixed, gr('JEPOLLO, JAY RALPH').inactive, gr('PENDUKO, PEDRO').onPayroll], [true, true, false]);
eq('  Gerald\'s login is found by the roster name (no Username on payroll)', gr('LUCENA, GERALD').username, 'sales2');
eq('another year is empty', get(ctx, { action: 'get13thMonthImport', year: '2025', token: 't-dir' }).rows.length, 0);

sec('2b · releasing');
ok('releasing by GET is refused', /POST/.test(get(ctx, { action: 'release13thMonth', year: '2026', token: 't-dir' }).message || ''));
eq('a sales login cannot release', post(ctx, { action: 'release13thMonth', year: 2026, employees: JSON.stringify(['LUCENA, GERALD']), token: 't-ger' }).success, false);
r = post(ctx, { action: 'release13thMonth', year: 2026, token: 't-dir',
  employees: JSON.stringify(['SIMEON, ANGELICA', 'LUCENA, GERALD', 'RUFINO, CHLOE MIKAELLA', 'JEPOLLO, JOHN STEVE', 'JEPOLLO, JAY RALPH', 'PENDUKO, PEDRO', 'JULIAN, MARC KHENT', 'NOBODY, X']) });
eq('released to the three hourly, active, linked people', r.released.map(x => x.employee + '→' + x.username).sort(), ['LUCENA, GERALD→sales2', 'RUFINO, CHLOE MIKAELLA→sales4', 'SIMEON, ANGELICA→hrmarketing']);
eq('  not on payroll or no login: unlinked', r.unlinked.sort(), ['JULIAN, MARC KHENT', 'PENDUKO, PEDRO']);
eq('  fixed, former, not imported: skipped, with the reason', r.skipped.map(x => x.employee + ':' + x.why).sort(), ['JEPOLLO, JAY RALPH:inactive', 'JEPOLLO, JOHN STEVE:fixed', 'NOBODY, X:not imported']);

sec('2c · the employee reads their own');
let mine = get(ctx, { action: 'getMyPayslips', with13th: '1', token: 't-mika' });
const m13 = mine.data.filter(x => x.kind === 'thirteenth');
eq('Mika sees her 13th month slip', m13.map(x => x.period + ' ' + x.slip.m13.thirteenth), ['2026-13M 458.33']);
eq('  shaped like a released payslip', [m13[0].slip.s.empName, m13[0].slip.pr.label, m13[0].slip.m13.lines.length, m13[0].slip.m13.coverage],
  ['RUFINO, CHLOE MIKAELLA', '13th month pay 2026', 1, '26 Nov 2025 – 25 Nov 2026']);
eq('  and it sorts above her cutoffs', mine.data[0].kind, 'thirteenth');
eq('  the office\'s remark is not sent to her', 'remarks' in m13[0].slip.m13, false);
eq('A425: her payslip filed under another login arrives through the Payroll Employees link', mine.data.filter(x => !x.kind).map(x => x.period), ['2026-11-B']);
eq('  and nobody else\'s', mine.data.every(x => x.employee === 'RUFINO, CHLOE MIKAELLA'), true);
eq('without with13th an older page gets payslips only', get(ctx, { action: 'getMyPayslips', token: 't-mika' }).data.some(x => x.kind), false);
eq('Gerald sees his own only', get(ctx, { action: 'getMyPayslips', with13th: '1', token: 't-ger' }).data.map(x => x.employee + ' ' + x.period), ['LUCENA, GERALD 2026-13M', 'LUCENA, GERALD 2026-11-B']);
eq('a username the browser sends is ignored', get(ctx, { action: 'getMyPayslips', with13th: '1', username: 'sales4', token: 't-ger' }).data.every(x => x.employee === 'LUCENA, GERALD'), true);

sec('2d · importing again');
const again = rowsOut();
again.find(x => x.employee === 'LUCENA, GERALD').lines = [{ label: 'Nov 2026 · 15th', basic: 6325 }, { label: 'Nov 2026 · 30th', basic: 3737.5 }];
r = post(ctx, { action: 'save13thMonthImport', year: 2026, source: 'checked 12 Dec.xlsx', rows: JSON.stringify(again), token: 't-dir' });
eq('two releases kept (unchanged), one cleared (Gerald\'s amount changed)', [r.keptReleases, r.clearedReleases], [2, 1]);
g = get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-dir' });
eq('  Gerald must be released again; Angelica and Mika stay released', [!!gr('LUCENA, GERALD').releasedAt, !!gr('SIMEON, ANGELICA').releasedAt, !!gr('RUFINO, CHLOE MIKAELLA').releasedAt], [false, true, true]);
eq('  Gerald no longer sees the old figure', get(ctx, { action: 'getMyPayslips', with13th: '1', token: 't-ger' }).data.some(x => x.kind), false);
eq('  one row per person, still', g.rows.length, 7);
r = post(ctx, { action: 'save13thMonthImport', year: 2025, rows: JSON.stringify(rowsOut().slice(0, 2)), token: 't-dir' });
eq('another year imports beside it', [r.success, get(ctx, { action: 'get13thMonthImport', year: '2025', token: 't-dir' }).rows.length], [true, 2]);
r = post(ctx, { action: 'save13thMonthImport', year: 2026, rows: JSON.stringify(again), token: 't-dir' });
g = get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-dir' });
eq('  and importing 2026 again leaves 2025 alone', [g.rows.length, g.years, get(ctx, { action: 'get13thMonthImport', year: '2025', token: 't-dir' }).rows.length], [7, [2025, 2026], 2]);
eq('  the sheet holds exactly those rows (no blanks left behind)', ctx.__store['13th Month Pay'].filter((x, i) => i > 0 && x[0]).length, 9);
ok('a remark cannot become a formula', (() => { const x = rowsOut(); x[0].remarks = '=HYPERLINK("http://x")'; post(ctx, { action: 'save13thMonthImport', year: 2026, rows: JSON.stringify(x), token: 't-dir' });
  return !String(get(ctx, { action: 'get13thMonthImport', year: '2026', token: 't-dir' }).rows[0].remarks).startsWith('='); })());

/* ── 3 · the slip ─────────────────────────────────────────────────────────────────────────────── */
sec('3 · the 13th month slip');
const PS = fs.readFileSync(D + 'js/payslip.js', 'utf8');
const sctx = { console, location: { origin: 'http://localhost' }, document: {}, window: {} };
vm.createContext(sctx); require('./hxutil').load(sctx); vm.runInContext(PS, sctx);
const m = { year: 2026, coverage: '26 Nov 2025 – 25 Nov 2026', totalBasic: 7475, thirteenth: 622.92, cutoffs: 2,
  lines: [{ label: 'Oct 2026 · 30th', basic: 0 }, { label: 'Nov 2026 · 15th', basic: 3737.5 }, { label: 'Nov 2026 · 30th', basic: 3737.5 }], remarks: 'From 11 May 2026' };
const html = sctx.hx13thSlipHtml({ empName: 'LUCENA, GERALD' }, m, { footer: 'Released 12 Dec 2026' });
ok('the document is named', /13TH MONTH PAY/.test(html) && /LUCENA, GERALD/.test(html) && /13th month pay 2026/.test(html) && /26 Nov 2025 – 25 Nov 2026/.test(html));
eq('only the cutoffs that paid are listed', (html.match(/Nov 2026 · (15|30)th/g) || []).length + (html.match(/Oct 2026/g) || []).length, 2);
ok('the total, the count, ÷ 12 and the amount', /Total basic pay<\/td><td class="r">₱7,475\.00/.test(html) && /Cutoffs paid<\/td><td class="r">2</.test(html) && /Divided by<\/td><td class="r">12</.test(html) && /13TH MONTH PAY<\/td><td class="r">₱622\.92/.test(html), html);
ok('the office\'s remark is not printed', !/From 11 May 2026/.test(html));
ok('the footer and the signature line', /Released 12 Dec 2026/.test(html) && /Received by &mdash; LUCENA, GERALD/.test(html) && /System-generated 13th month slip/.test(html));
eq('hxIs13th tells a 13th month row from a payslip', [sctx.hxIs13th({ slip: { kind: 'thirteenth', m13: {} } }), sctx.hxIs13th({ slip: { s: {} } })], [true, false]);

/* ── 4 · the employee's views and the director page ───────────────────────────────────────────── */
sec('4 · the home card and My payslips');
const CARD = fs.readFileSync(D + 'js/my-payslip-card.js', 'utf8');
const PAGE = fs.readFileSync(D + 'js/my-payslips.js', 'utf8');
function mkClip() { const c = { _cls: new Set() }; c.classList = { add: (...a) => a.forEach(x => c._cls.add(x)), remove: (...a) => a.forEach(x => c._cls.delete(x)), contains: x => c._cls.has(x) }; c.offsetWidth = 1; return c; }
const card = { innerHTML: '', style: {}, _cls: new Set(), classList: { add: (...a) => a.forEach(x => card._cls.add(x)), remove() {}, contains: () => false },
  querySelector: () => mkClip(), querySelectorAll: sel => (sel === '[data-pdf]' ? [{ addEventListener: (e, fn) => { card._pdf = fn; } }] : []) };
const head = { _kids: [], appendChild(n) { this._kids.push(n); } };
const cctx = { console, location: { origin: 'http://localhost' }, flowToday: () => '2026-12-12',
  document: { addEventListener() {}, getElementById: id => (id === 'hxPayslipCss' ? head._kids[0] || null : null), createElement: () => ({ id: '', textContent: '' }), head }, window: {} };
vm.createContext(cctx); require('./hxutil').load(cctx); vm.runInContext(PS, cctx); vm.runInContext(CARD, cctx);
cctx.hx13thDownload = row => { cctx.__pdf13 = row; };
const row13 = Object.assign({}, m13[0], { releasedAt: '2026-12-12 15:40:00' });
cctx.window.__myPayslipRender(card, [row13]);
ok('released today: the card shows "My 13th month pay" with the 13th month slip', /<h2>My 13th month pay<\/h2>/.test(card.innerHTML) && /13TH MONTH PAY/.test(card.innerHTML) && /₱458\.33/.test(card.innerHTML), card.innerHTML.slice(0, 400));
ok('  no Payslip · Incentive switch on it', !/hx-ps-seg/.test(card.innerHTML));
card._pdf(); ok('  Download PDF gives the 13th month slip', cctx.__pdf13 === row13);

const pctx = { console, location: { origin: 'http://localhost' },
  document: { addEventListener() {}, getElementById: () => null, createElement: () => ({ id: '', textContent: '' }), head: { appendChild() {} } }, window: {} };
vm.createContext(pctx); require('./hxutil').load(pctx); vm.runInContext(PS, pctx); vm.runInContext(PAGE, pctx);
pctx.hx13thDownload = row => { pctx.__pdf13 = row; };
pctx.hxPayslipDownload = row => { pctx.__pdf = row; };
const pdfs = [];
const list = { innerHTML: '', querySelectorAll: sel => {
  if (sel === '.mp-pdf') return (list.innerHTML.match(/class="btn btn-sm mp-pdf"/g) || []).map(() => { const b = { addEventListener: (e, fn) => { b.fn = fn; } }; pdfs.push(b); return b; });
  if (sel === '.mp-row') return (list.innerHTML.match(/class="mp-row"/g) || []).map(() => ({ addEventListener() {}, setAttribute() {} }));
  if (sel === '.mp-slip') return (list.innerHTML.match(/mp-slip/g) || []).map(() => ({ hidden: true, querySelectorAll: () => [] }));
  return []; } };
const pay = { period: '2026-11-B', employee: 'RUFINO, CHLOE MIKAELLA', releasedAt: '2026-11-30 09:30:00', slip: { s: { empName: 'RUFINO, CHLOE MIKAELLA', netPay: 5500 }, pr: { label: '2nd cutoff', range: '' } } };
pctx.window.__myPayslipsRender(list, [pay, m13[0]]);
const heads = (list.innerHTML.match(/<h3>([^<]+)/g) || []).map(t => t.replace('<h3>', ''));
eq('My payslips: a "13th month pay" section above the months', heads, ['13th month pay', 'November 2026']);
ok('  its row: the year, the coverage, the amount', /mp-13/.test(list.innerHTML) && /<span class="mp-cut">2026<\/span>/.test(list.innerHTML) && /₱458\.33/.test(list.innerHTML));
pdfs[0].fn({ stopPropagation() {} }); pdfs[1].fn({ stopPropagation() {} });
ok('  its PDF is the 13th month slip; the payslip\'s is the payslip', pctx.__pdf13 && pctx.__pdf13.kind === 'thirteenth' && pctx.__pdf && pctx.__pdf.period === '2026-11-B');

sec('4b · the director page and the API');
const DHTML = fs.readFileSync(D + 'director-payroll.html', 'utf8'), DH = fs.readFileSync(D + 'js/director-home.js', 'utf8');
const API = fs.readFileSync(D + 'js/api.js', 'utf8'), CSS = fs.readFileSync(D + 'css/director.css', 'utf8');
ok('the tab has an Import file button, a bar and a note to rewrite', /onclick="m13Import\(\)">Import file</.test(DHTML) && /id="m13Bar"/.test(DHTML) && /id="thirteenthNote"/.test(DHTML));
ok('the 13th month script is loaded when the tab opens, not with the page', !/src="js\/thirteenth-month\.js"/.test(DHTML) && /loadLib\('js\/thirteenth-month\.js'\)/.test(DH));
ok('  and the payroll view is what shows if it cannot load', /if \(await _m13Ready\(\)\) return m13LoadTab\(\);\s*return _load13thFromPayroll\(\);/.test(DH));
const NC = API.slice(API.indexOf('const NO_CACHE_ACTIONS'), API.indexOf('];', API.indexOf('const NO_CACHE_ACTIONS')));
ok('the two writes go by POST (NO_CACHE_ACTIONS, outside any comment)', (() => { const live = NC.replace(/\/\/[^\n]*/g, ''); return /'save13thMonthImport'/.test(live) && /'release13thMonth'/.test(live); })());
ok('the import read is never cached', /NO_CACHE_READS = \[[^\]]*'get13thMonthImport'/.test(API));
ok('the employee read asks for 13th month slips', /action: 'getMyPayslips', with13th: '1'/.test(API));
ok('the new styles are scoped to body.dh', CSS.slice(CSS.indexOf('A425')).split('\n').filter(l => /^\S.*\{/.test(l) && !/^@/.test(l) && !/^\/\*/.test(l)).slice(0, 15).every(l => /^body\.dh /.test(l)));

console.log('\n' + (FAIL ? FAIL + ' FAILURE(S) of ' + N : 'all ok (' + N + ')'));
process.exit(FAIL ? 1 : 0);
