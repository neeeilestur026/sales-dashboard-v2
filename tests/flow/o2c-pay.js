/* A426 F — approvals and payments.
 *
 * Run:  node tests/flow/o2c-pay.js
 *
 * Pinned here (Neil's brief, part F, and answer 8, 12 Dec 2026):
 *   F2. "outside…" (a payment typed on AP Aging) is the director's or admin's only, while o2c is on.
 *   F3. A local cash purchase the director paid himself is one entry: it becomes a payment request on the
 *       PO, approved by him and marked paid at once, with the supplier receipt as its proof — so it lands
 *       in the payment register (request Paid, AP paid, payment journal). No third list.
 *   F4. The 50% DP / Balance / Full buttons on a foreign PO work in the PO's currency (they filled pesos).
 *   F5. One wording of the approval order: Admin → Management → Director.
 */
const fs = require('fs');
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));
const ROOT = path.resolve(__dirname, '../..');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const DIR = { actorRole: 'director', actorName: 'Neil Estur' };

function boot(settings) {
  const store = {
    FlowSettings: settings === undefined ? [{ Key: 'o2c', Value: 'on' }] : settings,
    SalesOrders: [{ 'SO No': 'SO-A', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'Supplier Type': 'Local' }],
    PurchaseOrders: [{ 'PO No': 'PO-C', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'Hardware Depot', 'Currency': 'PHP', 'Total Purchase (FC)': 2500, 'Status': 'Approved', 'Exchange Rate': 1 }],
    PurchaseOrderItems: [], APAging: [{ 'AP No': 'AP-C', 'PO No': 'PO-C', 'Supplier': 'Hardware Depot', 'Currency': 'PHP', 'Amount (FC)': 2500, 'Amount (PHP)': 2500, 'Status': 'Unpaid', 'Paid (PHP)': 0, 'Notes': '' }],
    PaymentRequests: [], Documents: [{ 'Doc ID': 'DOC-R1', 'Module': 'Purchase Order', 'Ref No': 'PO-C', 'Doc Type': 'supplier sales invoice', 'File Name': 'receipt.jpg', 'Drive Link': 'https://drive/x', 'File ID': 'f1' },
                                   { 'Doc ID': 'DOC-OTHER', 'Module': 'Purchase Order', 'Ref No': 'PO-Z', 'Doc Type': 'supplier sales invoice', 'File Name': 'z.jpg' },
                                   { 'Doc ID': 'DOC-GEN', 'Module': 'Purchase Order', 'Ref No': 'PO-C', 'Doc Type': 'Generated PDF', 'File Name': 'po.pdf' }],
    Suppliers: [{ 'Supplier': 'Hardware Depot' }], Journal: [], ActivityLog: [], Overrides: [], OrderMode: [], SOCostDetails: []
  };
  return { ctx: load(undefined, store), store };
}
const cash = (ctx, extra) => call(ctx, 'recordCashPurchase', Object.assign({ poNo: 'PO-C', amount: 2500, date: '2026-11-05', method: 'GCash', paidBy: 'Neil Estur',
  ref: '0917-REF-123', receiptDocId: 'DOC-R1' }, DIR, extra || {}));

sec('F3 · a cash purchase the director paid himself');
{
  const { ctx, store } = boot();
  ok('accounting cannot record it', !cash(ctx, ACC).success);
  ok('  no receipt, no entry', !cash(ctx, { receiptDocId: '' }).success);
  ok('  another PO\'s receipt is refused', !cash(ctx, { receiptDocId: 'DOC-OTHER' }).success);
  ok('  the PO\'s own generated PDF is not a receipt', !cash(ctx, { receiptDocId: 'DOC-GEN' }).success);
  ok('  a USD PO is not a cash purchase', !(() => { store.PurchaseOrders[0].Currency = 'USD'; const r = cash(ctx); store.PurchaseOrders[0].Currency = 'PHP'; return r.success; })());
  ok('  "Paypal" is not one of the three methods', !cash(ctx, { method: 'Paypal' }).success);
  let r = cash(ctx, { amount: 3000 });
  ok('  more than is owed asks first', !r.success && r.needsConfirm === 'overPay', r);
  r = cash(ctx);
  ok('one entry records it', r.success, r);
  const pr = store.PaymentRequests[0];
  ok('  as a payment request on PO-C, Paid, approved by the director, paid by him by GCash', pr && pr.Status === 'Paid' && pr['Dir Approved By'] === 'Neil Estur' &&
     pr['Paid By'] === 'Neil Estur' && pr['Payment Method'] === 'Online' && /GCash/.test(pr['Payment Ref']), pr);
  ok('  the receipt is its proof of payment', store.Documents.some(d => d.Module === 'Payment Request' && d['Ref No'] === pr['PR No'] && d['Doc Type'] === 'proof of payment' && d['Drive Link'] === 'https://drive/x'));
  ok('  the payable is paid', Number(store.APAging[0]['Paid (PHP)']) === 2500 && store.APAging[0].Status === 'Paid', store.APAging[0]);
  ok('  and the payment journal posted (so the payment register reconciles it)', store.Journal.some(j => /APPAY/.test(j.Source || j['Source'] || '')), store.Journal.map(j => j.Source));
  r = cash(ctx, { clientRef: 'x' });
  ok('  a second one on the same PO is refused (one request per PO)', !r.success, r);
  ok('with o2c off it is not there', !cash(boot([]).ctx).success);
}

