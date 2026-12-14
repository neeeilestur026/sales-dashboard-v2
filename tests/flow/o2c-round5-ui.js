/* A430 — the pages after the round 5 live test on FlowAPI 208 (14 Dec 2026).
 *
 * Run:  node tests/flow/o2c-round5-ui.js
 *
 * The real page scripts in the stub DOM (tests/flow/pageload.js). The server's half of each rule is in
 * tests/flow/o2c-round5.js.
 *
 *   C · Collection form  the EWT is never filled by itself: "Withheld ₱X" / "No EWT withheld", Record waits for one
 *   R · Reason window    an answer given on the form is not asked again; the one-tap question in its rule's words
 *   O · Order recording  find an order by number or client, "can still move", the page stays put after a move
 *   F · Saves            a slow save says so, a 504 with a clientRef is asked once more, timings are kept
 *   W · Wording          "dated or typed in", the order date by the month, the old-way PO confirm, the Collect app
 */
const fs = require('fs');
const path = require('path');
const { page } = require('./pageload');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = f => fs.readFileSync(D + f, 'utf8');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const sec = (t) => console.log('\n' + t);
const tick = () => new Promise(r => setImmediate(r));
const ACC = { username: 'acct', name: 'Ana Acct', role: 'accounting' };
const DIR = { username: 'neil', name: 'Neil Estur', role: 'director' };

function load(files, html, session) {
  const p = page([], html, session);
  p.ctx.addEventListener = () => {};
  p.ctx.console = { log() {}, info() {}, warn() {}, error() {}, debug() {} };   // the timing lines stay out of the test output
  p.run('hxRaf = typeof hxRaf === "function" ? hxRaf : function (f) { return f; };');
  files.forEach(f => p.run(read(f)));
  return p;
}
/** An element the script builds at run time (the stub DOM only knows the ids written in the page). */
function el(p, id) {
  const cls = new Set();
  p.els[id] = { id, textContent: '', innerHTML: '', value: '', checked: false, disabled: false, hidden: false, style: {}, dataset: {},
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) },
    setAttribute(k, v) { this['@' + k] = v; }, getAttribute(k) { return this['@' + k] == null ? null : this['@' + k]; }, removeAttribute(k) { delete this['@' + k]; },
    addEventListener(t, f) { this['on_' + t] = f; }, querySelector: () => null, querySelectorAll: () => [], focus() {}, scrollIntoView() {} };
  return p.els[id];
}

