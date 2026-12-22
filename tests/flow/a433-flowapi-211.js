/* A433 (FlowAPI 211, 21 Dec 2026) — the two backend gaps A432 left open.
 *
 *  1. fastJournal: a document's journal lines are found by reading two columns (Source, Source No) and written as ONE
 *     block, not one appendRow each after reading the whole Journal. The Journal that results must be the same, line
 *     for line, as 210's: for a new invoice, for a document posted again (its old lines replaced, wherever they sit),
 *     and next to other documents' lines, which are never touched.
 *  2. clientTaxOffice: a client's VAT type, zero-rating reference, EWT rate, TIN and payment terms are kept as on file
 *     when anyone outside admin, accounting, management and the director saves the client; the contacts still save.
 *
 * Run: node tests/flow/a433-flowapi-211.js
 */
const { load, call } = require('./gasload');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const eq = (l, got, want) => ok(l, JSON.stringify(got) === JSON.stringify(want), { got, want });
const section = (t) => console.log('\n== ' + t + ' ==');

const TOOL = 'HYDRAULIC TORQUE WRENCH';
const OTHER = (no, acct, dr, cr) => ({ 'Entry No': 'JE-COL-' + no, 'Date': '2026-11-02', 'Source': 'COL', 'Source No': no, 'Account Code': acct,
  'Account Name': 'x', 'Debit': dr, 'Credit': cr, 'Currency': 'PHP', 'Memo': 'other document', 'Created At': '2026-11-02' });
