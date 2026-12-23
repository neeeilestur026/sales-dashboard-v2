/* A445 (Neil, 23 Dec 2026) — the director's menu: 34 links in groups by what they are for, repeated pages joined as tabs, what
 * left still found by the search, the same words in the menu, the page and the browser tab, and a client's history in its card.
 *
 * Run:  node tests/flow/a445-director-menu.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const eq = (l, a, b) => ok(l, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sec = (t) => console.log('\n== ' + t + ' ==');
const NAV = read('js/ledger-nav.js'), TABS = read('js/hx-tabs.js'), AUTH = read('js/auth.js');

/* the real auth.js, hx-tabs.js and ledger-nav.js, signed in as `role`; a guard that refuses sets location.href */
function world(role) {
  let gone = '', html = '';
  const loc = { pathname: '/x.html', search: '', hash: '' };
  Object.defineProperty(loc, 'href', { get: () => 'http://localhost/x.html', set: (v) => { gone = v; } });
  const el = { style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, dataset: {}, set innerHTML(v) { html = v; }, get innerHTML() { return html; }, setAttribute() {}, getAttribute: () => '', addEventListener() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, querySelectorAll: () => [] };
  const c = { console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, location: loc, addEventListener() {}, navigator: { userAgent: 'node' }, fetch: () => new Promise(() => {}), alert() {},
    localStorage: { getItem: (k) => (k === 'session' ? JSON.stringify({ role, name: 'D', username: 'd', token: 't', loginTime: Date.now() }) : null), setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { getElementById: (id) => (id === 'navbar' ? el : null), createElement: () => el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { getAttribute: () => null, setAttribute() {} }, body: { appendChild() {}, classList: el.classList }, head: { appendChild() {} }, cookie: '' } };
  c.window = c; vm.createContext(c);
  require('./hxutil').load(c);
  try { vm.runInContext(read('js/flow-api.js'), c); } catch (e) {}
  vm.runInContext(AUTH, c); vm.runInContext(TABS, c); vm.runInContext(NAV + ';this.__N = LEDGER_NAV;', c);
  return { run: (s) => vm.runInContext(s, c), c, html: () => html, tryGuard: (g) => { gone = ''; try { const r = vm.runInContext(g + '()', c); return !gone && r !== null && r !== false && r !== undefined; } catch (e) { return e.message; } } };
}
const W = world('director');
const nav = W.run('ledgerPages("director")').filter(p => p.group !== 'Me'), more = W.run('ledgerMore("director")');

sec('1 · the groups');
{
  const want = {
    Home: 'Home', Calendar: 'Calendar', 'Clients for today': 'Clients for today',
    Payroll: 'Payroll|Daily time records|Salary notices|Commissions for payroll',
    Clients: 'Client hub|Client Book',
    Sales: 'Quotations|Sales orders|Sales plan|Website requests|Product finder|Pricing engine',
    Money: 'Payment requests|Purchase orders|Supplier list|AR aging|Payment register|Expenses|Travel allowance',
    Reports: 'Accounting summary|Monthly AP aging|Month check',
    Team: 'Daily reports|Team performance|Bulletin board',
    Tools: 'Email|Items|Order recording|Commission rates|Payroll in the books|Product finder data'
  };
  const got = {};
  nav.forEach(p => { got[p.group] = got[p.group] ? got[p.group] + '|' + p.label : p.label; });
  eq('the groups and their links, as in the plan', got, want);
  eq('34 links, no page twice', [nav.length, new Set(nav.map(p => p.href)).size], [34, 34]);
  ok('every group icon exists', W.c.__N.director.every(s => new RegExp('\\n  ' + s[1] + ': ').test(NAV)));
  eq('no two groups share an icon', W.c.__N.director.map(s => s[1]).filter((x, i, a) => a.indexOf(x) !== i), []);
  ok('the groups he left open are remembered under a new name (they are kept by position)', /'hx_ap_open_' \+ role \+ \(role === 'director' \|\| role === 'admin' \? '_2' : ''\)/.test(NAV));
}

sec('2 · nothing is lost: every page of the menu before is in the menu, a tab or the search');
{
  const before = ['director-home', 'calendar', 'clients-today', 'director-payroll', 'director-pricing-engine', 'director-client-book', 'client-hub', 'website-requests', 'flow-quotations', 'quotation-board', 'quotation-status', 'client-tracker', 'flow-purchase-orders',
    'product-finder', 'supplier-list', 'flow-payment-requests', 'flow-other-payables', 'flow-payments', 'director-expenses', 'flow-travel', 'commission-payout-report', 'commission-rates', 'director-sales-orders', 'accounting-summary', 'balance-sheet', 'payroll-books',
    'flow-ar-aging', 'ap-aging-monthly', 'month-check', 'order-recording', 'all-daily-reports', 'team-daily-reports', 'hr-dtr', 'salary-notices', 'client-visits', 'management-itinerary', 'team-performance', 'sales-plan', 'bulletin', 'director-emails', 'pf-admin', 'scan',
    'item-book', 'collect', 'collection-details', 'flow-invoices', 'flow-collections', 'flow-receiving', 'flow-shipments', 'flow-ledger', 'flow-ap-aging'].map(x => x + '.html');
  const inMenu = nav.map(p => p.href), inSearch = more.map(p => p.href);
  eq('found', before.filter(h => inMenu.indexOf(h) < 0 && inSearch.indexOf(h) < 0), []);
  eq('the search repeats no page of the menu', inSearch.filter((h, i) => inMenu.indexOf(h) >= 0 || inSearch.indexOf(h) !== i), []);
  eq('no other role but admin (A450) has a search list', ['accounting', 'management', 'sales', 'hr', 'leadgen', 'marketing'].map(r => W.run('ledgerMore("' + r + '").length')), [0, 0, 0, 0, 0, 0]);
}

sec('3 · the tabs');
{
  const strip = (p, r) => { const g = W.run('hxTabsFor(' + JSON.stringify(p) + ',' + JSON.stringify(r || 'director') + ')'); return g ? g.label + ': ' + g.tabs.map(t => t[1]).join('|') : null; };
  eq('Quotations: List, Board, Status', ['flow-quotations.html', 'quotation-board.html', 'quotation-status.html'].map(p => strip(p)), Array(3).fill('Quotations: List|Board|Status'));
  eq('Payment requests: For purchase orders, Other payables', ['flow-payment-requests.html', 'flow-other-payables.html'].map(p => strip(p)), Array(2).fill('Payment requests: For purchase orders|Other payables'));
  eq('AR aging: Owed to us, Invoices, Collections', ['flow-ar-aging.html', 'flow-invoices.html', 'flow-collections.html'].map(p => strip(p)), Array(3).fill('AR aging: Owed to us|Invoices|Collections'));
  eq('  the menu lights the group\'s entry on each', ['quotation-board.html', 'quotation-status.html', 'flow-other-payables.html', 'flow-invoices.html', 'flow-collections.html'].map(p => W.run('hxTabsHome(' + JSON.stringify(p) + ', "director", ' + JSON.stringify(nav.map(x => x.href)) + ')')),
     ['flow-quotations.html', 'flow-quotations.html', 'flow-payment-requests.html', 'flow-ar-aging.html', 'flow-ar-aging.html']);
  eq('  the other roles see no new strip (admin\'s are A450\'s)', ['accounting', 'management', 'sales'].map(r => ['flow-quotations.html', 'quotation-board.html', 'quotation-status.html', 'flow-other-payables.html', 'flow-ar-aging.html', 'flow-invoices.html', 'flow-collections.html'].filter(p => strip(p, r))), [[], [], []]);
  const guard = (page) => {
    let t = read(page);
    [...t.matchAll(/<script src="js\/([^"?]+)"/g)].map(m => m[1]).filter(j => !['theme.js', 'api.js', 'auth.js', 'flow-api.js', 'ledger-nav.js', 'hx-tabs.js'].includes(j)).forEach(j => { t += read('js/' + j); });
    return (t.replace(/\/\*[\s\S]*?\*\//g, '').match(/\b(require[A-Z][A-Za-z]*)\(\s*\)/) || [])[1];
  };
  const pages = nav.concat(more).map(p => p.href).concat(W.run('HX_TABS').reduce((a, g) => a.concat(g.tabs.filter(t => t[2].indexOf('director') >= 0).map(t => t[0])), []));
  const shut = [...new Set(pages)].map(p => [p, guard(p)]).filter(([, g]) => g && W.tryGuard(g) !== true);
  eq('all ' + new Set(pages).size + ' pages of the menu, the tabs and the search open for him', shut, []);
}

sec('4 · the classic look has the same menu');
{
  W.run('renderNavbar("flow-ar-aging")');
  const h = W.html(), links = [...h.matchAll(/<a href="([a-z0-9-]+\.html)" class="(active)?"[^>]*>(?:<svg[\s\S]*?<\/svg>)?\s*([^<]+)</g)].map(m => [m[1], m[3].trim(), !!m[2]]);
  eq('the same links in the same order, then his own two', links.map(l => l[0] + '|' + l[1]), nav.map(p => p.href + '|' + p.label).concat(['email-setup.html|Connect email', 'change-password.html|Change password']));
  eq('  the page he is on is marked, and its group', [links.filter(l => l[2]).map(l => l[0]), (h.match(/nav-dropdown-btn active">[\s\S]*?<\/svg>\s*([A-Z][a-z]+)/) || [])[1]], [['flow-ar-aging.html'], 'Money']);
  const lit = [];
  nav.forEach(p => {
    let t = read(p.href); [...t.matchAll(/<script src="js\/([^"?]+)"/g)].map(m => m[1]).filter(j => !['auth.js', 'ledger-nav.js'].includes(j)).forEach(j => { t += read('js/' + j); });
    const names = [...t.matchAll(/renderNavbar\('([^']+)'\)/g)].map(m => m[1]);
    if (!names.some(n => { W.run('renderNavbar(' + JSON.stringify(n) + ')'); return new RegExp('href="' + p.href.replace('.', '\\.') + '" class="active"').test(W.html()); })) lit.push(p.href + ' <- ' + names);
  });
  eq('every page lights its own link', lit, []);
}

sec('5 · the same words in the menu, on the page and in the browser tab');
{
  const said = { 'quotation-status.html': 'js/quotation-status.js', 'team-daily-reports.html': 'js/team-daily-reports.js' };   // named per role by their script
  const off = [];
  nav.forEach(p => {
    const t = read(p.href), title = (t.match(/<title>([^<]*)</) || [])[1], h1 = (t.replace(/\n/g, ' ').match(/<h1[^>]*>\s*([^<]*?)\s*</) || [])[1];
    if (said[p.href]) { const js = read(said[p.href]); if (js.indexOf("'" + p.label + "'") < 0 || !/document\.title = /.test(js)) off.push(p.href); return; }
    if (title !== p.label || (h1 !== undefined && h1 !== p.label)) off.push([p.href, p.label, title, h1]);
  });
  eq('all 34', off, []);
}

sec('6 · a client\'s card on the Client hub holds its history');
{
  const c = { console, CH: { role: 'director', cards: [], open: '', may: {} }, _chE: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x])), els: {}, calls: [] };
  c._chId = (id) => c.els[id] || null; c.flowMoney = (n) => '₱' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2 }); c.flowQuotationNet = (q) => +q.total || 0; c.chDay = (d) => String(d || ''); 
  c.chFact = (k, v) => (v ? '<dt>' + k + '</dt><dd>' + v + '</dd>' : ''); c.chGroup = (t, f) => '<section><h4>' + t + '</h4>' + f + '</section>';
  vm.createContext(c);
  vm.runInContext(read('js/client-rollup.js').replace(/if \(typeof module[\s\S]*$/, '') + read('js/client-hub-history.js') + ';this.CHH = CHH;', c);
  c.CH.cards = [{ key: 'therma', company: 'Therma South, Inc.', names: ['Therma South, Inc.', 'TSI'] }, { key: 'ap-tl', company: 'Sample Power - TL', names: [] }, { key: 'ap-bu', company: 'Sample Power - BU', names: [] }, { key: 'none', company: 'No Records Co', names: [] }];
  const data = {
    getQuotations: [{ customer: 'Therma South Inc', quotationNo: '2026-1', date: '2026-10-01', total: 1000, subject: 'Torque <b>', status: 'Sent', sentAt: '2026-10-02T01:00:00Z', sentTo: 'joe@x', createdBy: 'Rep One', items: [{ itemName: 'Wrench', price: 100, qty: 1 }] },
      { customer: 'TSI', quotationNo: '2026-2', date: '2026-11-01', total: 500, items: [{ itemName: 'Wrench', price: 130, qty: 1 }] }, { customer: 'Sample Power - TL', quotationNo: '2026-3', date: '2026-01-01', total: 5 }, { customer: 'Someone else', quotationNo: '2026-4', date: '2026-01-01', total: 5 }],
    getSalesOrders: [{ customer: 'THERMA SOUTH, INC.', soNo: 'SO-1', date: '2026-12-01', total: 900, quotationNo: '2026-1' }], getClientVisits: [{ company: 'therma south', visitNo: 'CV-1', date: '2026-09-01', user: 'Rep One', summaryOfAgenda: 'Demo' }]
  };
  c.fetchFlow = (a) => { c.calls.push(a); return Promise.resolve({ success: true, data: data[a] }); };
  const keysOf = vm.runInContext('chhIndex(CH.cards)', c);
  eq('a record goes to the client that carries its name, by any spelling', ['Therma South Inc', 'tsi', 'Sample Power - TL', 'Sample Power - BU', 'Someone else', ''].map(n => [].concat(keysOf(n))), [['therma'], ['therma'], ['ap-tl'], ['ap-bu'], [], []]);
  eq('  a name between two units shows on both', [].concat(keysOf('Sample Power')).sort(), ['ap-bu', 'ap-tl']);
  c.CH.open = 'therma'; c.els['chPanel-history'] = { innerHTML: '' };
  ok('before the reads: says it is reading', /Reading the quotations/.test(vm.runInContext('chhHtml(CH.cards[0])', c)) && !c.calls.length);
  (async () => {
    await vm.runInContext('chhOpen()', c); await vm.runInContext('chhOpen()', c);
    const h = c.els['chPanel-history'].innerHTML;
    eq('three open reads, once', c.calls.slice().sort(), ['getClientVisits', 'getQuotations', 'getSalesOrders']);
    ok('the counts, the value, newest first', /<dt>Quotations<\/dt><dd>2 <span class="ch-dim">₱1,500\.00/.test(h) && /<dt>Sales orders<\/dt><dd>1</.test(h) && /<dt>Visits<\/dt><dd>1</.test(h) && h.indexOf('SO-1') < h.indexOf('2026-2') && h.indexOf('2026-2') < h.indexOf('Demo'), h.slice(0, 500));
    ok('the same item at two prices is said, without judging', /Quoted at more than one price/.test(h) && /₱100\.00 to ₱130\.00/.test(h) && /There may be a good reason/.test(h));
    ok('nobody else\'s record, and names are escaped', !/2026-3|2026-4/.test(h) && !/Torque <b>/.test(h) && /Torque &lt;b&gt;/.test(h));
    ok('a client with nothing says so', /No quotation, order or visit/.test(vm.runInContext('chhHtml(CH.cards[3])', c)));
    c.CHH.data = null; c.CHH.state = ''; c.fetchFlow = () => Promise.resolve({ success: false, message: 'x' });
    await vm.runInContext('chhOpen()', c);
    ok('a read that fails says so and offers Try again (never "no records")', /Could not read the history/.test(c.els['chPanel-history'].innerHTML) && /data-hist-again/.test(c.els['chPanel-history'].innerHTML));
    const HUB = read('js/client-hub.js');
    ok('only the director\'s card and admin\'s (A450) have the tab', /function chHasHistory\(\) \{ return \(CH\.role === 'director' \|\| CH\.role === 'admin'\) && typeof chhHtml === 'function'; \}/.test(HUB) && (HUB.match(/chHasHistory\(\)/g) || []).length >= 5);
    ok('  and the Collection details are in it', /chGroup\('Collection', cf,/.test(HUB) && /collection-details\.html\?client=/.test(HUB));

    sec('7 · the phone');
    const P = read('js/apple-phone.js');
    ok('the bar: Home, Sales, Money, Team, More', /director: \[\['Sales'\], \['Money'\], \['Team'\]\]/.test(P));
    ok('Collect stays under +', /\['collect\.html', 'Collect a payment', 'inbox'\]/.test(P) && /actionsFor\(role, findable\)/.test(P));
    console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' passed'));
    process.exit(FAIL ? 1 : 0);
  })();
}