(async () => {
  sec('C · the collection form: the EWT is an answer');
  {
    const p = load(['js/flow-ar-aging.js'], 'flow-ar-aging.html', ACC);
    const k = 0.01 / 1.12;   // goods 1% of the before-VAT amount, per peso settled
    p.run(`arSg = true; collectOutstanding = 112000; collectEwtChoice = ''; collectEwtAsked = false;
           collectGuide = { check: true, perPeso: ${k}, basis: 'goods 1% / services 2% of the before-VAT amount' };
           arData = [{ arNo: 'AR-1', invNo: 'INV-1', customer: 'THERMA', outstanding: 112000 }];
           document.getElementById('collectArNo').value = 'AR-1';`);
    const E = p.els;
    E.collectAmount.value = '50000';
    p.run('collectRecalcNet()');
    ok('cash typed: the EWT box stays empty (A428–A429 filled ₱450.45 in by itself)', E.collectEwt.value === '', E.collectEwt.value);
    ok('  the question is asked beside it: "Withheld ₱450.45" and "No EWT withheld"', /Did the client withhold it\?/.test(E.collectGuide.innerHTML) &&
       /onclick="collectEwtWithheld\(\)">Withheld ₱450\.45/.test(E.collectGuide.innerHTML) && /onclick="collectEwtNone\(\)">No EWT withheld/.test(E.collectGuide.innerHTML), E.collectGuide.innerHTML);
    ok('  the total line says the EWT is not answered yet', /EWT not answered yet/.test(E.collectNet.textContent), E.collectNet.textContent);

    p.run('__posts = []; postFlow = function (a, q) { __posts.push([a, q]); return Promise.resolve({ success: true, message: "Collection C-1 recorded.", status: "Paid" }); };' +
          'flowPreAsk = function (ps) { __pre = ps; return Promise.resolve({}); }; flowWithReason = function (r) { return Promise.resolve(r); }; closeCollect = function () {}; loadAR = function () {};');
    await p.run('submitCollection()');
    ok('Record with the question open: nothing is sent, and the form says what to choose', p.run('__posts.length') === 0 &&
       /Choose whether the client withheld tax/.test(E.collectMsg.textContent), E.collectMsg.textContent);
    ok('  the button is never held for it', !E.collectBtn.disabled && !/Recording/.test(E.collectBtn.textContent), E.collectBtn.textContent);

    p.run('collectEwtNone()');
    ok('"No EWT withheld": the box reads 0, the choice is kept', E.collectEwt.value === '0' && p.run('collectEwtChoice') === 'none' && !p.run('collectEwtOpen()'));
    ok('  the line says it is recorded as the reason, with the Client master link', /recorded as the reason/.test(E.collectGuide.innerHTML) &&
       /href="flow-clients\.html"/.test(E.collectGuide.innerHTML) && /This client never withholds\? Set it in the Client master\./.test(E.collectGuide.innerHTML), E.collectGuide.innerHTML);
    let pre = await p.run('collectPreProblems({ arNo: "AR-1", ewt: 0, date: "2026-12-14" })');
    const ew = pre.find(x => x.rule === 'ewtMissing');
    ok('  the save carries it ahead: ewtMissing, answered, with the ready reason', ew && ew.answered === true && ew.quick === 'No EWT withheld: the client paid without a 2307.', pre);
    await p.run('submitCollection()');
    const sent = p.run('__posts[0] && __posts[0][1]');
    ok('  Record now sends, with EWT 0', p.run('__posts.length') === 1 && sent.ewt === 0 && sent.received === 50000, sent);

    p.run('collectEwtChoice = ""; document.getElementById("collectEwt").value = ""; collectEwtWithheld()');
    ok('"Withheld": the EWT that goes with the cash (₱450.45)', E.collectEwt.value === '450.45' && p.run('collectEwtChoice') === 'withheld', E.collectEwt.value);
    E.collectAmount.value = '60000'; p.run('collectRecalcNet()');
    ok('  and it follows the cash typed after (₱540.54)', E.collectEwt.value === '540.54', E.collectEwt.value);
    E.collectAmount.value = '112000'; p.run('collectRecalcNet()');
    ok('  cash up to the whole balance: the question comes back, with the split', p.run('collectEwtChoice') === '' && E.collectEwt.value === '' &&
       /The cash already covers the balance/.test(E.collectGuide.innerHTML) && /Withheld ₱1,000\.00<small>cash ₱111,000\.00<\/small>/.test(E.collectGuide.innerHTML), E.collectGuide.innerHTML);
    p.run('collectEwtWithheld()');
    ok('  "Withheld" then takes the split: ₱111,000.00 cash and ₱1,000.00 EWT', E.collectAmount.value === '111000.00' && E.collectEwt.value === '1000.00', [E.collectAmount.value, E.collectEwt.value]);

    E.collectAmount.value = '50000'; E.collectEwt.value = '300'; p.run('collectEwtTyped()');
    ok('typed in the box: theirs; the guide says it differs and offers both answers again', p.run('collectEwtChoice') === 'typed' && /differs, so saving will ask for the reason/.test(E.collectGuide.innerHTML) &&
       /Use the expected EWT/.test(E.collectGuide.innerHTML), E.collectGuide.innerHTML);

    p.run('arSg = false; collectGuide = null; collectEwtChoice = ""; document.getElementById("collectEwt").value = ""; collectRecalcNet()');
    ok('safeguards off: no question, Record is not held', !p.run('collectEwtOpen()'));
    const src = read('js/flow-ar-aging.js'), html = read('flow-ar-aging.html');
    ok('nothing in the form writes the EWT on its own any more (no dataset.auto)', !/dataset\.auto/.test(src));
    ok('the EWT box marks the answer as typed', /id="collectEwt"[^>]*oninput="collectEwtTyped\(\)"/.test(html));
    ok('the used cheques are read when the form opens (A430 P2)', /if \(arSg\) collectLoadGuide\(arNo\);\s*\n\s*arRefsLoad\(\);/.test(src));
  }

  sec('R · the reason window');
  {
    const p = load(['js/flow-reason.js'], 'flow-ar-aging.html', ACC);
    p.run('var __q = [], __r = []; flowConfirm = function (t, o) { __q.push(o); return Promise.resolve(true); };' +
          'flowAskReason = function (res) { __r.push(res); return Promise.resolve("delivered on the 3rd, recorded late"); };' +
          'flowVersionAtLeast = function () { return Promise.resolve(true); };');
    p.ctx.__A = [{ rule: 'ewtMissing', message: 'No EWT entered; 445.54 is expected.', answered: true, quick: 'No EWT withheld: the client paid without a 2307.' }];
    let pre = await p.run('flowPreAsk(__A)');
    ok('an answer given on the form is not asked again: no window, its reason sent ahead', pre.overrideReason === 'No EWT withheld: the client paid without a 2307.' &&
       pre.overrideRules === 'ewtMissing' && p.run('__q.length') === 0 && p.run('__r.length') === 0, pre);
    p.ctx.__M = p.ctx.__A.concat([{ rule: 'futureDate', message: 'This collection is dated 2026-12-20, after today.' }]);
    pre = await p.run('flowPreAsk(__M)');
    const asked = p.run('__r[0]');
    ok('  with a date question too: only the date is asked; both reasons go, the form\'s first', asked && asked.needsReason === 'futureDate' &&
       pre.overrideReason === 'No EWT withheld: the client paid without a 2307. delivered on the 3rd, recorded late' && pre.overrideRules === 'ewtMissing,futureDate', [asked, pre]);
    await p.run('flowQuickAsk([{ rule: "ewtMissing", message: "No EWT entered.", quick: "No EWT withheld: the client paid without a 2307." }])');
    let o = p.run('__q[__q.length - 1]');
    ok('the one-tap question in its rule\'s words: "No EWT withheld?" / "Yes, none withheld"', o.title === 'No EWT withheld?' && o.ok === 'Yes, none withheld', o);
    await p.run('flowQuickAsk([{ rule: "duplicateReference", message: "Used on INV-1.", quick: "One cheque…" }])');
    o = p.run('__q[__q.length - 1]');
    ok('  the cheque keeps its own', o.title === 'One cheque for several invoices?' && o.ok === 'Yes, same cheque', o);
    await p.run('flowQuickAsk([{ rule: "duplicateReference", message: "a", quick: "x" }, { rule: "ewtMissing", message: "b", quick: "y" }])');
    o = p.run('__q[__q.length - 1]');
    ok('  two different rules: a plain "Save it?" that says what is recorded', o.title === 'Save it?' && o.ok === 'Yes, save', o);
    ok('a day in a closed month has a name and its own example', p.run('FLOW_REASON_RULES.soDateClosedMonth') === 'The order is dated in a closed month' &&
       /approved by the director/.test(p.run('flowReasonExample("soDateClosedMonth")')));
  }

  sec('O · Order recording: find an order, move it, stay put');
  {
    const p = load(['js/order-recording.js'], 'order-recording.html', DIR);
    ['orMoveSo', 'orCanMove', 'orFindList', 'orMoveNow', 'orMoveWay', 'orMoveGo', 'orSheetHost'].forEach(id => el(p, id));
    p.els.orMoveWay.value = 'new'; p.els.orSheetHost.hidden = true;
    p.ctx.__S = [
      { soNo: '2026-80', customer: 'ACME CORP', orderWay: 'legacy', hasInvoice: false, status: 'Open', date: '2026-12-03' },
      { soNo: '2026-81', customer: 'ACME CORP', orderWay: 'legacy', hasInvoice: true, status: 'Invoiced', date: '2026-12-04' },
      { soNo: '2026-82', customer: 'THERMA SOUTH', orderWay: 'new', hasInvoice: false, status: 'Open', date: '2026-12-05' },
      { soNo: '2027-01', customer: 'MINCON', orderWay: 'new', hasInvoice: false, status: 'Open', date: '2027-01-04' }];
    p.run('orSOs = __S; __opened = []; orOpenSheet = function (n, stay) { __opened.push([n, !!stay]); return Promise.resolve(); };');
    p.els.orMoveSo.value = 'acme'; p.run('orFindRender()');
    let h = p.els.orFindList.innerHTML;
    ok('by client name ("acme"): both ACME orders, newest first, each with its way', !p.els.orFindList.hidden && h.indexOf('2026-81') < h.indexOf('2026-80') &&
       /old way · invoiced/.test(h) && !/2026-82/.test(h), h);
    p.els.orMoveSo.value = '82'; p.run('orFindRender()');
    ok('by part of the number ("82")', /2026-82/.test(p.els.orFindList.innerHTML) && !/2026-80/.test(p.els.orFindList.innerHTML), p.els.orFindList.innerHTML);
    p.els.orMoveSo.value = ''; p.els.orCanMove.checked = true; p.run('orFindRender(true)');
    h = p.els.orFindList.innerHTML;
    ok('"Can still move to the new way": old-way orders with no invoice only', /2026-80/.test(h) && !/2026-81/.test(h) && !/2026-82/.test(h) && !/2027-01/.test(h), h);
    p.els.orMoveSo.value = 'zzz'; p.run('orFindRender()');
    ok('  none fits: it says so', /No old-way order without an invoice fits\./.test(p.els.orFindList.innerHTML), p.els.orFindList.innerHTML);
    p.els.orMoveSo.value = ''; p.run('orFindRender(true); orFindPick(0)');
    ok('picking one fills the box, opens its sheet and sets Move to the other way', p.els.orMoveSo.value === '2026-80' && p.run('__opened[0][0]') === '2026-80' &&
       p.els.orMoveWay.value === 'new' && /2026-80 \(ACME CORP\) is recorded the old way\./.test(p.els.orMoveNow.textContent), p.els.orMoveNow.textContent);

    p.run('__asked = null; __shown = 0; orAsk = function (o) { __asked = o; return Promise.resolve("Still open: record it the new way"); };' +
          'orShow = function () { __shown++; return Promise.resolve(); };' +
          'postFlow = function (a, q) { __mv = [a, q]; return Promise.resolve({ success: true, soNo: q.soNo, mode: q.mode, message: q.soNo + " is now recorded the new way: its cost sheet reads its receivings and invoices." }); };');
    p.els.orSheetHost.hidden = false;
    await p.run('orMove()');
    ok('Move asks the reason with ready ones to tap', p.run('__asked.reason') === true && p.run('__asked.chips.join("|")') === 'Still open: record it the new way|Needs an invoice per delivery', p.run('__asked'));
    ok('  sends setOrderMode with that reason', p.run('__mv[0]') === 'setOrderMode' && p.run('__mv[1].note') === 'Still open: record it the new way' && p.run('__mv[1].mode') === 'new');
    ok('  the page stays where it is: no pane redraw, the message sits by Move, the order\'s sheet is drawn again in place',
       p.run('__shown') === 0 && /is now recorded the new way/.test(p.els.orMoveNow.textContent) && p.els.orMoveNow.classList.contains('or-ok') &&
       JSON.stringify(p.run('__opened[__opened.length - 1]')) === '["2026-80",true]', [p.run('__shown'), p.els.orMoveNow.textContent, p.run('__opened')]);
    ok('  and the list knows its new way (it drops out of "Can still move")', p.run('orSOs[0].orderWay') === 'new', p.run('orSOs[0]'));
    p.els.orMoveWay.value = 'legacy';
    await p.run('orMove()');
    ok('back to the old way offers its own ready reasons', /Moved by mistake: back to the old way/.test(p.run('__asked.chips.join("|")')), p.run('__asked.chips'));
    p.run('postFlow = function () { return Promise.resolve({ success: false, message: "2026-80 already has invoice INV-9." }); };');
    p.els.orMoveWay.value = 'new';
    await p.run('orMove()');
    ok('a refusal is said by the Move button too', /already has invoice INV-9/.test(p.els.orMoveNow.textContent) && !p.els.orMoveNow.classList.contains('or-ok'), p.els.orMoveNow.textContent);
    ok('the Move button is back after the trip', p.els.orMoveGo.textContent === 'Move' && !p.els.orMoveGo.disabled, p.els.orMoveGo.textContent);
    const src = read('js/order-recording.js');
    ok('the cutover is "dated or typed in on or after" (an order DATED from the start is new too, A429)', /Orders dated or typed in on or after/.test(src) && !/Orders created on or after/.test(src));
    ok('the find box is a combobox with a listbox', /id="orMoveSo" type="search"[^>]*role="combobox"/.test(src) && /id="orFindList" role="listbox"/.test(src) && /id="orMoveNow" aria-live="polite"/.test(src));
  }

  sec('F · saves: slow ones say so, and are asked once more, never twice');
  {
    const p = load([], 'flow-ar-aging.html', ACC);
    el(p, 'msgX'); el(p, 'btnX');
    p.els.btnX.textContent = 'Record';
    p.run('flowMsg = function (id, t, ok) { var e = document.getElementById(id); e.textContent = t; e.style.display = "block"; };');
    const ret = await p.run('(function () { var b = flowSaving(document.getElementById("btnX"), { msg: "msgX" }); __b = b; return b.trip(Promise.resolve({ success: true })); })()');
    ok('during a trip the button names the stage, and past 20 s the line says it cannot save twice (timers run at once in this harness)',
       ret.success && p.els.btnX.disabled === true && p.els.btnX.textContent === 'Recording…', p.els.btnX.textContent);
    ok('  the line goes when the answer comes', p.els.msgX.style.display === 'none', p.els.msgX);
    p.run('__b.stage("Waiting for your answers…")');
    ok('  a stage between trips', p.els.btnX.textContent === 'Waiting for your answers…');
    p.run('__b.done("Record")');
    ok('  done: the button is back', p.els.btnX.textContent === 'Record' && p.els.btnX.disabled === false);
    ok('the line, word for word', p.run('FLOW_SLOW_LINE') === 'Still recording. Keep this window open. It cannot save twice.');

    p.run('__f = []; __replies = []; fetch = function (u, o) { __f.push(JSON.parse(o.body)); var r = __replies.shift(); return Promise.resolve({ ok: r[0] === 200, status: r[0], json: function () { return Promise.resolve(r[1]); } }); };');
    p.run('__replies = [[504, { success: false, timedOut: true, message: "Google took longer than expected" }], [200, { success: true, collectionNo: "C-1", duplicate: true, message: "Collection C-1 recorded." }]];');
    let r = await p.run('_postFlowSecured("recordCollection", { arNo: "AR-1", clientRef: "CR-1" })');
    ok('a save that timed out at Flask (504), with a clientRef: asked once more with the SAME clientRef', p.run('__f.length') === 2 && p.run('__f[1].params.clientRef') === 'CR-1', p.run('__f'));
    ok('  and the answer says so: "… recorded. The first answer was slow."', r.success && r._slow === true && r.message === 'Collection C-1 recorded. The first answer was slow.', r);
    p.run('__f = []; __replies = [[504, { success: false, timedOut: true, message: "Google took longer than expected" }]];');
    let threw = null;
    try { await p.run('_postFlowSecured("recordCollection", { arNo: "AR-1" })'); } catch (e) { threw = e.message; }
    ok('  without a clientRef it is never sent again (it could record twice)', p.run('__f.length') === 1 && /longer than expected/.test(threw), threw);
    p.run('__f = []; __replies = [[504, { success: false, timedOut: true, message: "slow" }]];');
    threw = null;
    try { await p.run('_postFlowSecured("approvePO", { poNo: "PO-1", clientRef: "CR-2" })'); } catch (e) { threw = e.message; }
    ok('  nor a save the server does not de-duplicate by clientRef', p.run('__f.length') === 1 && threw === 'slow', threw);
    p.run('__f = []; __replies = [[504, { timedOut: true, message: "a" }], [504, { timedOut: true, message: "b" }], [504, { timedOut: true, message: "c" }], [200, { success: true }]];');
    threw = null;
    try { await p.run('_postFlowSecured("createInvoice", { clientRef: "CR-3" })'); } catch (e) { threw = e.message; }
    ok('  three tries at most, then it is said', p.run('__f.length') === 3 && threw === 'c', [p.run('__f.length'), threw]);
    p.run('flowTimings.length = 0; _flowTime("getShipments", Date.now() - 7800, { _ms: 3909 }, 1)');
    const t = p.run('flowTimings[0]');
    ok('timings: window.flowTimings keeps the call, its total and the server\'s own time', t.action === 'getShipments' && t.ms >= 7800 && t.server === 3909 && t.tries === 1, t);
    p.run('for (var i = 0; i < 40; i++) _flowTime("getX", Date.now(), {}, 1)');
    ok('  the last 30 only', p.run('flowTimings.length') === 30);
  }

  sec('W · the other pages');
  {
    const so = read('js/flow-sales-orders.js');
    ok('Sales Orders: an earlier month is asked with the Client PO date tip (the 31 days are gone)', !/SO_BACK_DAYS/.test(so) && /in a month before this one/.test(so) && /Client PO date/.test(so));
    ok('  a closed month\'s reason is asked while the new way is on, with or without the safeguards', /if \(soSg \|\| soO2c\) res = await flowWithReason/.test(so));
    const po = read('js/flow-purchase-orders.js');
    ok('Purchase Orders: the old-way "more than the order sells" question, one tap', /poQtyOver: 'confirmPoQty'/.test(po) && /title: 'More than the order sells', ok: 'Save this PO too'/.test(po));
    const cl = read('js/collect.js');
    ok('the Collect phone app: a quick reason is one yes ("Yes, none was withheld"), not a typed box', /probs\.every\(p => p && p\.quick\)/.test(cl) && /Yes, none was withheld/.test(cl));
    const ships = read('js/flow-o2c-orders.js');
    ok('Shipments: the two new statuses are listed and filterable, with the note under the status', /'Partly arrived'/.test(ships) && /'Partly delivered'/.test(ships) && /o2c-ship-note/.test(ships));
    const api = read('js/api.js');
    ok('the home cards count a partly arrived or partly delivered shipment as arrived (hxSmMatch)', /function hxSmMatch/.test(api));
    const iv = read('js/flow-invoices-o2c.js');
    ok('Invoices: "No delivery receipt" bills only what has come in, and says what was left off', /not received yet: left off this invoice\./.test(iv) &&
       /Bills goods already received, and services, with a reason\./.test(iv));
    ok('  the A145 "no landed cost… issue it" box is not asked on a new-way order', /noCostLines/.test(read('js/flow-invoices.js')) && /ivIsNew\(ivCurrent\) \? 0/.test(read('js/flow-invoices.js')));
  }

  console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
  process.exitCode = FAIL ? 1 : 0;
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exitCode = 1; });
