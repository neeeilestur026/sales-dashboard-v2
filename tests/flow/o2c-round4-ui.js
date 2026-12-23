/* A429 — the pages after the round 4 test on FlowAPI 207.
 *
 * Run:  node tests/flow/o2c-round4-ui.js
 *
 * The real page scripts in the stub DOM. What is pinned is each page's own part of a rule the server also keeps
 * (tests/flow/o2c-round4.js): the page says it first, in the server's words, so the first trip is the save.
 *
 *   S · Sales Orders     a line with no quantity, a ₱0 price, a date after today or over 31 days back (soO2cAsks)
 *   C · Collection form  the EWT filled in never takes cash + EWT above the balance (collectFitEwt, collectSplit)
 *   R · Reason window    the example fits the question; the one-tap answer; asking before the trip (flowPreAsk)
 *   I · Invoices         the Issue button waits for the deliveries and for one choice (ivDrHold)
 *   O · Order sheet      Deliver is a next step; nothing invoiced shows no profit (and no red loss); order of the sheet
 *   M · Receiving        newest first
 *   H · Markup           one New Invoice, one Refresh per page, the collection form's buttons outside the scroll
 */
const fs = require('fs');
const path = require('path');
const { page } = require('./pageload');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = f => fs.readFileSync(D + f, 'utf8');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const sec = (t) => console.log('\n' + t);
const ACC = { username: 'acct', name: 'Ana Acct', role: 'accounting' };
const ADM = { username: 'adm', name: 'Gayle Admin', role: 'admin' };
const MGT = { username: 'mgt', name: 'Mel Mgmt', role: 'management' };

/* The page scripts listen on window (resize, hash): the stub takes that, then the real files are run in order. */
function load(files, html, session) {
  const p = page([], html, session);
  p.ctx.addEventListener = () => {};
  p.run('hxRaf = typeof hxRaf === "function" ? hxRaf : function (f) { return f; };');
  files.forEach(f => p.run(read(f)));
  return p;
}

