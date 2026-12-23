/* hx-tabs.js — A432 (20 Dec 2026, review 4.6): pages that do one job sit together as tabs.
 *
 * The side menu keeps ONE entry per job (accounting, admin, management, and the director since A445; admin's regrouped by A450); the pages it joins stay separate pages
 * underneath, so every old link and bookmark keeps opening exactly what it opened before. A strip at the top of each
 * page names the others: "Sales orders | Management view", "Payables | By month", the reports, the daily reports.
 *
 * A tab shows only to the roles listed with it, and only roles that had that page in their menu before A432, so no one
 * is shown a page they could not open (tests/flow/a432-menu.js checks each against the page's own guard). Other roles
 * see no strip, and a strip with one tab left is not drawn. Loaded right after auth.js, before ledger-nav.js:
 * hxTabsHome() tells the side menu which entry to light up on a page that has no entry of its own. */
const HX_TABS = [
  { key: 'so', label: 'Sales orders', tabs: [
    ['flow-sales-orders.html', 'Sales orders', ['admin', 'accounting', 'management'], { admin: 'Orders' }],
    ['management-sales-orders.html', 'Management view', ['accounting', 'management']],
    ['flow-lifecycle.html', 'Progress', ['admin']]
  ] },
  { key: 'pr', label: 'Payment requests', tabs: [
    ['flow-payment-requests.html', 'For purchase orders', ['admin', 'accounting', 'management', 'director']],
    ['payment-requests.html', 'From sales', ['admin', 'accounting']],
    ['flow-other-payables.html', 'Other payables', ['admin', 'director']]
  ] },
  /* A450 — admin's: a request and its tracker, a supplier and its bank details, the logins, the guide */
  { key: 'requests', label: 'Purchase requests', tabs: [
    ['flow-pricing-request.html', 'Requests', ['admin']],
    ['purchase-request-tracker.html', 'Tracker', ['admin']]
  ] },
  { key: 'suppliers', label: 'Suppliers', tabs: [
    ['supplier-list.html', 'Suppliers', ['admin']],
    ['flow-suppliers.html', 'Bank details', ['admin']]
  ] },
  { key: 'users', label: 'Users', tabs: [
    ['admin-users.html', 'Users', ['admin']],
    ['admin-login-log.html', 'Login log', ['admin']]
  ] },
  { key: 'guide', label: 'Process guide', tabs: [
    ['flow-guide.html', 'Guide', ['admin']],
    ['flow-home.html', 'Overview', ['admin']]
  ] },
  /* A445 — the director's (A450: and admin's): one quotation page of three views, and what is owed with the bills and the payments behind it */
  { key: 'quotes', label: 'Quotations', tabs: [
    ['flow-quotations.html', 'List', ['admin', 'director']],
    ['quotation-board.html', 'Board', ['admin', 'director']],
    ['quotation-status.html', 'Status', ['admin', 'director']]
  ] },
  { key: 'ar', label: 'AR aging', tabs: [
    ['flow-ar-aging.html', 'Owed to us', ['admin', 'director']],
    ['flow-invoices.html', 'Invoices', ['director']],
    ['flow-collections.html', 'Collections', ['admin', 'director']]
  ] },
  { key: 'ap', label: 'Payables', tabs: [
    ['flow-ap-aging.html', 'Payables', ['admin', 'accounting', 'management']],
    ['ap-aging-monthly.html', 'By month', ['admin', 'accounting', 'management']]
  ] },
  { key: 'reports', label: 'Reports', tabs: [
    ['flow-accounting.html', 'By sales order', ['admin', 'accounting', 'management']],
    ['accounting-summary.html', 'Profit and expenses', ['admin', 'accounting', 'management']],
    ['financial-reports.html', 'Financial statements', ['accounting']],
    ['balance-sheet.html', 'Balance sheet', ['admin', 'accounting', 'management']],
    ['profit-by-month.html', 'Profit by month', ['admin']]   // A449 — it was at the foot of admin's home; accounting's is still on theirs
  ] },
  { key: 'items', label: 'Inventory and items', tabs: [
    ['flow-inventory.html', 'Stock', ['admin', 'accounting', 'management']],
    ['item-book.html', 'Item book', ['admin', 'accounting', 'management']]
  ] },
  { key: 'daily', label: 'Daily reports', tabs: [
    ['my-daily-report.html', 'New daily report', ['accounting', 'admin'], { admin: 'My report' }],
    ['accounting-daily-report.html', 'My daily report', ['accounting']],
    ['all-daily-reports.html', 'All daily reports', ['accounting', 'management']],   // A450 — admin's two old pages: the search
    ['team-daily-reports.html', 'New daily reports', ['management', 'admin'], { admin: 'Team' }]   // A451 — admin reads them from FlowAPI 216 (HX_TABS_FROM)
  ] }
];

function _hxTabsRole() {
  try { const s = JSON.parse(localStorage.getItem('session') || 'null'); return s && typeof s.role === 'string' ? s.role : ''; } catch (e) { return ''; }
}
function _hxTabsHere() { return ((location.pathname || '').split('/').pop() || '').toLowerCase(); }

/* A451 — a tab that needs a newer FlowAPI is not drawn until that version answered once; then this browser remembers it. */
const HX_TABS_FROM = { admin: { 'team-daily-reports.html': 216 } };
function _hxTabsWaits(tab, role) {
  const n = (HX_TABS_FROM[role] || {})[tab];
  if (!n) return 0;
  try { return Number(localStorage.getItem('hx_flow_seen') || 0) >= n ? 0 : n; } catch (e) { return n; }
}

