/* A429 — after the round 4 live test on FlowAPI 207 (Neil's answers of 14 Dec 2026: A new way by the order's
 * date too, B refuse, C one tap, D yes).
 *
 * Run:  node tests/flow/o2c-round4.js
 *
 * Pinned, on the real FlowAPI.gs over an in-memory book:
 *   A  an order DATED on or after the cutover is a new order even when typed in before it
 *   2  a goods invoice with no delivery named is refused while a delivery waits to be billed
 *   B  goods not yet received are never billed without a delivery (no reason opens it); received goods still can be
 *   4  a line with no quantity is refused; a ₱0 price is asked once
 *   D  a date after today, or more than 31 days back, is asked once; an edit that keeps its date is not asked
 *   C  one cheque on another invoice of the same client: the answer carries `quick`, and that one tap saves
 *      the reason a page sends ahead (overrideRules) never covers a problem the person was not shown
 *   speed  each tab a save does not write is read once; the save leaves every sheet exactly as with the memo off;
 *          the order sheet comes in one read and the delivery save carries it; every answer says its own time
 */
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' };
const ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
const WHY = 'test reason long enough';
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function book(settings) {
  return {
    FlowSettings: [{ Key: 'o2c', Value: 'on' }, { Key: 'itemStrictMatch', Value: 'on' }, { Key: 'safeguards', Value: 'on' }].concat(settings || []),
    Inventory: [{ 'Item No': 'GP-7', 'Description': 'Gear pump', 'Available Balance': 0, 'Purchase Price/Unit': 0, 'Shipping Cost/Unit': 0,
                  'Landed Cost/Unit': 0, 'Total Landed Cost': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00007' }],
    ItemDetails: [], SalesOrders: [], SalesOrderItems: [], PurchaseOrders: [], PurchaseOrderItems: [], APAging: [], Shipments: [],
    PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }, { 'Customer': 'BETA', 'Payment Terms': '30 days' }],
    MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [], ARAging: [], Collections: [], Journal: [], ActivityLog: [],
    SOCostDetails: [], Documents: [], Overrides: []
  };
}
const L = (q, p) => JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', itemId: 'ITM-00007', qty: q, price: p }]);
const soP = (no, date, more) => Object.assign({ soNo: no, customer: 'ACME', vatType: 'VAT-12', date, items: L(2, 20000) }, ADM, more || {});

/* ── A · the order's way ─────────────────────────────────────────────────────────────────────────── */
sec('A. an order dated on or after the cutover is a new order');
{
  const store = book(), ctx = load(undefined, store);   // o2cStart defaults to 2027-01-01; today is before it
  let r = call(ctx, 'createSalesOrder', soP('SO-A1', '2027-01-04', { confirmSoDate: true }));
  ok('dated 4 Jan 2027, typed in today: recorded the new way', r.success && r.orderWay === 'new' &&
     (store.OrderMode || []).some(m => m['SO No'] === 'SO-A1' && m.Mode === 'new' && /Dated on or after 2027-01-01/.test(m.Note || m.Notes || JSON.stringify(m))), [r, store.OrderMode]);
  r = call(ctx, 'createSalesOrder', soP('SO-A2', TODAY));
  ok('dated today (before the cutover): the old way, as before', r.success && !r.orderWay && !(store.OrderMode || []).some(m => m['SO No'] === 'SO-A2'), r);
  r = call(ctx, 'createSalesOrder', soP('SO-A3', '2026-12-31', { confirmSoDate: true }));
  ok('dated 31 Dec 2026: the old way', r.success && !r.orderWay, r);
}

