/* A428 — the invoice screen works the cost out itself, and gets the same figure as the save.
 *
 * Run:  node tests/flow/o2c-cost-steps.js
 *
 * FlowAPI 207's previewInvoiceCost sends the steps the save costs from (each line's stock row, the order's lots,
 * the shelf, the PO estimate). The page's o2cCostPlan (js/flow-invoices-o2c.js) turns them into a cost for any
 * quantity with no second trip. Pinned: for every quantity tried, o2cCostPlan gives exactly what the server's own
 * previewInvoiceCost gives (cost, unit, where it comes from), and that is the COGS createInvoice then saves.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };

/* the page's function, taken from the page's file */
const src = fs.readFileSync(path.join(__dirname, '../../dashboard/js/flow-invoices-o2c.js'), 'utf8');
const from = src.indexOf('function o2cCostR2'), to = src.indexOf('/** The lines for the quantities on the screen now');
if (from < 0 || to < from) { console.log('FAIL o2cCostPlan not found in flow-invoices-o2c.js'); process.exit(1); }
const page = {}; vm.createContext(page); vm.runInContext(src.slice(from, to), page);
const o2cCostPlan = page.o2cCostPlan;

function boot() {
  const store = {
    FlowSettings: [{ Key: 'o2c', Value: 'on' }, { Key: 'o2cStart', Value: '2026-01-01' }, { Key: 'itemStrictMatch', Value: 'on' }],
    Inventory: [{ 'Item No': 'GP-7', 'Description': 'Gear pump', 'Available Balance': 3, 'Purchase Price/Unit': 8000, 'Shipping Cost/Unit': 500,
                  'Landed Cost/Unit': 8500, 'Total Landed Cost': 25500, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00007' }],
    ItemDetails: [], SalesOrders: [], SalesOrderItems: [], PurchaseOrders: [], PurchaseOrderItems: [], APAging: [], Shipments: [],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }], MaterialsReceiving: [], ReceivingItems: [],
    Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [], SOCostDetails: [], Documents: [], Overrides: []
  };
  return { ctx: load(undefined, store), store };
}

const { ctx, store } = boot();
const LINES = [{ itemNo: 'GP-7', itemName: 'Gear pump', qty: 4, price: 20000 },
               { itemNo: 'GP-7', itemName: 'Gear pump', qty: 3, price: 19000 },
               { itemNo: 'N/A', itemName: 'Installation and commissioning', qty: 1, price: 15000, chargeKind: 'service' }];
let r = call(ctx, 'createSalesOrder', Object.assign({ soNo: 'SO-C1', customer: 'ACME', vatType: 'VAT-12', date: '2026-12-01', items: JSON.stringify(LINES) }, ADM));
ok('order saved', r.success, r);
const poLines = (price) => JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', qty: 3, price }]);
['PO-C1', 'PO-C2'].forEach((no, k) => {
  r = call(ctx, 'createPurchaseOrder', Object.assign({ poNo: no, soNo: 'SO-C1', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-12-02',
    items: poLines(k ? 13100 : 12500), overrideReason: 'test PO here' }, ACC));
  const row = store.PurchaseOrders.find(x => x['PO No'] === no); if (row) row.Status = 'Approved';
});
const rcv = (poNo, qty, date, price) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date, confirmNoDocs: true,
  confirmUnpaid: true, overrideReason: 'test reason long enough', items: JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', itemId: 'ITM-00007', qty, price }]) }, ACC));
ok('first receiving (2 at 12,500)', rcv('PO-C1', 2, '2026-12-05', 12500).success);
ok('second receiving (1 at 13,100)', rcv('PO-C2', 1, '2026-12-06', 13100).success);

sec('the steps');
const asked = (q) => JSON.stringify(LINES.map((l, i) => Object.assign({}, l, { qty: q[i] })));
const first = call(ctx, 'previewInvoiceCost', Object.assign({ soNo: 'SO-C1', items: asked([4, 3, 1]) }, ACC));
ok('previewInvoiceCost sends the steps with its first answer', first.success && first.steps && first.steps.lines.length === 3 &&
   Object.keys(first.steps.rows).length === 1 && (first.steps.lots['ITM-00007'] || []).length === 2, first.steps);

sec('the page\'s figure is the server\'s figure, for every quantity');
let tried = 0, differ = [];
for (let a = 0; a <= 9; a++) for (let b = 0; b <= 6; b++) for (const c of [0, 1]) {
  const q = [a, b, c], srv = call(ctx, 'previewInvoiceCost', Object.assign({ soNo: 'SO-C1', items: asked(q) }, ACC));
  const mine = o2cCostPlan(first.steps, q);
  tried++;
  srv.lines.forEach((l, i) => {
    const m = mine[i];
    if (Math.abs(l.cost - m.cost) > 1e-9 || Math.abs(l.unit - m.unit) > 1e-9 || l.source !== m.source) differ.push({ q, i, srv: l, page: m });
  });
}
ok(tried + ' quantity sets: cost, unit and source agree on every line', differ.length === 0, differ.slice(0, 3));
const m7 = o2cCostPlan(first.steps, [7, 0, 0])[0];
ok('7 pumps: 3 from this order\'s receivings, 3 from the shelf, 1 estimated from the PO', m7.fromOrder === 3 && m7.fromStock === 3 && m7.estimated === 1 &&
   m7.source === 'estimate', m7);
const split = o2cCostPlan(first.steps, [2, 2, 0]);
ok('two lines of the same item share the lots in turn (the second takes what the first left)', split[0].source === 'order' && split[1].source === 'mixed', split);
ok('the service line is not costed', o2cCostPlan(first.steps, [1, 1, 1])[2].cost === 0);

sec('and it is what the save keeps');
const d = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-C1', date: '2026-12-07', receivedBy: 'J. Cruz',
  items: JSON.stringify([{ itemId: 'ITM-00007', itemName: 'Gear pump', qty: 3 }]) }, ADM));
ok('3 pumps delivered', d.success, d);
store.Documents.push({ 'Doc ID': 'DOC-X', 'Module': 'Delivery', 'Ref No': d.drNo, 'Doc Type': 'delivered_client', 'File Name': 'x.pdf' });
const pagePlan = o2cCostPlan(first.steps, [2, 1, 0]);
r = call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-C1', drNo: d.drNo, date: '2026-12-08', overrideReason: 'test reason long enough',
  items: asked([2, 1, 0]) }, ACC));
const saved = r.success ? (store.Invoices.find(v => v['SO No'] === 'SO-C1') || {})['Total COGS'] : null;
const pageTotal = pagePlan.reduce((s, l) => s + l.cost, 0);
ok('invoice saved at the page\'s figure (' + pageTotal + ')', r.success && Math.abs(Number(saved) - pageTotal) < 0.01, [r.message, saved, pageTotal]);

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