sec('F2 · payments made outside the system');
{
  const { ctx, store } = boot();
  const out = (who) => call(ctx, 'updateAPAging', Object.assign({ rowIndex: 2, apNo: 'AP-C', paidPHP: 1000, externalPayment: true, externalPaymentReason: 'Paid in cash at the counter' }, who));
  let r = out(ACC);
  ok('accounting cannot record one while o2c is on', !r.success && /director or admin/.test(r.message), r);
  r = out(ADM);
  ok('  admin can, and the reason is stamped', r.success && /Paid in cash at the counter/.test(store.APAging[0].Notes), [r, store.APAging[0].Notes]);
  const off = boot([]);
  r = call(off.ctx, 'updateAPAging', Object.assign({ rowIndex: 2, apNo: 'AP-C', paidPHP: 1000, externalPayment: true, externalPaymentReason: 'Paid in cash at the counter' }, ACC));
  ok('  with o2c off accounting still can (as 204)', r.success, r);
}

sec('F4 · the portion buttons on a foreign PO');
{
  const src = fs.readFileSync(path.join(ROOT, 'dashboard/js/flow-payment-requests.js'), 'utf8');
  const lift = (name) => { const i = src.indexOf('function ' + name + '('); const s = src.indexOf('{', i); let d = 0;
    for (let k = s; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } } };
  const env = {};
  const fn = new Function('flowNum', [
    'let prPOs = [{ poNo: "PO-U", currency: "USD", total: 1000, totalPHP: 56000 }, { poNo: "PO-P", currency: "PHP", total: 2500 }];',
    'let prAP = { "PO-U": 56000, "PO-P": 2500 }, prAPPaid = { "PO-U": 28250, "PO-P": 0 }, prPaidFC = { "PO-U": 500 };',
    'let prOpenReqRows = [];', 'const prRound2 = v => Math.round(v * 100) / 100;',
    lift('prPOCurrency'), lift('prRemaining'), lift('prPortionAmount'),
    'return { prPortionAmount, prRemaining };'].join('\n'));
  const api = fn(v => parseFloat(v) || 0);
  ok('50% DP of a USD 1,000 PO is USD 500 (it was ₱28,000)', api.prPortionAmount('PO-U', '50% DP') === 500);
  ok('  Balance after USD 500 paid is USD 500 (it was ₱27,750)', api.prPortionAmount('PO-U', 'Balance') === 500);
  ok('  Full is USD 1,000', api.prPortionAmount('PO-U', 'Full') === 1000 && api.prRemaining('PO-U').currency === 'USD');
  ok('a peso PO is unchanged: 50% DP ₱1,250', api.prPortionAmount('PO-P', '50% DP') === 1250 && api.prRemaining('PO-P').currency === 'PHP');
}

sec('F4b · the server records the portion in the PO\'s currency');
{
  const { ctx, store } = boot();
  store.SalesOrders[0]['Supplier Type'] = 'International';
  store.PurchaseOrders.push({ 'PO No': 'PO-U', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'RAD', 'Currency': 'USD', 'Total Purchase (FC)': 6840, 'Status': 'Approved', 'Exchange Rate': 58.2 });
  store.APAging.push({ 'AP No': 'AP-U', 'PO No': 'PO-U', 'Supplier': 'RAD', 'Currency': 'USD', 'Amount (FC)': 6840, 'Amount (PHP)': 398088, 'Status': 'Unpaid', 'Paid (PHP)': 0, 'Notes': '' });
  const pr = (amount, portion) => call(ctx, 'createPaymentRequest', Object.assign({ type: 'PO', poNo: 'PO-U', payee: 'RAD', amount, currency: 'USD',
    paymentPortion: portion, paymentMethod: 'Telegraphic Transfer', purpose: 'Supplier payment' }, ADM));
  let r = pr(6840, 'Full');
  const row = () => store.PaymentRequests[store.PaymentRequests.length - 1];
  ok('a full USD 6,840 request on a USD 6,840 PO is saved as Full (it was Custom: compared with ₱398,088)', r.success && row()['Payment Portion'] === 'Full', [r, row() && row()['Payment Portion']]);
  store.PaymentRequests.length = 0;
  r = pr(3420, '50% DP');
  ok('  half of it as 50% DP', r.success && row()['Payment Portion'] === '50% DP', [r, row() && row()['Payment Portion']]);
  store.PaymentRequests.length = 0;
  r = pr(3000, 'Full');
  ok('  an amount that is not the full balance is still Custom', r.success && row()['Payment Portion'] === 'Custom', [r, row() && row()['Payment Portion']]);
  store.PaymentRequests.length = 0;
  r = call(ctx, 'createPaymentRequest', Object.assign({ type: 'PO', poNo: 'PO-C', payee: 'Hardware Depot', amount: 2500, currency: 'PHP', paymentPortion: 'Full', paymentMethod: 'Bank Transfer', purpose: 'x' }, ADM));
  ok('  a peso PO is unchanged: Full', r.success && row()['Payment Portion'] === 'Full', [r, row() && row()['Payment Portion']]);
}

sec('F5 · one wording of the approval order');
{
  const files = ['dashboard/flow-payment-requests.html', 'dashboard/js/flow-guide.js', 'dashboard/js/flow-payment-requests.js', 'dashboard/flow-other-payables.html'];
  const stale = files.filter(f => /Director → Management/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  ok('no page says "Director → Management" for a payment request', !stale.length, stale);
  ok('  the FlowAPI banner says Admin → Management → Director', /PAYMENT REQUESTS  \(both types, A156 \+ A426 F5 one wording: Admin → Management → Director/.test(fs.readFileSync(path.join(ROOT, 'apps-script/FlowAPI.gs'), 'utf8')));
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
process.exit(FAIL ? 1 : 0);
