/* A432 — 5.1 the client master and 5.9 the review lists (FlowAPI 210).
 *
 * Run:  node tests/flow/a432-clients.js
 *
 *   1  getClientReview: clients to complete, names on the books not on the list (with the closest), two rows of one client
 *   2  previewClientMerge: what a merge would touch, nothing written
 *   3  mergeClientNames: a reason, the right roles, ONE register row, no order / invoice / receivable rewritten;
 *      the merged spelling then reads as the client (VAT default, the pick-from-list rule); Undo puts it back
 *   4  getReviewLists: every list, history labelled, no bank number anywhere
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' }, ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const MGT = { actorRole: 'management', actorName: 'Mae Mgmt' }, SAL = { actorRole: 'sales', actorName: 'Kim Sales' };
const client = (name, more) => Object.assign({ 'Customer': name, 'Address': '', 'Payment Terms': '', 'Default VAT Type': '', 'EWT Rate': '', 'TIN': '' }, more || {});

function book() {
  return {
    FlowSettings: [{ Key: 'safeguards', Value: 'on' }],
    Clients: [
      client('Therma South, Inc.', { 'Address': 'Davao', 'Payment Terms': '30 days', 'Default VAT Type': 'VAT-12', 'EWT Rate': '2', 'TIN': '111-222-333-000' }),
      client('Mincon Philippines Corporation', { 'Default VAT Type': 'VAT-12' }),
      client('MINCON PHILS CORP', { 'Address': 'Taguig', 'TIN': '999-888-777-000', 'Payment Terms': '60 days' }),
      client('Eagle Cement Corporation')],
    SalesOrders: [
      { 'SO No': 'SO-1', 'Customer': 'Therma South Inc', 'Date': '2026-10-02', 'Status': 'Delivered', 'Total': 1000, 'VAT Type': 'VAT-12' },
      { 'SO No': 'SO-2', 'Customer': 'TSI Therma South', 'Date': '2026-11-05', 'Status': 'Open', 'Total': 2000, 'VAT Type': '' },
      { 'SO No': 'SO-3', 'Customer': 'Apex Mining Co', 'Date': '2026-11-06', 'Status': 'Delivered', 'Total': 3000, 'VAT Type': 'VAT-12' }],
    SalesOrderItems: [],
    Invoices: [{ 'INV No': 'INV-1', 'SO No': 'SO-2', 'Customer': 'TSI Therma South', 'Date': '2026-11-10', 'Total Sales': 2000, 'Total COGS': 0, 'Voided': '' }],
    InvoiceItems: [{ 'INV No': 'INV-1', 'Item No': 'GP-7', 'Item Name': 'Gear pump', 'Qty': 1, 'Line COGS': 0, 'Item ID': 'ITM-7' }],
    ARAging: [{ 'AR No': 'AR-1', 'INV No': 'INV-1', 'SO No': 'SO-2', 'Customer': 'TSI Therma South', 'Amount (PHP)': 2240, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '', 'Created At': '2026-11-10' },
              { 'AR No': 'AR-2', 'INV No': '', 'SO No': '', 'Customer': 'Apex Mining Co', 'Amount (PHP)': -500, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '2026-12-10', 'Created At': '2026-11-11' }],
    Collections: [], ClientAliases: [], Documents: [], Overrides: [], DocMeta: [], ActivityLog: [], Journal: [],
    Inventory: [{ 'Item No': 'GP-7', 'Description': 'Gear pump', 'Available Balance': 3, 'Landed Cost/Unit': 0, 'Type': 'Stock', 'Item ID': 'ITM-7' },
                { 'Item No': 'KDAKS200', 'Description': 'Socket set A', 'Available Balance': 1, 'Landed Cost/Unit': 500, 'Type': 'Stock', 'Item ID': 'ITM-8' },
                { 'Item No': 'KDAKS200', 'Description': 'Socket set B', 'Available Balance': 0, 'Landed Cost/Unit': 600, 'Type': 'Stock', 'Item ID': 'ITM-9' },
                { 'Item No': 'N/A', 'Description': 'Freight', 'Available Balance': 0, 'Landed Cost/Unit': 0, 'Type': 'Service', 'Item ID': 'ITM-10' }],
    PaymentRequests: [{ 'PR No': 'PRF-1', 'Supplier': 'Pumps Inc', 'Amount': 5000, 'Status': 'Paid', 'Payment Ref': '', 'Value Date': '', 'Paid At': '2026-10-01',
                        'Account Number': '001234567890', 'Bank Name': 'BDO' }],
    PurchaseOrders: [{ 'PO No': 'PO-1', 'SO No': '', 'Date': '2026-09-01', 'Supplier': 'Pumps Inc', 'Total (PHP) Est': 4000 },
                     { 'PO No': 'PO-2', 'SO No': 'SO-1', 'Date': '2026-09-02', 'Supplier': 'Pumps Inc' }],
    MaterialsReceiving: [{ 'MR No': 'MR-1', 'PO No': '', 'Date': '2026-08-01', 'Supplier': 'Pumps Inc' }],
    Suppliers: [{ 'Supplier': 'Pumps Inc', 'Account Number': '001234567890' }]
  };
}

sec('1 · the review of the client master');
{
  const st = book(), c = load(undefined, st);
  const r = call(c, 'getClientReview', ACC);
  ok('read for accounting', r.success, r);
  ok('sales may not read it', !call(c, 'getClientReview', SAL).success);
  const tc = (n) => r.toComplete.find(x => x.customer === n);
  ok('Therma South is complete: not listed', !tc('Therma South, Inc.'), r.toComplete);
  ok('Eagle Cement misses all five fields', tc('Eagle Cement Corporation') && tc('Eagle Cement Corporation').missing.length === 5, r.toComplete);
  ok('Mincon misses terms, TIN, EWT and address', tc('Mincon Philippines Corporation') &&
     tc('Mincon Philippines Corporation').missing.join() === 'payment terms,TIN,EWT rate,address', tc('Mincon Philippines Corporation'));
  const nm = (n) => r.notInMaster.find(x => x.name === n);
  ok('"Therma South Inc" reads as the client already (same name, punctuation aside): not listed', !nm('Therma South Inc'), r.notInMaster);
  ok('"TSI Therma South" is not on the list, with its order, invoice and receivable counted', nm('TSI Therma South') &&
     nm('TSI Therma South').salesOrders === 1 && nm('TSI Therma South').invoices === 1 && nm('TSI Therma South').receivables === 1, nm('TSI Therma South'));
  ok('  and the closest client on the list is suggested', nm('TSI Therma South') && nm('TSI Therma South').suggest[0] === 'Therma South, Inc.', nm('TSI Therma South'));
  ok('"Apex Mining Co" is not on the list, nothing close', nm('Apex Mining Co') && nm('Apex Mining Co').suggest.length === 0, nm('Apex Mining Co'));
  ok('the two Mincon rows are one client', r.sameClient.length === 1 && r.sameClient[0].names.length === 2, r.sameClient);
  ok('nothing was written', st.ClientMerges === undefined);
}

sec('2 · the preview writes nothing');
{
  const st = book(), c = load(undefined, st), before = JSON.stringify(st);
  let r = call(c, 'previewClientMerge', Object.assign({ from: 'TSI Therma South', into: 'Therma South, Inc.' }, ACC));
  ok('it counts what reads differently', r.success && r.counts.salesOrders === 1 && r.counts.invoices === 1 && r.counts.receivables === 1, r);
  ok('  and says nothing is rewritten', /Nothing on those records is rewritten/.test(r.message), r.message);
  r = call(c, 'previewClientMerge', Object.assign({ from: 'MINCON PHILS CORP', into: 'Mincon Philippines Corporation' }, ACC));
  ok('a row of its own: the blanks it would fill on the client are shown', r.success && r.hasOwnRow &&
     r.fills.map(f => f.field).join() === 'Address,Payment Terms,TIN', r);
  r = call(c, 'previewClientMerge', Object.assign({ from: 'Apex Mining Co', into: 'Apex Mining' }, ACC));
  ok('into a name not on the list: refused', !r.success && /not on the Clients list/.test(r.message), r);
  ok('nothing was written', JSON.stringify(st) === before);
}

sec('3 · the merge, and Undo');
{
  const st = book(), c = load(undefined, st);
  const snap = () => JSON.stringify([st.SalesOrders, st.Invoices, st.ARAging, st.Collections]);
  const before = snap();
  let r = call(c, 'mergeClientNames', Object.assign({ from: 'TSI Therma South', into: 'Therma South, Inc.', clientRef: 'm1' }, MGT, { reason: 'Same TIN' }));
  ok('management may not merge', !r.success && !st.ClientMerges, r);
  r = call(c, 'mergeClientNames', Object.assign({ from: 'TSI Therma South', into: 'Therma South, Inc.', clientRef: 'm1' }, ACC));
  ok('no reason: asked for one', !r.success && r.needsReason === 'clientMerge' && !st.ClientMerges, r);
  r = call(c, 'mergeClientNames', Object.assign({ from: 'TSI Therma South', into: 'Therma South, Inc.', clientRef: 'm1', reason: 'Same TIN 111-222-333' }, ACC));
  ok('merged', r.success, r);
  ok('  ONE register row, with who and why', st.ClientMerges.length === 1 && st.ClientMerges[0]['By'] === 'Ana Acct' && /Same TIN/.test(st.ClientMerges[0]['Reason']), st.ClientMerges);
  ok('  no order, invoice, receivable or collection rewritten', snap() === before);
  r = call(c, 'mergeClientNames', Object.assign({ from: 'TSI Therma South', into: 'Therma South, Inc.', clientRef: 'm1', reason: 'Same TIN 111-222-333' }, ACC));
  ok('  sent twice (same clientRef): one row still', r.success && r.duplicate && st.ClientMerges.length === 1, r);
  const rv = call(c, 'getClientReview', ACC);
  ok('  the review no longer lists it, and lists the merge', !rv.notInMaster.find(x => x.name === 'TSI Therma South') && rv.merges.length === 1, rv);
  r = call(c, 'createSalesOrder', Object.assign({ soNo: 'SO-9', customer: 'TSI Therma South', date: '2026-12-20',
    items: JSON.stringify([{ itemNo: 'X', itemName: 'Service call', qty: 1, price: 1000 }]) }, ADM));
  ok('a new order under the merged spelling: accepted, with the client\'s VAT type', r.success && r.vatType === 'VAT-12', r);
  r = call(c, 'undoClientMerge', Object.assign({ from: 'TSI Therma South' }, ACC));
  ok('Undo', r.success && st.ClientMerges[0]['Undone By'] === 'Ana Acct', [r, st.ClientMerges]);
  r = call(c, 'createSalesOrder', Object.assign({ soNo: 'SO-10', customer: 'TSI Therma South', date: '2026-12-20', vatType: 'VAT-12',
    items: JSON.stringify([{ itemNo: 'X', itemName: 'Service call', qty: 1, price: 1000 }]) }, ADM));
  ok('  after Undo the spelling is unknown again: the page is asked to pick or add', !r.success && r.needsClient, r);

  const st2 = book(), c2 = load(undefined, st2);
  r = call(c2, 'mergeClientNames', Object.assign({ from: 'MINCON PHILS CORP', into: 'Mincon Philippines Corporation', fillBlanks: 'true', reason: 'Same company', clientRef: 'm2' }, ADM));
  const m = st2.Clients.find(x => x['Customer'] === 'Mincon Philippines Corporation');
  ok('fill the blanks: address, terms and TIN copied to the client, nothing it had overwritten',
     r.success && m['Address'] === 'Taguig' && m['Payment Terms'] === '60 days' && m['TIN'] === '999-888-777-000' && m['Default VAT Type'] === 'VAT-12', [r, m]);
  ok('  the merged row is still there (nothing deleted)', st2.Clients.some(x => x['Customer'] === 'MINCON PHILS CORP'));
  const cl = call(c2, 'getClients', ADM).data.find(x => x.customer === 'MINCON PHILS CORP');
  ok('  and the Clients list says where it went', cl && cl.mergedInto === 'Mincon Philippines Corporation', cl);
}

sec('4 · the review lists on the Month check');
{
  const st = book(), c = load(undefined, st);
  const r = call(c, 'getReviewLists', ACC);
  ok('read', r.success && r.cutover === '2027-01-01', r);
  ok('sales may not read them', !call(c, 'getReviewLists', SAL).success);
  const L = r.lists || {};
  const keys = ['clientsToComplete', 'customersNotInMaster', 'sameClient', 'stockNoCost', 'stockDupNumbers', 'invoiceZeroCost', 'invoiceCostAbovePrice',
    'receivablesOdd', 'paidNoRef', 'poNoSO', 'receivingNoPO', 'deliveredNotInvoicedOld'];
  ok('every list is there', keys.every(k => Array.isArray(L[k])), Object.keys(L));
  ok('the gear pump has no cost (the service line is not stock)', L.stockNoCost.length === 1 && L.stockNoCost[0].ref === 'GP-7', L.stockNoCost);
  ok('KDAKS200 is on two items', L.stockDupNumbers.length === 1 && L.stockDupNumbers[0].ref === 'KDAKS200', L.stockDupNumbers);
  ok('INV-1 booked no cost for the gear pump', L.invoiceZeroCost.length === 1 && L.invoiceZeroCost[0].ref === 'INV-1', L.invoiceZeroCost);
  ok('AR-1 has no due date, AR-2 is negative', L.receivablesOdd.length === 2, L.receivablesOdd);
  ok('PRF-1 paid with no reference and no value date, labelled history', L.paidNoRef.length === 1 && /payment reference and value date/.test(L.paidNoRef[0].detail) &&
     /history/.test(L.paidNoRef[0].detail), L.paidNoRef);
  ok('PO-1 has no SO and no purpose (history); PO-2 has an SO', L.poNoSO.length === 1 && L.poNoSO[0].ref === 'PO-1' && /history/.test(L.poNoSO[0].detail), L.poNoSO);
  ok('MR-1 has no PO (history)', L.receivingNoPO.length === 1 && /history/.test(L.receivingNoPO[0].detail), L.receivingNoPO);
  ok('SO-3 delivered, never invoiced (SO-1 delivered too: no invoice either)', L.deliveredNotInvoicedOld.map(x => x.ref).sort().join() === 'SO-1,SO-3', L.deliveredNotInvoicedOld);
  ok('no bank account number in the answer', !/001234567890|234567890/.test(JSON.stringify(r)));
  ok('nothing was written', st.ClientMerges === undefined && st.Overrides.length === 0);
}

console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
