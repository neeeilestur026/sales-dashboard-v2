/* flow-payment-requests.js — Type 'PO' supplier payment requests (PRF).
   Load a PO → request supplier payment. Approval: Admin → Management → Director, then marked Paid
   with proof by the director (bank/online transfers) or accounting (every other method).
   Reuses the legacy PRF PDF via /flow/payment-request-pdf. */

let prSession = null, prCanCreate = false, prPOs = [], prList = [], prAP = {}, prAPCount = {};
let prAPPaid = {};   // A158: per-PO paid-to-date
let prPaidFC = {};   // A426 F4 — per foreign PO: paid requests in the PO's own currency
/* A180: open requests are kept as ROWS, not a per-PO total, because the amount calculator has to be
   able to exclude the request currently being edited. A pre-summed map cannot answer "what is left
   ignoring this record", and without that a revised request counts its own amount against itself —
   remaining reads 0 and the record becomes uneditable. Mirrors the server's
   _poRemainingPayable(poNo, excludePrNo). */
let prOpenReqRows = [];   // [{ poNo, prNo, amount }]
let prSuppliers = {};   // A145: supplier name (lower) → master record, for bank-detail prefill

document.addEventListener('DOMContentLoaded', async () => {
  prSession = requireOversight();           // admin/accounting/management/director
  if (!prSession) return;
  prCanCreate = prSession.role === 'admin' || prSession.role === 'accounting';
  renderNavbar('flow-payment-requests');
  if (typeof renderFlowNav === 'function') renderFlowNav('flow-payment-requests.html');
  /* A432 — 4.4: the list no longer waits for the form's three rounds (PO options, version checks, the pay gate): it is
     read at once, shown from the last-known copy while it comes, and drawn again once the pay gate is known. */
  const prListP = loadPRs();
  if (!prCanCreate) document.getElementById('formCard').style.display = 'none';
  else {
    flowFormFold({ label: 'New payment request' });   // A432 — the list first, one New button
    document.getElementById('dueDate').value = '';
    prWatchAmount();          // A180: an overtyped amount marks the portion 'Custom'
    // A224: once someone picks a method deliberately, nothing defaults over it again.
    const _pm = document.getElementById('paymentMethod');
    if (_pm) _pm.addEventListener('change', () => { prMethodTouched = true; });
    await Promise.all([loadPOOptions(), loadSuppliers()]);
    prSyncPortionUi();        // start disabled — no PO is loaded yet
    await Promise.all([prCheckPortionBackend(), prCheckPerPOBackend()]);
    prSyncCreateGate();       // A225: the version gate has resolved, so apply it
  }
  await prInitPayGate();   // A156: Mark Paid only once the backend is v92
  await prListP;
  if (prList.length) renderPRs();   // A432 — again, now that Mark Paid knows whether it may show
  if (String(prSession.role || '').toLowerCase() === 'director') prCashInit();   // A426 F3
  hxDeepLink(() => flowOpenNew('loadPO'));   // A378 — the phone app's + button
});

// A145: supplier master → auto-fill bank details on the payment request.
let prSuppliersLoaded = false;   // A325 — the mirror save rewrites the whole row; never from an unknown "before"
async function loadSuppliers() {
  prSuppliers = {}; prSuppliersLoaded = false;
  try {
    const r = await fetchFlow('getSuppliers');
    if (r && r.success !== false) prSuppliersLoaded = true;
    ((r && r.data) || []).forEach(s => { prSuppliers[String(s.supplier).toLowerCase()] = s; });
  } catch (e) { /* prefill is best-effort */ }
}

async function loadPOOptions() {
  try {
    const [po, ap, reqs] = await Promise.all([
      fetchFlow('getPurchaseOrders').catch(() => ({ data: [] })),
      fetchFlow('getAPAging').catch(() => ({ data: [] })),
      fetchFlow('getPaymentRequests').catch(() => ({ data: [] })),
    ]);
    prPOs = (po && po.data) || [];
    prAP = {};
    prAPCount = {};
    prAPPaid = {};
    prPaidFC = {};
    prOpenReqRows = [];
    ((ap && ap.data) || []).forEach(a => {
      const k = String(a.poNo);
      prAP[k] = (prAP[k] || 0) + (flowNum(a.amountPHP) || 0) - 0;
      prAPPaid[k] = (prAPPaid[k] || 0) + flowNum(a.paidPHP);
      // Count only entries carrying an amount — a zeroed/annotated stale row shouldn't warn.
      if (flowNum(a.amountPHP) > 0) prAPCount[k] = (prAPCount[k] || 0) + 1;
    });
    // A158: what other live requests have already claimed on each PO, so the deposit → balance flow
    // defaults to the REMAINING amount instead of re-requesting the whole payable.
    ((reqs && reqs.data) || []).forEach(r => {
      const st = String(r.status || '');
      if (String(r.type) === 'PO' && st === 'Paid' && String(r.currency || 'PHP').toUpperCase() === prPOCurrency(r.poNo))
        prPaidFC[String(r.poNo)] = (prPaidFC[String(r.poNo)] || 0) + flowNum(r.amount);   // A426 F4
      if (String(r.type) !== 'PO' || st === 'Rejected' || st === 'Paid') return;
      // A225: `status` rides along for the one-per-PO gate. The filter above already excludes exactly
      // the pair the rule treats as finished, so no second pass and no second fetch is needed.
      prOpenReqRows.push({ poNo: String(r.poNo), prNo: String(r.prNo), status: st, amount: flowNum(r.amount),
        currency: String(r.currency || 'PHP').toUpperCase() });
    });
    /* A225 — mark a PO that already carries a live request, so the refusal is visible BEFORE the
       form is filled in. ANNOTATE, never `disabled`: a blocked PO must stay selectable so
       loadFromPO can explain why and name the record. The reasoning at prPortionBlocked below
       applies verbatim — a disabled control with no explanation reads as a broken page. */
    const openOn = poNo => prOpenReqRows.filter(r => r.poNo === String(poNo))[0];
    document.getElementById('loadPO').innerHTML = '<option value="">— select a purchase order —</option>' +
      prPOs.slice().sort((a, b) => (flowDate(b.date) || '').localeCompare(flowDate(a.date) || ''))
        .map(p => {
          const live = openOn(p.poNo);
          return `<option value="${flowEsc(p.poNo)}">${flowEsc(p.poNo)} — ${flowEsc(p.supplier)} (${flowEsc(p.currency)} ${flowNum(p.total).toLocaleString()})`
            + (live ? ` · ${flowEsc(live.prNo)} open` : '') + '</option>';
        }).join('');
  } catch (e) { /* leave empty */ }
}

/** A158: payable − already paid − what other live requests have claimed. A PO is usually settled in
 *  one payment, but when a deposit has gone out the balance request must default to what is LEFT.
 *  A180: excludePrNo leaves ONE request out of the "already claimed" total — pass the record being
 *  edited, or its own amount counts against itself and every edit sees remaining 0. */