(async () => {
  sec('S · Sales Orders: what the save will be asked');
  {
    const p = load(['js/flow-sales-orders.js'], 'flow-sales-orders.html', ADM);
    const asks = (items, date, was) => { p.ctx.__a = [items, date, was]; return p.run('soO2cAsks(__a[0], __a[1], __a[2], "2026-12-14")'); };
    const line = (q, pr, n) => ({ itemNo: 'GP-7', itemName: n || 'Gear pump', qty: q, price: pr });
    let r = asks([line(2, 100), line(0, 100, 'Hose')], '2026-12-14');
    ok('a line with quantity 0 is refused, named by its line', r.refuse === 'Enter a quantity above 0 on line 2 (Hose), or remove the line.' && !r.confirms.length, r);
    r = asks([line(2, 0)], '2026-12-14');
    ok('a ₱0 price is one question', !r.refuse && r.confirms.length === 1 && r.confirms[0].flag === 'confirmZeroPrice' &&
       r.confirms[0].message === 'Line 1 (Gear pump) has no price (₱0.00). Save it as free of charge?', r);
    r = asks([line(2, 100)], '2026-12-14');
    ok('today asks nothing', !r.refuse && !r.confirms.length, r);
    r = asks([line(2, 100)], '2027-01-04');
    ok('a date after today is one question', r.confirms.length === 1 && r.confirms[0].flag === 'confirmSoDate' && /after today/.test(r.confirms[0].message), r);
    /* A430 — by the month (the 31-day rule let 15 Nov through on 14 Dec) */
    r = asks([line(2, 100)], '2026-12-01');
    ok('earlier this month asks nothing', !r.confirms.length, r);
    r = asks([line(2, 100)], '2026-11-30');
    ok('the last day of last month is one question, with the Client PO date tip', r.confirms.length === 1 && /in a month before this one/.test(r.confirms[0].message) &&
       /November 2026/.test(r.confirms[0].message) && /Client PO date/.test(r.confirms[0].message), r);
    r = asks([line(2, 0)], '2027-02-01');
    ok('both together are two questions, price first', r.confirms.map(c => c.flag).join() === 'confirmZeroPrice,confirmSoDate', r);
    const was = { date: '2024-03-01', items: [line(1, 50)] };
    r = asks([line(3, 0)], '2024-03-01', was);
    ok('an edit that keeps its old date and has a ₱0 price is not asked (the server does not ask either)', !r.refuse && !r.confirms.length, r);
    r = asks([line(3, 50)], '2024-03-02', was);
    ok('  an edit to another old date is', r.confirms.length === 1 && r.confirms[0].flag === 'confirmSoDate', r);
    r = asks([line(0, 50)], '2024-03-01', was);
    ok('  an edit to quantity 0 is refused', /quantity above 0/.test(r.refuse), r);
    r = asks([line(0, 50)], '2024-03-01', { date: '2024-03-01', items: [line(0, 50)] });
    ok('  but an order that already held a 0-quantity line still saves', !r.refuse, r);
    const src = read('js/flow-sales-orders.js');
    ok('the description box opens the stock list too', /class="itemName" list="soInvList"[^>]*onfocus="soInvLoad\(\)" oninput="soDescPick\(this\)"/.test(src));
    ok('the save sends each yes, and answers the server\'s own question', /Object\.assign\(payload, soYes\)/.test(src) &&
       /res\.needsConfirm === 'zeroPrice' \|\| res\.needsConfirm === 'soDate'/.test(src));
    ok('the list\'s Deliveries button opens the sheet at the deliveries', /soViewItems\("\$\{flowEsc\(s\.soNo\)\}","deliveries"\)/.test(src));
  }

  sec('C · the collection form: EWT within the balance');
  {
    const p = load(['js/flow-ar-aging.js'], 'flow-ar-aging.html', ACC);
    const k = 0.01 / 1.12;   // goods 1% of the before-VAT amount, per peso settled
    let r = p.run(`collectFitEwt(${k}, 50000, 112000)`);
    ok('part payment: the EWT that goes with the cash', !r.capped && Math.abs(r.ewt - 450.45) < 0.011, r);
    r = p.run(`collectFitEwt(${k}, 112000, 112000)`);
    ok('the full balance typed as cash: no EWT on top (it was +1,009.01, "MORE than is due")', r.capped && r.ewt === 0, r);
    r = p.run(`collectFitEwt(${k}, 111500, 112000)`);
    ok('cash near the balance: only what is left of it', r.capped && r.ewt === 500, r);
    r = p.run(`collectFitEwt(${k}, 120000, 112000)`);
    ok('cash above the balance: none', r.capped && r.ewt === 0, r);
    r = p.run(`collectFitEwt(${k}, 0, 112000)`);
    ok('nothing typed: none', !r.capped && r.ewt === 0, r);
    r = p.run(`collectSplit(${k}, 112000)`);
    ok('the split of a full payment: 1,000.00 EWT and 111,000.00 cash', r.ewt === 1000 && r.cash === 111000, r);
    const src = read('js/flow-ar-aging.js');
    ok('the form closes on the save\'s answer; the list is read behind it', /setTimeout\(closeCollect, 800\);\s*\n\s*loadAR\(\);/.test(src) && !/await loadAR\(\);\s*\n\s*setTimeout\(closeCollect/.test(src));
    ok('a cheque used before is asked before the trip', /flowPreAsk\(await collectPreProblems\(payload\)\)/.test(src));
  }

  sec('R · the reason window');
  {
    const p = load(['js/flow-reason.js'], 'flow-ar-aging.html', ACC);
    ok('an EWT question keeps the 2307 example', /2307/.test(p.run('flowReasonExample("ewtMissing")')));
    ok('a date question gets a date example, not "2307 to follow"', !/2307/.test(p.run('flowReasonExample("futureDate")')) && /recorded late/.test(p.run('flowReasonExample("dateBeforeOrder,ewtMissing")')));
    ok('a delivery question gets its own', /supplier/.test(p.run('flowReasonExample("deliveredBeforeReceived")')));
    ok('an unknown rule still gets a plain one', /what happened/.test(p.run('flowReasonExample("somethingNew")')));
    ok('one tap only when EVERY problem has the server\'s quick reason',
       p.run('flowQuickReason([{ rule: "duplicateReference", quick: "One cheque for several invoices: same cheque as INV-1" }])') === 'One cheque for several invoices: same cheque as INV-1' &&
       p.run('flowQuickReason([{ rule: "duplicateReference", quick: "x".repeat(20) }, { rule: "ewtMissing" }])') === '' && p.run('flowQuickReason([])') === '');

    p.run('var __q = [], __r = []; flowConfirm = function (t, o) { __q.push(o && o.title); return Promise.resolve(__yes); };' +
          'flowAskReason = function (res) { __r.push(res.needsReason); return Promise.resolve(__typed); };');
    const Q = [{ rule: 'duplicateReference', message: 'Used on INV-1.', quick: 'One cheque for several invoices: same cheque as INV-1' }];
    p.ctx.__Q = Q; p.ctx.__yes = true; p.ctx.__typed = 'recorded late by the office';
    let sent = null;
    let res = await p.run('flowWithReason({ success: false, needsReason: "duplicateReference", problems: __Q, message: "m" }, function (x) { __sent = x; return Promise.resolve({ success: true }); })');
    sent = p.ctx.__sent;
    ok('the server asks with a quick reason: one yes, and that reason is what is sent', res.success && sent && sent.overrideReason === Q[0].quick && p.run('__q.length') === 1 && p.run('__r.length') === 0, sent);
    p.ctx.__yes = false; p.ctx.__sent = null;
    res = await p.run('flowWithReason({ success: false, needsReason: "duplicateReference", problems: __Q, message: "m" }, function (x) { __sent = x; return Promise.resolve({ success: true }); })');
    ok('  no: nothing is sent', !res.success && res.cancelled && p.ctx.__sent === null, res);

    p.ctx.__yes = true;
    let pre = await p.run('flowPreAsk([])');
    ok('asking before the trip: nothing to ask sends nothing', JSON.stringify(pre) === '{}');
    pre = await p.run('flowPreAsk(__Q)');
    ok('  a quick problem: one yes, sent with the rules it covers', pre.overrideReason === Q[0].quick && pre.overrideRules === 'duplicateReference', pre);
    p.ctx.__D = [{ rule: 'futureDate', message: 'after today' }, { rule: 'dateBeforeOrder', message: 'before the order' }];
    pre = await p.run('flowPreAsk(__D)');
    ok('  a date problem: the typed reason, with both rules named', pre.overrideReason === 'recorded late by the office' && pre.overrideRules === 'futureDate,dateBeforeOrder', pre);
    p.ctx.__typed = null;
    pre = await p.run('flowPreAsk(__D)');
    ok('  backing out returns null (the page saves nothing)', pre === null);
    p.run('flowVersionAtLeast = function () { return Promise.resolve(false); };');
    p.ctx.__typed = 'x'.repeat(12);
    pre = await p.run('flowPreAsk(__D)');
    ok('  on FlowAPI 207 nothing is asked ahead (a reason sent ahead would cover everything there)', JSON.stringify(pre) === '{}', pre);

    p.run('flowToday = function () { return "2026-12-14"; };');
    let d = p.run('flowDatePre("invoice", "2026-12-20", { ref: "SO-1", soDate: "2026-12-01" })');
    ok('the date rules, in the server\'s words: after today', d.length === 1 && d[0].rule === 'futureDate' && d[0].message === 'This invoice is dated 2026-12-20, after today.', d);
    d = p.run('flowDatePre("delivery", "2026-11-30", { ref: "SO-1", soDate: "2026-12-01" })');
    ok('  before its sales order', d.length === 1 && d[0].rule === 'dateBeforeOrder' && d[0].message === 'The delivery is dated 2026-11-30, before its sales order (2026-12-01).', d);
    d = p.run('flowDatePre("collection", "2026-12-01", { ref: "AR-1", invDate: "2026-12-05" })');
    ok('  a payment before its invoice', d.length === 1 && d[0].rule === 'dateBeforeInvoice', d);
    d = p.run('flowDatePre("collection", "2026-12-10", { ref: "AR-1", invDate: "2026-12-05" })');
    ok('  a plain day asks nothing', d.length === 0, d);
  }

  sec('I · invoices: the Issue button waits for the deliveries');
  {
    const p = load(['js/flow-reason.js', 'js/flow-invoices.js', 'js/flow-invoices-o2c.js'], 'flow-invoices.html', ACC);
    const NEW = { soNo: 'SO-N', orderWay: 'new', date: '2026-12-01', items: [] }, OLD = { soNo: 'SO-L', orderWay: 'legacy', items: [] };
    p.ctx.__NEW = NEW; p.ctx.__OLD = OLD;
    p.run('ivO2c = true; ivCurrent = __OLD; ivDrState = "loading"; ivDrs = []; ivDrNo = null;');
    ok('an old-way order is never held', p.run('ivDrHold()') === '');
    p.run('ivCurrent = __NEW;');
    ok('a new order while its deliveries are read: held, and the button says why', p.run('ivDrHold()') === 'Reading the deliveries…');
    p.run('ivDrGate()');
    ok('  the button is off with that label', p.els.saveBtn.disabled === true && p.els.saveBtn.textContent === 'Reading the deliveries…');
    p.run('ivDrState = "ready"; ivDrs = [{ drNo: "DR-1", invoices: [] }, { drNo: "DR-2", invoices: [] }];');
    ok('read, two deliveries, none picked: still held', p.run('ivDrHold()') === 'Pick a delivery first');
    p.run('ivDrNo = "DR-1"; ivDrGate();');
    ok('one picked: free', p.run('ivDrHold()') === '' && p.els.saveBtn.disabled === false && p.els.saveBtn.textContent === 'Issue Invoice & Deduct Inventory');
    p.run('ivDrNo = "";');
    ok('"No delivery receipt" is a choice too', p.run('ivDrHold()') === '');
    p.run('ivDrs = []; ivDrNo = null;');
    ok('no delivery on the order at all: not held (the server decides: reason, or refusal)', p.run('ivDrHold()') === '');
    p.run('ivDrState = "failed";');
    ok('the read failed: held', /could not be read/.test(p.run('ivDrHold()')));
    p.run('flowToday = function () { return "2026-12-14"; }; ivDrState = "ready"; ivDrs = [{ drNo: "DR-1", invoices: ["INV-9"] }]; ivDrNo = "DR-1";');
    const pre = p.run('ivPreProblems("2026-11-20")');
    ok('what the page asks ahead: the delivery already billed, and the date before the order', pre.map(x => x.rule).join() === 'deliveryBilledTwice,dateBeforeOrder' &&
       pre[0].message === 'Delivery DR-1 is already billed on INV-9.', pre);
    const src = read('js/flow-invoices.js');
    ok('the save refuses while held, before any trip', /const hold = typeof ivDrHold(Why)? === 'function' \? ivDrHold(Why)?\(\) : '';\s*\n\s*if \(hold\)/.test(src));   // A430: with the full reason
    { const at = src.indexOf('async function saveInvoice'), save = src.slice(at, src.indexOf('\nfunction resetForm', at));
      ok('after the save the lists are read together, behind the message', /Promise\.all\(\[loadInventory\(\), loadInvoices\(\)\]\)\.catch/.test(save) && !/await loadInv/.test(save)); }
    ok('a missing order document carries an "Attach it" button to the order\'s Documents', /b\.textContent = 'Attach it';\s*\n\s*b\.onclick = \(\) => openDocsModal\('Sales Order', so/.test(src));
  }

  sec('O · the order sheet');
  {
    const p = load(['js/flow-o2c-orders.js'], 'flow-sales-orders.html', ADM);
    const line = (o, pu, rc, dl, iv) => ({ itemName: 'Gear pump', ordered: o, purchased: pu, received: rc, delivered: dl, invoiced: iv, collected: 0, price: 100 });
    const steps = (o, can) => { p.ctx.__o = o; p.ctx.__c = can; return p.run('o2cNextSteps(__o, __c)').map(x => x.label).join(); };
    const all = { pages: true, deliver: true };
    ok('bought, not yet in: Receive, then Deliver', steps({ soNo: 'SO-1', status: 'Open', lines: [line(4, 4, 0, 0, 0)] }, all) === 'Receive,Deliver');
    ok('in, not yet out: Deliver', steps({ soNo: 'SO-1', status: 'Open', lines: [line(4, 4, 4, 0, 0)] }, all) === 'Deliver');
    ok('part out: Deliver, Invoice', steps({ soNo: 'SO-1', status: 'Partly delivered', lines: [line(4, 4, 4, 2, 0)] }, all) === 'Deliver,Invoice');
    ok('all out and billed, not paid: Collect', steps({ soNo: 'SO-1', status: 'Invoiced', lines: [line(4, 4, 4, 4, 4)] }, all) === 'Collect');
    ok('paid: nothing left', steps({ soNo: 'SO-1', status: 'Paid', lines: [line(4, 4, 4, 4, 4)] }, all) === '');
    ok('someone who may only record deliveries sees Deliver alone', steps({ soNo: 'SO-1', status: 'Open', lines: [line(4, 4, 2, 0, 0)] }, { pages: false, deliver: true }) === 'Deliver');
    p.run('O2C.so = { soNo: "SO-1", orderWay: "new" }; O2C.readOnly = false; O2C.form = false;');
    p.ctx.__o = { soNo: 'SO-1', status: 'Open', lines: [line(4, 4, 4, 0, 0)] };
    const next = p.run('o2cNextHtml(__o)');
    ok('Deliver is a button that opens the form here; the others are links', /<button type="button" class="btn btn-sm btn-primary primary" onclick="o2cDeliveryForm\(true\)"/.test(next), next);

    const cost = { sales: 0, purchase: 0, duties: 0, delivery: 0, other: 0, bank: 0, bankTotal: 0, deliveryToClient: 300, cogs: 300, fx: 0, payments: [] };
    p.ctx.__o = { cost, receipts: [] };
    let h = p.run('o2cCostHtml(__o)');
    ok('nothing invoiced yet: no profit figure, no red loss', /Gross profit<\/span><span style="text-align:right;color:var\(--hx-ink-3\);">after the first invoice</.test(h) && !/hx-red/.test(h), h.slice(0, 900));
    ok('  the cost panel is closed until opened, with a one-line summary', /^<details class="o2c-cost"><summary>/.test(h) && /Total cost so far/.test(h));
    p.ctx.__o = { cost: Object.assign({}, cost, { sales: 1000 }), receipts: [] };
    h = p.run('o2cCostHtml(__o)');
    ok('once invoiced the profit shows', /Gross profit<\/span><span style="font-weight:700;text-align:right;color:var\(--hx-ok\)/.test(h) && /gross profit/.test(h));
    p.ctx.__o = { cost: Object.assign({}, cost, { sales: 100 }), receipts: [] };
    ok('  a real loss is still red', /color:var\(--hx-red\)/.test(p.run('o2cCostHtml(__o)')));

    const src = read('js/flow-o2c-orders.js');
    ok('the sheet reads top down as the work is done: next, deliveries, lines, cost', /o2cNextHtml\(o\) \+ o2cDeliveriesHtml\(O2C\.dels, o\) \+ o2cLinesHtml\(o\) \+ o2cCostHtml\(o\)/.test(src));
    ok('the order is one read', /fetchFlow\('getO2COrder', \{ soNo, withDeliveries: 1 \}\)/.test(src) && !/Promise\.all\(\[fetchFlow\('getO2COrder'/.test(src));
    p.ctx.__s = { soNo: 'SO-1', orderWay: 'new', items: [{ itemName: 'Gear pump', itemNo: 'GP-7', qty: 4, price: 100 }] };
    h = p.run('o2cLoadingHtml(__s)');
    ok('while it is read the lines are already on screen, with … for what is not known yet (never a 0)', /Gear pump/.test(h) && /data-l="Ordered">4</.test(h) && /data-l="Received" style="color:var\(--hx-ink-3\);">…</.test(h), h.slice(0, 700));
    ok('a delivery save shows the order from its own answer', p.run('o2cTakeOrder({ success: true, lines: [], deliveries: [{ drNo: "DR-1" }], receivers: ["Mara"] })') === true &&
       p.run('O2C.dels[0].drNo') === 'DR-1' && p.run('O2C.receivers[0]') === 'Mara');
    ok('a delivery\'s date is asked ahead too', /flowPreAsk\(flowDatePre\('delivery', built\.payload\.date/.test(src));
    ok('  an answer without deliveries (FlowAPI 207) says so, and the list is then read', p.run('o2cTakeOrder({ success: true, lines: [] })') === false);
    p.ctx.__session = MGT;
    p.ctx.__s = { soNo: 'SO-9', orderWay: 'legacy', status: 'Open' };
    ok('an old-way order says who can move it', /The director can move it to the new way before its first invoice: Reports → Order recording\./.test(p.run('o2cMoveHtml(__s)')));
    p.ctx.__s = { soNo: 'SO-9', orderWay: 'legacy', status: 'Invoiced' };
    ok('  not once it is invoiced (it cannot move any more)', p.run('o2cMoveHtml(__s)') === '');
  }

  sec('M · receiving: newest first');
  {
    const p = load(['js/flow-receiving.js'], 'flow-receiving.html', ACC);
    p.ctx.__l = [{ mrNo: 'MR-202612-001', date: '2026-12-01' }, { mrNo: 'MR-202612-010', date: '2026-12-10' }, { mrNo: 'MR-202612-009', date: '2026-12-10' }, { mrNo: 'MR-202611-004', date: '2026-11-28' }];
    const out = p.run('rcNewestFirst(__l)').map(m => m.mrNo).join();
    ok('by date, then by number, newest at the top', out === 'MR-202612-010,MR-202612-009,MR-202612-001,MR-202611-004', out);
    ok('the list it was given is left as it was', p.ctx.__l[0].mrNo === 'MR-202612-001');
    const src = read('js/flow-receiving.js');
    ok('received is said on the save\'s answer; the lists are read behind it', /Promise\.all\(\[loadAP\(\), loadReceiving\(\)\]\)\.catch/.test(src) && !/await Promise\.all\(\[loadAP\(\), loadReceiving\(\)\]\)/.test(src));
  }

  sec('H · markup');
  {
    const inv = read('flow-invoices.html'), col = read('flow-collections.html'), ar = read('flow-ar-aging.html'), shp = read('flow-shipments.html'), po = read('flow-purchase-orders.html');
    ok('Invoices: one New Invoice (the header copy is gone)', !/New Invoice &rarr;/.test(inv));
    const refreshes = h => (h.match(/Refresh<\/(a|button)>/g) || []).length;
    ok('one Refresh on each page', [inv, col, ar, shp].every(h => refreshes(h) === 1), [inv, col, ar, shp].map(refreshes));
    ok('  and each clears the cache first', [inv, col, ar, shp].every(h => /onclick="flowRefreshList\(\w+\)"[^>]*>Refresh</.test(h)));
    ok('Collections: a way to record one', /id="colNewBtn" href="flow-ar-aging\.html"[^>]*>Record a collection</.test(col));
    ok('  the field box is not drawn with nothing in it', /if \(!r\.items\.length && !\(r\.recent \|\| \[\]\)\.length && location\.hash !== '#field'\) \{ box\.hidden = true; return; \}/.test(read('js/flow-collections.js')));
    const m = ar.slice(ar.indexOf('id="collectModal"'), ar.indexOf('<script', ar.indexOf('id="collectModal"')));
    const scroll = m.slice(m.indexOf('flow-modal-scroll'), m.indexOf('id="collectNet"'));
    ok('the collection form: fields scroll, the sum, the message and the buttons stay', /class="flow-modal has-foot"/.test(m) && /id="collectAmount"/.test(scroll) && /id="collectNotes"/.test(scroll) &&
       !/collectBtn|collectMsg/.test(scroll) && m.indexOf('id="collectBtn"') > m.indexOf('id="collectNet"'));
    ok('  styled as a column whose middle scrolls', /\.flow-modal\.has-foot \{ display: flex; flex-direction: column; overflow: hidden; \}/.test(read('css/flow.css')) &&
       /\.flow-modal\.has-foot > \.flow-modal-scroll \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/.test(read('css/flow.css')));
    ok('Purchase Orders: the supplier list opens when the empty box is entered', /id="supplier"[^>]*onfocus="poSupOpen\(this\)"/.test(po) && /function poSupOpen/.test(read('js/flow-purchase-orders.js')));
    ok('Order recording is in the director\'s menu (A444: no button on his home)', /\['order-recording\.html', 'Order recording'\]/.test(read('js/ledger-nav.js').split('director: [')[1].split('\n  ],')[0]));
  }

  console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
