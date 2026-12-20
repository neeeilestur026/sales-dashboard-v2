/* A427 F4 / F5 / F6 — Paid by centavos, impossible dates, paying above a PO. Through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-money-fixes.js
 *
 * Pinned:
 *   F4. Two payments that add up to the receivable make it Paid, whatever floating point says (44,000.70 + 799.10
 *       is 44,799.7999… against 44,799.80); a row the old rule left Partial no longer keeps its order from Paid.
 *   F5. "2027-13-45" is refused on the sales order, PO and payment request saves while the switch is on; a real
 *       day is accepted; with the switch off nothing changes.
 *   F6. Neil's rule (14 Dec): a LOCAL PO paid above its amount needs a reason and the excess is never cost (the
 *       supplier owes it back); an INTERNATIONAL PO paid in pesos counts every peso, the difference labelled as the
 *       exchange rate difference. An old-way order keeps the plain refusal.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.006;

const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };

function boot(settings, extra) {
  const store = Object.assign({
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO-L', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 40000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' },
                  { 'SO No': 'SO-I', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 40000, 'VAT Type': 'VAT-12', 'Supplier Type': 'International' },
                  { 'SO No': 'SO-OLD', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 40000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
    SalesOrderItems: [{ 'SO No': 'SO-L', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Price/Unit': 40000, 'Total Price': 40000 },
                      { 'SO No': 'SO-I', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Price/Unit': 40000, 'Total Price': 40000 },
                      { 'SO No': 'SO-OLD', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Price/Unit': 40000, 'Total Price': 40000 }],
    PurchaseOrders: [{ 'PO No': 'PO-L', 'SO No': 'SO-L', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 25000, 'Status': 'Approved', 'Exchange Rate': 1 },
                     { 'PO No': 'PO-I', 'SO No': 'SO-I', 'Date': '2026-11-03', 'Supplier': 'Pumps GmbH', 'Currency': 'USD', 'Total Purchase (FC)': 500, 'Status': 'Approved', 'Exchange Rate': 50 },
                     { 'PO No': 'PO-OLD', 'SO No': 'SO-OLD', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 25000, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [{ 'PO No': 'PO-L', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Purchase Price/Unit (FC)': 25000, 'Item ID': 'ITM-00001' },
                         { 'PO No': 'PO-I', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Purchase Price/Unit (FC)': 500, 'Item ID': 'ITM-00001' },
                         { 'PO No': 'PO-OLD', 'Item Name': 'Hydraulic pump', 'Qty': 1, 'Purchase Price/Unit (FC)': 25000, 'Item ID': 'ITM-00001' }],
    APAging: [{ 'AP No': 'AP-L', 'PO No': 'PO-L', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Amount (FC)': 25000, 'Amount (PHP)': 25000, 'Status': 'Unpaid', 'Paid (PHP)': 0 },
              { 'AP No': 'AP-I', 'PO No': 'PO-I', 'Supplier': 'Pumps GmbH', 'Currency': 'USD', 'Amount (FC)': 500, 'Amount (PHP)': 25000, 'Status': 'Unpaid', 'Paid (PHP)': 0 },
              { 'AP No': 'AP-OLD', 'PO No': 'PO-OLD', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Amount (FC)': 25000, 'Amount (PHP)': 25000, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
    PaymentRequests: [], Shipments: [], OrderMode: [{ 'SO No': 'SO-L', 'Mode': 'new' }, { 'SO No': 'SO-I', 'Mode': 'new' }],
    Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }], Suppliers: [],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
/** An approved bank-transfer request on a PO, with its proof filed. */
const pr = (store, no, poNo, amount, currency) => {
  store.PaymentRequests.push({ 'PR No': no, 'Type': 'PO', 'PO No': poNo, 'Status': 'Approved', 'Payment Method': 'Bank Transfer',
    'Currency': currency || 'PHP', 'Amount': amount, 'Amount (PHP) Est': currency && currency !== 'PHP' ? amount * 50 : amount });
  store.Documents.push({ 'Doc ID': 'DOC-' + no, 'Module': 'Payment Request', 'Ref No': no, 'Doc Type': 'proof of payment', 'File Name': no + '.pdf' });
};
const paid = (ctx, no, extra) => call(ctx, 'markPaymentRequestPaid', Object.assign({ prNo: no, paymentRef: 'REF-TEST', valueDate: '2026-11-04' }, DIR, extra || {}));   // a bank transfer is the director's

