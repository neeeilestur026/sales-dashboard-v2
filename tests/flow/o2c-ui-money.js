/* A426 — the money screens under the new way of recording orders (FlowAPI 205): AR aging, collections, AP aging and the
 * director's cash purchase on Payment requests. The backend is tested in o2c-collect.js and o2c-pay.js; this file holds
 * the pages to the contract the backend gives them.
 *
 *   1. OFF (no o2c on the read): every page draws and reads exactly what it did. No new column, button or section, no
 *      extra read, and the lazily loaded scripts (js/flow-ar-o2c.js, js/flow-pr-cash.js) are never fetched.
 *   2. AR aging ON: Client received per invoice, the due-date note in plain words, days late, and the one-payment and
 *      advance tools for the roles that record money (management looks, read only).
 *   3. One payment over several invoices: the ticked lines and the payload; a reason resend keeps the clientRef.
 *   4. AP aging ON: an overpayment is its own figure and never makes the total owed smaller; a new order's PO shows its
 *      computed status read only; "outside…" only for the director and admin.
 *   5. Collections ON: Days late in both lists.
 *   6. The director's cash purchase: only for him and only when on; it sends receiptDocId, and an over-pay resends the
 *      SAME payload with confirmOverPay.
 *
 * Run: node tests/flow/o2c-ui-money.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { page, D } = require('./pageload');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(typeof e === 'string' ? e : JSON.stringify(e)).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const tick = async (n) => { for (let i = 0; i < (n || 6); i++) await new Promise(r => setImmediate(r)); };
const clone = (x) => JSON.parse(JSON.stringify(x));

/* The harness's fetchFlow/postFlow, with the switch: __o2c puts o2c:true on the named reads, as FlowAPI 205 does. */
const IO = `fetchFlow = function (a, q) { __calls.push(a); __params.push({ action: a, params: q || {} });
    var r = { success: true, data: (__data && __data[a]) || [] };
    if (__o2c && __o2cOn.indexOf(a) >= 0) r.o2c = true;
    return Promise.resolve(JSON.parse(JSON.stringify(r))); };
  postFlow = function (a, q) { __calls.push('POST:' + a); __params.push({ action: a, params: q || {} });
    return Promise.resolve(__post ? __post(a, q) : { success: false, message: 'not in this test' }); };`;
/** A page with the switch, and loadLib running the requested script in the page's own scope (as a <script> tag does). */
function boot(html, scripts, role, o2c, data, before) {
  const p = page([], html, { username: 'u1', name: role === 'director' ? 'Neil Estur' : 'Ana Cruz', role }, { data });
  Object.assign(p.ctx, { __o2c: !!o2c, __o2cOn: ['getARAging', 'getAPAging'], __libs: [], __post: null, addEventListener() {} });
  p.ctx.document.head = { appendChild() {} };
  p.ctx.loadLib = (url) => { p.ctx.__libs.push(url); vm.runInContext(fs.readFileSync(D + url, 'utf8'), p.ctx, { filename: url }); return Promise.resolve(); };
  p.run(IO);
  if (before) before(p);
  scripts.forEach(f => vm.runInContext(fs.readFileSync(D + f, 'utf8'), p.ctx, { filename: f }));
  return p;
}
const theadOf = (html) => (html.match(/<thead>[\s\S]*?<\/thead>/) || [''])[0];
const thCount = (html) => (theadOf(html).match(/<th[\s>]/g) || []).length;