function prRemaining(poNo, excludePrNo) {
  const k = String(poNo), skip = String(excludePrNo || '');
  /* A426 F4 — a foreign PO's request is in the PO's currency, so its portions are too: the order's own
     foreign total, the paid requests in that currency, and the open ones. The peso payable used to fill
     the USD box (50% of ₱56,000 typed as USD 28,000). */
  const cur = prPOCurrency(k);
  if (cur !== 'PHP') {
    const po = prPOs.find(x => String(x.poNo) === k) || {};
    const amountFC = flowNum(po.total), paidFC = prPaidFC[k] || 0;
    const openFC = prOpenReqRows.reduce((t, r) => (r.poNo === k && r.prNo !== skip && r.currency === cur) ? t + r.amount : t, 0);
    return { amount: amountFC, paid: paidFC, open: openFC, remaining: amountFC - paidFC - openFC, currency: cur };
  }
  const amount = prAP[k] || 0, paid = prAPPaid[k] || 0;
  const open = prOpenReqRows.reduce((t, r) =>
    (r.poNo === k && r.prNo !== skip) ? t + r.amount : t, 0);
  return { amount, paid, open, remaining: amount - paid - open, currency: 'PHP' };
}

/* ══════════════════════════════════════════════════════════════════════════
   A180 — the payment portion: which slice of the PO this request is.
   A PO is often settled 50% down, 50% on delivery. Before this, the only number the form offered was
   the whole remaining payable, so a down payment meant knowing to overtype half by hand — which is
   how PRF-2026-69 and -70 came to be filed for 100% of their POs.
   ══════════════════════════════════════════════════════════════════════════ */
const PR_PORTIONS = ['50% DP', 'Balance', 'Full'];
const prRound2 = v => Math.round(v * 100) / 100;

/** What each portion is worth on a PO. 50% DP is half the FULL payable — that is what "50% DP of the
 *  purchase order" means, and it stays right no matter how many requests came before. Balance is the
 *  RESIDUAL, never half again: on an odd payable (34,146.01) a DP rounds to 17,073.01, so a balance
 *  computed as half would oversubscribe by a centavo and the server's +0.005 cap would refuse it. */
function prPortionAmount(poNo, portion, excludePrNo) {
  const rem = prRemaining(poNo, excludePrNo);
  if (portion === '50% DP') return prRound2(rem.amount / 2);
  if (portion === 'Full') return prRound2(rem.amount);
  if (portion === 'Balance') return prRound2(Math.max(0, rem.remaining));
  return null;
}

/* ── A225 — one live payment request per purchase order ───────────────────────────────────────────
 *
 * The browser's half of the rule. The server refuses the save; this stops someone filling in a whole
 * form first. `prOpenReqRows` already holds exactly the right rows — it is built from a fetch that
 * filters on the same Rejected/Paid pair — so there is no extra call.
 *
 * `prPerPOGateLive` is the version gate. Below FlowAPI v129 the dropdown annotation still shows (it
 * is true either way) but Save is never disabled: between the Render deploy and the Apps Script paste
 * the page must not refuse work the server would happily accept. */
let prPerPOGateLive = false;

async function prCheckPerPOBackend() {
  try { prPerPOGateLive = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(129) : false; }
  catch (e) { prPerPOGateLive = false; }
}

/** Why a NEW request cannot be raised on this PO — '' when it can. */
function prPerPOBlocked(poNo, excludePrNo) {
  if (typeof flowPRPerPOProblem !== 'function') return '';
  const skip = String(excludePrNo || '');
  return flowPRPerPOProblem(poNo, prOpenReqRows.filter(
    r => r.poNo === String(poNo) && r.prNo !== skip));
}

/* Disable Save, with the reason visible, when the loaded PO already carries a live request.
 *
 * Called from loadFromPO, prEdit AND resetForm. prEdit is the one that matters: it sets
 * loadPO.value directly and deliberately never calls loadFromPO, so without re-running the gate
 * here, picking a blocked PO and then clicking Edit on another record would leave Save dead with no
 * visible reason. EDITING IS NEVER GATED — the server's guard is on create only, because the PO
 * cannot be changed by an edit at all. */
function prSyncCreateGate() {
  const btn = document.getElementById('saveBtn');
  const poNo = (document.getElementById('loadPO') || {}).value || '';
  const editing = (document.getElementById('prNo') || {}).value || '';
  const reason = (!editing && poNo && prPerPOGateLive) ? prPerPOBlocked(poNo, editing) : '';
  if (btn) {
    btn.disabled = !!reason;
    btn.title = reason || '';
    btn.style.opacity = reason ? '0.5' : '';
  }
  return reason;
}

/** Why a portion can't be used on this PO — '' when it can. The reason is shown, never swallowed:
 *  a disabled button with no explanation reads as a broken page. */
function prPortionBlocked(poNo, portion, excludePrNo) {
  /* A225 FIRST: when the PO already carries a live request the real cause is that, not the
     arithmetic. Without this the buttons would go grey saying "nothing is left on this PO", which is
     both true and the wrong explanation. */
  if (!excludePrNo) {
    const perPO = prPerPOBlocked(poNo, excludePrNo);
    if (perPO) return perPO;
  }
  const rem = prRemaining(poNo, excludePrNo);
  if (!(rem.amount > 0)) {
    return 'This PO has no payable in AP Aging yet, so there is nothing to take a portion of.';
  }
  // The A144 duplicate-AP case. Create refuses outright; the EDIT path has no such stop, so the
  // calculator must not quietly halve a doubled sum (the PRF-2026-63 incident).
  if ((prAPCount[String(poNo)] || 0) > 1) {
    return 'This PO has more than one AP entry with an amount — the payable would be their sum. ' +
           'Resolve the duplicate in AP Aging before choosing a portion.';
  }
  // Nothing left at all — one honest reason for all three, rather than "only ₱0.00 is still owed".
  if (!(rem.remaining > 0)) {
    return 'Nothing is left on this PO — it is already fully paid or requested.';
  }
  const want = prPortionAmount(poNo, portion, excludePrNo);
  if (want > rem.remaining + 0.005) {
    return `Only ${flowMoney(Math.max(0, rem.remaining), 'PHP')} is still owed on this PO, ` +
           `but ${portion === '50% DP' ? 'a 50% down payment' : 'the full payment'} would be ` +
           `${flowMoney(want, 'PHP')}.`;
  }
  return '';
}

/** Paint the buttons from the hidden field, and enable/disable each against what the PO still owes. */
function prSyncPortionUi() {
  const group = document.getElementById('prPortionGroup');
  if (!group) return;
  const poNo = document.getElementById('loadPO').value;
  const active = document.getElementById('paymentPortion').value;
  const editing = document.getElementById('prNo').value || '';
  PR_PORTIONS.forEach(portion => {
    const btn = group.querySelector(`[data-portion="${portion}"]`);
    if (!btn) return;
    const blocked = poNo ? prPortionBlocked(poNo, portion, editing) : 'Load a purchase order first.';
    btn.disabled = !!blocked;
    btn.setAttribute('aria-pressed', active === portion ? 'true' : 'false');
    btn.title = blocked || `${portion} — ${flowMoney(prPortionAmount(poNo, portion, editing) || 0, poNo ? prPOCurrency(poNo) : 'PHP')}`;
  });
}

