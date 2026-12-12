/* A426 — order to collection, part 0 and A: the order's way, and cost per order, through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-cost.js
 *
 * Pinned here (Neil's brief of 12 Dec 2026 and his answers):
 *   0. With FlowSettings o2c missing or anything but 'on', FlowAPI behaves as 204: no OrderMode row, the ₱0
 *      receiving still asks, an invoice costs at the running average, the cost sheet saves.
 *   0. An order created on or after o2cStart is a new order; only the director moves one, and never after
 *      its first invoice or with cost-sheet records.
 *   A3/A4. A receipt is costed by the books engine's rule: paid before arrival at the pesos paid, the rest at
 *      the day's rate (or the PO's, flagged). Never ₱0. "Provisional" while the rest is unpaid.
 *   A1. Two orders of the same item keep their own costs: COGS comes from the order's own lots.
 *   A6. Invoicing beyond what was received needs a reason; the missing units are costed at the PO's estimate
 *      and the receipt that follows settles them (CostAdjustments) without putting them into stock.
 *   A5. A void puts back exactly what left, at the value it left at.
 *   A2. A new order's cost sheet is a read-out (Source 'Records (A426)') and cannot be saved by hand.
 *   B3 (part). A further invoice on a new order is normal; on an old order its reason reads in words, not ₱2.00.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), typeof want === 'number' ? Math.abs(Number(got) - want) < 0.006 : got === want, { got, want });
const sec = (t) => console.log('\n' + t);

const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };
const ITEM = (id, name) => ({ 'Item No': 'N/A', 'Description': name, 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': id });
const SO = (no, total, date) => ({ 'SO No': no, 'Date': date || '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': total, 'VAT Type': 'VAT-12',
  'Created At': '2026-11-02', 'Supplier Type': 'Local' });
const PO = (no, so, cur, fc, rate, status) => ({ 'PO No': no, 'SO No': so, 'Date': '2026-11-03', 'Supplier': 'Supplier ' + no, 'Currency': cur,
  'Total Purchase (FC)': fc, 'Status': status || 'Approved', 'Exchange Rate': rate, 'Total (PHP) Est': fc * rate });
const POI = (po, id, name, qty, price) => ({ 'PO No': po, 'Item No': 'N/A', 'Item Name': name, 'Qty': qty, 'Purchase Price/Unit (FC)': price, 'Total (FC)': qty * price, 'Item ID': id });
const AP = (no, po, cur, fc, php, paid) => ({ 'AP No': no, 'PO No': po, 'Supplier': 'Supplier ' + po, 'Currency': cur, 'Amount (FC)': fc, 'Amount (PHP)': php,
  'Status': paid ? 'Partial' : 'Unpaid', 'Paid (PHP)': paid || 0 });

function boot(settings, extra) {
  const store = Object.assign({
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    Inventory: [ITEM('ITM-00001', 'Hydraulic pump'), ITEM('ITM-00002', 'Torque wrench')],
    SalesOrders: [SO('SO-A', 100000), SO('SO-B', 100000), SO('SO-L', 100000), SO('SO-U', 200000)],
    SalesOrderItems: [{ 'SO No': 'SO-A', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 5, 'Price/Unit': 1000, 'Total Price': 5000, 'Item ID': 'ITM-00001' }],
    OrderMode: [{ 'SO No': 'SO-A', 'Mode': 'new' }, { 'SO No': 'SO-B', 'Mode': 'new' }, { 'SO No': 'SO-U', 'Mode': 'new' }],
    PurchaseOrders: [PO('PO-A', 'SO-A', 'PHP', 1000, 1), PO('PO-B', 'SO-B', 'PHP', 600, 1), PO('PO-L', 'SO-L', 'PHP', 500, 1),
                     PO('PO-U', 'SO-U', 'USD', 1000, 56)],
    PurchaseOrderItems: [POI('PO-A', 'ITM-00001', 'Hydraulic pump', 10, 100), POI('PO-B', 'ITM-00001', 'Hydraulic pump', 2, 300),
                         POI('PO-L', 'ITM-00001', 'Hydraulic pump', 5, 100), POI('PO-U', 'ITM-00002', 'Torque wrench', 10, 100)],
    APAging: [AP('AP-A', 'PO-A', 'PHP', 1000, 1000), AP('AP-B', 'PO-B', 'PHP', 600, 600), AP('AP-L', 'PO-L', 'PHP', 500, 500), AP('AP-U', 'PO-U', 'USD', 1000, 56000)],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
const receive = (ctx, poNo, items, extra) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Supplier ' + poNo, currency: poNo === 'PO-U' ? 'USD' : 'PHP',
  date: '2026-11-10', confirmNoDocs: true, items: JSON.stringify(items) }, ACC, extra || {}));
const invoice = (ctx, soNo, items, extra) => call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo, confirmNoDocs: true, date: '2026-11-20',
  items: JSON.stringify(items) }, ACC, extra || {}));
/* A426 B — a new order's invoice bills a delivery whose signed receipt is filed on it. */
let DOCN = 0;
const deliver = (ctx, store, soNo, items, extra) => {
  const r = call(ctx, 'createDelivery', Object.assign({ soNo, date: '2026-11-15', overrideReason: 'Test: delivered straight to site',
    items: JSON.stringify(items.map(i => ({ itemId: i.itemId, itemName: i.itemName, qty: i.qty }))) }, ACC, extra || {}));
  if (r.success) store.Documents.push({ 'Doc ID': 'DOC-T' + (++DOCN), 'Module': 'Delivery', 'Ref No': r.drNo, 'Doc Type': 'delivered_client', 'File Name': 'dr.pdf' });
  return r;
};
const invoiceNew = (ctx, store, soNo, items, extra) => {
  const d = deliver(ctx, store, soNo, items);
  return invoice(ctx, soNo, items, Object.assign({ drNo: d.drNo }, extra || {}));
};
const PUMP = (qty, price) => [{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: price === undefined ? 100 : price, itemId: 'ITM-00001' }];
const WRENCH = (qty) => [{ itemNo: 'N/A', itemName: 'Torque wrench', qty, price: 100, itemId: 'ITM-00002' }];
const row = (store, id) => store.Inventory.find(r => r['Item ID'] === id);
const val = (store, id) => Math.round(Number(row(store, id)['Available Balance']) * Number(row(store, id)['Landed Cost/Unit']) * 100) / 100;

