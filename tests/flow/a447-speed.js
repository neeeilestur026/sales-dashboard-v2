/* A447 — FASTER: the director's Home in small reads (getDirectorDay), slow answers kept until a save changes them, the last
 * copy drawn at once, and the Client Book drawn before its slow lists (FlowAPI 215, js/director-day.js, js/flow-api.js,
 * js/client-book.js, js/api.js).
 *
 * Run:  node tests/flow/a447-speed.js
 *
 *   1 · a kept answer is the fresh answer; a save to a tab it was made from makes it again, any other save leaves it
 *   2 · who gets it: never another person's or role's; a new day, a refusal, no cache, too big, a broken cache
 *   3 · fewer trips: _lgDay, _fugCols and _fugFill give what they gave before
 *   4 · getDirectorDay: the director only, no bank number, and Home and the bell say the same from it as from the whole lists
 *   5 · the last copy: small, per person, no bank number, a week at most, gone at sign-out, the same Home drawn from it
 *   6 · the Client Book: drawn before the slow lists, "Reading" instead of "None yet", nothing typed is lost
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const { load, call } = require('./gasload');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/', read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, g, w) => ok(l, JSON.stringify(g) === JSON.stringify(w), { got: g, want: w });
const sec = (t) => console.log('\n== ' + t + ' ==');
const J = (x) => JSON.parse(JSON.stringify(x));

/* ── the made-up world ── */
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[int(0, a.length - 1)];
const p2 = (n) => String(n).padStart(2, '0'), NOW = new Date(); NOW.setHours(10, 0, 0, 0);
const day = (n) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return d; }, ymd = (n) => { const d = day(n); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }, iso = (n) => day(n).toISOString();
const REPS = ['Ana Reyes', 'Ben Cruz', 'Carla Santos'], CO = Array.from({ length: 18 }, (_, i) => 'Sample Company ' + (i + 1)), YEAR = NOW.getFullYear();
const who = (role, name, user) => ({ actorRole: role, actorName: name, actorUsername: user });
const DIR = who('director', 'Dana Director', 'director'), MGR = who('management', 'Mario Manager', 'mgmt'), ANA = who('sales', 'Ana Reyes', 'sales1'), BEN = who('sales', 'Ben Cruz', 'sales2');
function world() {
  seed = 11;
  const s = {}, add = (t, o) => { (s[t] = s[t] || []).push(o); };
  Object.keys(load(null, {}).SCHEMA).forEach(n => { s[n] = []; });
  [['commissionsLive', 'on'], ['clientBookRoles', 'director,sales,admin,management'], ['clientsTodayStart', ymd(-20)], ['hiddenPeople', JSON.stringify(['test'])]].forEach(([k, v]) => add('FlowSettings', { Key: k, Value: v }));
  CO.forEach((c, i) => { const no = 'CB-' + (i + 1); add('ClientBook', { 'Client No': no, Company: c, Owner: REPS[i % 3], Status: i % 4 ? 'Active' : 'On hold', Tier: i % 5 ? 'Major' : 'Minor', Accreditation: 'On process', 'Contacts JSON': '[]', 'Files JSON': '[]', 'Created At': iso(-60), 'Updated At': iso(-3) });
    add('SalesPlanAccounts', { Owner: REPS[i % 3], Year: YEAR, 'Client No': no, Company: c, Tier: 'Major', Target: 2000000, Status: 'Active' }); });
  REPS.forEach(r => add('SalesPlan', { Owner: r, Year: YEAR, 'Annual Target': 16500000, 'Created By': r, 'Created At': iso(-90) }));
  for (let i = 0; i < 60; i++) { const no = YEAR + '-' + (6100 + i), st = i < 3 ? 'Pending Management' : i % 7 === 0 ? 'Draft' : i % 11 === 0 ? 'Lost' : 'Approved', off = -int(1, 90), sent = st === 'Approved' && i % 4;
    add('Quotations', { 'Quotation No': no, Date: ymd(off), Customer: pick(CO), Status: st, Total: i % 9 ? int(5, 900) * 1000 : '', 'Created By': REPS[i % 3], Salesperson: REPS[i % 3], 'Created At': iso(off), 'Sent At': sent ? iso(off + 1) : '', 'Approved At': st === 'Approved' ? iso(off) : '', 'Discount %': i % 5 ? 0 : 10,
      'Follow Up Days': i % 6 ? '' : 5, 'Snooze Until': i % 13 ? '' : ymd(4), Result: i % 17 ? '' : 'Won', 'Last Follow Up': i % 8 ? '' : ymd(-2), 'PDF Layout JSON': '{"long":"' + 'x'.repeat(200) + '"}' });
    add('QuotationItems', { 'Quotation No': no, 'Item Name': 'Item', 'Quoted Qty': int(1, 4), 'Quoted Price': int(1, 90) * 1000, 'Option No': '' });
    if (i % 3 === 0) add('QuotationEmails', { 'Link ID': 'L' + i, 'Quotation No': no, 'Sent At': iso(-int(1, 30)), 'Reply At': i % 2 ? iso(-1) : '', Status: i % 5 ? '' : 'Removed' }); }
  for (let i = 0; i < 24; i++) { const so = 'SO-' + (100 + i), total = int(20, 900) * 1000;
    add('SalesOrders', { 'SO No': so, 'Quotation No': i % 5 ? '' : YEAR + '-' + (6103 + i), Date: ymd(-int(1, 200)), Customer: pick(CO), Status: 'Open', Total: total, 'Created By': 'Ada Admin', 'Created At': iso(-20) });
    add('ARAging', { 'AR No': 'AR-' + i, 'INV No': String(300 + i), 'SO No': so, Customer: pick(CO), 'Amount (PHP)': total, 'Collected (PHP)': i % 3 ? 0 : total, Status: i % 3 ? 'Unpaid' : 'Paid', 'Due Date': ymd(-int(-20, 120)), 'Created At': iso(-30) });
    add('APAging', { 'AP No': 'AP-' + i, 'PO No': 'PO-' + i, Supplier: 'Supplier', Currency: 'PHP', 'Amount (FC)': total / 2, 'Amount (PHP)': total / 2, 'Paid (PHP)': i % 4 ? 0 : total / 2, Status: i % 4 ? 'Unpaid' : 'Paid', 'Due Date': ymd(-int(-20, 60)), 'Created At': iso(-30) });
    add('PurchaseOrders', { 'PO No': 'PO-' + i, 'SO No': so, Date: ymd(-i), Supplier: 'Supplier', Currency: i % 4 ? 'PHP' : 'USD', 'Total Purchase (FC)': int(1, 90) * 100, 'Total (PHP) Est': int(1, 90) * 5000, Status: i < 3 ? 'Pending Management' : 'Approved', 'Created By': 'Ada Admin', 'Created At': iso(-i) });
    add('PaymentRequests', { 'PR No': 'PRF-' + i, Type: i % 3 ? 'Other' : 'PO', 'PO No': i % 3 ? '' : 'PO-' + i, Supplier: 'Supplier', Payee: 'Payee ' + i, Currency: i % 7 ? 'PHP' : 'USD', Amount: int(1, 900) * 10.25, 'Amount (PHP) Est': i % 7 ? 0 : 5000, Purpose: 'Purpose ' + i, 'Payment Method': i % 5 ? 'Check' : 'Telegraphic Transfer',
      'Bank Name': 'SECRET BANK', 'Account Number': '9988-7766-5544', 'Account Name': 'SECRET NAME', Status: ['Pending Director', 'Pending Final', 'Approved', 'Paid', 'Pending Management', 'Pending Director'][i % 6], 'Created By': 'Ada Admin', 'Created At': iso(-i), 'Acct Approved At': iso(-i / 2) }); }
  for (let i = 0; i < 5; i++) { add('PricingRequests', { 'PR No': 'PR-' + i, Date: ymd(-i), 'Requested By': REPS[i % 3], Salesperson: REPS[i % 3], Customer: CO[i], Status: i < 2 ? 'For Mgmt Pricing' : 'Priced', 'Created At': iso(-i) });
    add('PricingRequestItems', { 'PR No': 'PR-' + i, Line: 1, 'Item Name': 'Item', Qty: 1 });
    add('WeeklyItineraries', { 'Itinerary No': 'WI-' + i, 'Week Start': ymd(-2 - i * 7), 'Week End': ymd(4 - i * 7), User: REPS[i % 3], Status: 'Pending Director', 'Created By': REPS[i % 3], 'Created At': iso(-i * 7 - 3) });
    add('VisitPlans', { 'Visit Plan No': 'VP-' + i, Date: ymd(i + 1), Time: '10:00', User: REPS[i % 3], 'Client No': 'CB-' + (i + 1), Company: CO[i], Purpose: 'Presentation', Status: i % 2 ? 'Approved' : 'Pending Director', 'Created By': REPS[i % 3], 'Created At': iso(-1), 'Updated At': iso(-1) });
    add('CommissionRequests', { 'Comm No': 'COMM-' + i, Date: ymd(-i), Salesperson: REPS[i % 3], 'SO No': 'SO-10' + i, Customer: CO[i], 'Base (PHP)': 9000, 'Commission Rate %': 1, 'Amount (PHP)': 90 * (i + 1), 'Net Payable (PHP)': 90 * (i + 1), 'Evidence JSON': '[]', Status: i < 2 ? 'Pending Director' : 'Approved', 'Released At': i === 4 ? iso(-1) : '', 'Created By': REPS[i % 3], 'Created At': iso(-i) });
    add('TravelReplenishments', { 'Trav No': 'TR-' + i, Date: ymd(-4), 'Week Start': ymd(-9), 'Week End': ymd(-5), User: REPS[i % 3], 'User Role': 'sales', Purpose: 'Visits', 'Total Spent': 900 + i, Status: i ? 'Approved' : 'Pending Director', 'Created By': REPS[i % 3], 'Created At': iso(-4) }); }
  for (let d = -6; d <= 0; d++) REPS.forEach((r, k) => { for (let j = 0; j < 6; j++) add('ClientDay', { No: 'CD-' + (d + 6) + k + j, Owner: r, 'Client No': 'CB-' + (j * 3 + k + 1), Company: CO[j * 3 + k], 'Planned For': ymd(d), Purpose: 'Follow up', Source: 'rep', Status: j < 3 ? 'Done' : 'Open', 'Done On': j < 3 ? ymd(d) : '', 'Created By': r, 'Created At': iso(d), 'Updated At': iso(d) });
    if (k < 2 || d < 0) add('ProofReports', { 'Report No': 'R' + (d + 6) + k, Date: ymd(d), User: r, Role: 'sales', Kind: k % 2 ? '' : 'sales', 'Report JSON': JSON.stringify({ lines: [{ id: 'a', type: 'Call', company: CO[k], result: 'Reached', note: 'call', loggedAt: iso(d) }] }), 'Portal JSON': '{}', 'Snapshot JSON': '{"m":"' + 'y'.repeat(90) + '"}', 'Created At': iso(d), 'Updated At': iso(d), 'Submitted At': iso(d) }); });
  return s;
}
/* the script cache, as Apps Script gives it: text only, 100 KB a value, gone after its seconds */
function cacheOf() {
  const m = {}, c = { clock: 0, puts: 0, m, down: false };
  const put = (k, v, ttl) => { if (c.down) throw new Error('cache down'); if (typeof v !== 'string') throw new Error('text only'); if (v.length > 100000) throw new Error('Argument too large'); if (k.length > 250) throw new Error('key too long'); c.puts++; m[k] = { v, till: c.clock + (ttl || 600) }; };
  c.api = { get: (k) => { if (c.down) throw new Error('cache down'); return m[k] && m[k].till > c.clock ? m[k].v : null; }, put, remove: (k) => { delete m[k]; }, getAll: (ks) => { const o = {}; ks.forEach(k => { const v = c.api.get(k); if (v !== null) o[k] = v; }); return o; }, putAll: (o, ttl) => Object.keys(o).forEach(k => put(k, o[k], ttl)) };
  return c;
}
function server(store) {
  const c = load(null, store || world()), cache = cacheOf();
  c.CacheService = { getScriptCache: () => cache.api };
  c.Utilities.gzip = (b) => ({ getBytes: () => zlib.gzipSync(Buffer.from(b.bytes)) });
  c.Utilities.ungzip = (b) => ({ getDataAsString: () => zlib.gunzipSync(b.getBytes()).toString() });
  c.__cache = cache; c.__now = NOW.getTime(); c._now = () => new Date(c.__now);
  c.reads = () => Object.keys(c.__calls).filter(k => /getValues$/.test(k)).reduce((t, k) => t + c.__calls[k], 0);
  return c;
}
const bare = (r) => { const x = J(r); (function w(o) { if (o && typeof o === 'object') { delete o._ms; delete o._age; Object.keys(o).forEach(k => w(o[k])); } })(x); return x; };
const SLOW = [['getSalesPlan', { all: true, year: YEAR }], ['getClientBook', {}], ['getClientHub', {}], ['getClientHubSales', {}], ['getDirectorDay', { parts: 'needs,money,sales,team,chase' }]];

