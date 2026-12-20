/* A432 (20 Dec 2026, review 4.3) — page layout: the list first with one New button (flowFormFold), the page's warnings
   in one band that folds with a count (hxWarnBand), and money messages that stay until dismissed (flowMsg). */
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard');
const read = f => fs.readFileSync(path.join(D, f), 'utf8');
let N = 0, FAIL = 0;
const ok = (name, cond, extra) => { N++; if (!cond) FAIL++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + JSON.stringify(extra))); };
const sec = t => console.log('\n== ' + t + ' ==');

/* a small element: enough DOM for flowFormFold and flowMsg */
function el(tag, attrs) {
  const e = { tagName: tag.toUpperCase(), children: [], parentNode: null, dataset: {}, style: {}, attrs: Object.assign({}, attrs || {}), listeners: {}, hidden: false, _text: '',
    get id() { return this.attrs.id || ''; },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    className: '',
    classList: null,
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    appendChild(c) { if (c.parentNode) c.parentNode.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, ref) { if (c.parentNode) c.parentNode.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.splice(this.children.indexOf(ref), 0, c); return c; },
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    click() { (this.listeners.click || []).forEach(f => f({})); },
    querySelector(sel) { return all(this).find(x => match(x, sel)) || null; },
    closest(sel) { let x = this; while (x) { if (match(x, sel)) return x; x = x.parentNode; } return null; },
    scrollIntoView() {}, focus() {}, offsetParent: {},
  };
  const cls = new Set();
  e.classList = { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } };
  Object.defineProperty(e, 'className', { get: () => [...cls].join(' '), set: v => { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(x => cls.add(x)); } });
  return e;
}
function all(root) { const out = []; (function walk(n) { n.children.forEach(c => { out.push(c); walk(c); }); })(root); return out; }
function match(x, sel) {
  return sel.split(',').some(s => { s = s.trim(); if (s[0] === '#') return x.id === s.slice(1); if (s[0] === '.') return x.classList.contains(s.slice(1)); return x.tagName === s.split(':')[0].toUpperCase() && !/\[type="hidden"\]/.test(s) || false; });
}