/* ── fixtures: the shapes getARAging / getCustomerAdvances / getAPAging / getCollections answer ─────────────────── */
const AR_ON = [
  { arNo: 'AR-1', invNo: 'INV-1', soNo: 'SO-1', customer: 'ACME', amountPHP: 1000, collectedPHP: 0, outstanding: 1000, status: 'Unpaid', dueDate: '2026-11-01',
    notes: '', createdAt: '2026-10-01', clientReceived: '', dueFlag: 'from the invoice date (received date not entered); no terms on file: 30 days', dueByRule: '2026-11-01', daysLate: 41 },
  { arNo: 'AR-2', invNo: 'INV-2', soNo: 'SO-1', customer: 'ACME', amountPHP: 500, collectedPHP: 0, outstanding: 500, status: 'Unpaid', dueDate: '2026-12-30',
    notes: '', createdAt: '2026-11-30', clientReceived: '2026-11-30', dueFlag: '', dueByRule: '2026-12-30', daysLate: 0 },
  { arNo: 'AR-3', invNo: 'INV-3', soNo: 'SO-2', customer: 'BETA', amountPHP: 200, collectedPHP: 200, outstanding: 0, status: 'Paid', dueDate: '2026-10-01',
    notes: '', createdAt: '2026-09-01', clientReceived: '', dueFlag: 'no terms on file: 30 days', dueByRule: '2026-10-01', daysLate: 0 }
];
const AR_OFF = AR_ON.map(r => { const o = clone(r); ['clientReceived', 'dueFlag', 'dueByRule', 'daysLate'].forEach(k => delete o[k]); return o; });
const ADV = [
  { advNo: 'ADV-1', customer: 'ACME', soNo: 'SO-1', date: '2026-12-01', amount: 300, method: 'Bank Transfer', ref: 'DS-9', status: 'Open', applied: 0, remaining: 300, applications: [] },
  { advNo: 'ADV-2', customer: 'ACME', soNo: '', date: '2026-11-01', amount: 100, method: 'Cash', ref: '', status: 'Applied', applied: 100, remaining: 0,
    applications: [{ collectionNo: 'COL-9', arNo: 'AR-0', invNo: 'INV-0', amount: 100, date: '2026-11-02' }] },
  { advNo: 'ADV-3', customer: 'BETA', soNo: '', date: '2026-10-01', amount: 50, method: 'Cash', ref: '', status: 'Void', applied: 0, remaining: 0, voidReason: 'typed twice by mistake', applications: [] }
];
const AR_JS = ['js/flow-docs.js', 'js/flow-reason.js', 'js/flow-ledger-view.js', 'js/collection-details-model.js', 'js/hx-list.js', 'js/flow-ar-aging.js'];
async function arPage(role, o2c) {
  const p = boot('flow-ar-aging.html', AR_JS, role, o2c, { getARAging: o2c ? AR_ON : AR_OFF, getInvoices: [], getCustomerAdvances: ADV });
  await p.boot(); await tick();
  return p;
}