sec('1 · kept until a save changes it');
{
  const c = server(), plain = load(null, world()); plain._now = c._now;
  SLOW.forEach(([a, q]) => {
    const first = call(c, a, Object.assign({}, DIR, q)), n = c.reads(), again = call(c, a, Object.assign({}, DIR, q)), used = c.reads() - n, was = call(plain, a, Object.assign({}, DIR, q));
    ok(a + ': the kept answer is the answer without a cache', first.success && JSON.stringify(bare(again)) === JSON.stringify(bare(was)) && JSON.stringify(bare(first)) === JSON.stringify(bare(was)));
    ok('  and it is not read from the sheet again', used === 0, used);
  });
  const age = call(c, 'getSalesPlan', Object.assign({ all: true, year: YEAR }, DIR)); ok('  a kept answer says how old it is', typeof age._age === 'number');
  /* a save: only the answers made from what it wrote are made again */
  const tabsOf = () => { const m = JSON.parse(c.__cache.api.get('a447_rev')); delete m._; return Object.keys(m).sort(); };
  const before = tabsOf();
  const r = call(c, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ quotationFollowUpDays: 6 }) }, DIR));
  ok('a save marks the tab it wrote', r.success && !before.includes('FlowSettings') && tabsOf().includes('FlowSettings'), [r, tabsOf()]);
  const hit = (a, q, w) => { const n = c.reads(); const x = call(c, a, Object.assign({}, w || DIR, q)); return [c.reads() - n === 0, x]; };
  const chase = hit('getDirectorDay', { parts: 'chase' }); ok('  an answer made from it is made again, with the new value', !chase[0] && chase[1].parts.chase.settings.quotationFollowUpDays == 6, chase[1].parts.chase.settings);
  SLOW.forEach(([a, q]) => hit(a, q));
  const pay = call(c, 'approvePaymentRequest', Object.assign({ prNo: 'PRF-0', approverRole: 'director', approvedBy: 'Dana Director' }, DIR));
  ok('approving a payment', pay.success, pay);
  const n1 = hit('getDirectorDay', { parts: 'needs' }); ok('  takes it out of Needs you at the next look', !n1[0] && !n1[1].parts.needs.prs.some(x => x.prNo === 'PRF-0' && x.status === 'Pending Director'));
  eq('  and leaves the Sales plan, the Client Book and the client hub standing', SLOW.slice(0, 4).map(([a, q]) => hit(a, q)[0]), [true, true, true, true]);
  const ed = call(c, 'setClientBookStatus', Object.assign({ clientNo: 'CB-1', kind: 'status', value: 'On hold' }, ANA)); const cb = hit('getClientBook', {});
  ok('a Client Book save (' + (ed.success ? 'saved' : ed.message) + ') makes the Client Book again', !cb[0]);
  /* a save that fails half way still marks what it took to write */
  const F = c.HANDLERS.setFlowSettings; hit('getDirectorDay', { parts: 'chase' });
  c.HANDLERS.setFlowSettings = () => { c._sheet('FlowSettings').getRange(2, 2, 1, 1).setValues([['half']]); throw new Error('stopped half way'); };
  ok('  a save that failed half way: said, and what it wrote is not hidden by a kept answer', call(c, 'setFlowSettings', DIR).success === false && !hit('getDirectorDay', { parts: 'chase' })[0]);
  c.HANDLERS.setFlowSettings = F;
}

