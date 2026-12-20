/* A331 — the one "this needs a reason" dialog, shared by every page that saves orders, invoices or payments.

   When a save breaks a safeguard (EWT off, billing above the order, a cheque already used…) FlowAPI 169
   answers { success:false, needsReason:'rule,rule', problems:[{rule, ref, expected, entered, message}] }
   and writes nothing. This shows what was expected and what was entered, asks why, and the page resends
   the SAME payload (same clientRef) with overrideReason. The reason lands on the Overrides sheet, which
   the Month check lists, so an override is a recorded decision rather than a click-through.

     flowAskReason(res)            → Promise<string|null>   the reason typed, or null if cancelled
     flowWithReason(res, resend)   → if res needs a reason, ask, then return resend({ overrideReason });
                                     otherwise return res unchanged. Fits the pages' existing confirm loops.

   Needs flow-api.js (flowEsc, flowMoney) and flow.css (.flow-modal-overlay). */

const FLOW_REASON_MIN = 10;   // the server refuses shorter (_sgResolve)

const FLOW_REASON_RULES = {
  ewtMissing:         'No EWT entered',
  ewtMismatch:        'EWT is not what the customer’s rate gives',
  overCollect:        'More than the balance due',
  zeroReceivable:     'Nothing is due on this invoice',
  duplicatePayment:   'This looks like a payment already recorded',
  duplicateReference: 'This cheque or reference was already used',
  overBilling:        'Billing goes above the sales order total',
  duplicateInvoice:   'This looks like an invoice already raised',
  reinvoice:          'This sales order is already invoiced',
  vatTypeMismatch:    'The VAT type differs from the sales order',
  unknownCustomer:    'The customer is not on the Clients list',
  // A432 — the review of 20 Dec 2026 (FlowAPI 210)
  deliveredByHand:      'Set Delivered with no invoice or delivered shipment',
  zeroCost:             'An item has no cost (COGS 0)',
  unreceivedByDirector: 'Billing goods not received yet (director)',
  poNoPurpose:          'The purchase order names no sales order or purpose',
  receivingNoPO:        'The receiving names no purchase order',
  bulkImport:         'Bulk import of payments',
  // A426 — the new way of recording orders (FlowAPI 205)
  futureDate:              'The date is in the future',
  dateBeforeOrder:         'Dated before the sales order',
  dateBeforeGoods:         'Invoiced before the goods arrived',
  dateBeforeInvoice:       'Paid before the invoice date',
  beyondReceived:          'More is billed than was received',
  invoiceWithoutDelivery:  'No delivery receipt is named',
  deliveryBilledTwice:     'This delivery is already on an invoice',
  deliveredAboveOrdered:   'More is delivered than was ordered',
  deliveredBeforeReceived: 'More is delivered than has come in',
  unapprovedPO:            'The purchase order is not approved yet',
  secondPO:                'The order already has a purchase order',
  poQtyAboveOrder:         'The PO quantity is above the order',
  poCostAbovePrice:        'The PO cost is above the selling price',
  soDateClosedMonth:       'The order is dated in a closed month'   // A430
};

/* A429 — the example under the box fits the question (it always said “2307 to follow”, even for a date). */
const FLOW_REASON_EG = [
  [/^ewt/, '“2307 to follow”, “withheld on gross per the 2307”'],
  // A432 — the new questions (FlowAPI 210), each with an example of its own
  [/^deliveredByHand/, '“delivered with DR 0815 on 11 Dec, signed copy filed”'],
  [/^zeroCost/, '“supplier not paid yet, the cost follows”, “free replacement under warranty”'],
  [/^unreceivedByDirector/, '“client pays on invoice; goods land on the 22nd”'],
  [/^receivingNoPO/, '“free replacement sent by the supplier”, “return from the client”'],
  [/^unknownCustomer/, '“new client, details to follow from sales”'],
  [/^(futureDate|dateBefore)/, '“delivered on the 3rd, recorded late”, “the client’s copy is dated ahead”'],
  [/^soDate/, '“client’s PO of 15 Nov, missed at month end; approved by the director”'],
  [/^(overCollect|zeroReceivable)/, '“client paid a round figure, refund to follow”'],
  [/^duplicate/, '“second payment with the same cheque number”, “entered again after a void”'],
  [/^(overBilling|reinvoice|vatTypeMismatch)/, '“balance of the down payment”, “price change agreed by email”'],
  [/^(invoiceWithoutDelivery|deliveryBilledTwice|beyondReceived)/, '“picked up at the office, no delivery receipt”'],
  [/^delivered/, '“shipped straight from the supplier to the client”'],
  [/^(secondPO|poQty|poCost|unapprovedPO)/, '“second supplier for the remaining units”, “approval given by phone”']
];
function flowReasonExample(rule) {
  const r = String(rule || '').split(',')[0].trim();
  const hit = FLOW_REASON_EG.filter(x => x[0].test(r))[0];
  return hit ? hit[1] : '“say what happened and who agreed”';
}

