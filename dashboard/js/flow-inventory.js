/* flow-inventory.js — costed inventory CRUD */
let invData = [];
let invSession = null;
let invItemBook = false;    // A387 — each row links to its Item Book card once FlowAPI 194 is live
let invCanDelete = false;   // only admin/accounting may remove items; sales can add/edit only
let invReadOnly = false;    // management/director can view only (no add/edit/delete)
let invOrderedSet = new Set();   // Item Nos that appear in any Purchase Order (= "ordered already")
let invDetails = {};             // A319 — { itemId: {brand, category, fromScan, costPending} } for items the scanner created
let invTracked = null;            // A318 — { itemId: 1 } for items tracked piece by piece; null until the 159 backend answers

document.addEventListener('DOMContentLoaded', async () => {
  invSession = requireInventoryAccess();
  if (!invSession) return;
  invCanDelete = (invSession.role === 'admin' || invSession.role === 'accounting') && hxMayDelete();   // A399 — accounting no longer deletes
  invReadOnly = invSession.role === 'management' || invSession.role === 'director';
  renderNavbar('flow-inventory');
  // Sales can't open the rest of the flow — only show the flow sub-nav to admin/accounting.
  if (invCanDelete) renderFlowNav('flow-inventory.html');
  if (invSession.role === 'sales') {
    const note = document.getElementById('salesNote');
    if (note) note.style.display = '';
  }
  // Management/director view read-only — hide the add/edit form entirely.
  if (invReadOnly) {
    const form = document.getElementById('invFormCard');
    if (form) form.style.display = 'none';
    const add = document.getElementById('invAddTop'); if (add) add.hidden = true;   // A443 — it only scrolled to the hidden form
  } else {
    /* A273 — collapse the form so the catalogue below owns the screen and is the only thing that
       scrolls. Read-only roles skip this: their form is hidden outright, so there is nothing to
       collapse and the list already starts high. */
    flowFormToggleInit('Add Item', () => flowFitScroll('container'), 'invFormCard');
  }
  document.getElementById('currency').innerHTML = FLOW_CURRENCIES.map(c => `<option>${c}</option>`).join('');
  // Admin/accounting classify items (Stock vs Catalog); sales adds are always Catalog (quoting items).
  if (invCanDelete) document.getElementById('invTypeWrap').style.display = '';
  // A159: the duplicate report needs the v95 backend — hide the button until it's live.
  if (invCanDelete) {
    (typeof flowVersionAtLeast === 'function' ? flowVersionAtLeast(95) : Promise.resolve(false))
      .then(ok => { const b = document.getElementById('dupBtn'); if (b && ok) b.style.display = ''; })
      .catch(() => {});
  }
  await loadInventory(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  invLoadTracked();
});

/* A318 — which items the scanner tracks piece by piece. A secured read (it also carries the scanner's
   codes), so only admin/accounting ask; until the backend is 159 the switch simply does not appear. */
async function invLoadTracked() {
  if (!invCanDelete || typeof flowVersionAtLeast !== 'function') return;
  try {
    if (!(await flowVersionAtLeast(159))) return;
    const r = await postFlow('getScanContext', { mode: 'stockin' });
    if (r && r.success) { invTracked = r.tracked || {}; invDetails = r.details || {}; render(); }
  } catch (e) { /* the list works without it */ }
}
async function invToggleTracking(itemId) {
  const on = !(invTracked && invTracked[itemId]);
  const it = invData.filter(r => String(r.itemId) === itemId)[0];
  const name = it ? (it.description || it.itemNo || itemId) : itemId;
  if (!await flowConfirm(on
    ? 'Track ' + name + ' piece by piece?\n\nEvery piece received from now on gets its own label, and the scanner dispatches it by each piece\'s label. Pieces already on the shelf are registered from the scanner\'s Look up.'
    : 'Stop tracking ' + name + ' piece by piece? Pieces already registered keep their labels.')) return;
  try {
    const r = await postFlow('setItemTracking', { itemId: itemId, track: on });
    if (!r || !r.success) throw new Error((r && r.message) || 'Could not change tracking.');
    invTracked = Object.assign({}, invTracked || {});
    if (on) invTracked[itemId] = 1; else delete invTracked[itemId];
    render();
  } catch (e) { alert(e.message); }
}

async function loadInventory() {
  const c = document.getElementById('container');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    // Inventory + Purchase Orders in parallel; an item is "ordered already" when its Item No is on any PO.
    const [inv, po, ib] = await Promise.all([
      fetchFlow('getInventory'),
      fetchFlow('getPurchaseOrders').catch(() => ({ data: [] })),
      typeof flowItemBookOn === 'function' ? flowItemBookOn() : Promise.resolve(false)   // A387
    ]);
    invItemBook = !!ib;
    invData = (inv && inv.data) || [];
    invOrderedSet = new Set();
    ((po && po.data) || []).forEach(p => (p.items || []).forEach(it => {
      if (it && it.itemNo != null && String(it.itemNo).trim() !== '') invOrderedSet.add(String(it.itemNo).toLowerCase());
    }));
    render();
  } catch (e) {
    c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`;
  }
}

function invIsOrdered(r) { return invOrderedSet.has(String(r.itemNo).toLowerCase()); }

/* A304 — the Catalog alone holds ~900 rows; painting all of them on every keystroke was the jank.
   Each group shows 200 and offers the next 200 on request; a new search starts over. */
const _INV_PAGE = 200;
let invLimits = {}, invLastQ = null;
function invMore(key) { invLimits[key] = (invLimits[key] || _INV_PAGE) + _INV_PAGE; render(); }
/* A432 — the three views, the last one remembered. */
const INV_VIEWS = [['instock', 'In stock'], ['stock', 'All stock items'], ['catalog', 'Quotation catalog']];
function invViewGet() { try { const v = localStorage.getItem('invView'); return INV_VIEWS.some(x => x[0] === v) ? v : 'instock'; } catch (e) { return 'instock'; } }
function invViewSet(v) { try { localStorage.setItem('invView', v); } catch (e) {} if (typeof hxPageReset === 'function') hxPageReset('inv:' + v); render(); }
let invShown = {};

function render() {
  const q = (document.getElementById('search').value || '').toLowerCase();
  if (q !== invLastQ) { invLimits = {}; invLastQ = q; if (typeof hxPageReset === 'function') INV_VIEWS.forEach(v => hxPageReset('inv:' + v[0])); }
  const rows = invData.filter(r => !q || String(r.itemNo).toLowerCase().includes(q) || String(r.description).toLowerCase().includes(q));
  const c = document.getElementById('container');
  const fit = () => setTimeout(() => flowFitScroll('container'), 0);   // A273
  if (!rows.length) { c.innerHTML = '<p class="flow-empty">No items.</p>'; fit(); return; }
  /* A274 — two column sets, because the Catalog and the Stocks hold different things. Measured on
     the live 994: every one of the Catalog's 896 rows has zero balance, zero cost and zero total,
     so showing it five money columns was five columns of blanks on 90% of the table — and that,
     with 622-character descriptions, is what forced the horizontal scroll. Sales already saw a
     three-column list, so that view and the Catalog are now the same renderer. */
  const invSlim = invSession.role === 'sales';
  const actCol = invReadOnly ? '' : '<col class="c-act">';
  const actTh = invReadOnly ? '' : '<th></th>';   // read-only rows emit no <td>, so no <th> either

  const stockCols = `<colgroup><col class="c-item"><col><col class="c-onhand"><col class="c-cost">
      <col class="c-total">${actCol}</colgroup>`;
  const stockHead = `<th>Item No</th><th>Description</th><th class="num">On hand</th>
      <th>Cost / unit</th><th class="num">Total landed</th>${actTh}`;
  const listCols = `<colgroup><col class="c-item"><col>${actCol}</colgroup>`;
  const listHead = `<th>Item No</th><th>Description</th>${actTh}`;


  /* A432 — 4.1 / 4.6.7: one list at a time, "In stock" first (the stock with a balance), 25 a page. A search that finds
     nothing here says how many it finds in the other views, with a button to look there. */
  const typed = rows.some(r => r.type === 'Stock' || r.type === 'Catalog');
  const inView = (v, r) => !typed ? (v !== 'catalog') : v === 'catalog' ? r.type !== 'Stock' : v === 'instock' ? (r.type === 'Stock' && flowNum(r.balance) > 0) : r.type === 'Stock';
  const view = invViewGet();
  const list = rows.filter(r => inView(view, r));
  const counts = {}; INV_VIEWS.forEach(v => { counts[v[0]] = rows.filter(r => inView(v[0], r)).length; });
  const chips = `<div class="hx-chips inv-views" role="tablist" aria-label="Which items">${INV_VIEWS.map(v =>
    `<button type="button" class="hx-chip${v[0] === view ? ' on' : ''}" role="tab" aria-selected="${v[0] === view}" onclick="invViewSet('${v[0]}')">${v[1]} <span class="n">${counts[v[0]]}</span></button>`).join('')}</div>`;
  const units = list.reduce((t, r) => t + flowNum(r.balance), 0);
  const sub = view === 'catalog' ? 'items added while quoting; moved to Stocks once they reach a purchase order' : `${units.toLocaleString()} unit(s) on hand`;
  const pg = hxPage('inv:' + view, list, 'render');
  invShown = {}; pg.rows.forEach(r => { invShown[String(r.rowIndex)] = r; });
  const kind = view === 'catalog' || invSlim ? 'list' : 'stock';
  const elsewhere = !list.length && q ? INV_VIEWS.filter(v => v[0] !== view && counts[v[0]]) : [];
  c.innerHTML = chips + `<div class="inv-sub">${sub}</div>` + (list.length
    ? `<table class="flow-table inv-table hx-wide">${kind === 'stock' ? stockCols : listCols}
         <thead><tr>${kind === 'stock' ? stockHead : listHead}</tr></thead>
         <tbody>${pg.rows.map(kind === 'stock' ? invStockRow : invListRow).join('')}</tbody></table>${pg.pager}`
    : `<p class="flow-empty">None here${q ? ' for this search' : ''}.${elsewhere.map(v => ` <button type="button" class="link-btn" onclick="invViewSet('${v[0]}')">${counts[v[0]]} in ${v[1].toLowerCase()}</button>`).join('')}</p>`);
  fit();          // A273 — both branches above land here
}

/* A274 — one cell each for identity and description, shared by both row shapes. */
function invItemCell(r) {
  const no = String(r.itemNo || '').trim();
  // 618 of 994 items carry no real number; a muted dash reads better than the literal "N/A".
  return no && no.toUpperCase() !== 'N/A'
    ? `<td class="inv-item">${flowEsc(no)}</td>`
    : `<td class="inv-item inv-muted">—</td>`;
}

/* Clamped only when the text is long enough to need it (~2 lines at this width), so short rows are
   not given a pointer cursor and a "more" affordance that do nothing. The toggle is delegated from
   #container — 994 inline onclick attributes would be a lot of markup for one class flip. */
function invDescCell(r) {
  const d = String(r.description || '');
  const long = d.length > 120;
  return `<td><div class="inv-desc${long ? ' clamp' : ''}">${flowEsc(d)}</div>` +
    `${long ? '<span class="inv-more"></span>' : ''}` +
    (invItemBook && r.itemId ? `<a class="inv-card" href="${flowItemCardHref(r.itemId)}">Open card</a>` : '') + '</td>';   // A387
}

/* A432 — the row: Edit, and ••• for the rest (Delete, Label, Track pieces, the item card) in the item's window. */
function invActionsCell(r) {
  if (invReadOnly) return '';
  return `<td class="hx-l-act"><button type="button" class="hx-l-main" onclick='editItem(${r.rowIndex})'>Edit</button><button type="button" class="hx-l-more" aria-label="More for this item" onclick="invOpen(${r.rowIndex})">•••</button></td>`;
}
function invOpen(rowIndex) {
  const r = invShown[String(rowIndex)] || invData.filter(x => String(x.rowIndex) === String(rowIndex))[0];
  if (!r) return;
  const cur = String(r.currency || 'PHP').trim();
  hxDetail(String(r.itemNo || '').trim() && String(r.itemNo).toUpperCase() !== 'N/A' ? r.itemNo : 'Item', hxListDL([
    ['Item ID', flowEsc(r.itemId)], ['Description', flowEsc(r.description)], ['Type', flowEsc(r.type)],
    ['On hand', flowNum(r.balance) ? flowNum(r.balance).toLocaleString() : ''], ['Landed cost', flowNum(r.landedCost) ? flowMoney(r.landedCost, cur) : ''],
    ['Purchase price', flowNum(r.purchasePrice) ? flowMoney(r.purchasePrice, cur) : ''], ['Shipping', flowNum(r.shippingCost) ? flowMoney(r.shippingCost, cur) : ''],
    ['Total landed', flowNum(r.totalLanded) ? flowMoney(r.totalLanded, cur) : '']
  ]) + `<div class="pr-acts">${invActionsAll(r)}</div>`, []);
}
function invActionsAll(r) {
  return `${invItemBook && r.itemId ? `<a class="link-btn" href="${flowItemCardHref(r.itemId)}">Open card</a>` : ''}
      <button class="link-btn" onclick='hxDetailClose();editItem(${r.rowIndex})'>Edit</button>
      ${invCanDelete ? `<button class="link-btn del-btn" onclick='hxDetailClose();deleteItem(${r.rowIndex}, ${JSON.stringify(String(r.itemNo || ''))})'>Delete</button>` : ''}
      ${invCanDelete && r.itemId ? `<a class="link-btn" href="labels.html?items=${encodeURIComponent(String(r.itemId))}:1" title="Print the scanner label">Label</a>` : ''}
      ${invCanDelete && r.itemId && invTracked ? `<button type="button" class="link-btn inv-track${invTracked[r.itemId] ? ' on' : ''}" data-track="${flowEsc(String(r.itemId))}" title="Give every piece its own label">${invTracked[r.itemId] ? 'Tracked by piece' : 'Track pieces'}</button>` : ''}`;
}

/** Catalog + the sales slim view: identity only. No row here has a balance, cost or total. */
function invListRow(r) {
  return `<tr>${invItemCell(r)}${invDescCell(r)}${invActionsCell(r)}</tr>`;
}

/** Stocks: balance and cost matter, but only 10 of 98 rows carry any cost at all — so an item with
 *  none shows an empty cell rather than three zeros. */
function invStockRow(r) {
  const bal = flowNum(r.balance);
  const landed = flowNum(r.landedCost);
  const purch = flowNum(r.purchasePrice);
  const ship = flowNum(r.shippingCost);
  const total = flowNum(r.totalLanded);
  // Currency is PHP on all 994 rows today, so it gets no column — but say so inline if that changes.
  const cur = String(r.currency || 'PHP').trim();
  const curTag = cur && cur !== 'PHP' ? ` <span class="flow-badge" style="background:var(--hx-cyan-soft);color:var(--hx-cyan-ink);">${flowEsc(cur)}</span>` : '';

  const parts = [];
  if (purch) parts.push(`purchase ${flowMoney(purch, cur)}`);
  if (ship) parts.push(`shipping ${flowMoney(ship, cur)}`);
  const cost = landed || purch || ship
    ? `<div class="inv-cost"><span class="v">${flowMoney(landed || purch, cur)}</span>${curTag}
         ${parts.length ? `<span class="b">${parts.join(' · ')}</span>` : ''}</div>`
    : (invDetails[r.itemId] && invDetails[r.itemId].fromScan && invDetails[r.itemId].costPending
      ? '<span class="inv-scan-tag" title="Added from the warehouse scanner with no cost. Edit the item to fill in its cost.">From scanner · cost to fill</span>'   // A319
      : '<span class="inv-muted">—</span>');

  return `<tr>${invItemCell(r)}${invDescCell(r)}
    <td class="num" data-h="On hand">${bal ? bal.toLocaleString() : '<span class="inv-muted">—</span>'}</td>
    <td>${cost}</td>
    <td class="num" data-h="Total">${total ? flowMoney(total, cur) : '<span class="inv-muted">—</span>'}</td>
    ${invActionsCell(r)}</tr>`;
}

function editItem(rowIndex) {
  const r = invData.find(x => x.rowIndex === rowIndex);
  if (!r) return;
  // A273 — the form starts collapsed, so editing must open it or the click does nothing visible.
  if (typeof flowFormToggle === 'function') flowFormToggle(true);
  document.getElementById('rowIndex').value = r.rowIndex;
  document.getElementById('itemNo').value = r.itemNo;
  document.getElementById('description').value = r.description;
  document.getElementById('balance').value = r.balance;
  document.getElementById('purchasePrice').value = r.purchasePrice;
  document.getElementById('shippingCost').value = r.shippingCost;
  document.getElementById('currency').value = r.currency || 'PHP';
  document.getElementById('invType').value = (r.type === 'Catalog') ? 'Catalog' : 'Stock';
  // A158: editing — offer the explicit stock-adjustment opt-in (hidden when adding a new item).
  const adjWrap = document.getElementById('adjustBalanceWrap');
  const adj = document.getElementById('adjustBalance');
  if (adjWrap) adjWrap.style.display = '';
  if (adj) adj.checked = false;
  document.getElementById('formTitle').textContent = 'Edit Item ' + r.itemNo;
  document.getElementById('submitBtn').textContent = 'Save Changes';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
  document.getElementById('invForm').reset();
  document.getElementById('rowIndex').value = '';
  const adjWrap = document.getElementById('adjustBalanceWrap');
  if (adjWrap) adjWrap.style.display = 'none';    // A158: adding, not adjusting
  document.getElementById('formTitle').textContent = 'Add Item';
  document.getElementById('submitBtn').textContent = 'Add Item';
  document.getElementById('formMsg').style.display = 'none';
}

async function submitItem(e) {
  e.preventDefault();
  const btn = document.getElementById('submitBtn');
  const rowIndex = document.getElementById('rowIndex').value;
  const payload = {
    rowIndex,
    itemNo: document.getElementById('itemNo').value.trim(),
    description: document.getElementById('description').value.trim(),
    balance: document.getElementById('balance').value || 0,
    purchasePrice: document.getElementById('purchasePrice').value || 0,
    shippingCost: document.getElementById('shippingCost').value || 0,
    currency: document.getElementById('currency').value
  };
  // Only admin/accounting see the Type control; sales adds fall to the backend Catalog default.
  if (invCanDelete) payload.type = document.getElementById('invType').value;
  /* A158: on an EDIT the stored balance wins unless the user is deliberately adjusting stock — the form
     value is whatever was on screen when it loaded, so writing it back absolutely could roll back a
     receiving that landed in between. */
  if (rowIndex) {
    const adj = document.getElementById('adjustBalance');
    payload.adjustBalance = !!(adj && adj.checked);
  }
  btn.disabled = true; btn.textContent = 'Saving...';
  try {
    const res = await postFlow(rowIndex ? 'updateInventoryItem' : 'addInventoryItem', payload);
    if (!res.success) throw new Error(res.message || 'Failed.');
    flowMsg('formMsg', res.message, true);
    resetForm();
    await loadInventory(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (err) {
    flowMsg('formMsg', err.message, false);
  } finally {
    btn.disabled = false;
  }
}

async function deleteItem(rowIndex, itemNo) {
  if (!await flowConfirm('Delete this item?')) return;
  try {
    // A158: send the item number too — deleting by row position alone removes whatever has since
    // shifted into that slot if another user changed the list.
    const res = await postFlow('deleteInventoryItem', { rowIndex, itemNo: itemNo || '' });
    if (!res.success) throw new Error(res.message || 'Failed.');
    await loadInventory(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (err) { alert(err.message); }
}


/* A159 — items are auto-added when someone quotes an unlisted product, so near-duplicate entries
   accumulate (e.g. the same hex-key set entered twice). This reports them, grouped by normalised
   description; merging stays a human decision because it moves stock balances and cost history. */
async function findDuplicates() {
  const box = document.getElementById('dupReport');
  if (!box) return;
  box.style.display = '';
  box.innerHTML = '<div class="loading-overlay"><div class="spinner"></div><span>Scanning...</span></div>';
  flowFitScroll('container');        // A273 — the report just took height above the list
  try {
    const r = await fetchFlow('findDuplicateInventory');
    if (!r || !r.success) throw new Error((r && r.message) || 'Could not scan the catalogue.');
    const groups = (r.data || []);
    if (!groups.length) {
      box.innerHTML = '<p style="color:var(--hx-ink-3);padding:0.6rem 0;">No likely duplicates found — every item has a distinct description.</p>';
      return;
    }
    box.innerHTML = `
      <div style="margin:0.6rem 0 1rem;padding:0.8rem 1rem;border:1px solid var(--hx-hair);border-radius:10px;">
        <div style="font-weight:600;margin-bottom:0.5rem;">
          ${groups.length} possible duplicate${groups.length === 1 ? '' : ' groups'} · ${r.items} item${r.items === 1 ? '' : 's'}
        </div>
        <p style="color:var(--hx-ink-3);font-size:0.85rem;margin:0 0 0.7rem;">
          Same description, separate records. Nothing is merged automatically — merging moves stock and
          cost history, so decide per group and edit or delete the extra record yourself.
        </p>
        <table class="flow-table" style="min-width:640px;"><thead><tr>
          <th>Description</th><th>Item No</th><th>Item ID</th><th class="num">Balance</th><th class="num">Landed/Unit</th><th>Type</th>
        </tr></thead><tbody>${groups.map(g => g.items.map((it, k) => `
          <tr${k === 0 ? ' style="border-top:2px solid var(--hx-hair);"' : ''}>
            <td>${k === 0 ? flowEsc(it.description || '') : ''}</td>
            <td>${flowEsc(it.itemNo || '')}</td>
            <td style="font-family:monospace;font-size:0.8rem;color:var(--hx-ink-3);">${flowEsc(it.itemId || '—')}</td>
            <td class="num">${flowNum(it.balance)}</td>
            <td class="num">${flowMoney(it.landedCost, 'PHP')}</td>
            <td>${flowEsc(it.type || '')}</td>
          </tr>`).join('')).join('')}</tbody></table>
      </div>`;
  } catch (e) {
    box.innerHTML = `<p style="color:var(--hx-red);padding:0.6rem 0;">${flowEsc(e.message)}</p>`;
  }
}

// A273 — keep the locked list sized when the window changes.
window.addEventListener('resize', hxRaf(() => flowFitScroll('container')));   // A304: one measure per frame

/* A274 — expand a clamped description. Delegated so the markup stays clean across ~1,000 rows. */
document.addEventListener('click', function (e) {
  if (!e.target.closest) return;
  const tr = e.target.closest('[data-track]');                       // A318 — the per-piece switch
  if (tr) { invToggleTracking(tr.dataset.track); return; }
  // Either the clamped text itself or the "more" link beside it.
  const more = e.target.closest('.inv-more');
  const d = more ? more.previousElementSibling : e.target.closest('.inv-desc.clamp');
  if (!d || !d.classList.contains('clamp')) return;
  d.classList.toggle('open');
  flowFitScroll('container');        // the row just changed height
});

// A304 — the search box re-rendered the whole list on every keystroke; now once the typing pauses.
const renderDebounced = (typeof hxDebounce === 'function') ? hxDebounce(render, 150) : render;
