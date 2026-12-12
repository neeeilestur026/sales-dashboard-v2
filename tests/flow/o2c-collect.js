/* A426 G — collections: one payment over several invoices, customer advances, days late.
 *
 * Run:  node tests/flow/o2c-collect.js
 *
 * Pinned here (Neil's brief, part G, 12 Dec 2026):
 *   G1. One cheque, deposit or official receipt applied to several invoices of one customer in one entry:
 *       every line checked first, the reasons asked once, then one collection per invoice, grouped.
 *   G2. A customer advance (down payment before any invoice) sits in 2100 Customer deposits and is later
 *       applied to an invoice; the applied part never touches the bank line of the journal. Voiding the
 *       application gives the advance its money back.
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));
let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const SALES = { actorRole: 'sales', actorName: 'Kim Sales' };

function boot(settings) {
  const inv = (no, so, amt, date) => ({ 'INV No': no, 'SO No': so, 'Date': date || '2026-11-10', 'Customer': 'ACME', 'Total Sales': amt / 1.12, 'Voided': '', 'VAT Rate': 12, 'VAT': amt - amt / 1.12 });
  const ar = (no, inv, so, amt) => ({ 'AR No': no, 'INV No': inv, 'SO No': so, 'Customer': 'ACME', 'Amount (PHP)': amt, 'Collected (PHP)': 0, 'Status': 'Unpaid', 'Due Date': '2026-12-10' });
  const store = {
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }, { 'Customer': 'BETA', 'Payment Terms': '30 days' }],
    SalesOrders: [{ 'SO No': 'SO-1', 'Date': '2026-11-01', 'Customer': 'ACME', 'Total': 3000, 'Status': 'Open' }],
    Invoices: [inv('INV-1', 'SO-1', 1120), inv('INV-2', 'SO-1', 2240), inv('INV-B', '', 1120)],
    ARAging: [ar('AR-1', 'INV-1', 'SO-1', 1120), ar('AR-2', 'INV-2', 'SO-1', 2240), Object.assign(ar('AR-B', 'INV-B', '', 1120), { Customer: 'BETA' })],
    Collections: [], Journal: [], ActivityLog: [], Documents: [], Overrides: []
  };
  return { ctx: load(undefined, store), store };
}
const net = (store, src, acct) => store.Journal.filter(j => j.Source === src && String(j['Account Code']) === acct)
  .reduce((s, j) => s + (Number(j.Debit) || 0) - (Number(j.Credit) || 0), 0);

sec('G1 · one payment, several invoices');
{
  const { ctx, store } = boot();
  const lines = (a) => JSON.stringify(a);
  const pay = (ls, extra) => call(ctx, 'recordCollectionBatch', Object.assign({ date: '2026-11-25', method: 'Cheque', ref: 'BDO 004411', confirmNoDocs: true, lines: lines(ls) }, ACC, extra || {}));
  ok('sales cannot record it', !call(ctx, 'recordCollectionBatch', Object.assign({ lines: lines([{ arNo: 'AR-1', received: 100 }]), method: 'Cash' }, SALES)).success);
  let r = pay([{ arNo: 'AR-1', received: 1110, ewt: 10 }, { arNo: 'AR-B', received: 100 }]);
  ok('two customers in one payment are refused', !r.success && /one customer/.test(r.message), r);
  r = pay([{ arNo: 'AR-1', received: 1110, ewt: 10 }, { arNo: 'AR-2', received: 3000 }]);
  ok('an over-collection on one line asks once, before anything is written', !r.success && /overCollect/.test(r.needsReason || '') && !store.Collections.length, r);
  r = pay([{ arNo: 'AR-1', received: 1110, ewt: 10 }, { arNo: 'AR-2', received: 2220, ewt: 20 }]);
  ok('one cheque pays both invoices', r.success && r.collectionNos.length === 2, r);
  ok('  both receivables are paid', store.ARAging[0].Status === 'Paid' && store.ARAging[1].Status === 'Paid', store.ARAging.map(a => a.Status));
  ok('  CollectionBatches groups the two under one number', store.CollectionBatches.length === 2 && store.CollectionBatches[0]['Batch No'] === store.CollectionBatches[1]['Batch No'], store.CollectionBatches);
  ok('  each collection carries the cheque reference', store.Collections.every(c => c['Reference No'] === 'BDO 004411'), store.Collections.map(c => c['Reference No']));
  r = pay([{ arNo: 'AR-1', received: 5 }]);
  ok('  a paid invoice is refused', !r.success && /fully collected/.test(r.message), r);
  const early = boot();
  r = call(early.ctx, 'recordCollectionBatch', Object.assign({ date: '2026-11-05', method: 'Cheque', ref: 'X 9', confirmNoDocs: true, lines: lines([{ arNo: 'AR-1', received: 1110, ewt: 10 }, { arNo: 'AR-2', received: 2220, ewt: 20 }]) }, ACC));
  ok('a payment dated before both invoices: one reason per invoice, in one ask', !r.success && (r.problems || []).filter(x => x.rule === 'dateBeforeInvoice').length === 2, r);
}

sec('G2 · customer advances');
{
  const { ctx, store } = boot();
  let r = call(ctx, 'recordCustomerAdvance', Object.assign({ customer: 'ACME', soNo: 'SO-1', amount: 1500, date: '2026-11-03', method: 'Bank Transfer', ref: 'BPI 7781', depositedTo: 'BPI current' }, ACC));
  ok('a 1,500 down payment from ACME on SO-1 is recorded before any invoice', r.success, r);
  const adv = r.advNo;
  ok('  as Cash in / Customer deposits (2100) out', net(store, 'CUSTADV', '1010') === 1500 && net(store, 'CUSTADV', '2100') === -1500, store.Journal);
  ok('  an advance on another customer\'s order is refused', !call(ctx, 'recordCustomerAdvance', Object.assign({ customer: 'BETA', soNo: 'SO-1', amount: 10 }, ACC)).success);
  r = call(ctx, 'applyCustomerAdvance', Object.assign({ advNo: adv, arNo: 'AR-B' }, ACC));
  ok('it cannot pay another customer\'s invoice', !r.success, r);
  r = call(ctx, 'applyCustomerAdvance', Object.assign({ advNo: adv, arNo: 'AR-1' }, ACC));
  ok('applied to INV-1 (1,120 of the 1,500)', r.success && r.applied === 1120 && store.ARAging[0].Status === 'Paid', r);
  ok('  the receivable is settled from 2100, not the bank', net(store, 'ARCOLL', '2100') === 1120 && net(store, 'ARCOLL', '1010') === 0, store.Journal.filter(j => j.Source === 'ARCOLL'));
  let v = call(ctx, 'getCustomerAdvances', { customer: 'ACME' }).data[0];
  ok('  380 is left on the advance, Partly applied', v.remaining === 380 && v.status === 'Partly applied' && v.applications.length === 1, v);
  r = call(ctx, 'applyCustomerAdvance', Object.assign({ advNo: adv, arNo: 'AR-2', amount: 500 }, ACC));
  ok('  more than is left is refused', !r.success && /380/.test(r.message), r);
  r = call(ctx, 'applyCustomerAdvance', Object.assign({ advNo: adv, arNo: 'AR-2' }, ACC));
  ok('  the rest goes to INV-2', r.success && r.applied === 380, r);
  r = call(ctx, 'voidCustomerAdvance', Object.assign({ advNo: adv, reason: 'Entered against the wrong client' }, ACC));
  ok('an applied advance cannot be voided', !r.success && /Void those first/.test(r.message), r);
  const colNo = store.Collections[0]['Collection No'];
  r = call(ctx, 'voidCollection', Object.assign({ collectionNo: colNo, reason: 'Applied to the wrong invoice' }, ACC));
  v = call(ctx, 'getCustomerAdvances', {}).data[0];
  ok('voiding the application gives the advance its 1,120 back', r.success && v.remaining === 1120 && store.ARAging[0].Status === 'Unpaid', [r, v.remaining]);
  ok('with o2c off advances are not there', !call(boot([]).ctx, 'recordCustomerAdvance', Object.assign({ customer: 'ACME', amount: 10 }, ACC)).success);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
