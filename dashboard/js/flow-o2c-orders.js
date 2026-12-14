/* flow-o2c-orders.js — A426, the new way of recording an order (FlowAPI 205), on the Sales Orders and the
   Shipment Monitoring pages.

   Loaded only when a read says the switch is on (FlowSettings o2c): flow-sales-orders.js and flow-shipments.js
   fetch it then, so with the switch off neither page downloads or renders any of this. Old-way orders keep
   today's screens; everything here is for orders recorded the new way, bar the "Old way" tag and the director's
   move between the two ways. Depends on flow-api.js (fetchFlow, postFlow, flowMsg, flowEsc, flowMoney…), and on
   the Sales Orders page also on flow-reason.js (flowWithReason) and flow-docs.js (openDocsModal). */

/* ── shared ─────────────────────────────────────────────────────────────────────────────────────── */

function o2cRole() {
  try { return String((JSON.parse(localStorage.getItem('session') || '{}') || {}).role || '').toLowerCase(); }
  catch (e) { return ''; }
}
/** May this person do it here? The server checks the role again; this only stops offering what it would refuse.
 *  Management only looks on these pages (A231), whatever the server would let them record. */
function o2cCan(roles) { return !flowIsViewerOnly() && !O2C.readOnly && roles.indexOf(o2cRole()) >= 0; }
const O2C_RECORDERS = ['admin', 'director', 'management', 'accounting'];   // createDelivery / createShipment
const O2C_VOIDERS = ['admin', 'director', 'accounting'];                  // voidDelivery

