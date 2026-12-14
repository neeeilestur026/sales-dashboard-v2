/* A427 F1 — a new-way order whose lines were TYPED BY HAND, through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-typed-items.js
 *
 * The 13 Dec 2026 re-test on live: the order's lines had no Item ID (typed, not picked from the Item Book), while
 * strict item matching gave its PO and receiving lines one. Every count keyed rows by "Item ID, else name", so the two
 * sides never met: the tracker read 0 for Purchased, Received, Delivered, Invoiced; every delivery asked a reason
 * ("0 received"); the shipment stayed Arrived and the order never reached Paid. Every A426 suite seeded an Item ID on
 * the order line, which is why none of them saw it.
 *
 * Pinned:
 *   1. the tracker counts a typed line through PO, receiving, delivery and invoice;
 *   2. delivering what was received asks no reason; delivering more than was received still does;
 *   3. the shipment turns Delivered and the order Invoiced, then Paid;
 *   4. a PO line under a different name still meets the order line through the stock row both resolve to;
 *   5. an item the order lists twice is filled line by line;
 *   6. two orders of the same item keep their own cost (₱12,500 and ₱9,200).
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);

const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };

function boot(extra) {
  const store = Object.assign({
    FlowSettings: [{ Key: 'o2c', Value: 'on' }, { Key: 'o2cStart', Value: '2026-01-01' }, { Key: 'itemStrictMatch', Value: 'on' }],
    Inventory: [], ItemDetails: [],
    SalesOrders: [], SalesOrderItems: [], PurchaseOrders: [], PurchaseOrderItems: [], APAging: [], Shipments: [],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
const so = (ctx, soNo, lines) => call(ctx, 'createSalesOrder', Object.assign({ soNo, customer: 'ACME', vatType: 'VAT-12', date: '2026-12-01',
  items: JSON.stringify(lines) }, ADM));
const po = (ctx, store, poNo, soNo, lines) => {
  const r = call(ctx, 'createPurchaseOrder', Object.assign({ poNo, soNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-12-02',
    items: JSON.stringify(lines), overrideReason: 'test PO' }, ACC));
  const row = store.PurchaseOrders.find(x => x['PO No'] === poNo);
  if (row) row.Status = 'Approved';
  return r;
};
const receive = (ctx, store, poNo, qtys, extra) => {
  const lines = store.PurchaseOrderItems.filter(x => x['PO No'] === poNo).map((x, i) => ({ itemNo: x['Item No'], itemName: x['Item Name'],
    itemId: x['Item ID'], qty: qtys[i], price: x['Purchase Price/Unit (FC)'] }));
  return call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-12-05', confirmNoDocs: true,
    items: JSON.stringify(lines) }, ACC, extra || {}));
};
const order = (ctx, soNo) => call(ctx, 'getO2COrder', Object.assign({ soNo }, ACC));
const sign = (store, drNo) => store.Documents.push({ 'Doc ID': 'DOC-' + drNo, 'Module': 'Delivery', 'Ref No': drNo, 'Doc Type': 'delivered_client', 'File Name': drNo + '.pdf' });

sec('1–3 · one typed line, from PO to Paid');
{
  const { ctx, store } = boot();
  let r = so(ctx, 'SO-T1', [{ itemNo: 'N/A', itemName: 'Hydraulic pump 2HP', qty: 2, price: 20000 }]);
  ok('the order is new-way and its line has no Item ID', r.success && store.OrderMode.some(m => m['SO No'] === 'SO-T1' && m.Mode === 'new') &&
     !store.SalesOrderItems[0]['Item ID'], [r, store.SalesOrderItems[0]]);
  r = po(ctx, store, 'PO-T1', 'SO-T1', [{ itemNo: 'N/A', itemName: 'Hydraulic pump 2HP', qty: 2, price: 12500 }]);
  ok('its PO line is given an Item ID by strict matching', r.success && !!store.PurchaseOrderItems[0]['Item ID'], [r, store.PurchaseOrderItems[0]]);
  r = receive(ctx, store, 'PO-T1', [2]);
  ok('received', r.success, r);
  let o = order(ctx, 'SO-T1');
  const l = o.lines[0];
  ok('the tracker counts it: 2 purchased, 2 received', l.purchased === 2 && l.received === 2, l);
  ok('  and gives the line the stock row\'s id, so the delivery form sends it', l.itemId === store.PurchaseOrderItems[0]['Item ID'], l);

  r = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-T1', date: '2026-12-06', receivedBy: 'J. Cruz',
    items: JSON.stringify([{ itemId: l.itemId, itemName: l.itemName, qty: 2 }]) }, ADM));
  ok('delivering what was received asks no reason (it asked "0 received" before)', r.success && !r.needsReason, r);
  const drNo = r.drNo;
  r = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-T1', date: '2026-12-06', receivedBy: 'J. Cruz',
    items: JSON.stringify([{ itemName: 'Hydraulic pump 2HP', qty: 1 }]) }, ADM));
  ok('  a third unit, by name only, still needs a reason (above ordered and received)', !r.success && r.needsReason &&
     (r.problems || []).some(p => p.rule === 'deliveredAboveOrdered') && (r.problems || []).some(p => p.rule === 'deliveredBeforeReceived'), r);

  o = order(ctx, 'SO-T1');
  ok('the tracker shows it delivered, and the order Delivered', o.lines[0].delivered === 2 && o.status === 'Delivered', [o.lines[0], o.status]);
  const sh = call(ctx, 'getShipments', ADM);
  const mine = ((sh && sh.data) || []).filter(x => x.soNo === 'SO-T1');
  ok('the shipment turns Delivered (it stayed Arrived)', mine.length && mine.every(x => x.status === 'Delivered'), mine.map(x => [x.shipmentId, x.status]));

  sign(store, drNo);
  r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-T1', drNo, date: '2026-12-07',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump 2HP', qty: 2, price: 20000 }]) }, ACC));
  ok('invoiced from the delivery', r.success, r);
  o = order(ctx, 'SO-T1');
  ok('the tracker shows it invoiced, and the order Invoiced', o.lines[0].invoiced === 2 && o.status === 'Invoiced', [o.lines[0], o.status]);
  ok('  costed at its own receiving: ₱25,000', Math.abs(store.Invoices[0]['Total COGS'] - 25000) < 0.01, store.Invoices[0]);
  const ar = store.ARAging[0];
  r = call(ctx, 'recordCollection', Object.assign({ arNo: ar['AR No'], received: ar['Amount (PHP)'] - 400, ewt: 400, date: '2026-12-08', method: 'Cheque', ref: 'CHK 501', confirmNoDocs: true }, ACC));
  ok('paid in full', r.success, r);
  o = order(ctx, 'SO-T1');
  ok('the order turns Paid, and Collected shows the pesos', o.status === 'Paid' && Math.abs(o.lines[0].collected - 40000) < 0.01, [o.status, o.lines[0]]);
}

sec('4 · a PO line typed under another name');
{
  const { ctx, store } = boot({ Inventory: [{ 'Item No': 'HP-2', 'Description': 'Hydraulic pump 2HP', 'Available Balance': 0, 'Purchase Price/Unit': 0,
    'Shipping Cost/Unit': 0, 'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00042' }] });
  so(ctx, 'SO-T2', [{ itemNo: 'HP-2', itemName: 'Hydraulic pump 2HP', qty: 3, price: 20000 }]);
  store.SalesOrderItems[0]['Item ID'] = '';          // typed: no id on the order line
  po(ctx, store, 'PO-T2', 'SO-T2', [{ itemNo: 'HP-2', itemName: 'HYD PUMP 2 HP (supplier name)', qty: 3, price: 9000 }]);
  receive(ctx, store, 'PO-T2', [3]);
  const l = order(ctx, 'SO-T2').lines[0];
  ok('the code (and the stock row it names) joins them: 3 purchased, 3 received', l.purchased === 3 && l.received === 3, l);
}

sec('5 · an item the order lists twice');
{
  const { ctx, store } = boot();
  so(ctx, 'SO-T3', [{ itemNo: 'N/A', itemName: 'Torque wrench', qty: 2, price: 5000 }, { itemNo: 'N/A', itemName: 'Torque wrench', qty: 3, price: 4800 }]);
  po(ctx, store, 'PO-T3', 'SO-T3', [{ itemNo: 'N/A', itemName: 'Torque wrench', qty: 5, price: 3000 }]);
  receive(ctx, store, 'PO-T3', [4]);
  const o = order(ctx, 'SO-T3');
  ok('5 purchased spread 2 + 3, 4 received spread 2 + 2', o.lines[0].purchased === 2 && o.lines[1].purchased === 3 &&
     o.lines[0].received === 2 && o.lines[1].received === 2, o.lines);
}

sec('6 · two orders of the same item keep their own cost');
{
  const { ctx, store } = boot();
  so(ctx, 'SO-A1', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1, price: 20000 }]);
  so(ctx, 'SO-A2', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1, price: 20000 }]);
  po(ctx, store, 'PO-A1', 'SO-A1', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1, price: 12500 }]);
  po(ctx, store, 'PO-A2', 'SO-A2', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1, price: 9200 }]);
  receive(ctx, store, 'PO-A1', [1]);
  receive(ctx, store, 'PO-A2', [1]);
  ['SO-A1', 'SO-A2'].forEach(n => {
    const l = order(ctx, n).lines[0];
    const d = call(ctx, 'createDelivery', Object.assign({ soNo: n, date: '2026-12-06', receivedBy: 'J. Cruz', items: JSON.stringify([{ itemId: l.itemId, itemName: l.itemName, qty: 1 }]) }, ADM));
    ok(n + ': delivered with no reason', d.success && !d.needsReason, d);
    sign(store, d.drNo);
    const pv = call(ctx, 'previewInvoiceCost', Object.assign({ soNo: n, items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1 }]) }, ACC));
    const r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: n, drNo: d.drNo, date: '2026-12-07',
      items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Gear pump', qty: 1, price: 20000 }]) }, ACC));
    ok(n + ': invoiced', r.success, r);
    const saved = (store.Invoices.find(v => v['SO No'] === n) || {})['Total COGS'];
    ok(n + ': the screen\'s preview (' + pv.total + ') is the cost saved, from this order\'s receiving', pv.success && pv.orderWay === 'new' &&
       Math.abs(pv.total - saved) < 0.01 && pv.lines[0].source === 'order', [pv, saved]);
  });
  const cogs = n => (store.Invoices.find(v => v['SO No'] === n) || {})['Total COGS'];
  ok('₱12,500 and ₱9,200, each from its own receiving', Math.abs(cogs('SO-A1') - 12500) < 0.01 && Math.abs(cogs('SO-A2') - 9200) < 0.01, [cogs('SO-A1'), cogs('SO-A2')]);
}

sec('7 · the preview writes nothing, and an old-way order keeps the average');
{
  const { ctx, store } = boot();
  so(ctx, 'SO-P1', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 2, price: 20000 }]);
  po(ctx, store, 'PO-P1', 'SO-P1', [{ itemNo: 'N/A', itemName: 'Gear pump', qty: 2, price: 12500 }]);
  receive(ctx, store, 'PO-P1', [1]);
  const before = JSON.stringify(store);
  const pv = call(ctx, 'previewInvoiceCost', Object.assign({ soNo: 'SO-P1', items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Gear pump', qty: 2 }]) }, ACC));
  ok('2 billed, 1 received: one from the order, one estimated from the PO, ₱25,000', pv.success && pv.lines[0].source === 'estimate' &&
     pv.lines[0].fromOrder === 1 && pv.lines[0].estimated === 1 && Math.abs(pv.total - 25000) < 0.01, pv);
  ok('  and nothing was written', JSON.stringify(store) === before);
  store.OrderMode = store.OrderMode.filter(m => m['SO No'] !== 'SO-P1');
  store.OrderMode.push({ 'SO No': 'SO-P1', 'Mode': 'legacy' });
  const lg = call(ctx, 'previewInvoiceCost', Object.assign({ soNo: 'SO-P1', items: '[]' }, ACC));
  ok('an old-way order answers legacy (the screen keeps the average)', lg.success && lg.orderWay === 'legacy', lg);
  ok('sales may not ask', !call(ctx, 'previewInvoiceCost', Object.assign({ soNo: 'SO-P1', items: '[]' }, { actorRole: 'sales', actorName: 'Kim' })).success);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
