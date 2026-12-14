/* A430 — after the round 5 live test on FlowAPI 208 (14 Dec 2026), through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-round5.js
 *
 * Pinned here:
 *   1  a shipment is Delivered only when everything it should bring is delivered (Partly arrived / Arrived /
 *      Partly delivered / Delivered, with a short note); a line still abroad keeps it open on the Month check
 *   2  "No EWT withheld" is one tap: the server's ewtMissing problem carries a ready reason
 *   3  goods not received are never billed with "No delivery receipt" (the live test's own case)
 *   4  a sales order dated in an earlier month is asked once; in a closed month it needs a typed reason
 *   5  an old-way order: purchase orders buying more than the order sells ask one confirm
 *   speed  moving an order reads each tab once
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
const WHY = 'test reason long enough';
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const VALVE = { itemNo: 'VL-1', itemName: 'Ball valve', itemId: 'ITM-00011' };
const SEAL = { itemNo: 'SK-2', itemName: 'Seal kit', itemId: 'ITM-00012' };
const inv = (it) => ({ 'Item No': it.itemNo, 'Description': it.itemName, 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': it.itemId });

/** One new-way order of two lines (2 valves, 2 seal kits), one approved PO for both, and its shipments. */
function order(ships, opts) {
  opts = opts || {};
  const valveQty = opts.valveQty || 2, sealQty = opts.sealQty === undefined ? 2 : opts.sealQty;
  const soLines = [Object.assign({ 'SO No': 'SO-I', 'Qty': valveQty, 'Price/Unit': 10000 }, { 'Item No': VALVE.itemNo, 'Item Name': VALVE.itemName, 'Item ID': VALVE.itemId })];
  if (sealQty) soLines.push({ 'SO No': 'SO-I', 'Item No': SEAL.itemNo, 'Item Name': SEAL.itemName, 'Item ID': SEAL.itemId, 'Qty': sealQty, 'Price/Unit': 5000 });
  const poLines = soLines.map(l => ({ 'PO No': 'PO-I1', 'Item No': l['Item No'], 'Item Name': l['Item Name'], 'Item ID': l['Item ID'], 'Qty': l.Qty, 'Purchase Price/Unit (FC)': 1000 }));
  const store = {
    FlowSettings: [{ Key: 'o2c', Value: 'on' }],
    Inventory: [inv(VALVE), inv(SEAL)],
    SalesOrders: [{ 'SO No': 'SO-I', 'Date': '2026-12-01', 'Customer': 'ACME', 'Status': 'Open', 'Total': valveQty * 10000 + sealQty * 5000, 'VAT Type': 'VAT-12', 'Supplier Type': 'International' }],
    SalesOrderItems: soLines,
    PurchaseOrders: [{ 'PO No': 'PO-I1', 'SO No': 'SO-I', 'Date': '2026-12-02', 'Supplier': 'Valves GmbH', 'Currency': 'PHP', 'Total Purchase (FC)': 4000, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: poLines,
    APAging: [{ 'AP No': 'AP-1', 'PO No': 'PO-I1', 'Currency': 'PHP', 'Amount (FC)': 4000, 'Amount (PHP)': 4000, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
    Shipments: ships.map(s => Object.assign({ 'SO No': 'SO-I', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' }, s)),
    ShipmentLines: [], OrderMode: [{ 'SO No': 'SO-I', 'Mode': 'new' }],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  };
  (opts.typed || []).forEach(t => store.ShipmentLines.push({ 'Shipment ID': t[0], 'SO No': 'SO-I', 'PO No': 'PO-I1', 'Item ID': t[1].itemId, 'Item Name': t[1].itemName, 'Qty': t[2] }));
  return { store, ctx: load(undefined, store) };
}
const line = (it, qty, price) => Object.assign({}, it, { qty, price: price === undefined ? 1000 : price });
const receive = (ctx, lines, shipmentId) => call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-I1', supplier: 'Valves GmbH', currency: 'PHP', date: '2026-12-10',
  confirmNoDocs: true, confirmUnpaid: true, additional: true, overrideReason: WHY, items: JSON.stringify(lines) }, shipmentId ? { shipmentId } : {}, ACC));
const deliver = (ctx, lines, more) => call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-I', date: '2026-12-11', receivedBy: 'J. Cruz (ACME stores)',
  items: JSON.stringify(lines.map(l => ({ itemId: l.itemId, itemName: l.itemName, qty: l.qty }))) }, ADM, more || {}));
const ships = (ctx) => { const r = call(ctx, 'getShipments', ACC); const m = {}; (r.data || []).forEach(s => { m[s.shipmentId] = s; }); return m; };

/* ── 1 · shipment status ──────────────────────────────────────────────────────────────────────────── */
sec('1. a shipment is Delivered only when everything it should bring is delivered');
{
  // the live test's case: one shipment for both lines; only line 1 arrives and is delivered
  const { store, ctx } = order([{ 'Shipment ID': 'SHM-I', 'PO No': 'PO-I1', 'AWB': 'BL-77' }]);
  let s = ships(ctx)['SHM-I'];
  ok('before anything arrives: In transit, as before (no note)', s.status === 'In transit' && !s.statusNote, s);
  let r = receive(ctx, [line(VALVE, 2)], 'SHM-I');
  ok('line 1 received on it', r.success, r);
  s = ships(ctx)['SHM-I'];
  ok('line 1 of 2 arrived: Partly arrived, "2 of 4 arrived; 2 still to come."', s.status === 'Partly arrived' && s.statusNote === '2 of 4 arrived; 2 still to come.', s);
  r = deliver(ctx, [line(VALVE, 2)]);
  ok('line 1 delivered', r.success, r);
  s = ships(ctx)['SHM-I'];
  ok('THE BUG: it read "Delivered"; now Partly delivered, "2 of 4 delivered; 2 not yet arrived."', s.status === 'Partly delivered' &&
     s.statusNote === '2 of 4 delivered; 2 not yet arrived.', s);
  const mc = call(ctx, 'getMonthCheck', Object.assign({}, ACC));
  const open = (mc.o2c && mc.o2c.shipmentsOpen) || [];
  ok('  it stays on the Month check list of open shipments, with the note', mc.success && open.some(x => x.ref === 'SHM-I' && /Partly delivered: 2 of 4 delivered; 2 not yet arrived/.test(x.detail)),
     { success: mc.success, open });
  r = receive(ctx, [line(SEAL, 2)], 'SHM-I');
  s = ships(ctx)['SHM-I'];
  ok('line 2 arrives too: still Partly delivered, "2 of 4 delivered."', r.success && s.status === 'Partly delivered' && s.statusNote === '2 of 4 delivered.', [r, s]);
  r = deliver(ctx, [line(SEAL, 2)]);
  s = ships(ctx)['SHM-I'];
  ok('line 2 delivered: Delivered, "All 4 delivered."', r.success && s.status === 'Delivered' && s.statusNote === 'All 4 delivered.', [r, s]);
  const dr = (store.Deliveries || []).filter(d => d.Status !== 'Void').slice(-1)[0];
  r = call(ctx, 'voidDelivery', Object.assign({ drNo: dr['DR No'], reason: WHY }, ADM));
  s = ships(ctx)['SHM-I'];
  ok('a voided delivery moves it back to Partly delivered', r.success && s.status === 'Partly delivered', [r, s]);
  ok('  nothing about the status is written to the Shipments sheet', store.Shipments[0].Status === 'Pending', store.Shipments[0]);
}
{
  // all of it arrives before anything is delivered
  const { ctx } = order([{ 'Shipment ID': 'SHM-I', 'PO No': 'PO-I1' }]);
  receive(ctx, [line(VALVE, 2), line(SEAL, 2)], 'SHM-I');
  const s = ships(ctx)['SHM-I'];
  ok('everything arrived, nothing delivered: Arrived, "4 of 4 arrived; none delivered yet."', s.status === 'Arrived' && s.statusNote === '4 of 4 arrived; none delivered yet.', s);
}
{
  // two shipments with typed lines: one per line
  const { ctx } = order([{ 'Shipment ID': 'SHM-A', 'PO No': 'PO-I1' }, { 'Shipment ID': 'SHM-B', 'PO No': 'PO-I1', 'AWB': 'AWB-9' }],
                        { typed: [['SHM-A', VALVE, 2], ['SHM-B', SEAL, 2]] });
  receive(ctx, [line(VALVE, 2)], 'SHM-A');
  deliver(ctx, [line(VALVE, 2)]);
  const m = ships(ctx);
  ok('typed lines: the valve shipment is Delivered ("All 2 delivered.")', m['SHM-A'].status === 'Delivered' && m['SHM-A'].statusNote === 'All 2 delivered.', m['SHM-A']);
  ok('  and the seal-kit shipment still In transit', m['SHM-B'].status === 'In transit', m['SHM-B']);
}
{
  // one PO split over two shipments with no typed lines, same item (4 valves)
  const { ctx } = order([{ 'Shipment ID': 'SHM-1', 'PO No': 'PO-I1' }, { 'Shipment ID': 'SHM-2', 'PO No': 'PO-I1' }], { valveQty: 4, sealQty: 0 });
  receive(ctx, [line(VALVE, 2)], 'SHM-1');
  deliver(ctx, [line(VALVE, 2)]);
  let m = ships(ctx);
  ok('split PO: the first shipment brought 2 and all 2 went out: Delivered', m['SHM-1'].status === 'Delivered', m['SHM-1']);
  ok('  the second, nothing arrived yet: not Delivered (Ordered)', m['SHM-2'].status === 'Ordered', m['SHM-2']);
  receive(ctx, [line(VALVE, 2)], 'SHM-2');
  m = ships(ctx);
  ok('  the second arrives: Arrived', m['SHM-2'].status === 'Arrived', m['SHM-2']);
  deliver(ctx, [line(VALVE, 2)]);
  m = ships(ctx);
  ok('  and delivered: both Delivered', m['SHM-1'].status === 'Delivered' && m['SHM-2'].status === 'Delivered', m);
}
{
  // a shipment with no PO and no lines on the order is measured against the order's lines
  const { ctx } = order([{ 'Shipment ID': 'SHM-0' }]);
  receive(ctx, [line(VALVE, 2)], 'SHM-0');
  deliver(ctx, [line(VALVE, 2)]);
  const s = ships(ctx)['SHM-0'];
  ok('no PO named: the order\'s lines are its scope (Partly delivered)', s.status === 'Partly delivered' && s.statusNote === '2 of 4 delivered; 2 not yet arrived.', s);
}
{
  // a service line on the order (installation) never comes on a shipment: it is not in what the shipment should bring
  const { store, ctx } = order([{ 'Shipment ID': 'SHM-0' }], { valveQty: 2, sealQty: 0 });
  store.SalesOrderItems.push({ 'SO No': 'SO-I', 'Item No': 'N/A', 'Item Name': 'Installation and commissioning', 'Qty': 1, 'Price/Unit': 15000, 'Charge Kind': 'service' });
  receive(ctx, [line(VALVE, 2)], 'SHM-0');
  deliver(ctx, [line(VALVE, 2)]);
  const s = ships(ctx)['SHM-0'];
  ok('a service line on the order is not waited for: Delivered, "All 2 delivered."', s.status === 'Delivered' && s.statusNote === 'All 2 delivered.', s);
}
{
  // an old-way order's shipment keeps the status typed on it
  const { store, ctx } = order([{ 'Shipment ID': 'SHM-L', 'PO No': 'PO-I1', 'Status': 'Delivered' }]);
  store.OrderMode = [{ 'SO No': 'SO-I', 'Mode': 'legacy' }];
  const s = ships(ctx)['SHM-L'];
  ok('an old-way shipment shows its typed status, as before', s.status === 'Delivered' && !s.statusComputed && !s.statusNote, s);
}

/* ── 2 · "No EWT withheld" is one tap ─────────────────────────────────────────────────────────────── */
sec('2. no EWT withheld: the server\'s question carries its ready reason');
{
  const store = {
    FlowSettings: [], Clients: [{ 'Customer': 'THERMA', 'Default VAT Type': 'VAT-12', 'EWT Rate': '', 'Payment Terms': '30 days' }],
    Inventory: [{ 'Item No': 'BL-50', 'Description': 'BLADDER 50 L', 'Available Balance': 100, 'Purchase Price/Unit': 1000, 'Shipping Cost/Unit': 0,
      'Landed Cost/Unit': 1000, 'Total Landed Cost': 100000, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [], SalesOrderItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ChartOfAccounts: [],
    ActivityLog: [], Documents: [], DocMeta: [], Periods: [], Overrides: []
  };
  const ctx = load(undefined, store);
  const it = (price) => JSON.stringify([{ itemNo: 'BL-50', itemName: 'BLADDER 50 L', qty: 1, price, itemId: 'ITM-00001' }]);
  call(ctx, 'createSalesOrder', Object.assign({ soNo: 'SO-T', customer: 'THERMA', date: '2026-10-01', status: 'Open', items: it(100000) }, { actorRole: 'sales', actorName: 'Rep' }));
  const iv = call(ctx, 'createInvoice', Object.assign({ soNo: 'SO-T', customer: 'THERMA', date: '2026-10-02', confirmNoDocs: true, items: it(100000) }, ACC));
  const pay = (more) => call(ctx, 'recordCollection', Object.assign({ arNo: iv.arNo, received: 112000, ewt: 0, date: '2026-10-10', method: 'Bank Transfer', confirmNoDocs: true }, ACC, more || {}));
  let r = pay();
  const pr = (r.problems || []).find(x => x.rule === 'ewtMissing');
  ok('a full payment with no EWT, from a client with no rate set, asks (ewtMissing)', !r.success && /ewtMissing/.test(r.needsReason || '') && store.Collections.length === 0, r);
  ok('  the problem carries the one-tap reason "No EWT withheld: the client paid without a 2307."', pr && pr.quick === 'No EWT withheld: the client paid without a 2307.', pr);
  r = pay({ overrideReason: pr.quick, overrideRules: 'ewtMissing' });
  ok('the page sends that reason ahead (the person tapped "No EWT withheld"): recorded in one trip', r.success && store.Collections.length === 1, r);
  const ov = store.Overrides.filter(o => o.Rule === 'ewtMissing' || Object.values(o).includes('ewtMissing'));
  ok('  and the reason is on record in Overrides (the Month check lists it)', ov.length === 1 && Object.values(ov[0]).includes('No EWT withheld: the client paid without a 2307.'), store.Overrides);
}

/* ── 3 · "No delivery receipt" never bills goods that have not come in ────────────────────────────────── */
sec('3. goods not received are refused without a delivery (the live test\'s case), received goods take a reason');
{
  const { store, ctx } = order([{ 'Shipment ID': 'SHM-I', 'PO No': 'PO-I1' }]);
  receive(ctx, [line(VALVE, 2)], 'SHM-I');
  const inv = (lines, more) => call(ctx, 'createInvoice', Object.assign({ soNo: 'SO-I', customer: 'ACME', date: '2026-12-12', vatType: 'VAT-12', confirmNoDocs: true,
    items: JSON.stringify(lines.map(l => ({ itemNo: l.itemNo, itemName: l.itemName, itemId: l.itemId, qty: l.qty, price: l.price }))) }, ACC, more || {}));
  let r = inv([line(VALVE, 2, 10000), line(SEAL, 2, 5000)], { overrideReason: WHY });
  ok('both lines, no delivery, line 2 not received: refused, even with a reason', !r.success && !r.needsReason && /not (been )?received|not received/i.test(r.message) && store.Invoices.length === 0, r);
  r = inv([line(VALVE, 2, 10000), line(SEAL, 0, 5000)]);
  ok('only the received line (what the page now fills): asks the reason for no delivery', !r.success && /invoiceWithoutDelivery/.test(r.needsReason || ''), r);
  r = inv([line(VALVE, 2, 10000), line(SEAL, 0, 5000)], { overrideReason: 'Picked up at the office, no delivery receipt' });
  ok('  and issues with it', r.success && store.Invoices.length === 1, r);
}

/* ── 4 · the order date, by the month ─────────────────────────────────────────────────────────────────── */
sec('4. a sales order dated in an earlier month is asked once; a closed month takes a reason');
{
  const mk = (settings) => {
    const store = { FlowSettings: [{ Key: 'o2c', Value: 'on' }].concat(settings || []), Clients: [{ 'Customer': 'ACME', 'Default VAT Type': 'VAT-12', 'Payment Terms': '30 days' }],
      Inventory: [inv(VALVE)], SalesOrders: [], SalesOrderItems: [], Shipments: [], OrderMode: [], Overrides: [], ActivityLog: [], Periods: [] };
    return { store, ctx: load(undefined, store) };
  };
  const so = (ctx, no, date, more) => call(ctx, 'createSalesOrder', Object.assign({ soNo: no, customer: 'ACME', vatType: 'VAT-12', date,
    items: JSON.stringify([{ itemNo: VALVE.itemNo, itemName: VALVE.itemName, itemId: VALVE.itemId, qty: 1, price: 1000 }]) }, ADM, more || {}));
  const first = TODAY.slice(0, 8) + '01';
  const lastMonth = new Date(Date.parse(first + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  let { store, ctx } = mk();
  let r = so(ctx, 'SO-D1', first);
  ok('the 1st of this month: saved, no question', r.success, r);
  r = so(ctx, 'SO-D2', lastMonth);
  ok('the last day of last month (the live test: 15 Nov typed on 14 Dec): one question', !r.success && r.needsConfirm === 'soDate' && /in a month before this one/.test(r.message) &&
     /Client PO date/.test(r.message) && store.SalesOrders.length === 1, r);
  ok('  said as people read a date ("30 Nov 2026"), with the month it will count in', /dated \d{1,2} [A-Z][a-z]{2} \d{4}, in a month before/.test(r.message) && /[A-Z][a-z]+ \d{4}'s order reports/.test(r.message), r.message);
  r = so(ctx, 'SO-D2', lastMonth, { confirmSoDate: true });
  ok('  saves on the yes, nothing recorded as an override', r.success && store.Overrides.length === 0, r);
  r = call(ctx, 'updateSalesOrder', Object.assign({ soNo: 'SO-D2', customer: 'ACME', vatType: 'VAT-12', date: lastMonth,
    items: JSON.stringify([{ itemNo: VALVE.itemNo, itemName: VALVE.itemName, itemId: VALVE.itemId, qty: 2, price: 1000 }]) }, ADM));
  ok('an edit that keeps that date is not asked again', r.success, r);
  ({ store, ctx } = mk([{ Key: 'o2cMonthLock', Value: 'on' }, { Key: 'o2cLockFrom', Value: '2026-01' }]));
  const old = day(-100);
  r = so(ctx, 'SO-C1', old, { confirmSoDate: true });
  ok('a day in a month the lock has closed: a typed reason, a yes is not enough (soDateClosedMonth)', !r.success && /soDateClosedMonth/.test(r.needsReason || '') && store.SalesOrders.length === 0, r);
  r = so(ctx, 'SO-C1', old, { overrideReason: 'Client PO of that month, approved by the director' });
  ok('  saves with the reason, which is on record', r.success && store.Overrides.some(o => Object.values(o).includes('soDateClosedMonth')), [r, store.Overrides]);
  ({ store, ctx } = mk([{ Key: 'o2c', Value: 'off' }]));
  store.FlowSettings = [{ Key: 'o2c', Value: 'off' }];
  r = so(ctx, 'SO-X1', day(-100));
  ok('with the new way off nothing is asked, as before', r.success, r);
}

/* ── 5 · an old-way order: POs buying more than it sells ──────────────────────────────────────────────── */
sec('5. an old-way order\'s purchase orders that buy more than it sells ask one confirm');
{
  const local = (b) => { b.store.OrderMode = [{ 'SO No': 'SO-I', 'Mode': 'legacy' }]; b.store.SalesOrders[0]['Supplier Type'] = 'Local'; return b; };
  const { store, ctx } = local(order([], { valveQty: 2, sealQty: 2 }));
  const po = (no, lines, more) => call(ctx, 'createPurchaseOrder', Object.assign({ poNo: no, soNo: 'SO-I', supplier: 'Valves GmbH', currency: 'PHP', date: '2026-12-03',
    items: JSON.stringify(lines.map(l => ({ itemNo: l.itemNo, itemName: l.itemName, itemId: l.itemId, qty: l.qty, price: l.price }))) }, ACC, more || {}));
  let r = po('PO-I2', [line(VALVE, 2)]);
  ok('the live test: a second PO for the same 2 valves asks once (needsConfirm poQtyOver), nothing written', !r.success && r.needsConfirm === 'poQtyOver' &&
     !store.PurchaseOrders.some(x => x['PO No'] === 'PO-I2'), r);
  ok('  the question names the item, what is on POs and what the order sells', /Ball valve: 4 on purchase orders \(PO-I1, this one\) against 2 on SO-I/.test(r.message), r.message);
  r = po('PO-I2', [line(VALVE, 2)], { confirmPoQty: true });
  ok('  saves on the yes; the activity log keeps it (the message says so)', r.success && /buy more than SO-I sells/.test(r.message) &&
     store.ActivityLog.some(a => Object.values(a).some(v => /buy more than SO-I sells/.test(String(v)))), [r, store.ActivityLog.slice(-1)]);
  const { store: s2, ctx: c2 } = local(order([], { valveQty: 2, sealQty: 2 }));
  s2.PurchaseOrderItems = s2.PurchaseOrderItems.filter(x => x['Item ID'] === VALVE.itemId);
  r = call(c2, 'createPurchaseOrder', Object.assign({ poNo: 'PO-I3', soNo: 'SO-I', supplier: 'Seals Co', currency: 'PHP', date: '2026-12-03',
    items: JSON.stringify([{ itemNo: SEAL.itemNo, itemName: SEAL.itemName, itemId: SEAL.itemId, qty: 2, price: 1000 }]) }, ACC));
  ok('a second PO for the OTHER line of the order asks nothing', r.success, r);
  const rj = local(order([], { valveQty: 2, sealQty: 2 }));
  rj.store.PurchaseOrders[0].Status = 'Rejected';
  r = call(rj.ctx, 'createPurchaseOrder', Object.assign({ poNo: 'PO-I4', soNo: 'SO-I', supplier: 'Valves GmbH', currency: 'PHP', date: '2026-12-03',
    items: JSON.stringify([{ itemNo: VALVE.itemNo, itemName: VALVE.itemName, itemId: VALVE.itemId, qty: 2, price: 1000 }]) }, ACC));
  ok('a rejected PO does not count', r.success, r);
}

/* ── S1 · the order list says which orders can still move ─────────────────────────────────────────────── */
sec('S1. getSalesOrders says which orders already have a live invoice');
{
  const { store, ctx } = order([]);
  store.SalesOrders.push({ 'SO No': 'SO-V', 'Date': '2026-12-01', 'Customer': 'ACME', 'Status': 'Open', 'Total': 1 }, { 'SO No': 'SO-W', 'Date': '2026-12-01', 'Customer': 'ACME', 'Status': 'Open', 'Total': 1 });
  store.Invoices.push({ 'INV No': 'INV-1', 'SO No': 'SO-V', 'Voided': '' }, { 'INV No': 'INV-2', 'SO No': 'SO-W', 'Voided': 'true' });
  const r = call(ctx, 'getSalesOrders', ACC), by = {};
  (r.data || []).forEach(x => { by[x.soNo] = x; });
  ok('an order with a live invoice: hasInvoice; a voided one does not count; none: false', by['SO-V'].hasInvoice === true && by['SO-W'].hasInvoice === false && by['SO-I'].hasInvoice === false, by);
}

/* ── speed · moving an order reads each tab once ──────────────────────────────────────────────────────── */
sec('speed. a move to the new way reads each tab once (A430 P1), and writes the same');
{
  const run = (memo) => {
    const { store, ctx } = order([{ 'Shipment ID': 'SHM-I', 'PO No': 'PO-I1' }]);
    store.OrderMode = [{ 'SO No': 'SO-I', 'Mode': 'legacy' }];
    if (!memo) delete ctx._O2C_EARLY_MEMO.setOrderMode;
    const raw = ctx._rawRows, reads = {};
    ctx._rawRows = function (name) { const m = ctx._ROWS_MEMO; if (!(m && m[name])) reads[name] = (reads[name] || 0) + 1; return raw(name); };
    const r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-I', mode: 'new', note: 'Still open: record it the new way' }, DIR));
    ctx._rawRows = raw;
    return { r, store, reads, total: Object.values(reads).reduce((a, b) => a + b, 0) };
  };
  const a = run(true), b = run(false);
  ok('the move is saved', a.r.success && /now recorded the new way/.test(a.r.message), a.r);
  ok('  each tab it does not write is read once (' + a.total + ' reads; ' + b.total + ' without the memo); OrderMode, written, is read again after',
     Object.keys(a.reads).every(k => a.reads[k] === 1 || k === 'OrderMode') && a.reads.OrderMode <= 2 && a.total < b.total, [a.reads, b.reads]);
  const norm = (x) => JSON.stringify(x).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T');
  ok('  and writes exactly what it wrote without the memo', ['OrderMode', 'SOCostDetails', 'ActivityLog'].every(k => norm(a.store[k]) === norm(b.store[k])), ['OrderMode', 'SOCostDetails'].map(k => [a.store[k], b.store[k]]));
}

if (require.main === module) {
  console.log(FAIL ? `\n${FAIL} FAILED` : '\nall passed');
  process.exitCode = FAIL ? 1 : 0;
}
module.exports = { order, receive, deliver, ships, line, VALVE, SEAL, ok, sec, call, load, ACC, ADM, DIR, WHY, TODAY, day, fails: () => FAIL };
