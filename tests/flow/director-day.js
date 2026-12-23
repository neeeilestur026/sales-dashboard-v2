/* A444 — THE DIRECTOR'S HOME: Needs you, Money, Team today, Payroll (director-home.html, js/director-day-model.js,
 * js/director-day.js), and the one-by-one decisions left in js/director-approvals.js.
 *
 * Run:  node tests/flow/director-day.js
 *
 *   1 · what needs him: the right kinds, counts, totals and waits; nothing twice; a past week's itinerary left out;
 *       a read that failed is said, never "nothing is waiting"
 *   2 · the money: the same totals as the AR aging and AP aging pages, from the same rows (their own updateKpis is run)
 *   3 · the team and the payroll line
 *   4 · approving several: only the ticked ones, one refused in the middle, one decided elsewhere, a double tap, Stop,
 *       a foreign currency, no answer
 *   5 · the page: its blocks, scripts and markup rules; the bell; the forward from Home#payroll
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/', read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const eq = (l, g, w) => ok(l, JSON.stringify(g) === JSON.stringify(w), { got: g, want: w });
const sec = (t) => console.log('\n== ' + t + ' ==');

const NOW = Date.parse('2026-12-23T04:00:00Z'), TODAY = '2026-12-23', ago = (d) => new Date(NOW - d * 86400000).toISOString();

/* one context with the real flow-api.js (money, dates, who releases which payment), the model, and the page script */
function world(o) {
  o = o || {};
  const els = {}, posts = [], toasts = [];
  const li = (no) => ({ no, className: '', res: '', getAttribute: () => no, querySelector: () => ({ set innerHTML(v) { this._ = v; me.res = v; }, get innerHTML() { return me.res; } }) });
  let me = null;
  const el = (id) => (els[id] = els[id] || { id, textContent: '', innerHTML: '', hidden: false, disabled: false, inert: false, cls: {}, children: [], attrs: {}, style: {}, focused: 0,
    classList: { add(c) { els[id].cls[c] = 1; }, remove(c) { delete els[id].cls[c]; }, toggle(c, on) { if (on) els[id].cls[c] = 1; else delete els[id].cls[c]; }, contains: (c) => !!els[id].cls[c] },
    setAttribute(k, v) { els[id].attrs[k] = v; }, getAttribute: (k) => els[id].attrs[k], addEventListener() {}, focus() { els[id].focused++; }, querySelector: () => null, querySelectorAll: () => [], insertBefore() {}, contains: () => true });
  const c = { console, Math, JSON, Date, Promise, Object, Array, String, Number, isNaN, parseFloat, parseInt, encodeURIComponent, RegExp, setTimeout: () => 0, clearTimeout() {},
    window: {}, navigator: { userAgent: 'node' }, location: { href: '', hash: '', search: '', pathname: '/director-home.html', replace(u) { c.__went = u; } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], contains: () => true, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {} }, head: { appendChild() {} } },
    fetch: () => new Promise(() => {}) };
  c.window = c; vm.createContext(c); require('./hxutil').load(c);
  ['js/flow-api.js', 'js/director-day-model.js', 'js/director-day.js'].forEach(f => vm.runInContext(read(f), c, { filename: f }));
  c.__list = o.list || []; c.__post = (a, p) => { posts.push([a, p.prNo]); return o.post ? o.post(a, p, c) : Promise.resolve({ success: true }); };
  c.__toast = (m) => toasts.push(m);
  vm.runInContext(`fetchFlow = async (a, p, o) => { __reads.push([a, !!(o && o.fresh)]); if (__fail) throw new Error('down'); return { success: true, data: __list }; };
    postFlow = (a, p) => __post(a, p); hxToast = m => __toast(m); ddReload = () => { __reloads++; }; ddDrawNeeds = () => {}; var __reads = [], __reloads = 0, __fail = false;`, c);
  return { c, els: new Proxy({}, { get: (_, id) => el(id) }), posts, toasts, run: (s) => vm.runInContext(s, c),
    /* the sheet's rows as elements, so what each one says can be read */
    rows(list) { el('ddSheetList').children = list.map(no => { const x = { no, className: '', said: '' }; x.getAttribute = () => no; x.querySelector = () => ({ set innerHTML(v) { x.said = v.replace(/<[^>]*>/g, ''); } }); return x; }); return el('ddSheetList').children; } };
}
const W = world(), M = {};
['ddNeeds', 'ddOwed', 'ddSales', 'ddTeam', 'ddPay', 'ddWaitWord', 'ddDay'].forEach(f => { M[f] = (...a) => { W.c.__a = a; return JSON.parse(JSON.stringify(W.run(f + '(...__a)') === undefined ? null : W.run(f + '(...__a)'))); }; });

