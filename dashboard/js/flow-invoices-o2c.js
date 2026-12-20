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
/* A429 — the invoice waits for its deliveries. On 207 the Issue button worked while the list was still being read
   (3–6 s): an invoice saved in that gap named no delivery, so the delivery stayed "not billed" and could be billed
   again. ivDrState says where the read is; ivDrGate holds the button until the list is in and one choice is made. */
let ivDrState = '';   // '' = not a new order · 'loading' · 'ready' · 'failed'
const IV_SAVE_LABEL = 'Issue Invoice & Deduct Inventory';
/** Why the invoice cannot be issued yet, in the button's own words; '' when it can. */
function ivDrHold() {
  if (!ivCurrent || !ivIsNew(ivCurrent)) return '';
  if (ivDrState === 'loading') return 'Reading the deliveries…';
  if (ivDrState === 'failed') return 'The deliveries could not be read';
  if (ivDrNo === '' && ivNoDrFitPending) return 'Checking what has come in…';   // A430 — the quantities are being fitted
  if (ivDrNo === '' && ivNoDrBeyond.length) return 'Goods not received yet';   // A430 — the server would refuse it
  return ivDrs.length && ivDrNo == null ? 'Pick a delivery first' : '';
}
/** A430 — the same hold, said in full under the form (the server's own words for "not received"). */
function ivDrHoldWhy() {
  const h = ivDrHold();
  if (h !== 'Goods not received yet') return h ? h + '.' : '';
  return ivNoDrBeyond.map(x => flowNum(x.qty) + ' × ' + x.name + (x.qty === 1 ? ' has' : ' have') + ' not been received for ' + ivCurrent.soNo).join('; ') +
    '. Goods not yet received cannot be invoiced without a delivery: receive them and record the delivery first.';
}

/* A430 (round 5 test) — "No delivery receipt" on a new-way order. It filled every line of the order, goods not yet
   received included, and the old "no landed cost… Issue it" box came up before the server's refusal, so it looked
   one tap away from booking full profit on goods not in hand. Now the choice fills goods with what this order can
   bill from what has come in (its receivings, then the shelf: the same steps the save costs from), and a goods line
   typed above that holds the Issue button with the server's own words. Services fill as before. */
let ivNoDrFitPending = false, ivNoDrBeyond = [], ivNoDrCut = {};
/** Run by recalc once the cost steps are in: the first time after the choice, the quantities are fitted. */
function ivNoDrCheck() {
  const was = ivNoDrBeyond.length;
  ivNoDrBeyond = [];
  if (!ivCurrent || !ivIsNew(ivCurrent) || ivDrNo !== '') { ivNoDrFitPending = false; ivNoDrCut = {}; ivNoDrNotes(); if (was) ivDrGate(); return; }
  const local = typeof ivCostLocal === 'function' ? ivCostLocal() : null;
  if (!local) {                                            // the steps are on their way…
    if (ivCostPv && !ivCostPv.waiting && !ivCostPv.steps && ivNoDrFitPending) { ivNoDrFitPending = false; ivDrGate(); }   // …or never coming (read failed, FlowAPI before 207): the save asks
    return;
  }
  const rows = Array.from(document.querySelectorAll('#itemRows tr'));
  if (ivNoDrFitPending) {
    ivNoDrFitPending = false;
    let cut = false;
    local.forEach((l, i) => {
      if (!(flowNum(l.estimated) > 0) || !rows[i]) return;
      const q = rows[i].querySelector('.qty');
      const fit = Math.max(0, flowNum(q.value) - flowNum(l.estimated));
      ivNoDrCut[i] = flowNum(l.estimated); q.value = fit; cut = true;
    });
    if (cut) { recalc(); return; }                         // recalc runs this again with the fitted quantities
  }
  local.forEach((l, i) => {
    if (flowNum(l.estimated) > 0) ivNoDrBeyond.push({ i, qty: flowNum(l.estimated), name: String((ivCurrent.items[i] || {}).itemName || (ivCurrent.items[i] || {}).itemNo || 'item') });
  });
  ivNoDrNotes();
  ivDrGate();
  if (!!ivNoDrBeyond.length !== !!was) ivDrRender();
}
/** Under each goods line: how many were left off because they have not come in, or why the button waits. */
let ivNoDrShown = false;
function ivNoDrNotes() {
  const any = ivNoDrBeyond.length > 0 || (ivDrNo === '' && Object.keys(ivNoDrCut).some(k => ivNoDrCut[k] > 0));
  if (!any && !ivNoDrShown) return;                        // nothing to say, and nothing said before: the rows stay as they are
  ivNoDrShown = any;
  Array.from(document.querySelectorAll('#itemRows tr')).forEach((tr, i) => {
    let n = tr.querySelector('.ivNotRcvd');
    const over = ivNoDrBeyond.find(x => x.i === i), cut = ivDrNo === '' ? ivNoDrCut[i] : 0;
    const text = over ? flowNum(over.qty) + ' not received yet: it cannot be invoiced without a delivery.'
      : cut > 0 ? flowNum(cut) + ' not received yet: left off this invoice.' : '';
    if (!text) { if (n && n.remove) n.remove(); return; }
    if (!n) { n = document.createElement('div'); n.className = 'iv-sub ivNotRcvd'; tr.cells[0].appendChild(n); }
    n.className = 'iv-sub ivNotRcvd' + (over ? ' bad' : '');
    n.textContent = text;
  });
}
function ivDrGate() {
  const btn = document.getElementById('saveBtn');
  if (!btn || btn.dataset.saving === '1') return;
  const hold = ivDrHold();
  btn.disabled = !!hold; btn.textContent = hold || IV_SAVE_LABEL;
}
/** The questions this invoice will be asked that the page can already see: asked before the trip (flowPreAsk). */
function ivPreProblems(date) {
  if (!ivCurrent || !ivIsNew(ivCurrent) || typeof flowDatePre !== 'function') return [];
  const ps = flowDatePre('invoice', date, { ref: String(ivCurrent.soNo), soDate: ivCurrent.date });
  const d = ivDrs.find(x => x.drNo === ivDrNo);
  if (d && (d.invoices || []).length) ps.unshift({ rule: 'deliveryBilledTwice', ref: String(ivCurrent.soNo), kind: 'text', expected: 'a delivery not yet billed', entered: d.drNo,
    message: 'Delivery ' + d.drNo + ' is already billed on ' + d.invoices.join(', ') + '.' });
  return ps;
}

