/* A432 — the guards from the review of 20 Dec 2026 (FlowAPI 210), each with its switch as the way back.
 *
 * Run:  node tests/flow/a432-guards.js
 *
 *   1  prPaidNeedsRef            marking a payment request paid needs its payment reference and value date
 *   2  soDeliveredReason         an old-way order set Delivered by hand, with nothing behind it, asks how
 *   3  zeroCostWarn              an old-way invoice line with no landed cost asks first (one-tap answer)
 *   4  o2cDirectorBillUnreceived the director (only) bills new-way goods not received yet, with a reason
 *   5  itemNoUnique              an edit cannot rename an item onto another item's number
 *   6  poNeedsPurpose            a PO with no sales order says what it is for
 *   7  rcvNeedsPO                a receiving with no PO asks why
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' }, ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };
const TODAY = new Date().toISOString().slice(0, 10);
const off = (k) => [{ Key: k, Value: 'off' }];

function book(settings) {
  return {
    FlowSettings: [{ Key: 'o2c', Value: 'on' }, { Key: 'itemStrictMatch', Value: 'on' }, { Key: 'safeguards', Value: 'on' }].concat(settings || []),
    Inventory: [{ 'Item No': 'GP-7', 'Description': 'Gear pump', 'Available Balance': 5, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00007' },
                { 'Item No': 'VLV-2', 'Description': 'Ball valve', 'Available Balance': 5, 'Purchase Price/Unit': 800, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 800, 'Total Landed Cost': 4000, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00008' },
                { 'Item No': 'HP-9', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00009' }],
    ItemDetails: [], SalesOrders: [], SalesOrderItems: [], PurchaseOrders: [], PurchaseOrderItems: [], APAging: [], Shipments: [],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: [], DocMeta: []
  };
}
const line = (no, name, id, q, p) => JSON.stringify([{ itemNo: no, itemName: name, itemId: id, qty: q, price: p }]);
const soP = (no, date, items, more) => Object.assign({ soNo: no, customer: 'ACME', vatType: 'VAT-12', date, items }, ADM, more || {});

sec('1 · a payment request is marked paid with its reference and value date');
{
  const st = book(), c = load(undefined, st);
  const pr = call(c, 'createPaymentRequest', Object.assign({ type: 'Other', payee: 'Juan Dela Cruz', amount: 1500, purpose: 'Fuel', paymentMethod: 'Bank Transfer', clientRef: 'g1' }, ADM));
  ok('raised', pr.success, pr);
  const row = st.PaymentRequests.find(r => r['PR No'] === pr.prNo); row.Status = 'Approved';
  st.Documents.push({ 'Module': 'Payment Request', 'Ref No': pr.prNo, 'Doc Type': 'Proof of Payment', 'File Name': 'slip.pdf' });
  let r = call(c, 'markPaymentRequestPaid', Object.assign({ prNo: pr.prNo, valueDate: TODAY }, DIR));
  ok('no reference: refused, and it says what to enter', !r.success && /payment reference/.test(r.message) && row.Status === 'Approved', r);
  r = call(c, 'markPaymentRequestPaid', Object.assign({ prNo: pr.prNo, paymentRef: 'BDO-778812' }, DIR));
  ok('no value date: refused', !r.success && /value date/.test(r.message) && row.Status === 'Approved', r);
  r = call(c, 'markPaymentRequestPaid', Object.assign({ prNo: pr.prNo, paymentRef: 'BDO-778812', valueDate: TODAY }, DIR));
  ok('both: paid, and both are kept', r.success && row.Status === 'Paid' && row['Payment Ref'] === 'BDO-778812' && row['Value Date'] === TODAY, [r, row]);
  const st2 = book(off('prPaidNeedsRef')), c2 = load(undefined, st2);
  const pr2 = call(c2, 'createPaymentRequest', Object.assign({ type: 'Other', payee: 'Juan Dela Cruz', amount: 1500, purpose: 'Fuel', paymentMethod: 'Bank Transfer', clientRef: 'g1b' }, ADM));
  st2.PaymentRequests.find(x => x['PR No'] === pr2.prNo).Status = 'Approved';
  st2.Documents.push({ 'Module': 'Payment Request', 'Ref No': pr2.prNo, 'Doc Type': 'Proof of Payment', 'File Name': 'slip.pdf' });
  ok('switched off: paid without them, as in 209', call(c2, 'markPaymentRequestPaid', Object.assign({ prNo: pr2.prNo }, DIR)).success);
}

sec('2 · an old-way order set Delivered by hand');
{
  const st = book(), c = load(undefined, st);
  ok('an old-way order', call(c, 'createSalesOrder', soP('SO-OLD', TODAY, line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000))).success);
  const upd = (more) => call(c, 'updateSalesOrder', Object.assign({ soNo: 'SO-OLD', customer: 'ACME', date: TODAY, status: 'Delivered',
    items: line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000) }, ADM, more || {}));
  let r = upd();
  ok('Delivered with no invoice and no delivered shipment: asks how', !r.success && r.needsReason === 'deliveredByHand' &&
     st.SalesOrders[0].Status !== 'Delivered', r);
  r = upd({ overrideReason: 'Delivered with DR 4411 on the 18th' });
  ok('with the answer: saved, and the answer is on Overrides', r.success && st.SalesOrders[0].Status === 'Delivered' &&
     st.Overrides.some(o => o.Rule === 'deliveredByHand' || JSON.stringify(o).includes('deliveredByHand')), [r, st.Overrides]);
  r = upd();
  ok('already Delivered: not asked again', r.success, r);
  const st2 = book(), c2 = load(undefined, st2);
  call(c2, 'createSalesOrder', soP('SO-INV', TODAY, line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000)));
  st2.Invoices.push({ 'INV No': 'INV-1', 'SO No': 'SO-INV', 'Customer': 'ACME', 'Total Sales': 4000 });
  r = call(c2, 'updateSalesOrder', Object.assign({ soNo: 'SO-INV', customer: 'ACME', date: TODAY, status: 'Delivered', items: line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000) }, ADM));
  ok('an invoiced order is set Delivered with no question', r.success, r);
  const st3 = book(off('soDeliveredReason')), c3 = load(undefined, st3);
  call(c3, 'createSalesOrder', soP('SO-OFF', TODAY, line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000)));
  ok('switched off: no question', call(c3, 'updateSalesOrder', Object.assign({ soNo: 'SO-OFF', customer: 'ACME', date: TODAY, status: 'Delivered', items: line('VLV-2', 'Ball valve', 'ITM-00008', 2, 2000) }, ADM)).success);
}

sec('3 · an old-way invoice line with no landed cost');
{
  const st = book(), c = load(undefined, st);
  call(c, 'createSalesOrder', soP('SO-Z', TODAY, line('GP-7', 'Gear pump', 'ITM-00007', 1, 20000)));
  const inv = (items, more) => call(c, 'createInvoice', Object.assign({ soNo: 'SO-Z', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12',
    confirmNoDocs: true, items }, ACC, more || {}));
  let r = inv(line('GP-7', 'Gear pump', 'ITM-00007', 1, 20000));
  ok('the gear pump has no cost: asked first, nothing saved', !r.success && r.needsReason === 'zeroCost' && /Gear pump/.test(r.message) && !st.Invoices.length, r);
  ok('  with a one-tap answer', !!(r.problems && r.problems[0].quick), r.problems);
  r = inv(line('GP-7', 'Gear pump', 'ITM-00007', 1, 20000), { overrideReason: r.problems[0].quick });
  ok('  answered: saved', r.success && st.Invoices.length === 1, r);
  call(c, 'createSalesOrder', soP('SO-V', TODAY, line('VLV-2', 'Ball valve', 'ITM-00008', 1, 2000)));
  r = call(c, 'createInvoice', Object.assign({ soNo: 'SO-V', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12', confirmNoDocs: true,
    items: line('VLV-2', 'Ball valve', 'ITM-00008', 1, 2000) }, ACC));
  ok('a line with a cost is not asked about', r.success, r);
}

sec('4 · new-way goods not received: only the director bills them, with a reason');
{
  const st = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), c = load(undefined, st);
  call(c, 'createSalesOrder', soP('SO-N1', TODAY, line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 20000)));
  call(c, 'createPurchaseOrder', Object.assign({ poNo: 'PO-N1', soNo: 'SO-N1', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY,
    items: line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 12000) }, ACC));
  st.PurchaseOrders.find(x => x['PO No'] === 'PO-N1').Status = 'Approved';
  const inv = (who, more) => call(c, 'createInvoice', Object.assign({ soNo: 'SO-N1', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12',
    confirmNoDocs: true, items: line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 20000), clientRef: 'n1-' + who.actorRole }, who, more || {}));
  let r = inv(ACC, { overrideReason: 'the client asked for the invoice first' });
  ok('accounting: refused, no reason opens it, and it says only the director may', !r.success && !r.needsReason && /Only the director/.test(r.message) && !st.Invoices.length, r);
  r = inv(DIR);
  ok('the director: asked for a reason', !r.success && /unreceivedByDirector/.test(r.needsReason || '') && !st.Invoices.length, r);
  r = inv(DIR, { overrideReason: 'Client pays on invoice; goods land Friday' });
  ok('  with it: billed, and the reason is recorded', r.success && st.Invoices.length === 1 && JSON.stringify(st.Overrides).includes('unreceivedByDirector'), [r, st.Overrides]);
  const st2 = book([{ Key: 'o2cStart', Value: '2026-01-01' }, { Key: 'o2cDirectorBillUnreceived', Value: 'off' }]), c2 = load(undefined, st2);
  call(c2, 'createSalesOrder', soP('SO-N2', TODAY, line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 20000)));
  call(c2, 'createPurchaseOrder', Object.assign({ poNo: 'PO-N2', soNo: 'SO-N2', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, items: line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 12000) }, ACC));
  st2.PurchaseOrders.find(x => x['PO No'] === 'PO-N2').Status = 'Approved';
  r = call(c2, 'createInvoice', Object.assign({ soNo: 'SO-N2', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12', confirmNoDocs: true,
    items: line('HP-9', 'Hydraulic pump', 'ITM-00009', 2, 20000), overrideReason: 'Client pays on invoice; goods land Friday' }, DIR));
  ok('switched off: the director is refused too (as in 209)', !r.success && !st2.Invoices.length, r);
}

sec('5 · an item cannot be renamed onto another item\'s number');
{
  const st = book(), c = load(undefined, st);
  const row = (id) => st.Inventory.findIndex(x => x['Item ID'] === id) + 2;
  let r = call(c, 'updateInventoryItem', Object.assign({ rowIndex: row('ITM-00008'), itemId: 'ITM-00008', itemNo: 'GP-7', description: 'Ball valve', purchasePrice: 800, shippingCost: 0 }, ADM));
  ok('VLV-2 renamed GP-7: refused, naming the item that has it', !r.success && r.duplicateNumber && /Gear pump/.test(r.message) && st.Inventory[1]['Item No'] === 'VLV-2', r);
  r = call(c, 'updateInventoryItem', Object.assign({ rowIndex: row('ITM-00008'), itemId: 'ITM-00008', itemNo: 'VLV-2B', description: 'Ball valve', purchasePrice: 800, shippingCost: 0 }, ADM));
  ok('a number nobody has: saved', r.success && st.Inventory[1]['Item No'] === 'VLV-2B', r);
  r = call(c, 'updateInventoryItem', Object.assign({ rowIndex: row('ITM-00008'), itemId: 'ITM-00008', itemNo: 'N/A', description: 'Ball valve', purchasePrice: 800, shippingCost: 0 }, ADM));
  ok('N/A repeats freely', r.success, r);
}

sec('6 · a purchase order with no sales order says what it is for');
{
  const st = book(), c = load(undefined, st);
  const po = (more) => call(c, 'createPurchaseOrder', Object.assign({ supplier: 'Pumps Inc', currency: 'PHP', date: TODAY,
    items: line('VLV-2', 'Ball valve', 'ITM-00008', 3, 800) }, ACC, more || {}));
  let r = po({ clientRef: 'p1' });
  ok('no SO, no purpose: refused before anything is written', !r.success && r.needsPurpose && !st.PurchaseOrders.length, r);
  r = po({ clientRef: 'p2', purpose: 'Restock (stock on hand)' });
  ok('with a purpose: saved, and the purpose is kept', r.success && st.DocMeta.some(d => d['Source Type'] === 'PurchaseOrder' && d['Source No'] === r.poNo && /Restock/.test(d.Notes)), [r, st.DocMeta]);
  call(c, 'createSalesOrder', soP('SO-P', TODAY, line('VLV-2', 'Ball valve', 'ITM-00008', 3, 2000)));
  r = po({ clientRef: 'p3', soNo: 'SO-P' });
  ok('with a sales order: no purpose needed', r.success, r);
}

sec('7 · a receiving with no purchase order asks why');
{
  const st = book(), c = load(undefined, st);
  const rc = (more) => call(c, 'createReceiving', Object.assign({ supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, confirmNoDocs: true, confirmUnpaid: true,
    items: JSON.stringify([{ itemNo: 'VLV-2', itemName: 'Ball valve', itemId: 'ITM-00008', qty: 1, price: 800 }]) }, ACC, more || {}));
  let r = rc();
  ok('no PO: a reason is asked, nothing received', !r.success && r.needsReason === 'receivingNoPO' && !st.MaterialsReceiving.length, r);
  r = rc({ overrideReason: 'Supplier sent a free replacement valve' });
  ok('with it: received, the reason recorded', r.success && st.MaterialsReceiving.length === 1 && JSON.stringify(st.Overrides).includes('receivingNoPO'), r);
}

console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
