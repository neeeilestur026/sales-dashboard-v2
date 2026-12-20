/* ═══════════════════════════════════════════════════════════════════════════
   flow-ledger-view.js — shared open/history split, period filter and reconciliation
   for the ledger-style pages: AP Aging, AR Aging, Payment Requests, Other Payables.

   The rule these pages must obey (A157): THE HEADLINE TOTALS COVER EXACTLY THE OPEN ROWS
   THE TABLE LISTS. Settled and legacy records are still listed — inside a collapsed history
   block carrying its own subtotal — but they never enter the headline. Every open table also
   prints a totals footer, so the column visibly adds up to the KPI instead of being taken on
   trust. Before this, each page computed its cards in a one-shot inline script that did its
   own second fetch and never re-ran after an edit, so the cards could sit stale and disagree
   with the very rows underneath them.

   The period filter runs on the field each page actually populates — that differs per page
   (AR's createdAt is only the import stamp, AP's dueDate is mostly blank), so the caller
   passes the field and the label says which one it is.
   ═══════════════════════════════════════════════════════════════════════════ */

function _lvNum(v) { return hxNum(v); }
function _lvEsc(s) { return hxEsc(s); }
function _lvMoney(v) { return (typeof flowMoney === 'function') ? flowMoney(v, 'PHP') : '₱' + _lvNum(v).toFixed(2); }

/** 'YYYY-MM' for a date cell, tolerating ISO strings, Date objects and blanks. */
function flowLedgerYM(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})/);
  if (m) return m[0];
  const d = new Date(s);
  if (isNaN(d)) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

/** Build the Year/Month <select> options from the rows themselves, newest first. */
function flowLedgerBuildPeriod(rows, dateField, yearId, monthId) {
  const ySel = document.getElementById(yearId), mSel = document.getElementById(monthId);
  if (!ySel) return;
  const years = {};
  (rows || []).forEach(r => { const ym = flowLedgerYM(r[dateField]); if (ym) years[ym.slice(0, 4)] = 1; });
  const list = Object.keys(years).sort((a, b) => b.localeCompare(a));
  const keepY = ySel.value;
  ySel.innerHTML = '<option value="">All years</option>' + list.map(y => `<option value="${y}">${y}</option>`).join('');
  if (keepY && (keepY === '' || list.indexOf(keepY) >= 0)) ySel.value = keepY;
  if (mSel && !mSel.options.length) {
    const M = ['01','02','03','04','05','06','07','08','09','10','11','12'];
    const N = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    mSel.innerHTML = '<option value="">All months</option>' + M.map((m, i) => `<option value="${m}">${N[i]}</option>`).join('');
  }
}

/** Apply the period filter. Rows with no date survive an "All years" view but are excluded
 *  once a specific period is chosen — hiding them silently would break total-equals-list. */
function flowLedgerFilterPeriod(rows, dateField, yearId, monthId) {
  const y = (document.getElementById(yearId) || {}).value || '';
  const m = (document.getElementById(monthId) || {}).value || '';
  if (!y && !m) return (rows || []).slice();
  return (rows || []).filter(r => {
    const ym = flowLedgerYM(r[dateField]);
    if (!ym) return false;
    if (y && ym.slice(0, 4) !== y) return false;
    if (m && ym.slice(5, 7) !== m) return false;
    return true;
  });
}

/** Split into what is still in play and what is finished, using the page's own predicate. */
function flowLedgerSplit(rows, isOpen) {
  const open = [], history = [];
  (rows || []).forEach(r => (isOpen(r) ? open : history).push(r));
  return { open, history };
}

/**
 * The collapsed history block. Kept a <details> so it is one click away and prints expanded,
 * and its summary carries the count and subtotal so the money is never invisible — just
 * deliberately outside the headline.
 */
function flowLedgerHistoryBlock(opts) {
  const { title, count, subtotalLabel, subtotal, tableHtml } = opts;
  if (!count) return '';
  return `<details class="lv-hist">
    <summary class="lv-hist-sum">
      <span class="lv-hist-t">${_lvEsc(title)}</span>
      <span class="lv-hist-n">${count} record${count === 1 ? '' : 's'}</span>
      ${subtotalLabel ? `<span class="lv-hist-v">${_lvEsc(subtotalLabel)} ${_lvMoney(subtotal)}</span>` : ''}
      <span class="lv-hist-note">not included in the totals above</span>
    </summary>
    <div class="lv-hist-body">${tableHtml}</div>
  </details>`;
}

/** Totals footer for an open table: the on-screen proof that the column equals the KPI. */
function flowLedgerFootRow(cells, colCount, label) {
  // cells: [{ at: <0-based column index>, value: '<html>' }]; label: A432 — "Total (all 43 open)" when the list is paged
  const tds = [];
  for (let i = 0; i < colCount; i++) {
    const hit = cells.find(c => c.at === i);
    tds.push(hit ? `<td class="num lv-foot-v">${hit.value}</td>` : (i === 0 ? `<td class="lv-foot-l">${label ? _lvEsc(label) : 'Total (listed above)'}</td>` : '<td></td>'));
  }
  return `<tr class="lv-foot">${tds.join('')}</tr>`;
}

