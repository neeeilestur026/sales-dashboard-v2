/* flow-invoices-o2c.js — A426 · order to collection (FlowAPI 205) on the Invoices page.

   Fetched by flow-invoices.js (loadSOOptions → loadLib) ONLY when getSalesOrders answers o2c: true, so with the
   switch off this file is never loaded and the page is exactly what it was. It uses the page's own state
   (ivO2c, ivDrs, ivDrNo, ivRcvd, ivCurrent, ivSession, ivViewer) and helpers (renderItems, recalc, ivIsNew).

   1. THE DELIVERY AN INVOICE BILLS. A new-way order (orderWay 'new') is invoiced per delivery: a picker above the
      lines lists the order's live deliveries (getDeliveries) with their date, lines, whether the signed receipt is
      on file and whether an invoice already bills them. Picking one fills the invoice lines from it and the save
      sends drNo. "No delivery receipt" puts the order's lines back; the server then asks the reason
      (invoiceWithoutDelivery) through the existing reason dialog. A legacy order shows nothing new.
   2. THE DAY THE CLIENT RECEIVED IT. A "Client received" column in the invoice list (setInvoiceReceived). The
      date comes from the receivables read, because getInvoices does not carry it. Accounting and admin enter it,
      management reads it; it can be changed, never cleared (the server has no "unset"). */

/* ── 1 · the delivery a new order's invoice bills ───────────────────────────────────────────────── */

/** Show (or hide) the picker for order s. keep: the delivery to keep picked when the list is read again. */
async function ivDrLoad(s, fresh, keep) {
  ivDrs = []; ivDrNo = keep === undefined ? null : keep;
  let box = document.getElementById('ivDrBlock');
  if (!ivIsNew(s)) { if (box) box.hidden = true; return; }
  if (!box) {   // built on first use, just above the lines
    ivO2cStyle();
    box = document.createElement('div'); box.id = 'ivDrBlock'; box.className = 'ivdr';
    const t = document.querySelector('#formCard .flow-items'); t.parentNode.insertBefore(box, t);
  }
  box.hidden = false;
  box.innerHTML = '<b>Delivery receipt</b><div class="flow-guide-line">Reading the deliveries…</div>';
  let list = null;
  try { const r = await fetchFlow('getDeliveries', { soNo: s.soNo }, { fresh: !!fresh }); list = (r && r.data) || []; } catch (e) { /* below */ }
  if (ivCurrent !== s) return;   // another order was picked meanwhile
  ivDrs = (list || []).filter(d => d.status !== 'Void');
  if (ivDrNo && !ivDrs.some(d => d.drNo === ivDrNo)) ivDrNo = null;
  ivDrRender(!list);
}

/** A delivery's quantities onto the order's lines: by Item ID when both carry one, else by name (case and spaces
 *  aside). A line the order repeats is filled in turn up to what it ordered; the last of them takes the rest.
 *  → { qtys: [per order line], unmatched: [names of delivered lines no order line fits] } */