/* ── 4 and D · the order's lines and date ────────────────────────────────────────────────────────── */
sec('4 / D. quantity, ₱0 price and the order date');
{
  const store = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), ctx = load(undefined, store);
  let r = call(ctx, 'createSalesOrder', soP('SO-Q0', TODAY, { items: L(0, 20000) }));
  ok('quantity 0 is refused, and nothing is written', !r.success && !r.needsConfirm && /quantity above 0/.test(r.message) && /line 1 \(Gear pump\)/.test(r.message) &&
     !store.SalesOrders.length, r);
  r = call(ctx, 'createSalesOrder', soP('SO-Q0', TODAY, { items: JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', qty: '', price: 5 }]) }));
  ok('  a blank quantity too', !r.success && /quantity above 0/.test(r.message), r);
  r = call(ctx, 'createSalesOrder', soP('SO-P0', TODAY, { items: L(2, 0) }));
  ok('a ₱0 price is asked once, with a plain yes', !r.success && r.needsConfirm === 'zeroPrice' && /free of charge/.test(r.message) && !store.SalesOrders.length, r);
  r = call(ctx, 'createSalesOrder', soP('SO-P0', TODAY, { items: L(2, 0), confirmZeroPrice: true }));
  ok('  and saves on the yes', r.success, r);
  r = call(ctx, 'createSalesOrder', soP('SO-F1', day(20)));
  ok('a date after today is asked once', !r.success && r.needsConfirm === 'soDate' && /after today/.test(r.message) && /ask for a reason/.test(r.message), r);
  r = call(ctx, 'createSalesOrder', soP('SO-F1', day(20), { confirmSoDate: true }));
  ok('  and saves on the yes', r.success, r);
  r = call(ctx, 'createSalesOrder', soP('SO-B1', day(-40)));
  ok('a date in an earlier month is asked once (A430: by the month)', !r.success && r.needsConfirm === 'soDate' && /in a month before this one/.test(r.message), r);
  r = call(ctx, 'createSalesOrder', soP('SO-B2', new Date().toISOString().slice(0, 8) + '01'));
  ok('  the 1st of this month is not asked', r.success, r);
  r = call(ctx, 'createSalesOrder', soP('SO-B1', day(-40), { confirmSoDate: true }));
  ok('  40 days back saves on the yes', r.success, r);
  r = call(ctx, 'updateSalesOrder', soP('SO-B1', day(-40), { items: L(3, 20000) }));
  ok('an edit that keeps the old date is not asked again', r.success, r);
  r = call(ctx, 'updateSalesOrder', soP('SO-B1', day(-50), { items: L(3, 20000) }));
  ok('  an edit to another old date is', !r.success && r.needsConfirm === 'soDate', r);
  r = call(ctx, 'updateSalesOrder', soP('SO-B1', day(-40), { items: L(0, 20000) }));
  ok('an edit to quantity 0 is refused', !r.success && /quantity above 0/.test(r.message), r);
  // an order that already holds a 0-quantity line (made before this rule) still saves
  store.SalesOrderItems.filter(x => x['SO No'] === 'SO-B2').forEach(x => { x.Qty = 0; });
  r = call(ctx, 'updateSalesOrder', soP('SO-B2', new Date().toISOString().slice(0, 8) + '01', { items: L(0, 20000) }));   // A430: SO-B2's own date
  ok('  but an order that already held a 0-quantity line still saves', r.success, r);
}

/* ── 2 and B · the invoice and its delivery ──────────────────────────────────────────────────────── */
sec('2 / B. a new order\'s goods invoice and its delivery');
{
  const store = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), ctx = load(undefined, store);
  const inv = (soNo, ref, more) => call(ctx, 'createInvoice', Object.assign({ soNo, customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12',
    createdBy: 'Ana', items: L(2, 20000), clientRef: ref }, ACC, more || {}));
  const po = (soNo, poNo) => { const r = call(ctx, 'createPurchaseOrder', Object.assign({ poNo, soNo, supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, items: L(2, 12000) }, ACC));
    store.PurchaseOrders.find(x => x['PO No'] === poNo).Status = 'Approved'; return r; };
  const rcv = (poNo) => call(ctx, 'createReceiving', Object.assign({ poNo, supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, confirmNoDocs: true, confirmUnpaid: true,
    overrideReason: WHY, items: L(2, 12000) }, ACC));

  call(ctx, 'createSalesOrder', soP('SO-N1', TODAY)); po('SO-N1', 'PO-N1');
  let r = inv('SO-N1', 'i1');
  ok('B. goods not received, no delivery: refused before any document is asked for', !r.success && !r.missingDocs && !r.needsReason &&
     /2 × Gear pump have not been received for SO-N1/.test(r.message) && /cannot be invoiced without a delivery/.test(r.message), r);
  r = inv('SO-N1', 'i1', { confirmNoDocs: true, overrideReason: 'the client asked for the invoice first' });
  ok('  no reason opens it', !r.success && !r.needsReason && /cannot be invoiced without a delivery/.test(r.message) && !store.Invoices.length, r);

  call(ctx, 'createSalesOrder', soP('SO-N0', TODAY));   // no PO at all
  r = inv('SO-N0', 'i0', { confirmNoDocs: true, overrideReason: WHY });
  ok('  an order with no PO says so', !r.success && /no PO gives a cost/.test(r.message) && !store.Invoices.length, r);

  ok('the goods arrive', rcv('PO-N1').success);
  r = inv('SO-N1', 'i1', { confirmNoDocs: true });
  ok('B. received goods, no delivery: still a typed reason', !r.success && r.needsReason === 'invoiceWithoutDelivery', r);

  const d = call(ctx, 'createDelivery', Object.assign({ soNo: 'SO-N1', date: TODAY, receivedBy: 'Mara', clientRef: 'd1',
    items: JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', itemId: 'ITM-00007', qty: 2 }]) }, ADM));
  ok('a delivery is recorded', d.success && d.drNo, d);
  r = inv('SO-N1', 'i1', { confirmNoDocs: true, overrideReason: WHY });
  ok('2. a delivery waits to be billed: an invoice naming none is refused, whatever the reason', !r.success && !r.needsReason &&
     new RegExp('Delivery ' + d.drNo + ' of SO-N1 is not billed yet\\. Pick the delivery this invoice bills\\.').test(r.message) && !store.Invoices.length, r);
  r = inv('SO-N1', 'i1', { drNo: d.drNo, confirmNoDocs: true });
  ok('  naming it saves', r.success && r.invNo, r);

  sec('speed: the order sheet in one read, and the delivery save carries it');
  ok('createDelivery answers with the order as it now stands', d.order && d.order.success && d.order.lines[0].delivered === 2 &&
     (d.order.deliveries || []).some(x => x.drNo === d.drNo) && Array.isArray(d.order.receivers), d.order);
  const o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-N1', withDeliveries: 1 }, ACC));
  ok('getO2COrder with withDeliveries returns the deliveries and who receives', o.success && o.deliveries.length === 1 && o.deliveries[0].invoices.length === 1 &&
     o.receivers[0] === 'Mara', o);
  const plain = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-N1' }, ACC));
  ok('  without it the answer is the 207 one', plain.success && plain.deliveries === undefined, Object.keys(plain));
  ok('every answer says how long the server took', typeof o._ms === 'number' && o._ms >= 0 && typeof d._ms === 'number', [o._ms, d._ms]);
}

/* ── C · one cheque, several invoices ────────────────────────────────────────────────────────────── */
sec('C. one cheque for several invoices of one client');
{
  const store = book([{ Key: 'o2cStart', Value: '2030-01-01' }]), ctx = load(undefined, store);   // old-way orders: the rule is the same
  const mk = (n, cust) => { call(ctx, 'createSalesOrder', Object.assign(soP('SO-C' + n, TODAY), { customer: cust }));
    return call(ctx, 'createInvoice', Object.assign({ soNo: 'SO-C' + n, customer: cust, date: TODAY, vatRate: 12, vatType: 'VAT-12', createdBy: 'Ana',
      items: L(2, 20000), clientRef: 'ci' + n, confirmNoDocs: true, confirmShort: true, overrideReason: WHY }, ACC)); };
  const a = mk(1, 'ACME'), b = mk(2, 'ACME'), c = mk(3, 'BETA');
  ok('three invoices', a.success && b.success && c.success, [a, b, c]);
  /* amt is what the payment settles; the EWT (1% of the before-VAT amount) is entered as expected, so only the cheque rule speaks */
  const col = (ar, amt, ref, more) => { const ewt = Math.round(amt / 1.12 * 0.01 * 100) / 100;
    return call(ctx, 'recordCollection', Object.assign({ arNo: ar, amount: Math.round((amt - ewt) * 100) / 100, ewt, date: TODAY, method: 'Cheque', chequeNo: '100234',
      reference: '', confirmNoDocs: true, clientRef: ref }, ACC, more || {})); };
  let r = col(a.arNo, 10000, 'c1');
  ok('the first use of cheque 100234 saves', r.success, r);
  r = col(b.arNo, 10000, 'c2');
  const q = r.problems && r.problems[0] && r.problems[0].quick;
  ok('on another invoice of the same client: asked, and the answer carries the one-tap reason', !r.success && r.needsReason === 'duplicateReference' &&
     /^One cheque for several invoices: same cheque as /.test(q || ''), r);
  r = col(b.arNo, 10000, 'c2', { overrideReason: q, overrideRules: 'duplicateReference' });
  ok('  that one tap saves, and the reason is on record', r.success &&
     store.Overrides.some(o => o.Rule === 'duplicateReference' && /^One cheque for several invoices/.test(o.Reason)), [r, store.Overrides]);
  r = col(a.arNo, 5000, 'c3');
  ok('the same cheque again on the SAME invoice still needs a typed reason (no one tap)', !r.success && /duplicateReference/.test(r.needsReason) &&
     r.problems.filter(p => p.rule === 'duplicateReference').every(p => !p.quick), r);
  r = col(c.arNo, 10000, 'c4');
  ok('another client may use the same number: not asked', r.success, r);

  sec('a reason sent ahead covers only what the person was shown');
  r = col(b.arNo, 999999, 'c5', { overrideReason: 'One cheque for several invoices: same cheque', overrideRules: 'duplicateReference' });
  ok('a second problem (over-collection) the page did not show: asked again with everything', !r.success && /overCollect/.test(r.needsReason) &&
     /duplicateReference/.test(r.needsReason), r);
  r = col(b.arNo, 999999, 'c5', { overrideReason: 'client paid a round figure, refund to follow' });
  ok('  the reason dialog\'s own answer (no overrideRules) still covers all it listed', r.success, r);
}

/* ── speed · one read per tab the save does not write ────────────────────────────────────────────── */
sec('speed: each tab a save does not write is read once, and nothing else changes');
{
  const steps = (ctx, store) => {
    const out = [];
    const go = (a, p) => { const r = call(ctx, a, p); out.push([a, r.success, r.needsReason || '', r.message || '', r.order || '']); return r; };   // the delivery's answer carries the order
    go('createSalesOrder', soP('SO-M1', TODAY, { items: L(4, 20000) }));
    go('createPurchaseOrder', Object.assign({ poNo: 'PO-M1', soNo: 'SO-M1', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, items: L(4, 12000) }, ACC));
    store.PurchaseOrders[0].Status = 'Approved';
    const rc = (q, ref) => go('createReceiving', Object.assign({ poNo: 'PO-M1', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, confirmNoDocs: true,
      confirmUnpaid: true, additional: ref !== 'r1', overrideReason: WHY, clientRef: ref, items: L(q, 12000) }, ACC));
    rc(3, 'r1'); rc(1, 'r2');
    const dl = (q, ref) => go('createDelivery', Object.assign({ soNo: 'SO-M1', date: TODAY, receivedBy: 'Mara', clientRef: ref, deliveryCost: 300, overrideReason: WHY,
      items: JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', itemId: 'ITM-00007', qty: q }]) }, ADM));
    const d1 = dl(3, 'd1'), d2 = dl(1, 'd2');
    const iv = (q, dr, ref) => go('createInvoice', Object.assign({ soNo: 'SO-M1', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12', createdBy: 'Ana',
      items: L(q, 20000), clientRef: ref, drNo: dr, confirmNoDocs: true, overrideReason: WHY }, ACC));
    const i1 = iv(3, d1.drNo, 'i1'), i2 = iv(1, d2.drNo, 'i2');
    go('recordCollection', Object.assign({ arNo: i1.arNo, amount: 30000, date: TODAY, method: 'Cheque', chequeNo: '5001', confirmNoDocs: true, overrideReason: WHY, clientRef: 'c1' }, ACC));
    go('recordCollection', Object.assign({ arNo: i1.arNo, amount: 37200, date: TODAY, method: 'Bank Transfer', reference: 'TT-99', confirmNoDocs: true, overrideReason: WHY, clientRef: 'c2' }, ACC));
    go('voidInvoice', Object.assign({ invNo: i2.invNo, reason: 'Wrong price on the invoice' }, ACC));
    go('voidDelivery', Object.assign({ drNo: d2.drNo, reason: 'Goods came back the same day' }, ADM));
    return out;
  };
  const norm = (x) => JSON.stringify(x).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'ID');
  const sA = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), cA = load(undefined, sA);
  const sB = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), cB = load(undefined, sB);
  Object.keys(cB._O2C_EARLY_MEMO).forEach(k => { delete cB._O2C_EARLY_MEMO[k]; });   // B: no memo at all, every read fresh
    const outA = steps(cA, sA);
  const outB = steps(cB, sB);
  ok('every save answers the same with the memo and without it', norm(outA) === norm(outB), [outA, outB].map(x => norm(x).slice(0, 400)));
  const diff = Object.keys(Object.assign({}, sA, sB)).filter(k => norm(sA[k]) !== norm(sB[k]));
  ok('and leaves every sheet exactly the same', diff.length === 0, diff.map(k => [k, norm(sA[k]).slice(0, 300), norm(sB[k]).slice(0, 300)]));
  ok('all of it saved (the comparison is of real saves)', outA.every(x => x[1] === true), outA.filter(x => x[1] !== true));

  /* one receiving and one invoice, counted on their own */
  const s2 = book([{ Key: 'o2cStart', Value: '2026-01-01' }]), c2 = load(undefined, s2), raw2 = c2._rawRows;
  let n = 0, names = {};
  c2._rawRows = function (name) { const m = c2._ROWS_MEMO, dirty = c2._MEMO_DIRTY && c2._MEMO_DIRTY[name]; if (!(m && m[name] && !dirty)) { n++; names[name] = (names[name] || 0) + 1; } return raw2(name); };
  call(c2, 'createSalesOrder', soP('SO-R1', TODAY));
  call(c2, 'createPurchaseOrder', Object.assign({ poNo: 'PO-R1', soNo: 'SO-R1', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, items: L(2, 12000) }, ACC));
  s2.PurchaseOrders[0].Status = 'Approved';
  n = 0; names = {};
  let r = call(c2, 'createReceiving', Object.assign({ poNo: 'PO-R1', supplier: 'Pumps Inc', currency: 'PHP', date: TODAY, confirmNoDocs: true, confirmUnpaid: true,
    overrideReason: WHY, items: L(2, 12000) }, ACC));
  const rcReads = n, rcTabs = Object.keys(names).length;
  ok('a receiving reads whole tabs ' + rcReads + ' times over ' + rcTabs + ' tabs (it was 39 over 21)', r.success && rcReads <= 30, names);
  const d = call(c2, 'createDelivery', Object.assign({ soNo: 'SO-R1', date: TODAY, receivedBy: 'Mara', clientRef: 'd1',
    items: JSON.stringify([{ itemNo: 'GP-7', itemName: 'Gear pump', itemId: 'ITM-00007', qty: 2 }]) }, ADM));
  n = 0; names = {};
  r = call(c2, 'createInvoice', Object.assign({ soNo: 'SO-R1', customer: 'ACME', date: TODAY, vatRate: 12, vatType: 'VAT-12', createdBy: 'Ana', items: L(2, 20000),
    clientRef: 'i1', drNo: d.drNo, confirmNoDocs: true }, ACC));
  ok('an invoice reads whole tabs ' + n + ' times over ' + Object.keys(names).length + ' tabs (it was 36 over 22)', r.success && n <= 30, names);
}

console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall passed');
process.exit(FAIL ? 1 : 0);