sec('2 · who gets it, and when it is not used');
{
  const c = server(), plain = load(null, world()); plain._now = c._now;
  const all = [DIR, MGR, ANA, BEN, who('admin', 'Ada Admin', 'admin'), who('accounting', 'Alma Accounts', 'acct'), who('hr', 'Hana Resource', 'hr')], bad = [];
  for (let pass = 0; pass < 2; pass++) all.forEach(w => SLOW.concat([['getSalesPlan', {}], ['getClientBook', { archived: true }]]).forEach(([a, q]) => { if (JSON.stringify(bare(call(c, a, Object.assign({}, w, q)))) !== JSON.stringify(bare(call(plain, a, Object.assign({}, w, q))))) bad.push([w.actorName, a, pass]); }));
  eq('every person gets their own answer, twice in a row (7 people, 7 reads)', bad, []);
  ok('  a rep after the director still gets only their clients', call(c, 'getClientBook', ANA).clients === undefined || call(c, 'getClientBook', ANA).clients.every(x => x.owner === 'Ana Reyes'));
  const n = () => c.reads(), miss = (f) => { const a = n(); f(); return n() - a > 0; }, plan = () => call(c, 'getSalesPlan', Object.assign({ all: true, year: YEAR }, DIR));
  plan(); ok('kept', !miss(plan));
  ok('fresh reads the sheet', miss(() => call(c, 'getSalesPlan', Object.assign({ all: true, year: YEAR, fresh: true }, DIR))));
  c.__now += 86400000; ok('a new day is worked out again', miss(plan)); c.__now -= 86400000; plan();
  c.__cache.clock += 601; ok('ten minutes later too: what somebody typed in the sheet shows', miss(plan));
  c.FLOW_VERSION++; ok('and after a new version', miss(plan)); c.FLOW_VERSION--;
  plan(); delete c.__cache.m['a447_rev']; ok('a lost list of marks puts every kept answer out', miss(plan));
  const puts = c.__cache.puts; const no = call(c, 'getDirectorDay', Object.assign({ parts: 'needs' }, MGR)); ok('a refusal is not kept', no.success === false && c.__cache.puts === puts, no);
  plan(); Object.keys(c.__cache.m).filter(k => /^a447:.*:0$/.test(k)).forEach(k => { c.__cache.m[k].v = 'broken'; });
  ok('a kept answer that is damaged is worked out again', JSON.stringify(bare(plan())) === JSON.stringify(bare(call(plain, 'getSalesPlan', Object.assign({ all: true, year: YEAR }, DIR)))));
  c.__cache.down = true; ok('no cache at all: the plain read, and saves still save', plan().success && call(c, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ quotationNoSODays: 9 }) }, DIR)).success); c.__cache.down = false;
}