const PR = (o) => Object.assign({ prNo: 'PRF-1', type: 'PO', payee: 'Supplier A', purpose: 'Valves', poNo: 'PO-1', amount: 1000, currency: 'PHP', amountPHPEst: 0, paymentMethod: 'Check', status: 'Pending Director', acctApprovedAt: ago(4), createdAt: ago(9) }, o);
const NONE = { prs: [], pos: [], visits: [], comms: [], commPay: [], prices: [], travel: [], itins: [] };
const needs = (o) => M.ddNeeds(Object.assign({}, NONE, o), NOW, TODAY);

sec('1 · what needs him');
{
  eq('nothing waiting: no kinds, nothing failed', needs({}), { kinds: [], total: 0, failed: [], loading: [] });
  const n = needs({
    prs: [PR({}), PR({ prNo: 'PRF-2', amount: 250.5, acctApprovedAt: ago(12) }), PR({ prNo: 'PRF-3', status: 'Pending Management' }), PR({ prNo: 'PRF-4', status: 'Paid' }), PR({ prNo: 'PRF-5', currency: 'USD', amount: 500, amountPHPEst: 29000, acctApprovedAt: ago(1) }),
      PR({ prNo: 'PRF-6', status: 'Pending Final', dirApprovedBy: 'Neil' }), PR({ prNo: 'PRF-7', status: 'Approved', dirApprovedAt: ago(2) })],
    pos: [{ poNo: 'PO-9', supplier: 'S', status: 'Pending Management', total: 800, currency: 'PHP', createdAt: ago(3) }, { poNo: 'PO-8', status: 'Approved' }],
    visits: [{ visitPlanNo: 'V1', user: 'Kim', status: 'Pending Director', company: 'A', date: '2026-12-28' }, { visitPlanNo: 'V2', user: 'Kim', status: 'Pending Director', company: 'B', date: '2026-12-29' }],
    comms: [{ commNo: 'C1', salesperson: 'Kim', status: 'Pending Director', netPayable: 900, base: 30000 }], commPay: [{ commNo: 'C2', salesperson: 'Kim', status: 'Approved', netPayable: 700 }, { commNo: 'C3', status: 'Approved', releasedAt: '2026-12-10', netPayable: 5 }],
    prices: [{ prNo: 'PR-1', customer: 'X', status: 'For Mgmt Pricing', items: [1, 2] }, { prNo: 'PR-2', status: 'For Mgmt Pricing', archived: true }],
    travel: [{ travNo: 'T1', user: 'Kim', status: 'Pending Director', totalSpent: 60 }],
    itins: [{ itineraryNo: 'I1', user: 'Kim', status: 'Pending Director', weekStart: '2026-12-21', weekEnd: '2026-12-26', items: [1] }, { itineraryNo: 'I2', user: 'Kim', status: 'Pending Director', weekStart: '2026-11-02', weekEnd: '2026-11-07', items: [1] }] });
  eq('each kind once, in this order', n.kinds.map(k => k.key), ['pay', 'topay', 'po', 'visits', 'comm', 'commpay', 'price', 'travel', 'itin']);
  const k = {}; n.kinds.forEach(x => { k[x.key] = x; });
  eq('payments: only the ones at his step, longest wait first', k.pay.rows.map(r => r.no), ['PRF-2', 'PRF-1', 'PRF-5']);
  eq('  the wait is from the step before his, not from the day it was made', [k.pay.wait, k.pay.rows[1].wait], [12, 4]);
  eq('  pesos are added; a foreign amount stands beside them, never mixed in', [k.pay.sum, (W.c.__s = k.pay.sum, W.run('ddSumText(__s, flowMoney)'))], [{ php: 1250.5, other: { USD: 500 } }, '₱1,250.50 + $500.00']);
  eq('  the final sign he already gave is not asked again', n.kinds.some(x => x.rows.some(r => r.no === 'PRF-6')), false);
  eq('  an approved one he releases himself is under Payments to make', k.topay.rows.map(r => r.no), ['PRF-7']);
  ok('nothing is listed twice', (() => { const all = [].concat(...n.kinds.map(x => x.rows.map(r => r.no))).filter(Boolean); return all.length === new Set(all).size; })());
  eq('visits: one row per rep, but each visit counts', [k.visits.n, k.visits.rows.length, k.visits.rows[0].what, k.visits.rows[0].when], [2, 1, 'A, B', 'Mon 28 Dec to Tue 29 Dec']);
  eq('a commission already released is not to include again', k.commpay.rows.map(r => r.no), ['C2']);
  eq('an archived purchase request needs no price', k.price.rows.map(r => r.no), ['PR-1']);
  eq('an itinerary whose week is over is left out; this week\'s is there', k.itin.rows.map(r => r.no), ['I1']);
  eq('  a week that ends today is still there', needs({ itins: [{ itineraryNo: 'I3', user: 'K', status: 'Pending Director', weekStart: '2026-12-17', weekEnd: TODAY, items: [] }] }).total, 1);
  eq('the total adds the counts', n.total, n.kinds.reduce((t, x) => t + x.n, 0));
  const f = needs({ prs: null, visits: undefined });
  eq('a failed read is named, and one on its way is named apart', [f.failed, f.loading], [['payment requests'], ['client visits']]);
  const src = read('js/director-day.js');
  ok('  "Nothing is waiting for you" is said only when every read is in and none failed', /!N\.total && !busy && !N\.failed\.length \? '<p class="dd-zero">/.test(src));
  eq('waits in words', [0, 1, 6].map(M.ddWaitWord), ['today', '1 day', '6 days']);
  const bad = needs({ prs: [PR({ acctApprovedAt: 'x', createdAt: '' })] });
  eq('  no date: no wait is claimed', [bad.kinds[0].wait, bad.kinds[0].rows[0].wait], [null, null]);
}

sec('2 · the money agrees with the pages it opens');
{
  const iso = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  const AR = [{ arNo: 1, status: 'Unpaid', amountPHP: 1000, collectedPHP: 0, outstanding: 1000, dueDate: iso(90) }, { arNo: 2, status: 'Partial', amountPHP: 500, collectedPHP: 200, outstanding: 300, dueDate: iso(20) },
    { arNo: 3, status: 'Paid', amountPHP: 900, collectedPHP: 900, outstanding: 0, dueDate: iso(200) }, { arNo: 4, status: 'Unpaid', amountPHP: 50, collectedPHP: 0, outstanding: 50, dueDate: '' }, { arNo: 5, status: 'Unpaid', outstanding: 77.25, dueDate: iso(61) }];
  const AP = [{ apNo: 1, status: 'Unpaid', amountPHP: 4000, paidPHP: 1000, dueDate: iso(5) }, { apNo: 2, status: 'Paid', amountPHP: 9, paidPHP: 9, dueDate: iso(5) }, { apNo: 3, status: 'Partial', amountPHP: 100, paidPHP: 130, dueDate: iso(70) }, { apNo: 4, status: 'Unpaid', amountPHP: 60, dueDate: '' }];
  /* the page's own functions, taken as they are */
  const lift = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } throw new Error(name); };
  const aging = (file, names, data, rows, o2c) => { const w = world(); vm.runInContext((o2c == null ? '' : 'var apO2C = ' + o2c + ';') + names.map(n => lift(read(file), n)).join('\n'), w.c); w.c.__rows = rows; vm.runInContext('var ' + data + ' = __rows;', w.c); return w; };
  const a = aging('js/flow-ar-aging.js', ['arIsOpen', 'arOverCollected', 'updateKpis'], 'arData', AR); a.run('updateKpis(arData.filter(arIsOpen))');
  const h = W.c; h.__a = [AR, Date.now()]; const ar = W.run('ddOwed(...__a)'), money = (v) => { h.__v = v; return W.run("flowMoney(__v, 'PHP')"); };
  eq('owed to us = the AR aging page\'s own total and count', [money(ar.total), ar.n], [a.els.kpiOut.textContent, a.els.kpiCount.textContent]);
  eq('over 60 days late = its last bucket', money(ar.late60), a.els.arB60p.textContent);
  [false, true].forEach(o2c => {
    const p = aging('js/flow-ap-aging.js', ['apIsOpen', 'apOutstanding', 'updateKpis'], 'apData', AP, o2c); p.run('updateKpis(apData.filter(apIsOpen))');
    h.__a = [AP, Date.now(), { o2c }]; const ap = W.run('ddOwed(...__a)');
    eq('we owe = the AP aging page\'s own total and count' + (o2c ? ', the new way on (an overpaid one never makes it smaller)' : ''), [money(ap.total), ap.n], [p.els.kpiUnpaid.textContent, p.els.kpiCount.textContent]);
  });
  eq('a read that failed is null, not zero', M.ddOwed(null, NOW), null);
  const s = M.ddSales({ success: true, all: true, year: 2026, people: [{ ytd: 100, orders: 2, plan: { annual: 400 } }, { ytd: 60, orders: 1, plan: null }], unassigned: [{ amount: 5 }] });
  eq('sales this year against the targets set, orders in no plan said apart', [s.sold, s.target, s.share, s.loose, s.looseN], [160, 400, 0.4, 5, 1]);
  eq('  no target: no share is claimed', M.ddSales({ success: true, all: true, year: 2026, people: [{ ytd: 5 }] }).share, null);
}

