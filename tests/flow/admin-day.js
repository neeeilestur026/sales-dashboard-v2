/* A449 — ADMIN'S HOME: Needs you, Orders on the way, Money, Team today, Recent activity (admin.html, js/admin-day-model.js,
 * js/admin-day.js), the shared rules both Home and the bell count by (js/flow-api.js), and Profit by month.
 *
 * Run:  node tests/flow/admin-day.js
 *
 *   1 · needs you: five jobs in the order of the work, the right rows, counts, sums and waits; a read that failed is said
 *   2 · Home and the bell count the same things
 *   3 · orders on the way: arriving, late, no date, delivered, received, cancelled, a week across the year end, one step each
 *   4 · the money equals AR aging's, AP aging's and Profit by month's from the same rows
 *   5 · the page: blocks, scripts, markup rules, old addresses, the last copy, where every button goes
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/', read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const eq = (l, g, w) => ok(l, JSON.stringify(g) === JSON.stringify(w), { got: g, want: w });
const sec = (t) => console.log('\n== ' + t + ' ==');
const NOW = Date.parse('2026-12-23T04:00:00Z'), TODAY = '2026-12-23', day = (d) => new Date(NOW + d * 86400000).toISOString().slice(0, 10), ago = (d) => new Date(NOW - d * 86400000).toISOString();

function world(hash) {
  const c = { console, Math, JSON, Date, Promise, Object, Array, String, Number, isNaN, parseFloat, parseInt, encodeURIComponent, RegExp, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: 'node' },
    location: { href: '', hash: hash || '', search: '', pathname: '/admin.html', replace(u) { c.__went = u; } }, history: { state: null, replaceState(a, b, u) { c.__url = u; } },
    localStorage: { getItem: () => JSON.stringify({ role: 'admin', name: 'Ada', username: 'ada' }), setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {} }, head: { appendChild() {} } },
    fetch: () => new Promise(() => {}) };
  c.window = c; vm.createContext(c); require('./hxutil').load(c);
  ['js/auth.js', 'js/flow-api.js', 'js/accounting-profit.js', 'js/director-day-model.js', 'js/admin-day-model.js', 'js/admin-day.js'].forEach(f => vm.runInContext(read(f), c, { filename: f }));
  return c;
}
const W = world(), run = (s, ...a) => { W.__a = a; const v = vm.runInContext(s, W); return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
const NONE = { web: [], prices: [], quotes: [], sos: [], pos: [], recs: [], invs: [], prs: [], ap: [], ar: [], field: [], inc: [], stock: [], ships: [] };
const needs = (o) => run('adNeeds(...__a)', Object.assign({}, NONE, o), NOW, TODAY), orders = (o, today) => run('adOrders(...__a)', Object.assign({}, NONE, o), NOW, today || TODAY);
const kinds = (n) => { const k = {}; n.jobs.forEach(j => j.kinds.forEach(x => { k[x.key] = x; })); return k; };

const SO = (no, off, o) => Object.assign({ soNo: no, date: day(-off), customer: 'Client ' + no, status: 'Open', total: 100 }, o);
const PO = (no, so, off, o) => Object.assign({ poNo: no, soNo: so, date: day(-off), supplier: 'Sup', status: 'Approved', currency: 'PHP', total: 60 }, o);
const RICH = {
  web: [{ ref: 'WEB-1', status: 'New', company: 'Acme', itemCount: 2, receivedAt: ago(6) }],
  prices: [{ prNo: 'PR-1', customer: 'A', status: 'Requested', date: day(-3), items: [1] }, { prNo: 'PR-2', customer: 'B', status: 'Mgmt Priced', date: day(-9), items: [1, 2] }, { prNo: 'PR-3', customer: 'C', status: 'Returned to Sales', date: day(-1), items: [] },
           { prNo: 'PR-4', status: 'Requested', archived: true, date: day(-90) }, { prNo: 'PR-5', status: 'For Mgmt Pricing', date: day(-1) }],
  quotes: [{ quotationNo: 'Q-1', customer: 'Q', status: 'Pending Admin', total: 500, items: [], createdAt: ago(2) }, { quotationNo: 'Q-2', status: 'Pending Management', total: 9 }],
  sos: [SO('S1', 5), SO('S2', 11), SO('S3', 9), SO('S4', 30), SO('S5', 40), SO('S6', 12, { status: 'Closed' }), SO('S7', 80), SO('S8', 8), SO('S9', 7, { status: 'Cancelled' })],
  pos: [PO('P3', 'S3', 8), PO('P4', 'S4', 29), PO('P5', 'S5', 39), PO('PX', '', 6, { currency: 'USD', total: 10 }), PO('PY', 'S8', 5, { status: 'Rejected' }), PO('PZ', 'S1', 2, { status: 'Rejected' })],
  recs: [{ mrNo: 'M4', poNo: 'P4', soNo: 'S4', date: day(-20) }, { mrNo: 'M5', poNo: 'P5', soNo: 'S5', date: day(-30) }, { mrNo: 'M8', poNo: '', soNo: 'S8', date: day(-3) }],
  invs: [{ invNo: '5', soNo: 'S5' }],
  prs: [{ prNo: 'PRF-1', type: 'Other', payee: 'Courier', purpose: 'Docs', amount: 80, currency: 'PHP', status: 'Pending Admin', createdAt: ago(4) }, { prNo: 'PRF-2', type: 'PO', payee: 'X', amount: 9, currency: 'PHP', status: 'Pending Director', createdAt: ago(4) }],
  ap: [{ apNo: 'AP-1', supplier: 'Sup', poNo: 'P5', status: 'Unpaid', amountPHP: 60, paidPHP: 10, dueDate: day(-200) }, { apNo: 'AP-2', status: 'Paid', amountPHP: 5, paidPHP: 5, dueDate: day(-9) }, { apNo: 'AP-3', status: 'Unpaid', amountPHP: 5, dueDate: day(3) }],
  ar: [{ arNo: 'AR-1', invNo: '5', soNo: 'S5', customer: 'Client S5', status: 'Unpaid', amountPHP: 112, outstanding: 112, dueDate: day(-70) }, { arNo: 'AR-2', invNo: '6', status: 'Paid', outstanding: 0, dueDate: day(-70) }],
  field: [{ batchNo: 'FC-1', at: ago(1), customer: 'Z', received: 44, by: 'Neil' }],
  inc: [{ incentiveId: 'I1', employee: 'REYES, ANA', amount: 15, category: 'Performance', recordedAt: ago(3), status: 'Active', expNo: '' }, { incentiveId: 'I2', employee: 'B', amount: 5, status: 'Active', expNo: 'EXP-1' }, { incentiveId: 'I3', employee: 'C', amount: 7, status: 'Voided', expNo: 'EXP-2' }],
  stock: [{ itemNo: 'A', description: 'Low one', balance: 3, type: 'Stock' }, { itemNo: 'B', description: 'Gone', balance: 0, type: 'Stock' }, { itemNo: 'C', description: 'Plenty', balance: 50, type: 'Stock' }, { itemNo: 'D', description: 'Lower', balance: 1, type: 'Stock' }],
  ships: []
};

sec('1 · needs you');
{
  eq('nothing waiting: no job, nothing failed', needs({}), { jobs: [], total: 0, failed: [], loading: [] });
  const n = needs(RICH), k = kinds(n), no = (x) => (k[x] ? k[x].rows.map(r => r.no || r.who) : []);
  eq('the jobs, in the order the work happens', n.jobs.map(j => j.title), ['Quote', 'Buy', 'Receive', 'Bill and collect', 'Stock']);
  eq('  each with its kinds, in order', n.jobs.map(j => j.kinds.map(x => x.key).join()), ['web,source,check,toquote,approve', 'nopo,prapprove,aplate', 'norec', 'noinv,arlate,field,inc,incvoid', 'low,out']);
  eq('quote: to source, to check, to quote; an archived request and one at management\'s step are not admin\'s', [no('source'), no('check'), no('toquote')], [['PR-1'], ['PR-2'], ['PR-3']]);
  eq('  a quotation waits only at admin\'s step', no('approve'), ['Q-1']);
  eq('buy: open orders with no purchase order (a rejected one is none), longest wait first; not a closed, cancelled or 80-day-old one, nor one filled from stock', no('nopo'), ['S2', 'S1']);
  eq('  payment requests at admin\'s step only', no('prapprove'), ['PRF-1']);
  eq('  bills past due: not a paid one, not one due later, and what is still owed on it', [no('aplate'), k.aplate.rows[0].amount, k.aplate.rows[0].wait], [['AP-1'], 50, 200]);
  eq('receive: approved purchase orders nothing was received for, for an order or for stock', k.norec.rows.map(r => [r.no, r.what]), [['P3', 'For S3'], ['PX', 'For stock']]);
  eq('bill: received, not invoiced', no('noinv'), ['S4', 'S8']);
  eq('  receivables past due, collections to acknowledge, incentives to record, expenses of a voided one', [no('arlate'), no('field'), no('inc'), no('incvoid')], [['5'], ['FC-1'], ['REYES, ANA'], ['EXP-2']]);
  eq('stock: the least left first, and out of stock apart', [k.low.rows.map(r => [r.who, r.what]), k.out.rows.map(r => r.what)], [[['Lower', '1 left'], ['Low one', '3 left']], ['None left']]);
  const J = {}; n.jobs.forEach(j => { J[j.key] = j; });
  eq('the line under a job says its kinds', [J.quote.says, J.buy.says, J.stock.says], ['1 from the website, 1 to source, 1 to check, 1 to quote, 1 to approve', '2 to order, 1 to approve, 1 bill past due', '2 low, 1 out of stock']);
  eq('  days waiting and days late are never mixed', [J.buy.wait, J.buy.lateDays, J.bill.lateDays], [11, 200, 70]);
  eq('the amount beside a job is only what its small words say, currencies apart', [run('ddSumText(__a[0], flowMoney)', J.receive.sum), J.receive.sumNote, J.buy.sum.php, J.buy.sumNote, J.bill.sum.php, J.stock.sum], ['₱60.00 + $10.00', 'on order', 80, 'to approve', 312, null]);
  eq('the total adds the counts', n.total, n.jobs.reduce((t, j) => t + j.n, 0));
  eq('the oldest first inside a kind', k.nopo.rows.map(r => r.wait), [11, 5]);
  const f = needs(Object.assign({}, RICH, { recs: null, ar: undefined }));
  eq('a list that failed is named, one on its way is named apart', [f.failed, f.loading], [['receiving'], ['receivables']]);
  ok('  and what needs it is left out, never guessed (no receiving: nothing to order, receive or invoice is claimed)', !kinds(f).nopo && !kinds(f).norec && !kinds(f).noinv && !!kinds(f).source);

  const many = needs({ ap: Array.from({ length: 60 }, (_, i) => ({ apNo: 'B' + i, status: 'Unpaid', amountPHP: 1, dueDate: day(-300 + i) })), sos: Array.from({ length: 5 }, (_, i) => SO('N' + i, i + 1)) }).jobs[0];
  const p = run('adPick(__a[0])', many), all = run('adPick(__a[0], true)', many);
  eq('an open job shows eight, from every kind in turn: 60 old bills never hide 5 orders', [p.kinds.map(x => x.rows.length), p.shown, p.more, p.rest], [[4, 4], 8, 32, 25]);
  eq('  "Show the other" gives forty; the rest is on its page', [all.kinds.map(x => x.rows.length), all.more, all.rest], [[5, 35], 0, 25]);
  eq('  a short job shows all of it, with nothing more to show', (({ shown, more, rest }) => [shown, more, rest])(run('adPick(__a[0])', J.stock)), [3, 0, 0]);
}

sec('2 · the bell says the same');
{
  /* the bell's own function, with these same rows */
  const by = { getWebRequests: 'web', getPricingRequests: 'prices', getQuotations: 'quotes', getSalesOrders: 'sos', getPurchaseOrders: 'pos', getReceiving: 'recs', getInvoices: 'invs', getPaymentRequests: 'prs', getAPAging: 'ap', getARAging: 'ar', getInventory: 'stock' };
  W.__rows = (a) => ({ success: true, data: RICH[by[a]] || [], items: a === 'getFieldCollectionNotices' ? RICH.field : [], count: a === 'getWebRequests' ? 1 : 0, health: {} });
  vm.runInContext(`fetchFlow = async (a) => __rows(a); postFlow = async (a) => __rows(a); flowToday = () => '${TODAY}'; flowVersionAtLeast = async () => true;`, W);
  vm.runInContext(`__bell = flowComputeActions({ role: 'admin', name: 'Ada', username: 'ada' })`, W);
  W.__bell.then(items => {
    const t = items.map(i => i.text), k = kinds(needs(RICH)), n = (re) => { const x = t.find(y => re.test(y)); return x ? Number(x.match(/\d+/)[0]) : 0; };
    const LINES = { source: /waiting to be sourced/, check: /awaiting your verification/, toquote: /waiting to be quoted/, approve: /quotation\(s\) awaiting your approval/, prapprove: /payable\(s\) awaiting your approval/, aplate: /payable\(s\) past due/,
      arlate: /receivable\(s\) past due/, field: /collection recorded by/, web: /website request/, nopo: /no purchase order yet/, norec: /not received yet/, noinv: /not yet invoiced/, low: /running low on stock/ };
    eq('every kind both show has the same count', Object.keys(LINES).map(x => x + ' ' + n(LINES[x])), Object.keys(LINES).map(x => x + ' ' + (k[x] ? k[x].n : 0)));
    ok('  the stock line says the items at zero too, as Home and Inventory do', t.indexOf('2 item(s) running low on stock, ' + k.out.n + ' out of stock') >= 0, t);
    part3();
  }).catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
}

