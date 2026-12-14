/* A427 F8 — voiding an old-way invoice puts back only what it took out of stock. Through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/invoice-void-stock.js
 *
 * The 13 Dec re-test: an old-way invoice of 1 unit with 0 on the shelf took nothing (an issue stops at 0), but its
 * void put the 1 back, so stock read 1 from nowhere. Pinned:
 *   1. billed 1 with 0 on hand, voided: the balance stays 0;
 *   2. billed 3 with 2 on hand, voided: 2 go back;
 *   3. an invoice with enough stock writes no record (the side sheet is not even created) and its void is as before.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };

function boot(balance) {
  const store = {
    FlowSettings: [],
    Inventory: [{ 'Item No': 'TW-1', 'Description': 'Torque wrench', 'Available Balance': balance, 'Purchase Price/Unit': 1000, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 1000, 'Total Landed Cost': balance * 1000, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00007' }],
    SalesOrders: [{ 'SO No': 'SO-1', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 9000, 'VAT Type': 'VAT-12' }],
    SalesOrderItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [], Documents: [],
    Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }], SOCostDetails: [], Overrides: []
  };
  return { ctx: load(undefined, store), store };
}
const bill = (ctx, qty) => call(ctx, 'createInvoice', Object.assign({ customer: 'ACME', soNo: 'SO-1', date: '2026-11-20', confirmNoDocs: true, confirmShort: true,
  items: JSON.stringify([{ itemNo: 'TW-1', itemName: 'Torque wrench', qty, price: 3000, itemId: 'ITM-00007' }]) }, ACC));
const bal = (store) => Number(store.Inventory[0]['Available Balance']);

sec('1 · billed 1 with nothing on the shelf');
{
  const { ctx, store } = boot(0);
  const r = bill(ctx, 1);
  ok('invoiced', r.success, r);
  ok('  stock stays 0 and the line says it took 0', bal(store) === 0 && store.InvoiceStock && store.InvoiceStock.length === 1 &&
     store.InvoiceStock[0]['Qty Billed'] === 1 && store.InvoiceStock[0]['Qty Taken'] === 0, store.InvoiceStock);
  const v = call(ctx, 'voidInvoice', Object.assign({ invNo: r.invNo, reason: 'Billed the wrong client' }, ACC));
  ok('voided', v.success, v);
  ok('  stock is still 0 (it read 1 before the fix)', bal(store) === 0, store.Inventory[0]);
}

sec('2 · billed 3 with 2 on the shelf');
{
  const { ctx, store } = boot(2);
  const r = bill(ctx, 3);
  ok('invoiced; 2 taken', r.success && bal(store) === 0 && store.InvoiceStock[0]['Qty Taken'] === 2, [r, store.InvoiceStock]);
  call(ctx, 'voidInvoice', Object.assign({ invNo: r.invNo, reason: 'Billed the wrong client' }, ACC));
  ok('  the void puts back the 2, not 3', bal(store) === 2, store.Inventory[0]);
}

sec('3 · enough stock: nothing new');
{
  const { ctx, store } = boot(5);
  const r = bill(ctx, 2);
  ok('invoiced; no record and no new sheet', r.success && bal(store) === 3 && store.InvoiceStock === undefined, [r, store.InvoiceStock]);
  call(ctx, 'voidInvoice', Object.assign({ invNo: r.invNo, reason: 'Billed the wrong client' }, ACC));
  ok('  the void puts the 2 back as before', bal(store) === 5, store.Inventory[0]);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