sec('3 · the team and payroll');
{
  const P = (o) => Object.assign({ role: 'sales', name: 'Ana Reyes', username: 'sales1', state: 'submitted', at: ago(0), late: false, inRoster: true }, o);
  const t = M.ddTeam({ clients: [{ user: 'Ana Reyes', updated: 4, total: 10 }], chase: { 'Ana Reyes': { n: 3, value: 9 } }, hide: n => ['Old Rep', 'Test'].indexOf(n) >= 0,
    reports: [{ key: 'sales', people: [P(), P({ name: 'Ben Cruz', username: 'sales2', state: 'none' }), P({ name: 'Old Rep', username: 'sales9', state: 'none' }), P({ name: 'Gone', inRoster: false })] }, { key: 'accounting', people: [P({ role: 'accounting', name: 'Cora', username: 'acct1' }), P({ role: 'accounting', name: 'Test', username: 't' })] }],
    board: { list: [{ username: 'sales1', name: 'Ana Reyes', status: 'in', tin: '08:20', late: true, expected: true }, { username: 'acct1', name: 'Cora', status: 'in', tin: '07:50', expected: true }, { username: 'hr1', name: 'Dina', status: 'none', expected: true }, { username: 't', name: 'Test', expected: true }] } });
  eq('one line per rep; a hidden name and one no longer in the list are out', t.reps.map(r => r.name), ['Ana Reyes', 'Ben Cruz']);
  eq('  with clients, report, time and what to chase', [t.reps[0].clients, t.reps[0].report.state, t.reps[0].time.tin, t.reps[0].chase.n, t.reps[1].chase.n], [{ done: 4, total: 10 }, 'submitted', '08:20', 3, 0]);
  eq('the other staff in one line, hidden names not counted', [t.staff.n, t.staff.sent, t.staff.of, t.staff.inN], [1, 1, 2, 1]);
  eq('with no report list the reps are the ones Clients for today knows', M.ddTeam({ clients: [{ user: 'Ana Reyes', updated: 0, total: 0 }], reports: null, board: null, chase: null }).reps.map(r => r.name), ['Ana Reyes']);
  const L = (p, st, at, tot) => ({ period: p, status: st, submittedAt: at, totals: { grossPay: tot, employerShare: 10, netPay: tot - 5 } });
  eq('payroll: this cutoff, and the last one first while it is not approved', M.ddPay([L('2026-12-A', 'For Approval', '2', 100)], '2026-12-B', '2026-12-A').map(x => [x.period, x.state, x.total]), [['2026-12-A', 'waiting', 110], ['2026-12-B', 'none', 0]]);
  eq('  once approved it leaves', M.ddPay([L('2026-12-A', 'Approved', '1', 100), L('2026-12-A', 'Rejected', '3', 1), L('2026-12-B', 'Rejected', '3', 7)], '2026-12-B', '2026-12-A').map(x => [x.period, x.state]), [['2026-12-B', 'back']]);
  eq('  a failed read is null', M.ddPay(null, 'a', 'b'), null);
}

