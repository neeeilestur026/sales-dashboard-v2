/* A448 — the admin dashboard repairs: the New buttons seen, the buttons in view, the Expenses list, the Scanner's look.
 *
 * Run:  node tests/flow/a448-admin-repairs.js
 *
 * Neil, 23 Dec 2026 (the plan A448 to A451). Pinned here:
 *   1. "+ New invoice" and "+ New receiving" were never seen on a computer: two folds on one form, the newer one's button
 *      inside the older one's bar, which a folded card hides. One page, one fold; and the button is a direct child of the card;
 *   2. every list with buttons in its rows keeps them in view for admin: sticky when wide, a card below 1200 px;
 *   3. Expenses scrolls as a page (its rows had no height left on a small window or a phone);
 *   4. the Scanner has the look on a computer, without the phone's tab bar; the warehouse login's page is as it was;
 *   5. Shipments' link strip is a strip like the others, so the look hides what the menu already lists. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = (f) => fs.readFileSync(D + f, 'utf8');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

console.log('\n1 · one fold on a page, and its button is seen');
{
  const JS = fs.readdirSync(D + 'js').filter(f => f.endsWith('.js') && f !== 'flow-api.js');
  const folds = JS.filter(f => /\bflowFormFold\(/.test(code(read('js/' + f)))), both = folds.filter(f => /\bflowFormToggleInit\(/.test(code(read('js/' + f))));
  ok('six pages fold their form with flowFormFold', folds.length === 6, folds);
  ok('  none of them also runs the older fold', both.length === 0, both);
  /* the real markup, the real function: where does the button end up? */
  const SRC = read('js/flow-api.js');
  const pick = name => { const i = SRC.indexOf('function ' + name + '('); let d = 0, j = SRC.indexOf('{', i); for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}' && --d === 0) break; } return SRC.slice(i, j + 1); };
  const el = (tag) => { const s = new Set(); const e = { tagName: tag.toUpperCase(), children: [], dataset: {}, style: {}, parentNode: null, attrs: {}, on: {}, textContent: '', hidden: false,
    classList: { add: c => s.add(c), contains: c => s.has(c), toggle: (c, v) => (v ? s.add(c) : s.delete(c)) }, get className() { return [...s].join(' '); }, set className(v) { s.clear(); v.split(/\s+/).filter(Boolean).forEach(c => s.add(c)); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.on[k] = f; }, querySelector(q) { return q === '#formTitle' ? null : q === 'h3' ? this.children.find(c => c.tagName === 'H3') || null : null; },
    detach() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); }, appendChild(c) { c.detach(); c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, b) { c.detach(); c.parentNode = this; this.children.splice(this.children.indexOf(b), 0, c); return c; } }; return e; };
  ['flow-invoices', 'flow-receiving'].forEach(p => {
    const card = el('div'), h3 = el('h3'), form = el('div'); card.id = 'formCard'; h3.textContent = 'New'; card.appendChild(h3); card.appendChild(form);
    const c = { document: { getElementById: id => (id === 'formCard' ? card : null), createElement: el }, setTimeout: f => f(), String }; vm.createContext(c);
    const js = read('js/' + p + '.js'), at = js.indexOf("addEventListener('DOMContentLoaded'"), body = code(js.slice(at, js.indexOf('await ', at)));
    const calls = (body.match(/flowForm(?:ToggleInit|Fold)\((?:[^()]|\([^()]*\))*\)/g) || []);
    vm.runInContext(pick('flowFormFold') + '\n' + pick('flowFormToggleInit') + '\nfunction flowFormToggle() {} function flowFitScroll() {}\n' + calls.join(';\n'), c);
    const bar = card.children[0], btn = bar.children[1];
    ok(p + ': the button\'s bar is a direct child of the card, which the folded card keeps', card.classList.contains('flow-folded') && bar.classList.contains('flow-fold-bar') && !!btn && /^\+ New /.test(btn.textContent), { calls, bar: bar.className });
    btn.on.click();
    ok('  one press opens the form', !card.classList.contains('flow-folded') && !form.hidden && form.parentNode === card);
  });
}