sec('F4 · Paid is decided in centavos');
{
  const { ctx, store } = boot(undefined, {
    Invoices: [{ 'INV No': 'INV-1', 'SO No': 'SO-L', 'Customer': 'ACME', 'Date': '2026-11-20', 'Total Sales': 44799.80 }],
    ARAging: [{ 'AR No': 'AR-1', 'INV No': 'INV-1', 'SO No': 'SO-L', 'Customer': 'ACME', 'Amount (PHP)': 44799.80, 'Collected (PHP)': 0, 'Status': 'Unpaid' }] });
  let r = call(ctx, 'recordCollection', Object.assign({ arNo: 'AR-1', received: 44000.70, ewt: 0, date: '2026-11-25', method: 'Cheque', ref: 'CHK 9001', confirmNoDocs: true,
    overrideReason: 'EWT withheld on the second cheque' }, ACC));
  ok('first payment: Partial', r.success && store.ARAging[0].Status === 'Partial', [r, store.ARAging[0]]);
  r = call(ctx, 'recordCollection', Object.assign({ arNo: 'AR-1', received: 799.10, ewt: 0, date: '2026-11-26', method: 'Cheque', ref: 'CHK 9002', confirmNoDocs: true,
    overrideReason: 'EWT withheld on the second cheque' }, ACC));
  ok('44,000.70 + 799.10 against 44,799.80 is Paid (floating point said 44,799.7999…)', r.success && store.ARAging[0].Status === 'Paid', [r, store.ARAging[0]]);
  ok('  and the collected figure is stored to the centavo', store.ARAging[0]['Collected (PHP)'] === 44799.8, store.ARAging[0]['Collected (PHP)']);

  const b = boot(undefined, {
    Invoices: [{ 'INV No': 'INV-2', 'SO No': 'SO-L', 'Customer': 'ACME', 'Date': '2026-11-20', 'Total Sales': 44799.80 }],
    ARAging: [{ 'AR No': 'AR-2', 'INV No': 'INV-2', 'SO No': 'SO-L', 'Customer': 'ACME', 'Amount (PHP)': 44799.80, 'Collected (PHP)': 44799.799999999996, 'Status': 'Partial' }] });
  const o = call(b.ctx, 'getO2COrder', Object.assign({ soNo: 'SO-L' }, ACC));
  ok('a row the old rule left Partial no longer keeps its order from Paid', o.status === 'Paid', o.status);
}

sec('F5 · impossible dates');
{
  const { ctx, store } = boot();
  const so = (no, date, extra) => call(ctx, 'createSalesOrder', Object.assign({ soNo: no, customer: 'ACME', vatType: 'VAT-12', date,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000 }]) }, ADM, extra || {}));
  let r = so('SO-D1', '2027-13-45');
  ok('a sales order dated 2027-13-45 is refused', !r.success && /not a date/.test(r.message), r);
  r = so('SO-D2', '2027-01-15', { clientPoDate: '2026-02-30' });
  ok('  so is a client PO date of 30 Feb', !r.success && /2026-02-30/.test(r.message), r);
  r = so('SO-D3', '2027-01-15');
  ok('  a real day after today is asked once (A429)', !r.success && r.needsConfirm === 'soDate' && /after today/.test(r.message), r);
  r = so('SO-D3', '2027-01-15', { confirmSoDate: true });
  ok('  and saves on a yes', r.success, r);
  r = call(ctx, 'updateSalesOrder', Object.assign({ soNo: 'SO-D3', customer: 'ACME', date: '2027-02-29', items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000 }]) }, ADM));
  ok('  editing it to 29 Feb 2027 is refused', !r.success && /not a date/.test(r.message), r);
  r = call(ctx, 'createPurchaseOrder', Object.assign({ poNo: 'PO-D1', soNo: 'SO-D3', supplier: 'Pumps Inc', currency: 'PHP', date: '2027-13-45',
    items: JSON.stringify([{ itemName: 'Hydraulic pump', qty: 1, price: 100 }]) }, ACC));
  ok('a PO dated 2027-13-45 is refused', !r.success && /not a date/.test(r.message), r);
  r = call(ctx, 'createPaymentRequest', Object.assign({ type: 'Other', payee: 'Meralco', amount: 100, dueDate: '2027-04-31', purpose: 'Power bill' }, ACC));
  ok('a payment request due 31 Apr is refused', !r.success && /not a date/.test(r.message), r);
  const off = boot([]);
  r = call(off.ctx, 'createSalesOrder', Object.assign({ soNo: 'SO-D9', customer: 'ACME', vatType: 'VAT-12', date: '2027-13-45',
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 1000 }]) }, ADM));
  ok('with the switch off nothing changes (the save goes through as before)', r.success, r);
}