sec('1 · the list first, one New button (js/flow-api.js flowFormFold)');
{
  const card = el('div', { id: 'formCard' }); card.className = 'chart-card';
  const title = el('h3', { id: 'formTitle' }); title.textContent = 'New Purchase Order';
  const field = el('input', { id: 'supplier' });
  card.appendChild(title); card.appendChild(field);
  const byId = { formCard: card, formTitle: title, supplier: field };
  const ctx = { console, setTimeout: (f) => f(), Object, String, Promise, document: { getElementById: id => byId[id] || null, createElement: t => el(t) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  const SRC = read('js/flow-api.js');
  const pick = name => { const i = SRC.indexOf('function ' + name + '('); let d = 0, j = SRC.indexOf('{', i); for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}' && --d === 0) break; } return SRC.slice(i, j + 1); };
  vm.runInContext(pick('flowFormFold') + '\n' + pick('flowOpenNew') + '\nfunction flowFormToggle() {}', ctx);
  const set = ctx.flowFormFold({ label: 'New purchase order' });
  const bar = card.children[0], btn = bar.children[1];
  ok('the card folds: one bar holding the title and the button', typeof set === 'function' && bar.classList.contains('flow-fold-bar') && bar.children[0] === title && card.classList.contains('flow-folded'));
  ok('  the button says "+ New purchase order", primary, not expanded', btn.textContent === '+ New purchase order' && /btn-primary/.test(btn.className) && btn.getAttribute('aria-expanded') === 'false');
  btn.click();
  ok('  pressed: the form opens and the button says Close', !card.classList.contains('flow-folded') && btn.textContent === 'Close' && btn.getAttribute('aria-expanded') === 'true');
  btn.click();
  ok('  pressed again: folded', card.classList.contains('flow-folded'));
  ctx.flowOpenNew('supplier');
  ok('  flowOpenNew (the + button, ?new=, the order sheet\'s links) opens it', !card.classList.contains('flow-folded'));
  ok('  a second call does nothing (folded once only)', ctx.flowFormFold({}) === null);
  const hiddenCard = el('div', { id: 'formCard' }); hiddenCard.style.display = 'none'; hiddenCard.appendChild(el('h3', { id: 'formTitle' }));
  byId.formCard = hiddenCard;
  ok('  a card hidden for a viewer is left alone', ctx.flowFormFold({}) === null && !hiddenCard.dataset.fold);
  const FA = SRC;
  ok('  an edit opens it: #formTitle is watched, and folds again when it reads "New …" after an edit', /new MutationObserver\(\(\) => \{\s*const t = String\(title\.textContent \|\| ''\)\.trim\(\);\s*if \(t !== newText\) set\(true\); else if \(last !== newText\) set\(false\);/.test(FA));
  const pages = { 'flow-purchase-orders.js': 'New purchase order', 'flow-receiving.js': 'New receiving', 'flow-invoices.js': 'New invoice',
    'flow-payment-requests.js': 'New payment request', 'flow-other-payables.js': 'New other payable', 'flow-suppliers.js': 'New supplier' };
  Object.keys(pages).forEach(f => ok('  ' + f + ' folds its form ("' + pages[f] + '")', read('js/' + f).includes("flowFormFold({ label: '" + pages[f] + "' })")));
  ok('  the duplicate "New … →" buttons in the page heads are gone', !/New Purchase Order &rarr;/.test(read('flow-purchase-orders.html')) && !/New Payment Request &rarr;/.test(read('flow-payment-requests.html')) &&
     !/Receive Materials &rarr;/.test(read('flow-receiving.html')) && !/New Quotation &rarr;/.test(read('flow-quotations.html')));
  ok('  the purchase order form card has its id', /<div class="chart-card" style="margin-bottom:1\.25rem;" id="formCard">\s*<h3[^>]*id="formTitle">New Purchase Order/.test(read('flow-purchase-orders.html')));
  const CSS = read('css/flow.css');
  ok('  folded, only the button shows, and the card loses its surface', /#formCard\.flow-folded > :not\(\.flow-fold-bar\) \{ display: none !important; \}/.test(CSS) && /#formCard\.flow-folded \.flow-fold-bar > h3 \{ display: none; \}/.test(CSS));
}

sec('2 · the warnings band (js/hx-list.js hxWarnBand)');
{
  const store = {};
  const ctx = { console, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, hxEsc: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('js/hx-list.js'), ctx);
  const h = ctx.hxWarnBand('arAging', '<div>two invoices</div>', 2, { bad: true, hint: '2 invoices with no receivable' });
  ok('a details band, closed by default, red, with the count and the hint', /^<details class="hx-warn-band bad" data-k="arAging" ontoggle="hxWarnBandSave\(this\)"><summary><span class="hx-wb-n">2<\/span><span class="hx-wb-t">things to check<\/span><span class="hx-wb-hint">2 invoices with no receivable<\/span><\/summary><div class="hx-wb-body"><div>two invoices<\/div><\/div><\/details>$/.test(h), h);
  ctx.hxWarnBandSave({ getAttribute: () => 'arAging', open: true });
  ok('  opened once, it is drawn open next time (a filter re-draws the list)', / open ontoggle=/.test(ctx.hxWarnBand('arAging', 'x', 1)));
  ok('  one thing: "thing to check"; nothing: no band', /thing to check</.test(ctx.hxWarnBand('k', 'x', 1)) && ctx.hxWarnBand('k', '', 3) === '');
  ok('  AR aging and AP aging put their notices in it', /hxWarnBand\('arAging', out\.join\(''\), n, \{ bad: r\.unagedLive\.length > 0, hint \}\)/.test(read('js/flow-ar-aging.js')) &&
     /hxWarnBand\('apAging', out\.join\(''\), typos\.length \+ fees\.length, \{ bad: typos\.length > 0, hint \}\)/.test(read('js/flow-ap-aging.js')));
}

sec('3 · money messages stay until dismissed (js/flow-api.js flowMsg)');
{
  const SRC = read('js/flow-api.js');
  const re = new Function('return ' + SRC.match(/const FLOW_MONEY_MSG = (\/.*\/);/)[1])();
  const yes = ['Saved PRF-2026-201.', 'Collection recorded: ₱45,000.00', 'INV-202612-001 issued.', 'AP-202612-004 marked paid.', 'Expense EXP-0612 saved.', 'PO-2026-712 submitted for approval', 'Paid PHP 12,500 to the supplier'];
  const no = ['Supplier saved.', 'Loading…', 'Client saved.', 'Pick a client first.'];
  ok('a message naming an amount or a money record number counts as money', yes.every(t => re.test(t)), yes.filter(t => !re.test(t)));
  ok('  everyday messages do not', no.every(t => !re.test(t)), no.filter(t => re.test(t)));
  const box = { style: {}, textContent: '', classList: { add() {}, remove() {} }, kids: [], appendChild(c) { this.kids.push(c); } };
  const toasts = [];
  const ctx = { console, Object, String, document: { getElementById: () => box, createElement: () => ({ setAttribute() {}, addEventListener(t, f) { this.f = f; } }) }, window: { hxToast: (t, o) => toasts.push(o) } };
  vm.createContext(ctx);
  const i = SRC.indexOf('const FLOW_MONEY_MSG'); const j = SRC.indexOf('/** Is an element on the screen now');
  vm.runInContext(SRC.slice(i, j).replace('function _flowInView', 'function __x') + '\nfunction _flowInView() { return false; }', ctx);
  ctx.flowMsg('msg', 'Saved PRF-2026-201.', true);
  ok('  the box keeps the words and gets a close button', box.textContent === 'Saved PRF-2026-201.' && box.kids.length === 1 && box.kids[0].className === 'flow-msg-x');
  ok('  the toast for a box out of sight does not fade', toasts.length === 1 && toasts[0].sticky === true);
  box.kids[0].f();
  ok('  close hides the box', box.style.display === 'none');
  box.kids = []; toasts.length = 0;
  ctx.flowMsg('msg', 'Supplier saved.', true);
  ok('  a plain message: no close button, the toast fades as before', box.kids.length === 0 && toasts[0].sticky === undefined);
  ok('  the expenses page uses the same box', /function flash\(text, ok\) \{   \/\/ A432[\s\S]*?flowMsg\('msg', text, ok\);/.test(read('js/flow-expenses.js')));
}
console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
