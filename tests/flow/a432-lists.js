/* A432 — 4.1, the shared list. Every list page named in the review, booted with 40 records:
 *
 *   1. no more than 25 records on screen on the first load ("1 to 25 of 40"), the rest one page away;
 *   2. no row holds an input, a select or a textarea (editing happens in the record's window);
 *   3. each page loads js/hx-list.js before its own script;
 *   4. the kit itself: 25 a page, the pager's words, the remembered filter, a link's filter winning once;
 *   5. the sales lists organizer: 25 rows, then "Show 25 more".
 *
 * Run: node tests/flow/a432-lists.js
 */
const fs = require('fs');
const vm = require('vm');
const { page, D } = require('./pageload');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(typeof e === 'string' ? e : JSON.stringify(e)).slice(0, 700))); } };
const sec = (t) => console.log('\n' + t);
const tick = async (n) => { for (let i = 0; i < (n || 8); i++) await new Promise(r => setImmediate(r)); };

/* 40 records dated this month (the lists open on this month or on the open ones), every number field filled with an id
   R0001…R0040, so whatever a page calls its key, the ids on screen can be counted. */
const MONTH = new Date().toISOString().slice(0, 7);
const ID = (i) => 'R' + String(i + 1).padStart(4, '0');
function rows(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = ID(i), day = MONTH + '-' + String(1 + (i % 9)).padStart(2, '0');
    out.push({ rowIndex: i + 2, invNo: id, arNo: id, apNo: id, poNo: id, prNo: id, mrNo: id, soNo: id, shipmentId: id, collectionNo: id, colNo: id,
      expenseNo: id, opNo: id, itemNo: id, itemId: id, quotationNo: id, customer: 'Client ' + id, supplier: 'Supplier ' + id, payee: 'Supplier ' + id,
      contactPerson: 'Ana', description: 'Thing ' + id, date: day, dueDate: day, createdAt: day, status: 'Open', type: 'Stock', balance: 2,
      amount: 100, amountPHP: 100, total: 100, totalSales: 100, totalDue: 112, outstanding: 100, collectedPHP: 0, paidPHP: 0, currency: 'PHP',
      category: 'Other', items: [], progress: { done: 1, total: 13 } });
  }
  return out;
}
const R = rows(40);
const DATA = { getInvoices: R, getARAging: R, getAPAging: R, getCollections: R, getPaymentRequests: R, getOtherPayables: R, getExpenses: R,
  getPurchaseOrders: R, getReceiving: R, getSalesOrders: R, getShipments: R, getInventory: R, getClients: R, getSOCostDetails: [],
  getDispatchSummary: {}, getFlowSettings: {}, getSuppliers: [], getQuotations: [], getItemTracking: {}, getFieldCollectionNotices: { items: [], recent: [] } };
process.on('unhandledRejection', (e) => { console.log('  (a page threw after its list was drawn: ' + String(e && e.message || e).slice(0, 120) + ')'); });

const PRELUDE = `var __boots = []; document.addEventListener = function (e, f) { if (e === 'DOMContentLoaded') { __boots.push(f); __boot = async function () { for (const g of __boots) await g(); }; } };
  window.addEventListener = function () {}; window.removeEventListener = function () {};
  document.head = { appendChild() {}, querySelector: () => null }; document.documentElement = { classList: { add() {}, remove() {}, contains: () => false }, style: {} };
  document.body.classList = { add() {}, remove() {}, contains: () => false, toggle() {} }; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.scrollTo = function () {}; window.requestAnimationFrame = (f) => f(); hxRaf = (f) => f; flowFitScroll = function () {};
  flowLastKnown = () => null; flowStale = function () {}; flowKeepFresh = function () {};`;
const idsIn = (html) => new Set((String(html).match(/R00\d\d/g) || []));
function bodies(html) { return (String(html).match(/<tbody>[\s\S]*?<\/tbody>/g) || []).filter(b => /R00\d\d/.test(b)); }