function _flowReasonVal(v, kind) {
  if (v === '' || v == null) return '—';
  if (kind === 'text') return String(v);   // A426: a date, an invoice count or a status, never money ("₱2.00" for "invoice no. 2")
  if (kind === 'qty') return typeof v === 'number' ? v.toLocaleString() : String(v);
  return typeof v === 'number' ? flowMoney(v, 'PHP') : String(v);
}

function _flowReasonEl() {
  let el = document.getElementById('flowReasonModal');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'flowReasonModal';
  el.className = 'flow-modal-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'flowReasonTitle');
  el.innerHTML = `
    <div class="flow-modal" style="max-width:560px;">
      <h3 id="flowReasonTitle">This needs a reason</h3>
      <div class="sub">Nothing has been saved yet. Check the figures below. If they are right, say why and save; the reason is recorded and shown on the Month check.</div>
      <div id="flowReasonList"></div>
      <div class="flow-form" style="margin-top:.75rem;">
        <div class="full">
          <label for="flowReasonText">Reason <span id="flowReasonEg" style="font-weight:400;color:var(--hx-ink-3);"></span></label>
          <textarea id="flowReasonText" rows="3" maxlength="300" style="width:100%;"></textarea>
          <div id="flowReasonCount" style="font-size:12px;color:var(--hx-ink-3);margin-top:.25rem;"></div>
        </div>
      </div>
      <div class="flow-modal-foot">
        <button type="button" class="btn btn-secondary" id="flowReasonCancel">Don’t save</button>
        <button type="button" class="btn btn-primary primary" id="flowReasonOk" disabled>Save with this reason</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  return el;
}

/* A427 F7 — opts.action { note, label, run }: a way out of the reason when a better form fits (one cheque over several
   invoices). The window closes as "not saved", then run() opens that form. */
function flowAskReason(res, opts) {
  const el = _flowReasonEl();
  const act = opts && opts.action;
  const problems = (res && res.problems && res.problems.length) ? res.problems
    : [{ rule: String((res && res.needsReason) || ''), message: (res && res.message) || '' }];
  document.getElementById('flowReasonList').innerHTML = problems.map(p => {
    const showFig = !(p.expected === undefined && p.entered === undefined);
    return `<div style="border:1px solid var(--hx-glass-line);border-radius:var(--hx-r-md, 10px);padding:.6rem .75rem;margin-top:.5rem;">
      <div style="font-weight:700;">${flowEsc(FLOW_REASON_RULES[p.rule] || p.rule || 'Check this')}${p.ref ? ` <span style="font-weight:400;color:var(--hx-ink-3);">· ${flowEsc(p.ref)}</span>` : ''}</div>
      ${showFig ? `<div style="display:grid;grid-template-columns:auto 1fr;gap:.15rem .75rem;margin-top:.35rem;font-variant-numeric:tabular-nums;">
        <span style="color:var(--hx-ink-3);">Expected</span><span>${flowEsc(_flowReasonVal(p.expected, p.kind))}</span>
        <span style="color:var(--hx-ink-3);">Entered</span><span>${flowEsc(_flowReasonVal(p.entered, p.kind))}</span></div>` : ''}
      <div style="font-size:12.5px;color:var(--hx-ink-2, var(--hx-ink-3));margin-top:.35rem;">${flowEsc(p.message || '')}</div>
    </div>`;
  }).join('') + (act ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem;margin-top:.6rem;padding:.6rem .75rem;border-radius:var(--hx-r-md, 10px);background:var(--hx-navy-soft, var(--hx-inset));">
      <span style="flex:1 1 220px;font-size:12.5px;">${flowEsc(act.note || '')}</span>
      <button type="button" class="btn btn-sm primary" id="flowReasonAlt">${flowEsc(act.label || 'Open')}</button></div>` : '');
  const eg = document.getElementById('flowReasonEg');
  if (eg) eg.textContent = '— at least ' + FLOW_REASON_MIN + ' characters, e.g. ' + flowReasonExample(problems[0] && problems[0].rule);
  const alt = document.getElementById('flowReasonAlt');
  const txt = document.getElementById('flowReasonText');
  const okBtn = document.getElementById('flowReasonOk');
  const cancel = document.getElementById('flowReasonCancel');
  const count = document.getElementById('flowReasonCount');
  txt.value = '';
  const refresh = () => {
    const n = txt.value.trim().length;
    okBtn.disabled = n < FLOW_REASON_MIN;
    // never empty: the line keeps its height, so the buttons do not jump as the reason is typed
    count.textContent = n < FLOW_REASON_MIN ? (FLOW_REASON_MIN - n) + ' more characters needed' : 'Recorded with your name when you save.';
  };
  refresh();
  const back = document.activeElement;
  el.classList.add('open');
  setTimeout(() => txt.focus(), 30);
  return new Promise(resolve => {
    const done = (val) => {
      el.classList.remove('open');
      txt.oninput = okBtn.onclick = cancel.onclick = el.onkeydown = el.onclick = null;
      if (alt) alt.onclick = null;
      if (back && back.focus) try { back.focus(); } catch (e) { /* the opener may be gone */ }
      resolve(val);
    };
    txt.oninput = refresh;
    okBtn.onclick = () => { if (!okBtn.disabled) done(txt.value.trim()); };
    cancel.onclick = () => done(null);
    if (alt) alt.onclick = () => { done(null); try { act.run(); } catch (e) { /* the form it opens reports its own errors */ } };
    el.onclick = (e) => { if (e.target === el) done(null); };
    el.onkeydown = (e) => { if (e.key === 'Escape') done(null); };
  });
}

