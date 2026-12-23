/* A432 — 4.1: one list pattern for the list pages (Neil's portal review, 20 Dec 2026).
 *
 *   - Open items first (or this month), with a filter bar: period, status, client or supplier, search.
 *   - 25 rows a page, "1 to 25 of N", newest first.
 *   - A few columns; everything else is in the detail view that a row click opens.
 *   - One main action per row and a More menu for the rest. No inputs inside a row.
 *   - The last filter is remembered (localStorage, wrapped: private mode simply forgets).
 *   - A link may set the filter: ?status=open&party=ACME&q=INV-2026 (the homes' "Needs you" lines use it).
 *
 * Plain functions, inline handlers and innerHTML only, so it runs the same in the page and in the test stubs.
 *
 *   hxList('listContainer', {
 *     key: 'invoices',                         // where the filter is remembered
 *     rows: list,                              // the records
 *     ref: r => r.invNo,                       // the record's number (title of the detail view, tie-break of the sort)
 *     date: r => r.date,                       // period filter and newest-first sort
 *     party: r => r.customer, partyLabel: 'Client',
 *     status: r => 'Open' | 'Paid' | ...,      // the status filter (optional)
 *     open: r => true|false,                   // makes "Open" the first status and the default view (optional)
 *     cols: [{ h: 'INV No', v: r => html, num: true, phone: false, say: 'Items', wrap: true }],   // A448: say = its name on a card; wrap = a second line rather than a wider table
 *     detail: r => html,                       // the detail view's body (defaults to the columns)
 *     main: r => ({ label: 'Docs', run: () => openDocsModal(...) }) | null,
 *     more: r => [{ label: 'Void', run: () => ..., danger: true }],
 *     empty: html,                             // nothing at all yet
 *     note: r => html                          // optional line under the row (a warning), kept short
 *   });
 */
const HX_LIST_PAGE = 25;
const _hxL = {};   // id -> { cfg, f (the filter), shown (the rows on screen) }

function _hxlEsc(s) { return hxEsc(s); }   // the one escape (api.js); tests/flow/no-duplicates.js keeps it single
function _hxlDay(v) {
  if (!v) return '';
  if (typeof flowDate === 'function') { try { const d = flowDate(v); if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10); } catch (e) {} }
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function _hxlToday() {
  if (typeof flowToday === 'function') { try { return flowToday(); } catch (e) {} }
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const HX_LIST_PERIODS = [
  ['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['year', 'This year'], ['all', 'All dates']
];
function _hxlInPeriod(day, period) {
  if (!period || period === 'all') return true;
  if (!day) return false;
  const t = _hxlToday(), y = +t.slice(0, 4), m = +t.slice(5, 7);
  const ym = (yy, mm) => yy + '-' + String(mm).padStart(2, '0');
  if (period === 'month') return day.slice(0, 7) === t.slice(0, 7);
  if (period === 'last') return day.slice(0, 7) === (m === 1 ? ym(y - 1, 12) : ym(y, m - 1));
  if (period === '3m') { const from = m > 2 ? ym(y, m - 2) : ym(y - 1, m + 10); return day.slice(0, 7) >= from && day.slice(0, 10) <= t; }
  if (period === 'year') return day.slice(0, 4) === t.slice(0, 4);
  return true;
}

function _hxlLoad(cfg) {
  const def = { period: cfg.open ? 'all' : 'month', status: cfg.open ? 'open' : '', party: '', q: '', page: 1 };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('hxList:' + cfg.key) || 'null'); } catch (e) { saved = null; }
  const f = Object.assign({}, def, saved && typeof saved === 'object' ? saved : {}, { page: 1 });
  /* A link may set the filter (the homes' "Needs you" lines): it wins over what was remembered, once. */
  try {
    const u = new URLSearchParams(location.search || '');
    ['period', 'status', 'party', 'q'].forEach(k => { if (u.has(k)) f[k] = u.get(k); });
  } catch (e) {}
  return f;
}
function _hxlSave(id) {
  const L = _hxL[id]; if (!L) return;
  try { localStorage.setItem('hxList:' + L.cfg.key, JSON.stringify({ period: L.f.period, status: L.f.status, party: L.f.party, q: L.f.q })); } catch (e) {}
}

