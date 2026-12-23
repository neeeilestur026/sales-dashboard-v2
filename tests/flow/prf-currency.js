/* A421 — A PAYMENT REQUEST SHOWS IN ITS OWN CURRENCY.
 *
 * Neil, 9 Dec 2026: "PRF-2026-124 should be in USD, not in peso". The request is owed USD 5,776.16 to Hydraulic
 * Technologies (A222 raises a foreign request in the supplier's currency), but the Payment requests list, the
 * director's approvals and management's approvals printed every amount with ₱ — so it read ₱5,776.16. Now each
 * shows in its own currency with the peso estimate under it, and the totals add PESOS (the estimate for a
 * foreign request, or what the bank settled once paid: debited less the bank charge, as markPaymentRequestPaid
 * books it), never dollars and pesos together.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const API = read('dashboard/js/flow-api.js'), PRJ = read('dashboard/js/flow-payment-requests.js');
const DA = read('dashboard/js/director-approvals.js'), MF = read('dashboard/js/management-flow.js');
const CSS = read('dashboard/css/flow.css');

let fail = 0, n = 0;
const eq = (l, g, w) => { n++; const o = JSON.stringify(g) === JSON.stringify(w);
  if (!o) { fail++; console.log('  FAIL', l, '\n     got ', JSON.stringify(g), '\n     want', JSON.stringify(w)); }
  else console.log('  ok  ', l, '=', JSON.stringify(g)); };
const ok = (l, cond, x) => { n++; if (!cond) { fail++; console.log('  FAIL', l, x === undefined ? '' : JSON.stringify(x)); } else console.log('  ok  ', l); };

function lift(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  const s = src.indexOf('{', i);
  let d = 0;
  for (let k = s; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const c = {}; vm.createContext(c);
[lift(API, 'flowNum'), lift(API, 'flowMoney'), lift(API, 'flowPrAmountCur'), 'function flowEsc(s) { return String(s); }', lift(PRJ, 'prCurOf'), lift(PRJ, 'prPhpValue'), lift(PRJ, 'prAmountCell')]
  .forEach(s => vm.runInContext(s, c));
const line = (no) => (DA.split('\n').find(l => l.indexOf('function ' + no + '(') === 0) || '');
vm.runInContext(line('_dam'), c); vm.runInContext(read('dashboard/js/director-day-model.js'), c);
['_mfCur', '_mfm'].forEach(f => vm.runInContext((MF.split('\n').find(l => l.indexOf('function ' + f + '(') === 0) || ''), c));
const run = (expr, r) => { c.r = r; return vm.runInContext(expr, c); };

/* PRF-2026-124 as it is on the live book (9 Dec 2026) */
const prf124 = { prNo: 'PRF-2026-124 HYDRAULICS TECHNOLOGY', currency: 'USD', amount: 5776.16, amountPHPEst: 363719.02, actualDebitedPHP: 0, bankChargePHP: 0, status: 'Pending Admin' };
const local = { prNo: 'PRF-L', currency: 'PHP', amount: 12447.24, amountPHPEst: 0 };
const blankCur = { prNo: 'PRF-OLD', amount: 500 };
const paidUsd = Object.assign({}, prf124, { status: 'Paid', actualDebitedPHP: 365000, bankChargePHP: 1000 });
/* PRF-2026-94 on the live book: the peso figure under USD (its payable is USD 8,150) — the estimate equals the amount */
const legacy94 = { prNo: 'PRF-2026-94 SNAP-ON', currency: 'USD', amount: 502773.5, amountPHPEst: 502773.5, status: 'Pending Management' };

console.log('\n== the amount cell ==');
eq('PRF-2026-124 reads USD, with the peso estimate under it', run('prAmountCell(r)', prf124), '$5,776.16<div class="pr-amt-php">≈ ₱363,719.02 est.</div>');
eq('a peso request is unchanged', run('prAmountCell(r)', local), '₱12,447.24');
eq('a request with no currency (older rows) is pesos', run('prAmountCell(r)', blankCur), '₱500.00');
eq('once paid, the peso line is what the bank settled (debited less the charge), not the estimate', run('prAmountCell(r)', paidUsd), '$5,776.16<div class="pr-amt-php">₱364,000.00 paid</div>');
eq('an older request with pesos under a foreign code reads as pesos, and says so', run('prAmountCell(r)', legacy94), '₱502,773.50<div class="pr-amt-php">entered in pesos (USD order)</div>');
  eq('a foreign request with no estimate shows only its own currency', run('prAmountCell(r)', { currency: 'sgd', amount: 10 }), 'S$10.00');