function boot(settings, extra) {
  const store = Object.assign({
    Inventory: [{ 'Item No': 'TW-01', 'Description': TOOL, 'Available Balance': 30, 'Purchase Price/Unit': 40000, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 40000, 'Total Landed Cost': 1200000, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
    SalesOrders: [{ 'SO No': 'SO-001', 'Date': '2026-09-01', 'Customer': 'ACME', 'Status': 'Open', 'Total': 500000, 'VAT Type': 'VAT-12' }],
    Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days', 'Default VAT Type': 'VAT-12', 'TIN': '123-456', 'EWT Rate': '2', 'Phone': '0917 000 0000' }],
    Invoices: [], InvoiceItems: [], ARAging: [], Collections: [],
    Journal: [OTHER('C-1', '1000', 500, 0), OTHER('C-1', '1200', 0, 500)], ChartOfAccounts: [],
    FlowSettings: Object.keys(settings || {}).map(k => ({ Key: k, Value: settings[k] }))
  }, extra || {});
  return { ctx: load(undefined, store), store };
}
const strip = (rows) => rows.map(r => ['Entry No', 'Source', 'Source No', 'Account Code', 'Account Name', 'Debit', 'Credit', 'Currency', 'Memo']
  .map(h => String(r[h])).join(' | '));
const invoice = (ctx, qty, why) => call(ctx, 'createInvoice', { customer: 'ACME', soNo: 'SO-001', confirmNoDocs: true, actorRole: 'accounting', actorName: 'Test', overrideReason: why || '',
  items: JSON.stringify([{ itemNo: 'TW-01', itemName: TOOL, qty: qty || 2, price: 60000, itemId: 'ITM-00001' }]) });

section('1 · an old-way invoice: the same journal, fewer calls');
{
  const fast = boot(), slow = boot({ fastJournal: 'off' });
  fast.ctx.__strictRows = true;   // a tab that only ever grew by appendRow: no spare rows
  const a = invoice(fast.ctx), b = invoice(slow.ctx);
  ok('both invoices are raised', a.success === true && b.success === true, [a.message, b.message]);
  eq('the Journal is the same, line for line, with 210 (fastJournal off)', strip(fast.store.Journal), strip(slow.store.Journal));
  ok('  and it has the invoice\'s lines after the other document\'s two', fast.store.Journal.length > 2 && fast.store.Journal[2]['Source No'] === a.invNo &&
     fast.store.Journal.slice(0, 2).every(r => r['Memo'] === 'other document'), strip(fast.store.Journal));
  const fc = fast.ctx.__calls, sc = slow.ctx.__calls;
  eq('fast: no journal line is written one by one', fc['Journal.appendRow'] || 0, 0);
  ok('  one block write per document posted (210 wrote ' + (sc['Journal.appendRow'] || 0) + ' rows one at a time)',
     (fc['Journal.setValues'] || 0) >= 1 && (fc['Journal.setValues'] || 0) < (sc['Journal.appendRow'] || 0), { fast: fc, slow: sc });
  eq('  room was made first on a tab with no spare rows', fc['Journal.insertRowsAfter'], 1);
  const c = invoice(fast.ctx, 1, 'Balance of the order, billed after the first delivery');
  ok('a second invoice uses the spare rows (no second insert)', c.success === true && fast.ctx.__calls['Journal.insertRowsAfter'] === 1, [c.message, fast.ctx.__calls['Journal.insertRowsAfter']]);
  ok('every journal line has the full width', fast.store.Journal.every(r => r.__arity === undefined || r.__arity === 11));
  const dr = fast.store.Journal.reduce((s, r) => s + Number(r['Debit'] || 0), 0), cr = fast.store.Journal.reduce((s, r) => s + Number(r['Credit'] || 0), 0);
  ok('the journal still balances', Math.abs(dr - cr) < 0.005, { dr, cr });
}

section('2 · a document posted again: its old lines go, wherever they sit; nothing else moves');
{
  const seed = () => ({ Journal: [
    OTHER('C-1', '1000', 500, 0),
    { 'Entry No': 'JE-INV-77', 'Date': '2026-10-01', 'Source': 'INV', 'Source No': 77, 'Account Code': '1200', 'Account Name': 'AR', 'Debit': 100, 'Credit': 0, 'Currency': 'PHP', 'Memo': 'old', 'Created At': 'x' },
    { 'Entry No': 'JE-INV-77', 'Date': '2026-10-01', 'Source': 'INV', 'Source No': 77, 'Account Code': '4000', 'Account Name': 'Sales', 'Debit': 0, 'Credit': 100, 'Currency': 'PHP', 'Memo': 'old', 'Created At': 'x' },
    OTHER('C-1', '1200', 0, 500),
    { 'Entry No': 'JE-INV-77', 'Date': '2026-10-01', 'Source': 'INV', 'Source No': '77', 'Account Code': '5000', 'Account Name': 'COGS', 'Debit': 40, 'Credit': 0, 'Currency': 'PHP', 'Memo': 'old', 'Created At': 'x' },
    { 'Entry No': 'JE-INV-770', 'Date': '2026-10-01', 'Source': 'INV', 'Source No': 770, 'Account Code': '1200', 'Account Name': 'AR', 'Debit': 9, 'Credit': 0, 'Currency': 'PHP', 'Memo': 'another invoice', 'Created At': 'x' },
    { 'Entry No': 'JE-COL-77', 'Date': '2026-10-01', 'Source': 'COL', 'Source No': 77, 'Account Code': '1000', 'Account Name': 'Cash', 'Debit': 7, 'Credit': 0, 'Currency': 'PHP', 'Memo': 'same number, other source', 'Created At': 'x' }
  ] });
  const lines = [{ account: '1200', debit: 112, memo: 'new' }, { account: '4000', credit: 100, memo: 'new' }, { account: '2200', credit: 12, memo: 'new' }, { account: '5000', debit: 0, credit: 0 }];
  const runs = {};
  ['on', 'off'].forEach(sw => {
    const { ctx, store } = boot({ fastJournal: sw }, seed());
    ctx._FAST_JE = null;
    ctx._postJournal('INV', '77', '2026-12-01', 'PHP', lines);
    runs[sw] = { rows: strip(store.Journal), calls: ctx.__calls };
  });
  eq('the Journal is the same as 210 after posting INV 77 again', runs.on.rows, runs.off.rows);
  ok('  its three old lines are gone (two together, one further down)', !runs.on.rows.some(r => / \| old$/.test(r)), runs.on.rows);
  ok('  the other documents are untouched: COL C-1, INV 770, and COL 77 (same number, other source)',
     runs.on.rows.filter(r => /other document|another invoice|same number, other source/.test(r)).length === 4, runs.on.rows);
  ok('  the new lines are there, the zero line skipped', runs.on.rows.filter(r => / \| new$/.test(r)).length === 3, runs.on.rows);
  ok('  the two lines side by side went in one delete', runs.on.calls['Journal.deleteRows'] === 1 && runs.on.calls['Journal.deleteRow'] === 1, runs.on.calls);
  ok('  and the Journal was read as two columns, not the whole tab', (runs.on.calls['Journal.getValues'] || 0) === 1, runs.on.calls);
}

section('3 · removing a document\'s lines on its own (a void)');
{
  const { ctx, store } = boot();
  ctx._FAST_JE = null;
  ctx._postJournal('INV', 'V-1', '2026-12-01', 'PHP', [{ account: '1200', debit: 50 }, { account: '4000', credit: 50 }]);
  ctx._removeJournal('INV', 'V-1');
  eq('only the other document\'s lines remain', strip(store.Journal).length, 2);
  ctx._postJournal('INV', 'E-1', '2026-12-01', 'PHP', []);
  eq('no lines to post: nothing is written', strip(store.Journal).length, 2);
}

section('4 · client tax fields and terms (clientTaxOffice)');
{
  const save = (ctx, role, extra) => call(ctx, 'saveClient', Object.assign({ customer: 'ACME', actorRole: role, actorName: 'T' }, extra));
  const row = (store) => store.Clients[0];
  {
    const { ctx, store } = boot();
    const r = save(ctx, 'sales', { phone: '0918 111 2222', address: 'Makati', paymentTerms: '90 days', vatType: 'VAT-EX', tin: '999', ewtRate: '1' });
    ok('sales: the save goes through (contacts are theirs to fill)', r.success === true, r);
    eq('  the phone and address change', [row(store)['Phone'], row(store)['Address']], ['0918 111 2222', 'Makati']);
    eq('  VAT type, TIN, EWT and payment terms stay as on file', [row(store)['Default VAT Type'], row(store)['TIN'], String(row(store)['EWT Rate']), row(store)['Payment Terms']],
       ['VAT-12', '123-456', '2', '30 days']);
    eq('  and the answer says which were kept', r.kept, ['VAT type', 'EWT rate', 'TIN', 'payment terms']);
  }
  {
    const { ctx, store } = boot();
    const r = save(ctx, 'sales', { address: 'Pasig', contactPerson: 'Ana', paymentTerms: '30 days', notes: '' });
    ok('sales, the way the pricing request sends it (terms carried over): saved, nothing reported kept', r.success === true && r.kept === undefined, r);
    eq('  terms unchanged', row(store)['Payment Terms'], '30 days');
  }
  {
    const { ctx, store } = boot();
    const r = save(ctx, 'sales', { address: 'Pasig' });
    ok('sales, sending no terms at all: the terms are KEPT (210 blanked them)', r.success === true && row(store)['Payment Terms'] === '30 days', [r, row(store)]);
  }
  {
    const { ctx, store } = boot();
    const r = save(ctx, 'sales', { customer: 'NEWCO', phone: '1', vatType: 'VAT-12', paymentTerms: '60 days' });
    const nc = store.Clients.find(c => c['Customer'] === 'NEWCO');
    ok('sales adding a new client: added, with no tax fields or terms of its own', r.success === true && nc && nc['Default VAT Type'] === '' && nc['Payment Terms'] === '', [r, nc]);
  }
  ['hr', 'leadgen', 'marketing', 'warehouse', ''].forEach(role => {
    const { ctx, store } = boot();
    save(ctx, role, { paymentTerms: 'COD', tin: '000' });
    ok('  ' + (role || 'no role') + ': terms and TIN kept', row(store)['Payment Terms'] === '30 days' && row(store)['TIN'] === '123-456', row(store));
  });
  {
    const { ctx, store } = boot();
    const r = save(ctx, 'accounting', { paymentTerms: '60 days', vatType: 'VAT-0', zeroRatingRef: 'PEZA-1', tin: '777', ewtRate: '1' });
    ok('accounting changes them all, as before', r.success === true && r.kept === undefined, r);
    eq('  saved', [row(store)['Payment Terms'], row(store)['Default VAT Type'], row(store)['Zero Rating Ref'], row(store)['TIN']], ['60 days', 'VAT-0', 'PEZA-1', '777']);
  }
  {
    const on = boot(), off = boot({ clientTaxOffice: 'off' });
    const a = save(on.ctx, 'management', { paymentTerms: '45 days', vatType: 'VAT-EX' }), b = save(off.ctx, 'management', { paymentTerms: '45 days', vatType: 'VAT-EX' });
    eq('management: exactly as 210 either way (A331 still decides its tax changes)', [a.success, a.message, on.store.Clients[0]['Default VAT Type']], [b.success, b.message, off.store.Clients[0]['Default VAT Type']]);
    const c = save(on.ctx, 'management', { paymentTerms: '45 days' });
    ok('  and management may still set terms', c.success === true && on.store.Clients[0]['Payment Terms'] === '45 days', [c, on.store.Clients[0]]);
  }
  {
    const { ctx, store } = boot({ clientTaxOffice: 'off' });
    const r = save(ctx, 'sales', { phone: '1', paymentTerms: '90 days' });
    ok('switch off: as 210 (sales\' terms are saved)', r.success === true && row(store)['Payment Terms'] === '90 days', [r, row(store)]);
  }
}

section('5 · version and switches');
{
  const { ctx } = boot();
  eq('FLOW_VERSION', ctx.FLOW_VERSION, 214);   // A434 moved it on
  const d = call(ctx, 'getFlowSettings', {}).defaults || {};
  eq('both switches default on', [d.clientTaxOffice, d.fastJournal], ['on', 'on']);
}

console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