console.log('\n2 · the buttons stay in view');
const APPLE = read('css/apple.css');
{
  const HOST = { 'js/flow-pricing-request.js': 'flow-table hx-wide', 'js/flow-inventory.js': 'flow-table inv-table hx-wide', 'js/flow-suppliers.js': 'flow-table hx-wide sup-table', 'js/admin-users.js': 'usr-table hx-wide', 'js/admin-targets-inline.js': 'targets-table hx-wide', 'js/flow-expenses.js': 'ex-table hx-wide' };
  Object.keys(HOST).forEach(f => { const s = read(f); ok(f + ': the table takes part and marks its buttons', s.includes('<table class="' + HOST[f] + '"') && /class="[^"]*\bhx-(w|l)-act\b/.test(s)); });
  ok('admin has the rules the director has, from the same lines', !/\[data-role="director"\] \.hx-l-table/.test(APPLE) && (APPLE.match(/:is\(\[data-role="director"\],\[data-role="admin"\],\[data-role="accounting"\]\) :is\(\.hx-l-table,\.hx-wide\)/g) || []).length >= 30);
  ok('  and accounting, for the lists it shares with admin (A451); no other role is in them', !/\[data-role="(management|sales|hr|leadgen|marketing)"\]/.test(APPLE) && !/(^|[^,(])\[data-role="accounting"\]/.test(APPLE.replace(/:is\(\[data-role="admin"\],\[data-role="accounting"\]\)/g, '')));
  ok('  on a card a bare number says what it is', /td\[data-h\]:not\(:empty\)::before \{ content: attr\(data-h\) " ";/.test(APPLE) && /data-h="On hand"/.test(read('js/flow-inventory.js')) && /data-h="Bank"/.test(read('js/flow-suppliers.js')) && /say: 'Items'/.test(read('js/flow-receiving.js')) && /c\.say \? ` data-h="\$\{c\.say\}"`/.test(read('js/hx-list.js')));
  ok('  and its buttons are big enough for a finger', /\.hx-wide td\.hx-w-act button \{ min-height: 40px; min-width: 40px; \}/.test(APPLE));
  ok('a long name or note takes a second line, so Days late and the Total never sit under the buttons', /@media \(min-width: 1200px\) \{[\s\S]{0,900}\.hx-l-table td\.hx-l-wrap \{ white-space: normal;/.test(APPLE) &&
    (read('js/flow-ar-aging.js').match(/<td class="hx-l-wrap">/g) || []).length === 2 && (read('js/flow-sales-orders.js').match(/<td class="hx-l-wrap">/g) || []).length === 3 && (read('js/flow-purchase-orders.js').match(/wrap: true/g) || []).length === 3 && /c\.wrap \? ' hx-l-wrap' : ''/.test(read('js/hx-list.js')));
  ok('the old one-time imports stay offered to admin, not to the director', /\[data-role="director"\] a\[href\^="migrate-"\] \{ display: none; \}/.test(APPLE) && !/\[data-role="admin"\][^{]*migrate-/.test(APPLE));
  ok('the date box is gone for admin only', /\[data-role="admin"\] :is\(\.hband, \.page-header, \.hx-mast, \.report-head\) \.dpill \{ display: none; \}/.test(APPLE));
}

console.log('\n3 · Expenses');
{
  const H = read('flow-expenses.html');
  ok('the line of categories keeps its height', /\.ex-catbar \{ flex: 0 0 auto;/.test(H));
  ok('admin\'s and accounting\'s page scrolls instead of a box one window high', /:is\(\[data-role="admin"\],\[data-role="accounting"\]\)\[data-page="flow-expenses"\] \.report-sheet \{ max-height: none; \}/.test(APPLE) && /\[data-page="flow-expenses"\] :is\(\.report-body, #container, \.ex-group, \.ex-group-body\) \{ display: block; \}/.test(APPLE));
}

console.log('\n4 · the Scanner');
{
  const H = read('scan.html'), T = read('js/theme.js'), SW = read('sw.js');
  ok('it links the look, last in the head, and the side menu after auth.js', /css\/ledger\.css">\s*<link rel="stylesheet" href="css\/apple\.css">\s*(<!--[\s\S]*?-->)?/.test(H) && /js\/auth\.js"><\/script>\s*<script src="js\/ledger-nav\.js">/.test(H));
  ok('the warehouse login has no look, so its phone page is as it was', !/LG_ROLES = \[[^\]]*warehouse/.test(T));
  ok('no tab bar there: its own count bar is at the bottom', /h\.getAttribute\('data-page'\) !== 'scan'\) h\.setAttribute\('data-phone', 'on'\)/.test(T));
  ok('the installed scanner keeps the new files for a dead zone, in a new cache', ['/css/ledger.css', '/css/apple.css', '/js/ledger-nav.js'].every(f => SW.includes("'" + f + "'")) && /const CACHE = 'hx-scan-a448'/.test(SW));
}

console.log('\n5 · Shipments');
ok('its links are a flow-nav strip, so the look hides what the menu has', /<div class="flow-nav" id="flowNav"><\/div>/.test(read('flow-shipments.html')));

console.log(FAIL ? '\n' + FAIL + ' FAILED of ' + N : '\nall ' + N + ' ok');
process.exit(FAIL ? 1 : 0);