/** The tabs of the page's group that this role sees, or null when the page has no strip for this role. */
function hxTabsFor(page, role) {
  page = String(page || '').toLowerCase();
  for (const g of HX_TABS) {
    if (!g.tabs.some(t => t[0] === page)) continue;
    const shown = g.tabs.filter(t => t[2].indexOf(role) >= 0).map(t => (t[3] && t[3][role] ? [t[0], t[3][role], t[2]] : t));   // t[3]: the tab's name for one role
    if (!shown.some(t => t[0] === page) || shown.length < 2) return null;
    return { key: g.key, label: g.label, tabs: shown };
  }
  return null;
}

/** For the side menu: on a tab page with no menu entry of its own, the entry of the same group to light up. */
function hxTabsHome(page, role, menu) {
  const g = hxTabsFor(page, role);
  if (!g) return null;
  const hit = g.tabs.find(t => (menu || []).indexOf(t[0]) >= 0);
  return hit ? hit[0] : null;
}

function hxTabsHtml(page, role) {
  const g = hxTabsFor(page, role);
  if (g) g.tabs = g.tabs.filter(t => t[0] === page || !_hxTabsWaits(t[0], role));
  if (!g || g.tabs.length < 2) return '';
  const esc = hxEsc;   // api.js, loaded before auth.js on every page
  return '<nav class="hx-tabs no-print" aria-label="' + esc(g.label) + '">' + g.tabs.map(t =>
    '<a class="hx-tab" href="' + t[0] + '"' + (t[0] === page ? ' aria-current="page"' : '') + '>' + esc(t[1]) + '</a>').join('') + '</nav>';
}

const HX_TABS_CSS = [
  '.hx-tabs{display:flex;gap:2px;width:max-content;max-width:100%;margin:0 0 14px;padding:3px;border-radius:11px;background:var(--hx-inset);overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}',
  '.hx-tabs::-webkit-scrollbar{display:none}',
  'nav.hx-tabs a.hx-tab{flex:none;padding:6px 14px;border-radius:8px;font:500 13px/1.25 var(--hx-text, system-ui, sans-serif);color:var(--hx-ink-2);text-decoration:none;white-space:nowrap;transition:transform 100ms ease-out,background-color 150ms ease}',
  'nav.hx-tabs a.hx-tab:hover{color:var(--hx-ink);background:color-mix(in srgb, var(--hx-card) 55%, transparent)}',
  'nav.hx-tabs a.hx-tab:active{transform:scale(.97)}',
  'nav.hx-tabs a.hx-tab[aria-current="page"]{background:var(--hx-card);color:var(--hx-ink);font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.08),0 0 0 .5px rgba(15,23,42,.06)}',
  'nav.hx-tabs a.hx-tab:focus-visible{outline:2px solid var(--hx-cyan);outline-offset:1px}',
  '@media (prefers-reduced-motion: reduce){nav.hx-tabs a.hx-tab{transition:none}nav.hx-tabs a.hx-tab:active{transform:none}}',
  '@media (prefers-contrast: more){.hx-tabs{border:1px solid var(--hx-ink-2)}nav.hx-tabs a.hx-tab[aria-current="page"]{outline:1px solid var(--hx-ink)}}',
  '@media print{.hx-tabs{display:none}}',
  /* review 5.10: every report says where its figures come from and the period they cover */
  '.hx-src{margin:.55rem 0 .9rem;font-size:.78rem;line-height:1.45;color:var(--hx-ink-2);max-width:82ch}',
  '.hx-src:empty{display:none}',
  '.hx-src b{font-weight:600;color:var(--hx-ink);margin-right:.35em}'
].join('\n');

function hxTabsMount() {
  if (document.querySelector('.hx-tabs')) return;
  const role = _hxTabsRole(), html = hxTabsHtml(_hxTabsHere(), role), g = hxTabsFor(_hxTabsHere(), role);
  const waits = g ? Math.max(0, ...g.tabs.map(t => _hxTabsWaits(t[0], role))) : 0;   // A451
  if (waits && !hxTabsMount.asked && typeof flowVersionAtLeast === 'function') {
    hxTabsMount.asked = true;
    flowVersionAtLeast(waits).then(yes => {
      if (!yes) return;
      try { localStorage.setItem('hx_flow_seen', String(waits)); } catch (e) { return; }
      const was = document.querySelector('nav.hx-tabs'); if (was) was.remove();
      hxTabsMount();
    }).catch(() => {});
  }
  const main = document.querySelector('main.main-content') || document.querySelector('main');
  if (!html || !main) return;
  if (!document.getElementById('hxTabsCss')) {
    const st = document.createElement('style'); st.id = 'hxTabsCss'; st.textContent = HX_TABS_CSS; document.head.appendChild(st);
  }
  main.insertAdjacentHTML('afterbegin', html);
  const cur = main.querySelector('.hx-tab[aria-current="page"]');
  if (cur && cur.scrollIntoView && cur.offsetLeft > (cur.parentNode.clientWidth || 0) - 40) cur.parentNode.scrollLeft = cur.offsetLeft - 12;   // a phone: the current tab in view
}
if (typeof document !== 'undefined' && document.addEventListener) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hxTabsMount);
  else hxTabsMount();
}