/** Draw (or redraw with new rows) a list. Keeps the filter it already has. */
function hxList(id, cfg) {
  const prev = _hxL[id];
  const L = _hxL[id] = { cfg: cfg, f: prev && prev.cfg.key === cfg.key ? prev.f : _hxlLoad(cfg), shown: [] };
  _hxlDraw(id);
  return L;
}
/** The records the current filter keeps (all pages), for a count elsewhere on the page. */
function hxListRows(id) {
  const L = _hxL[id]; return L ? _hxlFilter(L) : [];
}
/** Draw again with the same rows and page (after a change made in the detail view). */
function hxListRedraw(id) { if (_hxL[id]) _hxlDraw(id); }
/** Change the filter from outside (a chip, a deep link), then redraw. */
function hxListSet(id, patch) {
  const L = _hxL[id]; if (!L) return;
  Object.assign(L.f, patch || {}); if (!('page' in (patch || {}))) L.f.page = 1;
  _hxlSave(id); _hxlDraw(id);
}

function _hxlStatus(cfg, r) { try { return cfg.status ? String(cfg.status(r) || '') : ''; } catch (e) { return ''; } }
function _hxlFilter(L) {
  const cfg = L.cfg, f = L.f, q = String(f.q || '').trim().toLowerCase();
  const rows = (cfg.rows || []).filter(r => {
    if (f.status === 'open' && cfg.open && !cfg.open(r)) return false;
    if (f.status && f.status !== 'open' && _hxlStatus(cfg, r) !== f.status) return false;
    if (f.party && String(cfg.party ? cfg.party(r) || '' : '') !== f.party) return false;
    if (cfg.date && !_hxlInPeriod(_hxlDay(cfg.date(r)), f.period)) return false;
    if (q) {
      const hay = (cfg.text ? cfg.text(r) : [cfg.ref && cfg.ref(r), cfg.party && cfg.party(r), _hxlStatus(cfg, r)]
        .concat(Object.keys(r || {}).map(k => (r[k] !== null && typeof r[k] !== 'object') ? r[k] : '')).join(' '));
      if (String(hay).toLowerCase().indexOf(q) < 0) return false;
    }
    return true;
  });
  /* Newest first: by date, then by the number (INV-202612-014 after -013). */
  const ref = r => String(cfg.ref ? cfg.ref(r) || '' : '');
  return rows.slice().sort((a, b) => {
    const da = cfg.date ? _hxlDay(cfg.date(a)) : '', db = cfg.date ? _hxlDay(cfg.date(b)) : '';
    if (da !== db) return da < db ? 1 : -1;
    return ref(b).localeCompare(ref(a), undefined, { numeric: true });
  });
}

