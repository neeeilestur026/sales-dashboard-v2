/* A432 — Code.gs 12: the older payment request and billing lists carry the last 4 digits of an account.
 *
 * Run:  node tests/flow/bank-mask-codegs.js
 *
 * getPaymentRequests and getBillingRecords returned every payee's whole account number (and getPaymentRequests
 * answered every signed-in login). Now: lists show '•••• 1234'; getBillingDetail (one record; accounting, admin,
 * the director) has the whole number for the payment slip and the cash voucher.
 */
const path = require('path');
const { makeCtx, seedSession } = require(path.join(__dirname, 'gasload-code.js'));

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 400))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const FULL = '0012345678901', MASK = '\u2022\u2022\u2022\u2022 8901';

const HDR = ['Request Date', 'PR Number', 'Requested By', 'Department', 'Purpose', 'Priority', 'Payee Name', 'Payee Type', 'Bank Name',
  'Bank Branch', 'Account Name', 'Account Number', 'Payment Method', 'Currency', 'Amount', 'Due Date', 'Remarks', 'Supporting Docs',
  'Submitted At', 'Drive Link', 'Status', 'Admin Approval', 'Mgmt Approval', 'Attachment Links', 'Billing Status'];
const row = ['2026-12-01', 'PR-T-001', 'Kim', 'Sales', 'Fuel', 'Normal', 'ACME Supply', 'Supplier', 'BDO', 'Makati', 'ACME SUPPLY CORP', FULL,
  'Bank Transfer', 'PHP', 1500, '2026-12-15', '', '', '2026-12-01', '', 'Approved', 'Approved', 'Approved', '', 'Unpaid'];
const store = { PaymentRequests: [HDR, row], Sessions: [['Token', 'Username', 'Full Name', 'Role', 'Created At', 'Expires At']] };
const c = makeCtx(store, { USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: 'server-secret' });
['accounting', 'admin', 'director', 'management', 'sales', 'hr'].forEach(r => seedSession(store, 'T-' + r, r + '1', r, r));
const get = (params) => JSON.parse(c.doGet({ parameter: params }).getContent());

sec('1 · the lists carry the last 4');
{
  ok('getCodeVersion answers 14', get({ action: 'getCodeVersion' }).version === 14);
  const pr = get({ action: 'getPaymentRequests', token: 'T-management' });
  const r = (pr.data || [])[0] || {};
  ok('getPaymentRequests shows •••• 8901', pr.success && r.accountNumber === MASK && r.accountLast4 === '8901', pr);
  ok('  and the whole number is nowhere in it', !JSON.stringify(pr).includes(FULL));
  const bl = get({ action: 'getBillingRecords', token: 'T-accounting' });
  const b = (bl.data || [])[0] || {};
  ok('getBillingRecords shows •••• 8901', bl.success && b.accountNumber === MASK, bl);
  ok('  and the whole number is nowhere in it', !JSON.stringify(bl).includes(FULL));
}

sec('2 · who reads the list at all');
['sales', 'hr'].forEach(role => {
  const r = get({ action: 'getPaymentRequests', token: 'T-' + role });
  ok(role + ' is refused getPaymentRequests (it answered every login before)', r.success === false, r);
});

sec('3 · one record, the whole number, the paying roles');
['accounting', 'admin', 'director'].forEach(role => {
  const r = get({ action: 'getBillingDetail', prNumber: 'PR-T-001', token: 'T-' + role });
  ok(role + ' reads the whole number', r.success && r.data.accountNumber === FULL, r);
});
['management', 'sales'].forEach(role => {
  const r = get({ action: 'getBillingDetail', prNumber: 'PR-T-001', token: 'T-' + role });
  ok(role + ' is refused getBillingDetail', r.success === false && !JSON.stringify(r).includes(FULL), r);
});

console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