(async () => {
  sec('4 · approving several at once');
  const LIST = [PR({}), PR({ prNo: 'PRF-2', amount: 250.5 }), PR({ prNo: 'PRF-3', currency: 'USD', amount: 500, amountPHPEst: 29000 }), PR({ prNo: 'PRF-4', amount: 4 })];
  const start = (o) => { const w = world(Object.assign({ list: JSON.parse(JSON.stringify(LIST)) }, o)); w.c.__d = Object.assign({}, NONE, { prs: LIST }); w.c.__n = NOW; w.run(`DD.needs = ddNeeds(__d, __n, '${TODAY}'); DD.picked = {};`); return w; };
  const pick = (w, nos) => { w.c.__p = nos; w.run('__p.forEach(n => { DD.picked[n] = 1; }); ddAskApprove(null)'); return w.rows(w.run('DD.sheet ? DD.sheet.rows.map(r => r.no) : []')); };

  let w = start(), rows = pick(w, ['PRF-1', 'PRF-3']);
  ok('the button says how many and how much, currencies apart', /^Approve 2 for ₱1,000\.00 \+ \$500\.00$/.test(w.els.ddSheetGo.textContent), w.els.ddSheetGo.textContent);
  ok('nothing is sent before the confirm', w.posts.length === 0);
  await w.run('ddApproveMany()');
  eq('only the ticked ones are approved, each with its own call, in order', w.posts, [['approvePaymentRequest', 'PRF-1'], ['approvePaymentRequest', 'PRF-3']]);
  eq('  after reading the list again, fresh', w.run('__reads'), [['getPaymentRequests', true]]);
  ok('  all good: the sheet closes, the list is read again, and it says so', w.run('DD.sheet') === null && w.run('__reloads') === 1 && /^2 payments approved, ₱1,000\.00 \+ \$500\.00\.$/.test(w.toasts[0]), w.toasts);

  w = start({ post: (a, p) => Promise.resolve(p.prNo === 'PRF-2' ? { success: false, message: 'Accounting has not checked it.' } : { success: true }) }); rows = pick(w, ['PRF-1', 'PRF-2', 'PRF-4']);
  await w.run('ddApproveMany()');
  eq('one refused in the middle: the others stand, and it says why', [w.posts.map(x => x[1]), rows.map(r => r.said)], [['PRF-1', 'PRF-2', 'PRF-4'], ['Approved', 'Not approved. Accounting has not checked it.', 'Approved']]);
  ok('  the sheet stays open and counts them; the refused one stays ticked', /^2 approved, 1 not$/.test(w.els.ddSheetH.textContent) && w.run('Object.keys(DD.picked).join()') === 'PRF-2' && w.els.ddSheetSum.textContent === '₱1,004.00', [w.els.ddSheetH.textContent, w.els.ddSheetSum.textContent]);

  w = start(); w.c.__list[0].status = 'Approved'; w.c.__list[0].dirApprovedBy = 'Neil Estur'; w.c.__list[1].amount = 9999; w.c.__list.splice(3, 1); rows = pick(w, ['PRF-1', 'PRF-2', 'PRF-3', 'PRF-4']);
  await w.run('ddApproveMany()');
  eq('decided, changed or gone in the meantime: skipped and said, never sent', [w.posts.map(x => x[1]), rows.map(r => r.said)],
    [['PRF-3'], ['Not approved. Already approved by Neil Estur.', 'Not approved. The amount changed. Look at it again.', 'Approved', 'Not approved. It is no longer in the list.']]);

  w = start(); pick(w, ['PRF-1']);
  await Promise.all([w.run('ddApproveMany()'), w.run('ddApproveMany()'), w.run('ddApproveMany()')]);
  eq('a double or triple tap approves once', w.posts.length, 1);

  w = start(); pick(w, ['PRF-1', 'PRF-2']); w.run('__fail = true');
  await w.run('ddApproveMany()');
  ok('the list cannot be read: nothing is approved, and it can be tried again', w.posts.length === 0 && w.run('DD.sheet.state') === 'ask' && /nothing was approved/.test(w.els.ddSheetL.textContent) && w.els.ddSheetGo.disabled === false);

  w = start({ post: (a, p, c) => { if (p.prNo === 'PRF-1') vm.runInContext('ddCloseSheet()', c); return Promise.resolve({ success: true }); } }); rows = pick(w, ['PRF-1', 'PRF-2', 'PRF-4']);
  await w.run('ddApproveMany()');
  eq('Stop: the one on its way finishes, the rest are not sent', [w.posts.map(x => x[1]), rows.map(r => r.said)], [['PRF-1'], ['Approved', 'Not sent. You stopped.', 'Not sent. You stopped.']]);

  w = start({ post: () => Promise.reject(new Error('timeout')) }); rows = pick(w, ['PRF-1']);
  await w.run('ddApproveMany()');
  ok('no answer came back: it does not say approved, nor that it failed for sure', /No answer came back\. It may have gone through/.test(rows[0].said) && w.toasts.length === 0, rows[0].said);

  w = start(); w.c.__list = []; w.run("DD.picked = { 'PRF-99': 1 }; ddAskApprove(null)");
  ok('a ticked number that is no longer waiting opens nothing', w.run('DD.sheet') === null);

  sec('5 · the page');
  const H = read('director-home.html'), CSS = read('css/director-home.css'), JS = read('js/director-day.js'), DA = read('js/director-approvals.js'), AUTH = read('js/auth.js');
  eq('four blocks, in the order he chose', (H.match(/<section[^>]*id="(\w+)"/g) || []).map(s => s.match(/id="(\w+)"/)[1]), ['inbox', 'money', 'team', 'pay']);
  eq('the exact script list', (H.match(/<script src="js\/([^"]+)"/g) || []).map(s => s.match(/js\/([^"]+)/)[1]).join(), 'theme.js,api.js,auth.js,ledger-nav.js,flow-api.js,flow-docs.js,quotation-worklist.js,clients-today-model.js,team-daily-reports-model.js,dtr-model.js,attendance-model.js,director-approvals.js,director-day-model.js,director-day.js');
  ok('no style block, no inline script, no inline style, no emoji, no arrow or middle dot', !/<style[\s>]/i.test(H) && !/<script>/.test(H) && !/ style="/.test(H) && !/[\u{1F300}-\u{1FAFF}☀-➿→·]/u.test(H.replace(/<!--[\s\S]*?-->/g, '')));
  ok('theme.js is the first child of <body> (no flash)', /<body class="dh dh-day">\s*<script src="js\/theme\.js"><\/script>/.test(H));
  {
    const bare = CSS.replace(/\/\*[\s\S]*?\*\//g, ''), bad = [], re = /(?:^|[{}])\s*([^{}@]+?)\s*\{/g; let m;
    while ((m = re.exec(bare))) m[1].split(',').map(s => s.trim()).filter(Boolean).forEach(s => { if (!/^(from|to|\d+%)$/.test(s) && !/^body\.dh\b/.test(s)) bad.push(s); });
    eq('its stylesheet: every selector starts with body.dh', bad, []);
    ok('  no colour of its own, no hover lift, reduced motion answered', !/#[0-9a-fA-F]{3,6}\b/.test(bare.replace(/#\w+[^{]*\{/g, '{')) && !/:hover[^{]*\{[^}]*translateY\(-/.test(bare) && /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(bare));
    ok('  keyframes move only transform and opacity', (bare.match(/@keyframes\s+\w+\s*\{[\s\S]*?\}\s*\}/g) || []).every(b => !/\b(width|height|top|left|margin|padding)\s*:/.test(b)));
  }
  ok('a closed row cannot be reached by the keyboard, and it says if it is open', /querySelector\('\.dd-in'\)\.inert = !on/.test(JS) && /setAttribute\('aria-expanded'/.test(JS));
  ok('Home#payroll opens the Payroll page', /location\.hash === '#payroll'\) location\.replace\('director-payroll\.html'\)/.test(JS));
  ok('a commission is still approved one by one, after its payments can be seen', /data-dd="commview"/.test(JS) && !/data-tick="' \+ no[\s\S]{0,40}comm/.test(JS) && /daApprove\('approveCommissionRequest', no, 'commNo'\)/.test(JS) && /evidenceChanged/.test(DA));
  ok('sending back is one by one, with a reason', /daReject\('rejectPaymentRequest', no, 'prNo'\)/.test(JS) && /Reason for sending/.test(DA));
  ok('the bell: no low stock and no past week for the director, and its approvals open Home', /weekEnd/.test(AUTH) && /director-home\.html#inbox/.test(AUTH));

  console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
