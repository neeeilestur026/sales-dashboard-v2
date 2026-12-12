/* A426 H3 — save speed, measured as sheet reads per save (each is a Sheets round trip on Google).
 *
 * Run:  node tests/flow/o2c-speed.js
 *
 * Neil's brief: "Saves already take 15 to 40 seconds and every new check reads more of the sheet, so measure
 * save time in each phase and do not make it slower." Pinned here: with o2c off a save reads what it did on 204
 * (+1 for the switch); with it on, an old-way order reads FEWER tabs than today, because an order-flow save
 * reuses its reads until its first write. A new-way order does more (each receipt costed, the cost sheet
 * refreshed) and is held under a ceiling so it cannot creep up unnoticed.
 */
const path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
const { load, call } = require(path.join(ROOT, 'tests/flow/gasload.js'));
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
function store(o2c, mode) {
  const s = {
    FlowSettings: o2c ? [{ Key: 'o2c', Value: 'on' }] : [],
    Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO-A', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
    SalesOrderItems: [{ 'SO No': 'SO-A', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000, 'Item ID': 'ITM-00001' }],
    PurchaseOrders: [{ 'PO No': 'PO-A1', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 1000, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [{ 'PO No': 'PO-A1', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' }],
    APAging: [{ 'AP No': 'AP-1', 'PO No': 'PO-A1', 'Currency': 'PHP', 'Amount (FC)': 1000, 'Amount (PHP)': 1000, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
    Shipments: [{ 'Shipment ID': 'SHM-1', 'SO No': 'SO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' }],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  };
  if (mode === 'new') s.OrderMode = [{ 'SO No': 'SO-A', 'Mode': 'new' }];
  return s;
}
function counted(gs, st) {
  const ctx = load(gs, st);
  vm.runInContext('var __reads = {}; var __o = _rawRows; _rawRows = function (n) { if (!(_ROWS_MEMO && _ROWS_MEMO[n])) __reads[n] = (__reads[n] || 0) + 1; return __o(n); };', ctx);
  return { ctx, n: () => { const r = vm.runInContext('__reads', ctx); const t = Object.values(r).reduce((a, b) => a + b, 0); vm.runInContext('__reads = {}', ctx); return t; } };
}
const items = (qty) => JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: 100, itemId: 'ITM-00001' }]);
const inv = (qty) => JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty, price: 1000, itemId: 'ITM-00001' }]);
function run(label, gs, o2c, mode) {
  const st = store(o2c, mode), { ctx, n } = counted(gs, st);
  const out = [];
  let r = call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-A1', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', confirmNoDocs: true, confirmUnpaid: true, items: items(10) }, ACC));
  out.push(['receiving', n(), r.success]);
  let drNo = '';
  if (mode === 'new') {
    const d = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-A', date: '2026-11-15', receivedBy: 'J. Cruz', items: JSON.stringify([{ itemId: 'ITM-00001', itemName: 'Hydraulic pump', qty: 4 }]) }, { actorRole: 'admin', actorName: 'G' }));
    st.Documents.push({ 'Doc ID': 'D1', 'Module': 'Delivery', 'Ref No': d.drNo, 'Doc Type': 'delivered_client', 'File Name': 'x.pdf' }); drNo = d.drNo; n();
  }
  r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-A', date: '2026-11-20', confirmNoDocs: true, ewt: 0, items: inv(4), drNo }, ACC));
  out.push(['invoice', n(), r.success || r.message]);
  const ar = (st.ARAging[0] || {})['AR No'];
  r = call(ctx, 'recordCollection', Object.assign({ arNo: ar, received: 4440, ewt: 40, date: '2026-11-25', method: 'Cheque', ref: 'X1', confirmNoDocs: true }, ACC));
  out.push(['collection', n(), r.success || r.message]);
  r = call(ctx, 'updateSalesOrder', Object.assign({ soNo: 'SO-A', customer: 'ACME', date: '2026-11-02', items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 10, price: 1000, itemId: 'ITM-00001' }]) }, ACC));
  out.push(['SO edit', n(), r.success || r.message]);
  console.log(label.padEnd(30), out.map(o => o[0] + ' ' + o[1]).join(' · '));
  return Object.fromEntries(out.map(o => [o[0], o[1]]));
}
let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '  ' + JSON.stringify(e))); } };
const off = run('A426, switch off', undefined, false, 'legacy');
const leg = run('A426 on, old-way order', undefined, true, 'legacy');
const neu = run('A426 on, new-way order', undefined, true, 'new');
// 204 measured 12 Dec 2026 with this same script: receiving 23 · invoice 24 · collection 24 · SO edit 18
const T = { receiving: 23, invoice: 24, collection: 24, 'SO edit': 18 };
ok('switch off: each save reads at most one tab more than 204 (the switch itself)', Object.keys(T).every(k => off[k] <= T[k] + 1), off);
ok('on, old-way order: receiving, invoice and collection read fewer tabs than 204', ['receiving', 'invoice', 'collection'].every(k => leg[k] < T[k]), leg);
ok('  and an order edit at most two more (the switch and the order way)', leg['SO edit'] <= T['SO edit'] + 2, leg);
ok('on, new-way order: receiving ≤ 38, invoice ≤ 35 reads', neu.receiving <= 38 && neu.invoice <= 35, neu);
console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