const PAGES = [
  // [label, html, the element the list draws into, role]
  ['invoices', 'flow-invoices.html', 'listContainer', 'accounting'],
  ['AR aging', 'flow-ar-aging.html', null, 'accounting'],
  ['AP aging', 'flow-ap-aging.html', null, 'accounting'],
  ['collections', 'flow-collections.html', null, 'accounting'],
  ['payment requests', 'flow-payment-requests.html', null, 'accounting'],
  ['other payables', 'flow-other-payables.html', null, 'accounting'],
  ['expenses', 'flow-expenses.html', null, 'accounting'],
  ['purchase orders', 'flow-purchase-orders.html', 'listContainer', 'admin'],
  ['receiving', 'flow-receiving.html', 'listContainer', 'admin'],
  ['sales orders', 'flow-sales-orders.html', 'listContainer', 'admin'],
  ['shipments', 'flow-shipments.html', 'shList', 'admin'],
  ['stock', 'flow-inventory.html', 'container', 'admin'],
  ['clients', 'flow-clients.html', 'container', 'admin'],
];
const scriptsOf = (html) => (fs.readFileSync(D + html, 'utf8').match(/<script src="js\/[^"]+"><\/script>/g) || [])
  .map(t => t.match(/src="([^"]+)"/)[1]).filter(s => !/\/(theme|api|auth|flow-api)\.js$/.test(s));

(async () => {
  sec('1–3 · each list page with 40 records');
  for (const [label, html, box, role] of PAGES) {
    const scripts = scriptsOf(html);
    ok(label + ': loads js/hx-list.js before its own script', scripts.indexOf('js/hx-list.js') >= 0 &&
       scripts.indexOf('js/hx-list.js') < scripts.length - 1, scripts);
    let p;
    try {
      p = page(scripts, html, { username: 'u1', name: 'Ana Cruz', role }, { data: DATA, prelude: PRELUDE, withAuth: true });
      Object.keys(p.els).forEach(k => { if (!p.els[k].options.length) p.els[k].options = [{ outerHTML: '<option value="">All</option>', value: '' }]; });   // a select's first option
      await p.boot(); await tick();
      if (process.env.A432_DEBUG === label) console.log(Object.keys(p.els).filter(k => p.els[k].innerHTML).map(k => k + ': ' + p.els[k].innerHTML.slice(0, 300)).join('\n'), p.calls);
    } catch (e) { ok(label + ': boots', false, e && e.stack || e); continue; }
    const html2 = box ? p.els[box].innerHTML : Object.keys(p.els).map(k => p.els[k].innerHTML).join('\n');
    const seen = idsIn(bodies(html2).join(''));
    ok(label + ': ' + seen.size + ' of 40 records on screen (1 to 25)', seen.size > 0 && seen.size <= 25, html2.slice(0, 600));
    ok(label + ':   the pager says how many there are', /1 to 25 of 40/.test(html2), (html2.match(/hx-l-count[^<]*<?[^<]*/) || [''])[0]);
    const inputs = bodies(html2).filter(b => /<(input|select|textarea)\b/.test(b));
    ok(label + ':   no row holds an input, a select or a textarea', !inputs.length, inputs.map(b => b.slice(0, 300)));
  }

  sec('4 · the kit');
  const store = {};
  const k = { console, localStorage: { getItem: (x) => (x in store ? store[x] : null), setItem: (x, v) => { store[x] = String(v); }, removeItem: (x) => { delete store[x]; } },
    location: { search: '' }, URLSearchParams, document: { getElementById: (id) => k.__els[id] || null }, __els: { box: { innerHTML: '' } } };
  k.window = k; vm.createContext(k);
  const API = fs.readFileSync(D + 'js/api.js', 'utf8');
  vm.runInContext(API.slice(API.indexOf('/* ─── hx-util (A302)'), API.indexOf('/* ─── end hx-util')), k);   // hxEsc
  vm.runInContext(fs.readFileSync(D + 'js/hx-list.js', 'utf8'), k);
  const pg = vm.runInContext('hxPage("t", Array.from({ length: 60 }, (_, i) => i), "r")', k);
  ok('hxPage: 25 a page, "1 to 25 of 60", Previous off and Next on', pg.rows.length === 25 && /1 to 25 of 60/.test(pg.pager) &&
     /disabled onclick="hxPageGo\('t',0/.test(pg.pager) && /onclick="hxPageGo\('t',2,'r'\)"/.test(pg.pager), pg.pager);
  vm.runInContext('_hxPages.t = 3', k);
  const p3 = vm.runInContext('hxPage("t", Array.from({ length: 60 }, (_, i) => i), "r")', k);
  ok('  page 3: "51 to 60 of 60", the last 10', p3.rows.length === 10 && p3.rows[0] === 50 && /51 to 60 of 60/.test(p3.pager));
  vm.runInContext('hxPageReset("t")', k);
  ok('  a new filter starts over at page 1', vm.runInContext('hxPage("t", [1, 2, 3], "r").page', k) === 1);
  const recs = JSON.stringify(rows(30));
  vm.runInContext(`hxList('box', { key: 'kt', rows: ${recs}, ref: r => r.invNo, date: r => r.date, party: r => r.customer, status: r => r.status,
    cols: [{ h: 'No', v: r => r.invNo }, { h: 'Client', v: r => r.customer }] })`, k);
  const b1 = k.__els.box.innerHTML;
  ok('hxList: 25 of 30 rows, newest first, the filter bar, "1 to 25 of 30"', (b1.match(/<tr class="hx-l-row/g) || []).length === 25 && /1 to 25 of 30/.test(b1) && /hx-l-bar/.test(b1), b1.slice(0, 400));
  vm.runInContext(`hxListSet('box', { q: 'R0007' })`, k);
  ok('  a search keeps only what matches, and is remembered', (k.__els.box.innerHTML.match(/<tr class="hx-l-row/g) || []).length === 1 && /"q":"R0007"/.test(store['hxList:kt'] || ''), store['hxList:kt']);
  vm.runInContext(`hxList('box', { key: 'kt', rows: ${recs}, ref: r => r.invNo, date: r => r.date, cols: [{ h: 'No', v: r => r.invNo }] })`, k);
  ok('  drawn again (a refresh): the same filter', (k.__els.box.innerHTML.match(/<tr class="hx-l-row/g) || []).length === 1);
  k.location.search = '?q=R0010&period=all';
  vm.runInContext(`delete _hxL.box; hxList('box', { key: 'kt', rows: ${recs}, ref: r => r.invNo, date: r => r.date, cols: [{ h: 'No', v: r => r.invNo }] })`, k);
  ok('  a link\'s filter (a home\'s "Needs you" line) wins over the remembered one', /R0010/.test(k.__els.box.innerHTML) && !/>R0007</.test(k.__els.box.innerHTML));

  sec('5 · the sales lists organizer');
  const q = { console, localStorage: k.localStorage, document: {} };
  vm.createContext(q);
  vm.runInContext(fs.readFileSync(D + 'js/sales-lists-model.js', 'utf8') + '\n' + fs.readFileSync(D + 'js/sales-lists.js', 'utf8'), q);
  const parts = {};
  const host = { set innerHTML(v) {}, querySelector: (sel) => (parts[sel] = parts[sel] || { innerHTML: '', textContent: '', value: '', style: {},
    addEventListener: (e, f) => { (parts[sel].__on = parts[sel].__on || {})[e] = f; }, querySelector: () => null, querySelectorAll: () => [] }) };
  q.__host = host;
  vm.runInContext(`var org = sl2Organizer({ id: 'cap', host: __host, noun: 'quotation', chips: [], chipOf: () => 'x', groups: [['month', 'Month']],
    sorts: [['newest', 'Newest']], defaults: { chip: 'all' }, today: '${MONTH}-20', table: rows => rows.map(r => '<tr>' + r.key + '</tr>').join('') });
    org.set(Array.from({ length: 30 }, (_, i) => ({ key: 'Q' + i, date: '${MONTH}-' + String(1 + (i % 9)).padStart(2, '0'), client: 'C', clientKey: 'c', stage: 'x', value: 0, raw: { key: 'Q' + i }, hay: 'Q' + i })))`, q);
  const g = parts['.sl2-groups'].innerHTML;
  ok('25 of 30 rows, then "Show 5 more" with "25 of 30 shown"', (g.match(/<tr>/g) || []).length === 25 && /data-sl2-more="1">Show 5 more<\/button> <span>25 of 30 shown/.test(g), g.slice(-300));
  parts['.sl2-groups'].__on.click({ target: { closest: (s) => (s === '[data-sl2-more]' ? {} : null) } });
  ok('  Show more: all 30, no button', (parts['.sl2-groups'].innerHTML.match(/<tr>/g) || []).length === 30 && !/data-sl2-more/.test(parts['.sl2-groups'].innerHTML));
  vm.runInContext(`org.pick('all')`, q);
  ok('  a new chip starts over at 25', (parts['.sl2-groups'].innerHTML.match(/<tr>/g) || []).length === 25);

  console.log(FAIL ? `\n${FAIL} FAILED` : '\nall passed');
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