sec('3 · fewer trips, the same rows');
{
  const c = server(), bad = [];
  for (let i = 0; i < 400; i++) { const t = Date.UTC(1995, 0, 1) + Math.floor(rnd() * 100 * 365 * 86400000), w = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); if (c._lgDay(new Date(t)) !== w) bad.push([t, w]); }
  eq('_lgDay is the Manila day for 400 random times', bad, []);
  const bad2 = []; let trips = 0, cells = 0;
  ['Quotations', 'SalesOrders', 'ClientBook', 'ProofReports', 'ClientDay', 'PaymentRequests'].forEach(t => { for (let i = 0; i < 12; i++) {
    const cols = c.SCHEMA[t].filter(() => rnd() < .25); if (!cols.length) continue; const n = c.reads(), got = c._fugCols(t, cols); trips += c.reads() - n; cells += cols.length;
    const want = c.__store[t].map(r => cols.map(k => (r[k] === undefined ? '' : r[k])));
    if (JSON.stringify(got.map(r => cols.map(k => (r[k] === undefined ? '' : r[k])))) !== JSON.stringify(want)) bad2.push([t, cols]); } });
  eq('_fugCols: the columns asked for, whatever they are', bad2, []);
  ok('  in fewer reads than columns (' + trips + ' for ' + cells + ')', trips < cells);
  const rows = c._fugCols('ProofReports', ['Date', 'User']).slice(4, 9); c._fugFill('ProofReports', rows, ['Report JSON', 'Portal JSON', 'Snapshot JSON']);
  eq('_fugFill: the long columns, only of the rows found', rows.map(r => [r['Report JSON'], r['Snapshot JSON']]), c.__store.ProofReports.slice(4, 9).map(r => [r['Report JSON'], r['Snapshot JSON']]));
}

