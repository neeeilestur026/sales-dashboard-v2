/* A426 — the receiving and invoice pages with the order-to-collection switch (FlowAPI 205).
 *
 * Run:  node tests/flow/o2c-ui-receiving-invoices.js
 *
 * The real page scripts (js/flow-receiving.js, js/flow-invoices.js) in the stub DOM, with a scripted server.
 *
 *   R · receiving
 *     R1. Switch off: no order read, the rate label and the no-payment warning are as before, nothing new is sent.
 *     R2. Switch on: every foreign PO, old orders too (the server costs every receipt this way), names the rate in
 *         pesos per 1 unit of its currency (PO rate prefilled); a peso PO keeps the old label. The rate goes only with a foreign PO. Unpaid goods
 *         preview at the PO price × the day's rate (the server's rule), not ₱0.
 *     R3. needsShipment: an in-page choice, one button per shipment; the pick goes again as shipmentId (same
 *         clientRef); Go back sends nothing more.
 *     R4. An unapproved PO: the reason dialog (js/flow-reason.js, fetched on first need) and the same receiving
 *         again with overrideReason, keeping the shipment; cancelling sends nothing more.
 *   I · invoices (the o2c parts are js/flow-invoices-o2c.js, fetched only when the switch is on)
 *     I1. Switch off: the module is not fetched; no deliveries read, no picker, no "Client received" column, no drNo.
 *     I2. ivDrQtys: a delivery's quantities onto the order's lines (Item ID, else name; repeated lines in turn).
 *     I3. Switch on, new order: the order's live deliveries with date, lines, signed receipt, billed; a legacy order
 *         reads none.
 *     I4. Picking a delivery fills the lines and sends drNo; "No delivery receipt" restores the order's lines.
 *     I4b. A delivery billed twice: the reason dialog, the same invoice again (even before the safeguards check).
 *     I5. A missing signed receipt opens that delivery's Documents window (type delivered_client).
 *     I6. "Client received": dates from the receivables read, editable by accounting, read-only for management;
 *         setInvoiceReceived on change, the old date back on a refusal.
 *     I7. The module could not be fetched: the page behaves as with the switch off.
 */
const fs = require('fs');
const path = require('path');
const { page } = require('./pageload');

const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
// A428 — flow-receiving.html loads flow-receiving-o2c.js itself, right after flow-receiving.js (it was fetched lazily)
const RC = fs.readFileSync(D + 'js/hx-list.js', 'utf8') + '\n' + fs.readFileSync(D + 'js/flow-receiving.js', 'utf8') + '\n' + fs.readFileSync(D + 'js/flow-receiving-o2c.js', 'utf8');
const IV = fs.readFileSync(D + 'js/hx-list.js', 'utf8') + '\n' + fs.readFileSync(D + 'js/flow-invoices.js', 'utf8');   // A432 — the shared list kit is on the page

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const sec = (t) => console.log('\n' + t);
const tick = () => new Promise(r => setImmediate(r));
const ACC = { username: 'acct', name: 'Ana Acct', role: 'accounting' };
const MGT = { username: 'mgt', name: 'Mel Mgmt', role: 'management' };

/* ── a page with a scripted server and the few DOM pieces these scripts build ─────────────────────── */
function boot(html, src, session, srv) {
  const p = page([], html, session);
  const C = p.ctx;
  C.addEventListener = () => {};
  C.__srv = srv || {};
  C.__docs = []; C.__libs = []; C.__toasts = []; C.__asked = []; C.__reason = 'PO approval is on its way from Neil';
  C.hxToast = (t, o) => C.__toasts.push({ t, tone: o && o.tone });
  /* loadLib: the real file, once; the reason dialog itself is replaced by a scripted answer */
  C.__load = (u) => {
    if (C.__libs.indexOf(u) !== C.__libs.length - 1) return;
    p.run(fs.readFileSync(D + u, 'utf8'));
    if (u === 'js/flow-reason.js') p.run('flowAskReason = function (res) { __asked.push(res); return Promise.resolve(__reason); };');
  };
  p.run(
    'fetchFlow = function (a, q, o) { __calls.push(a); __params.push({ action: a, params: q || {}, opts: o || {} }); var x = __srv[a];' +
    '  return Promise.resolve(typeof x === "function" ? x(q || {}) : (x || { success: true, data: [] })); };' +
    'postFlow = function (a, q) { __calls.push("POST:" + a); __params.push({ action: a, params: Object.assign({}, q) }); var x = __srv[a];' +
    '  return Promise.resolve(typeof x === "function" ? x(q || {}) : (x || { success: true })); };' +
    'flowFitScroll = function () {}; openDocsModal = function () { __docs.push([].slice.call(arguments)); };' +
    'loadLib = function (u) { __libs.push(u); __load(u); return Promise.resolve(); };' +
    'requireFlowOperations = function () { return __session; }; isFlowViewerRole = function (s) { return !!s && s.role === "management"; };');

  // elements the scripts create: kept by id once they are put into the page
  const made = (tag) => ({ tag, id: '', className: '', innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, getAttribute: () => null,
    addEventListener(t, fn) { this['on_' + t] = fn; }, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], remove() { this.removed = true; } });
  const keep = (el) => { if (el && el.id) p.els[el.id] = el; return el; };
  C.document.createElement = made;
  C.document.head = { appendChild: keep };
  let overlay = null;
  C.document.body = { appendChild(o) { overlay = o; } };
  C.document.querySelector = (sel) => (sel === '#formCard .flow-items' ? { parentNode: { insertBefore: keep } } : null);
  // #itemRows tr — rows read back from the markup renderItems wrote; writing the markup again makes new rows
  let rowsHtml = '', fresh = true, rows = [];
  Object.defineProperty(p.els.itemRows, 'innerHTML', { get: () => rowsHtml, set: (v) => { rowsHtml = String(v); fresh = true; } });
  C.document.querySelectorAll = (sel) => {
    if (sel !== '#itemRows tr') return [];
    const h = rowsHtml;
    if (fresh) {
      fresh = false;
      rows = [...h.matchAll(/<tr data-i="(\d+)">([\s\S]*?)<\/tr>/g)].map(m => {
        const v = (k) => ((m[2].match(new RegExp('class="' + k + '" value="([^"]*)"')) || [])[1]);
        const cells = { '.qty': { value: v('qty') }, '.price': { value: v('price') } };
        return { dataset: { i: m[1] }, querySelector: (s) => cells[s] || (cells[s] = { value: '', textContent: '' }) };
      });
    }
    return rows;
  };
  C.document.removeEventListener = () => {};
  p.run(src);
  Object.defineProperty(p, 'overlay', { get: () => overlay });
  return Object.assign(p, {
    choose(id) { const o = overlay; o.on_click({ target: { closest: () => ({ getAttribute: () => id }) } }); },
    posts(a) { return p.params.filter(x => x.action === a).map(x => x.params); },
    rows: () => C.document.querySelectorAll('#itemRows tr')
  });
}

