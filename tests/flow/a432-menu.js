/* A432 (20 Dec 2026, review 4.5–4.8 and 5.10) — the regrouped menus, the pages joined as tabs, the reports' source and
   period lines, the order sheet linked from every list, and the supplier chosen from its list.

   Run: node tests/flow/a432-menu.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = f => fs.readFileSync(D + f, 'utf8');
let N = 0, FAIL = 0;
const ok = (name, cond, extra) => { N++; if (!cond) FAIL++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + JSON.stringify(extra).slice(0, 500))); };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');

const API = read('js/api.js'), AUTH = read('js/auth.js'), FAPI = read('js/flow-api.js'), NAV = read('js/ledger-nav.js'), TABS = read('js/hx-tabs.js');
function navCtx() {
  const c = { console, Object, Array, String, JSON, localStorage: { getItem: () => null }, location: { pathname: '/x.html' }, document: { readyState: 'complete', querySelector: () => null, getElementById: () => null } };
  c.window = c; vm.createContext(c);
  vm.runInContext(API, c); vm.runInContext(TABS, c); vm.runInContext(NAV + ';this.__N = LEDGER_NAV;', c);
  return c;
}
const C = navCtx();
const pagesOf = role => C.__N[role].reduce((a, s) => a.concat(typeof s[2] === 'string' ? [s[2]] : s[2].map(x => x[0])), []);

/* the same guard check as tests/flow/ledger-contract.js: does the page's own require* let this role in? */
function guardAdmits(page, role) {
  const src = read(page), js = [...src.matchAll(/<script src="js\/([^"]+)"/g)].map(m => m[1]).filter(j => !['theme.js', 'api.js', 'auth.js', 'flow-api.js', 'ledger-nav.js', 'hx-tabs.js'].includes(j));
  let text = src; js.forEach(j => { try { text += read('js/' + j); } catch (e) {} });
  const g = (text.match(/\b(require[A-Z][A-Za-z]*|requireAuth)\(\s*\)/) || [])[1];
  if (!g) {   // payment-requests.js checks the role itself
    const m = text.match(/if \(!\[([^\]]+)\]\.includes\(s\.role\)\)/);
    return !!m && m[1].split(',').map(x => x.trim().replace(/'/g, '')).includes(role);
  }
  const session = { name: 'T', role, username: 'u', loginTime: Date.now() }, loc = { href: 'x', pathname: '/x.html', search: '' };
  const ctx = { console: { log() {}, warn() {}, error() {} }, Date, JSON, Math, Object, Array, String, Number, Promise, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0,
    localStorage: { getItem: (k) => (k === 'session' ? JSON.stringify(session) : null), setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: loc, alert() {}, navigator: { userAgent: 'node' }, fetch: () => new Promise(() => {}),
    document: { getElementById: () => null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }), head: { appendChild() {} }, body: { appendChild() {} } } };
  ctx.window = ctx; vm.createContext(ctx);
  try { vm.runInContext(FAPI, ctx); } catch (e) {}
  vm.runInContext(AUTH, ctx);
  const r = vm.runInContext(g + '()', ctx);
  return loc.href === 'x' && r !== null && r !== false && r !== undefined;
}