function _hxlBar(id, L) {
  const cfg = L.cfg, f = L.f, all = cfg.rows || [];
  const sel = (k, opts, cur, label) => `<label class="hx-l-f"><span>${label}</span><select aria-label="${label}" onchange="hxListSet('${id}',{${k}:this.value})">${
    opts.map(o => `<option value="${_hxlEsc(o[0])}"${String(o[0]) === String(cur) ? ' selected' : ''}>${_hxlEsc(o[1])}</option>`).join('')}</select></label>`;
  let html = '<div class="hx-l-bar" role="search">';
  if (cfg.date) html += sel('period', HX_LIST_PERIODS, f.period, 'Period');
  if (cfg.status || cfg.open) {
    const seen = {}; all.forEach(r => { const s = _hxlStatus(cfg, r); if (s) seen[s] = (seen[s] || 0) + 1; });
    const opts = (cfg.open ? [['open', 'Open']] : []).concat([['', 'All']]).concat(Object.keys(seen).sort().map(s => [s, s]));
    html += sel('status', opts, f.status, 'Status');
  }
  if (cfg.party) {
    const names = {}; all.forEach(r => { const n = String(cfg.party(r) || '').trim(); if (n) names[n] = 1; });
    html += sel('party', [['', 'All']].concat(Object.keys(names).sort((a, b) => a.localeCompare(b)).map(n => [n, n])), f.party, cfg.partyLabel || 'Client');
  }
  html += `<label class="hx-l-f hx-l-q"><span>Search</span><input type="search" value="${_hxlEsc(f.q)}" placeholder="${_hxlEsc(cfg.searchHint || 'Number, name, amount…')}" aria-label="Search" oninput="_hxlQ('${id}',this.value)"></label>`;
  return html + '</div>';
}
let _hxlQT = null;
function _hxlQ(id, v) {   // typing: wait a moment, then filter (the box keeps its focus: only the rows are redrawn)
  clearTimeout(_hxlQT);
  _hxlQT = setTimeout(() => { const L = _hxL[id]; if (!L) return; L.f.q = v; L.f.page = 1; _hxlSave(id); _hxlDraw(id, true); }, 180);
}