/* res came back from a save. If it needs a reason, ask; resend(extra) must post the same payload plus
   extra and return the new response. A cancelled dialog returns a plain refusal the page can show. */
async function flowWithReason(res, resend, opts) {
  if (!res || res.success || !res.needsReason) return res;
  /* A429 — every problem carries the server's own one-tap reason (`quick`: one cheque over several invoices of one
     client, FlowAPI 208): a plain yes, and that reason is what is recorded. Anything else still asks in words. */
  const quick = flowQuickReason(res.problems);
  if (quick) {
    if (!await flowQuickAsk(res.problems)) return { success: false, cancelled: true, message: 'Not saved. ' + (res.message || '') };
    return resend({ overrideReason: quick });
  }
  const reason = await flowAskReason(res, opts);
  if (!reason) return { success: false, cancelled: true, message: 'Not saved. ' + (res.message || '') };
  return resend({ overrideReason: reason });
}

/* A429 — the one-tap answer: the reason to record when EVERY problem has one, else ''. */
function flowQuickReason(problems) {
  const ps = problems || [];
  return ps.length && ps.every(p => p && p.quick) ? ps.map(p => p.quick).join(' ').slice(0, 300) : '';
}
/* A430 — the one-tap question in the words of its rule (the cheque was the only one in A429). */
const FLOW_QUICK_ASK = {
  duplicateReference: { title: 'One cheque for several invoices?', ok: 'Yes, same cheque', tail: 'If this is one cheque paying several invoices, say yes: that is recorded as the reason.' },
  ewtMissing: { title: 'No EWT withheld?', ok: 'Yes, none withheld', tail: 'If the client paid without withholding tax, say yes: that is recorded as the reason.' }
};
function flowQuickAsk(problems) {
  const ps = problems || [], rules = ps.map(p => p.rule).filter((r, i, a) => a.indexOf(r) === i);
  const w = rules.length === 1 && FLOW_QUICK_ASK[rules[0]] ? FLOW_QUICK_ASK[rules[0]]
    : { title: 'Save it?', ok: 'Yes, save', tail: 'Saying yes records: ' + flowQuickReason(ps) };
  const text = ps.map(p => p.message || '').join(' ') + ' ' + w.tail;
  return typeof flowConfirm === 'function' ? flowConfirm(text, { title: w.title, ok: w.ok, cancel: 'Don’t save' })
    : Promise.resolve(window.confirm(text));
}

