/* A451 — ADMIN'S DAY: Home and the bell from small reads (getAdminDay, FlowAPI 216), and the team's new daily reports to read.
 *
 * Run:  node tests/flow/a451-admin-day.js
 *
 *   1 · getAdminDay: admin only, no bank account, small, and each list as its own page gives it
 *   2 · Home and the bell say the same from it as from the whole lists; an older FlowAPI and a lost part read the lists
 *   3 · kept until a save changes it
 *   4 · admin reads every report and every planned visit, and saves, submits or approves none of them for someone else
 *   5 · the doors and the pages
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const { load, call } = require('./gasload');
const ROOT = path.join(__dirname, '..', '..') + '/', read = (f) => fs.readFileSync(ROOT + 'dashboard/' + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, g, w) => ok(l, JSON.stringify(g) === JSON.stringify(w), { got: g, want: w });
const sec = (t) => console.log('\n== ' + t + ' ==');
const J = (x) => JSON.parse(JSON.stringify(x));

/* ── the made-up world ── */
const p2 = (n) => String(n).padStart(2, '0'), NOW = new Date(); NOW.setHours(10, 0, 0, 0);
const day = (n) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return d; }, ymd = (n) => { const d = day(n); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }, iso = (n) => day(n).toISOString();
const REPS = ['Ana Reyes', 'Ben Cruz'], who = (role, name, user) => ({ actorRole: role, actorName: name, actorUsername: user });
const ADA = who('admin', 'Ada Admin', 'admin'), ANA = who('sales', 'Ana Reyes', 'sales1'), HANA = who('hr', 'Hana HR', 'hr'), YEAR = String(NOW.getFullYear());
function world() {
  const s = {}, add = (t, o) => { (s[t] = s[t] || []).push(o); };
  Object.keys(load(null, {}).SCHEMA).forEach(n => { s[n] = []; });
  [['clientBookRoles', 'director,sales,admin,management'], ['clientsTodayStart', ymd(-20)], ['hiddenPeople', JSON.stringify(['test'])]].forEach(([k, v]) => add('FlowSettings', { Key: k, Value: v }));
  const PR = ['Requested', 'Sourcing', 'Mgmt Priced', 'Returned to Sales', 'Partly Quoted', 'For Mgmt Pricing', 'Quoted'];
  PR.forEach((st, i) => { add('PricingRequests', { 'PR No': 'PR-' + i, Date: ymd(-i), 'Requested By': REPS[i % 2], Salesperson: REPS[i % 2], Customer: 'Sample ' + i, Status: st, 'Created At': iso(-i) });
    for (let k = 0; k <= i % 3; k++) add('PricingRequestItems', { 'PR No': 'PR-' + i, Line: k + 1, 'Item Name': 'Item', Qty: 1 }); });
  for (let i = 0; i < 6; i++) { add('Quotations', { 'Quotation No': 'Q-' + i, Date: ymd(-i), Customer: 'Sample ' + i, Status: i < 3 ? 'Pending Admin' : 'Approved', Total: i === 1 ? '' : 1000 * (i + 1), 'Discount %': i === 2 ? 10 : '', 'Created By': REPS[i % 2], Salesperson: REPS[i % 2], 'Created At': iso(-i) });
    add('QuotationItems', { 'Quotation No': 'Q-' + i, 'Item Name': 'Item', 'Quoted Qty': 2, 'Quoted Price': 700, 'Option No': '' }); }
  for (let i = 0; i < 14; i++) { const so = 'SO-' + i, po = 'PO-' + i, total = 10000 * (i + 1);
    add('SalesOrders', { 'SO No': so, Date: ymd(-i * 5), Customer: 'Sample ' + i, Status: i === 13 ? 'Delivered' : 'Open', Total: total, 'Created By': 'Ada Admin', 'Created At': iso(-i * 5) });
    if (i > 2) add('PurchaseOrders', { 'PO No': po, 'SO No': so, Date: ymd(-i * 5 + 1), Supplier: 'Supplier ' + i, Currency: i % 4 ? 'PHP' : 'USD', 'Total Purchase (FC)': 400 * i, Status: i === 4 ? 'Rejected' : 'Approved', 'Approved At': iso(-i * 4), 'Created At': iso(-i * 5) });
    if (i > 6) { add('MaterialsReceiving', { 'MR No': 'MR-' + i, 'PO No': po, 'SO No': so, Date: ymd(-i), Supplier: 'Supplier ' + i }); add('ReceivingItems', { 'MR No': 'MR-' + i, 'Item Name': 'Item', 'Qty Received': 1, 'Purchase Price/Unit (PHP)': 100 }); }
    if (i > 9) { add('Invoices', { 'INV No': String(300 + i), 'SO No': so, Date: ymd(-i), Customer: 'Sample ' + i, 'Total Sales': total, 'Total COGS': total / 2 });
      add('ARAging', { 'AR No': 'AR-' + i, 'INV No': String(300 + i), 'SO No': so, Customer: 'Sample ' + i, 'Amount (PHP)': total, 'Collected (PHP)': i === 13 ? total : i * 10, Status: i === 13 ? 'Paid' : 'Unpaid', 'Due Date': ymd(i === 10 ? 9 : -i * 7), 'Created At': iso(-30) }); }
    if (i > 11) add('SOCostDetails', { 'SO No': so, Sales: total, 'Total COGS': total / 4, Source: 'x' });
    add('APAging', { 'AP No': 'AP-' + i, 'PO No': po, Supplier: 'Supplier ' + i, Currency: 'PHP', 'Amount (PHP)': total / 2, 'Paid (PHP)': i % 4 ? 100 : total / 2, Status: i % 4 ? 'Unpaid' : 'Paid', 'Due Date': ymd(20 - i * 6), 'Created At': iso(-20) });
    add('PaymentRequests', { 'PR No': 'PRF-' + i, Type: i % 3 ? 'Other' : 'PO', 'PO No': i % 3 ? '' : po, Supplier: 'Supplier', Payee: 'Payee ' + i, Currency: i % 7 ? 'PHP' : 'USD', Amount: 1000 + i, 'Amount (PHP) Est': i % 7 ? 0 : 50000, Purpose: 'Sample', 'Payment Method': ['Bank transfer', 'Cash', 'Telegraphic Transfer', 'Check'][i % 4],
      'Bank Name': 'SECRET BANK', 'Account Number': '9988-7766-5544', 'Account Name': 'SECRET NAME', Status: ['Pending Admin', 'Approved', 'Pending Accounting', 'Approved', 'Paid', 'Pending Director', 'Approved'][i % 7], 'Created By': 'Ada Admin', 'Created At': iso(-i), 'Updated At': iso(-i), 'Dir Approved At': iso(-1) });
    add('Shipments', { 'Shipment ID': 'SHM-' + i, 'SO No': so, 'PO No': i % 2 ? po : '', Customer: 'Sample ' + i, Principal: 'Maker', Item: 'Tool', ETA: i % 5 === 4 ? '' : ymd(i % 2 ? i - 6 : 1), Status: i === 5 ? 'Arrived' : 'In transit', 'Stages (JSON)': '{}' });
    add('Expenses', { 'Exp No': 'EXP-' + i, Date: i === 13 ? (YEAR - 1) + '-06-05' : i % 2 ? YEAR + '-01-0' + (i % 9 + 1) : 'MIDNIGHT', Type: 'Operating Expense', Category: 'Fuel', Amount: 111 * i, 'Created At': iso(-i) });
    add('Inventory', { 'Item No': 'IT-' + i, Description: 'Item ' + i, 'Available Balance': i - 2, Type: i === 4 ? 'Catalog' : i === 5 ? '' : 'Stock', 'Item ID': 'ID-' + i });
    add('ActivityLog', { Timestamp: iso(i < 4 ? -1 : 0), Date: ymd(i < 4 ? -1 : 0), User: 'Ada Admin', Module: 'Quotation', Action: 'Created', 'Ref No': 'Q-' + i }); }
  add('Inventory', { 'Item No': 'IT-99', Description: 'Plenty', 'Available Balance': 400, Type: 'Stock', 'Item ID': 'ID-99' });
  for (let i = 0; i < 3; i++) { add('WebRequests', { Ref: 'W-' + i, Kind: 'Quote', 'Received At': iso(-i), Name: 'Visitor ' + i, Company: i ? 'Company ' + i : '', Email: 'visitor@example.test', Phone: '0917', Subject: 'Hello', 'Item Count': i, Status: i === 2 ? 'Done' : 'New', 'Handled At': iso(0) });
    add('FieldCollections', { 'Batch No': 'FC-' + i, At: iso(-i), Date: ymd(-i), Customer: 'Sample ' + i, Outcome: 'Collected', 'Amount (PHP)': 900 + i, Status: i ? 'New' : 'Acknowledged', By: 'Dana Director' });
    add('VisitPlans', { 'Visit Plan No': 'VP-' + i, Date: ymd(i + 1), Time: '10:00', User: REPS[i % 2], Company: 'Sample ' + i, Purpose: 'Presentation', Status: 'Pending Director', 'Created By': REPS[i % 2], 'Created At': iso(-1) }); }
  REPS.forEach((r, k) => { for (let j = 0; j < 4; j++) add('ClientDay', { No: 'CD-' + k + j, Owner: r, 'Client No': 'CB-' + j, Company: 'Sample ' + j, 'Planned For': ymd(0), Purpose: 'Follow up', Status: j < 2 ? 'Updated' : 'Open', 'Updated At': iso(0) });
    add('ProofReports', { 'Report No': 'R' + k, Date: ymd(0), User: r, Role: 'sales', Kind: 'sales', 'Report JSON': '{"lines":[]}', 'Updated At': iso(0), 'Submitted At': k ? '' : iso(0) }); });
  return s;
}
function server(o2c) {
  const w = world(); if (o2c) { w.FlowSettings.push({ Key: 'o2c', Value: 'on' }); }
  const c = load(null, w), m = {}, cache = { hits: 0 };
  c.CacheService = { getScriptCache: () => ({ get: (k) => (m[k] === undefined ? null : (cache.hits++, m[k])), put: (k, v) => { m[k] = v; }, remove: (k) => { delete m[k]; }, getAll: (ks) => { const o = {}; ks.forEach(k => { if (m[k] !== undefined) o[k] = m[k]; }); return o; }, putAll: (o) => Object.assign(m, o) }) };
  c.Utilities.gzip = (b) => ({ getBytes: () => zlib.gzipSync(Buffer.from(b.bytes)) }); c.Utilities.ungzip = (b) => ({ getDataAsString: () => zlib.gunzipSync(b.getBytes()).toString() });
  c._now = () => new Date(NOW); c.__m = m;
  w.Expenses.forEach(r => { if (r.Date === 'MIDNIGHT') r.Date = new (vm.runInContext('Date', c))(+YEAR, 0, 1); });   // as the sheet gives a day: midnight here, the evening before in UTC
  return c;
}
const AUTH = (() => { const s = read('js/auth.js'), i = s.indexOf('async function flowComputeActions('), a = s.indexOf('const FLOW_OVERSIGHT_ROLES'), b = s.indexOf('function flowOwnsRecordsOnly(x)'); return s.slice(a, s.indexOf('\n}', b) + 2) + '\n' + s.slice(i, s.indexOf('\nfunction _flowActionIconSvg')); })();
const SCRIPTS = ['js/flow-api.js', 'js/clients-today-model.js', 'js/time-in-model.js', 'js/team-daily-reports-model.js', 'js/director-day-model.js', 'js/accounting-profit.js', 'js/admin-day-model.js', 'js/admin-day.js'].filter(f => fs.existsSync(ROOT + 'dashboard/' + f));
const USERS = REPS.map((r, i) => ({ name: r, username: 'sales' + (i + 1), role: 'sales' })).concat([{ name: 'Ada Admin', username: 'admin', role: 'admin' }]);
function page(srv, o) {
  o = o || {};
  const els = {}, asked = [], ses = o.ses || {};
  const el = (id) => (els[id] = els[id] || { id, textContent: '', innerHTML: '', hidden: false, children: [], style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, insertBefore() {} });
  const box = (m) => ({ getItem: (k) => (m[k] === undefined ? null : m[k]), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, key: (i) => Object.keys(m)[i], get length() { return Object.keys(m).length; } });
  const c = { console, Math, JSON, Date, Promise, Object, Array, String, Number, Set, Map, Intl, isNaN, isFinite, parseFloat, parseInt, encodeURIComponent, RegExp, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0,
    navigator: { userAgent: 'node' }, location: { href: '', hash: '', search: '', pathname: '/admin.html', replace() {} }, localStorage: box({}), sessionStorage: box(ses),
    document: { visibilityState: 'visible', addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], createElement: () => el('x' + Math.random()), documentElement: el('html'), body: el('body') }, fetch: () => new Promise(() => {}) };
  c.window = c; vm.createContext(c); require('./hxutil').load(c);
  SCRIPTS.forEach(f => vm.runInContext(read(f), c, { filename: f })); vm.runInContext(AUTH, c);
  c.__srv = (a, p) => { asked.push(a + (p && p.parts ? '(' + p.parts + ')' : '')); if (o.old && a === 'getAdminDay') return { success: false, message: 'Unknown action: getAdminDay' }; if (o.lose && o.lose(a, p)) throw new Error('lost'); return J(call(srv, a, Object.assign({}, p, ADA))); };
  c.__users = USERS;
  vm.runInContext(`fetchFlow = async (a, p) => __srv(a, p); postFlow = async (a, p) => __srv(a, p); flowVersionAtLeast = async (n) => 216 >= n;
    var apiGetUsers = async () => ({ success: true, data: __users }), apiGetAttendance = async () => ({ success: false }), apiGetIncentivesToRecord = async () => ({ success: true, data: [] });
    adDrawNeeds = adDrawOrders = adKeep = () => {}; AD.me = { name: 'Ada Admin', username: 'admin', role: 'admin' };`, c);
  return { c, asked, els, run: (s) => vm.runInContext(s, c) };
}
const SAID = { 'Needs you': 'AD.needs', 'Orders on the way': 'AD.orders', Money: 'AD.money', 'Team today': '(T => ({ drawn: ddTeam({ clients: T.clients, reports: T.reports, board: T.board, hide: flowIsHidden }), reads: T.reads, starts: T.starts, off: T.off }))(AD.team)', 'Recent activity': 'AD.act' };
const PARTS = ['web', 'work', 'orders', 'profit', 'team', 'activity'];

