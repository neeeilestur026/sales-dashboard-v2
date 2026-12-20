/* A426 B — shipments and deliveries of a new order, through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-delivery.js
 *
 * Pinned here (Neil's brief, part B, 12 Dec 2026):
 *   B1. A new order may have many shipments, one per PO or batch, each with its lines; the first, empty one
 *       made with the order is used before a row is added. Receiving names its shipment (asked when the
 *       order has several). A legacy order keeps its one shipment. The director or admin voids a shipment
 *       (not with goods received on it) or deletes one nothing was recorded on.
 *   B2. A delivery record (DR No, date, who received it, lines). An invoice of a new order bills a delivery
 *       and the signed receipt must be filed on THAT delivery. A legacy order keeps today's gate.
 *   B3. Billing the same delivery twice needs a reason; so does billing goods with no delivery.
 *   E1. A DR No is compared without case, spaces or dashes.
 *   0.  With o2c off none of the new sheets is even created.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);

const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };
const SALES = { actorRole: 'sales', actorName: 'Kim Sales' };
const NEWSHEETS = ['OrderMode', 'O2CReceipts', 'InvoiceCost', 'CostAdjustments', 'ShipmentLines', 'ShipmentMeta', 'Deliveries', 'DeliveryItems', 'InvoiceLinks'];

function boot(settings, extra) {
  const store = Object.assign({
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO-A', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' },
                  { 'SO No': 'SO-L', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
    SalesOrderItems: [{ 'SO No': 'SO-A', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000, 'Item ID': 'ITM-00001' }],
    PurchaseOrders: [{ 'PO No': 'PO-A1', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 600, 'Status': 'Approved', 'Exchange Rate': 1 },
                     { 'PO No': 'PO-A2', 'SO No': 'SO-A', 'Date': '2026-11-04', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 400, 'Status': 'Approved', 'Exchange Rate': 1 },
                     { 'PO No': 'PO-L', 'SO No': 'SO-L', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 600, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [{ 'PO No': 'PO-A1', 'Item Name': 'Hydraulic pump', 'Qty': 6, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' },
                         { 'PO No': 'PO-A2', 'Item Name': 'Hydraulic pump', 'Qty': 4, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' },
                         { 'PO No': 'PO-L', 'Item Name': 'Hydraulic pump', 'Qty': 6, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' }],
    APAging: [{ 'AP No': 'AP-1', 'PO No': 'PO-A1', 'Currency': 'PHP', 'Amount (FC)': 600, 'Amount (PHP)': 600, 'Status': 'Unpaid', 'Paid (PHP)': 0 },
              { 'AP No': 'AP-2', 'PO No': 'PO-A2', 'Currency': 'PHP', 'Amount (FC)': 400, 'Amount (PHP)': 400, 'Status': 'Unpaid', 'Paid (PHP)': 0 },
              { 'AP No': 'AP-3', 'PO No': 'PO-L', 'Currency': 'PHP', 'Amount (FC)': 600, 'Amount (PHP)': 600, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
    Shipments: [{ 'Shipment ID': 'SHM-1', 'SO No': 'SO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' },
                { 'Shipment ID': 'SHM-2', 'SO No': 'SO-L', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' }],
    OrderMode: [{ 'SO No': 'SO-A', 'Mode': 'new' }],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
const PUMP = (qty) => [{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: 1000, itemId: 'ITM-00001' }];
const LINES = (qty) => JSON.stringify([{ itemId: 'ITM-00001', itemName: 'Hydraulic pump', qty }]);
const receive = (ctx, poNo, qty, extra) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10',
  confirmNoDocs: true, items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: 100, itemId: 'ITM-00001' }]) }, ACC, extra || {}));
const deliver = (ctx, extra) => call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-A', date: '2026-11-15', receivedBy: 'J. Cruz (ACME stores)', items: LINES(2) }, ADM, extra || {}));
const sign = (store, drNo) => store.Documents.push({ 'Doc ID': 'DOC-' + drNo, 'Module': 'Delivery', 'Ref No': drNo, 'Doc Type': 'delivered_client', 'File Name': drNo + '.pdf' });
const invoice = (ctx, soNo, qty, extra) => call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo, date: '2026-11-20', items: JSON.stringify(PUMP(qty)) }, ACC, extra || {}));

sec('0 · switched off: no new sheet is created');
{
  const store0 = boot([]).store;
  NEWSHEETS.forEach(n => delete store0[n]);
  const ctx = load(undefined, store0);
  call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-L', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', confirmNoDocs: true, confirmUnpaid: true,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 6, price: 100, itemId: 'ITM-00001' }]) }, ACC));
  let r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-L', date: '2026-11-20', confirmNoDocs: true, items: JSON.stringify(PUMP(2)) }, ACC));
  // A432 — the pump is received but unpaid, so it has no landed cost yet: FlowAPI 210 says so first, with a one-tap answer
  ok('a legacy invoice of goods with no cost yet is asked about first (A432), with a one-tap answer', !r.success && r.needsReason === 'zeroCost' && !!r.problems[0].quick, r);
  r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-L', date: '2026-11-20', confirmNoDocs: true, items: JSON.stringify(PUMP(2)), overrideReason: r.problems[0].quick }, ACC));
  ok('a legacy receiving and invoice save as before', r.success, r);
  call(ctx, 'voidInvoice', Object.assign({ invNo: r.invNo, reason: 'Wrong quantity billed' }, ACC));
  ok('  and none of the A426 sheets exists afterwards', NEWSHEETS.every(n => store0[n] === undefined), NEWSHEETS.filter(n => store0[n] !== undefined));
  ok('createShipment is refused while off', !call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A1' }, ADM)).success);
  ok('createDelivery is refused while off', !call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-A', items: LINES(1) }, ADM)).success);
}

sec('B1 · shipments');
{
  const { ctx, store } = boot();
  let r = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A1', mode: 'Sea', etd: '2026-11-05', eta: '2026-11-09', awb: 'BL-1', forwarder: 'Fast Freight', items: LINES(6) }, SALES));
  ok('sales does not record shipments', !r.success, r);
  r = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A1', mode: 'Sea', etd: '2026-11-05', eta: '2026-11-09', awb: 'BL-1', forwarder: 'Fast Freight', items: LINES(6) }, ADM));
  ok('the first shipment of SO-A uses the empty row made with the order', r.success && r.reused && r.shipmentId === 'SHM-1', r);
  ok('  with its PO, lines and forwarder', store.Shipments[0]['PO No'] === 'PO-A1' && store.ShipmentLines.length === 1 && store.ShipmentMeta[0].Forwarder === 'Fast Freight', store.Shipments[0]);
  r = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', mode: 'Air', awb: 'AWB-2', items: LINES(4) }, ADM));
  const s2 = r.shipmentId;
  ok('a second shipment is a new row', r.success && !r.reused && store.Shipments.length === 3, r);
  ok('  a PO of another order is refused', !call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-L' }, ADM)).success);
  ok('  an impossible ETA is refused', !call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', eta: '2026-02-30' }, ADM)).success);
  ok('  a negative line is refused', !call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', items: LINES(-1) }, ADM)).success);
  r = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-L', poNo: 'PO-L' }, ADM));
  ok('a legacy order keeps its one shipment', !r.success && /old way/.test(r.message), r);

  r = receive(ctx, 'PO-A1', 6);
  ok('receiving PO-A1 lands on its one shipment without asking', r.success && store.O2CReceipts[0]['Shipment ID'] === 'SHM-1', store.O2CReceipts[0]);
  call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', mode: 'Air', awb: 'AWB-3', items: LINES(1) }, ADM));
  r = receive(ctx, 'PO-A2', 3);
  ok('with two shipments on PO-A2 the receiving asks which', !r.success && r.needsShipment && r.needsShipment.length === 2, r);
  r = receive(ctx, 'PO-A2', 3, { shipmentId: s2 });
  ok('  and records the one named', r.success && store.O2CReceipts[1]['Shipment ID'] === s2, store.O2CReceipts[1]);
  ok('  a shipment of another PO is refused', !receive(ctx, 'PO-A2', 1, { shipmentId: 'SHM-1' }).success);

  r = call(ctx, 'voidShipment', Object.assign({ shipmentId: 'SHM-1', reason: 'Booked twice by mistake' }, ACC));
  ok('accounting does not void shipments', !r.success, r);
  r = call(ctx, 'voidShipment', Object.assign({ shipmentId: 'SHM-1', reason: 'Booked twice by mistake' }, ADM));
  ok('a shipment with goods received on it cannot be voided', !r.success && /MR-/.test(r.message), r);
  const s3 = store.Shipments[3]['Shipment ID'];
  r = call(ctx, 'deleteShipment', Object.assign({ shipmentId: s3 }, DIR));
  ok('an empty shipment is deleted, with its lines and meta', r.success && !store.Shipments.some(x => x['Shipment ID'] === s3) && !store.ShipmentLines.some(x => x['Shipment ID'] === s3), r);
  call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', awb: 'AWB-4' }, ADM));
  const s4 = store.Shipments[store.Shipments.length - 1]['Shipment ID'];
  store.Documents.push({ 'Doc ID': 'DOC-S4', 'Module': 'Shipment', 'Ref No': s4, 'Doc Type': 'debit_memo', 'File Name': 'dm.pdf' });
  r = call(ctx, 'deleteShipment', Object.assign({ shipmentId: s4 }, DIR));
  ok('  one with a document filed is voided instead', !r.success && /Void it instead/.test(r.message), r);
  r = call(ctx, 'voidShipment', Object.assign({ shipmentId: s4, reason: 'Supplier merged it into AWB-2' }, DIR));
  ok('  and voiding it keeps the row, marked Void, with the reason', r.success && store.Shipments.find(x => x['Shipment ID'] === s4).Status === 'Void' &&
     store.ShipmentMeta.find(x => x['Shipment ID'] === s4)['Void Reason'] === 'Supplier merged it into AWB-2', r);
}

sec('B2/B3 · deliveries and the invoice gate');
{
  const { ctx, store } = boot();
  receive(ctx, 'PO-A1', 6);
  let r = deliver(ctx, { drNo: 'DR 0101' });
  ok('a delivery of 2 pumps is recorded under its own DR number', r.success && r.drNo === 'DR 0101' && store.DeliveryItems.length === 1, r);
  r = deliver(ctx, { drNo: 'dr-0101' });
  ok('  the same DR number written differently is refused', !r.success && /already recorded/.test(r.message), r);
  ok('  a negative quantity is refused', !deliver(ctx, { items: LINES(-2) }).success);
  r = deliver(ctx, { items: LINES(5), drNo: 'DR-0102' });
  ok('  delivering beyond what was received needs a reason', !r.success && r.needsReason === 'deliveredBeforeReceived', r);
  r = deliver(ctx, { drNo: 'DR-0102', date: '2026-10-01' });
  ok('  a delivery dated before its order needs a reason', !r.success && /dateBeforeOrder/.test(r.needsReason), r);
  r = deliver(ctx, { drNo: 'DR-0102', deliveryCost: 350 });
  ok('a second delivery, with its trucking cost', r.success, r);
  const oc = call(ctx, 'getO2COrder', { soNo: 'SO-A' });
  ok('  the cost reaches the order\'s cost read-out (delivery to the client 350)', oc.cost && oc.cost.deliveryToClient === 350, oc.cost);

  sign(store, 'DR-0102');                                          // the signed receipt of the SECOND delivery only
  r = invoice(ctx, 'SO-A', 2, { drNo: 'DR 0101' });
  ok('invoicing DR 0101 asks for ITS signed receipt (the other delivery\'s does not count)', !r.success && r.missingDocs && /DR 0101/.test(r.missingDocs.join(' ')), r);
  sign(store, 'DR 0101');
  r = invoice(ctx, 'SO-A', 2, { drNo: 'dr-0101' });
  ok('  with it filed, the invoice saves (the DR number matched loosely)', r.success, r);
  ok('  and InvoiceLinks records the delivery it bills', store.InvoiceLinks.some(l => l['INV No'] === r.invNo && l['DR No'] === 'DR 0101'), store.InvoiceLinks);
  const inv1 = r.invNo;
  r = invoice(ctx, 'SO-A', 2, { drNo: 'DR 0101' });
  ok('billing the same delivery again needs a reason', !r.success && r.needsReason === 'deliveryBilledTwice', r);
  r = invoice(ctx, 'SO-A', 2, { drNo: 'DR-0102' });
  ok('a further invoice on its own delivery is normal', r.success, r);
  r = invoice(ctx, 'SO-A', 1, { confirmNoDocs: true });
  ok('goods billed with no delivery need a reason', !r.success && r.needsReason === 'invoiceWithoutDelivery', r);
  ok('  a delivery of another order is refused', !invoice(ctx, 'SO-A', 1, { drNo: 'DR-9999' }).success);
  r = call(ctx, 'voidDelivery', Object.assign({ drNo: 'DR 0101', reason: 'Truck turned back at the gate' }, ADM));
  ok('a delivery an invoice bills cannot be voided', !r.success && new RegExp(inv1).test(r.message), r);
  call(ctx, 'voidInvoice', Object.assign({ invNo: inv1, reason: 'Wrong price on the invoice' }, ACC));
  r = call(ctx, 'voidDelivery', Object.assign({ drNo: 'DR 0101', reason: 'Truck turned back at the gate' }, ADM));
  ok('  once the invoice is void, it can', r.success && store.Deliveries[0].Status === 'Void', r);
  r = call(ctx, 'getDeliveries', { soNo: 'SO-A' });
  ok('getDeliveries: 2 deliveries, the void one marked, signed receipts known', r.success && r.data.length === 2 && r.data[0].status === 'Void' && r.data[1].signedOnFile, r.data);
  r = call(ctx, 'getDocumentsForSO', { soNo: 'SO-A' });
  ok('the signed receipts show among the order\'s documents', r.success && JSON.stringify(r).indexOf('DR-0102.pdf') >= 0, r);

  r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-L', date: '2026-11-20', items: JSON.stringify(PUMP(1)) }, ACC));
  ok('a legacy order keeps today\'s gate (the order-wide signed receipt)', !r.success && r.missingDocs && !/for delivery/.test(r.missingDocs.join(' ')), r);
}

sec('C · statuses read from the records');
{
  const { ctx, store } = boot();
  const st = (no) => call(ctx, 'getSalesOrders', {}).data.find(x => x.soNo === no);
  const ship = (id) => call(ctx, 'getShipments', {}).data.find(x => x.shipmentId === id);
  ok('a new order with nothing done is Open (its saved status is kept apart)', st('SO-A').status === 'Open' && st('SO-A').statusComputed && st('SO-A').statusSaved === 'Open', st('SO-A'));
  ok('  a legacy order shows its saved status', st('SO-L').status === 'Open' && !st('SO-L').statusComputed, st('SO-L'));
  call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A1', items: LINES(6) }, ADM));
  ok('shipment: Ordered', ship('SHM-1').status === 'Ordered', ship('SHM-1'));
  store.APAging[0]['Paid (PHP)'] = 600;
  ok('  Paid once its PO is paid', ship('SHM-1').status === 'Paid', ship('SHM-1'));
  call(ctx, 'updateShipment', Object.assign({ shipmentId: 'SHM-1', awb: 'BL-77', status: 'Delivered' }, ADM));
  ok('  In transit with an AWB (a typed status is ignored)', ship('SHM-1').status === 'In transit' && store.Shipments[0].Status === 'Pending', ship('SHM-1'));
  receive(ctx, 'PO-A1', 6);
  ok('  Arrived once goods are received on it', ship('SHM-1').status === 'Arrived', ship('SHM-1'));
  let r = deliver(ctx, { items: LINES(6), drNo: 'DR-1' });
  ok('  Delivered once what it brought has gone to the customer', r.success && ship('SHM-1').status === 'Delivered', [r, ship('SHM-1')]);
  ok('order: Partly delivered (6 of 10)', st('SO-A').status === 'Partly delivered', st('SO-A'));
  sign(store, 'DR-1');
  r = invoice(ctx, 'SO-A', 6, { drNo: 'DR-1' });
  ok('  Partly invoiced', r.success && st('SO-A').status === 'Partly invoiced', st('SO-A'));
  receive(ctx, 'PO-A2', 4, { shipmentId: 'SHM-1' });
  const r2 = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', items: LINES(4) }, ADM));
  receive(ctx, 'PO-A2', 4, { shipmentId: r2.shipmentId, additional: true });
  deliver(ctx, { items: LINES(4), drNo: 'DR-2' }); sign(store, 'DR-2');
  r = invoice(ctx, 'SO-A', 4, { drNo: 'DR-2' });
  ok('  Invoiced once billed in full', r.success && st('SO-A').status === 'Invoiced', [r, st('SO-A')]);
  store.ARAging.forEach(a => { a.Status = 'Paid'; a['Collected (PHP)'] = a['Amount (PHP)']; });
  ok('  Paid once every receivable is paid', st('SO-A').status === 'Paid', st('SO-A'));
  const ol = call(ctx, 'getO2COrder', { soNo: 'SO-A' });
  const L = ol.lines[0];
  ok('per line: ordered 10, shipped 10, received 10, delivered 10, invoiced 10, collected 10,000', L.ordered === 10 && L.shipped === 10 && L.received === 10 &&
     L.delivered === 10 && L.invoiced === 10 && Math.abs(L.collected - 10000) < 0.01, L);
  r = call(ctx, 'updateSalesOrder', Object.assign({ soNo: 'SO-A', customer: 'ACME', status: 'Closed', items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 10, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  ok('a typed status is not saved on a new order', store.SalesOrders[0].Status === 'Open', [r.message, store.SalesOrders[0].Status]);

  store.APAging[1]['Paid (PHP)'] = 450;
  const ap = call(ctx, 'getAPAging', {}).data;
  const a2 = ap.find(x => x.apNo === 'AP-2'), a3 = ap.find(x => x.apNo === 'AP-3');
  ok('payable: overpaid by 50 is Paid, with the 50 as its own figure', a2.status === 'Paid' && a2.statusComputed === 'Overpaid' && a2.overpaid === 50, a2);
  ok('  a legacy order\'s payable keeps its saved status', a3.status === 'Unpaid' && a3.statusComputed === undefined, a3);
}

sec('H1 · deleting an order whose invoices are all voided');
{
  const { ctx, store } = boot(undefined, { SalesOrders: [{ 'SO No': 'SO-V', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 1000 }],
    Invoices: [{ 'INV No': 'INV-V1', 'SO No': 'SO-V', 'Date': '2026-11-20', 'Customer': 'ACME', 'Total Sales': 1000, 'Voided': 'true' }], SalesOrderItems: [] });
  let r = call(ctx, 'deleteSalesOrder', Object.assign({ soNo: 'SO-V' }, ACC));
  ok('accounting cannot', !r.success, r);
  r = call(ctx, 'deleteSalesOrder', Object.assign({ soNo: 'SO-V' }, ADM));
  ok('admin deletes SO-V: its one invoice is voided', r.success && !store.SalesOrders.length, r);
  ok('  the voided invoice stays as history', store.Invoices.length === 1 && store.Invoices[0].Voided === 'true');
  const live = boot(undefined, { SalesOrders: [{ 'SO No': 'SO-V', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 1000 }], SalesOrderItems: [],
    Invoices: [{ 'INV No': 'INV-V1', 'SO No': 'SO-V', 'Customer': 'ACME', 'Total Sales': 500, 'Voided': 'true' }, { 'INV No': 'INV-V2', 'SO No': 'SO-V', 'Customer': 'ACME', 'Total Sales': 500, 'Voided': '' }] });
  r = call(live.ctx, 'deleteSalesOrder', Object.assign({ soNo: 'SO-V' }, DIR));
  ok('one live invoice still blocks it', !r.success && /an invoice/.test(r.message), r);
  const off = boot([], { SalesOrders: [{ 'SO No': 'SO-V', 'Customer': 'ACME', 'Total': 1000 }], SalesOrderItems: [],
    Invoices: [{ 'INV No': 'INV-V1', 'SO No': 'SO-V', 'Customer': 'ACME', 'Total Sales': 1000, 'Voided': 'true' }] });
  r = call(off.ctx, 'deleteSalesOrder', Object.assign({ soNo: 'SO-V' }, DIR));
  ok('with o2c off a voided invoice still blocks it (as 204)', !r.success, r);
  const dl = boot();
  dl.store.PurchaseOrders = dl.store.PurchaseOrders.filter(p => p['SO No'] !== 'SO-A');
  receive; // receivings need a PO; a delivery alone is enough here
  dl.store.Deliveries = [{ 'DR No': 'DR-9', 'SO No': 'SO-A', 'Date': '2026-11-15', 'Status': 'Delivered' }];
  r = call(dl.ctx, 'deleteSalesOrder', Object.assign({ soNo: 'SO-A' }, DIR));
  ok('a new order with a live delivery is not deleted', !r.success && /a delivery/.test(r.message), r);
}

sec('H4 · the Month check additions');
{
  const { ctx, store } = boot();
  receive(ctx, 'PO-A1', 6);
  let d = deliver(ctx, { items: LINES(4) });
  sign(store, d.drNo);
  const d2 = deliver(ctx, { items: LINES(2), date: '2026-11-16' });
  let r = invoice(ctx, 'SO-A', 4, { drNo: d.drNo, ewt: 0 });
  ok('setup: a delivery billed, one not', r.success && d2.success, [r, d2]);
  const mc = call(ctx, 'getMonthCheck', ACC);
  ok('getMonthCheck carries the o2c lists', mc.success && mc.o2c && Array.isArray(mc.o2c.shipmentsOpen), mc.o2c);
  ok('  delivered, not invoiced: ' + d2.drNo, mc.o2c.deliveredNotInvoiced.map(x => x.ref).join() === d2.drNo, mc.o2c.deliveredNotInvoiced);
  ok('  the old-way SO-L is listed as still open', mc.o2c.legacyOpen.some(x => x.ref === 'SO-L') && !mc.o2c.legacyOpen.some(x => x.ref === 'SO-A'), mc.o2c.legacyOpen);
  /* A430 — the order's only shipment answers for all 10 until another shipment takes PO-A2's 4: it stays open, saying why */
  ok('  SHM-1 (the order\'s only shipment) stays open while 4 have no shipment: "6 of 10 delivered; 4 not yet arrived"; the old-way SHM-2 is never listed',
     mc.o2c.shipmentsOpen.map(x => x.ref).join() === 'SHM-1' && /Partly delivered: 6 of 10 delivered; 4 not yet arrived/.test(mc.o2c.shipmentsOpen[0].detail), mc.o2c.shipmentsOpen);
  const sh = call(ctx, 'createShipment', Object.assign({ soNo: 'SO-A', poNo: 'PO-A2', lines: LINES(4) }, ADM));
  const mc2 = call(ctx, 'getMonthCheck', ACC);
  ok('  a second shipment for PO-A2 takes those 4: SHM-1 closes (all 6 it brought were delivered), the new one is open', sh.success && mc2.o2c.shipmentsOpen.map(x => x.ref).join() === sh.shipmentId, [sh, mc2.o2c.shipmentsOpen]);
  const vm = require('vm'), fs = require('fs');
  const sb = {}; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../dashboard/js/month-check-model.js'), 'utf8'), sb);
  const res = sb.monthCheck(mc, '2026-11', '2026-12-12');
  const keys = res.checks.map(c => c.key);
  ok('the page model adds the six A426 checks', ['deliveredNotInvoiced', 'beyondReceived', 'costVsPO', 'provisional', 'shipmentsOpen', 'legacyOpen'].every(k => keys.includes(k)), keys);
  ok('  and shows the delivery not billed', res.checks.find(c => c.key === 'deliveredNotInvoiced').items.length === 1);
  const off = call(boot([]).ctx, 'getMonthCheck', ACC);
  ok('with o2c off: no o2c lists, and the page shows the twelve checks it had', off.o2c === null && sb.monthCheck(off, '2026-11', '2026-12-12').checks.length === 12, off.o2c);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