/** A button click: set the portion AND the amount it implies. */
function prPickPortion(portion) {
  const poNo = document.getElementById('loadPO').value;
  if (!poNo) return;
  const editing = document.getElementById('prNo').value || '';
  if (prPortionBlocked(poNo, portion, editing)) return;
  document.getElementById('paymentPortion').value = portion;
  document.getElementById('amount').value = prPortionAmount(poNo, portion, editing);
  prSyncPortionUi();
  prRefreshBreakdown(poNo, editing);
}

/** Set the portion without touching the amount — for restoring a saved record. */
function prSetPortion(portion) {
  document.getElementById('paymentPortion').value =
    PR_PORTIONS.indexOf(portion) === -1 && portion !== 'Custom' ? '' : portion;
  prSyncPortionUi();
}

/* Hand-editing the amount means the portion no longer describes it. 'Custom' is kept DISTINCT from
   '': '' means nothing was chosen (a legacy row, an Other payable) and prints nothing on the PDF,
   while 'Custom' means deliberately hand-set and still prints the total and balance. Programmatic
   .value writes do not fire 'input', so our own writes above can't trip this. */
function prWatchAmount() {
  const amt = document.getElementById('amount');
  if (!amt || amt._prWatched) return;
  amt._prWatched = true;
  amt.addEventListener('input', () => {
    const active = document.getElementById('paymentPortion').value;
    if (!active || active === 'Custom') return;
    const poNo = document.getElementById('loadPO').value;
    const editing = document.getElementById('prNo').value || '';
    const want = prPortionAmount(poNo, active, editing);
    if (want === null || Math.abs(flowNum(amt.value) - want) > 0.005) prSetPortion('Custom');
  });
}

/** The payable breakdown under the amount, including what each portion would be worth. */
function prRefreshBreakdown(poNo, excludePrNo) {
  const bd = document.getElementById('apBreakdown');
  if (!bd) return;
  const rem = prRemaining(poNo, excludePrNo);
  bd.style.display = rem.amount > 0 ? '' : 'none';
  if (!(rem.amount > 0)) { bd.innerHTML = ''; return; }
  bd.innerHTML = `Payable ${flowMoney(rem.amount, rem.currency)}` +
    (rem.paid > 0 ? ` · paid ${flowMoney(rem.paid, rem.currency)}` : '') +
    (rem.open > 0 ? ` · other open requests ${flowMoney(rem.open, rem.currency)}` : '') +
    ` → <strong>remaining ${flowMoney(Math.max(0, rem.remaining), rem.currency)}</strong>` +
    `<br>50% DP ${flowMoney(prRound2(rem.amount / 2), rem.currency)} · ` +
    `balance ${flowMoney(Math.max(0, prRound2(rem.remaining)), rem.currency)} · ` +
    `full ${flowMoney(prRound2(rem.amount), rem.currency)}`;
}

/* The portion is stored by FlowAPI v101. Below that the buttons still work — they are a useful amount
   calculator either way — but the label itself would be dropped on save, so say so rather than let it
   vanish silently. Mirrors prInitPayGate's shape (flow-pr-actions.js:31). */
async function prCheckPortionBackend() {
  const note = document.getElementById('prPortionNote');
  if (!note) return;
  let okv = false;
  try { okv = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(101) : false; }
  catch (e) { okv = false; }
  note.style.display = okv ? 'none' : '';
  note.innerHTML = okv ? '' :
    '⚠ The buttons still calculate the amount, but the backend has not been updated to v101 yet, ' +
    'so which portion you picked will not be recorded or printed on the PRF.';
}

/* A222 — which currency is this request denominated in?
 *
 * A foreign purchase is owed in the supplier's currency: the obligation is USD 202, exactly, and the
 * peso is whatever the bank charges on the day. The form used to type pesos and the server used to
 * force 'PHP', so the peso estimate was recorded as though it were the debt. The box now follows the
 * ORDER, and the payload says so explicitly — without that the server would take the PO's currency
 * while the user was still typing pesos, and record a USD 119,083 obligation on an SGD order. */
function prPOCurrency(poNo) {
  const p = prPOs.find(x => String(x.poNo) === String(poNo));
  return String((p && p.currency) || 'PHP').toUpperCase();
}

/** Repaint the amount label, and show the peso estimate beside a foreign amount. */
function prSyncCurrencyUi(poNo) {
  const cur = prPOCurrency(poNo);
  const lbl = document.getElementById('amountLabel');
  const note = document.getElementById('prFxNote');
  if (lbl) lbl.textContent = 'Amount (' + cur + ') *';
  if (!note) return;
  if (cur === 'PHP') { note.style.display = 'none'; note.textContent = ''; return; }
  const p = prPOs.find(x => String(x.poNo) === String(poNo)) || {};
  const amt = flowNum(document.getElementById('amount').value);
  const totFC = flowNum(p.total), estPHP = flowNum(p.totalPHP);
  // Pro-rated from the ORDER's own estimate so the request can never imply a different rate from it.
  const est = (totFC > 0 && estPHP > 0 && amt > 0) ? (estPHP * amt / totFC)
            : (flowNum(p.exchangeRate) > 0 && amt > 0 ? amt * flowNum(p.exchangeRate) : 0);
  note.style.display = '';
  note.innerHTML = est > 0
    ? `This is the amount owed in <b>${flowEsc(cur)}</b>. Estimated cost <b>≈ ${flowMoney(est, 'PHP')}</b> ` +
      `— an estimate only; the real peso figure is recorded when the payment is marked paid.` +
      (p.fxBasis ? ` <span style="opacity:.8;">(${flowEsc(p.fxBasis)})</span>` : '')
    : `This is the amount owed in <b>${flowEsc(cur)}</b>. The order carries no peso estimate, so none is shown — ` +
      `the real figure is recorded when the payment is marked paid.`;
}

/* ── A224 — the payment method, defaulted rather than locked ──────────────────────────────────────
 *
 * The company's own description is "usually telegraphic transfer" for international suppliers and
 * "almost every time bank transfer or online" for local ones. Both of those words matter: a LOCK
 * would block the genuine exception instead of flagging it, so this only chooses the opening value
 * and leaves the select fully editable.
 *
 * It reads the PURCHASE ORDER'S CURRENCY rather than the sales order's supplier type, and that is
 * deliberate. A224 makes the currency follow the supplier type, so on any order that has one they say
 * the same thing — but the currency is a property of the order in front of you, already loaded here,
 * and it keeps working for a restock PO with no sales order and for the 13 orders nobody has
 * classified. A USD purchase is a wire whether or not anyone has ticked a box.
 *
 * The supplier master still wins where it names a method, because a specific supplier's known
 * arrangement beats a rule of thumb. And a deliberate choice beats both — see prMethodTouched. */