async function ivDrLoad(s, fresh, keep) {
  ivDrs = []; ivDrNo = keep === undefined ? null : keep;
  let box = document.getElementById('ivDrBlock');
  if (!ivIsNew(s)) { ivDrState = ''; ivDrGate(); if (box) box.hidden = true; return; }
  ivDrState = 'loading'; ivDrGate();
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
  ivDrState = list ? 'ready' : 'failed';
  /* One delivery waiting to be billed is the one this invoice bills: picked for the person (they can change it). */
  const open = ivDrs.filter(d => !(d.invoices || []).length);
  if (list && ivDrNo == null && open.length === 1) { ivDrPick(open[0].drNo); return; }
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
  if (!d) { ivNoDrCut = {}; ivNoDrFitPending = ivDrNo === '' && ivIsNew(ivCurrent) && ivCostOn === true; renderItems(); }   // no delivery: the order's own quantities, fitted (A430)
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
  } else if (ivDrNo === '') {
    const open = ivDrs.filter(x => !(x.invoices || []).length).map(x => x.drNo);
    if (ivNoDrBeyond.length) warn.push(flowEsc(ivDrHoldWhy()));
    else warn.push(open.length ? `${flowEsc(open.join(', '))} ${open.length === 1 ? 'is' : 'are'} not billed yet: an invoice for goods must name the delivery it bills.`
      : 'Goods already received can be billed without a delivery, with a reason. Goods not yet received cannot.');
  }
  box.innerHTML = '<b>Delivery receipt</b>' + (failed
    ? `<div class="flow-guide-line bad">The deliveries could not be read. <button type="button" class="link-btn" onclick="ivDrLoad(ivCurrent, true)">Try again</button></div>`
    : !ivDrs.length ? `<div class="flow-guide-line${ivNoDrBeyond.length ? ' bad' : ''}">${ivNoDrBeyond.length ? flowEsc(ivDrHoldWhy()) + ' ' : ''}No delivery is recorded on ${so} yet: record it on <a href="flow-sales-orders.html">Sales Orders</a> first. Without one, goods already received need a reason, and goods not yet received cannot be invoiced.</div>`
    : `<div class="ivdr-list" role="radiogroup" aria-label="Delivery receipt">${ivDrs.map(x => row(x.drNo, x === d,
        `<b>${flowEsc(x.drNo)}</b> · ${flowEsc(flowDate(x.date))}${x.receivedBy ? ' · received by ' + flowEsc(x.receivedBy) : ''}`,
        (x.items || []).map(it => flowNum(it.qty) + ' × ' + flowEsc(it.itemName || it.itemNo)).join(' · '),
        '<span class="ivdr-tags">' + (x.signedOnFile ? badge('b-paid', 'Signed receipt on file') : badge('b-pending', 'No signed receipt yet') +
          `<button type="button" class="link-btn" data-dr="${flowEsc(x.drNo)}" onclick="ivDrAttach(this.dataset.dr)">Attach</button>`) +
        ((x.invoices || []).length ? badge('b-pending', 'Billed on ' + flowEsc(x.invoices.join(', '))) : badge('b-draft', 'Not billed yet')) + '</span>')).join('')
      }${row('', ivDrNo === '', '<b>No delivery receipt</b>', 'Bills goods already received, and services, with a reason.')}</div>` +
      `<div class="flow-guide-line${warn.length ? ' bad' : ''}" aria-live="polite">${note}${warn.length ? ' ' + warn.join(' ') : ''}</div>`);
  ivDrGate();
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
  if (ivCostPv && ivCostPv.steps && ivCostPv.soNo === ivCurrent.soNo && ivCostLocal()) return;   // A428 — worked out here from now on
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
    ivCostPv = r && r.success && r.orderWay === 'new' ? { soNo: r.soNo, lines: r.lines || [], steps: r.steps || null, qkey: key } : { failed: true };
    recalc();
  }, 350);
}

