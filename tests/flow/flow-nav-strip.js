/* A427 E3 — the strip of flow pages no longer repeats the sidebar under the Apple look.
 *
 * Run:  node tests/flow/flow-nav-strip.js
 *
 * renderFlowNav (js/flow-api.js) marks a link the person's own menu holds (in-rail, from ledgerPages in js/ledger-nav.js)
 * and a held one (is-soon); css/apple.css hides both from 900 px wide, labels what is left "More pages", and drops a
 * strip with nothing left. Pinned here:
 *   1. every role: a link is marked in-rail exactly when that role's menu holds the page (nothing shown twice, nothing lost);
 *   2. accounting and management keep at most two extra links; admin's (A450) and the director's menu search holds every page his menu
 *      leaves out (A443: LEDGER_MORE), so his Apple look has no strip at all; his Classic look keeps the whole strip;
 *   3. every link is still in the HTML (phones and the Classic look show the whole strip), and without ledger-nav.js
 *      (a page that does not load it) nothing is marked;
 *   4. the CSS: the hiding rules sit at min-width 900px, under the Apple selector, inside @media screen. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };

function strip(role, withLedger, apple) {
  const el = { innerHTML: '' };
  const ctx = { console, window: null,
    document: { getElementById: (id) => (id === 'flowNav' ? el : null), documentElement: { getAttribute: (k) => (apple && k === 'data-look' ? 'apple' : null) } },
    localStorage: { getItem: () => (role ? JSON.stringify({ role, name: 'T' }) : null) },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    fetch: () => Promise.reject(new Error('no network')) };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(D + 'js/flow-api.js', 'utf8'), ctx);
  if (withLedger) vm.runInContext(fs.readFileSync(D + 'js/ledger-nav.js', 'utf8'), ctx);
  vm.runInContext('renderFlowNav("flow-receiving.html")', ctx);
  if (apple) return { html: el.innerHTML, hidden: !!el.hidden, more: vm.runInContext('ledgerMore(' + JSON.stringify(role) + ').map(p => p.href)', ctx) };
  const links = [...el.innerHTML.matchAll(/<a href="([^"]+)" class="([^"]+)">/g)].map(m => ({ href: m[1], cls: m[2].split(' ') }));
  const menu = withLedger ? new Set(vm.runInContext('ledgerPages(' + JSON.stringify(role) + ').map(p => p.href)', ctx)) : new Set();
  return { links, menu };
}

console.log('\n1 · marked exactly when the menu holds the page');
const extra = {};
for (const role of ['admin', 'director', 'accounting', 'management', 'sales', 'leadgen']) {
  const { links, menu } = strip(role, true);
  ok(role + ': all 23 links are still in the strip', links.length === 23, links.length);
  const wrong = links.filter(l => l.cls.includes('in-rail') !== menu.has(l.href)).map(l => l.href);
  ok(role + ': in-rail matches the menu, link by link', !wrong.length, wrong);
  extra[role] = links.filter(l => !l.cls.includes('in-rail') && !l.cls.includes('is-soon')).map(l => l.href);
}

console.log('\n2 · what is left');
['accounting', 'management'].forEach(r => ok(r + ': at most two extra links (' + extra[r].join(', ') + ')', extra[r].length <= 2, extra[r]));
{
  const d = strip('director', true, true);
  ok('director, Apple look: no strip (A443)', d.html === '' && d.hidden, d.html.slice(0, 80));
  ok('  and his search holds every page the strip had and his menu leaves out', extra.director.length > 9 && extra.director.every(h => d.more.includes(h)), extra.director.filter(h => !d.more.includes(h)));
  const a = strip('admin', true, true);
  ok('admin, Apple look: no strip either (A450), and the search holds what the menu leaves out', a.html === '' && a.hidden && extra.admin.every(h => a.more.includes(h)), extra.admin.filter(h => !a.more.includes(h)));
  const m = strip('management', true, true);
  ok('management, Apple look: the strip is as before', m.html.length > 500 && !m.hidden);
}

console.log('\n3 · without the sidebar script nothing is marked');
{
  const { links } = strip('admin', false);
  ok('23 links, none hidden', links.length === 23 && !links.some(l => l.cls.includes('in-rail')), links.slice(0, 2));
}

console.log('\n4 · the CSS');
{
  const css = fs.readFileSync(D + 'css/apple.css', 'utf8');
  const at = css.indexOf('A427 E3'), block = css.slice(at, css.indexOf('/* ─── 12', at));
  ok('a min-width 900px block', /@media \(min-width: 900px\)/.test(block));
  ok('in-rail and is-soon hidden under the Apple selector', /html\[data-skin="ledger"\]\[data-look="apple"\] \.flow-nav \.flow-tab\.in-rail[^{]*\.is-soon \{ display: none; \}/.test(block));
  ok('an empty strip is not drawn', /\.flow-nav:not\(:has\(\.flow-tab:not\(\.in-rail\):not\(\.is-soon\)\)\) \{ display: none; \}/.test(block));
  const before = css.slice(0, at), opens = (before.match(/@media screen \{/g) || []).length;
  ok('inside @media screen (print keeps the classic look)', opens >= 1 && css.lastIndexOf('@media screen {', at) > -1);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