sec('F6 · a local PO paid above its amount');
{
  const { ctx, store } = boot();
  pr(store, 'PR-L1', 'PO-L', 26250);
  let r = paid(ctx, 'PR-L1');
  ok('₱26,250 on a ₱25,000 peso PO asks a reason', !r.success && r.needsReason === 'paidAbovePO' && /owes 1250.00 back/.test(r.message), r);
  ok('  and writes nothing', store.PaymentRequests[0].Status === 'Approved' && Number(store.APAging[0]['Paid (PHP)']) === 0);
  r = paid(ctx, 'PR-L1', { overrideReason: 'Paid the wrong invoice total, supplier to refund' });
  ok('  with the reason it is marked paid and the reason recorded', r.success && store.Overrides.some(o => o.Rule === 'paidAbovePO' && o['Ref No'] === 'PO-L'), r);
  r = call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-L', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', confirmNoDocs: true,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 25000, itemId: 'ITM-00001' }]) }, ACC));
  ok('received', r.success, r);
  ok('  the goods cost ₱25,000: the ₱1,250 is never cost', near(store.O2CReceipts[0]['Cost PHP'], 25000), store.O2CReceipts[0]);
  const o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-L' }, ACC));
  const p = (o.cost.payments || [])[0] || {};
  ok('  the order shows it: paid ₱26,250, overpaid ₱1,250', p.poNo === 'PO-L' && near(p.paid, 26250) && near(p.overpaid, 1250) && p.rateDiff === 0, o.cost.payments);
  const ap = call(ctx, 'getAPAging', ACC).data.find(a => a.apNo === 'AP-L');
  ok('  and AP Aging lists it as overpaid', near(ap.overpaid, 1250), ap);
}

sec('F6 · an old-way order keeps the plain refusal');
{
  const { ctx, store } = boot();
  pr(store, 'PR-O1', 'PO-OLD', 26250);
  const r = paid(ctx, 'PR-O1', { overrideReason: 'Paid the wrong invoice total, supplier to refund' });
  ok('refused, reason or not', !r.success && /check the amount first/.test(r.message), r);
}

sec('F6 · an international PO paid in pesos');
{
  const { ctx, store } = boot();
  pr(store, 'PR-I1', 'PO-I', 26250, 'PHP');
  let r = paid(ctx, 'PR-I1');
  ok('₱26,250 for a $500 PO at 50 (₱25,000) needs no reason: the dollars were unpaid', r.success, r);
  r = call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-I', supplier: 'Pumps GmbH', currency: 'USD', date: '2026-11-10', confirmNoDocs: true, receiptRate: 50,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 1, price: 500, itemId: 'ITM-00001' }]) }, ACC));
  ok('received', r.success, r);
  ok('  every peso counts: the goods cost ₱26,250 (it was ₱25,000, the ₱1,250 dropped)', near(store.O2CReceipts[0]['Cost PHP'], 26250), store.O2CReceipts[0]);
  const o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-I' }, ACC));
  const p = (o.cost.payments || [])[0] || {};
  ok('  labelled: $500 × 50 = ₱25,000, paid ₱26,250, exchange rate difference ₱1,250', near(p.atRate, 25000) && near(p.paid, 26250) && near(p.rateDiff, 1250) && p.overpaid === 0, p);
  pr(store, 'PR-I2', 'PO-I', 2000, 'PHP');
  r = paid(ctx, 'PR-I2');
  ok('a further ₱2,000 once the dollars are settled asks what it is', !r.success && r.needsReason === 'paidAbovePO' && /paid in full in USD/.test(r.message), r);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