console.log('\n== the totals add pesos ==');
eq('peso value: PHP as is, foreign at the estimate, paid foreign at what settled', [local, prf124, paidUsd, blankCur, legacy94].map(r => run('prPhpValue(r)', r)), [12447.24, 363719.02, 364000, 500, 502773.5]);
eq('flowPrAmountCur: the real currency of the amount', [prf124, local, blankCur, legacy94, { currency: 'jpy', amount: 100000, amountPHPEst: 38000 }].map(r => run('flowPrAmountCur(r)', r)), ['USD', 'PHP', 'PHP', 'PHP', 'JPY']);
ok('the open footer, the KPI tile and the paid subtotal add prPhpValue, never r.amount',
   /flowLedgerFootRow\(\[\{ at: 2, value: flowMoney\(kept\.reduce\(\(t, r\) => t \+ prPhpValue\(r\), 0\), 'PHP'\) \}\], PR_COLS/.test(PRJ) &&   // A432 — the stage's open requests
   /set\('kpiOpenVal', flowMoney\(\(open \|\| \[\]\)\.reduce\(\(t, r\) => t \+ prPhpValue\(r\), 0\), 'PHP'\)\)/.test(PRJ) &&
   /subtotal: history\.filter\(r => String\(r\.status\) === 'Paid'\)\.reduce\(\(t, r\) => t \+ prPhpValue\(r\), 0\)/.test(PRJ));
ok('the row uses the cell (A432: the portion is in the details)', /<td class="num">\$\{prAmountCell\(r\)\}<\/td>/.test(PRJ) && /\['Portion', prPortionCell\(r\)\]/.test(PRJ));
ok('no payment request amount is printed with a fixed peso sign any more', !/flowMoney\(r\.amount, 'PHP'\)/.test(PRJ.replace(lift(PRJ, 'prAmountCell'), '')));
ok('the peso line is styled in flow.css (no inline style on the list)', /\.pr-amt-php \{ font-size: \.72rem; color: var\(--hx-ink-3\);/.test(CSS));

console.log('\n== the approval lists ==');
eq('director: PRF-2026-124 in USD, PRF-2026-94 in pesos', [run('_dam(r.amount, _ddCur(r))', prf124), run('_dam(r.amount, _ddCur(r))', legacy94)], ['$5,776.16', '₱502,773.50']);
eq('director: the amount in its currency', [run('_dam(5776.16, "USD")'), run('_dam(5776.16, "usd")'), run('_dam(100)'), run('_dam(100, "")')], ['$5,776.16', '$5,776.16', '₱100.00', '₱100.00']);
ok('director: the row on Home (A444) carries its currency and the peso estimate, and an older peso one carries none',
   JSON.stringify(run('[ddPayment(r, 0).cur, ddPayment(r, 0).amount, ddPayment(r, 0).est]', prf124)) === '["USD",5776.16,363719.02]' &&
   JSON.stringify(run('[ddPayment(r, 0).cur, ddPayment(r, 0).est]', legacy94)) === '["PHP",0]' &&
   /_ddMoney\(r\.amount, r\.cur\)/.test(read('dashboard/js/director-day.js')) && /about ' \+ _ddE\(_ddMoney\(r\.est\)\)/.test(read('dashboard/js/director-day.js')));
eq('management: the amount in its currency', [run('_mfm(5776.16, "USD")'), run('_mfm(100)'), run('_mfm(r.amount, _mfCur(r))', legacy94)], ['$5,776.16', '₱100.00', '₱502,773.50']);
ok('management: payment requests pass their currency (with the estimate), and a PO no longer reads "₱5,776.16 USD"',
   /\$\{_mfm\(x\.amount, _mfCur\(x\)\)\}/.test(MF) && /<td class="num">\$\{_mfm\(x\.total, x\.currency\)\}<\/td>/.test(MF) && !/_mfm\(x\.total\)\} \$\{_mfe\(x\.currency/.test(MF));

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
