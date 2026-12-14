/* A428 — shipment status after a late move, "Shipped" in the tracker, and who usually signs for the client.
 *
 * Run:  node tests/flow/o2c-ship-receivers.js
 *
 * Pinned:
 *   1. An order received while still the old way, then moved to the new way, has a receiving with no shipment on
 *      it. Its shipment showed "Ordered" for ever (the 206 test). It now arrives on the order's one shipment and turns
 *      Delivered once the goods go out. Nothing is rewritten.
 *   2. The tracker's Shipped is never below Received (it stayed 0 unless shipment lines were typed by hand).
 *   3. getDeliveries names the client's past receivers (latest first), then its contact person.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' }, ADM = { actorRole: 'admin', actorName: 'Gayle Admin' }, DIR = { actorRole: 'director', actorName: 'Neil' };

function boot(start) {
  const store = { FlowSettings: [{ Key: 'o2c', Value: 'on' }, { Key: 'o2cStart', Value: start }, { Key: 'itemStrictMatch', Value: 'on' }],
    Inventory: [], ItemDetails: [], SalesOrders: [], SalesOrderItems: [], PurchaseOrders: [], PurchaseOrderItems: [], APAging: [], Shipments: [],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days', 'Contact Person': 'Rosa Lim / Ben Go' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: [] };
  return { ctx: load(undefined, store), store };
}
function order(ctx, store, soNo, poNo) {
  call(ctx, 'createSalesOrder', Object.assign({ soNo, customer: 'ACME', vatType: 'VAT-12', date: '2026-12-01',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump 2HP', qty: 2, price: 20000 }]) }, ADM));
  call(ctx, 'createPurchaseOrder', Object.assign({ poNo, soNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-12-02',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump 2HP', qty: 2, price: 12500 }]), overrideReason: 'test PO here' }, ACC));
  store.PurchaseOrders.find(x => x['PO No'] === poNo).Status = 'Approved';
}
const receive = (ctx, store, poNo) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date: '2026-12-05',
  confirmNoDocs: true, confirmUnpaid: true, items: JSON.stringify(store.PurchaseOrderItems.filter(x => x['PO No'] === poNo).map(x =>
    ({ itemNo: x['Item No'], itemName: x['Item Name'], itemId: x['Item ID'], qty: 2, price: 12500 }))) }, ACC));
const ships = (ctx, soNo) => (call(ctx, 'getShipments', ADM).data || []).filter(x => x.soNo === soNo).map(x => x.status);

sec('1 · received the old way, then moved to the new way');
{
  const { ctx, store } = boot('2027-01-01');                 // the order is made the old way
  order(ctx, store, 'SO-M1', 'PO-M1');
  ok('received while the old way', receive(ctx, store, 'PO-M1').success);
  ok('moved to the new way', call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-M1', mode: 'new' }, DIR)).success);
  const rec = (store.O2CReceipts || []).find(x => x['PO No'] === 'PO-M1');
  ok('  its receiving carries no shipment (the cause)', rec && !rec['Shipment ID'], rec);
  ok('the shipment reads Arrived (it read Ordered)', ships(ctx, 'SO-M1').join() === 'Arrived', ships(ctx, 'SO-M1'));
  const l = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-M1' }, ACC)).lines[0];
  const d = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-M1', date: '2026-12-06', receivedBy: 'Rosa Lim',
    items: JSON.stringify([{ itemId: l.itemId, itemName: l.itemName, qty: 2 }]) }, ADM));
  ok('delivered', d.success, d);
  ok('the shipment reads Delivered', ships(ctx, 'SO-M1').join() === 'Delivered', ships(ctx, 'SO-M1'));
  ok('  and the receiving row was not rewritten', !store.O2CReceipts.find(x => x['PO No'] === 'PO-M1')['Shipment ID']);

  // two live shipments, neither on the PO: no single answer, so it stays as it was (never a guess)
  const { ctx: c2, store: s2 } = boot('2027-01-01');
  order(c2, s2, 'SO-M2', 'PO-M2');
  receive(c2, s2, 'PO-M2');
  call(c2, 'setOrderMode', Object.assign({ soNo: 'SO-M2', mode: 'new' }, DIR));
  s2.Shipments.push({ 'Shipment ID': 'SHM-X', 'SO No': 'SO-M2', 'PO No': '', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' });
  ok('with two shipments and no PO on either, neither is marked arrived', ships(c2, 'SO-M2').every(x => x !== 'Arrived' && x !== 'Delivered'), ships(c2, 'SO-M2'));
}

sec('2 · Shipped is never below Received');
{
  const { ctx, store } = boot('2026-01-01');
  order(ctx, store, 'SO-S1', 'PO-S1');
  receive(ctx, store, 'PO-S1');
  const l = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-S1' }, ACC)).lines[0];
  ok('2 received, no shipment lines typed: Shipped 2 (it read 0)', l.received === 2 && l.shipped === 2, l);
}

sec('3 · who usually signs for the client');
{
  const { ctx, store } = boot('2026-01-01');
  order(ctx, store, 'SO-R1', 'PO-R1');
  order(ctx, store, 'SO-R2', 'PO-R2');
  store.Deliveries = [{ 'DR No': 'DR-1', 'SO No': 'SO-R1', 'Date': '2026-11-02', 'Received By': 'J. Cruz (stores)', 'Status': 'Recorded' },
                      { 'DR No': 'DR-2', 'SO No': 'SO-R1', 'Date': '2026-11-20', 'Received By': 'Mara Santos', 'Status': 'Recorded' },
                      { 'DR No': 'DR-3', 'SO No': 'SO-R1', 'Date': '2026-11-25', 'Received By': 'Old Guard', 'Status': 'Void' }];
  const r = call(ctx, 'getDeliveries', Object.assign({ soNo: 'SO-R2' }, ACC));
  ok('another order of the same client: latest receiver first, then the contact persons; a voided delivery\'s name is left out',
     JSON.stringify(r.receivers) === JSON.stringify(['Mara Santos', 'J. Cruz (stores)', 'Rosa Lim', 'Ben Go']), r.receivers);
  ok('the list of all deliveries (no order named) carries no suggestions', call(ctx, 'getDeliveries', ACC).receivers === undefined);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