function ivDrQtys(lines, drItems) {
  /* A427 F1 — the server's order: Item ID when both carry one, else the item code (not N/A), else the name */
  const nm = x => String((x && x.itemName) || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const code = x => { const c = String((x && x.itemNo) || '').trim().toLowerCase(); return /^(n\/?a|-+|tba|none)?$/.test(c) ? '' : c; };
  const same = (l, d) => (l.itemId && d.itemId) ? String(l.itemId) === String(d.itemId)
    : (code(l) && code(d)) ? code(l) === code(d) : nm(l) === nm(d);
  const qtys = (lines || []).map(() => 0), unmatched = [];
  (drItems || []).forEach(d => {
    const at = lines.map((l, i) => (same(l, d) ? i : -1)).filter(i => i >= 0);
    let left = flowNum(d.qty);
    if (!at.length) { unmatched.push(d.itemName || d.itemNo || d.itemId); return; }
    at.forEach((i, n) => { const take = n === at.length - 1 ? left : Math.min(left, Math.max(0, flowNum(lines[i].qty) - qtys[i])); qtys[i] += take; left -= take; });
  });
  return { qtys, unmatched };
}

/** A pick: a delivery fills the lines (lines not on it go to 0, so collectItems leaves them off); '' = none. */
function ivDrPick(drNo) {
  ivDrNo = String(drNo || '');
  const d = ivDrs.find(x => x.drNo === ivDrNo);
  if (!d) renderItems();   // no delivery: the order's own quantities again
  else {
    const q = ivDrQtys(ivCurrent.items || [], d.items).qtys;
    document.querySelectorAll('#itemRows tr').forEach((tr, i) => { const el = tr.querySelector('.qty'); if (el) el.value = q[i] || 0; });
    recalc();
  }
  ivDrRender();
}

function ivDrRender(failed) {
  const box = document.getElementById('ivDrBlock');
  if (!box || !ivCurrent) return;
  const so = flowEsc(ivCurrent.soNo), d = ivDrs.find(x => x.drNo === ivDrNo), warn = [];
  const badge = (c, t) => `<span class="flow-badge ${c}">${t}</span>`;
  const row = (v, on, main, sub, tags) => `<div class="ivdr-row${on ? ' on' : ''}"><label><input type="radio" name="ivDr" value="${flowEsc(v)}"${
    on ? ' checked' : ''} onchange="ivDrPick(this.value)"><span>${main}<small>${sub}</small></span></label>${tags || ''}</div>`;
  let note = 'Pick the delivery this invoice bills. Its lines fill the invoice.';
  if (d) {
    const miss = ivDrQtys(ivCurrent.items || [], d.items).unmatched;
    note = `Lines filled from ${flowEsc(d.drNo)}. Lines not on it are at 0 and stay off the invoice.`;
    if (miss.length) warn.push('Not on the order: ' + flowEsc(miss.join(', ')) + '.');
    if (!d.signedOnFile) warn.push('Attach its signed receipt before issuing the invoice.');
    if ((d.invoices || []).length) warn.push('It is already billed, so saving asks for the reason.');
  } else if (ivDrNo === '') warn.push('Goods billed without a delivery need a reason when you save.');
  box.innerHTML = '<b>Delivery receipt</b>' + (failed
    ? `<div class="flow-guide-line bad">The deliveries could not be read. <button type="button" class="link-btn" onclick="ivDrLoad(ivCurrent, true)">Try again</button></div>`
    : !ivDrs.length ? `<div class="flow-guide-line">No delivery is recorded on ${so} yet: record it on <a href="flow-sales-orders.html">Sales Orders</a>. Without one, goods need a reason.</div>`
    : `<div class="ivdr-list" role="radiogroup" aria-label="Delivery receipt">${ivDrs.map(x => row(x.drNo, x === d,
        `<b>${flowEsc(x.drNo)}</b> · ${flowEsc(flowDate(x.date))}${x.receivedBy ? ' · received by ' + flowEsc(x.receivedBy) : ''}`,
        (x.items || []).map(it => flowNum(it.qty) + ' × ' + flowEsc(it.itemName || it.itemNo)).join(' · '),
        '<span class="ivdr-tags">' + (x.signedOnFile ? badge('b-paid', 'Signed receipt on file') : badge('b-pending', 'No signed receipt yet') +
          `<button type="button" class="link-btn" data-dr="${flowEsc(x.drNo)}" onclick="ivDrAttach(this.dataset.dr)">Attach</button>`) +
        ((x.invoices || []).length ? badge('b-pending', 'Billed on ' + flowEsc(x.invoices.join(', '))) : badge('b-draft', 'Not billed yet')) + '</span>')).join('')
      }${row('', ivDrNo === '', '<b>No delivery receipt</b>', 'Bills the order’s lines as typed.')}</div>` +
      `<div class="flow-guide-line${warn.length ? ' bad' : ''}" aria-live="polite">${note}${warn.length ? ' ' + warn.join(' ') : ''}</div>`);
}

/* ── 1b · A427 F2: the cost each line will be saved at ───────────────────────────────────────────── */

let ivCostKey = '', ivCostTimer = 0;
/** The screen's lines as previewInvoiceCost reads them: every order line, in order, at the quantity typed. */
function ivCostItems() {
  return Array.from(document.querySelectorAll('#itemRows tr')).map((tr, i) => {
    const it = (ivCurrent.items || [])[i] || {}, q = tr.querySelector('.qty');
    return { itemId: it.itemId || '', itemNo: it.itemNo || '', itemName: it.itemName || '', chargeKind: it.chargeKind || '', qty: flowNum(q && q.value) };
  });
}
/** Ask the server once the quantities settle (a short pause after typing); an answer to an older question is dropped. */
let ivCostOn = null;                                       // A427 F2 — FlowAPI 206 or later, learned once when this file loads
flowVersionAtLeast(206).then(v => { ivCostOn = !!v; }, () => { ivCostOn = false; });
function ivCostRefresh() {
  if (!ivIsNew(ivCurrent)) { ivCostKey = ''; return; }
  const items = ivCostItems(), key = ivCurrent.soNo + '|' + items.map(x => x.qty).join(',');
  if (key === ivCostKey) return;
  ivCostKey = key;
  /* a fresh order on a 206 backend: "…" at once rather than the shelf average for a moment (recalc asks again, and
     stops here: the key is already this one) */
  if (ivCostOn && (!ivCostPv || ivCostPv.soNo !== ivCurrent.soNo)) { ivCostPv = { waiting: true, soNo: ivCurrent.soNo, lines: [] }; recalc(); }
  clearTimeout(ivCostTimer);
  ivCostTimer = setTimeout(async () => {
    if (!(await flowVersionAtLeast(206))) return;          // FlowAPI 205: the screen keeps the average, as before
    let r = null;
    try { r = await postFlow('previewInvoiceCost', { soNo: ivCurrent.soNo, items: JSON.stringify(items) }); } catch (e) { r = null; }
    if (key !== ivCostKey || !ivCurrent) return;
    ivCostPv = r && r.success && r.orderWay === 'new' ? { soNo: r.soNo, lines: r.lines || [] } : { failed: true };
    recalc();
  }, 350);
}

/** The signed receipt is filed on the delivery itself (Documents → Delivery, type delivered_client). The list is
 *  read again when that window closes, so "No signed receipt yet" turns into "on file" without a reload. */
function ivDrAttach(drNo) {
  openDocsModal('Delivery', drNo, 'Delivery ' + drNo, 'delivered_client');
  const m = document.getElementById('flowDocsModal'), s = ivCurrent;
  if (!m || typeof MutationObserver !== 'function') return;
  const ob = new MutationObserver(() => { if (!m.classList.contains('open')) { ob.disconnect(); if (ivCurrent === s) ivDrLoad(s, true, ivDrNo); } });
  ob.observe(m, { attributes: true, attributeFilter: ['class'] });
}

/** Injected once (the Invoices page has no stylesheet of its own), on the A344 tokens. A row answers a press at
 *  once with a tint rather than a scale: a full-width row shrinking by 3% reads as a jolt, not as feedback. */
function ivO2cStyle() {
  if (document.getElementById('ivO2cStyle')) return;
  const st = document.createElement('style'); st.id = 'ivO2cStyle';
  st.textContent = '.ivdr{margin:.75rem 0 .25rem}.ivdr>b{display:block;font-size:13px;margin-bottom:.4rem}.ivdr-list{display:grid;gap:6px;margin-bottom:6px}' +
    '.ivdr-row{display:flex;align-items:center;gap:.5rem .75rem;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--hx-hair-2);border-radius:var(--hx-r-md)}' +
    '.ivdr-row:active{background:var(--hx-inset)}.ivdr-row.on{border-color:var(--hx-navy-line);background:var(--hx-navy-soft)}' +
    '.ivdr-row label{display:flex;gap:.6rem;align-items:flex-start;flex:1 1 260px;margin:0;cursor:pointer;font-weight:400;font-size:14px}' +
    '.ivdr-row small{display:block;font-size:12px;color:var(--hx-ink-3)}.ivdr-tags{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ivrc{width:9.5rem}';
  document.head.appendChild(st);
}

/* ── 2 · the day the client received each invoice ──────────────────────────────────────────────── */

async function ivLoadReceived() {
  ivO2cStyle();
  try {
    const r = await fetchFlow('getARAging'), m = {};
    ((r && r.data) || []).forEach(a => { if (a.clientReceived) m[String(a.invNo)] = a.clientReceived; });
    ivRcvd = m;
  } catch (e) { /* the column shows what it last knew */ }
}

/** A date field (not before the invoice, not after today) for those who may enter it; the date as text otherwise. */
function ivRcvdCell(v) {
  const d = ivRcvd[String(v.invNo)] || '';
  if (ivViewer || !ivSession || ['accounting', 'admin', 'director'].indexOf(String(ivSession.role)) < 0) return d ? flowEsc(d) : '<span style="color:var(--hx-ink-3);">—</span>';
  return `<input type="date" class="ivrc" value="${flowEsc(d)}" min="${flowEsc(flowDate(v.date))}" max="${flowToday()}" data-inv="${flowEsc(v.invNo)}" ` +
    `aria-label="Client received ${flowEsc(v.invNo)} on" onchange="ivSetReceived(this)">`;
}

async function ivSetReceived(el) {
  const invNo = el.getAttribute('data-inv'), was = ivRcvd[invNo] || '', day = el.value;
  if (!day || day === was) { el.value = was; return; }   // changed, never cleared
  el.disabled = true;
  try {
    const res = await postFlow('setInvoiceReceived', { invNo, date: day });
    if (!res || !res.success) throw new Error((res && res.message) || 'The received date was not saved.');
    ivRcvd[invNo] = res.receivedDate || day;
    ivToast(invNo + ': ' + res.message, 'ok');           // "Received 2027-01-11; due 2027-02-10." when the due date followed
  } catch (e) { el.value = was; ivToast(e.message, 'error'); }
  finally { el.disabled = false; }
}

function ivToast(text, tone) { if (window.hxToast) window.hxToast(text, { tone }); else alert(text); }