sec('1 · the menus of accounting, admin and management (review 4.5)');
{
  const names = role => C.__N[role].map(s => s[0]);
  eq('accounting reads Sell, Buy, Stock, Collect, then Books, Team, Setup', names('accounting'), ['Home', 'Sell', 'Buy', 'Stock', 'Collect', 'Books', 'Team', 'Setup']);
  eq('admin the same, then System (A434: the Calendar after Home)', names('admin'), ['Home', 'Calendar', 'Clients for today', 'Sell', 'Buy', 'Stock', 'Collect', 'Books', 'Team', 'Setup', 'System']);
  eq('management keeps Approvals first (its main job), then the same order', names('management'), ['Home', 'Calendar', 'Clients for today', 'Approvals', 'Sell', 'Buy', 'Stock', 'Collect', 'Books', 'Team', 'Setup']);
  const sect = (role, name) => (C.__N[role].find(s => s[0] === name) || [])[2] || [];
  eq('  accounting Buy follows the work: PO, payment request, its slip, AP, payment, other payables', sect('accounting', 'Buy').map(x => x[0]),
     ['flow-purchase-orders.html', 'flow-payment-requests.html', 'accounting-billing.html', 'flow-ap-aging.html', 'flow-payments.html', 'flow-other-payables.html']);
  eq('  accounting Collect: invoice, AR, collection, collection details', sect('accounting', 'Collect').map(x => x[0]), ['flow-invoices.html', 'flow-ar-aging.html', 'flow-collections.html', 'collection-details.html']);
  ['admin', 'accounting', 'management'].forEach(r => eq('  ' + r + ' Books: Reports, General ledger, Expenses, Payroll', sect(r, 'Books').map(x => x[1]), ['Reports', 'General ledger', 'Expenses', 'Payroll']));
  ok('  Billing is "Payment slips and vouchers", in the menu and on its page', /\['accounting-billing\.html', 'Payment slips and vouchers'\]/.test(NAV) &&
     /<title>Payment slips and vouchers — Accounting<\/title>/.test(read('accounting-billing.html')) && /<h1>Payment slips and vouchers<\/h1>/.test(read('accounting-billing.html')));
  ok('  Month check and Order recording sit in Setup (they are not collection steps)', ['admin', 'accounting', 'management'].every(r =>
     sect(r, 'Setup').some(x => x[0] === 'month-check.html') && sect(r, 'Setup').some(x => x[0] === 'order-recording.html') && !sect(r, 'Collect').some(x => x[0] === 'month-check.html')));
  ok('  each page is in a menu once', ['admin', 'accounting', 'management'].every(r => { const p = pagesOf(r); return p.length === new Set(p).size; }));
  ok('Books (the switched-off engine) is in no menu, either look', !/'books\.html'/.test(NAV) && !/href="books\.html"/.test(AUTH));
  ok('  the director has his own groups since A445 (tests/flow/a445-director-menu.js), without Books', C.__N.director.map(s => s[0]).join('|') === 'Home|Calendar|Clients for today|Payroll|Clients|Sales|Money|Reports|Team|Tools');
  ok('order recording admits the three roles', ['admin', 'accounting', 'management'].every(r => guardAdmits('order-recording.html', r)));
}