/* A336 — the open rows of an aging list, as <tbody> markup. Classic: exactly the rows and the foot,
   as before. Under the Ledger look: grouped by how late they are (the KPI buckets: over 60, 31 to 60,
   1 to 30 days late, not yet due), oldest first, each group headed by its count and what is still
   owed, and the foot in a body of its own.
   o: { due: r => the due date, owed: r => the amount still owed, cols: column count, foot: html } */
function flowLedgerGroupedBody(rows, rowHtml, o) {
  if (!window.hxSkinOn) return `<tbody>${rows.map(rowHtml).join('')}${o.foot || ''}</tbody>`;
  const today = new Date();
  const late = r => { const d = o.due(r) ? new Date(flowDate(o.due(r))) : null; return d && !isNaN(d) ? Math.floor((today - d) / 86400000) : 0; };
  const GROUPS = [['Over 60 days late', d => d > 60], ['31 to 60 days late', d => d > 30 && d <= 60], ['1 to 30 days late', d => d > 0 && d <= 30], ['Not yet due', d => d <= 0]];
  return GROUPS.map(([label, inGroup], i) => {
    const rs = rows.filter(r => inGroup(late(r))).sort((a, b) => late(b) - late(a));
    if (!rs.length) return '';
    const owed = rs.reduce((t, r) => t + o.owed(r), 0);
    return `<tbody class="l-grp-body"><tr class="l-grp"><th colspan="${o.cols}" scope="rowgroup"><span class="l-grp-h">`
      + `<span class="l-grp-l${i < 3 ? ' l-late' : ''}">${label}</span><span class="l-grp-n">${rs.length}</span>`
      + `<span class="l-grp-sum">${flowMoney(owed, 'PHP')} outstanding</span></span></th></tr>${rs.map(rowHtml).join('')}</tbody>`;
  }).join('') + (o.foot ? `<tbody>${o.foot}</tbody>` : '');
}

/** Shared styles, injected once. */
function flowLedgerInjectCss() {
  if (document.getElementById('lvCss')) return;
  const s = document.createElement('style');
  s.id = 'lvCss';
  s.textContent = [
    '.lv-filter{display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;margin-bottom:0.75rem;}',
    '.lv-filter label{font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--hx-ink-3);}',
    '.lv-filter select{padding:0.35rem 0.55rem;border-radius:8px;border:1px solid var(--hx-hair);background:var(--hx-card);font-size:0.82rem;}',
    '.lv-filter .lv-basis{font-size:0.72rem;color:var(--hx-ink-3);}',
    '.lv-sec-title{font-size:0.78rem;font-weight:700;color:var(--hx-ink);margin:0 0 0.4rem;}',
    '.lv-sec-title .lv-sub{font-weight:500;color:var(--hx-ink-3);}',
    '.lv-foot td{font-weight:800;background:var(--hx-navy-soft);color:var(--hx-navy-text);border-top:2px solid var(--hx-navy);}',
    '.lv-foot .lv-foot-l{text-transform:uppercase;font-size:0.7rem;letter-spacing:0.05em;}',
    '.lv-hist{margin-top:1rem;border:1px solid var(--hx-hair);border-radius:10px;overflow:hidden;background:var(--hx-card);}',
    '.lv-hist-sum{cursor:pointer;list-style:none;display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap;padding:0.6rem 0.85rem;background:var(--hx-inset);font-size:0.82rem;}',
    '.lv-hist-sum::-webkit-details-marker{display:none;}',
    '.lv-hist-sum::before{content:"▸";color:var(--hx-ink-3);transition:transform .15s;}',
    'details[open] .lv-hist-sum::before{transform:rotate(90deg);}',
    '.lv-hist-t{font-weight:700;color:var(--hx-ink);}',
    '.lv-hist-n{font-size:0.72rem;font-weight:700;color:var(--hx-warn);background:var(--hx-warn-soft);border-radius:999px;padding:0.05rem 0.5rem;}',
    '.lv-hist-v{font-weight:700;font-variant-numeric:tabular-nums;color:var(--hx-ink-2);}',
    '.lv-hist-note{margin-left:auto;font-size:0.72rem;color:var(--hx-ink-3);font-style:italic;}',
    '.lv-hist-body{padding:0.5rem 0.6rem 0.7rem;overflow-x:auto;}',
    '.lv-warn{color:var(--hx-red);font-weight:700;}',
    '@media print{.lv-hist-body{display:block !important;}}',
  ].join('');
  document.head.appendChild(s);
}