function part3() {
  sec('3 · orders on the way');
  {
    const S = (id, o) => Object.assign({ shipmentId: id, soNo: 'S3', poNo: 'P3', customer: 'C', status: 'In transit', eta: '' }, o);
    const base = { sos: RICH.sos, pos: RICH.pos, recs: RICH.recs, invs: RICH.invs, ar: RICH.ar };
    const o = orders(Object.assign({}, base, { ships: [S('today', { eta: TODAY }), S('sun', { eta: '2026-12-27' }), S('mon', { eta: '2026-12-28' }), S('late', { eta: day(-4) }), S('later', { eta: day(-12) }), S('old', { eta: day(-121) }), S('none'), S('bad', { eta: 'soon' }),
      S('done', { eta: day(-3), status: 'Delivered' }), S('arr', { eta: TODAY, status: 'Arrived' }), S('void', { eta: TODAY, status: 'Cancelled' }), S('got', { eta: day(-3), soNo: 'S4', poNo: 'P4' }), S('closed', { eta: day(-3), soNo: 'S6', poNo: '' }), S('oldnone', { soNo: 'S7x', poNo: '' })] }));
    eq('arriving this week: today to Sunday, the soonest first', o.arriving.map(s => [s.no, s.days]), [['today', 0], ['sun', -4]]);
    eq('late: the latest first, not one months past its date', o.late.map(s => [s.no, s.days]), [['later', 12], ['late', 4]]);
    eq('no arrival date (or one nobody can read) is counted, never guessed; not for an order that is not there', o.none, 2);
    eq('arrived, delivered, cancelled, already received or of a closed order: not on the way', o.arriving.concat(o.late).filter(s => ['done', 'arr', 'void', 'got', 'closed'].indexOf(s.no) >= 0), []);
    eq('each open order at one step only', o.steps.map(s => [s.label, s.n]), [['No purchase order', 2], ['Not received', 1], ['Not invoiced', 2], ['Not collected', 1]]);
    const y = orders(Object.assign({}, base, { ships: [S('nye', { eta: '2026-12-31' }), S('jan', { eta: '2027-01-03' }), S('jan4', { eta: '2027-01-04' })] }), '2026-12-30');
    eq('a week across the year end runs to Sunday 3 January', y.arriving.map(s => s.no), ['nye', 'jan']);
    eq('  on a Sunday the week ends that day', [run('adSunday(__a[0])', '2026-12-27'), run('adSunday(__a[0])', '2026-12-28')], ['2026-12-27', '2027-01-03']);
    eq('the shipments could not be read: said (ships false), the steps still stand', (({ ships, steps }) => [ships, steps.length])(orders(Object.assign({}, base, { ships: null }))), [false, 4]);
    eq('the orders could not be read: nothing is claimed', orders({ sos: null }), null);
  }

  sec('4 · the money agrees with the pages it opens');
  {
    const lift = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } throw new Error(name); };
    const els = (c) => { const e = {}; c.document.getElementById = (id) => (e[id] = e[id] || { textContent: '', innerHTML: '', style: {}, classList: { toggle() {}, add() {}, remove() {} } }); return e; };
    const iso = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    const AR = [{ arNo: 1, status: 'Unpaid', amountPHP: 1000, collectedPHP: 0, outstanding: 1000, dueDate: iso(90) }, { arNo: 2, status: 'Partial', amountPHP: 500, collectedPHP: 200, outstanding: 300, dueDate: iso(20) }, { arNo: 3, status: 'Paid', amountPHP: 9, collectedPHP: 9, outstanding: 0, dueDate: iso(200) }];
    const a = world(), ae = els(a); a.__r = AR; vm.runInContext(['arIsOpen', 'arOverCollected', 'updateKpis'].map(n => lift(read('js/flow-ar-aging.js'), n)).join('\n') + '; var arData = __r; updateKpis(arData.filter(arIsOpen));', a);
    const ar = run('ddOwed(__a[0], __a[1])', AR, Date.now());
    eq('owed to us and over 60 days late = the AR aging page\'s own figures', [run("flowMoney(__a[0], 'PHP')", ar.total), ar.n, run("flowMoney(__a[0], 'PHP')", ar.late60)], [ae.kpiOut.textContent, ae.kpiCount.textContent, ae.arB60p.textContent]);
    ok('  and Home draws them with that very function (ddOwed), as the director\'s home does', /M\.ar = d\.ar === undefined \? undefined : ddOwed\(d\.ar, now\)/.test(read('js/admin-day.js')) && /ddOwed\(d\.ap, now, \{ o2c: !!d\.apO2c \}\)/.test(read('js/admin-day.js')));

    /* profit: what Profit by month draws, and what Home says, from the same rows */
    const B = { sos: [SO('A1', 0, { date: '2026-02-03', total: 1000 }), SO('A2', 0, { date: '2026-02-20', total: 500 }), SO('A3', 0, { date: '2026-05-01', total: 200 }), SO('A4', 0, { date: '2025-12-30', total: 9999 })], invs: [],
      exps: [{ date: '2026-02-10', amount: 100, category: 'Rent', type: 'Expense' }, { date: '2026-03-10', amount: 40, category: 'Rent', type: 'Expense' }], costDetails: [{ soNo: 'A1', date: '2026-02-03', sales: 1000, totalCOGS: 600 }], pos: [], recs: [] };
    const t = run("pnlTotals(pnlBuildMonths('2026', __a[0]))", B);
    eq('the year: revenue, cost, expenses, net', [t.revenue, t.cogs, t.exp, t.net], [1700, 600, 140, 960]);
    eq('  the orders with no cost yet are counted, with what they add', [t.noCost, t.noCostValue], [2, 700]);
    eq('  and said in words', [run('pnlNoCostWords(__a[0])', t), run('pnlNoCostWords(__a[0])', { noCost: 1 }), run('pnlNoCostWords(__a[0])', { noCost: 0 })], ['2 orders have no cost yet, so this is too high.', '1 order has no cost yet, so this is too high.', '']);
    const p = world(), pe = els(p); p.__b = B; vm.runInContext("pnlData = Object.assign({ invs: [], sos: [], exps: [], pos: [], recs: [] }, __b); document.getElementById('pnlYear').value = '2026'; pnlRender();", p);
    ok('the page draws that same net, and the same words above the figures', pe.pnlTotals.innerHTML.indexOf('₱960.00') > 0 && /^<b>2 orders have no cost yet, so this is too high\.<\/b> Their whole price, ₱700\.00, counts as profit/.test(pe.pnlNoCost.innerHTML) && pe.pnlNoCost.hidden === false, [pe.pnlTotals.innerHTML.slice(0, 300), pe.pnlNoCost]);
    ok('Home asks that same function for the year\'s profit', /pnlTotals\(pnlBuildMonths\(year, \{ sos: d\.sos, invs: d\.invs, exps: d\.exps, costDetails: d\.costs, pos: d\.pos, recs: d\.recs \}\)\)/.test(read('js/admin-day.js')));
  }

  sec('5 · the page');
  {
    const H = read('admin.html'), CSS = read('css/admin-home.css'), JS = read('js/admin-day.js'), P = read('profit-by-month.html'), API = read('js/api.js');
    eq('five blocks in the order of the plan, then the two cards that are mostly empty', (H.match(/<section[^>]*id="(\w+)"/g) || []).map(s => s.match(/id="(\w+)"/)[1]), ['inbox', 'orders', 'money', 'team', 'activity', 'myDeductionCard', 'myPayslipCard']);
    eq('the exact script list', (H.match(/<script src="js\/([^"]+)"/g) || []).map(s => s.match(/js\/([^"]+)/)[1]).join(), 'theme.js,api.js,salary-deduction-card.js,payslip.js,my-payslip-card.js,new-daily-report-card.js,auth.js,ledger-nav.js,flow-api.js,clients-today-model.js,team-daily-reports-model.js,dtr-model.js,attendance-model.js,accounting-profit.js,director-day-model.js,admin-day-model.js,admin-day.js,collect-alert.js');
    eq('the sheets, in order', (H.match(/<link rel="stylesheet" href="css\/([^"]+)"/g) || []).map(s => s.match(/css\/([^"]+)/)[1]).join(), 'styles.css,flow.css,payslip-card.css,director.css,director-home.css,admin-home.css,ledger.css,apple.css');
    [H, P].forEach((h, i) => ok(['Home', 'Profit by month'][i] + ': no style block, no inline script, no emoji, no arrow or middle dot; the only inline style hides a card', !/<style[\s>]/i.test(h) && !/<script>/.test(h) && !(h.match(/ style="[^"]*"/g) || []).some(s => s !== ' style="display:none;"') && !/[\u{1F300}-\u{1FAFF}☀-➿→·]/u.test(h.replace(/<!--[\s\S]*?-->/g, ''))));
    ok('theme.js is the first child of <body> (no flash)', /<body class="dh dh-day ad">\s*<script src="js\/theme\.js"><\/script>/.test(H));
    ok('what left Home: the queues, the inventory list, the side box, the buttons to Summary, Team and Reports', !/id="(queues|inventory|profit|spot|rail|taskPanelQt|invSnapshotWrap|smTableWrap|kpiQt)"/.test(H) && !/admin-(summary|team|reports)\.html/.test(H) && !fs.existsSync(D + 'js/admin.js') && !fs.existsSync(D + 'js/admin-home-page.js'));
    {
      const bare = CSS.replace(/\/\*[\s\S]*?\*\//g, ''), bad = [], re = /(?:^|[{}])\s*([^{}@]+?)\s*\{/g; let m;
      while ((m = re.exec(bare))) m[1].split(',').map(s => s.trim()).filter(Boolean).forEach(s => { if (!/^body\.ad\b/.test(s)) bad.push(s); });
      eq('its stylesheet: every selector starts with body.ad', bad, []);
      ok('  no colour of its own, no hover lift, reduced motion answered', !/#[0-9a-fA-F]{3,6}\b/.test(bare.replace(/#\w+[^{]*\{/g, '{')) && !/:hover[^{]*\{[^}]*translateY\(-/.test(bare) && /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(bare));
    }
    eq('the old addresses open the new places', ['#profit', '#inventory', '#queues'].map(h => { const c = world(h); return c.__went || c.__url; }), ['profit-by-month.html', 'flow-inventory.html', '/admin.html#inbox']);
    ok('a closed row cannot be reached by the keyboard, and it says if it is open', /querySelector\('\.dd-in'\)\.inert = !on/.test(JS) && /setAttribute\('aria-expanded'/.test(JS));
    ok('"Nothing is waiting for you" is said only when every read is in and none failed', /!N\.total && !busy && !N\.failed\.length \? '<p class="dd-zero">/.test(JS));
    ok('the last copy: kept only when every read came, dated, and cleared at sign-out', /N\.failed\.length \|\| N\.loading\.length/.test(JS) && /'hx_ad1:'/.test(API.match(/const HX_COPIES = [^\n]*/)[0]) && /AD\.key = 'hx_ad1:' \+/.test(JS));
    { const t = run('adTrim(adNeeds(...__a))', Object.assign({}, NONE, { ap: Array.from({ length: 90 }, (_, i) => ({ apNo: 'B' + i, status: 'Unpaid', amountPHP: 1, dueDate: day(-3), bankAccount: 'SECRET' })) }), NOW, TODAY);
      eq('  with at most forty rows of a kind, the true count, and nothing a row does not show', [t.jobs[0].kinds[0].rows.length, t.jobs[0].n, /SECRET/.test(JSON.stringify(t))], [40, 90, false]); }
    ok('nothing is approved, saved or deleted from Home: it only reads', !/(fetchFlow|postFlow)\('(?!get)/.test(JS) && !/daApprove|approve[A-Z]\w+\(/.test(JS));
    ok('every link on Home is a page that exists', (() => { const src = JS + read('js/admin-day-model.js') + H, bad = [...new Set(src.match(/[a-z][a-z-]*\.html/g))].filter(f => !fs.existsSync(D + f)); return bad.length ? (console.log(bad), false) : true; })());
    ok('a phone collection recorded meanwhile redraws Home', /typeof adReload === 'function'\) adReload\(\)/.test(read('js/collect-alert.js')) && /function adReload\(\)/.test(JS));
    ok('the profit page: admin only, in the Reports tabs, with the cost and note editors before the report', /requireAdmin\(\)/.test(read('js/profit-by-month.js')) && /\['profit-by-month\.html', ?'Profit by month', ?\['admin'\]\]/.test(read('js/hx-tabs.js')) && /so-cost-editor\.js"><\/script>\s*<script src="js\/so-note-editor\.js"><\/script>[\s\S]*accounting-profit\.js/.test(P));
    ok('  it says what it counts', /all sales orders, invoiced or not, and all expenses/.test(P));
    ok('the cards that hang on every home know this one\'s new frame', ['bulletin', 'dtr-card', 'attendance', 'salary-notice-card'].every(f => /page === 'admin\.html' \? 'dh'/.test(read('js/' + f + '.js'))) && /own = hostFor\(page\) === 'dh'/.test(read('js/bulletin.js')));
  }
  console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
  process.exit(FAIL ? 1 : 0);
}