function _hxlDraw(id, rowsOnly) {
  const el = document.getElementById(id); const L = _hxL[id];
  if (!el || !L) return;
  const cfg = L.cfg, f = L.f;
  if (!(cfg.rows || []).length) { el.innerHTML = cfg.empty || '<div class="hx-empty">Nothing here yet.</div>'; return; }
  const rows = _hxlFilter(L), n = rows.length;
  const pages = Math.max(1, Math.ceil(n / HX_LIST_PAGE));
  if (f.page > pages) f.page = pages;
  const from = (f.page - 1) * HX_LIST_PAGE;
  L.shown = rows.slice(from, from + HX_LIST_PAGE);
  const cols = cfg.cols || [];
  const body = L.shown.map((r, i) => {
    const m = cfg.main ? cfg.main(r) : null, more = cfg.more ? (cfg.more(r) || []).filter(Boolean) : [];
    const note = cfg.note ? cfg.note(r) : '';
    return `<tr class="hx-l-row${cfg.rowClass ? ' ' + cfg.rowClass(r) : ''}" tabindex="0" onclick="hxListOpen('${id}',${i})" onkeydown="if(event.key==='Enter'){hxListOpen('${id}',${i})}">${
      cols.map(c => `<td class="${c.num ? 'num' : ''}${c.phone === false ? ' hx-l-nophone' : ''}${c.wrap ? ' hx-l-wrap' : ''}"${c.say ? ` data-h="${c.say}"` : ''}>${c.v(r)}${c === cols[0] && note ? `<div class="hx-l-note">${note}</div>` : ''}</td>`).join('')
    }<td class="hx-l-act">${m ? `<button type="button" class="hx-l-main" onclick="event.stopPropagation();hxListAct('${id}',${i},-1)">${_hxlEsc(m.label)}</button>` : ''}${
      cfg.moreIsDetail ? `<button type="button" class="hx-l-more" aria-label="Details and more actions" onclick="event.stopPropagation();hxListOpen('${id}',${i})">•••</button>`
      : more.length ? `<button type="button" class="hx-l-more" aria-label="More actions" aria-haspopup="menu" onclick="event.stopPropagation();hxListMore('${id}',${i},this)">•••</button>` : ''}</td></tr>`;
  }).join('');
  const what = n ? `${from + 1} to ${Math.min(from + HX_LIST_PAGE, n)} of ${n}` : 'None';
  const pager = `<div class="hx-l-pager"><span class="hx-l-count" aria-live="polite">${what}</span>${pages > 1 ? `
    <button type="button" class="hx-l-pg" ${f.page <= 1 ? 'disabled' : ''} onclick="hxListSet('${id}',{page:${f.page - 1}})" aria-label="Previous page">‹ Previous</button>
    <button type="button" class="hx-l-pg" ${f.page >= pages ? 'disabled' : ''} onclick="hxListSet('${id}',{page:${f.page + 1}})" aria-label="Next page">Next ›</button>` : ''}</div>`;
  const none = n ? '' : `<div class="hx-empty">Nothing matches this filter.${f.period !== 'all' || f.status || f.party || f.q
    ? ` <button type="button" class="link-btn" onclick="hxListSet('${id}',{period:'all',status:'',party:'',q:''})">Show everything</button>` : ''}</div>`;
  const table = n ? `<table class="flow-table hx-l-table"><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}${c.phone === false ? ' hx-l-nophone' : ''}">${c.h}</th>`).join('')}<th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead><tbody>${body}</tbody></table>` : '';
  if (rowsOnly && el.querySelector && el.querySelector('.hx-l-body')) {
    el.querySelector('.hx-l-body').innerHTML = table + none + pager;
    return;
  }
  el.innerHTML = `<div class="hx-list">${_hxlBar(id, L)}<div class="hx-l-body">${table}${none}${pager}</div></div>`;
}

function _hxlItem(id, i) { const L = _hxL[id]; return L ? L.shown[i] : null; }
function hxListAct(id, i, k) {
  const L = _hxL[id], r = _hxlItem(id, i); if (!r) return;
  hxListMenuClose();
  const a = k < 0 ? (L.cfg.main && L.cfg.main(r)) : ((L.cfg.more ? (L.cfg.more(r) || []).filter(Boolean) : [])[k]);
  if (a && typeof a.run === 'function') a.run(r);
}

/* The More menu: a small list under the button; Escape or a click outside closes it. */
function hxListMenuClose() {
  const m = document.getElementById('hxListMenu'); if (m && m.parentNode) m.parentNode.removeChild(m);
}
function hxListMore(id, i, btn) {
  const L = _hxL[id], r = _hxlItem(id, i); if (!r) return;
  const open = document.getElementById('hxListMenu');
  hxListMenuClose();
  if (open && open.getAttribute('data-for') === id + ':' + i) return;   // the same button again closes it
  const more = (L.cfg.more ? (L.cfg.more(r) || []).filter(Boolean) : []);
  const m = document.createElement('div');
  m.id = 'hxListMenu'; m.className = 'hx-l-menu'; m.setAttribute('role', 'menu'); m.setAttribute('data-for', id + ':' + i);
  m.innerHTML = more.map((a, k) => `<button type="button" role="menuitem" class="${a.danger ? 'danger' : ''}" onclick="hxListAct('${id}',${i},${k})">${_hxlEsc(a.label)}</button>`).join('')
    + `<button type="button" role="menuitem" onclick="hxListMenuClose();hxListOpen('${id}',${i})">Details</button>`;
  document.body.appendChild(m);
  try {
    const b = btn.getBoundingClientRect(), w = m.offsetWidth || 180;
    m.style.top = (window.scrollY + b.bottom + 4) + 'px';
    m.style.left = Math.max(8, window.scrollX + b.right - w) + 'px';
    m.style.transformOrigin = 'top right';
    const first = m.querySelector('button'); if (first) first.focus();
  } catch (e) {}
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', e => {
    const m = document.getElementById('hxListMenu');
    if (m && !m.contains(e.target) && !(e.target.closest && e.target.closest('.hx-l-more'))) hxListMenuClose();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hxListMenuClose(); });
}

/* The detail view: everything the row leaves out, and every action. */
function hxListOpen(id, i) {
  const L = _hxL[id], r = _hxlItem(id, i); if (!r) return;
  hxListMenuClose();
  const cfg = L.cfg;
  const title = (cfg.title ? cfg.title(r) : (cfg.ref ? cfg.ref(r) : '')) || 'Details';
  const body = cfg.detail ? cfg.detail(r)
    : '<dl class="hx-l-dl">' + (cfg.cols || []).map(c => `<dt>${c.h}</dt><dd>${c.v(r)}</dd>`).join('') + '</dl>';
  const m = cfg.main ? cfg.main(r) : null, more = cfg.more ? (cfg.more(r) || []).filter(Boolean) : [];
  let d = document.getElementById('hxListDetail');
  if (!d) { d = document.createElement('dialog'); d.id = 'hxListDetail'; d.className = 'hx-ask hx-l-detail'; document.body.appendChild(d); }
  d.innerHTML = `<div class="hx-ask-in"><div class="hx-ask-t">${_hxlEsc(title)}</div><div class="hx-l-dbody">${body}</div>
    <div class="hx-ask-b">${more.map((a, k) => `<button type="button" class="hx-ask-no${a.danger ? ' danger' : ''}" onclick="document.getElementById('hxListDetail').close();hxListAct('${id}',${i},${k})">${_hxlEsc(a.label)}</button>`).join('')}
      <button type="button" class="hx-ask-no" onclick="document.getElementById('hxListDetail').close()">Close</button>${
      m ? `<button type="button" class="hx-ask-ok" onclick="document.getElementById('hxListDetail').close();hxListAct('${id}',${i},-1)">${_hxlEsc(m.label)}</button>` : ''}</div></div>`;
  try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  d.onclick = e => { if (e.target === d) d.close(); };   // a tap on the dimmed backdrop closes it
}

/* A432 — paging for the pages that keep their own table (the aging lists: grouped by lateness, totals under them).
   hxPage('arOpen', rows, 'render') → { rows: this page's slice, pager: '1 to 25 of N' + Previous/Next }. The page is kept
   for the page's life; a pager button sets it and calls the page's own draw function by name. */
/* A432 — 4.2: a home's "Needs you" line opens a list already filtered (?late=1, ?stage=pay). Read once from the address;
   the list says what it is showing, with "Show all" to drop it. */
function hxUrlFlag(name) { try { return new URLSearchParams(location.search || '').get(name) || ''; } catch (e) { return ''; } }
function hxFilterNote(text, clearCall) {
  return `<div class="hx-l-fnote" role="status"><span>${text}</span> <button type="button" class="link-btn" onclick="${clearCall}">Show all</button></div>`;
}
function hxUrlDrop(name) {
  try { const u = new URL(location.href); u.searchParams.delete(name); history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || '')); } catch (e) {}
}
const _hxPages = {};
function hxPage(key, rows, redraw) {
  const n = (rows || []).length, pages = Math.max(1, Math.ceil(n / HX_LIST_PAGE));
  let p = _hxPages[key] || 1; if (p > pages) p = pages; _hxPages[key] = p;
  const from = (p - 1) * HX_LIST_PAGE;
  const what = n ? `${from + 1} to ${Math.min(from + HX_LIST_PAGE, n)} of ${n}` : 'None';
  const pager = n <= HX_LIST_PAGE ? `<div class="hx-l-pager"><span class="hx-l-count">${what}</span></div>` : `<div class="hx-l-pager"><span class="hx-l-count" aria-live="polite">${what}</span>
    <button type="button" class="hx-l-pg" ${p <= 1 ? 'disabled' : ''} onclick="hxPageGo('${key}',${p - 1},'${redraw}')" aria-label="Previous page">‹ Previous</button>
    <button type="button" class="hx-l-pg" ${p >= pages ? 'disabled' : ''} onclick="hxPageGo('${key}',${p + 1},'${redraw}')" aria-label="Next page">Next ›</button></div>`;
  return { rows: (rows || []).slice(from, from + HX_LIST_PAGE), pager: pager, page: p, pages: pages };
}
function hxPageGo(key, p, redraw) { _hxPages[key] = Math.max(1, p); if (typeof window !== 'undefined' && typeof window[redraw] === 'function') window[redraw](); }
function hxPageReset(key) { delete _hxPages[key]; }

/* A432 — a detail window for a page that keeps its own table: a title, a body, and buttons. Buttons are
   [{ label, run, primary, danger }]; Close is always there. */
function hxDetail(title, body, buttons) {
  hxListMenuClose();
  let d = document.getElementById('hxListDetail');
  if (!d) { d = document.createElement('dialog'); d.id = 'hxListDetail'; d.className = 'hx-ask hx-l-detail'; document.body.appendChild(d); }
  const bs = (buttons || []).filter(Boolean);
  window.__hxDetailBtns = bs;
  const btn = (b, k) => `<button type="button" class="${b.primary ? 'hx-ask-ok' : 'hx-ask-no'}${b.danger ? ' danger' : ''}" onclick="__hxDetailRun(${k}, this)">${_hxlEsc(b.label)}</button>`;
  d.innerHTML = `<div class="hx-ask-in"><div class="hx-ask-t">${_hxlEsc(title)}</div><div class="hx-l-dbody">${body}</div>
    <div class="hx-ask-b">${bs.map((b, k) => b.primary ? '' : btn(b, k)).join('')}<button type="button" class="hx-ask-no" onclick="document.getElementById('hxListDetail').close()">Close</button>${
    bs.map((b, k) => b.primary ? btn(b, k) : '').join('')}</div></div>`;
  try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  d.onclick = e => { if (e.target === d) d.close(); };
  return d;
}
function hxDetailClose() { const d = document.getElementById('hxListDetail'); if (d && d.open && d.close) d.close(); }
function __hxDetailRun(k, el) {
  const b = (window.__hxDetailBtns || [])[k]; if (!b) return;
  if (!b.keepOpen) { const d = document.getElementById('hxListDetail'); if (d && d.close) d.close(); }
  b.run(el);
}

/** A label: value list for a detail view; blank values are left out. */
function hxListDL(pairs) {
  return '<dl class="hx-l-dl">' + (pairs || []).filter(p => p && p[1] !== '' && p[1] != null && p[1] !== '—')
    .map(p => `<dt>${_hxlEsc(p[0])}</dt><dd>${p[1]}</dd>`).join('') + '</dl>';
}

/* A432 — review 4.3: a page's warnings sit in ONE band at the top that folds, with a count, so they never push the list
   down. Closed by default; open or closed is remembered per page (localStorage hxWarn:<key>), so a list re-drawn by a
   filter keeps it as it was. n = how many things need someone; o.bad = red (something is wrong, not just to know);
   o.hint = the short line beside the count. Everything the page used to show stays inside, buttons included. */
function hxWarnBand(key, html, n, o) {
  o = o || {};
  if (!html) return '';
  let open = false;
  try { open = localStorage.getItem('hxWarn:' + key) === '1'; } catch (e) { open = false; }
  const what = n ? (n === 1 ? 'thing to check' : 'things to check') : 'notes on this list';
  return '<details class="hx-warn-band' + (o.bad ? ' bad' : '') + '" data-k="' + _hxlEsc(key) + '"' + (open ? ' open' : '') + ' ontoggle="hxWarnBandSave(this)">' +
    '<summary><span class="hx-wb-n">' + (n || 'i') + '</span><span class="hx-wb-t">' + _hxlEsc(what) + '</span>' +
    (o.hint ? '<span class="hx-wb-hint">' + _hxlEsc(o.hint) + '</span>' : '') + '</summary>' +
    '<div class="hx-wb-body">' + html + '</div></details>';
}
function hxWarnBandSave(el) { try { localStorage.setItem('hxWarn:' + el.getAttribute('data-k'), el.open ? '1' : '0'); } catch (e) {} }
