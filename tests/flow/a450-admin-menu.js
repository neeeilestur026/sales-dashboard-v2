/* A450 (Neil, 23 Dec 2026) — admin's menu: 34 links in groups by what they are for, pages of one job joined as tabs, what left
 * still found by the search, the same words in the menu, the page and the browser tab, one-time tools behind one Tools button,
 * Delete on Users behind More, and a client's history in its card.
 *
 * Run:  node tests/flow/a450-admin-menu.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, a, b) => ok(l, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sec = (t) => console.log('\n== ' + t + ' ==');
const NAV = read('js/ledger-nav.js'), AUTH = read('js/auth.js');

/* the real auth.js, hx-tabs.js and ledger-nav.js, signed in as `role`; a guard that refuses sets location.href */
function world(role, page) {
  let gone = '', html = '';
  const loc = { pathname: '/' + (page || 'x.html'), search: '', hash: '' }, h1 = { textContent: '' };
  Object.defineProperty(loc, 'href', { get: () => 'http://localhost/x.html', set: (v) => { gone = v; } });
  const el = { style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, dataset: {}, set innerHTML(v) { html = v; }, get innerHTML() { return html; }, setAttribute() {}, getAttribute: () => '', addEventListener() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, querySelectorAll: () => [] };
  const doc = { title: '', getElementById: (id) => (id === 'navbar' ? el : null), createElement: () => el, querySelector: (q) => (q === 'main h1' ? h1 : null), querySelectorAll: () => [], addEventListener() {}, documentElement: { getAttribute: () => null, setAttribute() {} }, body: { appendChild() {}, classList: el.classList }, head: { appendChild() {} }, cookie: '' };
  const c = { console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, location: loc, addEventListener() {}, navigator: { userAgent: 'node' }, fetch: () => new Promise(() => {}), alert() {},
    localStorage: { getItem: (k) => (k === 'session' ? JSON.stringify({ role, name: 'A B', username: 'a', token: 't', loginTime: Date.now() }) : null), setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: doc };
  c.window = c; vm.createContext(c);
  require('./hxutil').load(c);
  try { vm.runInContext(read('js/flow-api.js'), c); } catch (e) {}
  vm.runInContext(AUTH, c); vm.runInContext(read('js/hx-tabs.js'), c); vm.runInContext(NAV + ';this.__N = LEDGER_NAV; this.__NAMES = LEDGER_NAMES;', c);
  return { run: (s) => vm.runInContext(s, c), c, h1, html: () => html, tryGuard: (g) => { gone = ''; try { const r = vm.runInContext(g, c); return !gone && r !== null && r !== false && r !== undefined; } catch (e) { return e.message; } } };
}
const W = world('admin');
const nav = W.run('ledgerPages("admin")').filter(p => p.group !== 'Me'), more = W.run('ledgerMore("admin")');
const inMenu = nav.map(p => p.href), inSearch = more.map(p => p.href);

sec('1 · the groups');
{
  const got = {};
  nav.forEach(p => { got[p.group] = got[p.group] ? got[p.group] + '|' + p.label : p.label; });
  eq('the groups and their links, as in the plan', got, {
    Home: 'Home', Calendar: 'Calendar', 'Clients for today': 'Clients for today',
    Sell: 'Purchase requests|Quotations|Sales orders|Website requests|Product finder',
    Buy: 'Purchase orders|Supplier list|Payment requests',
    Stock: 'Receiving|Shipments|Inventory and items',
    Clients: 'Client hub|Client tax and terms',
    Money: 'Invoices|AR aging|AP aging|Expenses|Payment register|Reports|General ledger|Payroll|Month check',
    Team: 'Daily reports|Daily time records|Team performance|Bulletin board|Marketing|Lead gen',
    Setup: 'Users|Order recording|Process guide'
  });
  eq('34 links, no page twice', [nav.length, new Set(inMenu).size], [34, 34]);
  ok('every group icon exists', W.c.__N.admin.every(s => new RegExp('\\n  ' + s[1] + ': ').test(NAV)));
  eq('no two groups share an icon', W.c.__N.admin.map(s => s[1]).filter((x, i, a) => a.indexOf(x) !== i), []);
}

sec('2 · nothing is lost: every page of the menus before is in the menu, a tab or the search');
{
  const before = ('accounting-summary admin-daily-report admin-import-quotation admin-login-log admin-reports admin-summary admin-targets admin-team admin-users admin all-daily-reports ap-aging-monthly balance-sheet bulletin calendar client-hub ' +
    'client-tracker clients-today collection-details flow-accounting flow-ap-aging flow-ar-aging flow-clients flow-collections flow-expenses flow-guide flow-home flow-inventory flow-invoices flow-ledger flow-lifecycle flow-other-payables ' +
    'flow-payment-requests flow-payments flow-pricing-request flow-purchase-orders flow-quotations flow-receiving flow-sales-orders flow-shipments flow-suppliers flow-travel hr-dtr item-book leadgen-home marketing-home month-check my-daily-report ' +
    'older-shipments order-recording payment-requests payroll-books product-finder profit-by-month purchase-request-tracker quotation-board quotation-status scan supplier-list team-performance website-requests').split(' ').map(x => x + '.html');
  eq('all ' + before.length + ' found', before.filter(h => inMenu.indexOf(h) < 0 && inSearch.indexOf(h) < 0), []);
  eq('the search repeats no page', inSearch.filter((h, i) => inMenu.indexOf(h) >= 0 || inSearch.indexOf(h) !== i), []);
  eq('the six old pages are not in the menu, and the search calls them old', more.filter(p => / \(old\)$/.test(p.label)).map(p => p.href).sort(), ['admin-daily-report.html', 'admin-reports.html', 'admin-summary.html', 'admin-targets.html', 'admin-team.html', 'all-daily-reports.html']);
  eq('every page exists', inMenu.concat(inSearch).filter(h => !fs.existsSync(D + h)), []);
}

sec('3 · the tabs');
{
  const strip = (p, r) => { const g = W.run('hxTabsFor(' + JSON.stringify(p) + ',' + JSON.stringify(r || 'admin') + ')'); return g ? g.label + ': ' + g.tabs.map(t => t[1]).join('|') : null; };
  const G = {
    'Purchase requests: Requests|Tracker': ['flow-pricing-request.html', 'purchase-request-tracker.html'],
    'Quotations: List|Board|Status': ['flow-quotations.html', 'quotation-board.html', 'quotation-status.html'],
    'Sales orders: Orders|Progress': ['flow-sales-orders.html', 'flow-lifecycle.html'],
    'Suppliers: Suppliers|Bank details': ['supplier-list.html', 'flow-suppliers.html'],
    'Payment requests: For purchase orders|From sales|Other payables': ['flow-payment-requests.html', 'payment-requests.html', 'flow-other-payables.html'],
    'AR aging: Owed to us|Collections': ['flow-ar-aging.html', 'flow-collections.html'],
    'Payables: Payables|By month': ['flow-ap-aging.html', 'ap-aging-monthly.html'],
    'Inventory and items: Stock|Item book': ['flow-inventory.html', 'item-book.html'],
    'Reports: By sales order|Profit and expenses|Balance sheet|Profit by month': ['flow-accounting.html', 'accounting-summary.html', 'balance-sheet.html', 'profit-by-month.html'],
    'Users: Users|Login log': ['admin-users.html', 'admin-login-log.html'],
    'Process guide: Guide|Overview': ['flow-guide.html', 'flow-home.html']
  };
  Object.keys(G).forEach(k => eq(k, G[k].map(p => strip(p)), G[k].map(() => k)));
  const tabs = [].concat(...Object.values(G));
  eq('the menu lights the group\'s first page on each tab', tabs.filter(p => inMenu.indexOf(W.run('hxTabsHome(' + JSON.stringify(p) + ', "admin", ' + JSON.stringify(inMenu) + ')')) < 0), []);
  ok('each tab page loads hx-tabs.js before ledger-nav.js', tabs.every(p => { const t = read(p), a = t.indexOf('js/hx-tabs.js'); return a > 0 && a < t.indexOf('js/ledger-nav.js'); }));
  eq('accounting still reads "Sales orders" and "Management view" there, with no Progress', strip('flow-sales-orders.html', 'accounting'), 'Sales orders: Sales orders|Management view');
  eq('no other role sees admin\'s new tabs', ['accounting', 'management', 'sales', 'leadgen', 'hr', 'director'].map(r => ['flow-pricing-request.html', 'purchase-request-tracker.html', 'supplier-list.html', 'flow-suppliers.html', 'admin-users.html', 'flow-guide.html', 'flow-home.html', 'flow-lifecycle.html'].filter(p => strip(p, r))), [[], [], [], [], [], []]);
  const shut = [...new Set(inMenu.concat(inSearch, tabs))].map(p => {
    let t = read(p);
    [...t.matchAll(/<script src="js\/([^"?]+)"/g)].map(m => m[1]).filter(j => !['theme.js', 'api.js', 'auth.js', 'flow-api.js', 'ledger-nav.js', 'hx-tabs.js'].includes(j)).forEach(j => { t += read('js/' + j); });
    const g = (t.replace(/\/\*[\s\S]*?\*\//g, '').match(/\b(require[A-Z][A-Za-z]*)\(\s*\)/) || [])[1];
    if (g) return [p, g, W.tryGuard(g + '()')];
    const m = t.match(/if \(!\[([^\]]+)\]\.includes\(s\.role\)\)/);   // payment-requests.js checks the role itself
    return [p, 'own check', !!m && /'admin'/.test(m[1])];
  }).filter(x => x[2] !== true);
  eq('every page of the menu, the tabs and the search opens for admin', shut, []);
}

sec('4 · the classic look has the same menu');
{
  W.run('renderNavbar("flow-ar-aging")');
  const links = [...W.html().matchAll(/<a href="([a-z0-9-]+\.html)" class="(active)?"[^>]*>(?:<svg[\s\S]*?<\/svg>)?\s*([^<]+)</g)].map(m => [m[1], m[3].trim(), !!m[2]]);
  eq('the same links in the same order', links.slice(0, 34).map(l => l[0] + '|' + l[1]), nav.map(p => p.href + '|' + p.label));
  eq('  then More (what only the search finds in the new look) and Account', links.slice(34).map(l => l[0]), ['scan', 'older-shipments', 'client-tracker', 'collection-details', 'admin-daily-report', 'all-daily-reports', 'admin-summary', 'admin-team', 'admin-reports', 'admin-targets', 'leave-request', 'my-payslips', 'email-setup', 'change-password'].map(x => x + '.html'));
  eq('  the page is marked, and its group', [links.filter(l => l[2]).map(l => l[0]), (W.html().match(/nav-dropdown-btn active">[\s\S]*?<\/svg>\s*([A-Z][a-z]+)/) || [])[1]], [['flow-ar-aging.html'], 'Money']);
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
  const off = [], own = { 'admin.html': 1, 'leadgen-home.html': 1 };   // the greeting is the heading there
  nav.forEach(p => {
    let t = read(p.href), title = (t.match(/<title>([^<]*)</) || [])[1], h1 = (t.replace(/\n/g, ' ').match(/<h1[^>]*>\s*([^<]*?)\s*</) || [])[1];
    if ((W.c.__NAMES.admin || {})[p.href]) { const w = world('admin', p.href); w.run('ledgerPageName("admin")'); title = w.c.document.title; h1 = w.h1.textContent; }
    if (p.href !== 'admin.html' && title !== p.label) off.push([p.href, p.label, title]);
    if (!own[p.href] && h1 !== p.label) off.push([p.href, p.label, 'h1: ' + h1]);
  });
  eq('all 34', off, []);
  const w = world('accounting', 'flow-clients.html'); w.run('ledgerPageName("accounting")');
  ok('admin\'s own words change no other role\'s page', w.c.document.title === '' && w.h1.textContent === '');
}

sec('6 · one-time tools behind Tools, Delete behind More');
{
  const T = { 'flow-ar-aging.html': ['Import legacy collections'], 'flow-expenses.html': ['Import legacy expenses', 'Fold legacy expenses into operating'], 'flow-invoices.html': ['Pre-VAT receivables'], 'flow-lifecycle.html': ['Setup and backfill'],
    'flow-pricing-request.html': ['Resync numbering'], 'flow-quotations.html': ['Estimate missing send dates', 'Warranty of each brand'], 'flow-sales-orders.html': ['Import legacy sales orders'] };
  Object.keys(T).forEach(p => { const t = read(p); eq(p + ': one Tools button holds ' + T[p].join(' and '), [[...t.matchAll(/data-tool="([^"]+)"/g)].map(m => m[1]), (t.match(/ data-tools /g) || []).length, (t.match(/js\/hx-tools\.js/g) || []).length], [T[p], 1, 1]); });
  const css = read('css/flow.css');
  ok('only admin\'s Apple look folds them; every other role sees them as before', /\.hx-tools,\[data-more-item\]\{display:none\}/.test(css) && /html\[data-look="apple"\]\[data-role="admin"\] \[data-tool\]:not\(\.tool-open\)\{display:none!important\}/.test(css) && (css.match(/\[data-tool\]/g) || []).length === 1);
  ok('Import is a button on Quotations, for admin alone', /id="qImportLink" href="admin-import-quotation\.html" style="display:none;"/.test(read('flow-quotations.html')) && /if \(im && qAdmin\) im\.style\.display = ''/.test(read('js/flow-quotations.js')));
  const U = read('js/admin-users.js');
  ok('Users: Delete is behind More, never for an admin, and still asks', /u\.role !== 'admin' \? '<button type="button" class="btn btn-sm btn-secondary" data-more/.test(U) && /data-more-item data-danger onclick="deleteUser\(/.test(U) && /hxConfirm\('Delete user/.test(U));

  /* the real hx-tools.js on a small page */
  const on = {}, mk = (tag, a, txt) => {
    const e = { tagName: tag, attrs: a || {}, style: {}, hidden: false, textContent: txt || '', cls: new Set(), kids: [], clicks: 0, parentNode: null, focus() { doc.activeElement = e; }, click() { e.clicks++; if (e.on) e.on(); }, addEventListener(k, f) { if (k === 'click') e.on = f; },
      hasAttribute: (k) => k in e.attrs, getAttribute: (k) => (k in e.attrs ? e.attrs[k] : null), setAttribute(k, v) { e.attrs[k] = v; }, getBoundingClientRect: () => ({ bottom: 40, right: 300 }), offsetWidth: 180, scrollIntoView() { e.seen = 1; },
      appendChild(x) { x.parentNode = e; e.kids.push(x); }, removeChild(x) { e.kids = e.kids.filter(k => k !== x); }, contains: (x) => x === e || e.kids.indexOf(x) >= 0, closest: (q) => ((q.indexOf('data-tools') >= 0 && 'data-tools' in e.attrs) || (q.indexOf('[data-more]') >= 0 && 'data-more' in e.attrs) ? e : null),
      querySelector: (q) => e.querySelectorAll(q)[0] || null, querySelectorAll: (q) => (q === 'button' ? e.kids.filter(k => k.tagName === 'BUTTON') : q === '[data-more-item]' ? e.kids.filter(k => 'data-more-item' in k.attrs) : []) };
    e.classList = { contains: (c) => e.cls.has(c), toggle: (c, v) => (v ? e.cls.add(c) : e.cls.delete(c)) };
    return e;
  };
  const link = mk('A', { 'data-tool': 'Import' }), shut = mk('BUTTON', { 'data-tool': 'Not for you' }), card = mk('DIV', { 'data-tool': 'Pre-VAT' }), btn = mk('BUTTON', { 'data-tools': '' }, 'Tools'), body = mk('BODY');
  shut.style.display = 'none';
  const doc = { activeElement: null, body, createElement: (t) => mk(t.toUpperCase()), querySelectorAll: () => [link, shut, card], addEventListener: (k, f) => { on[k] = f; } };
  const c = { document: doc, window: { scrollX: 0, scrollY: 0, matchMedia: () => ({ matches: true }) }, Array, Math };
  vm.createContext(c); vm.runInContext(read('js/hx-tools.js'), c);
  const press = (t) => on.click({ target: t }), menu = () => body.kids[0];
  press(btn);
  eq('the menu lists the tools the page switched on', menu().kids.map(k => k.textContent), ['Import', 'Pre-VAT']);
  ok('  says it is open, and the first line has the focus', btn.attrs['aria-expanded'] === 'true' && doc.activeElement === menu().kids[0]);
  menu().kids[0].on();
  ok('  a line presses the page\'s own button and closes the menu', link.clicks === 1 && !menu() && btn.attrs['aria-expanded'] === 'false');
  press(btn); menu().kids[1].on();
  ok('  a card opens in its place', card.cls.has('tool-open') && card.seen === 1 && card.clicks === 0);
  press(btn); eq('  and the same line closes it', menu().kids[1].textContent, 'Close Pre-VAT'); menu().kids[1].on(); ok('  closed', !card.cls.has('tool-open'));
  press(btn); press(btn); ok('  the button again closes the menu', !menu());
  press(btn); on.keydown({ key: 'Escape', stopPropagation() {} }); ok('  Escape closes it and gives the focus back', !menu() && doc.activeElement === btn);
  press(btn); on.keydown({ key: 'ArrowDown', preventDefault() {} }); ok('  the arrow keys move', doc.activeElement === menu().kids[1]);
  press(body); ok('  a press outside closes it', !menu());
}

sec('7 · the client\'s card, the phone, the strip');
{
  ok('History shows in admin\'s card', /CH\.role === 'director' \|\| CH\.role === 'admin'/.test(read('js/client-hub.js')));
  const P = read('js/apple-phone.js');
  ok('the phone bar: Home, Sell, Buy, Stock, More; the Scanner under +', /admin: \[\['Sell'\], \['Buy'\], \['Stock'\]\]/.test(P) && /admin: \[\['flow-purchase-orders[^\n]*\['scan\.html', 'Scan an item', 'box'\]/.test(P));
  ok('the strip of flow pages is gone in the Apple look (tests/flow/flow-nav-strip.js)', /\['director', 'admin'\]\.indexOf\(JSON\.parse/.test(read('js/flow-api.js')));
}
console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