(async () => {
  sec('1 · OFF: every page exactly as before');
  {
    const p = await arPage('accounting', false);
    const html = p.els.container.innerHTML;
    ok('AR aging: no Client received, Days late, payment or advance tools', !/Client received|Days late|Record one payment|Record an advance|Customer advances|f-recv|30 days assumed/.test(html), html.slice(0, 600));
    ok('  six columns (A432): the rest is in the details; no field in a row, no fixed width', thCount(html) === 6 &&
       /<th>Status<\/th><th>Due date<\/th><th class="hx-l-act">/.test(theadOf(html)) && !/min-width:/.test(html) && !/<input/.test(html), theadOf(html));
    ok('  nothing more is read and no script is fetched', p.calls.indexOf('getCustomerAdvances') < 0 && p.ctx.__libs.length === 0, [p.calls, p.ctx.__libs]);
  }

  sec('2 · AR aging ON');
  const acct = await arPage('accounting', true);
  {
    const html = acct.els.container.innerHTML, head = theadOf(html);
    ok('the new script is fetched once and the advances are read', acct.ctx.__libs.join() === 'js/flow-ar-o2c.js' && acct.calls.indexOf('getCustomerAdvances') >= 0, [acct.ctx.__libs, acct.calls]);
    ok('  seven columns: Days late after Due date (A432: client received is in the details)', thCount(html) === 7 &&
       /<th>Status<\/th><th>Due date<\/th><th class="num">Days late<\/th>/.test(head), head);
    ok('  the totals row spans the 7 columns', /<tr class="lv-foot">(<td[^>]*>[^<]*<\/td>){7}<\/tr>/.test(html.replace(/₱[\d,.]+/g, 'x')), (html.match(/<tr class="lv-foot">[\s\S]*?<\/tr>/) || [''])[0]);
    const det = (no) => acct.run('arDetailHtml')(acct.run('arData').filter(r => r.arNo === no)[0]);
    ok('accounting enters the received date in the details: a date box per invoice, today at most', /<input type="date" class="f-recv" value="" max="\d{4}-\d{2}-\d{2}" data-inv="INV-1"/.test(det('AR-1')) &&
       /class="f-recv" value="2026-11-30"[^>]*data-inv="INV-2"/.test(det('AR-2')) && !/<input/.test(html), det('AR-1'));
    ok('the due flag as a quiet note in plain words, on an open receivable only',
       /Counted from the invoice date: received date not entered · 30 days assumed: no terms on file<\/div>/.test(html) && (html.match(/30 days assumed/g) || []).length === 1, html.slice(0, 2400));
    ok('  days late as a chip, red past 30; nothing for a paid one', /<span class="ar-follow missed">41 days<\/span>/.test(html));
    ok('the two tools above the list', /onclick="arBatchOpen\(\)">Record one payment for several invoices<\/button>/.test(html) && /onclick="arAdvOpen\(\)">Record an advance<\/button>/.test(html));
    ok('customer advances: grouped per customer, what is not applied yet', /Customer advances <span class="lv-sub">· money received before an invoice · ₱300\.00 not applied yet/.test(html) &&
       /<tr class="l-grp"><th colspan="9" scope="rowgroup">ACME<\/th><\/tr>/.test(html) && /<tr class="l-grp"><th colspan="9" scope="rowgroup">BETA<\/th><\/tr>/.test(html));
    ok('  an open advance: Apply and Void; an applied one: neither, with where it went; a void one: its reason',
       /arAdvApply\("ADV-1"\)/.test(html) && /arAdvVoid\("ADV-1"\)/.test(html) && !/arAdvApply\("ADV-2"\)|arAdvVoid\("ADV-2"\)|arAdvApply\("ADV-3"\)|arAdvVoid\("ADV-3"\)/.test(html) &&
       /to INV-0 ₱100\.00/.test(html) && /typed twice by mistake/.test(html));
    ok('  the advance list has no delete for anyone (A399: a void keeps the record)', !/deleteCustomerAdvance|>Delete</.test(html));

    acct.ctx.__post = (a, q) => a === 'setInvoiceReceived' ? { success: true, message: 'Received 2026-12-05; due 2027-01-04.' } : { success: false };
    const el = { dataset: { inv: 'INV-1' }, value: '2026-12-05', disabled: false };
    acct.ctx.__el = el;
    await acct.run('arSetReceived(__el)'); await tick();
    ok('a received date saves at once through setInvoiceReceived, and says what moved', JSON.stringify(acct.paramsFor('setInvoiceReceived')) === '{"invNo":"INV-1","date":"2026-12-05"}' &&
       acct.els.msg.textContent === 'INV-1: Received 2026-12-05; due 2027-01-04.', [acct.paramsFor('setInvoiceReceived'), acct.els.msg.textContent]);
  }
  {
    const m = await arPage('management', true);
    const html = m.els.container.innerHTML;
    const det = (no) => m.run('arDetailHtml')(m.run('arData').filter(r => r.arNo === no)[0]);
    ok('management sees the columns and the advances, read only: no date box, no tools, no Apply or Void',
       /Days late/.test(html) && /Customer advances/.test(html) && !/f-recv|arBatchOpen|arAdvOpen|arAdvApply|arAdvVoid/.test(html) &&
       /<dd>2026-11-30<\/dd>/.test(det('AR-2')) && /not entered/.test(det('AR-1')) && !/f-recv/.test(det('AR-1')), det('AR-1') + det('AR-2'));
  }

  sec('3 · one payment over several invoices');
  {
    const lines = clone(acct.run(`arBatchLines([{ arNo: 'AR-1', picked: true, received: '999.999', ewt: '' }, { arNo: 'AR-2', picked: false, received: '500', ewt: '0' },
      { arNo: 'AR-9', picked: true, received: '480', ewt: '20.004' }])`));
    ok('only the ticked invoices, in pesos to the centavo', JSON.stringify(lines) === '[{"arNo":"AR-1","received":1000,"ewt":0},{"arNo":"AR-9","received":480,"ewt":20}]', lines);
    acct.ctx.__lines = lines;
    const pay = clone(acct.run(`arBatchPayload({ date: '2026-12-10', method: 'Cheque', ref: 'OR-77', chequeNo: '', depositedTo: 'AUB', notes: '' }, __lines, 'CR-B1')`));
    ok('the payload: one date, method and reference, the lines as JSON, the receipt rule of A337, and the clientRef',
       JSON.stringify(pay) === JSON.stringify({ date: '2026-12-10', method: 'Cheque', ref: 'OR-77', lines: JSON.stringify(lines), confirmNoDocs: true, clientRef: 'CR-B1', depositedTo: 'AUB' }), pay);
    ok('  a blank cheque no. or note is left out, not sent empty', !('chequeNo' in pay) && !('notes' in pay));

    const seen = [];
    acct.ctx.__post = (a, q) => { if (a !== 'recordCollectionBatch') return { success: false }; seen.push(clone(q));
      return seen.length === 1 ? { success: false, needsReason: 'overCollect', problems: [{ rule: 'overCollect', ref: 'AR-9', expected: 400, entered: 500, message: 'INV-9: 500.00 against a balance of 400.00.' }] }
                               : { success: true, batchNo: 'CB-0001', collectionNos: ['COL-1', 'COL-2'], message: 'One payment of 1480.00 recorded on 2 invoice(s): COL-1, COL-2.' }; };
    acct.run(`flowAskReason = function () { return Promise.resolve('client paid the 2307 portion in cash'); };`);
    acct.ctx.__pay = pay;
    const res = await acct.run(`arSave('recordCollectionBatch', __pay)`); await tick();
    ok('a reason the server asks for: asked once, the SAME payload goes again with it', seen.length === 2 && seen[0].clientRef === 'CR-B1' && seen[1].clientRef === 'CR-B1' &&
       seen[1].lines === seen[0].lines && seen[1].overrideReason === 'client paid the 2307 portion in cash' && !('overrideReason' in seen[0]), seen);
    ok('  and the page says what was recorded, then reads again', res && res.batchNo === 'CB-0001' && /One payment of 1480\.00 recorded/.test(acct.els.msg.textContent) &&
       acct.calls.filter(c => c === 'getARAging').length >= 2, [res, acct.els.msg.textContent]);
    acct.ctx.__post = () => ({ success: false, needsReason: 'overCollect', message: 'More than due.' });
    acct.run(`flowAskReason = function () { return Promise.resolve(null); };`);
    ok('  a cancelled reason saves nothing and keeps the sheet open', (await acct.run(`arSave('recordCollectionBatch', __pay)`)) === null);
  }

  sec('4 · AP aging');
  const AP_ON = [
    { apNo: 'AP-1', poNo: 'PO-1', supplier: 'Hardware Depot', currency: 'PHP', amountFC: 1000, amountPHP: 1000, paidPHP: 1500, status: 'Paid', statusComputed: 'Overpaid', statusSaved: 'Partial',
      overpaid: 500, dueDate: '', notes: '', prNo: '', prStatus: '', createdAt: '2026-12-01', rowIndex: 2 },
    { apNo: 'AP-2', poNo: 'PO-2', supplier: 'Old Supplier', currency: 'PHP', amountFC: 2000, amountPHP: 2000, paidPHP: 2400, status: 'Partial',
      overpaid: 400, dueDate: '', notes: '', prNo: '', prStatus: '', createdAt: '2026-11-01', rowIndex: 3 },
    { apNo: 'AP-3', poNo: 'PO-3', supplier: 'Third Co', currency: 'PHP', amountFC: 3000, amountPHP: 3000, paidPHP: 1000, status: 'Partial', statusComputed: 'Partial', statusSaved: 'Unpaid',
      dueDate: '', notes: '', prNo: '', prStatus: '', createdAt: '2026-12-05', rowIndex: 4 }
  ];
  /* off, the server sends neither the computed status nor the overpayment, and AP-1 keeps the status it was saved with */
  const AP_OFF = AP_ON.map(r => { const o = clone(r); if (o.statusSaved) o.status = o.statusSaved; ['statusComputed', 'statusSaved', 'overpaid'].forEach(k => delete o[k]); return o; });
  const AP_JS = ['js/flow-docs.js', 'js/flow-ledger-view.js', 'js/hx-list.js', 'js/flow-ap-aging.js'];
  async function apPage(role, o2c) {
    const p = boot('flow-ap-aging.html', AP_JS, role, o2c, { getAPAging: o2c ? AP_ON : AP_OFF, getPaymentRequests: [], previewAPAgingAnomalies: [] });
    await p.boot(); await tick();
    return p;
  }
  {
    const off = await apPage('accounting', false), html = off.els.container.innerHTML;
    /* A432 — the status picker and "Paid outside…" are in each payable's details (no field in a row) */
    const apDet = (pg, no) => pg.run('apDetailHtml')(pg.run('apData').filter(r => r.apNo === no)[0]);
    const pickers = (pg) => ['AP-1', 'AP-2', 'AP-3'].filter(no => /class="f-status/.test(apDet(pg, no))).length;
    ok('OFF: the totals as before (an overpayment still nets off), every payable a status picker and "Paid outside…" in its details',
       off.els.kpiUnpaid.textContent === '₱1,100.00' && pickers(off) === 3 && off.run('apOutsideOk()') === true && !/<input|<select/.test(html) &&
       !/overpaid|paid more than they owe/.test(html), [off.els.kpiUnpaid.textContent, html.slice(0, 600)]);

    const on = await apPage('accounting', true), h = on.els.container.innerHTML;
    ok('ON: an overpayment never makes the total owed smaller (₱2,000.00 owed on AP-3, not ₱1,600.00 or ₱1,100.00)', on.els.kpiUnpaid.textContent === '₱2,000.00' &&
       on.els.kpiB60p.textContent === '₱0.00' && on.els.kpiCurrent.textContent === '₱2,000.00', [on.els.kpiUnpaid.textContent, on.els.kpiCurrent.textContent]);
    ok('  the open totals row counts each payable up to its amount (paid ₱3,000.00: AP-2 at ₱2,000 + AP-3 ₱1,000)',
       /<td class="num lv-foot-v">₱5,000\.00<\/td>[\s\S]*<td class="num lv-foot-v">₱3,000\.00<\/td>/.test((h.match(/<tr class="lv-foot">[\s\S]*?<\/tr>/) || [''])[0]), (h.match(/<tr class="lv-foot">[\s\S]*?<\/tr>/) || [''])[0]);
    ok('  and the settled block too (AP-1 paid ₱1,000.00 of its ₱1,500.00)', /paid ₱1,000\.00<\/span>/.test(h), (h.match(/<summary[\s\S]*?<\/summary>/) || [''])[0]);
    ok('  the overpayment is its own line, ₱900.00 in all, named per payable', /2 payable\(s\) were paid more than they owe — ₱900\.00 in all:<\/b> AP-1 \(₱500\.00\), AP-2 \(₱400\.00\)\./.test(h) &&
       /Kept out of the totals/.test(h), h.slice(0, 700));
    ok('  and a chip on each such row', /overpaid ₱500\.00<\/span>/.test(h) && /overpaid ₱400\.00<\/span>/.test(h));
    ok('a new order\'s PO shows the status its payments give, read only; the old-way row keeps its picker',
       pickers(on) === 1 && /title="Worked out from what was paid on this order's PO \(saved as Unpaid\)"><span class="flow-badge b-draft">Partial<\/span>/.test(h) &&
       /<span class="flow-badge b-draft">Overpaid<\/span>/.test(h), h.slice(0, 3000));
    ok('"outside…" is gone for accounting while o2c is on', !/>outside…</.test(h));
    on.run(`apExternalPayment('AP-2', 3, 2400)`); await tick();
    ok('  and the handler refuses it too, saying who can', /Only the director or admin records a payment made outside the system/.test(on.els.msg.textContent) &&
       !on.calls.includes('POST:updateAPAging'));
    const adm = await apPage('admin', true), dir = await apPage('director', true);
    ok('  the director and admin keep it', adm.run('apOutsideOk()') === true && dir.run('apOutsideOk()') === true && on.run('apOutsideOk()') === false);

    on.ctx.__post = () => ({ success: true, message: 'AP entry updated.' });
    const tr = { dataset: { apno: 'AP-3' }, querySelector: (s) => ({ '.f-php': { value: '3000' }, '.f-due': { value: '' }, '.f-notes': { value: 'n' } })[s] || null };
    on.ctx.__btn = { closest: () => tr, disabled: false, textContent: 'Save' };
    await on.run('saveRow(4, __btn)'); await tick();
    const sent = on.paramsFor('updateAPAging');
    ok('saving a computed row sends no status (the server keeps it)', sent && sent.apNo === 'AP-3' && sent.status === undefined && sent.amountPHP === '3000', sent);
  }

  sec('5 · Collections');
  const COLS = [{ collectionNo: 'COL-1', arNo: 'AR-1', invNo: 'INV-1', soNo: 'SO-1', customer: 'ACME', date: '2026-12-10', amount: 400, method: 'Cheque', reference: 'OR-1', notes: '', daysLate: 39 },
                { collectionNo: 'COL-2', arNo: 'AR-2', invNo: 'INV-2', soNo: 'SO-1', customer: 'ACME', date: '2026-12-10', amount: 100, method: 'Cash', reference: '', notes: '', daysLate: 0 }];
  async function colPage(o2c) {
    const p = boot('flow-collections.html', ['js/hx-list.js', 'js/flow-collections.js'], 'accounting', o2c,
      { getCollections: o2c ? COLS : COLS.map(c => { const o = clone(c); delete o.daysLate; return o; }), getARAging: o2c ? AR_ON : AR_OFF },
      (pp) => { pp.run('requireFlowOperations = function () { return __session; }; isFlowViewerRole = function () { return false; };');
        pp.run('flowFitScroll = function () {};');   // layout only: the stub DOM has no geometry
        ['fSO', 'fClient', 'fYear'].forEach(id => { pp.els[id].options = [{ outerHTML: '<option value="">All</option>' }]; }); });
    await p.boot(); await tick();
    return p;
  }
  {
    const off = await colPage(false);
    ok('OFF: no Days late in either list, and the totals row spans 4 (A432: SO, reference and notes are in the details)', !/Days late/.test(off.els.container.innerHTML + off.els.arContainer.innerHTML) &&
       /<td colspan="4">Total \(2\)<\/td>/.test(off.els.container.innerHTML));
    const on = await colPage(true), led = on.els.container.innerHTML, ars = on.els.arContainer.innerHTML;
    ok('ON: the ledger says how late each payment came', /<th>Date<\/th><th class="num">Days late<\/th><th>AR \/ INV<\/th>/.test(led) && /<b>39 days<\/b>/.test(led) && /on time/.test(led) &&
       /<td colspan="5">Total \(2\)<\/td>/.test(led), led.slice(0, 900));
    ok('  and the receivables how late each open one is (nothing on a paid one)', /<th>Status<\/th><th class="num">Days late<\/th>/.test(ars) && /<b>41 days<\/b>/.test(ars) &&
       /<td colspan="2"><\/td><\/tr>/.test(ars), ars.slice(0, 900));
  }

  sec('6 · the director\'s cash purchase');
  const PR_JS = ['js/flow-docs.js', 'js/flow-ledger-view.js', 'js/flow-pr-actions.js', 'js/flow-payment-requests.js'];
  async function prPage(role, o2c) {
    const p = boot('flow-payment-requests.html', PR_JS, role, o2c, { getAPAging: [{ apNo: 'AP-C', poNo: 'PO-C', amountPHP: 2500, paidPHP: 0 }], getPaymentRequests: [], getPurchaseOrders: [], getSuppliers: [] });
    p.ctx.__inserted = [];
    p.els.formCard.parentNode = { insertBefore: (c) => p.ctx.__inserted.push(c) };
    await p.boot(); await tick(10);
    return p;
  }
  {
    const off = await prPage('director', false);
    ok('OFF: nothing is drawn for the director and no script is fetched (one AP read learns the switch)', off.ctx.__libs.length === 0 && off.ctx.__inserted.length === 0 &&
       off.calls.filter(c => c === 'getAPAging').length === 1 && !off.calls.some(c => /^POST:/.test(c)), [off.ctx.__libs, off.calls]);
    const accOff = await prPage('accounting', false);
    ok('  and for accounting no read beyond the page\'s own (its request form already reads AP aging)', accOff.calls.filter(c => c === 'getAPAging').length === 1 &&
       accOff.ctx.__libs.length === 0, accOff.calls);
    const acc = await prPage('accounting', true);
    ok('ON, for anyone but the director: nothing (accounting files requests the usual way)', acc.ctx.__libs.length === 0 && acc.ctx.__inserted.length === 0, acc.ctx.__libs);
    const dir = await prPage('director', true);
    ok('ON, for the director: the form is fetched (with the reason dialog this page lacks) and offered above the list',
       dir.ctx.__libs.join() === 'js/flow-pr-cash.js,js/flow-reason.js' && dir.run('typeof flowWithReason') === 'function' && dir.ctx.__inserted.length === 1 &&
       /Record a cash purchase I paid<\/button>/.test(dir.ctx.__inserted[0].innerHTML) && /btn btn-primary primary/.test(dir.ctx.__inserted[0].innerHTML), dir.ctx.__inserted.map(c => c.innerHTML));
    ok('  what is still owed on a PO is read from AP aging', dir.run(`prCashOwed('PO-C')`) === 2500 && dir.run(`prCashOwed('PO-X')`) === 0);
    const rec = clone(dir.run(`prCashReceipts([{ docId: 'D1', docType: 'Other', uploadedAt: '2026-12-09' }, { docId: 'D2', docType: 'Generated PDF', uploadedAt: '2026-12-10' },
      { docId: 'D3', docType: 'supplier sales invoice', uploadedAt: '2026-12-01' }, { docId: 'D4', docType: 'Supplier Sales Invoice', uploadedAt: '2026-12-08' }])`)).map(d => d.docId);
    ok('  the receipt to choose: the supplier\'s sales invoice first, newest first, never a generated PDF', rec.join() === 'D4,D3,D1', rec);

    /* the whole save, through the sheet's own fields */
    const mk = (v) => ({ value: v, disabled: false, textContent: '', hidden: true, innerHTML: '', style: {}, classList: { add() {}, remove() {}, contains: () => false }, dataset: {} });
    Object.assign(dir.els, { pcPO: mk('PO-C'), pcAmt: mk('3000'), pcDate: mk('2026-12-10'), pcBy: mk('Neil Estur'), pcRef: mk('0917-REF-123'), pcDoc: mk('DOC-R1'),
      pcOk: mk(''), pcConfirm: mk(''), pcMsg: mk(''), prCashMsg: mk('') });
    dir.run(`prCashRef = 'CR-CASH-1'; prCashMethod = 'gcash';`);
    const posts = [];
    dir.ctx.__post = (a, q) => { if (a !== 'recordCashPurchase') return { success: false }; posts.push(clone(q));
      return posts.length === 1 ? { success: false, needsConfirm: 'overPay', payable: 2500, message: 'That is 3000.00 against 2500.00 still owed on PO-C. Record it anyway?' }
                                : { success: true, prNo: 'PRF-2026-200', message: 'PRF-2026-200 recorded: 3000.00 paid by Neil Estur (GCash).' }; };
    const saving = dir.run('prCashSave()');
    await tick();
    ok('above what is owed it asks in the sheet, and waits', posts.length === 1 && dir.els.pcConfirm.hidden === false && /still owed on PO-C\. Record it anyway\?/.test(dir.els.pcConfirm.innerHTML) &&
       /data-a="1">Record it anyway<\/button>/.test(dir.els.pcConfirm.innerHTML), [posts.length, dir.els.pcConfirm]);
    dir.els.pcConfirm.onclick({ target: { closest: () => ({ dataset: { a: '1' } }) } });
    await saving; await tick();
    ok('the payload: the PO, amount, day, method, who paid, the reference and the receipt\'s Doc ID, with a clientRef',
       JSON.stringify(posts[0]) === JSON.stringify({ poNo: 'PO-C', amount: 3000, date: '2026-12-10', method: 'gcash', paidBy: 'Neil Estur', ref: '0917-REF-123', receiptDocId: 'DOC-R1', clientRef: 'CR-CASH-1' }), posts[0]);
    ok('  "Record it anyway" resends the SAME payload with confirmOverPay (same clientRef: recorded once)', posts.length === 2 &&
       JSON.stringify(posts[1]) === JSON.stringify(Object.assign({}, posts[0], { confirmOverPay: true })), posts[1]);
    ok('  and says what was recorded; the next form is a new payment', /PRF-2026-200 recorded/.test(dir.els.prCashMsg.textContent) && dir.run('prCashRef') === '', [dir.els.prCashMsg.textContent, dir.els.pcMsg.textContent, dir.run('prCashRef')]);

    posts.length = 0;
    dir.run(`prCashRef = 'CR-CASH-2';`);
    const again = dir.run('prCashSave()'); await tick();
    dir.els.pcConfirm.onclick({ target: { closest: () => ({ dataset: { a: '0' } }) } });
    await again; await tick();
    ok('"Change the amount" sends nothing more, and keeps the form', posts.length === 1 && /Not recorded\. Check the amount\./.test(dir.els.pcMsg.textContent) && dir.run('prCashRef') === 'CR-CASH-2', [posts.length, dir.els.pcMsg.textContent]);

    posts.length = 0;
    dir.els.pcDoc.value = '';
    await dir.run('prCashSave()'); await tick();
    ok('no receipt chosen: nothing is sent, and it says what to do', posts.length === 0 && /Upload the supplier.s receipt to the purchase order, then choose it\./.test(dir.els.pcMsg.textContent), dir.els.pcMsg.textContent);
  }

  console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