/* A428 — the cost at once. FlowAPI 207 sends, with the first answer, the steps the save costs from (this order's
   receivings, then the shelf, then the PO estimate). From then on every quantity is worked out here, with no second
   trip and no "…". This is _o2cInvoicePlan of FlowAPI.gs, line for line (tests/flow/o2c-cost-steps.js proves they
   agree); the save still costs it on the server, and that figure is the one kept. */
function o2cCostR2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function o2cCostPlan(steps, qtys) {
  const lots = {}, usedRow = {};
  Object.keys(steps.lots || {}).forEach(id => { lots[id] = steps.lots[id].map(l => ({ avail: l.avail, unitP: l.unitP, unitS: l.unitS })); });
  return (steps.lines || []).map((ln, i) => {
    const want = Number(qtys[i]) || 0;
    if (ln.kind !== 'goods' || !(want > 0)) return { line: i + 1, qty: want, unit: 0, cost: 0, source: ln.kind !== 'goods' ? 'notGoods' : 'none' };
    if (ln.open) return { line: i + 1, qty: want, unit: 0, cost: 0, source: 'askItem' };
    if (ln.none) return { line: i + 1, qty: want, unit: 0, cost: 0, source: 'notStock' };
    const row = ln.key ? (steps.rows || {})[ln.key] : null, id = ln.id || '', key = row ? ln.key : '';
    let have = row ? Math.max(0, row.have - (usedRow[key] || 0)) : 0, left = want;
    const pl = { fromOrder: 0, fromStock: 0, estimated: 0, pCost: 0, sCost: 0, eCost: 0 };
    (lots[id] || []).forEach(l => {
      if (left <= 0 || have <= 0 || l.avail <= 0) return;
      const q = Math.min(left, l.avail, have);
      l.avail -= q; left -= q; have -= q; pl.fromOrder += q;
      pl.pCost += q * l.unitP; pl.sCost += q * l.unitS;
    });
    if (left > 0 && have > 0 && row) {
      const q2 = Math.min(left, have);
      left -= q2; pl.fromStock = q2;
      pl.pCost += q2 * row.p; pl.sCost += q2 * row.s;
    }
    if (left > 0) {
      pl.estimated = left;
      const openLot = (lots[id] || []).filter(l => l.avail > 0)[0];
      const eUnit = openLot ? openLot.unitP + openLot.unitS : ((steps.est || {})[id] || (row ? row.landed : 0));
      pl.eCost = left * eUnit;
    }
    usedRow[key] = (usedRow[key] || 0) + pl.fromOrder + pl.fromStock;
    const cost = o2cCostR2(o2cCostR2(pl.pCost) + o2cCostR2(pl.sCost) + o2cCostR2(pl.eCost));
    return { line: i + 1, qty: want, cost, unit: want > 0 ? Math.round(cost / want * 10000) / 10000 : 0,
             fromOrder: pl.fromOrder, fromStock: pl.fromStock, estimated: pl.estimated,
             source: pl.estimated > 0 ? 'estimate' : (pl.fromOrder > 0 && pl.fromStock > 0 ? 'mixed' : pl.fromStock > 0 ? 'stock' : pl.fromOrder > 0 ? 'order' : 'none') };
  });
}
/** The lines for the quantities on the screen now, from the steps (memoised on the quantities). */
function ivCostLocal() {
  if (!ivCostPv || !ivCostPv.steps || !ivCurrent || ivCostPv.soNo !== ivCurrent.soNo) return null;
  const qtys = Array.from(document.querySelectorAll('#itemRows tr')).map(tr => { const q = tr.querySelector('.qty'); return flowNum(q && q.value); });
  if (qtys.length !== (ivCostPv.steps.lines || []).length) return null;   // the screen's lines are not the ones asked about
  const k = qtys.join(',');
  if (ivCostPv.localKey !== k) { ivCostPv.localKey = k; ivCostPv.local = o2cCostPlan(ivCostPv.steps, qtys); }
  return ivCostPv.local;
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
    '.ivdr-row small{display:block;font-size:12px;color:var(--hx-ink-3)}.ivdr-tags{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ivrc{width:9.5rem}' +
    '.ivNotRcvd{font-size:11.5px;font-weight:400;color:var(--hx-ink-3);margin-top:2px}.ivNotRcvd.bad{color:var(--hx-red)}';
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
    if (typeof hxListRedraw === 'function') hxListRedraw('listContainer');   // A432 — the row shows the new date
    ivToast(invNo + ': ' + res.message, 'ok');           // "Received 2027-01-11; due 2027-02-10." when the due date followed
  } catch (e) { el.value = was; ivToast(e.message, 'error'); }
  finally { el.disabled = false; }
}

function ivToast(text, tone) { if (window.hxToast) window.hxToast(text, { tone }); else alert(text); }
