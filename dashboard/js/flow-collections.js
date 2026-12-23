/* flow-collections.js — client payments to us: per-invoice/SO collection status + the payment ledger,
   filterable per sales order / client / month / year. (AR Aging is where collections are recorded.) */
let colData = [];   // collection ledger rows
let arData = [];    // AR (per-invoice receivable) rows
let colSession = null;
let colCanVoid = false;   // A158: voiding needs the v94 backend (gated so it can't 'Unknown action')
let colViewer = false;    // A231: management looks, does not touch
let colO2C = false;       // A426 G3 — on when getARAging says o2c: both lists add a Days late column
/** A426 — days late in words: a dash when the server sent none, 'on time' at 0. */
function colLate(n) {
  if (n === undefined || n === null || n === '') return '<span style="color:var(--hx-ink-3);">—</span>';
  n = flowNum(n);
  return n > 0 ? `<b>${n} day${n === 1 ? '' : 's'}</b>` : '<span style="color:var(--hx-ink-3);">on time</span>';
}

document.addEventListener('DOMContentLoaded', async () => {
  colSession = requireFlowOperations();                 // A231 — management admitted as a viewer
  if (!colSession) return;
  colViewer = isFlowViewerRole(colSession);
  flowSetViewerOnly(colViewer);
  renderNavbar('flow-collections');
  renderFlowNav('flow-collections.html');
  try { colCanVoid = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(94) : false; }
  catch (e) { colCanVoid = false; }
  /* A231 — the only write on this page is Void, and it already had a gate. Folding the viewer into
     that same flag rather than adding a second test at the render site keeps ONE condition deciding
     whether the button exists; two would eventually disagree. */
  if (colViewer) colCanVoid = false;
  if (colViewer) { const nb = document.getElementById('colNewBtn'); if (nb) nb.hidden = true; }   // A429 — management only looks
  ['fSO', 'fClient', 'fYear', 'fMonth'].forEach(id => document.getElementById(id).addEventListener('change', () => { if (typeof hxPageReset === 'function') { hxPageReset('colAr'); hxPageReset('colLed'); } render(); }));
  colTab(null);   // A432 — the tab last opened
  document.getElementById('fcList').addEventListener('click', (e) => { const b = e.target.closest('[data-ack]'); if (b) ackField(b); });
  loadField();
  await loadCollections();
});

/* ── A323 · From the field ─────────────────────────────────────────────────────────────────────
   Payments the director recorded on his phone. They are already in the ledger below (and in AR
   Aging and the books); this is where accounting or admin say "we have it" — the cheque or cash is
   in the office, or the transfer is in the bank. Management sees them, read-only. The panel stays
   hidden until FlowAPI 164 answers. */