sec('2 · pages of one job as tabs (review 4.6, js/hx-tabs.js)');
{
  const OLD = {   // the joined pages each role had in its menu before A432 (f7af316)
    admin: ['flow-sales-orders.html', 'flow-payment-requests.html', 'payment-requests.html', 'flow-ap-aging.html', 'ap-aging-monthly.html', 'flow-accounting.html', 'accounting-summary.html', 'balance-sheet.html', 'flow-inventory.html', 'item-book.html', 'my-daily-report.html', 'admin-daily-report.html', 'all-daily-reports.html'],
    accounting: ['flow-sales-orders.html', 'management-sales-orders.html', 'flow-payment-requests.html', 'payment-requests.html', 'flow-ap-aging.html', 'ap-aging-monthly.html', 'flow-accounting.html', 'accounting-summary.html', 'financial-reports.html', 'balance-sheet.html', 'flow-inventory.html', 'item-book.html', 'my-daily-report.html', 'accounting-daily-report.html', 'all-daily-reports.html'],
    management: ['flow-sales-orders.html', 'management-sales-orders.html', 'flow-payment-requests.html', 'flow-ap-aging.html', 'ap-aging-monthly.html', 'flow-accounting.html', 'accounting-summary.html', 'balance-sheet.html', 'flow-inventory.html', 'item-book.html', 'all-daily-reports.html', 'team-daily-reports.html']
  };
  const all = [].concat(...vm.runInContext("HX_TABS", C).map(g => g.tabs.map(t => t[0])));
  ok('eight groups (A445: the director\'s two), ' + all.length + ' pages, each in one group', vm.runInContext("HX_TABS", C).length === 8 && all.length === new Set(all).size && all.length === 25);
  const shut = [], notOld = [], unreachable = [];
  ['admin', 'accounting', 'management'].forEach(r => vm.runInContext("HX_TABS", C).forEach(g => g.tabs.forEach(t => {
    if (t[2].indexOf(r) < 0) return;
    if (!guardAdmits(t[0], r)) shut.push(r + ': ' + t[0]);
    if (OLD[r].indexOf(t[0]) < 0 && !(r === 'admin' && t[0] === 'profit-by-month.html')) notOld.push(r + ': ' + t[0]);
    const strip = vm.runInContext('hxTabsFor(' + JSON.stringify(t[0]) + ',' + JSON.stringify(r) + ')', C);
    if (strip && !strip.tabs.some(x => pagesOf(r).indexOf(x[0]) >= 0)) unreachable.push(r + ': ' + t[0]);
  })));
  eq('every tab a role sees is a page its guard lets in', shut, []);
  eq('  and was in that role\'s menu before (nobody is shown a new page; Profit by month was a section of admin\'s home until A449)', notOld, []);
  eq('  and its strip holds a page that IS in the menu (one click away)', unreachable, []);
  ok('  every page a role had before is still in its menu or its tabs', ['admin', 'accounting', 'management'].every(r => OLD[r].every(p => pagesOf(r).indexOf(p) >= 0 ||
     !!vm.runInContext('hxTabsFor(' + JSON.stringify(p) + ',' + JSON.stringify(r) + ')', C))));
  ok('no strip for sales or HR, and none with one tab left', ['sales', 'hr'].every(r => all.every(p => vm.runInContext('hxTabsFor(' + JSON.stringify(p) + ',' + JSON.stringify(r) + ')', C) === null)) &&
     vm.runInContext("hxTabsFor('payment-requests.html','management')", C) === null);
  eq('  management on the payment requests page: no strip (it never had the sales list)', vm.runInContext("hxTabsFor('flow-payment-requests.html','management')", C), null);
  const h = vm.runInContext("hxTabsHtml('ap-aging-monthly.html','accounting')", C);
  ok('the strip: a labelled nav, the current tab marked, plain links (old addresses keep working)', /^<nav class="hx-tabs no-print" aria-label="Payables"><a class="hx-tab" href="flow-ap-aging\.html">Payables<\/a><a class="hx-tab" href="ap-aging-monthly\.html" aria-current="page">By month<\/a><\/nav>$/.test(h), h);
  eq('  the side menu lights up the group\'s entry on a page with none of its own', vm.runInContext("hxTabsHome('ap-aging-monthly.html','accounting',['flow-ap-aging.html'])", C), 'flow-ap-aging.html');
  ok('  ledger-nav.js asks it (both looks)', (NAV.match(/here = _lgHere\(role\)/g) || []).length === 2 && /hxTabsHome\(here, role, menu\)/.test(NAV));
  const missing = all.filter(p => !/<script src="js\/auth\.js"><\/script>\s*<script src="js\/hx-tabs\.js"><\/script>[^\n]*\s*<script src="js\/ledger-nav\.js"><\/script>/.test(read(p)));
  eq('the 25 pages load it between auth.js and ledger-nav.js', missing, []);
  ok('  the strip is drawn first in the page\'s main area, not printed, and answers the press', /main\.insertAdjacentHTML\('afterbegin', html\)/.test(TABS) && /@media print\{\.hx-tabs\{display:none\}\}/.test(TABS) &&
     /a\.hx-tab:active\{transform:scale\(\.97\)\}/.test(TABS) && /prefers-reduced-motion: reduce/.test(TABS));
  ok('  it escapes through api.js', /const esc = hxEsc;/.test(TABS));
}