/* A429 — a question the page can see coming (a date after today, a cheque used before), asked BEFORE the trip so the
   first trip is the save. problems: [{rule, ref, expected, entered, kind, message, quick?}] in the server's own shape.
   → {} when there is nothing to ask, null when the person backs out, else { overrideReason, overrideRules }.
   overrideRules tells the server which rules were shown: a problem outside them is asked again in full (FlowAPI 208
   _reasonFor), so an answer given here can never cover something the person did not see. Call it only on 208+. */
async function flowPreAsk(problems) {
  const ps = (problems || []).filter(Boolean);
  if (!ps.length) return {};
  /* FlowAPI 207 does not read overrideRules: a reason sent ahead would cover every problem there, seen or not. So on
     207 nothing is asked here and the server asks after the trip, as before. */
  if (typeof flowVersionAtLeast !== 'function' || !await flowVersionAtLeast(208)) return {};
  const rules = ps.map(p => p.rule).join(',');
  /* A430 — a problem the person already answered on the form (answered: true, with its quick reason: "No EWT
     withheld") is not asked again; its reason goes first in what is recorded. */
  const told = ps.filter(p => p.answered && p.quick), ask = ps.filter(p => !(p.answered && p.quick));
  const toldWhy = told.map(p => p.quick).join(' ');
  if (!ask.length) return { overrideReason: toldWhy.slice(0, 300), overrideRules: rules };
  const quick = flowQuickReason(ask);
  if (quick) return (await flowQuickAsk(ask)) ? { overrideReason: (toldWhy ? toldWhy + ' ' : '') + quick, overrideRules: rules } : null;
  const reason = await flowAskReason({ needsReason: ask.map(p => p.rule).join(','), problems: ask, message: ask.map(p => p.message).join(' ') });
  return reason ? { overrideReason: ((toldWhy ? toldWhy + ' ' : '') + reason).slice(0, 300), overrideRules: rules } : null;
}

/* A429 — the date rules of one save (FlowAPI _o2cDateProblems), in the server's own shape and words, for flowPreAsk.
   kind: 'invoice' | 'delivery' | 'collection' | 'receiving'; ctx: { ref, soDate, invDate }. Only what the page can
   be sure of: a rule it cannot see (an invoice dated before its goods arrived) is still asked by the server. */
function flowDatePre(kind, day, ctx) {
  const out = [], c = ctx || {}, d = String(day || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return out;
  const iso = v => { const x = typeof flowDate === 'function' ? flowDate(v) : String(v || ''); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : ''; };
  const today = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10), ref = String(c.ref || '');
  if (d > today) out.push({ rule: 'futureDate', ref, kind: 'text', expected: 'today or earlier (' + today + ')', entered: d, message: 'This ' + kind + ' is dated ' + d + ', after today.' });
  const so = iso(c.soDate), inv = iso(c.invDate);
  if ((kind === 'invoice' || kind === 'delivery') && so && d < so) out.push({ rule: 'dateBeforeOrder', ref, kind: 'text', expected: 'on or after ' + so, entered: d,
    message: 'The ' + kind + ' is dated ' + d + ', before its sales order (' + so + ').' });
  if (kind === 'collection' && inv && d < inv) out.push({ rule: 'dateBeforeInvoice', ref, kind: 'text', expected: 'on or after ' + inv, entered: d,
    message: 'The payment is dated ' + d + ', before its invoice (' + inv + ').' });
  return out;
}
