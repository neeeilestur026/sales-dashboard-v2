/* A426 D and E — dates on collections, the due date from the day the client received the invoice, and the
 * server's input checks, through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-checks.js
 *
 * Pinned here (Neil's brief and answers, 12 Dec 2026):
 *   D2. A collection dated before its invoice, or after today, needs a reason. An impossible date is refused.
 *   D4. Due = the day the client received the invoice + their terms; the invoice date until it is entered
 *       (flagged); no terms = 30 days (flagged). Only with o2cDueDate on does a due date move; the preview
 *       writes nothing.
 *   G3. Days late on the receivable and on the collection.
 *   E1. SO, PO and invoice numbers clash when they match with case, spaces and dashes ignored.
 *   E2. Negative quantities and prices are refused on new entries; an old order with a credit line still saves.
 *   E3. A second PO, a PO quantity above the order, a PO cost above the selling price: a reason, new POs only.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);

const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };
const SALES = { actorRole: 'sales', actorName: 'Kim Sales' };
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);   // Manila

function boot(settings, extra) {
  const store = Object.assign({
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 20, 'Purchase Price/Unit': 100, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 100, 'Total Landed Cost': 2000, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO 2026-77', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' },
                  { 'SO No': 'T16', 'Date': '2025-03-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 500, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
    SalesOrderItems: [{ 'SO No': 'SO 2026-77', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000, 'Item ID': 'ITM-00001' },
                      { 'SO No': 'T16', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Price/Unit': 1500, 'Total Price': 1500, 'Item ID': 'ITM-00001' },
                      { 'SO No': 'T16', 'Item No': 'N/A', 'Item Name': 'Less: trade-in', 'Qty': 1, 'Price/Unit': -1000, 'Total Price': -1000 }],
    PurchaseOrders: [{ 'PO No': '2026-60', 'SO No': 'T16', 'Date': '2025-03-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 100, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [], APAging: [], PaymentRequests: [],
    Clients: [{ 'Customer': 'ACME', 'Payment Terms': '45 days' }, { 'Customer': 'NOTERMS', 'Payment Terms': '' }],
    Invoices: [{ 'INV No': 'INV-OLD', 'SO No': 'SO 2026-77', 'Date': '2026-11-10', 'Customer': 'ACME', 'Total Sales': 1000, 'Voided': '' },
               { 'INV No': 'INV-NT', 'SO No': '', 'Date': '2026-11-10', 'Customer': 'NOTERMS', 'Total Sales': 1000, 'Voided': '' }],
    InvoiceItems: [],
    ARAging: [{ 'AR No': 'AR-1', 'INV No': 'INV-OLD', 'SO No': 'SO 2026-77', 'Customer': 'ACME', 'Amount (PHP)': 1120, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '2026-12-25' },
              { 'AR No': 'AR-2', 'INV No': 'INV-NT', 'SO No': '', 'Customer': 'NOTERMS', 'Amount (PHP)': 1120, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '' }],
    Collections: [], Journal: [], ActivityLog: [], SOCostDetails: [], Documents: [], Overrides: [], MaterialsReceiving: [], ReceivingItems: []
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
const collect = (ctx, extra) => call(ctx, 'recordCollection', Object.assign({ arNo: 'AR-1', received: 500, ewt: 5, date: '2026-11-20', method: 'Cheque', ref: 'CHK 1001', confirmNoDocs: true }, ACC, extra || {}));

sec('D2 · the date of a payment');
{
  const { ctx, store } = boot();
  let r = collect(ctx, { date: '2026-11-05' });
  ok('a payment dated before its invoice needs a reason', !r.success && /dateBeforeInvoice/.test(r.needsReason || ''), r);
  r = collect(ctx, { date: '2099-01-01' });
  ok('  one dated after today needs a reason', !r.success && /futureDate/.test(r.needsReason || ''), r);
  r = collect(ctx, { date: '2026-11-31' });
  ok('  31 November is refused', !r.success && /not a date/.test(r.message), r);
  r = collect(ctx, { date: '2026-11-05', overrideReason: 'Advance cheque received before the invoice was printed' });
  ok('  with the reason it saves, and the reason is kept', r.success && store.Overrides.some(o => o.Rule === 'dateBeforeInvoice'), r);
  r = call(ctx, 'getCollections', {});
  ok('G3 · the collection says how late it came (0: before its due date)', r.data[0].daysLate === 0, r.data[0]);
  const off = boot([]);
  const offr = collect(off.ctx, { date: '2026-11-05' }); ok('with o2c off the same payment saves without a reason (as 204)', offr.success, offr);
}

sec('D4 · the due date');
{
  const { ctx, store } = boot([{ Key: 'o2c', Value: 'on' }, { Key: 'o2cDueDate', Value: 'on' }]);
  let r = call(ctx, 'previewDueDates', SALES);
  ok('sales cannot read the preview', !r.success, r);
  r = call(ctx, 'previewDueDates', DIR);
  const a1 = r.rows.find(x => x.arNo === 'AR-1'), a2 = r.rows.find(x => x.arNo === 'AR-2');
  ok('preview: AR-1 moves from 25 Dec to 10 Nov + 45 days (flagged: no received date)', a1.dueNow === '2026-12-25' && a1.dueNew === '2026-12-25' && /invoice date/.test(a1.flag), a1);
  ok('  AR-2 had no due date; 30 days, flagged "no terms"', a2.dueNow === '' && a2.dueNew === '2026-12-10' && /no terms/.test(a2.flag) && r.blankNow === 1, a2);
  ok('  the preview wrote nothing', store.ARAging[1]['Due Date'] === '' && !(store.InvoiceLinks || []).length);
  r = call(ctx, 'setInvoiceReceived', Object.assign({ invNo: 'INV-OLD', date: '2026-11-25' }, ACC));
  ok('the client received INV-OLD on 25 Nov: due 25 Nov + 45 = 9 Jan', r.success && store.ARAging[0]['Due Date'] === '2027-01-09', [r, store.ARAging[0]['Due Date']]);
  ok('  recorded on the invoice\'s link row', store.InvoiceLinks.some(l => l['INV No'] === 'INV-OLD' && l['Client Received Date'] === '2026-11-25'));
  ok('  a received date before the invoice is refused', !call(ctx, 'setInvoiceReceived', Object.assign({ invNo: 'INV-OLD', date: '2026-11-01' }, ACC)).success);
  ok('  sales cannot enter it', !call(ctx, 'setInvoiceReceived', Object.assign({ invNo: 'INV-OLD', date: '2026-11-26' }, SALES)).success);
  r = call(ctx, 'getARAging', {});
  const g1 = r.data.find(x => x.arNo === 'AR-1'), g2 = r.data.find(x => x.arNo === 'AR-2');
  ok('getARAging: the received date and no flag on AR-1', g1.clientReceived === '2026-11-25' && g1.dueFlag === '', g1);
  ok('  AR-2 shows its flags and days late against its stored due date', /no terms/.test(g2.dueFlag) && g2.daysLate === 0, g2);
  const r2 = call(ctx, 'createInvoice', Object.assign({ customer: 'NOTERMS', date: '2026-11-20', confirmNoDocs: true, vatType: 'VAT-12',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  ok('a new invoice to a client with no terms gets 30 days', r2.success && store.ARAging[2]['Due Date'] === '2026-12-20', [r2, store.ARAging[2]]);
  const nr = boot();
  call(nr.ctx, 'setInvoiceReceived', Object.assign({ invNo: 'INV-OLD', date: '2026-11-25' }, ACC));
  ok('with o2cDueDate off the received date is kept but the due date stays', nr.store.ARAging[0]['Due Date'] === '2026-12-25' && nr.store.InvoiceLinks.length === 1);
}

sec('E1/E2 · numbers and negatives');
{
  const { ctx, store } = boot();
  const so = (no, items, extra) => call(ctx, 'createSalesOrder', Object.assign({ soNo: no, customer: 'ACME', vatType: 'VAT-12', items: JSON.stringify(items || [{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000 }]) }, ACC, extra || {}));
  let r = so('so-2026 77');
  ok('"so-2026 77" clashes with "SO 2026-77"', !r.success && /SO 2026-77/.test(r.message), r);
  r = so('SO-NEW-1', [{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: -2, price: 1000 }]);
  ok('a negative quantity is refused', !r.success && /negative/.test(r.message), r);
  r = so('SO-NEW-2', [{ itemNo: 'N/A', itemName: 'Discount', qty: 1, price: -50 }]);
  ok('  a negative price is refused', !r.success && /negative/.test(r.message), r);
  r = call(ctx, 'updateSalesOrder', Object.assign({ soNo: 'T16', customer: 'ACME', items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1500, itemId: 'ITM-00001' },
    { itemNo: 'N/A', itemName: 'Less: trade-in', qty: 1, price: -1000 }]) }, ACC));
  ok('an old order with a credit line still saves', r.success, r);
  r = call(ctx, 'createPurchaseOrder', Object.assign({ poNo: '2026 60', soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', items: JSON.stringify([{ itemName: 'Hydraulic pump', qty: 1, price: 100 }]) }, ACC));
  ok('PO "2026 60" clashes with "2026-60"', !r.success && /2026-60/.test(r.message), r);
  r = call(ctx, 'createInvoice', Object.assign({ invNo: 'inv old', customer: 'ACME', date: '2026-11-20', confirmNoDocs: true, items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  ok('invoice "inv old" clashes with "INV-OLD"', !r.success && /already exists/.test(r.message), r);
  r = call(ctx, 'createReceiving', Object.assign({ poNo: '2026-60', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', confirmNoDocs: true, confirmUnpaid: true,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: -1, price: 100, itemId: 'ITM-00001' }]) }, ACC));
  ok('a receiving with a negative line is refused (it used to be dropped silently)', !r.success && /negative/.test(r.message), r);
}

sec('E3 · reasons on a new PO (new-way orders only)');
{
  const old = boot();
  const opo = (no, items) => call(old.ctx, 'createPurchaseOrder', Object.assign({ poNo: no, soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', items: JSON.stringify(items) }, ACC));
  opo('PO-1', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 6, price: 600 }]);
  let o2 = opo('PO-2', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 5, price: 1200 }]);
  /* A430 (Neil, 14 Dec: C) — an old-way order whose POs buy more than it sells is ONE plain question, never a reason */
  ok('an old-way order\'s second PO buying more than ordered asks one confirm (no reason), nothing written',
     !o2.success && o2.needsConfirm === 'poQtyOver' && !o2.needsReason && !old.store.PurchaseOrders.some(r => r['PO No'] === 'PO-2'), o2);
  o2 = call(old.ctx, 'createPurchaseOrder', Object.assign({ poNo: 'PO-2', soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', confirmPoQty: true,
    items: JSON.stringify([{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 5, price: 1200 }]) }, ACC));
  ok('  saves on the yes, with no reason recorded (above the price is never asked on the old way)', o2.success && !(old.store.Overrides || []).length, o2);
  const { ctx, store } = boot();
  store.OrderMode = [{ 'SO No': 'SO 2026-77', 'Mode': 'new' }];
  const po = (no, items, extra) => call(ctx, 'createPurchaseOrder', Object.assign({ poNo: no, soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', items: JSON.stringify(items) }, ACC, extra || {}));
  let r = po('PO-1', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 6, price: 600 }]);
  ok('a first PO within the order saves without a reason', r.success, r);
  r = po('PO-2', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 5, price: 1200 }]);
  const rules = (r.problems || []).map(x => x.rule).sort().join(',');
  ok('a second PO, 11 on POs against 10 ordered, ₱1,200 against ₱1,000: three reasons in one ask', !r.success && rules === 'poCostAbovePrice,poQtyAboveOrder,secondPO', r);
  r = po('PO-2', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 5, price: 1200 }], { overrideReason: 'Replacement unit, the first one failed testing' });
  ok('  with the reason it saves, and the three are recorded', r.success && store.Overrides.filter(o => /secondPO|poQtyAboveOrder|poCostAbovePrice/.test(o.Rule)).length === 3, r);
  store.SalesOrders[0]['Supplier Type'] = 'International';
  const usd = po('PO-3', [{ itemName: 'Hydraulic pump', itemId: 'ITM-00001', qty: 1, price: 20 }], { currency: 'USD', exchangeRate: 58, totalPHP: 1160, overrideReason: 'Third PO for the spare' });
  ok('a USD PO is compared in pesos (20 × 58 = 1,160 > 1,000)', usd.success && store.Overrides.some(o => o.Rule === 'poCostAbovePrice' && String(o.Entered) === '1160'), store.Overrides.slice(-3));
  const off = boot([]);
  call(off.ctx, 'createPurchaseOrder', Object.assign({ poNo: 'PO-1', soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', items: JSON.stringify([{ itemName: 'Hydraulic pump', qty: 6, price: 600 }]) }, ACC));
  r = call(off.ctx, 'createPurchaseOrder', Object.assign({ poNo: 'PO-2', soNo: 'SO 2026-77', supplier: 'Pumps Inc', currency: 'PHP', items: JSON.stringify([{ itemName: 'Hydraulic pump', qty: 6, price: 1600 }]) }, ACC));
  ok('with o2c off a second PO saves as before', r.success, r);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
