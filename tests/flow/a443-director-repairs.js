/* A443 — the director dashboard repairs: pages that load, pages that open, buttons in view.
 *
 * Run:  node tests/flow/a443-director-repairs.js
 *
 * Pinned here:
 *   1. the door: every read a page sends with fetchFlow (Flask /flow/read) is one that door accepts (READ_ACTIONS in
 *      blueprints/flow.py). Two commission pages were broken from 20 to 23 Dec 2026 because it was not;
 *   2. every page in the director's menu and in his menu search exists, and its own guard admits him;
 *   3. the pages opened for him on 23 Dec 2026 are view only: the same switch management has, and it refuses every save;
 *   4. his buttons stay in view: the sticky columns, the approvals as cards where the table does not fit, no fixed fr columns. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..') + '/', D = ROOT + 'dashboard/';
const read = (f) => fs.readFileSync(D + f, 'utf8');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

console.log('\n1 · a read goes through a door that accepts it');
{
  const py = fs.readFileSync(ROOT + 'blueprints/flow.py', 'utf8');
  const at = py.indexOf('READ_ACTIONS = frozenset('), doors = new Set([...py.slice(at, py.indexOf('])', at)).matchAll(/"([A-Za-z0-9]+)"/g)].map(m => m[1]));
  ok('the list of open reads is found', doors.size > 40, doors.size);
  const bad = [];
  let n = 0;
  fs.readdirSync(D + 'js').filter(f => f.endsWith('.js')).map(f => 'js/' + f).concat(fs.readdirSync(D).filter(f => f.endsWith('.html'))).forEach(f => {
    for (const m of code(read(f)).matchAll(/\bfetchFlow\(\s*['"]([A-Za-z0-9]+)['"]/g)) { n++; if (!doors.has(m[1])) bad.push(f + ': ' + m[1]); }
  });
  ok('all ' + n + ' fetchFlow reads are on it', n > 60 && !bad.length, bad);
  ['getCommissionPayoutReport', 'auditCommissionIntegrity', 'getCommissionRates'].forEach(a => ok('  ' + a + ' is signed (postFlow)', !doors.has(a) && new RegExp("postFlow\\('" + a + "'").test(read('js/commission-payout-report.js') + read('js/commission-rates.js'))));
}

const ctx = { console, localStorage: { getItem: () => null }, document: { getElementById: () => null, addEventListener() {} } };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(read('js/ledger-nav.js'), ctx);
const nav = vm.runInContext('ledgerPages("director")', ctx), more = vm.runInContext('ledgerMore("director")', ctx);

console.log('\n2 · every page he is offered opens for him');
{
  const guard = (page) => {
    let text = read(page);
    [...text.matchAll(/<script src="js\/([^"?]+)"/g)].map(m => m[1]).filter(j => !['theme.js', 'api.js', 'auth.js', 'flow-api.js', 'ledger-nav.js'].includes(j)).forEach(j => { try { text += read('js/' + j); } catch (e) {} });
    return (code(text).match(/\b(require[A-Z][A-Za-z]*)\(\s*\)/) || [])[1] || 'none';
  };
  /* the real auth.js, signed in as a director; a guard that refuses him sets location.href */
  const loc = { pathname: '/x.html', search: '', hash: '' }; let gone = '';
  Object.defineProperty(loc, 'href', { get: () => 'http://localhost/x.html', set: (v) => { gone = v; } });
  const a = { console, setTimeout: () => 0, setInterval: () => 0, location: loc, addEventListener() {},
    localStorage: { getItem: (k) => (k === 'session' ? JSON.stringify({ role: 'director', name: 'D', username: 'd', token: 't' }) : null), setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { getAttribute: () => null, setAttribute() {} }, body: null, cookie: '' }, navigator: {}, fetch: () => new Promise(() => {}) };
  a.window = a; vm.createContext(a); vm.runInContext(read('js/auth.js'), a);
  const admits = (g) => { if (g === 'none') return true; gone = ''; try { return !!vm.runInContext(g + '()', a) && !gone; } catch (e) { return e.message; } };
  const all = nav.concat(more).filter(p => /\.html/.test(p.href)), miss = all.filter(p => !fs.existsSync(D + p.href.split(/[?#]/)[0]));
  ok(all.length + ' pages, all exist', all.length > 55 && !miss.length, miss);
  const shut = all.map(p => [p.href, guard(p.href.split(/[?#]/)[0])]).filter(([, g]) => admits(g) !== true);
  ok('and none sends him back to Home', !shut.length, shut);
  const seen = {}, twice = nav.concat(more).map(p => p.href).filter(h => seen[h] || !(seen[h] = 1));
  ok('the search list repeats no page of the menu', !more.some(p => nav.some(q => q.href === p.href)), twice);
  ok('only the director and admin (A450) have a search list', ['accounting', 'management', 'sales', 'hr', 'leadgen', 'marketing'].every(r => vm.runInContext('ledgerMore("' + r + '").length', ctx) === 0));
  ok('what clients owe is in his menu', nav.some(p => p.href === 'flow-ar-aging.html'));
}

console.log('\n3 · the opened pages are view only');
{
  const auth = read('js/auth.js'), c = {}; vm.createContext(c);
  vm.runInContext(auth.slice(auth.indexOf('function isFlowViewerRole('), auth.indexOf('\n}', auth.indexOf('function isFlowViewerRole(')) + 2), c);
  const viewer = (r) => vm.runInContext('isFlowViewerRole({role:"' + r + '"})', c);
  ok('management and the director look; admin and accounting work', viewer('management') && viewer('director') && !viewer('admin') && !viewer('accounting'));
  const pages = fs.readdirSync(D + 'js').filter(f => /requireFlowOperations\(\)/.test(code(read('js/' + f))) && !['auth.js', 'ledger-nav.js'].includes(f)).map(f => 'js/' + f).concat(['flow-home.html']);
  ok(pages.length + ' pages sit behind that guard', pages.length >= 11, pages);
  const open = pages.filter(f => { const s = code(read(f)), a = s.match(/flowSetViewerOnly\(([^;]+)\);/); return !a || !(/isFlowViewerRole/.test(a[1]) || new RegExp('\\b' + a[1].trim() + '\\s*=\\s*isFlowViewerRole\\(').test(s)); });
  ok('each turns the view-only switch on for a viewer', !open.length, open);
  const api = read('js/flow-api.js'), at = api.indexOf('async function postFlow(');
  ok('a button a page hides is hidden (.btn does not win over it), and the one-time imports are not offered to him', /\.btn\[hidden\] \{ display: none !important; \}/.test(read('css/flow.css')) && /\[data-role="director"\] a\[href\^="migrate-"\] \{ display: none; \}/.test(read('css/apple.css')));
  ok('and the switch refuses every action that is not a read, before anything is sent', /if \(_flowViewerOnly && !\/\^get\/\.test\(action\)\) \{\s*throw/.test(api.slice(at, at + 1200)));
}

console.log('\n4 · the buttons stay in view');
{
  const apple = read('css/apple.css'), home = read('css/director-home.css'), pages = read('css/director-pages.css');
  ok('theme.js tells the CSS whose page it is', /setAttribute\('data-role', role\(\) \|\| ''\)/.test(read('js/theme.js')));
  ok('the director\'s lists, 1200 px and wider: the buttons stick on the right, the number on the left', /@media \(min-width: 1200px\) \{\s*[^{]*:is\(\[data-role="director"\],\[data-role="admin"\],\[data-role="accounting"\]\) :is\(\.hx-l-table,\.hx-wide\) :is\(\.hx-l-act,\.hx-w-act\) \{ position: sticky; right: 0;/.test(apple) && /:is\(\[data-role="director"\],\[data-role="admin"\],\[data-role="accounting"\]\) :is\(\.hx-l-table,\.hx-wide\) tr > td:first-child:not\(\[colspan\]\)[^{]*\{ position: sticky; left: 0;/.test(apple));
  ok('  narrower: a row is a card, its amount on the first line and its buttons last', /@media \(max-width: 1199px\) \{[\s\S]*?:is\(\.hx-l-table,\.hx-wide\) tr > td\.num \{ order: 1;[\s\S]*?:is\(\.hx-l-table,\.hx-wide\) tr > td:is\(\.hx-l-act,\.hx-w-act\) \{ order: 3;/.test(apple));
  ok('  another role\'s lists are untouched', !/\[data-look="apple"\] (\.hx-l-table|\.hx-wide|:is\(\.hx-l-table,\.hx-wide\)) [^{]*\{ position: sticky/.test(apple));
  ok('both commission tables use it', ['commission-payout-report', 'commission-rates'].every(f => /hx-stick-x"><table class="c[pr] hx-stick"/.test(read('js/' + f + '.js')) && /hx-l-act/.test(read('js/' + f + '.js'))));
  ok('Employees: its buttons stick too', /<td class="ee-act">/.test(read('js/director-home.js')) && /#eeTable td\.ee-act[^{]*\{ position: sticky; right: 0;/.test(read('css/director-payroll.css')));
  /* A444 — the approvals table became a list on the new home: tests/flow/director-day.js */
  ok('  a payment there always shows its amount beside who, and its buttons under it on a phone', /\.dd-item[^{]*\{[^}]*(?:grid|flex)/.test(home) && /@media[^{]*760px/.test(home));
  ok('two tables side by side never push each other: minmax(0, …)', /\.dx-two \{[^}]*minmax\(0, 1fr\)/.test(pages) && !/\.(dx-two|dh-team) \{[^}]*(1fr 1fr|7fr 5fr)/.test(pages + home));
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