(async () => {
  /* ═════════════════════════════════ R · receiving ═════════════════════════════════ */
  const PO_USD = { poNo: 'PO-USD', soNo: 'SO-NEW', supplier: 'RAD Torque', currency: 'USD', exchangeRate: 56.2, total: 1000,
    items: [{ itemId: 'ITM-1', itemNo: 'RAD-10', itemName: 'Torque wrench', qty: 2, price: 500 }] };
  const PO_PHP = { poNo: 'PO-PHP', soNo: 'SO-NEW', supplier: 'Hardware Depot', currency: 'PHP', exchangeRate: 1, total: 2500,
    items: [{ itemId: 'ITM-2', itemNo: 'HD-1', itemName: 'Hose', qty: 5, price: 500 }] };
  const PO_OLD = Object.assign({}, PO_USD, { poNo: 'PO-OLD', soNo: 'SO-OLD' });
  const SOS = { success: true, o2c: true, data: [{ soNo: 'SO-NEW', orderWay: 'new' }, { soNo: 'SO-OLD', orderWay: 'legacy' }] };

  function rc(o2c, srv) {
    const t = boot('flow-receiving.html', RC, ACC, Object.assign({
      getAPAging: { success: true, o2c: o2c || undefined, data: [] }, getSalesOrders: SOS, getPurchaseOrders: { success: true, data: [PO_USD, PO_PHP, PO_OLD] },
      getReceiving: { success: true, data: [] }, getScanContext: { success: true }
    }, srv || {}));
    t.label = { textContent: 'Exchange rate on the day received', dataset: {} };
    t.els.rcRateBlock.querySelector = (s) => (s === 'label' ? t.label : null);
    t.els.rcRateBlock.appendChild = (h) => { t.els[h.id] = h; };
    return t;
  }
  async function pickPO(t, po) {
    t.run('rcPOs = ' + JSON.stringify([PO_USD, PO_PHP, PO_OLD]) + '; rcSession = __session;');
    t.els.loadPO.value = po.poNo;
    t.run('loadFromPO()'); await tick();
  }

  sec('R1 · receiving, switch off: as before');
  {
    const t = rc(false);
    await t.boot();
    ok('the switch is read from getAPAging', t.run('rcO2c') === false && t.calls.includes('getAPAging'));
    ok('  and no order is read for its way', !t.calls.includes('getSalesOrders'), t.calls);
    await pickPO(t, PO_USD);
    ok('a foreign PO keeps the A320 label, no hint', t.label.textContent === 'Exchange rate on the day received' && !t.els.rcRateHint);
    ok('  the rate is prefilled from the PO as before', String(t.els.rcReceiptRate.value) === '56.2');
    ok('  the no-payment warning is the old one', /^⚠ No AP payment recorded for PO-USD yet — receiving now would set a ₱0 landed cost/.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
    ok('  and the preview costs the unpaid goods at ₱0, as before', t.rows()[0].querySelector('.purchasePHP').textContent === '0.00', t.rows()[0].querySelector('.purchasePHP'));
    t.run('collectItems = function () { return [{ itemId: "ITM-1", itemNo: "RAD-10", itemName: "Torque wrench", qty: 2, price: 500 }]; }; loadReceiving = function () { return Promise.resolve(); };');
    t.ctx.__srv.createReceiving = { success: true, mrNo: 'MR-1', message: 'Materials received.' };
    await t.run('saveReceiving()');
    const sent = t.posts('createReceiving');
    ok('saving sends what it sent before: the rate, no shipment, no reason', sent.length === 1 && sent[0].receiptRate === 56.2 && !('shipmentId' in sent[0]) && !('overrideReason' in sent[0]), sent);
    ok('  and flow-reason.js was never fetched', t.ctx.__libs.length === 0, t.ctx.__libs);   // A428: the module is on the page
  }

  sec('R2 · receiving, switch on: the rate of a new order\'s foreign PO');
  {
    const t = rc(true);
    await t.boot(); await tick();
    ok('the switch is on, and no order is read for its way (the rule is the same for every order)', t.run('rcO2c') === true && !t.calls.includes('getSalesOrders'));
    await pickPO(t, PO_USD);
    ok('a new order\'s USD PO: "Rate on the day received (pesos per 1 USD)"', t.label.textContent === 'Rate on the day received (pesos per 1 USD)', t.label.textContent);
    ok('  with the PO rate prefilled and said', String(t.els.rcReceiptRate.value) === '56.2' && t.els.rcRateHint && t.els.rcRateHint.hidden === false &&
       /Filled in from the PO \(56\.2\)\. Change it if the rate on the day the goods arrived was different\./.test(t.els.rcRateHint.textContent), t.els.rcRateHint);
    ok('  and no ₱0 warning: unpaid goods are costed at the PO price and the day\'s rate',
       /^No payment recorded for PO-USD yet\. The goods will be costed at the PO price, in pesos at the rate on the day received\.$/.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
    const cost = () => t.rows()[0].querySelector('.purchasePHP').textContent;
    ok('  and the preview shows that cost: USD 500 × 56.2 = ₱28,100.00 a unit', cost() === '28,100.00', cost());
    t.els.rcReceiptRate.value = '57'; t.run('recalc()');
    ok('  a different rate for the day moves it (₱28,500.00)', cost() === '28,500.00', cost());
    await pickPO(t, PO_OLD);
    ok('a legacy order\'s foreign PO says the same (the server costs it the same way)', t.label.textContent === 'Rate on the day received (pesos per 1 USD)' && t.els.rcRateHint.hidden === false, t.label.textContent);
    await pickPO(t, PO_PHP);
    ok('a peso PO on a new order: the old label, no rate', t.label.textContent === 'Exchange rate on the day received' && t.els.rcRateHint.hidden === true && t.els.rcReceiptRate.value === '');
    ok('  its unpaid goods preview at the PO price in pesos (₱500.00)', t.rows()[0].querySelector('.purchasePHP').textContent === '500.00', t.rows()[0].querySelector('.purchasePHP'));
    t.run('collectItems = function () { return [{ itemId: "ITM-2", itemNo: "HD-1", itemName: "Hose", qty: 5, price: 500 }]; }; loadReceiving = function () { return Promise.resolve(); };');
    t.ctx.__srv.createReceiving = { success: true, mrNo: 'MR-2', message: 'Materials received.' };
    await t.run('saveReceiving()');
    ok('  a peso PO sends no receiptRate', t.posts('createReceiving').length === 1 && !('receiptRate' in t.posts('createReceiving')[0]));
    await pickPO(t, PO_USD);
    t.els.rcReceiptRate.value = '57.05';
    t.run('collectItems = function () { return [{ itemId: "ITM-1", itemNo: "RAD-10", itemName: "Torque wrench", qty: 2, price: 500 }]; };');
    await t.run('saveReceiving()');
    ok('  the new order\'s USD PO sends the rate typed for the day', t.posts('createReceiving')[1].receiptRate === 57.05, t.posts('createReceiving')[1]);
    ok('after saving the label is plain again', t.label.textContent === 'Exchange rate on the day received' && t.els.rcRateHint.hidden === true);
  }

  sec('R3 · receiving: which shipment');
  const SHIPS = [{ shipmentId: 'SHP-0007', poNo: 'PO-USD', eta: '2027-01-10', awb: '157-1234' }, { shipmentId: 'SHP-0008', poNo: 'PO-USD', eta: '2027-01-20', awb: '' }];
  const NEEDS_SHIP = { success: false, needsShipment: SHIPS, message: 'Which shipment did these goods come on? SHP-0007 (AWB 157-1234), SHP-0008.' };
  async function rcSave(replies, reason) {
    const t = rc(true);
    if (reason !== undefined) t.ctx.__reason = reason;
    let n = 0;
    t.ctx.__srv.createReceiving = () => replies[n++] || { success: true, mrNo: 'MR-9', message: 'Materials received.' };
    await t.boot(); await tick();
    await pickPO(t, PO_USD);
    t.run('collectItems = function () { return [{ itemId: "ITM-1", itemNo: "RAD-10", itemName: "Torque wrench", qty: 2, price: 500 }]; }; loadReceiving = function () { return Promise.resolve(); };');
    t.saving = t.run('saveReceiving()');
    for (let i = 0; i < 20 && !t.overlay && t.ctx.__asked.length === 0; i++) await tick();
    return t;
  }
  {
    const t = await rcSave([NEEDS_SHIP]);
    const h = t.overlay && t.overlay.innerHTML;
    ok('an in-page window asks which shipment (no native prompt)', !!h && /<h3 id="rcChoiceTitle">Which shipment did these goods come on\?<\/h3>/.test(h) &&
       /2 shipments of this order could carry PO-USD\. Pick the one the goods arrived on\./.test(h), h);
    ok('  one full-width button per shipment, with its PO, ETA and AWB', /data-choice="shp:SHP-0007"><b>SHP-0007<\/b><span[^>]*>PO PO-USD · ETA 2027-01-10 · AWB 157-1234<\/span>/.test(h) &&
       /data-choice="shp:SHP-0008"><b>SHP-0008<\/b><span[^>]*>PO PO-USD · ETA 2027-01-20<\/span>/.test(h), h);
    ok('  and a Go back the phone sheet can find', /btn btn-secondary rc-close" data-choice="back">Go back</.test(h));
    t.choose('shp:SHP-0008'); await t.saving;
    const sent = t.posts('createReceiving');
    ok('the pick goes again as shipmentId, same receiving, same clientRef', sent.length === 2 && sent[1].shipmentId === 'SHP-0008' &&
       sent[1].clientRef === sent[0].clientRef && sent[1].receiptRate === 56.2 && sent[1].poNo === 'PO-USD', sent);
    ok('  and it is received', /Materials received\. \(MR-9\)/.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
  }
  {
    const t = await rcSave([NEEDS_SHIP]);
    t.choose('back'); await t.saving;
    ok('Go back: nothing more is sent, and the page says why', t.posts('createReceiving').length === 1 &&
       t.els.formMsg.textContent === 'Not received yet: choose the shipment these goods came on.', t.els.formMsg.textContent);
  }

  sec('R4 · receiving: an unapproved PO needs a reason');
  const NEEDS_REASON = { success: false, needsReason: 'unapprovedPO', message: 'PO-USD is Pending, not Approved. To save anyway, give the reason (at least 10 characters); it is recorded.',
    problems: [{ rule: 'unapprovedPO', ref: 'PO-USD', expected: 'Approved', entered: 'Pending', kind: 'text', message: 'PO-USD is Pending, not Approved.' }] };
  {
    const t = await rcSave([NEEDS_SHIP, NEEDS_REASON]);
    t.choose('shp:SHP-0007'); await t.saving;
    const sent = t.posts('createReceiving');
    ok('flow-reason.js is fetched on first need', t.ctx.__libs.join() === 'js/flow-reason.js', t.ctx.__libs);
    ok('  the shared reason dialog is asked with the server\'s problems', t.ctx.__asked.length === 1 && t.ctx.__asked[0].problems[0].rule === 'unapprovedPO');
    ok('  and the same receiving goes again with the reason, keeping the shipment and the clientRef', sent.length === 3 &&
       sent[2].overrideReason === 'PO approval is on its way from Neil' && sent[2].shipmentId === 'SHP-0007' && sent[2].clientRef === sent[0].clientRef, sent);
  }
  {
    const t = await rcSave([NEEDS_REASON], null);
    await t.saving;
    ok('cancelling the reason: nothing more is sent, the page says not saved', t.posts('createReceiving').length === 1 && /^Not saved\. PO-USD is Pending, not Approved\./.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
  }

  sec('R5 · A427: one checklist, one save (FlowAPI 206)');
  const ASKS = { success: false, message: 'Answer these before PO-USD is received.', asks: [
    { kind: 'docs', docs: ['Supplier sales invoice'], message: 'Before receiving PO-USD into inventory, attach: Supplier sales invoice.' },
    { kind: 'alreadyReceived', priorMrNo: 'MR-1', message: 'PO-USD was already received on MR-1.' },
    { kind: 'shipment', choose: [{ shipmentId: 'SHP-0007' }, { shipmentId: 'SHP-0008' }], message: 'Which shipment did these goods come on?' },
    { kind: 'reason', problems: [{ rule: 'unapprovedPO', message: 'PO-USD is Pending, not Approved.' }], message: 'PO-USD is Pending, not Approved.' }] };
  async function rcCk(answer, sameDay) {
    const t = rc(true); let n = 0;
    t.ctx.__srv.createReceiving = (q) => (n++ === 0 ? ASKS : { success: true, mrNo: 'MR-9', drNo: q.deliverSameDay ? 'DR-0042' : undefined,
      message: q.deliverSameDay ? 'Materials received. Delivery DR-0042 recorded: attach the signed receipt to it before invoicing.' : 'Materials received.' });
    await t.boot(); await tick();
    await pickPO(t, PO_USD);
    t.run('collectItems = function () { return [{ itemId: "ITM-1", itemNo: "RAD-10", itemName: "Torque wrench", qty: 2, price: 500 }]; }; loadReceiving = function () { return Promise.resolve(); };');
    t.ctx.__ck = answer; t.ctx.__ckSeen = [];
    t.run('rcChecklist = function (asks, prev) { __ckSeen.push(asks); return Promise.resolve(__ck); };');
    if (sameDay) Object.assign(t.els, { rcSameBlock: { hidden: false }, rcSameDay: { getAttribute: () => 'true', setAttribute() {} }, rcSameDr: { value: 'DR-0042' }, rcSameBy: { value: 'J. Cruz' } });
    await t.run('saveReceiving()');
    return t;
  }
  {
    const t = await rcCk({ confirmNoDocs: true, additional: true, shipmentId: 'SHP-0008', overrideReason: 'Director approved by phone' });
    const sent = t.posts('createReceiving');
    ok('the module is on the page, not fetched (A428: the checklist never waits for it)', !t.ctx.__libs.includes('js/flow-receiving-o2c.js') && t.run('typeof rcChecklist') === 'function', t.ctx.__libs);
    ok('the first save asks everything at once (collect)', sent[0] && sent[0].collect === true, sent[0]);
    ok('  all four questions reach ONE window', t.ctx.__ckSeen.length === 1 && t.ctx.__ckSeen[0].map(a => a.kind).join() === 'docs,alreadyReceived,shipment,reason', t.ctx.__ckSeen);
    ok('  and ONE more save carries every answer, same clientRef', sent.length === 2 && sent[1].confirmNoDocs === true && sent[1].additional === true &&
       sent[1].shipmentId === 'SHP-0008' && sent[1].overrideReason === 'Director approved by phone' && sent[1].clientRef === sent[0].clientRef, sent);
    ok('  received, and the message is still on screen after the form reset', /Materials received\. \(MR-9\)/.test(t.els.formMsg.textContent) && t.els.formMsg.style.display === 'block', t.els.formMsg);
    ok('  no same-day fields sent while the switch is off', !('deliverSameDay' in sent[1]), sent[1]);
  }
  {
    const t = await rcCk(null);
    ok('Go back: nothing more is sent, the page says nothing was saved', t.posts('createReceiving').length === 1 && /^Not received yet: nothing was saved\./.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
  }
  {
    const t = await rcCk({ attach: ['Supplier sales invoice'] });
    ok('"Attach them now": nothing more is sent, the page says what to attach', t.posts('createReceiving').length === 1 && /^Attach Supplier sales invoice/.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
  }
  {
    const t = await rcCk({ confirmNoDocs: true, additional: true, shipmentId: 'SHP-0007', overrideReason: 'Director approved by phone' }, true);
    const sent = t.posts('createReceiving');
    ok('delivered the same day: both saves carry the delivery (number and who received it)', sent.length === 2 && sent.every(s => s.deliverSameDay === true && s.deliveryDrNo === 'DR-0042' && s.deliveryReceivedBy === 'J. Cruz'), sent);
    ok('  and the next step (attach the signed receipt) stays as a toast', t.ctx.__toasts.some(x => /DR-0042 recorded: attach the signed receipt/.test(x.t)), t.ctx.__toasts);
  }

  /* ═════════════════════════════════ I · invoices ═════════════════════════════════ */
  const SO_NEW = { soNo: 'SO-NEW', orderWay: 'new', customer: 'ACME CORP', total: 30000, vatType: 'VAT-12', date: '2027-01-04', items: [
    { itemId: 'ITM-1', itemNo: 'RAD-10', itemName: 'Torque wrench', qty: 2, price: 10000 },
    { itemId: '', itemNo: 'N/A', itemName: 'Hydraulic hose 3m', qty: 4, price: 2500 }] };
  const SO_OLD = Object.assign({}, SO_NEW, { soNo: 'SO-OLD', orderWay: 'legacy' });
  const DRS = [
    { drNo: 'DR-0001', soNo: 'SO-NEW', date: '2027-01-08', receivedBy: 'J. Cruz', status: 'Delivered', signedOnFile: true, invoices: ['INV-0101'],
      items: [{ itemId: 'ITM-1', itemNo: 'RAD-10', itemName: 'Torque wrench', qty: 1 }] },
    { drNo: 'DR-0002', soNo: 'SO-NEW', date: '2027-01-12', receivedBy: '', status: 'Delivered', signedOnFile: false, invoices: [],
      items: [{ itemId: 'ITM-1', itemNo: 'RAD-10', itemName: 'Torque wrench', qty: 1 }, { itemId: '', itemNo: 'N/A', itemName: 'hydraulic HOSE 3m ', qty: 4 }] },
    { drNo: 'DR-0003', soNo: 'SO-NEW', date: '2027-01-09', receivedBy: '', status: 'Void', signedOnFile: true, invoices: [], items: [] }];
  const INVS = [{ invNo: 'INV-0101', soNo: 'SO-NEW', date: '2027-01-08', customer: 'ACME CORP', totalSales: 10000, totalCOGS: 6000, vat: 1200, totalDue: 11200, items: [{}] }];
  function iv(o2c, session, srv) {
    return boot('flow-invoices.html', IV, session || ACC, Object.assign({
      getSalesOrders: { success: true, o2c: o2c || undefined, data: [SO_NEW, SO_OLD] }, getInventory: { success: true, data: [] },
      getInvoices: { success: true, data: INVS }, getDeliveries: { success: true, data: DRS },
      getARAging: { success: true, o2c: o2c || undefined, data: [{ arNo: 'AR-1', invNo: 'INV-0101', clientReceived: o2c ? '2027-01-09' : undefined }] }
    }, srv || {}));
  }
  async function pickSO(t, so) { t.els.loadSO.value = so.soNo; t.run('loadFromSO()'); await tick(); }
  const qtys = (t) => t.rows().map(r => Number(r.querySelector('.qty').value));
  async function issue(t, reply) {
    t.els.customer.value = 'ACME CORP';
    t.ctx.__srv.createInvoice = reply || { success: true, invNo: 'INV-0102', message: 'Invoice issued.' };
    t.run('loadInvoices = function () { return Promise.resolve(); }; loadInventory = function () { return Promise.resolve(); };');
    await t.run('saveInvoice()');
    return t.posts('createInvoice');
  }

  sec('I1 · invoices, switch off: as before');
  {
    const t = iv(false);
    await t.boot();
    ok('the switch is read from getSalesOrders: off, and js/flow-invoices-o2c.js is not fetched', t.run('ivO2c') === false && t.ctx.__libs.length === 0 && t.run('typeof ivDrLoad') === 'undefined');
    t.run("hxListSet('listContainer', { period: 'all' })");   // A432 — the list opens on this month; the fixtures are in 2027
    const list = t.els.listContainer.innerHTML;
    ok('the list has no "Client received" column and the receivables are not read', /<th class="num">Total due<\/th><th class="hx-l-act">/.test(list) && !/Client received/.test(list) && !t.calls.includes('getARAging'), t.calls);
    ok('  each row ends with its one action (Docs) and the More menu; no field in a row (A432)', /<td class="hx-l-act"><button type="button" class="hx-l-main"[^>]*>Docs<\/button><button type="button" class="hx-l-more"/.test(list) && !/<input/.test(list.split('<tbody>')[1] || ''), list.slice(-900));
    await pickSO(t, SO_NEW);
    ok('even an order marked new: no deliveries read, no picker built', !t.calls.includes('getDeliveries') && !t.els.ivDrBlock && !t.els.ivO2cStyle);
    const sent = await issue(t);
    ok('the invoice goes as before, with no drNo', sent.length === 1 && !('drNo' in sent[0]) && sent[0].soNo === 'SO-NEW', sent);
  }

  sec('I2 · a delivery\'s quantities onto the order\'s lines');
  {
    const t = iv(true);
    t.run('loadLib("js/flow-invoices-o2c.js")');
    const r = (lines, items) => JSON.parse(t.run('JSON.stringify(ivDrQtys(' + JSON.stringify(lines) + ', ' + JSON.stringify(items) + '))'));
    let x = r(SO_NEW.items, DRS[1].items);
    ok('by Item ID, and by name (case and spaces aside) when a line has none', x.qtys.join() === '1,4' && x.unmatched.length === 0, x);
    x = r(SO_NEW.items, [{ itemId: 'ITM-9', itemName: 'Torque wrench', qty: 1 }, { itemName: 'Gasket', qty: 2 }]);
    ok('another Item ID is not the same item; what fits no line is named', x.qtys.join() === '0,0' && x.unmatched.join('|') === 'Torque wrench|Gasket', x);
    x = r([{ itemId: 'A', qty: 2 }, { itemId: 'B', qty: 1 }, { itemId: 'A', qty: 3 }], [{ itemId: 'A', qty: 4 }]);
    ok('a line the order repeats fills in turn up to what it ordered', x.qtys.join() === '2,0,2', x);
    x = r([{ itemId: 'A', qty: 1 }, { itemId: 'A', qty: 1 }], [{ itemId: 'A', qty: 5 }]);
    ok('  the last of them takes what is left', x.qtys.join() === '1,4', x);
  }

  sec('I3 · invoices, switch on: the order\'s deliveries');
  {
    const t = iv(true);
    await t.boot();
    ok('the switch is on, and js/flow-invoices-o2c.js is fetched once', t.run('ivO2c') === true && t.ctx.__libs.join() === 'js/flow-invoices-o2c.js' && t.run('typeof ivDrLoad') === 'function');
    await pickSO(t, SO_OLD);
    ok('a legacy order reads no deliveries and builds no picker', !t.calls.includes('getDeliveries') && !t.els.ivDrBlock);
    await pickSO(t, SO_NEW);
    const q = t.params.filter(x => x.action === 'getDeliveries');
    ok('a new order reads its own deliveries', q.length === 1 && q[0].params.soNo === 'SO-NEW');
    const box = t.els.ivDrBlock, h = box && box.innerHTML;
    ok('the picker sits above the lines, styled once', !!box && box.hidden === false && !!t.els.ivO2cStyle && /<b>Delivery receipt<\/b>/.test(h));
    ok('  live deliveries only (the void one is left out)', /DR-0001/.test(h) && /DR-0002/.test(h) && !/DR-0003/.test(h));
    ok('  each with its date, who received it and its lines', /<b>DR-0001<\/b> · 2027-01-08 · received by J\. Cruz<small>1 × Torque wrench<\/small>/.test(h) &&
       /<b>DR-0002<\/b> · 2027-01-12<small>1 × Torque wrench · 4 × hydraulic HOSE 3m <\/small>/.test(h), h);
    ok('  whether the signed receipt is on file (else an Attach)', /DR-0001[\s\S]*?Signed receipt on file/.test(h) &&
       /DR-0002[\s\S]*?No signed receipt yet<\/span><button type="button" class="link-btn" data-dr="DR-0002" onclick="ivDrAttach\(this\.dataset\.dr\)">Attach<\/button>/.test(h));
    ok('  and whether it is already billed', /Billed on INV-0101/.test(h) && /DR-0002[\s\S]*?Not billed yet/.test(h));
    /* A429 — one delivery is waiting to be billed (DR-0001 is on INV-0101): it is the one this invoice bills, so it
       is picked for the person, its lines filled. They can still pick another, or none. */
    ok('  plus "No delivery receipt"', /<b>No delivery receipt<\/b>/.test(h));
    ok('the one delivery not yet billed is picked for them (A429)', t.run('ivDrNo') === 'DR-0002' &&
       /ivdr-row on"><label><input type="radio" name="ivDr" value="DR-0002" checked/.test(h) && /Lines filled from DR-0002\./.test(h), h);
    ok('  and its quantities fill the invoice', qtys(t).join() === '1,4', qtys(t));
    t.run('ivDrAttach("DR-0002")');
    ok('Attach opens the delivery\'s Documents window for the signed receipt', JSON.stringify(t.ctx.__docs[0]) === JSON.stringify(['Delivery', 'DR-0002', 'Delivery DR-0002', 'delivered_client']), t.ctx.__docs);
  }

  sec('I4 · picking a delivery fills the invoice');
  {
    const t = iv(true);
    await t.boot();
    await pickSO(t, SO_NEW);
    t.run('ivDrPick("DR-0001")');
    let h = t.els.ivDrBlock.innerHTML;
    ok('DR-0001: one torque wrench, the hose line at 0', qtys(t).join() === '1,0', qtys(t));
    ok('  the totals follow', t.els.totalSales.textContent === '10,000.00', t.els.totalSales.textContent);
    ok('  it is marked picked, and the note says it is already billed', /ivdr-row on"><label><input type="radio" name="ivDr" value="DR-0001" checked/.test(h) &&
       /Lines filled from DR-0001\. Lines not on it are at 0 and stay off the invoice\. It is already billed, so saving asks for the reason\./.test(h), h);
    t.run('ivDrPick("DR-0002")');
    h = t.els.ivDrBlock.innerHTML;
    ok('DR-0002: the wrench and four hoses (matched by name)', qtys(t).join() === '1,4', qtys(t));
    ok('  the note asks for its signed receipt', /flow-guide-line bad[\s\S]*Attach its signed receipt before issuing the invoice\./.test(h));
    let sent = await issue(t);
    ok('the invoice names the delivery: drNo DR-0002, both lines', sent.length === 1 && sent[0].drNo === 'DR-0002' && JSON.parse(sent[0].items).map(i => i.qty).join() === '1,4', sent);
    ok('after the save the picker is cleared', t.run('ivDrNo') === null && t.els.ivDrBlock.hidden === true);

    await pickSO(t, SO_NEW);
    t.run('ivDrPick("DR-0001")'); t.run('ivDrPick("")');
    h = t.els.ivDrBlock.innerHTML;
    ok('"No delivery receipt" puts the order\'s quantities back and warns of the reason', qtys(t).join() === '2,4' &&
       /value="" checked/.test(h) && /DR-0002 is not billed yet: an invoice for goods must name the delivery it bills\./.test(h), h);
    /* A430 — "No delivery receipt" first checks what has come in (the cost steps), and holds the save until it knows */
    ok('  A430: while the cost steps are on their way the save waits ("Checking what has come in…")', t.run('ivDrHold()') === 'Checking what has come in…', t.run('ivDrHold()'));
    for (let k = 0; k < 6; k++) await tick();
    ok('  and lets go once the answer is in (this server sends no steps: the save asks, as before)', t.run('ivDrHold()') === '', t.run('ivDrHold()'));
    sent = await issue(t);
    ok('  and the invoice goes without a drNo', sent.length === 2 && !('drNo' in sent[1]), sent[1]);
  }

  sec('I4b · billing a delivery twice asks the reason (the shared dialog), same invoice again');
  {
    const t = iv(true);
    t.run('flowVersionAtLeast = function () { return Promise.resolve(false); };');
    await t.boot();
    t.run(fs.readFileSync(D + 'js/flow-reason.js', 'utf8'));   // the page loads it with a <script> tag
    t.run('flowAskReason = function (res) { __asked.push(res); return Promise.resolve(__reason); };');
    ok('(a backend that fails the safeguards version check: only the switch opens the dialog)', t.run('ivSg') === false);
    await pickSO(t, SO_NEW);
    t.run('ivDrPick("DR-0001")');
    let n = 0;
    const sent = await issue(t, () => n++ ? { success: true, invNo: 'INV-0103', message: 'Invoice issued.' } :
      { success: false, needsReason: 'deliveryBilledTwice', message: 'DR-0001 is already billed on INV-0101. To save anyway, give the reason.',
        problems: [{ rule: 'deliveryBilledTwice', ref: 'DR-0001', kind: 'text', message: 'DR-0001 is already billed on INV-0101.' }] });
    ok('the reason dialog is asked', t.ctx.__asked.length === 1 && t.ctx.__asked[0].needsReason === 'deliveryBilledTwice');
    ok('  and the same invoice goes again with it: drNo and clientRef kept', sent.length === 2 && sent[1].overrideReason === 'PO approval is on its way from Neil' &&
       sent[1].drNo === 'DR-0001' && sent[1].clientRef === sent[0].clientRef, sent);
  }

  sec('I5 · a missing signed receipt opens the delivery\'s documents');
  {
    const t = iv(true);
    await t.boot();
    await pickSO(t, SO_NEW);
    t.run('ivDrPick("DR-0002")');
    const MISSING = { success: false, missingDocs: ['Signed delivery receipt for delivery DR-0002'], drNo: 'DR-0002',
      message: 'Before invoicing SO-NEW, attach: Signed delivery receipt for delivery DR-0002. (Docs → the delivery DR-0002.)' };
    const sent = await issue(t, MISSING);
    ok('the refusal opens DR-0002\'s Documents window on the signed receipt type', sent.length === 1 &&
       JSON.stringify(t.ctx.__docs[0]) === JSON.stringify(['Delivery', 'DR-0002', 'Delivery DR-0002', 'delivered_client']), t.ctx.__docs);
    ok('  and says what to do', /Signed delivery receipt for delivery DR-0002[\s\S]*Attach it, then issue the invoice again\.$/.test(t.els.formMsg.textContent), t.els.formMsg.textContent);
  }

  sec('I6 · the day the client received each invoice');
  {
    const t = iv(true);
    await t.boot();
    t.run("hxListSet('listContainer', { period: 'all' })");
    const list = t.els.listContainer.innerHTML;
    ok('the receivables are read for it', t.calls.includes('getARAging'));
    ok('a "Client received" column, before the actions', /Client received<\/span><\/th><th class="hx-l-act">/.test(list), list.slice(0, 900));
    ok('  the row shows the date as text (the field is in the detail view, A432)', /<td class=" hx-l-nophone">2027-01-09<\/td>/.test(list) && !/<input/.test(list.split('<tbody>')[1] || ''), list);
    const cell = t.run('ivRcvdCell')(t.run('hxListRows')('listContainer').filter(v => v.invNo === 'INV-0101')[0]);
    ok('accounting gets a date field with the date on file, not before the invoice nor after today',
       /<input type="date" class="ivrc" value="2027-01-09" min="2027-01-08" max="\d{4}-\d{2}-\d{2}" data-inv="INV-0101" aria-label="Client received INV-0101 on" onchange="ivSetReceived\(this\)">/.test(cell), cell);
    t.ctx.__srv.setInvoiceReceived = (q) => ({ success: true, invNo: q.invNo, receivedDate: q.date, message: 'Received ' + q.date + '; due 2027-02-10.' });
    const el = { value: '2027-01-11', disabled: false, getAttribute: () => 'INV-0101' };
    await t.run('ivSetReceived')(el);
    ok('a change saves it: setInvoiceReceived { invNo, date }', JSON.stringify(t.posts('setInvoiceReceived')) === JSON.stringify([{ invNo: 'INV-0101', date: '2027-01-11' }]), t.posts('setInvoiceReceived'));
    ok('  and says so (with the due date that followed)', t.ctx.__toasts.some(x => x.t === 'INV-0101: Received 2027-01-11; due 2027-02-10.' && x.tone === 'ok'), t.ctx.__toasts);
    t.ctx.__srv.setInvoiceReceived = { success: false, message: 'The received date cannot be in the future.' };
    el.value = '2027-03-01';
    await t.run('ivSetReceived')(el);
    ok('a refusal puts the saved date back and says why', el.value === '2027-01-11' && t.ctx.__toasts.some(x => /cannot be in the future/.test(x.t) && x.tone === 'error'), el);
    el.value = '';
    await t.run('ivSetReceived')(el);
    ok('a cleared field is not sent (a received date is changed, never cleared)', el.value === '2027-01-11' && t.posts('setInvoiceReceived').length === 2);
  }
  {
    const t = iv(true, MGT);
    await t.boot();
    t.run("hxListSet('listContainer', { period: 'all' })");
    const list = t.els.listContainer.innerHTML;
    const cell = t.run('ivRcvdCell')(t.run('hxListRows')('listContainer').filter(v => v.invNo === 'INV-0101')[0]);
    ok('management reads the date, with no field', /<td class=" hx-l-nophone">2027-01-09<\/td>/.test(list) && !/type="date"/.test(list) && !/type="date"/.test(cell), list);
  }

  sec('I7 · switch on, but the module could not be fetched: the page works as before');
  {
    const t = iv(true);
    t.run('loadLib = function (u) { __libs.push(u); return Promise.reject(new Error("Failed to load " + u)); };');
    await t.boot();
    const list = t.els.listContainer.innerHTML;
    ok('no "Client received" column, no receivables read', !/Client received/.test(list) && !t.calls.includes('getARAging'));
    await pickSO(t, SO_NEW);
    ok('no deliveries read, no picker', !t.calls.includes('getDeliveries') && !t.els.ivDrBlock);
    const sent = await issue(t);
    ok('the invoice still goes (the server asks its reason for a missing delivery)', sent.length === 1 && !('drNo' in sent[0]));
  }

  console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' passed') + '\n');
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