sec('0 · switched off: FlowAPI behaves as 204');
{
  const { ctx, store } = boot([]);
  let r = receive(ctx, 'PO-A', PUMP(10));
  ok('an unpaid receipt still asks before a ₱0 cost', !r.success && r.unpaid, r);
  r = receive(ctx, 'PO-A', PUMP(10), { confirmUnpaid: true });
  ok('  and confirmed, it books ₱0 as before', r.success && Number(store.ReceivingItems[0]['Purchase Price/Unit (PHP)']) === 0, store.ReceivingItems[0]);
  ok('  no A426 record is written', !(store.O2CReceipts || []).length);
  r = call(ctx, 'saveSOCostDetails', Object.assign({ record: JSON.stringify({ soNo: 'SO-A', purchaseOfGoods: 500, sales: 1000 }) }, ACC));
  ok('the cost sheet of SO-A saves (its OrderMode row is not read while off)', r.success, r);
  r = call(ctx, 'getSalesOrders', {});
  ok('getSalesOrders carries no order way while off', r.success && r.data[0].orderWay === undefined && !r.o2c, r.data && r.data[0]);
  r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-L', mode: 'new' }, DIR));
  ok('setOrderMode is refused while off', !r.success, r);
}

sec('0 · the order\'s way');
{
  const { ctx, store } = boot([{ Key: 'o2c', Value: 'on' }, { Key: 'o2cStart', Value: '2026-01-01' }]);
  let r = call(ctx, 'createSalesOrder', Object.assign({ soNo: 'SO-NEW', customer: 'ACME', vatType: 'VAT-12', date: '2026-12-01',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  ok('an order created on or after o2cStart is new', r.success && r.orderWay === 'new' && store.OrderMode.some(m => m['SO No'] === 'SO-NEW' && m.Mode === 'new'), r);
  const off = boot([{ Key: 'o2c', Value: 'on' }]);   // default start 2027-01-01, today is before it
  r = call(off.ctx, 'createSalesOrder', Object.assign({ soNo: 'SO-OLD', customer: 'ACME', vatType: 'VAT-12',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  ok('  one created before the default cutover (1 Jan 2027) stays legacy', r.success && !r.orderWay && !off.store.OrderMode.some(m => m['SO No'] === 'SO-OLD'), r);
  r = call(ctx, 'getSalesOrders', {});
  const way = no => r.data.find(s => s.soNo === no).orderWay;
  ok('getSalesOrders says new / legacy for each order', way('SO-A') === 'new' && way('SO-L') === 'legacy', r.data.map(s => [s.soNo, s.orderWay]));
  r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-L', mode: 'new' }, ACC));
  ok('only the director moves an order', !r.success, r);
  r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-L', mode: 'new' }, DIR));
  ok('the director moves an old order with no invoice to the new way', r.success && r.mode === 'new', r);
  r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-L', mode: 'legacy' }, DIR));
  ok('  and back (the last OrderMode row wins; the history stays)', r.success && store.OrderMode.filter(m => m['SO No'] === 'SO-L').length === 2, store.OrderMode);
  store.Invoices.push({ 'INV No': 'INV-9', 'SO No': 'SO-L', 'Total Sales': 1, 'Voided': '' });
  r = call(ctx, 'setOrderMode', Object.assign({ soNo: 'SO-L', mode: 'new' }, DIR));
  ok('  an order with an invoice cannot move to the new way', !r.success && /INV-9/.test(r.message), r);
}

sec('A3/A4 · the receipt rule: never ₱0');
{
  const { ctx, store } = boot();
  let r = receive(ctx, 'PO-U', WRENCH(10), { receiptRate: 57 });
  ok('an unpaid foreign receipt goes in without a ₱0 question', r.success, r);
  eq('  costed at the rate on the day it arrived: 10 × $100 × 57', Number(store.ReceivingItems[0]['Purchase Price/Unit (PHP)']) * 10, 57000);
  const rc = store.O2CReceipts[0];
  ok('  O2CReceipts records it Provisional, rate typed', rc.Status === 'Provisional' && rc['Rate From'] === 'typed' && Number(rc['Rest FC']) === 1000, rc);
  eq('  stock value', val(store, 'ITM-00002'), 57000);

  const b = boot(undefined, { PaymentRequests: [{ 'PR No': 'PRF-1', 'Type': 'PO', 'PO No': 'PO-U', 'SO No': 'SO-U', 'Currency': 'USD', 'Amount': 500,
    'Status': 'Paid', 'Actual Debited (PHP)': 28750, 'Bank Charge (PHP)': 500, 'Value Date': '2026-11-05' }] });
  b.store.APAging[3]['Paid (PHP)'] = 28250;
  r = receive(b.ctx, 'PO-U', WRENCH(10));
  ok('half paid before arrival, no rate typed', r.success, r);
  eq('  advance at the pesos paid (28,250 net of the charge) + the rest at the PO rate (500 × 56)', b.store.O2CReceipts[0]['Cost PHP'], 56250);
  ok('  the PO rate is flagged', b.store.O2CReceipts[0]['Rate From'] === 'PO', b.store.O2CReceipts[0]);
  r = receive(b.ctx, 'PO-U', WRENCH(5), { additional: true, receiptRate: 58, date: '2026-11-12' });
  eq('  a second receipt of the PO does not use the same advance again: 5 × $100 × 58', b.store.O2CReceipts[1]['Cost PHP'], 29000);

  const z = boot(undefined, { PurchaseOrders: [PO('PO-A', 'SO-A', 'PHP', 1000, 1, 'Draft')] });
  r = receive(z.ctx, 'PO-A', PUMP(10));
  ok('a Draft PO is received only with a reason', !r.success && /unapprovedPO/.test(r.needsReason || ''), r);
  r = receive(z.ctx, 'PO-A', PUMP(10), { overrideReason: 'Bought at the counter, approval follows' });
  ok('  with the reason it saves and the reason is recorded', r.success && z.store.Overrides.some(o => o.Rule === 'unapprovedPO'), r);
  r = receive(z.ctx, 'PO-A', PUMP(1), { additional: true, date: '2027-13-45' });
  ok('an impossible date is refused', !r.success && /not a date/.test(r.message), r);
}

sec('A1 · two orders of one item keep their own cost');
{
  const { ctx, store } = boot();
  receive(ctx, 'PO-A', PUMP(10));                                   // SO-A at ₱100
  receive(ctx, 'PO-B', [{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 2, price: 300, itemId: 'ITM-00001' }]);   // SO-B at ₱300
  eq('the shelf holds 12 pumps worth', val(store, 'ITM-00001'), 1600);
  let r = invoiceNew(ctx, store, 'SO-B', PUMP(2, 1000));
  ok('SO-B invoices its 2 pumps', r.success, r);
  eq('  COGS is SO-B\'s own ₱300 each, not the ₱133.33 average', store.Invoices[0]['Total COGS'], 600);
  eq('  the shelf keeps the exact rest: 10 × ₱100', val(store, 'ITM-00001'), 1000);
  r = invoiceNew(ctx, store, 'SO-A', PUMP(3, 1000));
  eq('SO-A\'s invoice costs ₱100 each', store.Invoices[1]['Total COGS'], 300);
  r = invoiceNew(ctx, store, 'SO-A', PUMP(2, 1000));
  ok('  a second invoice on a new order needs no reason', r.success, r);
  ok('  and InvoiceCost says where the units came from', store.InvoiceCost.length === 3 && Number(store.InvoiceCost[2]['From Order Qty']) === 2, store.InvoiceCost);
  const cs = store.SOCostDetails.find(c => c['SO No'] === 'SO-A');
  ok('the cost sheet of SO-A is a read-out of its records', cs && cs.Source === 'Records (A426)' && Number(cs['Total COGS']) === 500 && Number(cs.Sales) === 5000, cs);
  r = call(ctx, 'saveSOCostDetails', Object.assign({ record: JSON.stringify({ soNo: 'SO-A', purchaseOfGoods: 1, sales: 1 }) }, ACC));
  ok('  and cannot be saved by hand', !r.success && r.readOnly, r);
  r = call(ctx, 'getSOCostDetails', { soNo: 'SO-A' });
  ok('  getSOCostDetails marks it read-only', r.data[0].readOnly === true, r.data[0]);
  r = call(ctx, 'backfillMigratedRecords', ACC);
  ok('  the backfill never writes a migrated invoice for it', !store.Invoices.some(v => v['Created By'] === 'Migrated (legacy)'), store.Invoices.map(v => v['INV No']));
  r = call(ctx, 'getO2COrder', { soNo: 'SO-A' });
  ok('getO2COrder: SO-A ordered 5, received 10, invoiced 5', r.success && r.lines[0].ordered === 5 && r.lines[0].received === 10 && r.lines[0].invoiced === 5, r.lines);

  const inv0 = store.Invoices[0]['INV No'];
  r = call(ctx, 'voidInvoice', Object.assign({ invNo: inv0, reason: 'Wrong customer copy' }, ACC));
  ok('voiding SO-B\'s invoice', r.success, r);
  eq('  puts back exactly 2 at ₱300: the shelf is 7 pumps worth 5 × 100 + 2 × 300', val(store, 'ITM-00001'), 1100);
  r = invoiceNew(ctx, store, 'SO-B', PUMP(2, 1000), { date: '2026-11-21' });
  eq('  and SO-B\'s lots are free again: ₱300 each', store.Invoices[3]['Total COGS'], 600);
}

sec('A6 · beyond what was received');
{
  const { ctx, store } = boot();
  let r = invoiceNew(ctx, store, 'SO-A', PUMP(4, 1000));
  ok('invoicing 4 pumps with none received needs a reason', !r.success && /beyondReceived/.test(r.needsReason || '') && r.problems[0].kind === 'text', r);
  r = invoiceNew(ctx, store, 'SO-A', PUMP(4, 1000), { overrideReason: 'Delivered from the supplier straight to site' });
  ok('  with the reason it saves', r.success, r);
  eq('  costed at the PO estimate (4 × ₱100)', store.Invoices[0]['Total COGS'], 400);
  eq('  nothing leaves the empty shelf', row(store, 'ITM-00001')['Available Balance'], 0);
  r = receive(ctx, 'PO-A', PUMP(10, 120));
  ok('the receipt that follows', r.success, r);
  const adj = store.CostAdjustments || [];
  ok('  settles the 4 estimated units (CostAdjustments)', adj.length === 1 && Number(adj[0].Qty) === 4 && Number(adj[0].Difference) === 80, adj);
  eq('  and only the other 6 go on the shelf', row(store, 'ITM-00001')['Available Balance'], 6);
  ok('  the difference moves from Inventory to COGS in the journal', store.Journal.some(j => j['Source'] === 'O2CADJ'), store.Journal.filter(j => j.Source === 'O2CADJ'));
  const cs = store.SOCostDetails.find(c => c['SO No'] === 'SO-A');
  eq('  the cost sheet carries the actual cost (4 × ₱120)', cs['Total COGS'], 480);
  r = call(ctx, 'reverseReceiving', Object.assign({ mrNo: store.MaterialsReceiving[0]['MR No'], confirmReverse: true }, ACC));
  ok('  a receipt an invoice already used cannot be reversed', !r.success && /Void the invoice first/.test(r.message), r);
  r = call(ctx, 'voidInvoice', Object.assign({ invNo: store.Invoices[0]['INV No'], reason: 'Re-issue with the right price' }, ACC));
  ok('voiding the invoice', r.success, r);
  eq('  the 4 settled pumps are stock now: 10 on the shelf', row(store, 'ITM-00001')['Available Balance'], 10);
  eq('  worth what they cost (10 × ₱120)', val(store, 'ITM-00001'), 1200);
  ok('  the adjustment is void and its journal gone', adj[0].Status === 'Void' && !store.Journal.some(j => j['Source'] === 'O2CADJ'), adj);
}

sec('B3 · an old order\'s second invoice reads in words');
{
  const { ctx, store } = boot();
  store.Inventory[0]['Available Balance'] = 10; store.Inventory[0]['Landed Cost/Unit'] = 100; store.Inventory[0]['Purchase Price/Unit'] = 100;
  let r = invoice(ctx, 'SO-L', PUMP(1, 1000));
  ok('a legacy invoice costs at the running average as before', r.success && Number(store.Invoices[0]['Total COGS']) === 100 && !(store.InvoiceCost || []).length, r);
  r = invoice(ctx, 'SO-L', PUMP(1, 1100));
  const pr = (r.problems || []).find(x => x.rule === 'reinvoice');
  ok('  its second invoice asks for a reason', !r.success && pr, r);
  ok('  and says "invoice no. 2", not ₱2.00', pr && pr.kind === 'text' && pr.entered === 'invoice no. 2', pr);
}

sec('D · dates and the month lock');
{
  const { ctx, store } = boot([{ Key: 'o2c', Value: 'on' }, { Key: 'o2cMonthLock', Value: 'on' }, { Key: 'o2cLockFrom', Value: '2026-01' }]);
  store.Inventory[0]['Available Balance'] = 10; store.Inventory[0]['Landed Cost/Unit'] = 100; store.Inventory[0]['Purchase Price/Unit'] = 100;
  let r = invoice(ctx, 'SO-L', PUMP(1, 1000), { date: '2026-10-15' });
  ok('an invoice dated in October, closed on 10 Nov, is refused', !r.success && r.periodClosed, r);
  r = call(ctx, 'setPeriodLock', Object.assign({ period: '2026-10', lock: 'reopen', reason: 'Late supplier invoice to record' }, ACC));
  ok('  only the director reopens a month', !r.success, r);
  r = call(ctx, 'setPeriodLock', Object.assign({ period: '2026-10', lock: 'reopen', reason: 'Late supplier invoice to record' }, DIR));
  ok('  the director reopens it, with a reason', r.success && store.Periods[0].Status === 'Open', r);
  r = invoice(ctx, 'SO-L', PUMP(1, 1000), { date: '2026-10-15' });
  ok('  then it saves (dated before its order: a reason)', !r.success && /dateBeforeOrder/.test(r.needsReason || ''), r);
  r = invoice(ctx, 'SO-L', PUMP(1, 1000), { date: '2026-10-15', overrideReason: 'The client PO came after the delivery' });
  ok('  with the reason, saved', r.success, r);
  r = call(ctx, 'getPeriodLocks', { months: 3 });
  ok('getPeriodLocks lists this month open and October reopened', r.success && r.data[0].status === 'Open' && r.data[2].status === 'Open', r.data);
  r = invoice(ctx, 'SO-L', PUMP(1, 1000), { date: '2026-02-30' });
  ok('30 February is not a date', !r.success && /not a date/.test(r.message), r);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
