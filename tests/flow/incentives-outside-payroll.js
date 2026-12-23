/* A417 — incentives leave payroll from cutoff 2026-11-B; accounting confirms each one into Expenses.
 *
 * Run:  node tests/flow/incentives-outside-payroll.js
 *
 * Neil, 29 Nov 2026: "other incomes doesn't come now in the payroll but goes to still expenses" — all
 * incentive types, from 11–25 Nov; then "dont make it automatic just inform the accounting dashboard they
 * will confirm it and to be recorded, but once they confirmed it it will be automatically there no need to
 * fill it up again, but can be fully edited".
 *
 * Pinned here:
 *   1. Code.gs: the register save leaves incentives out of gross from 2026-11-B (earlier cutoffs keep
 *      them); the books feed stops treating them as commissions paid through payroll; accounting's list
 *      (getIncentivesToRecord) and the mark (markIncentiveRecorded): roles, POST only, voided / pre-cutover
 *      / second expense refused, columns 15–17 appended, version 8.
 *   2. The director's page: earnings, payslip, grid cell status, approval PDF, tax, old-backend guard.
 *   3. The payslip says what is paid separately.
 *   4. Expenses: ?incentive= fills Add Expense (editable), saves with Legacy Key INC:<ID>, marks it; an
 *      expense already carrying the key is opened instead.
 *   5. The accounting card: pending, voided-after-recorded, hidden when empty or when the backend is old.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 400))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want),
  (typeof got === 'number' && typeof want === 'number') ? Math.abs(got - want) < 0.005 : got === want, { got, want });
const D = path.join(__dirname, '../../dashboard/');
const GS = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');

/* ── 1 · Code.gs ─────────────────────────────────────────────────────────────────────────────── */
console.log('\n1 · Code.gs');
const HDR = ['Incentive ID', 'Period', 'Cutoff', 'Employee', 'Amount', 'Category', 'Reason', 'Given By', 'Recorded At', 'Status', 'Voided By', 'Voided At', 'Source', 'Source Ref'];
function boot() {
  const store = {
    'Payroll Incentives': [HDR.slice(),
      ['INC-OCT', '2026-10-B', 'B', 'Blones, Kimberlyn', 7690.64, 'Commission', 'Therma South Commission', 'Neil Estur', '2026-10-25T01:00:00Z', 'Active', '', '', '', ''],
      ['INC-NOVA', '2026-11-A', 'A', 'Dandan, Crystal Gayle', 10907.02, 'Performance Bonus', '', 'Neil Estur', '2026-11-10T01:00:00Z', 'Active', '', '', '', ''],
      ['INC-NOVB', '2026-11-B', 'B', 'Blones, Kimberlyn', 8394.28, 'Commission', 'Therma South', 'Neil Estur', '2026-11-25T01:00:00Z', 'Active', '', '', '', ''],
      ['INC-VOID', '2026-11-B', 'B', 'Lucena, Gerald', 1000, 'Referral', '', 'Neil Estur', '2026-11-25T02:00:00Z', 'Voided', 'Neil Estur', '2026-11-26T00:00:00Z', '', ''],
      ['INC-DEC', '2026-12-A', 'A', 'Simeon, Angelica', 2500, 'Performance Bonus', 'Year-end', 'Neil Estur', '2026-12-05T01:00:00Z', 'Active', '', '', '', ''],
    ],
  };
  seedSession(store, 'T-dir', 'neil', 'Neil Estur', 'director');
  seedSession(store, 'T-acct', 'acct2', 'Rojan Francisco', 'accounting');
  seedSession(store, 'T-admin', 'admin', 'Crystal Gayle Dandan', 'admin');
  seedSession(store, 'T-sales', 'sales1', 'Kimberlyn Blones', 'sales');
  const c = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
  c.__store = store;
  return c;
}
const post = (c, body) => JSON.parse(c.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
const get = (c, params) => JSON.parse(c.doGet({ parameter: params }).getContent());

{
  const c = boot();
  ok('CODE_VERSION is 16 (A441 carries A440, A437 and A435)', /var CODE_VERSION = 16;/.test(GS));
  eq('getCodeVersion answers 16', get(c, { action: 'getCodeVersion' }).version, 16);
  ok('the cutover is 2026-11-B', /var INCENTIVES_OUT_OF_PAYROLL_FROM = '2026-11-B';/.test(GS));

  // the register save
  const row = (emp, basic) => ({ employee: emp, basicPay: basic, holidayPay: 0, otPay: 0, otherIncome: 0, pagibig: 0, sss: 600, philhealth: 300, advances: 0, wtax: 0 });
  let r = post(c, { action: 'savePayrollRegister', token: 'T-dir', period: '2026-11-B', rows: JSON.stringify([row('Blones, Kimberlyn', 6325)]) });
  ok('the director saves 11–25 Nov', r.success === true, r);
  const reg = () => c.__store['Payroll Register'] || [];
  let nov = reg().find(x => x[0] === '2026-11-B' && x[1] === 'Blones, Kimberlyn');
  eq('  gross WITHOUT the ₱8,394.28 commission', nov && nov[6], 6325);
  eq('  its Incentive column is 0', nov && nov[14], 0);
  eq('  net = gross − 900', nov && nov[13], 5425);
  r = post(c, { action: 'savePayrollRegister', token: 'T-dir', period: '2026-10-B', rows: JSON.stringify([row('Blones, Kimberlyn', 6325)]) });
  const oct = reg().find(x => x[0] === '2026-10-B' && x[1] === 'Blones, Kimberlyn');
  eq('an earlier cutoff (11–25 Oct) still adds its commission into gross', oct && oct[6], 6325 + 7690.64);
  eq('  and shows it in the Incentive column', oct && oct[14], 7690.64);

  // the books feed
  const AP = c.__store['Payroll Approvals'] || (c.__store['Payroll Approvals'] = []);
  AP.length = 0;
  [['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals', 'Snapshot', 'Paid Date', 'Paid Bank', 'Paid By'],
    ['2026-10-B', '2nd Cutoff', 'Neil', '2026-10-26', 'Approved', 'Larry', '2026-10-27', '', '{}', '', '', '', ''],
    ['2026-11-B', '2nd Cutoff', 'Neil', '2026-11-27', 'Approved', 'Larry', '2026-11-28', '', '{}', '', '', '', '']].forEach(r => AP.push(r));   // in place: the harness holds this array
  let feed = null;
  try { feed = c.handleGetBooksFeed(); } catch (e) { feed = { error: String(e) }; }
  const pf = (p) => ((feed && feed.payroll) || []).find(x => x.period === p) || {};
  if (feed && feed.success !== false && feed.payroll) {
    eq('books: 11–25 Oct still settles its commission through payroll', pf('2026-10-B').commissionIncentives, 7690.64);
    eq('books: 11–25 Nov has no commission paid through payroll', pf('2026-11-B').commissionIncentives, 0);
  } else {
    ok('books: the feed skips commissions from the cutover (source)', /if \(!_incInPayroll\(inc\[n\]\[1\]\)\) continue;/.test(GS), feed);
  }

  // accounting's list
  r = get(c, { action: 'getIncentivesToRecord', token: 'T-acct' });
  ok('accounting reads the list', r.success === true, r);
  eq('  only incentives from the cutover on, newest first', (r.data || []).map(x => x.incentiveId).join(','), 'INC-DEC,INC-VOID,INC-NOVB');
  const kim = (r.data || []).find(x => x.incentiveId === 'INC-NOVB') || {};
  ok('  with what the expense needs', kim.employee === 'Blones, Kimberlyn' && kim.amount === 8394.28 && kim.category === 'Commission' &&
     kim.period === '2026-11-B' && kim.reason === 'Therma South' && kim.givenBy === 'Neil Estur' && kim.expNo === '', kim);
  ok('  and nothing else from payroll', !('rows' in r) && Object.keys(kim).every(k => ['incentiveId', 'period', 'cutoff', 'employee', 'amount', 'category', 'reason', 'givenBy', 'recordedAt', 'status', 'voidedAt', 'expNo', 'expBy', 'expAt'].indexOf(k) >= 0), Object.keys(kim));
  ok('admin and the director may read it too', get(c, { action: 'getIncentivesToRecord', token: 'T-admin' }).success === true && get(c, { action: 'getIncentivesToRecord', token: 'T-dir' }).success === true);
  r = get(c, { action: 'getIncentivesToRecord', token: 'T-sales' });
  ok('a sales login may not', r.success === false, r);

  // the mark
  r = get(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-NOVB', expNo: 'EXP-0500' });
  ok('marking over GET is refused (POST only)', r.success === false && /POST/.test(r.message || ''), r);
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-sales', incentiveId: 'INC-NOVB', expNo: 'EXP-0500' });
  ok('a sales login may not mark', r.success === false, r);
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-NOVB', expNo: 'EXP-0500' });
  ok('accounting marks it recorded', r.success === true && r.expNo === 'EXP-0500', r);
  const sh = c.__store['Payroll Incentives'];
  eq('  the header gained Expense No / Expense By / Expense At at 15–17', sh[0].slice(14, 17).join('|'), 'Expense No|Expense By|Expense At');
  const kr = sh.find(x => x[0] === 'INC-NOVB');
  ok('  the row carries the expense, who and when', kr[14] === 'EXP-0500' && kr[15] === 'Rojan Francisco' && /^\d{4}-\d{2}-\d{2}T/.test(kr[16]), kr.slice(14));
  ok('  the first 14 columns are untouched', kr.slice(0, 14).join('|') === 'INC-NOVB|2026-11-B|B|Blones, Kimberlyn|8394.28|Commission|Therma South|Neil Estur|2026-11-25T01:00:00Z|Active||||', kr.slice(0, 14));
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-NOVB', expNo: 'EXP-0500' });
  ok('marking the same expense again is harmless', r.success === true && r.already === true, r);
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-NOVB', expNo: 'EXP-0999' });
  ok('a second, different expense is refused', r.success === false && r.already === 'EXP-0500', r);
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-VOID', expNo: 'EXP-0501' });
  ok('a voided incentive is refused', r.success === false && r.voided === true, r);
  r = post(c, { action: 'markIncentiveRecorded', token: 'T-acct', incentiveId: 'INC-NOVA', expNo: 'EXP-0502' });
  ok('an incentive paid through payroll (before the cutover) is refused', r.success === false && /paid through payroll/.test(r.message), r);
  r = get(c, { action: 'getIncentivesToRecord', token: 'T-acct' });
  eq('the list now shows it recorded', ((r.data || []).find(x => x.incentiveId === 'INC-NOVB') || {}).expNo, 'EXP-0500');
  r = get(c, { action: 'getPayrollIncentives', token: 'T-dir', period: '2026-11-B' });
  const dk = (r.data || []).find(x => x.incentiveId === 'INC-NOVB') || {};
  ok('the director\'s read carries the link and inPayroll:false', dk.expNo === 'EXP-0500' && dk.inPayroll === false, dk);
  ok('  and an October one says inPayroll:true', ((get(c, { action: 'getPayrollIncentives', token: 'T-dir', period: '2026-10-B' }).data || [])[0] || {}).inPayroll === true);
}

/* ── 2 · the director's page ─────────────────────────────────────────────────────────────────── */
console.log('\n2 · the director\'s page');
const SRC = fs.readFileSync(D + 'js/director-home.js', 'utf8');
const ELS = {};
const mk = (id) => ({ id, innerHTML: '', textContent: '', value: '', title: '', style: {}, dataset: {}, disabled: false,
  classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [],
  appendChild() {}, addEventListener() {}, setAttribute() {}, getAttribute: () => null });
const byId = (id) => (ELS[id] = ELS[id] || mk(id));
const dctx = { console, setTimeout: () => 0, alert: (m) => { dctx.__alert = m; },
  document: { addEventListener() {}, getElementById: byId, querySelectorAll: () => [], createElement: () => mk(''), body: mk('body') },
  localStorage: { getItem: () => null, setItem() {} }, location: { origin: 'http://localhost' }, window: {} };
vm.createContext(dctx);
require('./hxutil').load(dctx);
vm.runInContext(fs.readFileSync(D + 'js/payslip.js', 'utf8'), dctx);
vm.runInContext(SRC + `
this.__t = {
  set(emps, hours, y, m) { _employees = emps; _hoursA = hours; _hoursB = hours; _holidaysA = {}; _holidaysB = {};
    _registerA = {}; _registerB = {}; _currentYear = y; _currentMonth = m; _cutoffStateA = 'open'; _cutoffStateB = 'open'; _benefitsYtd = {}; },
  inc(cutoff, rows) { _applyIncentives(cutoff, rows); }, ver(v) { _codeVersion = v; },
  earn: _payEarnings, d: _payDeductions, slip: _computePaySlip, grid: renderPayGrid, build: _buildCutoffHtml, save: saveRegister,
  readVer: _readCodeVersion
};`, dctx);
const T = dctx.__t;
const KIM = { firstName: 'Kimberlyn', lastName: 'Blones', dailyRate: 1000, otherIncome: 0 };
const days = (ym) => Object.assign({}, ...['11', '12', '13', '14', '16', '17', '18', '19', '20', '21', '23', '24', '25']
  .map(d => ({ ['Blones, Kimberlyn|' + ym + '-' + d]: { employee: 'Blones, Kimberlyn', date: ym + '-' + d, dayType: 'Regular', hours: 8 } })));
const incRow = (period, amt, cat, extra) => Object.assign({ incentiveId: 'INC-' + period + '-' + amt, employee: 'Blones, Kimberlyn', period, cutoff: 'B', category: cat, amount: amt, status: 'Active', reason: 'Therma South' }, extra || {});

(async () => {
  // November B: outside payroll
  T.set([KIM], days('2026-11'), 2026, '11');
  T.inc('B', [incRow('2026-11-B', 8394.28, 'Commission')]);
  let e = T.earn(KIM, 'B');
  eq('11–25 Nov: gross is the 13 days only', e.grossPay, 13000);
  eq('  incentive in pay = 0', e.incentive, 0);
  eq('  paid outside payroll = 8,394.28', e.incentiveOutside, 8394.28);
  let dd = T.d(KIM, 'B');
  eq('  withholding tax on 13,000 − 800 = 12,200 only (the commission is not taxed here)', dd.wtax, 267.45);
  let slip = T.slip(KIM, 'B');
  ok('  the slip has no incentive lines, and says what is paid separately', slip.incentive === 0 && slip.incentiveLines.length === 0 &&
     slip.incentiveOutside === 8394.28 && slip.incentiveOutsideLines[0].category === 'Commission', slip);
  // October B: in payroll, unchanged
  T.set([KIM], days('2026-10'), 2026, '10');
  T.inc('B', [incRow('2026-10-B', 7690.64, 'Commission')]);
  e = T.earn(KIM, 'B');
  eq('11–25 Oct (before the cutover): gross still includes the commission', e.grossPay, 13000 + 7690.64);
  eq('  nothing outside payroll', e.incentiveOutside, 0);

  // the grid cell
  T.set([KIM], days('2026-11'), 2026, '11'); T.ver(8);
  T.inc('B', [incRow('2026-11-B', 8394.28, 'Commission')]);
  T.grid('B');
  let html = byId('payBGrid').innerHTML;
  ok('grid: the amount is shown dimmed, and nothing about accounting (A418)', /<span class="dh-dim dh-inc-out">₱8,394\.28<\/span>\s*<button/.test(html) &&
     !/Waiting for accounting|In Expenses|dh-inc-st/.test(html));
  ok('  its hover says it is paid outside payroll, not in this pay', /Commission — ₱8,394\.28 — paid outside payroll, not in this pay/.test(html));
  ok('  Gross Pay beside it is without it', /<td class="num computed highlight">₱13,000\.00<\/td>/.test(html));
  T.inc('B', [incRow('2026-11-B', 8394.28, 'Commission', { expNo: 'EXP-0500' })]);
  T.grid('B');
  ok('  recorded or not, the register looks the same (no EXP number, no status)', !/EXP-0500|In Expenses/.test(byId('payBGrid').innerHTML));

  // the approval PDF
  let b = T.build('B');
  ok('PDF: the register has no Incentive column', !/<th>Incentive<\/th>/.test(b.html) && /<th>Other Inc\.<\/th>\s*<th>Gross Pay<\/th>/.test(b.html));
  ok('  incentives are listed apart, with no accounting status (A418)', /<h3>Incentives paid outside payroll<\/h3>/.test(b.html) &&
     /Blones, Kimberlyn<\/td><td>Commission<\/td>[\s\S]*?₱8,394\.28<\/td><\/tr>/.test(b.html) && !/<th>Status<\/th>|In Expenses|Waiting for accounting|Accounting records/.test(b.html));
  ok('  with the plain note', /From the 2nd cutoff of November 2026 incentives are not paid through payroll/.test(b.html));
  ok('  and the "Incentives by type" (in payroll) table is not there', !/<h3>Incentives by type<\/h3>/.test(b.html));
  eq('  gross total 13,000', b.totals.grossPay, 13000);
  T.set([KIM], days('2026-10'), 2026, '10'); T.inc('B', [incRow('2026-10-B', 7690.64, 'Commission')]);
  b = T.build('B');
  ok('October\'s PDF keeps the Incentive column and "Incentives by type"', /<th>Incentive<\/th>/.test(b.html) && /<h3>Incentives by type<\/h3>/.test(b.html) && !/paid outside payroll/.test(b.html));

  // the old-backend guard
  T.set([KIM], days('2026-11'), 2026, '11'); T.inc('B', [incRow('2026-11-B', 8394.28, 'Commission')]); T.ver(7);
  T.grid('B');
  ok('old backend (v7): a banner says to paste Code.gs 8', /Paste Code\.gs version 8 before saving this cutoff\./.test(byId('payBGrid').innerHTML));
  dctx.apiSavePayrollRegister = async () => { dctx.__saved = true; return { success: true }; };
  const sres = await T.save('B');
  ok('  and Save Pay is held', sres === false && !dctx.__saved && /Paste Code\.gs version 8 first/.test(dctx.__alert || ''));
  T.ver(null); T.grid('B');
  ok('an unknown version does not block (an unreadable probe must not freeze payroll)', !/Paste Code\.gs version 8/.test(byId('payBGrid').innerHTML));
  T.set([KIM], days('2026-10'), 2026, '10'); T.ver(7); T.grid('B');
  ok('and October is never blocked', !/Paste Code\.gs version 8/.test(byId('payBGrid').innerHTML));
  dctx.fetchFromAPI = async () => ({ success: true, version: 8 });
  eq('the version is read from getCodeVersion', await T.readVer(), 8);
  dctx.fetchFromAPI = async () => { throw new Error('x'); };
  eq('  a failed read is null (unknown)', await T.readVer(), null);
  ok('loadPeriod reads it beside the others, outside the pinned Promise.all', /const verP = _readCodeVersion\(\);/.test(SRC) && /_codeVersion = await verP;/.test(SRC) && !/Promise\.all\(\[[^\]]*_readCodeVersion/.test(SRC));
  ok('A418: no accounting status anywhere on the payroll page (grid, history, PDF)', !/Waiting for accounting|In Expenses|_incExpenseStatus/.test(SRC));
  ok('the add form says where the money goes now', /id="incAddOut"[^>]*>Paid outside payroll — it is not added to this payslip\. Accounting is told and records it in Expenses\./.test(fs.readFileSync(D + 'director-payroll.html', 'utf8')));
  ok('voiding a recorded incentive names the expense to remove', /It was already recorded in Expenses as ' \+ expNo \+ ' — ask admin or the director to remove that expense\./.test(SRC));

  /* ── 3 · the payslip ───────────────────────────────────────────────────────────────────────── */
  console.log('\n3 · the payslip');
  T.set([KIM], days('2026-11'), 2026, '11'); T.inc('B', [incRow('2026-11-B', 8394.28, 'Commission')]);
  const ps = vm.runInContext('hxPayslipHtml', dctx)(T.slip(KIM, 'B'), { label: '2nd Cutoff — November 2026', range: 'x' });
  ok('"Incentive ₱0.00", then a line: Commission ₱8,394.28 paid separately, not in this payslip',
     /<td class="l">Incentive<\/td><td class="r">₱0\.00<\/td><\/tr><tr><td class="ps-note" colspan="2">Commission ₱8,394\.28 paid separately, not in this payslip<\/td><\/tr>/.test(ps), ps.slice(ps.indexOf('Incentive') - 40, ps.indexOf('Incentive') + 220));
  ok('  gross on the payslip is ₱13,000.00', /GROSS PAY<\/td><td class="r">₱13,000\.00/.test(ps));

  /* ── 4 · Expenses ──────────────────────────────────────────────────────────────────────────── */
  console.log('\n4 · Expenses: filled in, editable, recorded once');
  const XS = fs.readFileSync(D + 'js/flow-expenses.js', 'utf8');
  function expPage(list, search) {
    const els = {}, flashes = [], posts = [], marks = [];
    const el = (id) => (els[id] = els[id] || { id, _v: '', get value() { return this._v; }, set value(v) { this._v = v == null ? '' : String(v); },
      textContent: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {} });
    const x = { console, setTimeout,
      document: { addEventListener() {}, getElementById: el, querySelectorAll: () => [] },
      location: { search: search || '', pathname: '/flow-expenses.html' }, history: { replaceState() {} },
      URLSearchParams, flowEsc: (v) => String(v), flowToday: () => '2026-11-29', flowDate: (v) => String(v || '').slice(0, 10),
      flowRefreshKpis() {}, EXP_TYPE_MAP: undefined };
    vm.createContext(x);
    vm.runInContext(XS, x);
    vm.runInContext(`allExp = ${JSON.stringify(list || [])}; loadExpenses = async () => {}; flash = (t, ok) => __flash(t, ok);`, x);
    x.__flash = (t, good) => flashes.push({ t, good });
    x.apiGetIncentivesToRecord = async () => ({ success: true, data: [
      { incentiveId: 'INC-NOVB', period: '2026-11-B', employee: 'Blones, Kimberlyn', amount: 8394.28, category: 'Commission', reason: 'Therma South', status: 'Active', expNo: '' },
      { incentiveId: 'INC-BONUS', period: '2026-11-B', employee: 'Simeon, Angelica', amount: 2500, category: 'Performance Bonus', reason: '', status: 'Active', expNo: '' },
      { incentiveId: 'INC-VOID', period: '2026-11-B', employee: 'Lucena, Gerald', amount: 1000, category: 'Referral', reason: '', status: 'Voided', expNo: '' }] });
    x.apiMarkIncentiveRecorded = async (id, no) => { marks.push([id, no]); return { success: true }; };
    x.postFlow = async (action, p) => { posts.push([action, p]); return { success: true, expNo: 'EXP-0600', message: 'Expense EXP-0600 recorded.' }; };
    return { x, el, flashes, posts, marks, run: (code) => vm.runInContext(code, x) };
  }
  {
    const pg = expPage([], '?incentive=INC-NOVB');
    await pg.run('_incPrefill()');
    const v = (id) => pg.el(id).value;
    ok('the form opens filled in', pg.el('expModal').classList && v('fCategory') === 'Commission' && v('fAmount') === '8394.28' &&
       v('fDescription') === 'Commission — Blones, Kimberlyn — 2nd cutoff, November 2026' && v('fVoucher') === 'INC-NOVB' && v('fNotes') === 'Therma South',
       { cat: v('fCategory'), amt: v('fAmount'), desc: v('fDescription'), vou: v('fVoucher'), notes: v('fNotes') });
    ok('  Paid from is left for them to choose', v('fPaidFrom') === '');
    ok('  the note says where it came from', /From payroll incentive INC-NOVB \(paid outside payroll\)/.test(pg.el('expFromInc').textContent) && pg.el('expFromInc').style.display === '');
    pg.el('fDescription').value = 'Commission — Kim — edited';                 // fully editable
    pg.el('fPaidFrom').value = '1010';
    await pg.run('submitExpense()');
    const [action, p] = pg.posts[0] || [];
    ok('Save adds the expense with Legacy Key INC:INC-NOVB and the edited fields', action === 'addExpense' && p.legacyKey === 'INC:INC-NOVB' &&
       p.description === 'Commission — Kim — edited' && p.paidFrom === '1010' && p.amount === 8394.28, p);
    ok('  then marks the incentive recorded with the new expense', JSON.stringify(pg.marks) === JSON.stringify([['INC-NOVB', 'EXP-0600']]));
    ok('  and says so', /Recorded as EXP-0600 in Expenses\./.test((pg.flashes[pg.flashes.length - 1] || {}).t || ''));
  }
  {
    const pg = expPage([], '?incentive=INC-BONUS');
    await pg.run('_incPrefill()');
    ok('a Performance Bonus fills category Employee benefits', pg.el('fCategory').value === 'Employee benefits');
  }
  {
    const pg = expPage([{ rowIndex: 9, expNo: 'EXP-0555', legacyKey: 'INC:INC-NOVB', category: 'Commission', amount: 8394.28 }], '?incentive=INC-NOVB');
    await pg.run('_incPrefill()');
    ok('an expense already carrying the key is opened for editing instead', pg.el('expRowIndex').value === '9' && pg.posts.length === 0);
    ok('  and the incentive is marked with it', JSON.stringify(pg.marks) === JSON.stringify([['INC-NOVB', 'EXP-0555']]));
  }
  {
    const pg = expPage([], '?incentive=INC-VOID');
    await pg.run('_incPrefill()');
    ok('a voided incentive opens nothing and says why', /voided/.test((pg.flashes[0] || {}).t || '') && pg.posts.length === 0);
  }
  {
    const pg = expPage([], '?incentive=INC-NOVB');
    await pg.run('_incPrefill()'); pg.run('closeExpModal()'); pg.run('openExpModal()');
    await pg.run('submitExpense()');
    ok('closing and adding a plain expense does not carry the incentive key', !(pg.posts[0] && pg.posts[0][1].legacyKey));
  }

  /* ── 5 · the accounting card ───────────────────────────────────────────────────────────────── */
  console.log('\n5 · the accounting card');
  const CS = fs.readFileSync(D + 'js/incentive-record-card.js', 'utf8');
  async function card(reply, line) {
    const sec = { id: 'incRecordCard', innerHTML: '', style: { display: 'none' }, dataset: line ? { line: '1' } : {} };
    const x = { console, setTimeout: () => 0, document: { readyState: 'complete', getElementById: (id) => (id === 'incRecordCard' ? sec : null), addEventListener() {} },
      hxEsc: (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;'), encodeURIComponent };
    x.window = x;
    x.apiGetIncentivesToRecord = typeof reply === 'function' ? reply : async () => reply;
    vm.createContext(x); vm.runInContext(CS, x);
    await x.incRecordCardLoad();
    return sec;
  }
  let sec = await card({ success: true, data: [
    { incentiveId: 'INC-NOVB', period: '2026-11-B', employee: 'Blones, Kimberlyn', amount: 8394.28, category: 'Commission', reason: 'Therma South', givenBy: 'Neil Estur', status: 'Active', expNo: '' },
    { incentiveId: 'INC-DONE', period: '2026-11-B', employee: 'Simeon, Angelica', amount: 2500, category: 'Performance Bonus', status: 'Active', expNo: 'EXP-0501' },
    { incentiveId: 'INC-UNDO', period: '2026-11-B', employee: 'Lucena, Gerald', amount: 1000, category: 'Referral', status: 'Voided', expNo: 'EXP-0502' }] });
  ok('shown when there is something to record', sec.style.display === '' && /<h2>Incentives to record<\/h2>/.test(sec.innerHTML));
  ok('  the head says how many and how much', /Paid outside payroll — 1 to put in Expenses, ₱8,394\.28/.test(sec.innerHTML));
  ok('  a pending one: name, type, cutoff, giver, reason, amount, Record', /Blones, Kimberlyn <span class="ir-type">Commission<\/span>/.test(sec.innerHTML) &&
     /2nd cutoff, November 2026 · given by Neil Estur · Therma South/.test(sec.innerHTML) && /₱8,394\.28/.test(sec.innerHTML) &&
     /<a class="btn btn-sm btn-primary ir-go" href="flow-expenses\.html\?incentive=INC-NOVB">Record<\/a>/.test(sec.innerHTML));
  ok('  a recorded one is not listed', !/Simeon/.test(sec.innerHTML));
  ok('  voided after it was recorded: says who must remove the expense, no Record button', /Voided after it was recorded — EXP-0502 should be removed \(the director or admin can\)\./.test(sec.innerHTML) &&
     !/incentive=INC-UNDO/.test(sec.innerHTML));
  sec = await card({ success: true, data: [{ incentiveId: 'X', period: '2026-11-B', employee: 'A', amount: 10, category: 'Other', status: 'Active', expNo: 'EXP-1' }] });
  ok('hidden when there is nothing to record', sec.style.display === 'none');
  sec = await card({ success: false, message: 'Unknown action: getIncentivesToRecord' });
  ok('hidden, quietly, on an old backend', sec.style.display === 'none');
  sec = await card(async () => { throw new Error('network'); });
  ok('hidden on a failed read', sec.style.display === 'none');
  const AH = fs.readFileSync(D + 'accounting-home.html', 'utf8'), AM = fs.readFileSync(D + 'js/admin-day-model.js', 'utf8');
  ok('on the admin home, a kind inside "Needs you" (A449): to record, each to its filled-in form, and a voided one still in Expenses', /title: 'Incentives to record in Expenses'/.test(AM) && /_adUrl\('flow-expenses\.html', 'incentive', _ddS\(r\.incentiveId\)\)/.test(AM) && /title: 'Expenses of voided incentives'/.test(AM));
  ok('on the accounting home, lines inside "Needs you" (A432)', /<section class="hx-glass" id="inbox">[\s\S]*?<div class="fa-list fa-rich fa-extra" id="incRecordCard" data-line="1" style="display:none;"><\/div>[\s\S]*?<\/section>/.test(AH));
  ok('  it loads the script and its sheet', /<script src="js\/incentive-record-card\.js"><\/script>/.test(AH) && /<link rel="stylesheet" href="css\/incentive-record-card\.css">/.test(AH));
  sec = await card({ success: true, data: [
    { incentiveId: 'INC-NOVB', period: '2026-11-B', employee: 'Blones, Kimberlyn', amount: 8394.28, category: 'Commission', status: 'Active', expNo: '' },
    { incentiveId: 'INC-UNDO', period: '2026-11-B', employee: 'Lucena, Gerald', amount: 1000, category: 'Referral', status: 'Voided', expNo: 'EXP-0502' }] }, true);
  ok('A432 — as lines: who, the amount and Record, straight to the filled-in form', sec.style.display === '' &&
     /<a href="flow-expenses\.html\?incentive=INC-NOVB" class="fa-row" data-tone="warn">/.test(sec.innerHTML) && /Blones, Kimberlyn \(Commission, 2nd cutoff, November 2026\)/.test(sec.innerHTML) &&
     /<span class="fa-amt">₱8,394\.28<\/span><span class="fa-verb">Record<\/span>/.test(sec.innerHTML) && !/<h2>/.test(sec.innerHTML), sec.innerHTML);
  ok('  the voided one is its own line, with no Record', /EXP-0502 should be removed \(the director or admin can\)<\/span><span class="fa-amt">₱1,000\.00<\/span><span class="fa-verb">Open<\/span>/.test(sec.innerHTML) && !/incentive=INC-UNDO/.test(sec.innerHTML));

  console.log('\n' + (FAIL ? FAIL + ' FAILED' : 'all ' + N + ' passed'));
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