(async () => {
  sec('1 · getAdminDay');
  {
    const c = server(), r = call(c, 'getAdminDay', ADA), text = JSON.stringify(r);
    ok('all six parts', r.success && PARTS.every(k => r.parts[k] && r.parts[k].success), Object.keys(r.parts || {}).map(k => [k, r.parts[k].message]));
    ok('no bank name, account name or number in it', !/SECRET|9988-7766/.test(text) && !/"(bank|account)[a-z ]*":/i.test(text));
    ok('no visitor\'s email or phone either', !/example\.test|0917/.test(text));
    eq('any other role is refused', ['director', 'management', 'accounting', 'sales', 'hr', 'leadgen', 'marketing', ''].map(x => call(c, 'getAdminDay', Object.assign({}, ADA, { actorRole: x })).success), Array(8).fill(false));
    ok('  and so are a call with no name and one that did not come through the app', !call(c, 'getAdminDay', Object.assign({}, ADA, { actorName: '' })).success && !call(c, 'getAdminDay', Object.assign({ flowSecret: '' }, ADA)).success);
    ok('  a part that does not exist is not made up', Object.keys(call(c, 'getAdminDay', Object.assign({ parts: 'work,constructor,nope' }, ADA)).parts).join() === 'work');
    ok('getDirectorDay still refuses admin', call(c, 'getDirectorDay', ADA).success === false);
    [false, true].forEach(o2c => { const s = server(o2c), whole = call(s, 'getShipments', ADA).data, bare = call(s, 'getAdminDay', Object.assign({ parts: 'orders' }, ADA)).parts.orders.ships;
      eq('the shipments: the same status and arrival as their page' + (o2c ? ', also with the new order recording on' : ''), J(bare).map(x => [x.shipmentId, x.status, x.eta, x.soNo]), J(whole).map(x => [x.shipmentId, x.status, x.eta, x.soNo])); });
    ok('  their page still gets every stage', call(c, 'getShipments', ADA).data.every(x => x.progress && x.progress.total > 0 && x.supplierKind !== undefined) && call(c, 'getShipments', Object.assign({ bare: 'true' }, ADA)).data.every(x => x.progress));
  }

  sec('2 · Home and the bell');
  {
    const a = page(server()), b = page(server(), { old: true });
    await a.run('adLoad()'); await b.run('adLoad()');
    Object.keys(SAID).forEach(k => { const f = (x) => JSON.stringify(x), x = J(a.run(SAID[k]) || null), y = J(b.run(SAID[k]) || null); ok(k + ': the same from the small reads as from the whole lists', f(x) === f(y) && f(x).length > 40, { small: x, whole: y }); });
    eq('  every job has something waiting, so that says something', a.run('AD.needs.jobs.map(j => j.key).join()'), 'quote,buy,receive,bill,stock');
    eq('  with every kind of it', a.run('AD.needs.jobs.map(j => j.kinds.length).join()'), b.run('AD.needs.jobs.map(j => j.kinds.length).join()'));
    ok('  and nothing failed', a.run('AD.needs.failed.length + AD.needs.loading.length') === 0 && a.run('AD.money.net.net') === b.run('AD.money.net.net') && a.run('AD.money.net.net') !== 0);
    ok('Home asks for small reads only', a.asked.every(x => /^getAdminDay/.test(x)) && a.asked.length <= 5, a.asked);
    ok('  an older FlowAPI: the whole lists', b.asked.includes('getSalesOrders') && b.asked.includes('getExpenses'), b.asked);
    const n = b.asked.filter(x => /getAdminDay/.test(x)).length; await b.run('adLoad()'); ok('    and the small read is not tried again', b.asked.filter(x => /getAdminDay/.test(x)).length === n);
    const ses = {}; const o1 = page(server(), { old: true, ses }); await o1.run('adLoad()'); const o2 = page(server(), { old: true, ses }); await o2.run('adLoad()'); ok('    nor on the next page', !o2.asked.some(x => /getAdminDay/.test(x)), o2.asked);
    const l = page(server(), { lose: (x, p) => x === 'getAdminDay' && /orders/.test(p.parts) }); await l.run('adLoad()');
    ok('  one part lost: its lists are read, the others stay small', l.asked.includes('getSalesOrders') && !l.asked.includes('getARAging') && JSON.stringify(l.run('AD.orders')) === JSON.stringify(a.run('AD.orders')), l.asked);

    const bell = async (pg) => J(await pg.run('flowComputeActions(AD.me)')).map(x => [x.tone, x.text, x.link, x.amt == null ? null : Math.round(x.amt)]).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
    const x = page(server()), y = page(server(), { old: true }), bx = await bell(x), by = await bell(y);
    ok('the bell says the same (' + bx.length + ' lines)', bx.length >= 12 && JSON.stringify(bx) === JSON.stringify(by), { small: bx, whole: by });
    ok('  with small reads for its lists', x.asked.filter(z => /getAdminDay/.test(z)).length === 2 && !x.asked.some(z => /getQuotations|getSalesOrders|getPaymentRequests|getInventory|getARAging|getWebRequests/.test(z)), x.asked);
    const two = page(server()); await Promise.all([two.run('adLoad()'), bell(two)]);
    eq('  Home and the bell together ask for each part once', PARTS.map(k => two.asked.filter(z => new RegExp('\\b' + k + '\\b').test(z)).length), [1, 1, 1, 1, 1, 1]);
    const ac = page(server()); ac.run("AD.me = { name: 'Alma Accounting', username: 'acct', role: 'accounting' }"); await ac.run('flowComputeActions(AD.me)'); ok('  accounting\'s bell never asks for admin\'s read', !ac.asked.some(z => /getAdminDay/.test(z)) && ac.asked.includes('getSalesOrders'));
  }

  sec('3 · kept until a save changes it');
  {
    const c = server(), ask = (parts) => call(c, 'getAdminDay', Object.assign({ parts }, ADA)).parts;
    const first = ask('orders').orders, again = ask('orders').orders;
    ok('the second look is the kept answer', first._age === undefined && again._age >= 0 && JSON.stringify(again.sos) === JSON.stringify(J(first.sos)), again._age);
    ok('what comes from the website and the day\'s activity is read every time', ask('web,activity') && ['web', 'activity'].every(k => ask(k)[k]._age === undefined));
  }

  sec('4 · the team\'s reports');
  {
    const c = server(), all = (w) => call(c, 'getProofReports', Object.assign({ kind: 'all', from: ymd(0), to: ymd(0) }, w));
    eq('admin reads every person\'s report', all(ADA).data.map(r => r.user).sort(), REPS);
    eq('  the same rows as HR', JSON.stringify(all(ADA).data), JSON.stringify(all(HANA).data));
    ok('  a rep still only their own', all(ANA).success === false || all(ANA).data.every(r => r.user === 'Ana Reyes'));
    call(c, 'saveProofReport', Object.assign({ date: ymd(0), kind: 'admin', reportJson: '{"v":2,"am":{},"lines":[]}' }, who('admin', 'Alan Admin', 'admin2')));
    const own = (w) => call(c, 'getProofReports', Object.assign({ kind: 'admin', from: ymd(0), to: ymd(0) }, w));
    ok('admin\'s own page, which names nobody, never gets another admin\'s report', own(ADA).success && own(ADA).data.length === 0 && own(who('admin', 'Alan Admin', 'admin2')).data.length === 1, own(ADA).data);
    ok('  the Team tab, which names the person, does', own(Object.assign({ user: 'Alan Admin' }, ADA)).data.length === 1 && all(ADA).data.length === 3 && own(HANA).data.length === 1);
    const report = { user: 'Ana Reyes', date: ymd(0), kind: 'sales', report: '{"lines":[]}' };
    ['saveProofReport', 'submitProofReport'].forEach(a => { const before = JSON.stringify(all(HANA).data), r = call(c, a, Object.assign({}, report, ADA)); ok(a + ' of a rep\'s report is refused', r.success === false && JSON.stringify(all(HANA).data) === before, r); });
    const v = call(c, 'getVisitPlans', Object.assign({ from: ymd(0), to: ymd(9) }, ADA));
    eq('admin reads the planned visits', v.success && v.data.length, 3);
    ['saveVisitPlan', 'submitVisitPlan', 'decideVisitPlan', 'approveVisitPlan', 'markVisitDone', 'cancelVisitPlan'].filter(a => c.HANDLERS[a]).forEach(a => { const was = JSON.stringify(c.__store ? c.__store.VisitPlans : call(c, 'getVisitPlans', HANA).data);
      const r = call(c, a, Object.assign({ visitPlanNo: 'VP-0', decision: 'approve', status: 'Approved', date: ymd(1), company: 'Sample', purpose: 'x' }, ADA)); ok('  ' + a + ' is refused', r.success === false && JSON.stringify(c.__store ? c.__store.VisitPlans : call(c, 'getVisitPlans', HANA).data) === was, r); });
    ok('  marketing still may not', call(c, 'getVisitPlans', Object.assign({}, ADA, { actorRole: 'marketing' })).success === false);
  }

  sec('5 · the doors and the pages');
  {
    const py = fs.readFileSync(ROOT + 'blueprints/flow.py', 'utf8'), c = load(null, {});
    ok('getAdminDay goes through the signed-in door on all three sides', /"getAdminDay"/.test(py) && /'getAdminDay'/.test(read('js/flow-api.js')) && c._SECURED.getAdminDay === 1 && !c.MUTATIONS.getAdminDay);
    /* the Team tab: only once FlowAPI 216 answered; then at once on every page */
    const ls = {}, t = { localStorage: { getItem: (k) => (ls[k] === undefined ? null : ls[k]), setItem: (k, v) => { ls[k] = String(v); } }, location: { pathname: '/my-daily-report.html' }, Number, Math, hxEsc: (x) => String(x), Promise, JSON };
    vm.createContext(t); vm.runInContext(read('js/hx-tabs.js'), t);
    const tabs = (p, r) => { t.__a = [p, r]; return (vm.runInContext('hxTabsHtml(__a[0], __a[1])', t).match(/>([^<]+)<\/a>/g) || []).map(x => x.slice(1, -4)).join(); };
    const other = ['accounting', 'management'].map(r => tabs('all-daily-reports.html', r)).join(' / ');
    eq('Daily reports before 216: no Team tab for admin', tabs('my-daily-report.html', 'admin'), '');
    ls.hx_flow_seen = '216'; eq('  after it: My report and Team', [tabs('my-daily-report.html', 'admin'), tabs('team-daily-reports.html', 'admin')], ['My report,Team', 'My report,Team']);
    eq('  the other roles\' tabs never change with it', [other, ['accounting', 'management'].map(r => tabs('all-daily-reports.html', r)).join(' / ')], Array(2).fill('New daily report,My daily report,All daily reports / All daily reports,New daily reports'));
    ok('  the page itself says so before 216, and opens for admin', /role === 'admin' \? 216 : 185/.test(read('js/team-daily-reports.js')) && /\['management', 'director', 'hr', 'admin'\]/.test(read('js/auth.js')));
    /* the old pages */
    const o = {}; vm.createContext(o); vm.runInContext(read('js/old-page.js'), o);
    const pages = vm.runInContext('Object.keys(OLD_PAGES)', o), line = (p, r) => { o.__a = [p, r]; return vm.runInContext('oldPageLine(__a[0], __a[1])', o); };
    ok('the six old pages say "Old records only" to admin, with a link that is there', pages.length === 6 && pages.every(p => /Old records only\./.test(line(p, 'admin')) && fs.existsSync(ROOT + 'dashboard/' + line(p, 'admin').match(/href="([^"]+)"/)[1]) && /js\/old-page\.js/.test(read(p))), pages);
    ok('  accounting and management, who still use All daily reports, never see it', !line('all-daily-reports.html', 'accounting') && !line('all-daily-reports.html', 'management') && !line('admin.html', 'admin'));
    ok('  and test, User and the two who left are out of their lists', ['admin-reports', 'admin-summary', 'admin-team', 'admin-targets'].every(p => /js\/flow-api\.js/.test(read(p + '.html')) && /oldShown\(/.test(read('js/' + (p === 'admin-reports' || p === 'admin-team' ? p : p + '-inline') + '.js')) && /oldNames\(\)/.test(read('js/' + (p === 'admin-reports' || p === 'admin-team' ? p : p + '-inline') + '.js'))));
    ok('Reports says "Invoiced only" to admin, whose Profit by month counts every order', ['flow-accounting', 'accounting-summary'].every(f => /_hxTabsRole\(\) === 'admin' \? '<b>Invoiced only<\/b>/.test(read('js/' + f + '.js'))));
    ok('FlowAPI 216 or later', c.FLOW_VERSION >= 216, c.FLOW_VERSION);
  }
  console.log(FAIL ? '\n' + FAIL + ' of ' + N + ' FAILED' : '\nall ' + N + ' passed');
  process.exit(FAIL ? 1 : 0);
})();