function o2cQty(v) { return flowNum(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function o2cVal(id) { const e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; }
/** Save through the shared reason dialog when it is on the page (it is on Sales Orders; no shipment action asks one). */
async function o2cSave(action, payload) {
  const res = await postFlow(action, payload);
  return typeof flowWithReason === 'function' ? flowWithReason(res, extra => postFlow(action, Object.assign({}, payload, extra))) : res;
}

function o2cWayTag(way) {
  if (way === 'new') return ' <span class="flow-badge b-sent" title="Recorded the new way: its deliveries, cost and status come from its records">New way</span>';
  if (way === 'legacy') return ' <span class="flow-badge" title="Recorded the old way, as before">Old way</span>';
  return '';
}
const O2C_SO_CLS = { 'Open': 'b-status-open', 'Partly delivered': 'b-status-open', 'Delivered': 'b-status-delivered',
                     'Partly invoiced': 'b-status-invoiced', 'Invoiced': 'b-proc-invoiced', 'Paid': 'b-paid' };
const O2C_SHIP_CLS = { 'Ordered': 'b-draft', 'Paid': 'b-draft', 'In transit': 'b-open', 'Arrived': 'b-open', 'Delivered': 'b-paid', 'Void': 'b-draft' };
function o2cBadge(status, map, title) {
  const v = String(status || '').trim();
  return `<span class="flow-badge o2c-st ${map[v] || 'b-draft'}" title="${flowEsc(title)}">${flowEsc(v || '—')}</span>`;
}
/** A new order's status, as the server worked it out. Never a picker: updateSalesOrder ignores a typed one. */
function o2cSOStatus(status) { return o2cBadge(status, O2C_SO_CLS, 'Worked out from the order’s deliveries, invoices and payments'); }
function o2cShipStatus(s) {
  return o2cBadge(s.status, O2C_SHIP_CLS, s.status === 'Void' ? 'Void: ' + (s.voidReason || '') : 'Worked out from the PO, its payment and the receiving records');
}

/* A reason typed where the record is, not in a native prompt. o.run(reason) returns an error text, or nothing when
   done. The void actions read `reason` themselves, so they never go through the overrideReason dialog. */
function o2cAskWhy(host, o) {
  host.innerHTML = `<div style="padding:.6rem .1rem .2rem;">
    <label style="display:block;font:600 11.5px/1.3 var(--hx-text);color:var(--hx-ink-2);margin-bottom:5px;">${flowEsc(o.label)}
      <span style="font-weight:400;color:var(--hx-ink-3);">· at least 10 characters, kept with your name</span></label>
    <textarea rows="2" maxlength="300" aria-label="${flowEsc(o.label)}" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--hx-hair);border-radius:var(--hx-r-sm);background:var(--hx-glass-solid);color:var(--hx-ink);font:400 13px/1.4 var(--hx-text);"></textarea>
    <div class="flow-actions" style="margin:.5rem 0 0;">
      <button type="button" class="btn btn-sm btn-secondary">Keep it</button>
      <button type="button" class="btn btn-sm btn-danger" disabled>${flowEsc(o.go)}</button>
      <span style="font-size:12px;color:var(--hx-ink-3);"></span>
    </div></div>`;
  const txt = host.querySelector('textarea'), btns = host.querySelectorAll('button'), note = host.querySelector('.flow-actions span');
  const refresh = () => { const n = txt.value.trim().length; btns[1].disabled = n < 10; note.textContent = n < 10 ? (10 - n) + ' more characters needed' : ''; note.style.color = 'var(--hx-ink-3)'; };
  refresh();
  txt.oninput = refresh;
  btns[0].onclick = () => { if (o.wrap) o.wrap.remove(); else host.innerHTML = ''; };
  btns[1].onclick = async () => {
    btns[1].disabled = true; btns[1].textContent = 'Saving…';
    let err = '';
    try { err = await o.run(txt.value.trim()); } catch (e) { err = e.message; }
    if (err && document.body.contains(btns[1])) { btns[1].disabled = false; btns[1].textContent = o.go; note.textContent = err; note.style.color = 'var(--hx-red)'; }
  };
  setTimeout(() => txt.focus(), 30);
}

/* ── sales orders: the order sheet ───────────────────────────────────────────────────────────────── */

/* A428 — readOnly: the director's Order recording page shows the sheet to read (and to move the order), never to
   record on it. onMoved(soNo): that page's own refresh after a move (this page re-opens the order itself). */
const O2C = { so: null, order: null, dels: [], form: false, ref: '', seq: 0, receivers: [], readOnly: false, onMoved: null };

/** Called by soViewItems for every order while the switch is on. A new order gets its lines, cost and deliveries;
 *  an old one keeps the plain item list (and, for the director only, the move to the new way). */
function o2cOrderSheet(s) {
  const body = document.getElementById('soItemsBody');
  if (!body || !s) return;
  let host = document.getElementById('o2cSheet');
  if (!host) { host = document.createElement('div'); host.id = 'o2cSheet'; body.parentNode.insertBefore(host, body.nextSibling); }
  const isNew = s.orderWay === 'new';
  body.style.display = isNew ? 'none' : '';
  const box = body.closest ? body.closest('.flow-modal') : null;
  if (box) box.style.width = isNew ? 'min(1040px,100%)' : 'min(860px,100%)';
  Object.assign(O2C, { so: s, order: null, dels: [], form: false, ref: '' });
  const seq = ++O2C.seq;
  host.innerHTML = o2cMoveHtml(s) + (isNew ? '<p class="flow-empty">Reading the order’s records…</p>' : '');
  if (isNew) o2cOrderLoad(seq);
}

async function o2cOrderLoad(seq) {
  const soNo = String(O2C.so.soNo);
  const fail = e => ({ success: false, message: (e && e.message) || 'Could not read the order.' });
  const [o, d] = await Promise.all([fetchFlow('getO2COrder', { soNo }).catch(fail), fetchFlow('getDeliveries', { soNo }).catch(fail)]);
  if (seq !== O2C.seq) return;                       // the sheet moved on to another order meanwhile
  O2C.order = o && o.success ? o : null;
  O2C.dels = (d && d.success && d.data) || [];
  O2C.receivers = (d && d.success && d.receivers) || [];   // A428 — who usually signs for this client (FlowAPI 207)
  o2cSheetRender(o && !o.success ? o.message : '');
}

function o2cSheetRender(err) {
  const host = document.getElementById('o2cSheet');
  if (!host || !O2C.so) return;
  const o = O2C.order;
  if (O2C.so.orderWay !== 'new') { host.innerHTML = o2cMoveHtml(O2C.so); return; }
  host.innerHTML = o2cMoveHtml(O2C.so) + (err ? `<p style="color:var(--hx-red);">${flowEsc(err)}</p>`
    : o2cNextHtml(o) + o2cLinesHtml(o) + o2cCostHtml(o) + o2cDeliveriesHtml(O2C.dels, o));
  const st = document.querySelector('#soItemsSub .o2c-st');   // the status follows a delivery just recorded
  if (st && o && o.status) st.outerHTML = o2cSOStatus(o.status);
}

/* A428 — one place for an order: the next steps open the page that records them with this order already picked.
   Offered only where something is left to do, and only to the roles those pages let record (the server checks again). */
const O2C_NEXT_ROLES = ['admin', 'accounting'];
function o2cNextHtml(o) {
  if (!o || !o.lines || !o.lines.length || !o2cCan(O2C_NEXT_ROLES)) return '';
  const sum = k => o.lines.reduce((t, l) => t + flowNum(l[k]), 0), so = encodeURIComponent(String(O2C.so.soNo));
  const steps = [];
  if (sum('purchased') > sum('received') + 1e-9) steps.push(['flow-receiving.html?so=' + so, 'Receive', 'Goods bought but not yet received']);
  if (sum('delivered') > sum('invoiced') + 1e-9) steps.push(['flow-invoices.html?so=' + so, 'Invoice', 'Delivered, not yet invoiced']);
  if (sum('invoiced') > 1e-9 && o.status !== 'Paid') steps.push(['flow-ar-aging.html?so=' + so, 'Collect', 'Invoiced, not yet paid in full']);
  if (!steps.length) return '';
  return `<div class="o2c-next" role="group" aria-label="Next steps for this order"><span>Next</span>${steps.map((x, i) =>
    `<a class="btn btn-sm ${i ? 'btn-secondary' : 'btn-primary primary'}" href="${x[0]}" title="${flowEsc(x[2])}">${x[1]}</a>`).join('')}</div>`;
}

/** Per line: how far each has got. Quantities, bar Collected, which is pesos (each invoice's collected share). */
function o2cLinesHtml(o) {
  const lines = (o && o.lines) || [];
  if (!lines.length) return '<div class="group-title">Where each line is</div><p class="flow-empty">This order has no lines recorded.</p>';
  const q = (v, of, lab) => {
    const n = flowNum(v), over = n > flowNum(of) + 1e-9;
    return `<td class="num" data-l="${lab}"${!n ? ' style="color:var(--hx-ink-3);"' : over ? ` style="color:var(--hx-warn);" title="More than the ${o2cQty(of)} ordered"` : ''}>${o2cQty(n)}</td>`;
  };
  return `<div class="group-title">Where each line is</div>
    <div style="overflow-x:auto;"><table class="flow-table o2c-stack"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Purchased</th>
      <th class="num">Shipped</th><th class="num">Received</th><th class="num">Delivered</th><th class="num">Invoiced</th><th class="num">Collected</th></tr></thead>
    <tbody>${lines.map(l => `<tr><td><div style="font-weight:600;">${flowEsc(l.itemName || l.itemNo || '—')}</div>
        <div style="font-size:11.5px;color:var(--hx-ink-3);">${l.itemNo ? flowEsc(l.itemNo) + ' · ' : ''}${flowMoney(l.price, 'PHP')} each</div></td>
      <td class="num" data-l="Ordered">${o2cQty(l.ordered)}</td>${q(l.purchased, l.ordered, 'Purchased')}${q(l.shipped, l.ordered, 'Shipped')}${q(l.received, l.ordered, 'Received')}${q(l.delivered, l.ordered, 'Delivered')}${q(l.invoiced, l.ordered, 'Invoiced')}
      <td class="num" data-l="Collected">${flowMoney(l.collected, 'PHP')}</td></tr>`).join('')}</tbody></table></div>`;
}

const O2C_RATE_FROM = { typed: 'entered at receiving', PO: 'the PO rate', PHP: '' };
/** The cost as the records give it: read-only, it is what the cost sheet now shows for this order. */
function o2cCostHtml(o) {
  const c = o && o.cost;
  if (!c) return '';
  const n = flowNum, row = (l, v, t) => `<span${t ? ` title="${flowEsc(t)}"` : ''}>${l}</span><span style="text-align:right;">${flowMoney(v, 'PHP')}</span>`;
  const gp = n(c.sales) - n(c.cogs);
  const parts = [row('Sales invoiced', c.sales), row('Goods, at purchase cost', c.purchase)];
  if (n(c.estimated) > 0.005) parts.push(row('Not yet received, estimated', c.estimated));
  parts.push(row('Duties and taxes', c.duties), row('Delivery to the office', c.delivery), row('Other charges', c.other),
    row('Bank charges', c.bank, 'This order’s share of ' + flowMoney(c.bankTotal, 'PHP') + ' charged on its payments'),
    row('Delivery to the client', c.deliveryToClient));
  const fx = n(c.fx);
  const notes = [];
  if (c.provisional) notes.push('Part of this is provisional: goods not yet paid for are costed at the rate on the day they were received.');
  if (Math.abs(fx) > 0.005) notes.push(`Forex ${fx > 0 ? 'loss' : 'gain'} of ${flowMoney(Math.abs(fx), 'PHP')} on payments made after the goods arrived. It is kept apart and does not change the cost.`);
  if (n(c.received) > 0.005) notes.push(`Goods received so far cost ${flowMoney(c.received, 'PHP')} landed; the cost above counts what has been invoiced.`);
  (c.payments || []).forEach(p => {
    if (n(p.overpaid) > 0.005) notes.push(`Overpaid ${flowMoney(p.overpaid, 'PHP')} on PO ${p.poNo}: the supplier owes it back. It is not part of the cost.`);
  });
  const rc = (o.receipts || []).filter(r => r.status !== 'Reversed');
  return `<div class="group-title">Cost, from the records</div>
    <div style="display:grid;grid-template-columns:1fr auto;gap:.2rem 1.5rem;max-width:480px;font-size:12.5px;font-variant-numeric:tabular-nums;">
      ${parts.join('')}
      <span style="font-weight:700;border-top:1px solid var(--hx-hair);padding-top:.3rem;">Total cost</span><span style="font-weight:700;text-align:right;border-top:1px solid var(--hx-hair);padding-top:.3rem;">${flowMoney(c.cogs, 'PHP')}</span>
      <span style="font-weight:700;">Gross profit</span><span style="font-weight:700;text-align:right;color:${gp < 0 ? 'var(--hx-red)' : 'var(--hx-ok)'};">${flowMoney(gp, 'PHP')}</span>
    </div>
    ${notes.map(t => `<div style="font-size:12px;color:var(--hx-ink-3);margin-top:.35rem;">${flowEsc(t)}</div>`).join('')}
    ${o2cPaidHtml(c.payments)}
    ${rc.length ? `<div style="overflow-x:auto;margin-top:.6rem;"><table class="flow-table"><thead><tr><th>Received</th><th>Receiving</th><th>PO</th>
      <th class="num">Value</th><th class="num">Rate</th><th class="num">Cost</th></tr></thead><tbody>${rc.map(r => `<tr><td>${flowEsc(flowDate(r.date))}</td>
      <td>${flowEsc(r.mrNo)}</td><td>${flowEsc(r.poNo)}</td><td class="num">${flowMoney(r.fcValue, r.currency || 'PHP')}</td>
      <td class="num">${r.currency && r.currency !== 'PHP' ? o2cQty(r.rate) + (O2C_RATE_FROM[r.rateFrom] ? ` <span style="color:var(--hx-ink-3);">(${O2C_RATE_FROM[r.rateFrom]})</span>` : '') : '—'}</td>
      <td class="num">${flowMoney(r.costPHP, 'PHP')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

/** A427 F6 — what was paid on each PO of the order, every difference named (Neil, 14 Dec): on an international PO
 *  the pesos above the PO's rate are the exchange rate difference; on a peso PO anything above it is overpaid. */
function o2cPaidHtml(pays) {
  if (!pays || !pays.length) return '';
  const n = flowNum;
  const rows = pays.map(p => {
    const fc = p.currency && p.currency !== 'PHP';
    const diff = fc ? (Math.abs(n(p.rateDiff)) > 0.005 ? `${n(p.rateDiff) > 0 ? '+' : '−'}${flowMoney(Math.abs(n(p.rateDiff)), 'PHP')} exchange rate difference` : 'none')
                    : (n(p.overpaid) > 0.005 ? `<span style="color:var(--hx-warn);">${flowMoney(p.overpaid, 'PHP')} overpaid, the supplier owes it back</span>` : 'none');
    return `<tr><td>${flowEsc(p.poNo)}</td>
      <td class="num">${fc ? `${flowMoney(p.amountFC, p.currency)} × ${o2cQty(p.rate)} = ` : ''}${flowMoney(p.atRate, 'PHP')}</td>
      <td class="num">${flowMoney(p.paid, 'PHP')}</td><td>${diff}</td>
      <td class="num">${n(p.bank) > 0.005 ? flowMoney(p.bank, 'PHP') : '—'}</td></tr>`;
  }).join('');
  return `<div style="overflow-x:auto;margin-top:.6rem;"><table class="flow-table"><thead><tr><th>Paid on PO</th><th class="num">PO, at its rate</th>
    <th class="num">Pesos paid</th><th>Difference</th><th class="num">Bank charges</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/* ── deliveries ── */

function o2cDeliveriesHtml(dels, o) {
  const canAdd = o2cCan(O2C_RECORDERS), canVoid = o2cCan(O2C_VOIDERS);
  const head = `<div style="display:flex;align-items:center;gap:.5rem;margin:1.1rem 0 .4rem;">
      <div class="group-title" style="margin:0;">Deliveries</div>
      ${canAdd && !O2C.form ? '<button type="button" class="btn btn-sm btn-primary primary" style="margin-left:auto;" onclick="o2cDeliveryForm(true)">Record a delivery</button>' : ''}</div>
    <div id="o2cDelForm">${O2C.form ? o2cDeliveryFormHtml(o) : ''}</div>
    <div id="o2cDelMsg" class="flow-msg" style="display:none;"></div>`;
  if (!dels.length) return head + '<p class="flow-empty">No deliveries yet. Record one when goods leave for the client; its signed receipt is attached before it is invoiced.</p>';
  return head + `<div style="overflow-x:auto;"><table class="flow-table o2c-stack"><thead><tr><th>Delivery receipt</th><th>Date</th><th>Received by</th>
      <th>What went</th><th class="num">Delivery cost</th><th>Signed receipt</th><th>Invoiced on</th><th></th></tr></thead>
    <tbody>${dels.map((d, i) => {
      const live = d.status !== 'Void', billed = (d.invoices || []).length > 0;
      const docBtn = canAdd && live && !d.signedOnFile
        ? `<button type="button" class="link-btn" onclick="o2cAttach(${i})">Attach</button>`
        : `<button type="button" class="link-btn" onclick="o2cAttach(${i})">Documents</button>`;
      return `<tr data-i="${i}"${live ? '' : ' style="opacity:.6;"'}>
        <td><strong>${flowEsc(d.drNo)}</strong>${live ? '' : ` <span class="flow-badge" title="${flowEsc(d.voidReason || '')}">Void</span><div style="font-size:11.5px;color:var(--hx-ink-3);">${flowEsc(d.voidReason || '')}</div>`}</td>
        <td data-l="Date">${flowEsc(flowDate(d.date))}</td><td data-l="Received by">${flowEsc(d.receivedBy || '—')}</td>
        <td data-l="What went">${(d.items || []).map(it => `${o2cQty(it.qty)} × ${flowEsc(it.itemName || it.itemNo)}`).join('<br>') || '—'}</td>
        <td class="num" data-l="Delivery cost">${flowNum(d.deliveryCost) ? flowMoney(d.deliveryCost, 'PHP') : '—'}</td>
        <td style="white-space:nowrap;" data-l="Signed receipt">${d.signedOnFile ? '<span class="flow-badge b-paid">On file</span>' : '<span class="flow-badge b-pending">Missing</span>'} ${docBtn}</td>
        <td data-l="Invoiced on">${billed ? flowEsc(d.invoices.join(', ')) : '<span style="color:var(--hx-ink-3);">Not yet</span>'}</td>
        <td>${canVoid && live && !billed ? `<button type="button" class="link-btn del-btn" onclick="o2cVoidDelivery(${i})">Void</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

/** What to fill in for a line: what is left to deliver, up to what has come in. Straight-from-the-supplier goods
 *  start at 0; typing them in is allowed and the server asks the reason. */
function o2cDeliverFill(l) {
  const left = flowNum(l.ordered) - flowNum(l.delivered), here = flowNum(l.received) - flowNum(l.delivered);
  return Math.max(0, Math.min(left, here));
}

function o2cDeliveryFormHtml(o) {
  const lines = (o && o.lines) || [];
  return `<div style="border:1px solid var(--hx-glass-line);border-radius:var(--hx-r-md);padding:.8rem .9rem;background:var(--hx-inset);margin-bottom:.5rem;">
    <div style="font-weight:700;font-size:13px;margin-bottom:.5rem;">Record a delivery</div>
    <table class="flow-table" style="margin-bottom:.75rem;"><thead><tr><th>Item</th><th class="num">Going out now</th></tr></thead><tbody>${lines.map((l, i) => `<tr>
      <td><div style="font-weight:600;">${flowEsc(l.itemName || l.itemNo || '—')}</div><div style="font-size:11.5px;color:var(--hx-ink-3);">
        ${o2cQty(l.delivered)} of ${o2cQty(l.ordered)} delivered · ${o2cQty(l.received)} received</div></td>
      <td class="num"><input type="number" min="0" step="any" class="o2cDq" data-i="${i}" value="${o2cDeliverFill(l)}" aria-label="Quantity of ${flowEsc(l.itemName || l.itemNo || 'this item')}"
        style="width:7rem;text-align:right;padding:6px 8px;border:1px solid var(--hx-hair);border-radius:var(--hx-r-sm);background:var(--hx-glass-solid);color:var(--hx-ink);"></td></tr>`).join('')}</tbody></table>
    <div class="flow-form" style="margin-bottom:.25rem;">
      <div><label for="o2cDrNo">Delivery receipt no. <span style="font-weight:400;color:var(--hx-ink-3);">(blank: numbered DR-…)</span></label><input type="text" id="o2cDrNo" maxlength="40"></div>
      <div><label for="o2cDrDate">Delivered on *</label><input type="date" id="o2cDrDate" value="${flowToday()}"></div>
      <div><label for="o2cDrBy">Received by *</label><input type="text" id="o2cDrBy" maxlength="120" placeholder="who signed for it at the client" list="o2cDrByList" autocomplete="off">
        <datalist id="o2cDrByList">${(O2C.receivers || []).map(n => `<option value="${flowEsc(n)}"></option>`).join('')}</datalist></div>
      <div><label for="o2cDrCost">Delivery cost (₱)</label><input type="number" id="o2cDrCost" min="0" step="any" placeholder="0.00"></div>
      <div class="full"><label for="o2cDrNotes">Notes</label><input type="text" id="o2cDrNotes" maxlength="300"></div>
      <div class="full"><label for="o2cDrFile">Signed receipt <span style="font-weight:400;color:var(--hx-ink-3);">(optional: attach it now, or later)</span></label>
        <input type="file" id="o2cDrFile" accept="application/pdf,image/*" style="font:inherit;font-size:13px;max-width:100%;"></div>
    </div>
    <div class="flow-actions" style="margin:.25rem 0 0;justify-content:flex-end;">
      <button type="button" class="btn btn-sm btn-secondary" onclick="o2cDeliveryForm(false)">Cancel</button>
      <button type="button" class="btn btn-sm btn-primary primary" id="o2cDelSave" onclick="o2cSaveDelivery()">Record delivery</button>
    </div></div>`;
}

function o2cDeliveryForm(open) {
  O2C.form = !!open;
  if (open && !O2C.ref) O2C.ref = flowClientRef();     // one per delivery: a reason resend or a retry keeps it
  o2cSheetRender('');
  if (open) { const f = document.querySelector('#o2cDelForm .o2cDq'); if (f) f.focus(); }
}

/** The createDelivery payload from what was typed, or the first thing to fix. */
function o2cDeliveryPayload(soNo, f, lines, clientRef) {
  const t = v => String(v == null ? '' : v).trim();
  const qty = f.qty || [];
  if (qty.some(v => t(v) !== '' && (isNaN(Number(v)) || Number(v) < 0))) return { error: 'A quantity cannot be below zero.' };
  const items = [];
  lines.forEach((l, i) => { const q = Number(qty[i]) || 0; if (q > 0) items.push({ itemId: l.itemId || '', itemNo: l.itemNo || '', itemName: l.itemName || l.itemNo || '', qty: q }); });
  if (!items.length) return { error: 'Enter how many of each item went out.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t(f.date))) return { error: 'Enter the day the goods were delivered.' };
  if (!t(f.receivedBy)) return { error: 'Enter who received the goods at the client.' };
  const cost = t(f.deliveryCost);
  if (cost && (isNaN(Number(cost)) || Number(cost) < 0)) return { error: 'The delivery cost cannot be below zero.' };
  return { payload: { soNo: String(soNo), drNo: t(f.drNo), date: t(f.date), receivedBy: t(f.receivedBy), deliveryCost: cost ? Number(cost) : 0,
                      notes: t(f.notes), items: JSON.stringify(items), clientRef } };
}

async function o2cSaveDelivery() {
  const btn = document.getElementById('o2cDelSave');
  const f = { drNo: o2cVal('o2cDrNo'), date: o2cVal('o2cDrDate'), receivedBy: o2cVal('o2cDrBy'), deliveryCost: o2cVal('o2cDrCost'),
              notes: o2cVal('o2cDrNotes'), qty: Array.from(document.querySelectorAll('#o2cDelForm .o2cDq')).map(e => e.value) };
  const built = o2cDeliveryPayload(O2C.so.soNo, f, (O2C.order && O2C.order.lines) || [], O2C.ref || (O2C.ref = flowClientRef()));
  if (built.error) { flowMsg('o2cDelMsg', built.error, false); return; }
  const fileEl = document.getElementById('o2cDrFile'), file = fileEl && fileEl.files && fileEl.files[0] ? fileEl.files[0] : null;
  if (btn) { btn.disabled = true; btn.textContent = 'Recording…'; }
  try {
    const res = await o2cSave('createDelivery', built.payload);
    if (!res.success) throw new Error(res.message);
    let up = null;
    if (file && res.drNo) {                          // A428 — the signed receipt with the delivery: one step fewer
      if (btn && document.body.contains(btn)) btn.textContent = 'Attaching the signed receipt…';
      up = await flowAttachFile('Delivery', res.drNo, 'delivered_client', file);
    }
    O2C.form = false; O2C.ref = '';
    await o2cOrderLoad(O2C.seq);                     // postFlow cleared the cache: this reads the delivery back
    flowMsg('o2cDelMsg', up ? flowReceiptSaid(res.message, up) : res.message, true, up && !up.ok ? { stay: true } : undefined);
    const at = () => O2C.dels.findIndex(d => d.drNo === res.drNo);   // looked up on the click: the list may have moved
    if (!(up && up.ok) && at() >= 0 && typeof hxSnackbar === 'function') hxSnackbar('Delivery ' + res.drNo + ' recorded.', { action: 'Attach signed receipt', sticky: true, onAction: () => { if (at() >= 0) o2cAttach(at()); } });   // A427 E4 — the next step stays
    if (typeof loadSOs === 'function') loadSOs();    // its status in the list moves with it
  } catch (e) {
    flowMsg('o2cDelMsg', e.message, false);
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = 'Record delivery'; }
  }
}

/** The signed receipt is filed on the delivery itself; the "on file" mark follows when the window closes. */
function o2cAttach(i) {
  const d = O2C.dels[i];
  if (!d || typeof openDocsModal !== 'function') return;
  if (o2cCan(O2C_RECORDERS) && d.status !== 'Void') openDocsModal('Delivery', d.drNo, 'Delivery ' + d.drNo, 'delivered_client');
  else openDocsModal('Delivery', d.drNo, 'Delivery ' + d.drNo);
  const el = document.getElementById('flowDocsModal');
  if (!el || typeof MutationObserver !== 'function') return;
  const seq = O2C.seq;
  const mo = new MutationObserver(() => { if (!el.classList.contains('open')) { mo.disconnect(); if (seq === O2C.seq) o2cOrderLoad(seq); } });
  mo.observe(el, { attributes: true, attributeFilter: ['class'] });
}

function o2cVoidDelivery(i) {
  const d = O2C.dels[i];
  const tr = document.querySelector(`#o2cSheet tr[data-i="${i}"]`);
  if (!d || !tr) return;
  const old = document.getElementById('o2cWhyRow'); if (old) old.remove();
  const why = document.createElement('tr');
  why.id = 'o2cWhyRow';
  why.innerHTML = '<td colspan="8" style="background:var(--hx-inset);"></td>';
  tr.parentNode.insertBefore(why, tr.nextSibling);
  o2cAskWhy(why.firstChild, { wrap: why, label: 'Why is delivery ' + d.drNo + ' void?', go: 'Void delivery', run: async (reason) => {
    const res = await postFlow('voidDelivery', { drNo: d.drNo, reason });
    if (!res.success) return res.message;
    await o2cOrderLoad(O2C.seq);
    flowMsg('o2cDelMsg', res.message, true);
    if (typeof loadSOs === 'function') loadSOs();
  } });
}

/* ── the director moves one order between the two ways (setOrderMode) ── */

function o2cMoveHtml(s) {
  if (o2cRole() !== 'director' || flowIsViewerOnly() || !s) return '';
  const isNew = s.orderWay === 'new';
  return `<div id="o2cMove" style="display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;padding:.55rem .75rem;border:1px solid var(--hx-glass-line);border-radius:var(--hx-r-md);margin:.25rem 0 .75rem;font-size:12.5px;">
      <span>${isNew ? 'Recorded the new way: its cost sheet reads its receivings, payments and invoices.' : 'Recorded the old way: its cost sheet is kept by hand.'}</span>
      <button type="button" class="btn btn-sm btn-secondary" style="margin-left:auto;" onclick="o2cMoveAsk()">${isNew ? 'Move back to the old way' : 'Move to the new way'}</button>
    </div><div id="o2cMoveMsg" class="flow-msg" style="display:none;"></div>`;
}

function o2cMoveAsk() {
  const box = document.getElementById('o2cMove');
  if (!box || !O2C.so) return;
  const toNew = O2C.so.orderWay !== 'new';
  box.innerHTML = `<div style="flex:1 1 100%;">${toNew
      ? 'An order moves to the new way before its first invoice. From then on its deliveries, cost and status come from its records.'
      : 'Its cost sheet can be edited by hand again. Deliveries and shipments already recorded stay on file.'}</div>
    <input type="text" id="o2cMoveNote" maxlength="300" placeholder="Note (optional)" aria-label="Note"
      style="flex:1 1 240px;padding:6px 9px;border:1px solid var(--hx-hair);border-radius:var(--hx-r-sm);background:var(--hx-glass-solid);color:var(--hx-ink);">
    <button type="button" class="btn btn-sm btn-secondary" onclick="o2cSheetRender('')">Keep it</button>
    <button type="button" class="btn btn-sm btn-primary primary" id="o2cMoveGo" onclick="o2cMove('${toNew ? 'new' : 'legacy'}')">${toNew ? 'Move to the new way' : 'Move back'}</button>`;
}

async function o2cMove(mode) {
  const btn = document.getElementById('o2cMoveGo'), soNo = String(O2C.so.soNo);
  if (btn) { btn.disabled = true; btn.textContent = 'Moving…'; }
  try {
    const res = await postFlow('setOrderMode', { soNo, mode, note: o2cVal('o2cMoveNote') });
    if (!res.success) throw new Error(res.message);
    if (typeof O2C.onMoved === 'function') await O2C.onMoved(soNo, res);   // A428 — the Order recording page
    else {
      if (typeof loadSOs === 'function') await loadSOs();
      if (typeof soViewItems === 'function') soViewItems(soNo);   // the sheet changes shape with the way
    }
    flowMsg('o2cMoveMsg', res.message, true);
  } catch (e) {
    flowMsg('o2cMoveMsg', e.message, false);
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = mode === 'new' ? 'Move to the new way' : 'Move back'; }
  }
}

/** The edit form's Status: a new order shows the status as worked out, and no picker. Built on first need. */
function o2cStatusField(s) {
  const sel = document.getElementById('status');
  if (!sel) return;
  let note = document.getElementById('o2cStatusRead');
  const isNew = !!(s && s.orderWay === 'new');
  if (!note) {
    if (!isNew) return;
    note = document.createElement('div');
    note.id = 'o2cStatusRead';
    note.style.cssText = 'padding:6px 0;font-size:12.5px;';
    sel.parentNode.appendChild(note);
  }
  sel.style.display = isNew ? 'none' : '';
  note.style.display = isNew ? '' : 'none';
  if (isNew) note.innerHTML = o2cSOStatus(s.status) + ' <span style="color:var(--hx-ink-3);">worked out from its deliveries, invoices and payments</span>';
}

/* ── shipments ──────────────────────────────────────────────────────────────────────────────────── */

const O2CS = { row: null, lines: [], seq: 0 };

function o2cShipStatusIs(s, st) { return String(s.status || 'Pending').toLowerCase() === String(st || '').toLowerCase(); }

/** Under the shipment number in the list: its PO, forwarder and lines. */
function o2cShipSummary(s) {
  const lines = (s.lines || []).map(l => o2cQty(l.qty) + ' × ' + (l.itemName || l.itemId)).join('; ');
  const bits = [s.poNo ? 'PO ' + s.poNo : '', s.forwarder || '', lines].filter(Boolean);
  return bits.length ? `<div style="font-size:11.5px;color:var(--hx-ink-3);max-width:340px;">${flowEsc(bits.join(' · '))}</div>` : '';
}

/** Once per load: the Add button for those who record shipments, and the computed statuses in the filter. */
function o2cShipToolbar() {
  const meta = document.getElementById('shMeta'), sel = document.getElementById('shStatus');
  if (meta && !document.getElementById('o2cAddBtn') && o2cCan(O2C_RECORDERS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'o2cAddBtn'; b.className = 'btn btn-sm btn-primary primary';
    b.textContent = 'Add a shipment';
    b.onclick = () => o2cShipAdd('');
    meta.parentNode.insertBefore(b, meta);
  }
  if (sel && !sel.dataset.o2c) {
    sel.dataset.o2c = '1';
    ['Ordered', 'Paid', 'Void'].forEach(v => { const op = document.createElement('option'); op.textContent = v; sel.appendChild(op); });
  }
}

/** A new order's shipment and the order's own lines, as one list to type quantities into. */
function o2cShipLinesMerge(shipLines, orderLines) {
  const out = [], key = l => String(l.itemId || l.itemName || '');
  (shipLines || []).forEach(l => out.push({ itemId: l.itemId || '', itemName: l.itemName || '', qty: flowNum(l.qty), ordered: null }));
  (orderLines || []).forEach(l => {
    const hit = out.find(x => key(x) === key(l) || (l.itemId && x.itemId === l.itemId));
    if (hit) { hit.ordered = flowNum(l.ordered); if (!hit.itemName) hit.itemName = l.itemName || l.itemNo || ''; return; }
    out.push({ itemId: l.itemId || '', itemName: l.itemName || l.itemNo || '', qty: 0, ordered: flowNum(l.ordered) });
  });
  return out;
}

function o2cShipLinesHtml(lines, locked, cls) {
  if (!lines.length) return '<p class="flow-empty">No lines yet.</p>';
  return `<table class="flow-table"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">On this shipment</th></tr></thead><tbody>${lines.map((l, i) => `<tr>
    <td>${flowEsc(l.itemName || l.itemId || '—')}</td><td class="num">${l.ordered == null ? '—' : o2cQty(l.ordered)}</td>
    <td class="num"><input type="number" min="0" step="any" class="${cls || 'o2cShQ'}" data-i="${i}" value="${flowNum(l.qty)}"${locked ? ' disabled' : ''} aria-label="Quantity of ${flowEsc(l.itemName || 'this item')}"
      style="width:6.5rem;text-align:right;padding:5px 7px;border:1px solid var(--hx-hair);border-radius:7px;"></td></tr>`).join('')}</tbody></table>`;
}

/** Called at the end of shRenderTimeline. A new order's shipment: the status read-only, forwarder, PO and lines,
 *  and for the director or admin, void and delete. Anything else is left exactly as rendered. */
function o2cShipTimeline(row) {
  if (!row || row.orderWay !== 'new') return;
  const grid = document.querySelector('#shTlBody .sh-editgrid');
  if (!grid) return;
  O2CS.row = row;
  const isVoid = row.status === 'Void', edit = !flowIsViewerOnly() && !isVoid;
  const sel = document.getElementById('shStatusEdit');
  if (sel) sel.parentNode.innerHTML = `<label>Status</label><div style="padding:.35rem 0;">${o2cShipStatus(row)}</div>
    <div style="font-size:.68rem;color:var(--hx-ink-3);">Worked out from the PO, its payment and the receiving</div>`;
  const rem = document.getElementById('shRemarks');
  const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; grid.insertBefore(d, rem ? rem.parentNode : null); };
  add(`<label for="o2cShFwd">Forwarder</label><input type="text" id="o2cShFwd" maxlength="120" value="${flowEsc(row.forwarder || '')}">`);
  add(`<label>PO</label><input type="text" value="${flowEsc(row.poNo || '—')}" disabled>`);
  if (!edit) grid.querySelectorAll('input, select').forEach(el => { el.disabled = true; });
  const acts = grid.nextElementSibling;                 // the "Save details" row
  if (isVoid && acts) acts.querySelectorAll('.btn').forEach(b => { b.style.display = 'none'; });
  const box = document.createElement('div');
  box.id = 'o2cShBox';
  // The director or admin; the server refuses either while goods were received against it, and says why.
  const mayRemove = o2cCan(['director', 'admin']), mayDelete = mayRemove && (typeof hxMayDelete !== 'function' || hxMayDelete());
  box.innerHTML = (isVoid ? `<div class="sh-kindnote">This shipment is void${row.voidReason ? ': ' + flowEsc(row.voidReason) : '.'}</div>` : '') +
    `<div class="sh-phase-h" style="margin-top:.2rem;">What is on this shipment</div><div id="o2cShLines">${o2cShipLinesHtml(O2CS.lines = o2cShipLinesMerge(row.lines, null), !edit)}</div>
    <div class="flow-actions" style="margin:.6rem 0;">
      ${o2cCan(O2C_RECORDERS) ? `<button type="button" class="btn btn-sm btn-secondary" onclick="o2cShipAdd(O2CS.row.soNo)">Add another shipment for ${flowEsc(row.soNo)}</button>` : ''}
      ${mayRemove || mayDelete ? '<span style="margin-left:auto;"></span>' : ''}
      ${mayRemove && !isVoid ? '<button type="button" class="btn btn-sm btn-secondary" onclick="o2cShipVoid()">Void shipment</button>' : ''}
      ${mayDelete ? '<button type="button" class="btn btn-sm btn-danger" onclick="o2cShipDelete()">Delete</button>' : ''}
    </div><div id="o2cShWhy"></div><div id="o2cShMsg" class="flow-msg" style="display:none;"></div>`;
  if (acts) acts.parentNode.insertBefore(box, acts.nextSibling);
  const seq = ++O2CS.seq;
  fetchFlow('getO2COrder', { soNo: row.soNo }).then(o => {   // the order's other lines, so one can be added here
    if (seq !== O2CS.seq || !o || !o.success || !document.getElementById('o2cShLines')) return;
    const typed = Array.from(document.querySelectorAll('#o2cShLines .o2cShQ')).map(e => e.value);
    O2CS.lines = o2cShipLinesMerge(row.lines, o.lines);
    typed.forEach((v, i) => { if (O2CS.lines[i]) O2CS.lines[i].qty = v; });
    document.getElementById('o2cShLines').innerHTML = o2cShipLinesHtml(O2CS.lines, !edit);
  }).catch(() => {});
}

/** shSaveHeader's payload for a new order's shipment: no status (it is worked out), plus forwarder and lines. */
function o2cShipHeaderPayload(id) {
  const qty = Array.from(document.querySelectorAll('#o2cShLines .o2cShQ')).map(e => e.value);
  const items = O2CS.lines.map((l, i) => ({ itemId: l.itemId, itemName: l.itemName, qty: Number(qty[i]) || 0 })).filter(l => l.qty > 0);
  return { shipmentId: id, mode: o2cVal('shMode'), etd: o2cVal('shEtd'), eta: o2cVal('shEta'), awb: o2cVal('shAwb'),
           principal: o2cVal('shPrincipal'), remarks: o2cVal('shRemarks'), forwarder: o2cVal('o2cShFwd'), items: JSON.stringify(items) };
}
function o2cShipIsNew(id) { const r = (typeof shList !== 'undefined' ? shList : []).find(x => String(x.shipmentId) === String(id)); return !!(r && r.orderWay === 'new'); }

function o2cShipVoid() {
  const host = document.getElementById('o2cShWhy'), row = O2CS.row;
  if (!host || !row) return;
  o2cAskWhy(host, { label: 'Why is shipment ' + row.shipmentId + ' void?', go: 'Void shipment', run: async (reason) => {
    const res = await postFlow('voidShipment', { shipmentId: row.shipmentId, reason });
    if (!res.success) return res.message;
    await o2cShipReload(row.shipmentId, res.message);
  } });
}

function o2cShipDelete() {
  const host = document.getElementById('o2cShWhy'), row = O2CS.row;
  if (!host || !row) return;
  host.innerHTML = `<div class="flow-actions" style="margin:.3rem 0;"><span style="font-size:12.5px;">Delete ${flowEsc(row.shipmentId)} for good? Only a shipment with nothing recorded on it can go; otherwise void it.</span>
    <button type="button" class="btn btn-sm btn-secondary" onclick="document.getElementById('o2cShWhy').innerHTML=''">Keep it</button>
    <button type="button" class="btn btn-sm btn-danger" id="o2cShDelGo">Delete shipment</button></div>`;
  document.getElementById('o2cShDelGo').onclick = async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Deleting…';
    try {
      const res = await postFlow('deleteShipment', { shipmentId: row.shipmentId });
      if (!res.success) throw new Error(res.message);
      if (typeof shClose === 'function') shClose();
      if (typeof loadShipments === 'function') loadShipments();
      if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
      if (typeof hxToast === 'function') hxToast(res.message, { tone: 'ok' });
    } catch (e) { host.innerHTML = ''; flowMsg('o2cShMsg', e.message, false); }
  };
}

async function o2cShipReload(id, msg) {
  if (typeof loadShipments === 'function') await loadShipments();
  if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  if (typeof shOpen === 'function') await shOpen(id);
  if (msg) flowMsg('o2cShMsg', msg, true);
}

/* ── add a shipment to a new order ── */

const O2CA = { sos: [], pos: [], lines: [], ref: '' };

function o2cShipAddEl() {
  let el = document.getElementById('o2cShAdd');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'o2cShAdd';
  el.className = 'flow-modal-overlay';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'o2cAddTitle');
  el.innerHTML = `<div class="flow-modal" style="max-width:720px;">
    <h3 id="o2cAddTitle">Add a shipment</h3>
    <div class="sub">For an order recorded the new way: one shipment per lot of goods on its way, each with its own lines.</div>
    <div class="flow-form">
      <div><label for="o2cAddSo">Sales order *</label><select id="o2cAddSo" onchange="o2cShipAddSo()"></select></div>
      <div><label for="o2cAddPo">Purchase order</label><select id="o2cAddPo" onchange="o2cShipAddLines()"></select></div>
      <div><label for="o2cAddMode">Mode</label><select id="o2cAddMode"><option value="">—</option><option>AIR</option><option>SEA</option><option>LOCAL</option></select></div>
      <div><label for="o2cAddEtd">ETD</label><input type="date" id="o2cAddEtd"></div>
      <div><label for="o2cAddEta">ETA</label><input type="date" id="o2cAddEta"></div>
      <div><label for="o2cAddAwb">AWB / tracking</label><input type="text" id="o2cAddAwb"></div>
      <div><label for="o2cAddFwd">Forwarder</label><input type="text" id="o2cAddFwd" maxlength="120"></div>
      <div class="full"><label for="o2cAddRem">Remarks</label><input type="text" id="o2cAddRem"></div>
    </div>
    <div class="group-title">What is on it</div>
    <div id="o2cAddLines"></div>
    <div id="o2cAddMsg" class="flow-msg" style="display:none;"></div>
    <div class="flow-modal-foot">
      <button type="button" class="btn btn-secondary" onclick="o2cShipAddClose()">Cancel</button>
      <button type="button" class="btn btn-primary primary" id="o2cAddSave" onclick="o2cShipAddSave()">Add shipment</button>
    </div></div>`;
  el.onclick = (e) => { if (e.target === el) o2cShipAddClose(); };
  el.onkeydown = (e) => { if (e.key === 'Escape') o2cShipAddClose(); };
  document.body.appendChild(el);
  return el;
}
function o2cShipAddClose() { const el = document.getElementById('o2cShAdd'); if (el) el.classList.remove('open'); }

async function o2cShipAdd(soNo) {
  if (typeof shClose === 'function' && document.getElementById('shOverlay') && document.getElementById('shOverlay').style.display === 'block') shClose();
  const el = o2cShipAddEl();
  ['o2cAddMode', 'o2cAddEtd', 'o2cAddEta', 'o2cAddAwb', 'o2cAddFwd', 'o2cAddRem'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('o2cAddMsg').style.display = 'none';
  document.getElementById('o2cAddSo').innerHTML = '<option value="">Loading…</option>';
  document.getElementById('o2cAddLines').innerHTML = '';
  O2CA.ref = flowClientRef();
  el.classList.add('open');
  try {
    const [so, po] = await Promise.all([fetchFlow('getSalesOrders'), fetchFlow('getPurchaseOrders')]);
    O2CA.sos = ((so && so.data) || []).filter(s => s.orderWay === 'new');
    O2CA.pos = (po && po.data) || [];
  } catch (e) { flowMsg('o2cAddMsg', e.message, false); return; }
  const sel = document.getElementById('o2cAddSo');
  sel.innerHTML = O2CA.sos.length ? '<option value="">Choose the order…</option>' + O2CA.sos.map(s =>
    `<option value="${flowEsc(s.soNo)}">${flowEsc(s.soNo)} · ${flowEsc(s.customer || '')}</option>`).join('') : '<option value="">No order is recorded the new way yet</option>';
  sel.value = O2CA.sos.some(s => String(s.soNo) === String(soNo)) ? String(soNo) : '';
  o2cShipAddSo();
}

function o2cShipAddSo() {
  const soNo = o2cVal('o2cAddSo');
  const pos = O2CA.pos.filter(p => String(p.soNo) === soNo && p.status !== 'Rejected');
  document.getElementById('o2cAddPo').innerHTML = '<option value="">No PO yet</option>' + pos.map(p =>
    `<option value="${flowEsc(p.poNo)}">${flowEsc(p.poNo)} · ${flowEsc(p.supplier || '')} · ${flowEsc(p.status || '')}</option>`).join('');
  if (pos.length === 1) document.getElementById('o2cAddPo').value = String(pos[0].poNo);
  o2cShipAddLines();
}

/** The lines start from the PO picked (what was bought), else from the order (what was sold). */
function o2cShipAddLinesFrom(so, po) {
  const src = po ? (po.items || []) : so ? (so.items || []) : [];
  return src.map(it => ({ itemId: it.itemId || '', itemName: it.itemName || it.itemNo || '', qty: flowNum(it.qty), ordered: null }));
}
function o2cShipAddLines() {
  const so = O2CA.sos.find(s => String(s.soNo) === o2cVal('o2cAddSo'));
  const po = O2CA.pos.find(p => String(p.poNo) === o2cVal('o2cAddPo'));
  O2CA.lines = o2cShipAddLinesFrom(so, po);
  document.getElementById('o2cAddLines').innerHTML = so ? o2cShipLinesHtml(O2CA.lines, false, 'o2cAddQ')
    : '<p class="flow-empty">Choose the order first.</p>';
}

/** The createShipment payload from the form, or the first thing to fix. */
function o2cShipPayload(f, lines, clientRef) {
  if (!f.soNo) return { error: 'Choose the sales order.' };
  if (f.etd && f.eta && f.eta < f.etd) return { error: 'The ETA is before the ETD.' };
  const qty = f.qty || [];
  if (qty.some(v => String(v).trim() !== '' && (isNaN(Number(v)) || Number(v) < 0))) return { error: 'A quantity cannot be below zero.' };
  const items = lines.map((l, i) => ({ itemId: l.itemId || '', itemName: l.itemName || '', qty: Number(qty[i]) || 0 })).filter(l => l.qty > 0);
  if (!items.length) return { error: 'Enter what is on this shipment.' };
  return { payload: { soNo: f.soNo, poNo: f.poNo || '', mode: f.mode || '', etd: f.etd || '', eta: f.eta || '', awb: f.awb || '',
                      forwarder: f.forwarder || '', remarks: f.remarks || '', items: JSON.stringify(items), clientRef } };
}

async function o2cShipAddSave() {
  const f = { soNo: o2cVal('o2cAddSo'), poNo: o2cVal('o2cAddPo'), mode: o2cVal('o2cAddMode'), etd: o2cVal('o2cAddEtd'), eta: o2cVal('o2cAddEta'),
              awb: o2cVal('o2cAddAwb'), forwarder: o2cVal('o2cAddFwd'), remarks: o2cVal('o2cAddRem'),
              qty: Array.from(document.querySelectorAll('#o2cAddLines .o2cAddQ')).map(e => e.value) };
  const built = o2cShipPayload(f, O2CA.lines, O2CA.ref);
  if (built.error) { flowMsg('o2cAddMsg', built.error, false); return; }
  const btn = document.getElementById('o2cAddSave');
  btn.disabled = true; btn.textContent = 'Adding…';
  try {
    const res = await o2cSave('createShipment', built.payload);
    if (!res.success) throw new Error(res.message);
    o2cShipAddClose();
    if (typeof hxToast === 'function') hxToast(res.message, { tone: 'ok' });
    if (typeof loadShipments === 'function') await loadShipments();
    if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { flowMsg('o2cAddMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Add shipment'; }
}
