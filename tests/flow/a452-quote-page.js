/* A452 — the new quotation page (flow-quotations.html): what it is made of, how it falls back to the page before it, and the
 * repairs that came with it on other pages.   node tests/flow/a452-quote-page.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/', read = (f) => fs.readFileSync(D + f, 'utf8');
let n = 0, bad = 0;
const ok = (name, c, got) => { n++; if (!c) bad++; console.log((c ? '  ok   ' : '  FAIL ') + name + (c || got === undefined ? '' : '\n         ' + JSON.stringify(got).slice(0, 700))); };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), a);
const H = read('flow-quotations.html'), C = read('flow-quotations-classic.html'), P = read('js/quote-page.js'), S = read('js/quote-save.js'), G = read('js/quote-start.js'), M = read('js/quote-model.js'),
  CSS = read('css/quote-page.css'), API = read('js/flow-api.js'), QC = read('js/flow-quote-configurator.js');

console.log('== 1 · the page ==');
{
  const src = [...H.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), at = (f) => src.indexOf('js/' + f);
  ok('the rules load before the page, the start screen last', at('quote-model.js') > 0 && at('quote-model.js') < at('flow-quotations.js') && at('quote-page.js') < at('quote-save.js') && at('quote-save.js') < at('quote-start.js') && at('quote-start.js') === src.length - 1, src);
  ok('the old builder is not on it', at('flow-quote-configurator.js') < 0 && !/id="qcFinalizeBtn"/.test(H));
  ok('nobody types the number', !/id="qcNo"/.test(H) && /autoNumber: true/.test(M));
  ok('ledger.css and apple.css stay last', /sales-lists\.css">\s*<link rel="stylesheet" href="css\/ledger\.css">\s*<link rel="stylesheet" href="css\/apple\.css">/.test(H));
  ok('every rule of its stylesheet stays on this page', CSS.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.split('{')).filter((r) => r.length > 1).map((r) => r[r.length - 2].trim()).filter((s) => s && !/^@|^(from|to|\d+%)$/.test(s)).every((s) => s.split(/,(?![^(]*\))/).every((x) => /body\.qp|:root/.test(x))));
  eq('no colour of its own but white (on the blue button, and the paper)', [...new Set(CSS.match(/#[0-9a-f]{3,8}\b/gi) || [])], ['#fff']);
  ok('reduced motion is respected', /prefers-reduced-motion: reduce/.test(CSS));
}
console.log('== 2 · the way back ==');
{
  ok('before FlowAPI 217, or with quotePage = classic, the old page opens with the same address', /flowVersionAtLeast\(217\)/.test(G) && /'classic'\) \{ location\.replace\('flow-quotations-classic\.html' \+ location\.search\); return; \}/.test(G));
  ok('a link to the old page stands under the list', /<a id="qpOld" href="flow-quotations-classic\.html">/.test(H));
  ok('the old page never boots the new one', !/quote-(start|page|save)\.js/.test(C) && /flow-quote-configurator\.js/.test(C));
  ok('and lights the same menu entry', /replace\('-classic\.', '\.'\)/.test(read('js/ledger-nav.js')));
}
console.log('== 3 · the old page, repaired ==');
{
  ok('a hire opened to edit keeps its days', /duration: num\(it\.duration\) \|\| ''/.test(QC));
  ok('the answer to the PDF save is read', /const filed = await postFlow\('saveQuotationPDF'/.test(QC) && /if \(!filed \|\| !filed\.success\)/.test(QC));
  ok('what only the new page writes rides along', /\['ask', 'br', 'md', 'cc', 'sp'\]/.test(QC) && /lay\.v = qcWasV3 \? 3 : 2;/.test(QC));
}
console.log('== 4 · a hire becomes an order ==');
{
  const cut = (f) => { const a = API.indexOf('function ' + f + '('); return API.slice(a, API.indexOf('\n}\n', a) + 2); };
  const c = { console }; vm.createContext(c);
  vm.runInContext(['flowQuotationNetItems', 'flowQuoteForMgmt'].map(cut).join('\n') + '\nconst flowNum = v => parseFloat(v) || 0, flowQuotationDiscountPct = q => flowNum(q.discountPct), flowQuotationOptionKey = i => String(i.optionNo || ""), flowQuotationOptions = () => ({ hasOptions: false });', c);
  const net = (q) => JSON.parse(JSON.stringify(c.flowQuotationNetItems(q)));
  eq('the days and the deposit come along', net({ discountPct: 10, items: [{ itemNo: 'A', itemName: 'Wrench', itemId: 'I', qty: 1, price: 100, chargeKind: 'Rental', rateBasis: 'DAYS', duration: 14 }, { itemNo: 'B', itemName: 'Deposit', itemId: '', qty: 1, price: 50, chargeKind: 'Deposit', rateBasis: 'LOT', duration: 0 }] }).map((i) => [i.price, i.chargeKind, i.rateBasis, i.duration]), [[90, 'Rental', 'DAYS', 14], [45, 'Deposit', 'LOT', null]]);
  eq('a sale line is as it was', net({ items: [{ itemNo: 'A', itemName: 'Hose', itemId: 'I', qty: 2, price: 100, chargeKind: '', rateBasis: '', duration: '' }] }), [{ itemNo: 'A', itemName: 'Hose', itemId: 'I', qty: 2, price: 100 }]);
  ok('the order form takes the whole line', /netItems\.forEach\(it => addRow\(it\)\);/.test(read('js/flow-sales-orders.js')));
  eq('management waits for new ones and for changes', [{ status: 'Pending Management' }, { status: 'Sent', revState: 'Waiting' }, { status: 'Sent', revState: 'Sent back' }, { status: 'Pending Admin' }, { status: 'Approved', revState: '' }].map((q) => c.flowQuoteForMgmt(q)), [true, true, false, false, false]);
  ok('the bell, the home and the approvals list all ask that', ['js/auth.js', 'js/management-home-page.js', 'js/management-flow.js'].every((f) => /flowQuoteForMgmt/.test(read(f))));
}
console.log('== 5 · nothing old is remembered after a save ==');
{
  /* A storage that puts its names in another order after each removal, as a browser may. Clearing while counting left one behind. */
  const store = () => { let k = []; const o = {}; return { get length() { return k.length; }, key: (i) => (i < k.length ? k[i] : null), getItem: (x) => (x in o ? o[x] : null), setItem: (x, v) => { if (!(x in o)) k.push(x); o[x] = v; }, removeItem: (x) => { delete o[x]; k = k.filter((y) => y !== x).reverse(); }, names: () => k.slice() }; };
  const s = store(), ls = store(); for (let i = 0; i < 9; i++) s.setItem('flowCache:' + i, '1'); s.setItem('api_x', '1'); s.setItem('keep', '1');
  const c = { console, sessionStorage: s, localStorage: ls, _FLOW_CACHE_PREFIX: 'flowCache:', _flowInflight: {}, _flowGen: 0, HX_COPIES: ['hxcopy:'] }; vm.createContext(c);
  const cut = (src, f) => { const a = src.indexOf('function ' + f + '('); return src.slice(a, src.indexOf('\n}\n', a) + 2); };
  vm.runInContext(cut(API, '_flowCacheClear').replace(/_flowGen(\+\+| = [^;]+);/, '_flowGen$1;'), c); vm.runInContext('_flowCacheClear()', c);
  eq('every remembered list is gone', s.names().sort(), ['api_x', 'keep']);
  for (let i = 0; i < 7; i++) { s.setItem('flowCache:' + i, '1'); s.setItem('api_' + i, '1'); ls.setItem('hxcopy:' + i, '1'); }
  vm.runInContext(cut(read('js/api.js'), 'hxClearCaches') + '\nhxClearCaches()', c);
  eq('and at sign out too', [s.names(), ls.names()], [['keep'], []]);
  ok('a read that began before a save is not remembered after it', /const gen = _flowGen/.test(API) && /gen === _flowGen/.test(API));
}
console.log('\n' + n + ' checks, ' + bad + ' FAILED');
process.exit(bad ? 1 : 0);