/* ── the page: Home's real scripts over the real server ── */
const SCRIPTS = ['js/flow-api.js', 'js/quotation-worklist.js', 'js/clients-today-model.js', 'js/team-daily-reports-model.js', 'js/dtr-model.js', 'js/attendance-model.js', 'js/director-day-model.js', 'js/director-day.js'];
const AUTH = (() => { const s = read('js/auth.js'), i = s.indexOf('async function flowComputeActions(session) {'), j = s.indexOf('function _flowActionIconSvg(icon)'), a = s.indexOf('const FLOW_OVERSIGHT_ROLES'), b = s.indexOf('function flowOwnsRecordsOnly(x)');
  return s.slice(a, s.indexOf('\n', b) + 1) + s.slice(i, j); })();
const USERS = [['sales1', 'Ana Reyes', 'sales'], ['sales2', 'Ben Cruz', 'sales'], ['sales3', 'Carla Santos', 'sales'], ['admin', 'Ada Admin', 'admin'], ['test', 'test', 'sales']].map(u => ({ username: u[0], fullName: u[1], name: u[1], role: u[2] }));
function page(srv, o) {
  o = o || {};
  const els = {}, asked = [], keep = o.keep || {};
  const el = (id) => (els[id] = els[id] || { id, textContent: '', innerHTML: '', hidden: false, disabled: false, children: [], style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, focus() {}, contains: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [] });
  const box = (m) => ({ getItem: (k) => (m[k] === undefined ? null : m[k]), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, key: (i) => Object.keys(m)[i], get length() { return Object.keys(m).length; } });
  const c = { console, Math, JSON, Date, Promise, Object, Array, String, Number, Set, Map, Intl, isNaN, isFinite, parseFloat, parseInt, encodeURIComponent, RegExp, URLSearchParams, setTimeout: (f, t) => setTimeout(f, t > 50 ? 0 : t), clearTimeout, setInterval: () => 0,
    navigator: { userAgent: 'node' }, location: { href: '', hash: '', search: '', pathname: '/director-home.html', replace() {} }, localStorage: box(keep), sessionStorage: box({}),
    document: { visibilityState: 'visible', addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], contains: () => true, createElement: () => el('x' + Math.random()), documentElement: el('html'), body: el('body') }, fetch: () => new Promise(() => {}) };
  c.window = c; vm.createContext(c); require('./hxutil').load(c);
  SCRIPTS.forEach(f => vm.runInContext(read(f), c, { filename: f })); vm.runInContext(AUTH, c);
  c.__srv = (a, p) => { asked.push(a + (p && p.parts ? '(' + p.parts + ')' : '')); if (o.old && a === 'getDirectorDay') return { success: false, message: 'Unknown action: getDirectorDay' }; if (o.lose && o.lose(a, p)) throw new Error('lost'); return call(srv, a, Object.assign({}, p, DIR)); };
  c.__users = USERS; c.__ver = 215;
  vm.runInContext(`fetchFlow = async (a, p) => __srv(a, p); postFlow = async (a, p) => __srv(a, p); flowVersionAtLeast = async (n) => __ver >= n;
    var apiGetUsers = async () => ({ success: true, data: __users }), apiGetAttendance = async () => ({ success: false }), apiGetPayrollApprovals = async () => ({ success: true, data: [] }), apiGetDtrs = async () => ({ success: true, data: [] });
    var flowRefreshActions = () => {}; ddDrawNeeds = () => {}; DD.me = { name: 'Dana Director', username: 'director', role: 'director' }; DD.key = 'hx_dd1:director';`, c);
  return { c, asked, keep, run: (s) => vm.runInContext(s, c), html: () => ['ddKinds', 'ddMoney', 'ddTeam', 'ddPay'].map(k => (els[k] ? els[k].innerHTML : '')).concat(els.ddMoney ? [] : []), els };
}
const SAID = ['ddNeeds(DD.d, Date.now(), _ddToday())', 'DD.money', '(T => ({ drawn: ddTeam({ clients: T.clients, reports: T.reports, board: T.board, chase: T.chase, hide: flowIsHidden }), starts: T.starts, off: T.off }))(DD.team)'];
const noWait = (x) => JSON.parse(JSON.stringify(x), (k, v) => (k === 'read' || k === 'salesRead' || k === '_ms' || k === '_age' ? undefined : v));

