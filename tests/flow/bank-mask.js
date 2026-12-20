/* A432 — bank account numbers: the last 4 in every list, the whole number only for the paying roles (FlowAPI 210).
 *
 * Run:  node tests/flow/bank-mask.js
 *
 * The review of 20 Dec 2026: getPaymentRequests and getSuppliers handed every payee's whole account number to every
 * page (and the page kept it in session storage). Now: '•••• 1234' in lists; getBankDetails (secured) for accounting,
 * admin and the director; a form that sends the masked value back keeps the number on file.
 */
const { load, call } = require('./gasload');
const path = require('path');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 400))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const who = (role, name, user) => ({ actorRole: role, actorName: name, actorUsername: user });
const ACC = who('accounting', 'Acct One', 'acct'), ADM = who('admin', 'Admin One', 'admin'), NEIL = who('director', 'Neil Estur', 'neil');
const MGMT = who('management', 'Larry Estur', 'mgmt'), SALES = who('sales', 'Kim', 'sales1');
const FULL = '0012345678901', MASK = '\u2022\u2022\u2022\u2022 8901';
const rowOf = (store, sheet, key, val) => (store[sheet] || []).find(x => String(x[key]) === String(val)) || null;   // rows are {header: value}

const store = {}, c = load(GS, store);
sec('1 · the supplier list shows the last 4');
{
  const s = call(c, 'saveSupplier', Object.assign({ supplier: 'ACME Supply', bankName: 'BDO', accountName: 'ACME SUPPLY CORP', accountNumber: FULL, paymentMethod: 'Bank Transfer' }, ADM));
  ok('a supplier is saved with the whole number', s.success && rowOf(store, 'Suppliers', 'Supplier', 'ACME Supply')['Account Number'] === FULL, s);
  const l = call(c, 'getSuppliers', ACC).data.find(x => x.supplier === 'ACME Supply');
  ok('getSuppliers shows •••• 8901', l.accountNumber === MASK && l.accountLast4 === '8901', l);
  ok('  and the whole number is nowhere in the answer', !JSON.stringify(call(c, 'getSuppliers', ACC)).includes(FULL));
  const back = call(c, 'saveSupplier', Object.assign({ supplier: 'ACME Supply', bankName: 'BDO Unibank', accountName: 'ACME SUPPLY CORP', accountNumber: MASK }, ADM));
  ok('saving the form with the masked value keeps the number', back.success && rowOf(store, 'Suppliers', 'Supplier', 'ACME Supply')['Account Number'] === FULL
     && rowOf(store, 'Suppliers', 'Supplier', 'ACME Supply')['Bank Name'] === 'BDO Unibank', back);
  const wrong = call(c, 'saveSupplier', Object.assign({ supplier: 'ACME Supply', accountNumber: '\u2022\u2022\u2022\u2022 1111' }, ADM));
  ok('a masked value whose last 4 differ is refused', !wrong.success && /full account number/.test(wrong.message), wrong);
  const newMasked = call(c, 'saveSupplier', Object.assign({ supplier: 'New Co', accountNumber: MASK }, ADM));
  ok('a new supplier cannot be saved with a masked number', !newMasked.success, newMasked);
  const changed = call(c, 'saveSupplier', Object.assign({ supplier: 'ACME Supply', accountNumber: '998877665544' }, ADM));
  ok('typing a new whole number still changes it', changed.success && rowOf(store, 'Suppliers', 'Supplier', 'ACME Supply')['Account Number'] === '998877665544', changed);
  call(c, 'saveSupplier', Object.assign({ supplier: 'ACME Supply', bankName: 'BDO', accountName: 'ACME SUPPLY CORP', accountNumber: FULL }, ADM));
}

let prNo = '';
sec('2 · a payment request pre-filled from the supplier list keeps the whole number');
{
  const r = call(c, 'createPaymentRequest', Object.assign({ type: 'Other', payee: 'ACME Supply', amount: 1500, purpose: 'Test', bankName: 'BDO',
    accountName: 'ACME SUPPLY CORP', accountNumber: MASK, paymentMethod: 'Bank Transfer', clientRef: 'bm-1' }, ADM));
  prNo = r.prNo;
  ok('created', r.success, r);
  ok('  the sheet holds the whole number, not the mask', rowOf(store, 'PaymentRequests', 'PR No', prNo)['Account Number'] === FULL);
  const bad = call(c, 'createPaymentRequest', Object.assign({ type: 'Other', payee: 'Unknown Payee', amount: 100, purpose: 'x', accountNumber: MASK, clientRef: 'bm-2' }, ADM));
  ok('a masked number with no supplier behind it is refused', !bad.success && /full account number/.test(bad.message), bad);
  const l = call(c, 'getPaymentRequests', ACC).data.find(x => x.prNo === prNo);
  ok('getPaymentRequests shows •••• 8901', l.accountNumber === MASK && l.accountLast4 === '8901', l);
  ok('  and the whole number is nowhere in the list', !JSON.stringify(call(c, 'getPaymentRequests', ACC)).includes(FULL));
}

sec('3 · editing with the masked value leaves the number alone');
{
  const u = call(c, 'updatePaymentRequest', Object.assign({ prNo, payee: 'ACME Supply', amount: 1600, accountNumber: MASK, remarks: 'edited' }, ADM));
  ok('saved', u.success, u);
  ok('  the number on file is unchanged', rowOf(store, 'PaymentRequests', 'PR No', prNo)['Account Number'] === FULL);
  const w = call(c, 'updatePaymentRequest', Object.assign({ prNo, accountNumber: '\u2022\u2022\u2022\u2022 0000' }, ADM));
  ok('a mismatched mask is refused', !w.success, w);
  ok('  and changes nothing', rowOf(store, 'PaymentRequests', 'PR No', prNo)['Account Number'] === FULL);
}

sec('4 · getBankDetails: the paying roles only');
{
  [ACC, ADM, NEIL].forEach(a => {
    const r = call(c, 'getBankDetails', Object.assign({ prNo }, a));
    ok(a.actorRole + ' reads the whole number of ' + prNo, r.success && r.accountNumber === FULL, r);
  });
  ok('accounting reads a supplier\'s whole number', call(c, 'getBankDetails', Object.assign({ supplier: 'acme supply' }, ACC)).accountNumber === FULL);
  [MGMT, SALES].forEach(a => {
    const r = call(c, 'getBankDetails', Object.assign({ prNo }, a));
    ok(a.actorRole + ' is refused', !r.success && r.refused && !JSON.stringify(r).includes(FULL), r);
  });
  const ns = JSON.parse(c._dispatch(Object.assign({ action: 'getBankDetails', prNo }, ACC)).getContent());
  ok('without the portal\'s secret it is refused', !ns.success && !JSON.stringify(ns).includes(FULL), ns);
}

console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
