/* A426 section 6 — clean-ups of old records: preview → apply → undo, through the real FlowAPI.gs.
 *
 * Run:  node tests/flow/o2c-cleanup.js
 *
 * Pinned here (Neil's brief, section 6, 12 Dec 2026): "Never change historical figures silently. Every correction
 * to old records is a preview-then-apply step … and is logged in Overrides." The director applies; everyone who
 * keeps the books can preview. Each change is kept before/after in O2CCleanups, and Undo puts it back only while
 * nobody has changed the record since.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));
let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };

function boot() {
  const store = {
    FlowSettings: [],
    MaterialsReceiving: [
      { 'MR No': 'MR-024', 'PO No': 'PO-YALE', 'Date': '2026-09-22', 'Supplier': 'YALE HARDWARE', 'Currency': 'PHP', 'Received By': 'Gayle', 'SO No': '52559' },
      { 'MR No': 'MR-027', 'PO No': 'PO-SNAP', 'Date': '2026-09-29', 'Supplier': 'SNAP-ON', 'Currency': 'USD', 'Received By': 'Gayle', 'SO No': 'T16' },
      { 'MR No': 'MR-OLD', 'PO No': 'PO-OLD', 'Date': '2026-06-01', 'Supplier': 'X', 'Currency': 'PHP', 'Received By': 'Migrated (legacy)', 'SO No': 'S1' }],
    ReceivingItems: [
      { 'MR No': 'MR-024', 'Item No': 500712, 'Item Name': 'Nippon Lever Hoist 2 Tons', 'Qty Received': 2, 'Purchase Price/Unit (FC)': 7000, 'Purchase Price/Unit (PHP)': 0, 'Shipping/Unit (PHP)': 0, 'Landed Cost/Unit': 0, 'Total Landed Cost': 0 },
      { 'MR No': 'MR-024', 'Item No': 500713, 'Item Name': 'Nippon Chain Hoist 5 Tons', 'Qty Received': 1, 'Purchase Price/Unit (FC)': 22000, 'Purchase Price/Unit (PHP)': 0, 'Shipping/Unit (PHP)': 0, 'Landed Cost/Unit': 0, 'Total Landed Cost': 0 },
      { 'MR No': 'MR-027', 'Item No': '7455-1500', 'Item Name': 'Bahco torque wrench', 'Qty Received': 5, 'Purchase Price/Unit (FC)': 1630, 'Purchase Price/Unit (PHP)': 0, 'Shipping/Unit (PHP)': 25034.576, 'Landed Cost/Unit': 25034.576, 'Total Landed Cost': 125172.88 },
      { 'MR No': 'MR-OLD', 'Item No': 'N/A', 'Item Name': 'Old', 'Qty Received': 1, 'Purchase Price/Unit (FC)': 5, 'Purchase Price/Unit (PHP)': 0, 'Total Landed Cost': 0 }],
    PurchaseOrders: [{ 'PO No': 'PO-YALE', 'SO No': '52559', 'Currency': 'PHP', 'Exchange Rate': 1 }, { 'PO No': 'PO-SNAP', 'SO No': 'T16', 'Currency': 'USD', 'Exchange Rate': 61.69 }],
    APAging: [{ 'AP No': 'AP-S', 'PO No': 'PO-SNAP', 'Currency': 'USD', 'Amount (FC)': 8150, 'Amount (PHP)': 509538, 'Paid (PHP)': 509538, 'Status': 'Paid' }],
    Inventory: [
      { 'Item No': 500712, 'Description': 'HOIST, PULLER LEVER', 'Available Balance': 2, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0, 'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Type': 'Stock' },
      { 'Item No': 500713, 'Description': 'HOIST, CHAIN', 'Available Balance': 1, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0, 'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Type': 'Stock' },
      { 'Item No': '7455-1500', 'Description': 'BAHCO', 'Available Balance': 5, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 25034.576, 'Landed Cost/Unit': 25034.576, 'Total Landed Cost': 125172.88, 'Type': 'Stock' }],
    Clients: [{ 'Customer': 'Petra', 'Payment Terms': '30 days' }],
    SalesOrders: [{ 'SO No': 'DEMO-L01', 'Customer': 'DEMO WALK-IN (TEST)', 'Total': 0, 'Status': 'Closed' }, { 'SO No': 'DEMO-SO-001', 'Customer': 'DEMO — Mincon', 'Total': 38607.93, 'Status': 'Closed' },
                  { 'SO No': 'REAL-1', 'Customer': 'Petra', 'Total': 1000, 'Status': 'Delivered' }],
    SalesOrderItems: [{ 'SO No': 'DEMO-L01', 'Item Name': 'Test', 'Qty': 1 }, { 'SO No': 'REAL-1', 'Item Name': 'Real', 'Qty': 1 }],
    Shipments: [{ 'Shipment ID': 'SHM-007', 'SO No': 'demo-l01 ', 'Status': 'Pending' }, { 'Shipment ID': 'SHM-R', 'SO No': 'REAL-1', 'Status': 'Pending' }],
    Invoices: [{ 'INV No': 'DEMO-SI-001', 'SO No': 'DEMO-L01', 'Date': '2026-12-12', 'Customer': 'DEMO WALK-IN (TEST)', 'Total Sales': 27500, 'Voided': 'true' },
               { 'INV No': 'DEMO-INV-001', 'SO No': 'DEMO-SO-001', 'Date': '2026-08-01', 'Customer': 'DEMO — Mincon', 'Total Sales': 38607.93, 'Voided': '' },
               { 'INV No': 'INV-202608-020', 'SO No': 'REAL-1', 'Date': '2026-08-10', 'Customer': 'Petra', 'Total Sales': 1000, 'Voided': '' }],
    InvoiceItems: [{ 'INV No': 'DEMO-SI-001', 'Item Name': 'Test', 'Qty': 1 }],
    ARAging: [{ 'AR No': 'AR-P', 'INV No': 'INV-202608-020', 'SO No': 'REAL-1', 'Customer': 'Petra', 'Amount (PHP)': 1120, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '' }],
    Collections: [{ 'Collection No': 'COL-202612-004', 'AR No': 'AR-202612-001', 'INV No': 'DEMO-SI-001', 'SO No': 'DEMO-L01', 'Amount (PHP)': 30800, 'Voided': 'true' }],
    Overrides: [{ 'Timestamp': '2026-12-12', 'User': 'Jay Ralph', 'Action': 'createSalesOrder', 'Ref No': 'DEMO-L01', 'Rule': 'unknownCustomer' }],
    Journal: [], Documents: [], ActivityLog: [], SOCostDetails: []
  };
  return { ctx: load(undefined, store), store };
}
const prev = (ctx, kind, who) => call(ctx, 'previewCleanup', Object.assign({ kind }, who || DIR));
const apply = (ctx, kind, refs, who, extra) => call(ctx, 'applyCleanup', Object.assign({ kind, refs: JSON.stringify(refs), reason: 'Cost the receivings at their PO prices' }, who || DIR, extra || {}));

sec('₱0 receivings');
{
  const { ctx, store } = boot();
  const p = prev(ctx, 'zeroCostReceivings', ACC);
  ok('accounting can preview: MR-024 and MR-027, not the migrated one', p.success && p.items.map(i => i.ref).join() === 'MR-024,MR-027', p.items && p.items.map(i => i.ref));
  const snap = p.items.find(i => i.ref === 'MR-027');
  ok('  MR-027 uses the pesos actually paid: 509,538 / 8,150 = 62.52', snap.rate === 62.52 && /actually paid/.test(snap.rateFrom), snap);
  ok('  and says the stock row it adds to', /stock row 4/.test(snap.detail), snap.detail);
  ok('  writes nothing', store.ReceivingItems[0]['Purchase Price/Unit (PHP)'] === 0);
  let r = apply(ctx, 'zeroCostReceivings', ['MR-024'], ACC);
  ok('accounting cannot apply', !r.success, r);
  r = apply(ctx, 'zeroCostReceivings', ['MR-024'], DIR, { reason: 'short' });
  ok('  a reason is required', !r.success && r.needsReason, r);
  r = apply(ctx, 'zeroCostReceivings', ['MR-024', 'MR-027']);
  ok('the director applies both', r.success && r.records === 2, r);
  const ri = store.ReceivingItems;
  ok('  Yale hoists: 7,000 and 22,000 a unit', ri[0]['Purchase Price/Unit (PHP)'] === 7000 && ri[0]['Total Landed Cost'] === 14000 && ri[1]['Total Landed Cost'] === 22000, ri.slice(0, 2));
  ok('  Bahco: 1,630 × 62.52 = 101,907.60 + its charges', ri[2]['Purchase Price/Unit (PHP)'] === 101907.6 && ri[2]['Landed Cost/Unit'] === 126942.18 && ri[2]['Total Landed Cost'] === 634710.9, ri[2]);
  ok('  the stock rows still holding them are costed too', store.Inventory[0]['Total Landed Cost'] === 14000 && store.Inventory[2]['Total Landed Cost'] === 634710.88, store.Inventory.map(s => s['Total Landed Cost']));
  ok('  one Overrides row per receiving, the clean-up number in the reason', store.Overrides.filter(o => o.Action === 'applyCleanup').length === 2 && /CLN-/.test(store.Overrides[1].Reason), store.Overrides);
  const cl = call(ctx, 'getCleanups', DIR).data[0];
  ok('  listed for Undo', cl && cl.kind === 'zeroCostReceivings' && cl.refs.length === 2 && cl.changes > 4, cl);
  store.ReceivingItems[1]['Total Landed Cost'] = 22500;   // someone corrected it since
  r = call(ctx, 'undoCleanup', Object.assign({ cleanupNo: cl.cleanupNo, reason: 'Applied on the wrong day' }, DIR));
  ok('Undo refuses while a record has changed since, and names it', !r.success && /ReceivingItems MR-024/.test(r.message) && ri[0]['Total Landed Cost'] === 14000, r);
  store.ReceivingItems[1]['Total Landed Cost'] = 22000;
  r = call(ctx, 'undoCleanup', Object.assign({ cleanupNo: cl.cleanupNo, reason: 'Applied on the wrong day' }, DIR));
  ok('Undo puts every value back', r.success && ri[0]['Purchase Price/Unit (PHP)'] === 0 && ri[2]['Total Landed Cost'] === 125172.88 && store.Inventory[2]['Total Landed Cost'] === 125172.88, [r, ri[2], store.Inventory[2]]);
  ok('  and the clean-up shows as undone', call(ctx, 'getCleanups', DIR).data[0].undone === cl.changes);
  ok('  the preview offers them again', prev(ctx, 'zeroCostReceivings').items.length === 2);
}

sec('Due dates');
{
  const { ctx, store } = boot();
  const p = prev(ctx, 'blankDueDates');
  ok('Petra INV-202608-020 has no due date: 30 days from 10 Aug is 9 Sep', p.items.length === 1 && /→ 2026-09-09/.test(p.items[0].detail), p.items);
  const r = apply(ctx, 'blankDueDates', ['AR-P'], DIR, { reason: 'Set the missing due date from the terms' });
  ok('applied', r.success && store.ARAging[0]['Due Date'] === '2026-09-09', [r, store.ARAging[0]]);
  ok('  dueDates (the new rule) has nothing to move now', prev(ctx, 'dueDates').items.length === 0);
}

sec('Test records');
{
  const { ctx, store } = boot();
  const p = prev(ctx, 'testRecords');
  const refs = p.items.map(i => i.ref);
  ok('the December set: the order, its invoice, payment and shipment (spelled "demo-l01 ")', ['DEMO-L01', 'DEMO-SI-001', 'COL-202612-004', 'SHM-007'].every(x => refs.includes(x)), refs);
  ok('  the August set and the real order are not in it', !refs.some(x => /DEMO-SO-001|DEMO-INV-001|REAL-1|SHM-R/.test(x)) && p.notes.some(n => /August set/.test(n)), refs);
  const r = apply(ctx, 'testRecords', refs, DIR, { reason: 'Remove the 12 Dec test run from live' });
  ok('applied: the rows are gone', r.success && !store.SalesOrders.some(s => s['SO No'] === 'DEMO-L01') && !store.Shipments.some(s => s['Shipment ID'] === 'SHM-007') &&
     !store.Invoices.some(v => v['INV No'] === 'DEMO-SI-001') && !store.Collections.length && store.SalesOrderItems.length === 1, r);
  ok('  its override row went with the order', !store.Overrides.some(o => o['Ref No'] === 'DEMO-L01' && o.Action === 'createSalesOrder'));
  ok('  the August invoice and the real order stay', store.Invoices.some(v => v['INV No'] === 'DEMO-INV-001') && store.SalesOrders.some(s => s['SO No'] === 'REAL-1'));
  const u = call(ctx, 'undoCleanup', Object.assign({ cleanupNo: r.cleanupNo, reason: 'Put the test run back to compare' }, DIR));
  ok('Undo brings every row back', u.success && store.SalesOrders.some(s => s['SO No'] === 'DEMO-L01') && store.Collections.length === 1 && store.SalesOrderItems.length === 2 &&
     store.Overrides.some(o => o['Ref No'] === 'DEMO-L01' && o.Action === 'createSalesOrder'), u);
}

sec('Stock (preview only)');
{
  const { ctx } = boot();
  const p = prev(ctx, 'stock');
  ok('three items on hand, two costed at ₱0', p.items.length === 3 && p.notes.some(n => /3 items on hand, 2 of them at ₱0/.test(n)) && p.applyable === false, p.notes);
  ok('  apply is refused: correct stock from the count', !apply(ctx, 'stock', ['INV-ROW-2']).success);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