let prMethodTouched = false;

/** Match a stored free-text method onto one of the select's options, case-insensitively.
 *  The sheet holds whatever was typed; `select.value = 'bank transfer'` matches no option and would
 *  silently blank the control, which is how a request reaches Mark Paid with no method at all. */
function prMethodOption(v) {
  const sel = document.getElementById('paymentMethod');
  const want = String(v || '').trim().toLowerCase();
  if (!sel || !want) return '';
  const hit = Array.from(sel.options).find(o => String(o.value).trim().toLowerCase() === want);
  return hit ? hit.value : '';
}

/** Telegraphic Transfer for a foreign order, Bank Transfer for a peso one. */
function prDefaultMethod(poNo) {
  return prPOCurrency(poNo) !== 'PHP' ? 'Telegraphic Transfer' : 'Bank Transfer';
}

function loadFromPO() {
  const no = document.getElementById('loadPO').value;
  const p = prPOs.find(x => String(x.poNo) === String(no));
  if (!p) return;
  document.getElementById('payee').value = p.supplier || '';
  const editing = document.getElementById('prNo').value || '';
  const rem = prRemaining(no, editing);
  /* A180: default to the portion that NAMES what the amount box has always shown here — the whole
     remaining payable. On a virgin PO that is 'Full'; once anything is paid or requested it is
     'Balance'. So the default behaviour is unchanged and the buttons merely label it. */
  const dflt = (rem.paid > 0 || rem.open > 0) ? 'Balance' : 'Full';
  const picked = prPortionBlocked(no, dflt, editing) ? '' : dflt;
  document.getElementById('paymentPortion').value = picked;
  /* A222 — prefill in the currency the box is now labelled in. prRemaining reads APAging's peso
     columns, so on a foreign order it returns pesos; dropping that into a box labelled USD would
     seed the obligation at ~60x. The foreign remainder needs no rate: it is the order's own FC total
     less every non-Rejected request already raised against it, in the same currency. */
  const curNow = prPOCurrency(no);
  let seed = rem.remaining;
  if (curNow !== 'PHP') {
    const claimed = (prList || []).filter(x => String(x.poNo) === String(no)
        && String(x.prNo) !== String(editing)
        && String(x.status) !== 'Rejected'
        && String(x.currency || 'PHP').toUpperCase() === curNow)
      .reduce((t, x) => t + flowNum(x.amount), 0);
    seed = flowNum(p.total) - claimed;
  }
  document.getElementById('amount').value = seed > 0 ? prRound2(seed) : '';
  prRefreshBreakdown(no, editing);
  prSyncPortionUi();
  prSyncCurrencyUi(no);            // A222: the box must say which currency is being typed
  document.getElementById('purpose').value = `Supplier payment for ${p.poNo}` + (p.soNo ? ` (SO ${p.soNo})` : '');
  // A145: prefill bank details from the supplier master (only into blank fields — never clobber a typed value).
  const sup = prSuppliers[String(p.supplier || '').toLowerCase()];
  if (sup) {
    const fill = (id, v) => { const el = document.getElementById(id); if (el && !el.value && v) el.value = v; };
    fill('bankName', sup.bankName); fill('accountName', sup.accountName);
    fill('accountNumber', sup.accountNumber);
    flowFillFullAccount('accountNumber', { supplier: sup.supplier });   // A432 — the supplier list has only the last 4
    /* A224 — `fill('paymentMethod', ...)` was here and NEVER ONCE FIRED. A <select> always reports its
       first option as its value, so `!el.value` is never true for it: the bank fields prefilled and
       the method silently did not, for every request ever raised on this page. It is handled below
       instead, where the supplier's method and the supplier-type default can be ranked properly. */
  }
  /* A224 — the opening value: a deliberate pick wins, then the supplier master, then the rule. */
  const msel = document.getElementById('paymentMethod');
  if (msel && !prMethodTouched) {
    msel.value = (sup && prMethodOption(sup.paymentMethod)) || prDefaultMethod(no);
  }
  // Duplicate-AP guard (the PRF-2026-63 incident): the amount is the SUM of every AP entry for this
  // PO — if more than one carries an amount, say so loudly instead of silently doubling.
  const warn = document.getElementById('apDupWarn');
  if (warn) {
    const n = prAPCount[String(no)] || 0;
    const msgs = [];
    /* A225 FIRST and styled as a refusal, not an amber FYI — it is the reason Save is disabled, so it
       has to be the first thing read. The AP-duplicate and already-partly-paid notes stay below it. */
    const perPO = prSyncCreateGate();
    if (perPO) msgs.push(`<span style="color:var(--hx-red);">${flowEsc(perPO)}</span>`);
    if (n > 1) msgs.push(`⚠ ${n} AP entries found for this PO — the payable above is their SUM. Check AP Aging for stale duplicates before submitting; the portion buttons stay disabled until it is resolved.`);
    // A158: a second request on the same PO is legitimate (deposit → balance) but worth flagging,
    // since re-requesting the full payable is exactly how a PO gets paid twice.
    /* A180: it no longer necessarily "covers the remainder" — that is now a choice. State a FACT
       rather than which button is selected: this text is rendered once on load, so naming the
       current selection would go stale the moment the user picks a different portion. */
    if (rem.paid > 0 || rem.open > 0) {
      msgs.push(`ℹ This PO already has ${rem.paid > 0 ? flowMoney(rem.paid, 'PHP') + ' paid' : ''}` +
        `${rem.paid > 0 && rem.open > 0 ? ' and ' : ''}` +
        `${rem.open > 0 ? flowMoney(rem.open, 'PHP') + ' requested' : ''} — ` +
        (picked ? 'pick Balance for just what is left, or 50% DP for half the whole PO.'
                : 'nothing is left to request, so no portion can be chosen.'));
    }
    warn.style.display = msgs.length ? '' : 'none';
    warn.innerHTML = msgs.join('<br>');
  }
}

