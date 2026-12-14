/* A427 E1 / E2 — receiving asks everything at once, and can record the same-day delivery. Through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-receiving-checklist.js
 *
 * Pinned:
 *   E1. With `collect`, every question (missing documents, already received, which shipment, a reason) comes back in
 *       ONE answer and nothing is written, not even the reason; the same save with every answer receives. A page that
 *       does not send `collect` gets today's first question, alone.
 *   E2. "Delivered to the client the same day": one save records the receiving and the delivery; the delivery's
 *       checks run first (a used DR No refuses the whole save, nothing written); only for a new-way order.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };

function boot(extra) {
  const store = Object.assign({
    FlowSettings: [{ Key: 'o2c', Value: 'on' }],
    Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO-A', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' },
                  { 'SO No': 'SO-L', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
    SalesOrderItems: [{ 'SO No': 'SO-A', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000 },
                      { 'SO No': 'SO-L', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000 }],
    PurchaseOrders: [{ 'PO No': 'PO-A', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 1000, 'Status': 'Submitted', 'Exchange Rate': 1 },
                     { 'PO No': 'PO-L', 'SO No': 'SO-L', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 1000, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [{ 'PO No': 'PO-A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' },
                         { 'PO No': 'PO-L', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' }],
    APAging: [{ 'AP No': 'AP-1', 'PO No': 'PO-A', 'Currency': 'PHP', 'Amount (FC)': 1000, 'Amount (PHP)': 1000, 'Status': 'Unpaid', 'Paid (PHP)': 0 },
              { 'AP No': 'AP-2', 'PO No': 'PO-L', 'Currency': 'PHP', 'Amount (FC)': 1000, 'Amount (PHP)': 1000, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
    Shipments: [{ 'Shipment ID': 'SHM-1', 'SO No': 'SO-A', 'PO No': 'PO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' },
                { 'Shipment ID': 'SHM-2', 'SO No': 'SO-A', 'PO No': 'PO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' },
                { 'Shipment ID': 'SHM-3', 'SO No': 'SO-L', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' }],
    OrderMode: [{ 'SO No': 'SO-A', 'Mode': 'new' }],
    MaterialsReceiving: [{ 'MR No': 'MR-OLD', 'PO No': 'PO-A', 'SO No': 'SO-A', 'Date': '2026-11-05', 'Supplier': 'Pumps Inc', 'Received By': 'Gayle' }],
    ReceivingItems: [{ 'MR No': 'MR-OLD', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty Received': 2, 'Item ID': 'ITM-00001' }],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }], Suppliers: [],
    Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [], SOCostDetails: [], Documents: [], Overrides: []
  }, extra || {});
  const ctx = load(undefined, store);
  ctx._receivingDocGaps = (poNo) => (String(poNo) === 'PO-A' ? ['Supplier sales invoice'] : []);   // one gate to answer
  return { ctx, store };
}
const LINES = (qty) => JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: 100, itemId: 'ITM-00001' }]);
const receive = (ctx, poNo, extra) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', items: LINES(3) }, ACC, extra || {}));

sec('E1 · one checklist');
{
  const { ctx, store } = boot();
  let r = receive(ctx, 'PO-A');
  ok('without collect: today\'s first question alone (the documents)', !r.success && r.missingDocs && !r.asks, r);
  const mrs = store.MaterialsReceiving.length;
  r = receive(ctx, 'PO-A', { collect: true });
  const kinds = (r.asks || []).map(a => a.kind).join(',');
  ok('with collect: documents, already received, which shipment and a reason, in one answer', !r.success && kinds === 'docs,alreadyReceived,shipment,reason', r);
  ok('  the shipment ask lists both shipments', ((r.asks || []).find(a => a.kind === 'shipment') || {}).choose.length === 2);
  ok('  the reason ask names the unapproved PO', ((r.asks || []).find(a => a.kind === 'reason') || {}).problems.some(p => p.rule === 'unapprovedPO'));
  ok('  and nothing was written', store.MaterialsReceiving.length === mrs && store.Overrides.length === 0);
  r = receive(ctx, 'PO-A', { collect: true, confirmNoDocs: true, additional: true, shipmentId: 'SHM-2' });
  ok('a reason typed with the other answers missing is not recorded yet', !r.success && (r.asks || []).map(a => a.kind).join(',') === 'reason' && store.Overrides.length === 0, r);
  r = receive(ctx, 'PO-A', { collect: true, confirmNoDocs: true, additional: true, shipmentId: 'SHM-2', overrideReason: 'Director approved by phone, PO paper follows' });
  ok('every answer in one save: received', r.success && store.MaterialsReceiving.length === mrs + 1, r);
  ok('  on the shipment picked, with the reason recorded once', store.O2CReceipts[0]['Shipment ID'] === 'SHM-2' && store.Overrides.filter(o => o.Rule === 'unapprovedPO').length === 1, store.Overrides);
}

sec('E2 · delivered to the client the same day');
{
  const { ctx, store } = boot({ MaterialsReceiving: [], ReceivingItems: [], Shipments: [{ 'Shipment ID': 'SHM-1', 'SO No': 'SO-A', 'PO No': 'PO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' }] });
  store.PurchaseOrders[0].Status = 'Approved';
  const base = { confirmNoDocs: true, collect: true, deliverSameDay: true, deliveryReceivedBy: 'J. Cruz (ACME stores)' };
  let r = receive(ctx, 'PO-A', base);
  ok('one save: received and delivered', r.success && r.mrNo && r.drNo && /Delivery DR/.test(r.message), r);
  ok('  the delivery holds the received lines, with the stock row\'s id', store.DeliveryItems.length === 1 && store.DeliveryItems[0].Qty === 3 &&
     store.DeliveryItems[0]['Item ID'] === 'ITM-00001' && store.Deliveries[0]['Received By'] === 'J. Cruz (ACME stores)', [store.Deliveries, store.DeliveryItems]);
  ok('  and asked no reason (3 received, 3 delivered)', store.Overrides.length === 0, store.Overrides);
  const o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-A' }, ACC));
  ok('  the tracker: 3 received, 3 delivered', o.lines[0].received === 3 && o.lines[0].delivered === 3, o.lines[0]);
  const mrs = store.MaterialsReceiving.length;
  r = receive(ctx, 'PO-A', Object.assign({}, base, { additional: true, deliveryDrNo: r.drNo }));
  ok('a DR No already used refuses the whole save', !r.success && /already recorded/.test(r.message) && store.MaterialsReceiving.length === mrs, r);
  r = receive(ctx, 'PO-L', { confirmNoDocs: true, deliverSameDay: true });
  ok('an old-way order: refused, record its delivery as before', !r.success && /new way/.test(r.message), r);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