(async () => {
  sec('4 · Home and the bell from the small reads');
  const keep = {};
  {
    const c = server(), r = call(c, 'getDirectorDay', DIR), text = JSON.stringify(r);
    ok('all five parts', r.success && ['needs', 'money', 'sales', 'team', 'chase'].every(k => r.parts[k].success), Object.keys(r.parts || {}).map(k => [k, r.parts[k].message]));
    ok('no bank name, account name or number anywhere in it', !/SECRET|9988-7766/.test(text) && !/"bank|"account/i.test(text));
    eq('any other role is refused', ['management', 'admin', 'accounting', 'sales', 'hr', 'leadgen', ''].map(x => call(c, 'getDirectorDay', Object.assign({}, DIR, { actorRole: x })).success), Array(7).fill(false));
    ok('  and so is a call that did not come through the app', call(c, 'getDirectorDay', Object.assign({ flowSecret: '' }, DIR)).success === false);
    const whole = ['getPaymentRequests', 'getPurchaseOrders', 'getPricingRequests', 'getWeeklyItineraries', 'getARAging', 'getAPAging', 'getQuotations', 'getSalesOrders', 'getQuotationEmails', 'getProofReports'].reduce((t, a) => t + JSON.stringify(call(c, a, DIR)).length, 0);
    ok('  it is small (' + Math.round(text.length / 1024) + ' KB for ' + Math.round(whole / 1024) + ' KB of lists)', text.length < whole / 2);

    const a = page(server(), { keep }), b = page(server(), { old: true });
    await a.run('ddLoad()'); await b.run('ddLoad()');
    SAID.forEach((s, i) => { const x = noWait(J(a.run(s))), y = noWait(J(b.run(s))); ok(['Needs you', 'Money', 'Team'][i] + ' is the same from the small reads as from the whole lists', JSON.stringify(x) === JSON.stringify(y) && JSON.stringify(x).length > 60, { small: x, whole: y }); });
    ok('  something is waiting in each kind, so that says something', a.run('ddNeeds(DD.d, Date.now(), _ddToday()).kinds.length') >= 8, a.run('ddNeeds(DD.d, Date.now(), _ddToday()).kinds.map(k => k.key).join()'));
    ok('Home asks for small reads only', a.asked.every(x => /^getDirectorDay|^getFlowSettings/.test(x)), a.asked);
    ok('  an older FlowAPI: the whole lists, and the small read is not tried again', b.asked.includes('getPaymentRequests') && (await b.run('ddLoad()'), b.asked.filter(x => /getDirectorDay/.test(x)).length <= 4), b.asked);
    const l = page(server(), { lose: (act, p) => act === 'getDirectorDay' && /needs/.test(p.parts) }); await l.run('ddLoad()');
    ok('  one part lost: its lists are read, the others stay small', l.asked.includes('getPaymentRequests') && !l.asked.includes('getARAging') && JSON.stringify(noWait(J(l.run(SAID[0])))) === JSON.stringify(noWait(J(a.run(SAID[0])))), l.asked);

    const bell = async (pg) => J(await pg.run('flowComputeActions(DD.me)')).map(x => [x.tone, x.text, x.link, x.amt == null ? null : Math.round(x.amt)]).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
    const x = page(server()), y = page(server(), { old: true }), bx = await bell(x), by = await bell(y);
    ok('the bell says the same (' + bx.length + ' lines)', bx.length >= 7 && JSON.stringify(bx) === JSON.stringify(by), { small: bx, whole: by });
    ok('  with one small read for its lists', x.asked.filter(z => /getDirectorDay/.test(z)).length === 1 && !x.asked.some(z => /getQuotations|getPaymentRequests|getPurchaseOrders|getSalesOrders|getPricingRequests/.test(z)), x.asked);
    const two = page(server()); await Promise.all([two.run('ddLoad()'), bell(two)]);
    eq('  Home and the bell together ask for each part once', ['needs', 'money', 'sales', 'team', 'chase'].map(k => two.asked.filter(z => new RegExp('\\b' + k + '\\b').test(z)).length), [1, 1, 1, 1, 1]);
    two.run('_flowCacheClear()'); two.asked.length = 0; await two.run('ddLoadNeeds()'); ok('  after a save it is asked again', two.asked.includes('getDirectorDay(needs)'), two.asked);
    const m = page(server()); m.run("DD.me = { name: 'Mario Manager', username: 'mgmt', role: 'management' }"); await m.run('flowComputeActions(DD.me)'); ok('  management\'s bell never asks for the director\'s read', !m.asked.some(z => /getDirectorDay/.test(z)) && m.asked.includes('getQuotations'));
  }

  sec('5 · the last copy');
  {
    const k = Object.keys(keep).filter(x => /^hx_dd1:/.test(x)), txt = keep[k[0]] || '';
    eq('kept under the person\'s own name', k, ['hx_dd1:director']);
    ok('  no bank name or number in it', txt && !/SECRET|9988-7766/.test(txt) && !/"(bank|account)/i.test(txt));
    const now = page(server(), { keep: J(keep) }), was = page(server(), {}); await was.run('ddLoad()'); now.run('ddFromCopy()');
    ok('Home from its copy says what Home says', JSON.stringify(noWait(J(now.run(SAID[0])))) === JSON.stringify(noWait(J(was.run(SAID[0])))) && JSON.stringify(noWait(J(now.run('DD.money')))) === JSON.stringify(noWait(J(was.run('DD.money')))));
    const p = now.run('ddLoad()'); ok('  and that it is a copy, until the new one is in', /^As of .+\. Updating…$/.test(now.els.ddWhen.textContent), now.els.ddWhen.textContent); await p; ok('  then when it was updated', /^Updated \d+:\d\d [AP]M$/.test(now.els.ddWhen.textContent), now.els.ddWhen.textContent);
    /* a bank number that did come (the whole lists carry it) never reaches the copy */
    const o = page(server(), { old: true, keep: {} }); await o.run('ddLoad()'); const ot = o.keep['hx_dd1:director'] || ''; ok('  from the whole lists too: no bank number is kept', ot.length > 200 && !/SECRET|9988-7766/.test(ot));
    ok('  and the trimmed copy needs him for the same things', JSON.stringify(J(o.run('ddNeeds(ddTrim(DD.d), Date.now(), _ddToday())'))) === JSON.stringify(J(o.run('ddNeeds(DD.d, Date.now(), _ddToday())'))));
    const f = page(server(), { keep: {}, lose: (a, q) => /getDirectorDay|getPaymentRequests/.test(a) && (a === 'getPaymentRequests' || /needs/.test(q.parts)) }); await f.run('ddLoad()'); ok('a list that could not be read is never kept as an empty one', !f.keep['hx_dd1:director'] && f.els.ddWhen.textContent === '', f.els.ddWhen.textContent);
    const H = page(server(), { keep: { 'hx_dd1:a': '{"at":' + Date.now() + '}', 'hx_sp1:a': '{}', 'hx_ch1:a': '{}', 'hx_chs1:a': '{}', 'hx_ch_lens:a': 'sales', hx_look: 'apple' } });
    const at = Date.parse('2026-12-23T01:14:00Z');
    eq('when it was read, in Manila', [at, at - 86400000, at - 3 * 86400000].map(t => { H.c.__t = t; H.c.__n = at + 60000; return H.run('hxCopyWhen(__t, __n)'); }), ['9:14 AM', 'yesterday 9:14 AM', 'Sun 20 Dec, 9:14 AM']);
    eq('the note beside a page drawn from an earlier day', [['2026-12-22', '2026-12-23', true], ['2026-12-23', '2026-12-23', true], ['2026-12-23', '2026-12-23', false], ['2026-12-20', '2026-12-23', false]].map(q => { H.c.__q = q; return H.run('hxCopyNote(...__q)'); }), ['Updating… This is from yesterday.', 'Updating…', '', 'This is from Sun 20 Dec. It could not be updated.']);
    H.c.localStorage.setItem('hx_dd1:old', JSON.stringify({ at: Date.now() - 8 * 86400000 })); eq('a copy older than a week, or from the future, is not shown', [H.run("hxCopyRead('hx_dd1:old')"), (H.c.localStorage.setItem('hx_dd1:f', JSON.stringify({ at: Date.now() + 3600000 })), H.run("hxCopyRead('hx_dd1:f')")), !!H.run("hxCopyRead('hx_dd1:a')")], [null, null, true]);
    H.run('hxClearCaches()'); eq('sign-out clears every copy and keeps the preferences', Object.keys(H.keep).sort(), ['hx_ch_lens:a', 'hx_look']);
    ok('sign-out does call it', /hxClearCaches\(\)/.test(read('js/auth.js')));
    const sp = read('js/sales-plan.js'), ch = read('js/client-hub.js');
    ok('Sales plan and the client hub: a copy up to a week old, and the day it is from', /7 \* 86400000/.test(sp) && /hxCopyNote\(/.test(sp) && /7 \* 86400000/.test(ch) && /hxCopyNote\(/.test(ch));
    ok('approving still reads the list first', /fetchFlow\('getPaymentRequests', \{\}, \{ fresh: true \}\)/.test(read('js/director-day.js')));
  }

  sec('6 · the Client Book draws first');
  {
    const s = read('js/client-book.js'), load1 = s.slice(s.indexOf('async function cbLoad() {'), s.indexOf('/** The records are in'));
    ok('it waits for the book and the versions, not for the slow lists', load1.indexOf('cbRender()') < load1.indexOf('await rest') && load1.indexOf('await rest') > 0);
    ok('  and every "none" about them waits for them', (s.match(/CB\.wait \? 'Reading/g) || []).length === 3 && /CB\.v183 && !CB\.wait/.test(s));
    const late = s.slice(s.indexOf('function cbLate() {'), s.indexOf('/** A407 — {quotationNo: step}')); let drawn = 0, open = true, focus = null;
    const form = { get hidden() { return !open; }, id: 'cbAccForm' }, pane = { querySelector: () => null, querySelectorAll: () => [form], contains: (x) => x === focus }, c = { Array, CB: { open: 'CB-1', auto: '', back: null }, _cbId: (id) => (id === 'cbPane' ? pane : null), cbSplit: () => true, cbFilter: () => [], cbDetail: () => { drawn++; }, document: { get activeElement() { return focus; } } };
    vm.createContext(c); vm.runInContext(late, c);
    vm.runInContext('cbLate()', c); eq('a form is open: nothing is drawn over it, it waits', [drawn, c.CB.late], [0, true]);
    open = false; focus = { tagName: 'INPUT' }; vm.runInContext('cbLate()', c); eq('  the same while a field has the cursor', [drawn, c.CB.late], [0, true]);
    focus = null; vm.runInContext('cbLate()', c); eq('  then the client is drawn again with the records', [drawn, c.CB.late], [1, false]);
    ok('  closing a form asks for it', (s.match(/CB\.late\) cbLate\(\)/g) || []).length === 2);
  }

  sec('7 · the doors');
  {
    const py = fs.readFileSync(path.join(__dirname, '..', '..', 'blueprints', 'flow.py'), 'utf8');
    ok('getDirectorDay goes through the signed-in door on all three sides', /"getDirectorDay"/.test(py) && /'getDirectorDay'/.test(read('js/flow-api.js')) && load(null, {})._SECURED.getDirectorDay === 1);
    ok('  and it is not a save', !load(null, {}).MUTATIONS.getDirectorDay);
  }
  console.log(FAIL ? '\n' + FAIL + ' of ' + N + ' FAILED' : '\nall ' + N + ' passed');
  process.exit(FAIL ? 1 : 0);
})();