sec('3 · the ledger and the reports say what they are (review 4.6.5, 5.10)');
{
  ok('the General ledger says it is the official one', /The official ledger: double-entry journal entries/.test(read('flow-ledger.html')) && /id="glCover"/.test(read('flow-ledger.html')));
  const c = { flowDate: d => String(d).slice(0, 10), glSession: { role: 'accounting' }, el: { innerHTML: '' } };
  c.document = { getElementById: () => c.el };
  vm.createContext(c);
  const SRC = read('js/flow-ledger.js');
  vm.runInContext(SRC.slice(SRC.indexOf('function glCoverage'), SRC.indexOf('function renderJournal')).replace(/^/, 'var glJournal = [{date:"2026-12-17",entryNo:"JE-2"},{date:"2026-06-18",entryNo:"JE-1"},{date:"2026-06-18",entryNo:"JE-1"}];\n'), c);
  vm.runInContext('glCoverage()', c);
  ok('  and the period its lines cover, worked out from them', /^Covers 2026-06-18 to 2026-12-17 · 3 lines in 2 entries\. Anything dated before 2026-06-18 is migrated history and is not in this ledger\. The Books engine is switched off and not used\.$/.test(c.el.innerHTML), c.el.innerHTML);
  ok('the Books page says it is not the official ledger and points to it', /<strong>Not the official ledger\.<\/strong> The official one is the <a href="flow-ledger\.html">General ledger<\/a>/.test(read('books.html')));
  const srcs = { 'accounting-summary.html': 'id="asSrc"', 'balance-sheet.html': '<b>Source</b> a snapshot of today', 'financial-reports.html': '<b>Source</b> the invoices (by invoice date)', 'flow-accounting.html': 'id="accSrc"' };
  eq('every report tab has its Source line', Object.keys(srcs).filter(p => read(p).indexOf(srcs[p]) < 0), []);
  const AS = read('js/accounting-summary.js');
  ok('  the summary names its period and that the general ledger only starts in June 2026', /'<b>Source<\/b> the portal\\'s own records dated in ' \+ _e\(monthLabel \+ y\)/.test(AS) && /Not the general ledger, which only holds what the portal posted from June 2026/.test(AS));
  ok('accounting summary: the detail tables start folded, opened ones stay open through a period change', /const open = asOpen\.has\(title\);/.test(AS) && /class="as-sect\$\{open \? '' : ' collapsed'\}"/.test(AS) && /const asOpen = new Set\(\);/.test(AS));
  ok('  the section titles answer the keyboard', (AS.match(/role="button" tabindex="0"/g) || []).length === 3 && /function asKey\(ev, el\) \{ if \(ev\.key === 'Enter' \|\| ev\.key === ' '\)/.test(AS));
  ok('  and paper shows them all', /@media print \{ \.report-body \.as-sect\.collapsed \.as-sect-body \{ display: block; \}/.test(read('css/flow.css')));
  const FA = read('js/flow-accounting.js'), FAH = read('flow-accounting.html');
  ok('by sales order: a year and month (this year first), 25 a page', /<select id="accYear" onchange="accPeriodChange\(\)"/.test(FAH) && /<select id="accMonth"/.test(FAH) && /hxPage\('accSO', models, 'render'\)/.test(FA) &&
     /<script src="js\/hx-list\.js"><\/script>\s*<script src="js\/flow-accounting\.js">/.test(FAH));
  const fc = { flowDate: d => String(d).slice(0, 10), document: { getElementById: id => ({ accYear: { value: '2026' }, accMonth: { value: '' } })[id] } };
  vm.createContext(fc);
  vm.runInContext(FA.slice(FA.indexOf('function accInPeriod'), FA.indexOf('function accPeriodChange')), fc);
  ok('  the period follows the order\'s date', fc.accInPeriod({ so: { date: '2026-03-02' } }) === true && fc.accInPeriod({ so: { date: '2025-12-30' } }) === false);
  ok('  the figures above follow the period, not the search', /document\.getElementById\('kpiSales'\)\.textContent = flowMoney\(inPeriod\.reduce/.test(FA));
}

sec('4 · the order sheet from every list (review 4.7)');
{
  const c = { localStorage: { getItem: () => JSON.stringify({ role: 'accounting' }) }, encodeURIComponent, JSON, String };
  vm.createContext(c);
  vm.runInContext('function flowEsc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");}\n' +
    FAPI.slice(FAPI.indexOf('function flowSoHref'), FAPI.indexOf('function flowOrderLink')), c);
  eq('a sales order number opens its sheet on Sales Orders', c.flowSoLink('SO-2026-501'),
     '<a class="so-link" href="flow-sales-orders.html?so=SO-2026-501" onclick="event.stopPropagation()" title="Open the order sheet of SO-2026-501">SO-2026-501</a>');
  ok('  blank and N/A stay text; the number is escaped and encoded', c.flowSoLink('') === '—' && c.flowSoLink('N/A') === 'N/A' && /href="flow-sales-orders\.html\?so=A%26B"/.test(c.flowSoLink('A&B')) && />A&amp;B<\/a>$/.test(c.flowSoLink('A&B')));
  c.localStorage.getItem = () => JSON.stringify({ role: 'director' });
  ok('  the director reads it on Order recording', /href="order-recording\.html\?so=SO-1"/.test(c.flowSoLink('SO-1')));
  const uses = { 'js/flow-purchase-orders.js': 'const soCell = p => p.soNo ? flowSoLink(p.soNo)', 'js/flow-shipments.js': '<td>${flowSoLink(s.soNo)}',
    'js/flow-invoices.js': "{ h: 'SO', v: v => flowSoLink(v.soNo)", 'js/flow-ar-aging.js': "['Sales order', flowSoLink(r.soNo)]",
    'js/flow-collections.js': "['Sales order', flowSoLink(a.soNo)]", 'js/flow-lifecycle.js': '<span class="so-no">${flowSoLink(m.soNo)}</span>',
    'js/flow-payment-requests.js': "['Sales order', flowSoLink(r.soNo)]" };
  eq('the lists link it: POs, shipments, invoices, AR, collections, lifecycle, payment requests', Object.keys(uses).filter(f => read(f).indexOf(uses[f]) < 0), []);
  ok('  Sales Orders opens the order\'s window from ?so= once the list is in', /await loadSOs\(\);\s*\/\*[^*]*\*\/\s*flowOrderLink\(so => \{ if \(!soList\.some\(x => String\(x\.soNo\) === so\)\) return 'Sales order ' \+ so \+ ' is not on this list\.'; soViewItems\(so\); return ''; \}, 'formMsg'\);/.test(read('js/flow-sales-orders.js')));
  const O = read('js/flow-o2c-orders.js'), CSS = read('css/flow.css');
  ok('no sideways scroll: every table of the sheet stacks, label beside figure, when the sheet is narrow', (O.match(/<table class="flow-table o2c-stack">/g) || []).length === 4 &&
     /data-l="Pesos paid"/.test(O) && /data-l="Cost"/.test(O) && /#o2cSheet \{ container-type: inline-size; \}\n@container \(max-width: 760px\) \{/.test(CSS));
}

sec('5 · choose, do not type (review 4.7, 4.8.1)');
{
  const PO = read('js/flow-purchase-orders.js');
  const asked = [];
  const c = { String, flowConfirm: async (m, o) => { asked.push(o.title); return c.answer; }, postFlow: async (a, p) => { c.posted = [a, p]; return { success: true }; }, answer: true };
  vm.createContext(c);
  vm.runInContext(PO.slice(PO.indexOf('let poSupMaster = null;'), PO.indexOf('async function savePO()')).replace('let poSupMaster', 'var poSupMaster').replace('let poEditSupplier', 'var poEditSupplier'), c);
  (async () => {
    c.poSupMaster = null;
    const a = await c.poSupplierFromList('Anything Co', false);
    c.poSupMaster = ['Atlas Copco Phils., Inc.', 'Bayside Supply'];
    const nb = asked.length, b = await c.poSupplierFromList('atlas copco phils inc', false), bAsked = asked.length - nb;
    const n0 = asked.length;
    c.answer = false; const d = await c.poSupplierFromList('New Trader', false);
    c.answer = true; const e = await c.poSupplierFromList('New Trader', false);
    c.poEditSupplier = 'Old Name Typed'; const n1 = asked.length; const f = await c.poSupplierFromList('Old Name Typed', true);
    ok('PO supplier: the list could not be read, so nothing is asked (as before)', a === 'Anything Co');
    ok('  the list\'s own spelling wins over capitals, spaces, dots and commas', b === 'Atlas Copco Phils., Inc.' && bAsked === 0);
    ok('  a name not on the list: "Pick from the list" saves nothing', d === null && asked[n0] === 'Supplier not on the list');
    ok('  "Add and save" puts it on the Suppliers list first', e === 'New Trader' && c.posted[0] === 'saveSupplier' && c.posted[1].supplier === 'New Trader' && c.poSupMaster.indexOf('New Trader') >= 0);
    ok('  an edit that keeps the PO\'s supplier is never asked', f === 'Old Name Typed' && asked.length === n1);
    ok('  savePO asks before saving, and a "Pick from the list" stops it', /const picked = await poSupplierFromList\(supplier, !!editingNo\);[\s\S]{0,120}if \(picked === null\) \{ flowMsg\('formMsg', 'Not saved\. Pick the supplier from the list\.', false\)/.test(PO));
    ok('  the box says to pick', /placeholder="Pick a supplier from the list"/.test(read('flow-purchase-orders.html')));
    const SO = read('js/flow-sales-orders.js');
    ok('sales order lines typed by hand say so quietly (no question, nothing refused; hire lines never)', /function soLineMark\(input\)/.test(SO) && /onblur="soLineMark\(this\)"/.test(SO) &&
       /!tr\.dataset\.itemId && !tr\.dataset\.chargeKind/.test(SO) && !/soLineMark[\s\S]{0,900}flowConfirm/.test(SO.slice(SO.indexOf('function soLineMark'), SO.indexOf('function soLineMark') + 900)));
    sec('6 · known fields, the page position, no early loss (review 4.8.2, 4.8.4, 4.8.5)');
    ok('PO PDF: the vendor\'s address and TIN from the Suppliers list, its contact/email/terms remembered per supplier', /VendorAddress: sup\.address \|\| ds\.VendorAddress, VendorTin: sup\.tin \|\| ds\.VendorTin/.test(PO) &&
       /flowSaveDefaults\('po', \{ DateNeeded: doc\.dateNeeded, InvoiceContact: doc\.invoiceContact, InvoiceEmail: doc\.invoiceEmail \}\)/.test(PO) &&
       /flowSaveDefaults\(poPdfSupKey\(pdfPO\.supplier\), \{ VendorAddress/.test(PO));
    {
      const pc = { String };
      vm.createContext(pc);
      vm.runInContext(PO.slice(PO.indexOf('let poSupRows = {};'), PO.indexOf('function poSupFold')) + PO.slice(PO.indexOf('function poSupFold'), PO.indexOf('\n', PO.indexOf('function poSupFold'))), pc);
      ok('  one key per supplier, whatever its spelling', pc.poPdfSupKey('Atlas Copco Phils., Inc.') === pc.poPdfSupKey(' atlas  copco phils inc') && pc.poPdfSupKey('A') !== pc.poPdfSupKey('B'));
    }
    const SCE = read('js/so-cost-editor.js'), LL = read('js/flow-lifecycle.js'), OR = read('js/order-recording.js');
    {
      const g = { style: {}, textContent: '' }, els = { sceCogsType: { value: 'local' }, sceTotalCogs: {}, sceGross: g };
      const sc = { document: { getElementById: id => els[id], querySelectorAll: () => [] }, flowMoney: v => 'P' + v.toFixed(2), _sceRenderBank() {}, vals: {} };
      sc._sceVal = id => sc.vals[id] || 0;
      vm.createContext(sc);
      vm.runInContext(SCE.slice(SCE.indexOf('function _sceRecalc'), SCE.indexOf('async function _sceSave')), sc);
      sc.vals = { sce_deliveryToClient: 300 }; sc._sceRecalc();
      const early = [g.textContent, g.style.color];
      sc.vals = { sce_deliveryToClient: 300, sceSales: 200 }; sc._sceRecalc();
      const loss = [g.textContent, g.style.color];
      eq('the cost sheet: a delivery cost and no sales yet reads "not invoiced yet", not a red loss', early, ['not invoiced yet', 'var(--hx-ink-3)']);
      eq('  a real loss after the invoice is still red', loss, ['P-100.00', 'var(--hx-red)']);
    }
    ok('  the lifecycle summary says it too while the order has no invoice', /m\.invs\.length \? flowMoney\(m\.grossProfit, 'PHP'\) : '<span style="color:var\(--hx-ink-3\);">not invoiced yet<\/span>'/.test(LL));
    ok('Order recording: a move redraws the sheet at its height and puts the page back where it was', /host\.style\.minHeight = stay && !host\.hidden \? host\.offsetHeight \+ 'px' : '';/.test(OR) && /if \(stay\) window\.scrollTo\(0, y\);/.test(OR) &&
       /role="combobox"/.test(OR));
    console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : 'all ' + N + ' passed'));
    process.exit(FAIL ? 1 : 0);
  })().catch(e => { console.log('  FAIL ' + e.stack); process.exit(1); });
}