const FC_ACK_ROLES = ['accounting', 'admin'];
async function loadField() {
  const box = document.getElementById('field');
  let r;
  try { r = await postFlow('getFieldCollectionNotices', { includeRecent: true }); } catch (e) { return; }
  if (!r || !r.success) return;
  /* A429 — the box is for something to act on. With nothing waiting and nothing acknowledged this week it is not
     drawn at all (it sat on every visit saying "Nothing waiting"); a link straight to it still shows it. */
  if (!r.items.length && !(r.recent || []).length && location.hash !== '#field') { box.hidden = true; return; }
  box.hidden = false;
  const canAck = FC_ACK_ROLES.indexOf(String(colSession.role || '').toLowerCase()) !== -1 && !colViewer;
  document.getElementById('fcMeta').textContent = r.items.length ? r.items.length + ' to acknowledge' : 'Nothing waiting';
  document.getElementById('fcList').innerHTML = r.items.length ? r.items.map(b => _fcCard(b, canAck)).join('')
    : '<div class="fc-empty">Every collection from the field has been acknowledged.</div>';
  const recent = r.recent || [];
  document.getElementById('fcRecentBox').hidden = !recent.length;
  document.getElementById('fcRecent').innerHTML = recent.map(b => _fcCard(b, false)).join('');
  if (location.hash === '#field') box.scrollIntoView({ block: 'start' });
}
function _fcCard(b, canAck) {
  const when = new Date(b.at), time = isNaN(when) ? flowDate(b.date) : when.toLocaleString('en-PH', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const pdc = b.method === 'Cheque' && b.chequeDate && b.chequeDate > b.date;
  const how = b.method === 'Cheque'
    ? 'Cheque #' + flowEsc(b.chequeNo) + (b.chequeBank ? ' · ' + flowEsc(b.chequeBank) : '') + (b.chequeDate ? ' · dated ' + flowEsc(flowDate(b.chequeDate)) : '') + (pdc ? ' · <b>post-dated</b>' : '')
    : flowEsc(b.method) + (b.reference ? ' · ref ' + flowEsc(b.reference) : '');
  const lines = b.lines.map(l => `${flowEsc(l.invNo)} ${flowMoney(l.received, 'PHP')}${l.ewt ? ' + ' + flowMoney(l.ewt, 'PHP') + ' withheld' : ''}`).join(' · ');
  const state = b.status === 'New' ? '' : `<div class="fc-state">${b.status === 'Acknowledged' ? 'Acknowledged by ' + flowEsc(b.acknowledgedBy) + (b.acknowledgeNote ? ' — ' + flowEsc(b.acknowledgeNote) : '') : 'Undone'}</div>`;
  return `<div class="fc-card" data-batch="${flowEsc(b.batchNo)}">
    <div class="fc-top"><b>${flowEsc(b.customer)}</b><span class="fc-amt">${flowMoney(b.received, 'PHP')}</span></div>
    <div class="fc-line">${how}</div>
    <div class="fc-line">${b.method === 'Bank Transfer' ? 'Received in' : 'Where it is'}: <b>${flowEsc(b.depositedToName)}</b> · received ${flowEsc(flowDate(b.date))}</div>
    <div class="fc-line fc-dim">${lines}</div>
    <div class="fc-line fc-dim">${flowEsc(b.by)} · ${flowEsc(time)} · ${flowEsc(b.batchNo)}${b.photoIds.length ? ' · ' + b.photoIds.length + ' photo' + (b.photoIds.length === 1 ? '' : 's') + ' on the invoice' : ''}</div>
    ${b.noProof ? '<div class="fc-warn">No proof of collection on file yet — ask for the official receipt or a photo.</div>' : ''}
    ${b.notes ? `<div class="fc-line">Note: ${flowEsc(b.notes)}</div>` : ''}
    ${state}
    ${canAck && b.status === 'New' ? `<div class="fc-act"><button type="button" class="btn btn-sm btn-primary primary" data-ack="${flowEsc(b.batchNo)}">Acknowledge…</button></div>` : ''}
  </div>`;
}
async function ackField(btn) {
  /* A432 — the note is asked in the portal's window (no field on the card). Cancel leaves it unacknowledged. */
  const note = await flowPrompt('Acknowledge ' + btn.dataset.ack + '. A note, if any (for example: cheque in the office):', '');
  if (note === null) return;
  btn.disabled = true;
  try {
    const r = await postFlow('acknowledgeFieldCollection', { batchNo: btn.dataset.ack, note: note.trim() });
    if (!r || !r.success) throw new Error((r && r.message) || 'Not acknowledged.');
    flowMsg('fcMsg', r.message, true);
    await loadField();
    if (typeof flowRefreshActions === 'function') flowRefreshActions();
  } catch (e) { flowMsg('fcMsg', e.message, false); btn.disabled = false; }
}

async function loadCollections() {
  document.getElementById('container').innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const [cols, ars] = await Promise.all([
      fetchFlow('getCollections').catch(() => ({ data: [] })),
      fetchFlow('getARAging').catch(() => ({ data: [] })),
    ]);
    colData = (cols && cols.data) || [];
    arData = (ars && ars.data) || [];
    colO2C = !!(ars && ars.o2c);   // A426
    buildFilterOptions();
    render();
  } catch (e) {
    document.getElementById('container').innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`;
  }
}

function _yr(d) { const s = flowDate(d); return s ? s.slice(0, 4) : ''; }
function _mo(d) { const s = flowDate(d); return s ? s.slice(5, 7) : ''; }

function buildFilterOptions() {
  const fill = (id, vals) => {
    const sel = document.getElementById(id), cur = sel.value, first = sel.options[0].outerHTML;
    sel.innerHTML = first + Array.from(new Set(vals)).filter(Boolean).sort().map(v =>
      `<option value="${flowEsc(v)}"${v === cur ? ' selected' : ''}>${flowEsc(v)}</option>`).join('');
  };
  fill('fSO', [...colData.map(c => c.soNo), ...arData.map(a => a.soNo)]);
  fill('fClient', [...colData.map(c => c.customer), ...arData.map(a => a.customer)]);
  fill('fYear', [...colData.map(c => _yr(c.date)), ...arData.map(a => _yr(a.createdAt))]);
}

function resetFilters() {
  ['fSO', 'fClient', 'fYear', 'fMonth'].forEach(id => { document.getElementById(id).value = ''; });
  render();
}

function _f() {
  return {
    so: document.getElementById('fSO').value, cl: document.getElementById('fClient').value,
    yr: document.getElementById('fYear').value, mo: document.getElementById('fMonth').value,
  };
}
function _filteredCols() {
  const { so, cl, yr, mo } = _f();
  return colData.filter(c => (!so || String(c.soNo) === so) && (!cl || String(c.customer) === cl) &&
    (!yr || _yr(c.date) === yr) && (!mo || _mo(c.date) === mo));
}
function _filteredAR() {
  const { so, cl, yr, mo } = _f();
  return arData.filter(a => (!so || String(a.soNo) === so) && (!cl || String(a.customer) === cl) &&
    (!yr || _yr(a.createdAt) === yr) && (!mo || _mo(a.createdAt) === mo));
}

/* A268 — both lists are sized to the window after every render, so the page itself does not
   scroll. Wrapped rather than edited inline because _renderLists has early returns on the two
   empty states and the fit has to happen on every path. */
function render() {
  try { _renderLists(); }
  finally { setTimeout(() => flowFitScroll(['arContainer', 'container'], { share: 0.4 }), 0); }
}

function _renderLists() {
  const cols = _filteredCols();
  const ars = _filteredAR();

  // ── KPIs ──
  const collected = cols.reduce((s, c) => s + flowNum(c.amount), 0);
  const outstanding = ars.reduce((s, a) => s + flowNum(a.outstanding), 0);
  const pending = ars.filter(a => (a.status || '').toLowerCase() !== 'paid').length;
  const clients = new Set([...cols.map(c => c.customer), ...ars.map(a => a.customer)].filter(Boolean));
  document.getElementById('kpiOut').textContent = flowMoney(outstanding, 'PHP');
  document.getElementById('kpiTotal').textContent = flowMoney(collected, 'PHP');
  document.getElementById('kpiPending').textContent = pending;
  document.getElementById('kpiClients').textContent = clients.size;
  document.getElementById('kpiCount').textContent = `· ${cols.length} payment(s)`;

  // ── Receivables — invoice status ──
  const arC = document.getElementById('arContainer');
  if (!ars.length) {
    arC.innerHTML = '<p class="flow-empty">No receivables match the filters. Issue an invoice to create one.</p>';
  } else {
    const tAmt = ars.reduce((s, a) => s + flowNum(a.amountPHP), 0);
    const tCol = ars.reduce((s, a) => s + flowNum(a.collectedPHP), 0);
    const tOut = ars.reduce((s, a) => s + flowNum(a.outstanding), 0);
    /* A432 — open ones first, then newest; 25 a page; the totals cover every receivable the filters keep. The invoice,
       order and amounts are in the details a row click opens. */
    const sorted = ars.slice().sort((a, b) => (flowNum(b.outstanding) > 0.005) - (flowNum(a.outstanding) > 0.005)
      || String(flowDate(b.createdAt) || '').localeCompare(String(flowDate(a.createdAt) || '')) || String(b.arNo).localeCompare(String(a.arNo), undefined, { numeric: true }));
    const pg = hxPage('colAr', sorted, 'render');
    colArShown = pg.rows;
    arC.innerHTML = `<table class="flow-table hx-l-table"><thead><tr>
      <th>AR No</th><th>Customer</th><th class="num">Amount</th><th class="num">Collected</th>
      <th class="num">Outstanding</th><th>Status</th>${colO2C ? '<th class="num">Days late</th>' : ''}</tr></thead><tbody>${pg.rows.map((a, i) => `
      <tr class="hx-l-row" tabindex="0" onclick="colArOpen(${i})" onkeydown="if(event.key==='Enter'){colArOpen(${i})}"><td>${flowEsc(a.arNo)}<div class="ar-sub">${flowEsc(a.invNo)}</div></td><td class="hx-l-wrap">${flowEsc(a.customer)}</td>
      <td class="num">${flowMoney(a.amountPHP, 'PHP')}</td><td class="num">${flowMoney(a.collectedPHP, 'PHP')}</td>
      <td class="num">${flowMoney(a.outstanding, 'PHP')}</td><td>${flowStatusBadge(a.status)}</td>${colO2C ? `<td class="num">${flowNum(a.outstanding) > 0.005 ? colLate(a.daysLate) : ''}</td>` : ''}</tr>`).join('')}
      <tr style="font-weight:700;"><td colspan="2">Total (${ars.length})</td><td class="num">${flowMoney(tAmt, 'PHP')}</td>
      <td class="num">${flowMoney(tCol, 'PHP')}</td><td class="num">${flowMoney(tOut, 'PHP')}</td><td${colO2C ? ' colspan="2"' : ''}></td></tr>
      </tbody></table>${pg.pager}`;
  }

  // ── Collection ledger ──
  const c = document.getElementById('container');
  if (!cols.length) { c.innerHTML = '<p class="flow-empty">No collections match the filters.</p>'; return; }
  /* A432 — newest first, 25 a page; the order, reference and notes are in the details (where Void is). */
  const sorted = cols.slice().sort((a, b) => String(flowDate(b.date) || '').localeCompare(String(flowDate(a.date) || ''))
    || String(b.collectionNo).localeCompare(String(a.collectionNo), undefined, { numeric: true }));
  const pg = hxPage('colLed', sorted, 'render');
  colLedShown = pg.rows;
  c.innerHTML = `<table class="flow-table hx-l-table"><thead><tr>
    <th>Collection No</th><th>Date</th>${colO2C ? '<th class="num">Days late</th>' : ''}<th>AR / INV</th><th>Customer</th>
    <th class="num">Amount</th><th>Method</th></tr></thead><tbody>${pg.rows.map((r, i) => `
    <tr class="hx-l-row" tabindex="0" onclick="colLedOpen(${i})" onkeydown="if(event.key==='Enter'){colLedOpen(${i})}"><td>${flowEsc(r.collectionNo)}</td><td>${flowDate(r.date)}</td>${colO2C ? `<td class="num">${colLate(r.daysLate)}</td>` : ''}<td>${flowEsc(r.arNo)} · ${flowEsc(r.invNo)}</td>
    <td>${flowEsc(r.customer)}</td>
    <td class="num">${flowMoney(r.amount, 'PHP')}</td><td>${flowEsc(r.method)}</td></tr>`).join('')}
    <tr style="font-weight:700;"><td colspan="${colO2C ? 5 : 4}">Total (${cols.length})</td><td class="num">${flowMoney(collected, 'PHP')}</td><td></td></tr>
    </tbody></table>${pg.pager}`;
}

/* A432 — 4.7: the two lists as two tabs; the last one opened is remembered. */
let colArShown = [], colLedShown = [];
function colTab(which) {
  if (!which) { try { which = localStorage.getItem('colTab') || 'ar'; } catch (e) { which = 'ar'; } }
  try { localStorage.setItem('colTab', which); } catch (e) {}
  const ar = which !== 'ledger';
  const set = (id, on) => { const el = document.getElementById(id); if (el) { el.classList.toggle('on', on); el.setAttribute('aria-selected', on ? 'true' : 'false'); } };
  set('colTabAr', ar); set('colTabLed', !ar);
  const a = document.getElementById('colCardAr'), l = document.getElementById('colCardLed');
  if (a) a.hidden = !ar; if (l) l.hidden = ar;
  setTimeout(() => flowFitScroll(['arContainer', 'container'], { share: 0.4 }), 0);
}
function colArOpen(i) {
  const a = colArShown[i]; if (!a) return;
  hxDetail('Receivable ' + a.arNo, hxListDL([
    ['Invoice', flowEsc(a.invNo)], ['Sales order', flowSoLink(a.soNo)], ['Customer', flowEsc(a.customer)],
    ['Amount', flowMoney(a.amountPHP, 'PHP')], ['Collected', flowMoney(a.collectedPHP, 'PHP')], ['Outstanding', flowMoney(a.outstanding, 'PHP')],
    ['Status', flowEsc(a.status)], ['Due date', a.dueDate ? flowDate(a.dueDate) : ''], ['Notes', flowEsc(a.notes)]
  ]), [{ label: 'Open in AR aging', primary: true, run: () => { location.href = 'flow-ar-aging.html'; } }]);
}
function colLedOpen(i) {
  const r = colLedShown[i]; if (!r) return;
  hxDetail('Collection ' + r.collectionNo, hxListDL([
    ['Date', flowDate(r.date)], ['Receivable', flowEsc(r.arNo)], ['Invoice', flowEsc(r.invNo)], ['Sales order', flowSoLink(r.soNo)],
    ['Customer', flowEsc(r.customer)], ['Amount', flowMoney(r.amount, 'PHP')], ['Method', flowEsc(r.method)],
    ['Reference', flowEsc(r.reference)], ['Notes', flowEsc(r.notes)]
  ]), [colCanVoid ? { label: 'Void', danger: true, run: () => voidCollectionAction(String(r.collectionNo)) } : null]);
}

/* A158 — reverse a collection entered in error (wrong receivable, wrong amount, duplicate).
   There was no way to undo one: correctCollection can re-split a payment between cash and withholding
   tax, but not un-record it, so the only remedy was editing the sheet by hand. The row is kept and
   marked, and the parent receivable's collected total and status are recomputed. */
async function voidCollectionAction(collectionNo) {
  const reason = await flowPrompt(`Void collection ${collectionNo}?\n\nThe row is kept for the audit trail and the receivable is recalculated.\n\nReason:`, '');
  if (reason === null) return;
  if (!reason.trim()) { alert('A reason is required to void a collection.'); return; }
  try {
    const payload = { collectionNo, reason: reason.trim() };
    let res = await postFlow('voidCollection', payload);
    /* A248 — THE SERVER OFFERS A CONFIRM AND THIS NEVER ANSWERED IT.
       A207 warns before reversing cash that a commission claim is already holding, naming the peso
       impact, and its own comment is explicit: "The void is never blocked: accounting has a
       legitimate correction to make and must be able to make it." But this handler treated the
       needsConfirm reply as a failure and alert()ed it as an error, so any collection held by a
       claim was UN-VOIDABLE from the app — the opposite of what the server intends, and with no way
       for the user to tell the difference between "confirm this" and "you cannot do this".
       flow-ar-aging.js:200 has always done this correctly for its own overCollect confirm. */
    if (res && !res.success && res.needsConfirm === 'commissionClaimed') {
      if (!await flowConfirm(res.message + '\n\nVoid it anyway?')) return;
      res = await postFlow('voidCollection', Object.assign({}, payload, { confirmCommissionImpact: true }));
    }
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not void this collection.');
    alert(res.message);
    await loadCollections();
  } catch (e) { alert(e.message); }
}

// A268 — keep the locked list sized when the window changes.
window.addEventListener('resize', hxRaf(() => flowFitScroll(['arContainer', 'container'], { share: 0.4 })));   // A304: one measure per frame