async function savePR() {
  const poNo = document.getElementById('loadPO').value;
  if (!poNo) { flowMsg('formMsg', 'Select a purchase order.', false); return; }
  const amount = flowNum(document.getElementById('amount').value);
  if (!(amount > 0)) { flowMsg('formMsg', 'Enter an amount greater than zero.', false); return; }
  const editing = document.getElementById('prNo').value;
  // A144 duplicate-AP hard stop (was a soft warning): the amount is the SUM of every amount-bearing AP
  // row for this PO — a stale second row doubles it. Refuse to create until AP Aging is cleaned up.
  if (!editing && (prAPCount[String(poNo)] || 0) > 1) {
    flowMsg('formMsg', `This PO has ${prAPCount[String(poNo)]} AP entries with an amount — the payable would be their sum. Remove the stale duplicate in AP Aging first.`, false);
    return;
  }
  /* A225 — the last-line mirror. prOpenReqRows is a page-load snapshot, so this catches a form left
     open while somebody else raised a request on the same PO. The server still has the final word;
     this only saves the round trip and gives the same wording. Create path only — an edit cannot move
     a request onto another PO, and the server refuses that separately. */
  if (!editing) {
    const perPO = prPerPOBlocked(poNo, editing);
    if (perPO) { flowMsg('formMsg', perPO, false); return; }
  }
  /* A158: never let a request ask for more than is still owed — the server enforces the same cap.
     A180: this now runs on the EDIT path too, since updatePaymentRequest finally caps as well. The
     record being edited is excluded, or its own amount counts against itself and every edit fails. */
  {
    const rem = prRemaining(poNo, editing);
    if (rem.amount > 0 && amount > rem.remaining + 0.005) {
      flowMsg('formMsg', `That exceeds what is still owed on ${poNo}: payable ${flowMoney(rem.amount, rem.currency)}` +
        (rem.paid > 0 ? ` less paid ${flowMoney(rem.paid, rem.currency)}` : '') +
        (rem.open > 0 ? ` less other open requests ${flowMoney(rem.open, rem.currency)}` : '') +
        ` = ${flowMoney(Math.max(0, rem.remaining), rem.currency)} remaining.`, false);
      return;
    }
  }
  const payload = {
    prNo: editing || (document.getElementById('prNoInput').value || '').trim(),
    type: 'PO', poNo, payee: document.getElementById('payee').value.trim(), amount,
    /* A222 — send the currency EXPLICITLY. The server adopts the PO's currency for a PO-type
       request, so a payload that stays silent would have the amount stored under the order's
       currency while the user was still typing pesos — recording a USD 119,083 obligation on an
       SGD order. Sending it means the two can never disagree about what was typed. */
    currency: prPOCurrency(poNo),
    paymentPortion: document.getElementById('paymentPortion').value,   // A180
    purpose: document.getElementById('purpose').value.trim(),
    department: document.getElementById('department').value.trim(),
    bankName: document.getElementById('bankName').value.trim(),
    accountName: document.getElementById('accountName').value.trim(),
    accountNumber: document.getElementById('accountNumber').value.trim(),
    paymentMethod: document.getElementById('paymentMethod').value,
    dueDate: document.getElementById('dueDate').value,
    remarks: document.getElementById('remarks').value.trim(),
    createdBy: prSession.name,
  };
  if (!editing) payload.clientRef = flowClientRef();   // A145: idempotent create (safe retry)
  const btn = document.getElementById('saveBtn'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const res = await postFlow(editing ? 'updatePaymentRequest' : 'createPaymentRequest', payload);
    if (!res.success) throw new Error(res.message);
    flowMsg('formMsg', `${res.message}`, true);
    // A145: self-populate the supplier master with any newly-typed bank details (best-effort, non-blocking).
    if (prSuppliersLoaded && payload.payee && (payload.bankName || payload.accountNumber || payload.accountName || payload.paymentMethod)) {
      const prev = prSuppliers[String(payload.payee).toLowerCase()] || {};
      postFlow('saveSupplier', {
        supplier: payload.payee,
        bankName: payload.bankName || prev.bankName || '',
        accountName: payload.accountName || prev.accountName || '',
        accountNumber: payload.accountNumber || prev.accountNumber || '',
        paymentMethod: payload.paymentMethod || prev.paymentMethod || '',
        currency: payload.currency || prev.currency || '',
        // A325 — saveSupplier rewrites the WHOLE row, so anything omitted is blanked. This form doesn't
        // own the TIN, Address or Notes: carry them over untouched.
        tin: prev.tin || '',
        address: prev.address || '',
        notes: prev.notes || ''
      }).catch(() => {});
    }
    resetForm();
    // A180: loadPOOptions too — the AP/open-request maps are built once at page load, so without this
    // the portion buttons would keep calculating from a payable that this very save just changed.
    await Promise.all([loadPRs(), loadSuppliers(), loadPOOptions()]);
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Save Payment Request'; }
}

function resetForm() {
  ['prNo', 'loadPO', 'payee', 'amount', 'bankName', 'accountName', 'accountNumber', 'department', 'prNoInput', 'purpose', 'remarks', 'dueDate', 'paymentPortion'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const pni = document.getElementById('prNoInput'); if (pni) pni.disabled = false;
  document.getElementById('formTitle').textContent = 'New Payment Request (Purchase Order)';
  document.getElementById('formMsg').style.display = 'none';
  // A180: clear the pressed state and re-disable the group — no PO is loaded any more.
  const bd = document.getElementById('apBreakdown'); if (bd) { bd.style.display = 'none'; bd.innerHTML = ''; }
  /* A224: a fresh form takes the default again. Without this, editing one request would make its
     method stick to every request raised afterwards in the same session. */
  prMethodTouched = false;
  prSyncPortionUi();
  prSyncCreateGate();    // A225: no PO loaded any more, so Save is free again
}

async function loadPRs() {
  const c = document.getElementById('listContainer');
  const lk = !prList.length ? flowLastKnown('getPaymentRequests', { type: 'PO' }) : null;   // A432 — the last copy first
  if (lk) { try { prList = lk.data.data || []; renderPRs(); flowStale('listContainer', lk.t); } catch (e) { prList = []; flowStale('listContainer', 0); } }
  else c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const res = await fetchFlow('getPaymentRequests', { type: 'PO' });
    prList = (res && res.data) || [];
    renderPRs();
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
  finally { flowStale('listContainer', 0); }
}

/** Still in play: everything before it is paid or rejected. */
function prIsOpen(r) {
  const st = String(r.status || 'Draft');
  return st !== 'Paid' && st !== 'Rejected';
}
/* A180: the column count lived as a bare `8` in the footer call while the headers lived here — exactly
   the pair that rots when a column is added. Derive one from the other. Portion sits AFTER Amount, so
   the footer's total stays at index 3 and only the span moves. */
const PR_COLS = 6;   // A432: PR No, Payee, Amount, Status, Due, the actions
/* A432 — 4.7: the approval stages, in queue order. */
const PR_STAGES = [['pay', 'To pay'], ['dir', 'With the director'], ['mgmt', 'With management'], ['admin', 'With admin'], ['draft', 'Draft or sent back']];
function prStageOf(r) {
  const st = String(r.status || 'Draft').toLowerCase();
  if (st === 'approved') return 'pay';
  if (st === 'pending director') return 'dir';
  if (st === 'pending management' || st === 'pending final') return 'mgmt';
  if (st === 'pending admin' || st === 'pending accounting') return 'admin';
  return 'draft';
}
/* A432 — 4.2: a home's line opens the queue at its stage (?stage=pay); once, then the remembered choice is that stage. */
(function () { try { const s = (typeof hxUrlFlag === 'function') ? hxUrlFlag('stage') : ''; if (s && PR_STAGES.some(x => x[0] === s)) { localStorage.setItem('prStage', s); if (typeof hxUrlDrop === 'function') hxUrlDrop('stage'); } } catch (e) {} })();
function prStageGet() { try { const s = localStorage.getItem('prStage'); return s && (s === 'all' || PR_STAGES.some(x => x[0] === s)) ? s : 'all'; } catch (e) { return 'all'; } }
function prStageSet(s) { try { localStorage.setItem('prStage', s); } catch (e) {} if (typeof hxPageReset === 'function') hxPageReset('prOpen'); renderPRs(); }
let prShown = {};

/* A421 — Neil, 9 Dec 2026: "PRF-2026-124 should be in USD, not in peso". A foreign request is owed in the supplier's
   currency (A222), but the list printed every amount with ₱: USD 5,776.16 read as ₱5,776.16. Each request now shows in
   its own currency with the peso estimate under it, and the totals add pesos: the estimate for a foreign request, or
   what the bank actually settled once it is paid (debited less the bank charge, as markPaymentRequestPaid books it). */
function prCurOf(r) { return flowPrAmountCur(r); }   // the currency the amount is really in (older rows: pesos under a foreign code)
function prPhpValue(r) {
  if (prCurOf(r) === 'PHP') return flowNum(r.amount);
  const debited = flowNum(r.actualDebitedPHP);
  return debited > 0 ? debited - flowNum(r.bankChargePHP) : flowNum(r.amountPHPEst);
}
function prAmountCell(r) {
  const cur = prCurOf(r), coded = String((r && r.currency) || 'PHP').toUpperCase();
  if (cur === 'PHP') return flowMoney(r.amount, 'PHP') + (coded !== 'PHP' ? `<div class="pr-amt-php">entered in pesos (${flowEsc(coded)} order)</div>` : '');
  const php = prPhpValue(r), paid = flowNum(r.actualDebitedPHP) > 0;
  return flowMoney(r.amount, cur) + (php > 0 ? `<div class="pr-amt-php">${paid ? '' : '≈ '}${flowMoney(php, 'PHP')}${paid ? ' paid' : ' est.'}</div>` : '');
}

function prHead() {
  return `<thead><tr><th>PR No</th><th>Payee</th><th class="num">Amount</th><th>Status</th><th>Due</th><th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead>`;
}

/** A180: which slice of the PO this request is. '' on every pre-A180 row — an em-dash, never a guess. */
function prPortionCell(r) {
  const p = String(r.paymentPortion || '');
  if (!p) return '<span style="color:var(--hx-ink-3);">—</span>';
  const total = flowNum(r.poTotal);
  const label = p === 'Custom' ? 'Partial' : p;
  const tip = total > 0 ? ` title="of ${flowEsc(flowMoney(total, 'PHP'))} payable"` : '';
  const tone = p === 'Full' ? 'var(--hx-ok)' : 'var(--hx-warn)';
  return `<span${tip} style="font-size:0.72rem;font-weight:700;color:${tone};border:1px solid currentColor;` +
         `border-radius:999px;padding:1px 7px;white-space:nowrap;">${flowEsc(label)}</span>`;
}
function prApplyFilter() { renderPRs(); }

/* A157: open requests up top with a totals footer, settled/rejected ones collapsed below — and every
   KPI computed from the open rows this very render just listed. The cards used to come from a separate
   one-shot fetch that never re-ran, so approving or paying a request left them stale. */
function renderPRs() {
  const c = document.getElementById('listContainer');
  if (!c) return;
  flowLedgerInjectCss();
  if (!prList.length) { c.innerHTML = flowEmpty('No payment requests yet.', ['New payment request', 'loadPO']); prUpdateKpis([]); return; }
  flowLedgerBuildPeriod(prList, 'createdAt', 'prYear', 'prMonth');
  const rows = flowLedgerFilterPeriod(prList, 'createdAt', 'prYear', 'prMonth');
  const { open, history } = flowLedgerSplit(rows, prIsOpen);
  /* A432 — 4.7: the queue by approval stage first (to pay, with the director, management, admin, then drafts), newest
     first inside a stage; a chip keeps one stage; 25 a page. The totals row covers every open request the chip keeps. */
  const stage = prStageGet(), counts = {};
  open.forEach(r => { const k = prStageOf(r); counts[k] = (counts[k] || 0) + 1; });
  const kept = open.filter(r => stage === 'all' || prStageOf(r) === stage)
    .sort((a, b) => PR_STAGES.findIndex(s => s[0] === prStageOf(a)) - PR_STAGES.findIndex(s => s[0] === prStageOf(b))
      || String(flowDate(b.createdAt) || '').localeCompare(String(flowDate(a.createdAt) || '')) || String(b.prNo).localeCompare(String(a.prNo), undefined, { numeric: true }));
  const pg = hxPage('prOpen', kept, 'renderPRs'), hp = hxPage('prHist', history, 'renderPRs');
  prShown = {}; pg.rows.concat(hp.rows).forEach(r => { prShown[String(r.prNo)] = r; });
  const chips = `<div class="hx-chips pr-stages" role="tablist" aria-label="Approval stage">${[['all', 'All open']].concat(PR_STAGES).map(s =>
    `<button type="button" class="hx-chip${s[0] === stage ? ' on' : ''}" role="tab" aria-selected="${s[0] === stage}" onclick="prStageSet('${s[0]}')">${s[1]} <span class="n">${s[0] === 'all' ? open.length : (counts[s[0]] || 0)}</span></button>`).join('')}</div>`;

  const openTable = kept.length
    ? `<table class="flow-table hx-l-table">${prHead()}<tbody>${pg.rows.map(prRow).join('')}${flowLedgerFootRow([{ at: 2, value: flowMoney(kept.reduce((t, r) => t + prPhpValue(r), 0), 'PHP') }], PR_COLS, kept.length > HX_LIST_PAGE ? 'Total (all ' + kept.length + ')' : '')}</tbody></table>${pg.pager}`
    : '<p class="flow-empty">No open payment requests ' + (stage === 'all' ? 'in this period.' : 'at this stage.') + '</p>';
  const histTable = history.length
    ? `<table class="flow-table hx-l-table">${prHead()}<tbody>${hp.rows.map(prRow).join('')}</tbody></table>${hp.pager}` : '';

  c.innerHTML =
    `<div class="lv-sec-title">Open requests <span class="lv-sub">· ${open.length} open · the totals above cover all of them</span></div>`
    + chips + openTable
    + flowLedgerHistoryBlock({
        title: 'Paid & rejected requests',
        count: history.length,
        subtotalLabel: 'paid',
        subtotal: history.filter(r => String(r.status) === 'Paid').reduce((t, r) => t + prPhpValue(r), 0),   // A421 — pesos
        tableHtml: histTable
      });
  prUpdateKpis(open);
}

function prUpdateKpis(open) {
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const st = r => String(r.status || '').toLowerCase();
  // A156 put both types on Admin → Management → Director; the old tiles only covered two of the three,
  // so anything sitting at Pending Admin was counted nowhere.
  set('kpiAdmin', (open || []).filter(r => st(r) === 'pending admin' || st(r) === 'pending accounting').length);
  set('kpiMgmt', (open || []).filter(r => st(r) === 'pending management' || st(r) === 'pending final').length);
  set('kpiDir', (open || []).filter(r => st(r) === 'pending director').length);
  set('kpiApproved', (open || []).filter(r => st(r) === 'approved').length);
  set('kpiOpenVal', flowMoney((open || []).reduce((t, r) => t + prPhpValue(r), 0), 'PHP'));   // A421 — pesos, foreign at the estimate
  const sub = document.getElementById('kpiOpenValSub');
  if (sub) sub.textContent = (open || []).length + ' open request(s)';
  set('kpiPaidCount', prList.filter(r => String(r.status) === 'Paid').length);
}

function prRow(r) {
  const st = r.status || 'Draft';
  const note = (st === 'Rejected' && r.approvalNote) ? `<div style="font-size:0.72rem;color:var(--hx-red);margin-top:0.2rem;">✕ ${flowEsc(r.approvalNote)}</div>` : '';
  // A156: three sign-offs then payment — show how far along it is, not just the status word.
  const appr = [r.adminApprovedBy ? 'Admin ✓' : (r.acctApprovedBy ? 'Acct ✓' : ''),
    r.mgmtApprovedBy ? 'Mgmt ✓' : '', r.dirApprovedBy ? 'Dir ✓' : '',
    r.paidBy ? 'Paid ✓' : '']
    .filter(Boolean).join(' · ') || '<span style="color:var(--hx-ink-3);">—</span>';
  /* A432 — five columns and one action (Approve, Mark Paid, Submit, or the PDF); the PO, portion, approvals and every
     other action are in the details a row click opens. */
  const id = JSON.stringify(String(r.prNo)).replace(/"/g, '&quot;');
  const B0 = (fn, label) => fn;
  const main = prApprovalActions(r, B0) ? ['prApprove', 'Approve'] : prPayActions(r, B0) ? ['prMarkPaid', 'Mark Paid']
    : (prCanCreate && (st === 'Draft' || st === 'Rejected')) ? ['prSubmit', 'Submit'] : ['prGenPdf', 'PDF'];
  return `<tr class="hx-l-row" tabindex="0" onclick="prOpenRow(${id})" onkeydown="if(event.key==='Enter'){prOpenRow(${id})}"><td>${flowEsc(r.prNo)}${r.poNo ? `<div class="ar-sub">${flowEsc(r.poNo)}</div>` : ''}</td><td class="hx-l-wrap">${flowEsc(r.payee)}</td>
    <td class="num">${prAmountCell(r)}</td>
    <td>${flowStatusBadge(st)}${note}<div class="ar-sub">${appr}</div></td>
    <td>${r.dueDate ? flowDate(r.dueDate) : '<span style="color:var(--hx-ink-3);">—</span>'}</td>
    <td class="hx-l-act"><button type="button" class="hx-l-main" onclick="event.stopPropagation();${main[0]}(${id})">${main[1]}</button><button type="button" class="hx-l-more" aria-label="More for ${flowEsc(r.prNo)}" onclick="event.stopPropagation();prOpenRow(${id})">•••</button></td></tr>`;
}
/** A432 — the request's details and every action it has (the buttons close the window before they open theirs). */
function prOpenRow(no) {
  const r = prShown[String(no)] || prList.filter(x => String(x.prNo) === String(no))[0];
  if (!r) return;
  const acts = prActions(r).replace(/onclick='/g, "onclick='hxDetailClose();");
  hxDetail('Payment request ' + r.prNo, hxListDL([
    ['Purchase order', flowEsc(r.poNo)], ['Sales order', flowSoLink(r.soNo)], ['Payee', flowEsc(r.payee)],   // A432 — the order sheet ['Amount', prAmountCell(r)], ['Portion', prPortionCell(r)],
    ['Status', flowStatusBadge(r.status || 'Draft')], ['Method', flowEsc(r.paymentMethod)], ['Due', r.dueDate ? flowDate(r.dueDate) : ''],
    ['Approvals', [r.adminApprovedBy ? 'Admin: ' + flowEsc(r.adminApprovedBy) : (r.acctApprovedBy ? 'Accounting: ' + flowEsc(r.acctApprovedBy) : ''),
      r.mgmtApprovedBy ? 'Management: ' + flowEsc(r.mgmtApprovedBy) : '', r.dirApprovedBy ? 'Director: ' + flowEsc(r.dirApprovedBy) : '',
      r.paidBy ? 'Paid: ' + flowEsc(r.paidBy) : ''].filter(Boolean).join('<br>')],
    ['PDF', r.pdfLink ? `<a href="${flowEsc(r.pdfLink)}" target="_blank" rel="noopener" class="link-btn">View</a>` : ''],
    ['Purpose', flowEsc(r.purpose || r.notes)]
  ]) + `<div class="pr-acts">${acts}</div>`, []);
}

function prActions(r) {
  const no = flowEsc(r.prNo), st = r.status || 'Draft', role = prSession.role;
  const B = (fn, label, cls) => `<button class="link-btn ${cls || ''}" onclick='${fn}' style="margin-left:0.4rem;">${label}</button>`;
  let a = `<button class="link-btn" onclick='prGenPdf("${no}")'>PDF</button>` + B(`openDocsModal("Payment Request","${no}")`, 'Docs');
  const editable = st === 'Draft' || st === 'Rejected';
  if (prCanCreate) {
    if (editable) {
      a += B(`prSubmit("${no}")`, 'Submit');
      a += B(`prEdit("${no}")`, 'Edit');
      if (hxMayDelete()) a += B(`prDelete("${no}")`, 'Delete', 'del-btn');   // A399
    } else if (st !== 'Paid') {
      // A158: Edit used to render at every status but the server refuses it once the request is in
      // flight — so a wrong bank account on an approved PRF had no way out short of a sheet edit.
      // Revise is that way out: it reopens to Draft and clears the approvals, exactly as the
      // Other-payables page has always done.
      a += B(`prRevise("${no}")`, 'Revise');
    }
  }
  a += prApprovalActions(r, B);
  a += prPayActions(r, B);
  return a;
}

async function _prAct(action, no, extra) {
  try { const res = await postFlow(action, Object.assign({ prNo: no }, extra || {})); if (!res.success) throw new Error(res.message); await loadPRs(); }
  catch (e) { alert(e.message); }
}
async function prSubmit(no) {
  // A144: require a supporting document before the payment request advances to approval.
  if (typeof flowHasDoc === 'function' && !(await flowHasDoc('Payment Request', no))) {
    alert('Attach a supporting document before submitting ' + no + '. Opening the Docs window…');
    // A195: preset the type — this prompt used to open the box untyped (see flow-purchase-orders.js).
    openDocsModal('Payment Request', no, 'Supporting documents · ' + no, 'proof of payment');
    return;
  }
  if (!await flowConfirm('Submit ' + no + ' for approval (Admin → Management → Director)?')) return;
  /* A332 — the server names what is still missing (missingDocs, as rule labels). Say it plainly and
     open this request's own Docs window on the first missing type, instead of an alert that pointed
     at "the shipment" and left the person to type the document's name themselves. */
  try {
    const res = await postFlow('submitPaymentRequest', { prNo: no });
    if (res && res.success) { await loadPRs(); return; }
    const missing = (res && res.missingDocs) || [];
    if (!missing.length) throw new Error((res && res.message) || 'Could not submit ' + no + '.');
    const rules = typeof _flowDocRulesLoad === 'function' ? await _flowDocRulesLoad() : [];
    const first = rules.find(r => r.label === missing[0]);
    alert('Still missing for ' + no + ':\n• ' + missing.join('\n• ') +
      '\n\nAttach ' + (missing.length > 1 ? 'each one' : 'it') + ' here, choosing that document type, then submit again. One file counts for one type only.');
    openDocsModal('Payment Request', no, 'Supporting documents · ' + no, first ? first.type : '');
  } catch (e) { alert(e.message); }
}
function prApprove(no) { _prAct('approvePaymentRequest', no); }
async function prReject(no) { const reason = await flowPrompt('Reason for rejecting ' + no + ' (optional):', ''); if (reason === null) return; _prAct('rejectPaymentRequest', no, { reason }); }
async function prDelete(no) { if (await flowConfirm('Delete payment request ' + no + '?')) _prAct('deletePaymentRequest', no); }

/* A158: the way back into a submitted or approved request. Editing one in flight is refused by the
   server — deliberately, since silently rewriting an approved payment's bank account is exactly the
   thing approvals exist to prevent — so correcting one means reopening it and re-approving. */
async function prRevise(no) {
  if (!await flowConfirm(`Reopen ${no} for revision?\n\nIt returns to Draft and ALL approvals (Admin, Management, Director) are cleared — it must be approved again before payment.`)) return;
  const reason = await flowPrompt('Reason for the revision (optional — e.g. "wrong account number"):', '');
  if (reason === null) return;
  try {
    const res = await postFlow('revisePaymentRequest', { prNo: no, reason });
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not reopen this payment request.');
    await loadPRs();
    prEdit(no);                 // land in the form, prefilled and ready to correct
  } catch (e) { alert(e.message); }
}

function prEdit(no) {
  const r = prList.find(x => x.prNo === no); if (!r) return;
  document.getElementById('prNo').value = r.prNo;
  document.getElementById('loadPO').value = r.poNo;
  document.getElementById('payee').value = r.payee || '';
  document.getElementById('amount').value = r.amount || '';
  document.getElementById('bankName').value = r.bankName || '';
  document.getElementById('accountName').value = r.accountName || '';
  document.getElementById('accountNumber').value = r.accountNumber || '';
  flowFillFullAccount('accountNumber', { prNo: r.prNo });   // A432 — the list has only the last 4
  /* A224: through the case-insensitive matcher, and the record's OWN method is a deliberate choice —
     it must survive the loadPO select being set beside it. `r.paymentMethod` is free text from the
     sheet, so assigning it raw could match no option and blank the control. */
  document.getElementById('paymentMethod').value =
    prMethodOption(r.paymentMethod) || prDefaultMethod(r.poNo);
  prMethodTouched = true;
  document.getElementById('department').value = r.department || '';
  document.getElementById('dueDate').value = flowDate(r.dueDate) || '';
  document.getElementById('purpose').value = r.purpose || '';
  document.getElementById('remarks').value = r.remarks || '';
  const pni = document.getElementById('prNoInput'); pni.value = r.prNo; pni.disabled = true;
  /* A180: restore the saved portion WITHOUT recomputing the amount — deliberately consistent with the
     loadPO line above, which sets the select but never calls loadFromPO(). The breakdown is refreshed
     though (it used to be left stale here), so the editor can see the payable while re-choosing, and
     it excludes this record so its own amount doesn't read as already claimed. */
  prSetPortion(r.paymentPortion || '');
  prRefreshBreakdown(r.poNo, r.prNo);
  /* A225 — MUST run here. prEdit sets loadPO.value directly and deliberately never calls loadFromPO,
     so without this, picking a blocked PO and then clicking Edit on another record would leave Save
     disabled with no visible reason. Editing always re-enables: #prNo is set by now, and the gate
     returns early for an edit. */
  prSyncCreateGate();
  document.getElementById('formTitle').textContent = 'Edit ' + r.prNo;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function prGenPdf(no) {
  const r = prList.find(x => x.prNo === no); if (!r) return;
  try {
    const payload = {
      prNo: r.prNo, requestDate: flowDate(r.createdAt), requestedBy: r.createdBy, department: r.department,
      purpose: r.purpose, payee: r.payee, supplier: r.supplier, bankName: r.bankName, accountName: r.accountName,
      accountNumber: r.accountNumber, paymentMethod: r.paymentMethod, currency: r.currency, amount: r.amount,
      dueDate: flowDate(r.dueDate), remarks: r.remarks,
      // A180: from the RECORD, not recomputed — the payable is snapshotted at save time, and a
      // management/director viewer never loads the AP maps, so computing it here would print a blank.
      paymentPortion: r.paymentPortion || '', poTotal: r.poTotal || '', poPaidBefore: r.poPaidBefore || '',
      // A222: the peso estimate, printed under a foreign obligation and labelled as an estimate.
      amountPHPEst: r.amountPHPEst || '',
    };
    const resp = await fetch('/flow/payment-request-pdf', { method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(payload) });
    if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.message || 'PDF generation failed.'); }
    const blob = await resp.blob();
    window.open(URL.createObjectURL(blob), '_blank');
    const b64 = await blobToBase64(blob);
    await postFlow('savePaymentRequestPDF', { prNo: r.prNo, pdfBase64: b64, fileName: 'Payment_Request_' + r.prNo + '.pdf' }).catch(() => {});
    loadPRs();
  } catch (e) { alert(e.message); }
}

/* A426 F3 — the director's "I paid this supplier myself" lives in js/flow-pr-cash.js. It is read and drawn only for the
   director, and only while o2c is on (getAPAging says so); off, or for anyone else, the page is exactly as it was. */
async function prCashInit() {
  const ap = await fetchFlow('getAPAging').catch(() => null);
  if (!ap || !ap.o2c || typeof loadLib !== 'function') return;
  /* this page has no reason dialog of its own (js/flow-reason.js): it comes with the form, for a save the server questions */
  const libs = ['js/flow-pr-cash.js'].concat(typeof flowWithReason === 'function' ? [] : ['js/flow-reason.js']);
  if (await Promise.all(libs.map(u => loadLib(u))).then(() => true, () => false)) prCashStart(ap.data || []);
}
