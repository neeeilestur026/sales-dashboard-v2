/* flow-ar-aging.js — receivables generated from invoices; record collections to clear them. */
let arData = [];
let arInvoices = null;   // A248: the invoice list, or null when it could not be read
let arRemovedInv = [];   // A342: invoices whose receivable the director removed on purpose
let arSession = null;
/* A331 — FlowAPI 169's safeguards. Until it is pasted this stays false and the payment form is exactly
   what it was; once live, the form takes the cash received and the EWT, shows the EWT expected, and
   asks for a reason instead of a yes/no. */
let arSg = false;
const AR_PAY_ROLES = ['accounting', 'admin', 'director'];
const arMayCollect = () => !arSg || AR_PAY_ROLES.includes(String((arSession && arSession.role) || '').toLowerCase());
/* A384 — each client's collection details (FlowAPI 192, getCollectionBook): read only here, for the roles that may see
   them (management opens this page too, and never asks). null until read, or when the server has no such action yet. */
const AR_CD_ROLES = ['accounting', 'admin', 'director'];
const arCdView = () => AR_CD_ROLES.includes(String((arSession && arSession.role) || '').toLowerCase());
let arBook = null;
/* A426 — FlowAPI 205's new way of recording orders, on when getARAging says o2c. Then each receivable shows the day the
   client received its invoice (accounting, admin and the director enter it), why its due date is what it is, and how
   many days late it is; one payment can settle several invoices of a customer; and money received before an invoice is
   kept as a customer advance until it is applied. Off, the page is exactly as it was and reads nothing more. */
let arO2C = false;
let arAdv = [];   // getCustomerAdvances, read only while o2c is on
const arO2CPay = () => arO2C && AR_PAY_ROLES.includes(String((arSession && arSession.role) || '').toLowerCase());

document.addEventListener('DOMContentLoaded', async () => {
  arSession = requireOversight();
  if (!arSession) return;
  renderNavbar('flow-ar-aging');
  renderFlowNav('flow-ar-aging.html');
  const sg = (typeof flowVersionAtLeast === 'function' ? flowVersionAtLeast(169) : Promise.resolve(false)).catch(() => false);
  const book = arCdView() && typeof postFlow === 'function' ? postFlow('getCollectionBook', {}).catch(() => null) : Promise.resolve(null);   // A384
  document.getElementById('container').addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-cd]');
    if (b) arCdSheet(b.getAttribute('data-cd'), b);
  });
  await loadAR();
  arSg = await sg;
  const bk = await book;
  arBook = bk && bk.success ? bk : null;
  if (arSg || arBook) render();   // management becomes view-only: the Collect buttons go; the Details buttons come
  if (arMayCollect()) flowOrderLink(arPickForOrder, 'msg');   // A428 — "Collect" on the order sheet
  arGuidesPrefetch();                                                     // A428 — the EWT guides, in the background
  flowKeepFresh(loadAR);
  ['collectCheque', 'collectRef'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('input', arRefCheck); });
});

/** A428 — the order sheet's "Collect": its one open receivable opens in the collect form; several open the form for one
 *  payment over several invoices, with the client picked. */
function arPickForOrder(soNo) {
  const open = arData.filter(r => String(r.soNo || '') === soNo && arIsOpen(r) && flowNum(r.outstanding) > 0.005);
  if (!open.length) return 'Nothing of ' + soNo + ' is waiting to be collected.';
  if (open.length === 1) { openCollect(open[0].arNo); return ''; }
  if (typeof arBatchOpen === 'function') {
    arBatchOpen();
    const c = document.getElementById('arbCust');
    if (c) { c.value = open[0].customer; if (typeof arBatchFill === 'function') arBatchFill(); }
    return '';
  }
  return soNo + ' has ' + open.length + ' open receivables: ' + open.map(r => r.invNo || r.arNo).join(', ') + '.';
}

/* ── A248 — WHICH INVOICES NEVER REACHED AR AGING ─────────────────────────────────────────────────
 *
 * This page loaded ARAging and nothing else, so an invoice that produced no receivable was not merely
 * unflagged — it was UNDETECTABLE from here. The page had nothing to compare against. Its empty state
 * even read "No receivables yet. Issue an invoice to generate one.", which points the reader at
 * exactly the wrong conclusion when the real failure is an invoice that WAS issued and generated
 * nothing.
 *
 * Reconciled against the live book: every invoice created through the app has its AR row, and all 51
 * collections resolve to a real receivable. The gap is entirely migration — 65 invoices worth ₱37.3M
 * carry `Migrated (legacy)` and never got one, because backfillMigratedRecords says in its own
 * docblock that it writes "NO journals, NO inventory apply, NO AR, NO AP".
 *
 * IT REPORTS, IT DOES NOT REPAIR — deliberately. None of those 65 has any collection history, so
 * creating receivables for them would take AR outstanding from ₱1.55M to ₱38.8M and assert ₱37.3M of
 * debt the system has no evidence for. Their sales orders read Delivered/Open/Pending; there is no
 * "paid" status anywhere, so nothing here knows whether they were collected. A person does.
 *
 * The classifier is pure and lives in arReconcile() so tests/flow/ar-reconcile.js can drive it. */
function arReconcile(arRows, invRows, removedInv) {
  const S = v => String(v == null ? '' : v).trim();
  const N = v => (parseFloat(v) || 0);
  const ars = (arRows || []).filter(r => r && typeof r === 'object');
  // A voided invoice is SUPPOSED to have no receivable — voidInvoice deletes it. Counting one as
  // missing is the same mistake backfillMissingAR made, and it invents debt.
  const invs = (invRows || []).filter(r => r && typeof r === 'object' && !r.voided);

  const byInv = {}, bySo = {};
  invs.forEach(v => {
    if (S(v.invNo)) byInv[S(v.invNo)] = v;
    if (S(v.soNo)) (bySo[S(v.soNo)] = bySo[S(v.soNo)] || []).push(v);
  });

  const direct = [], viaSo = [], unresolved = [];
  ars.forEach(a => {
    if (byInv[S(a.invNo)]) { direct.push(a); return; }
    /* The SO fallback. AR rows carry the legacy INV-YYYY-NNN numbering while Invoices use
       INV-YYYYMM-NNN, so the number matches nothing even though the record exists. Resolve through
       the order — but ONLY when exactly one invoice claims it. Two invoices on one order means the
       link is genuinely ambiguous, and guessing would attach a receivable to the wrong sale. */
    const m = bySo[S(a.soNo)];
    if (S(a.soNo) && m && m.length === 1) { viaSo.push(Object.assign({}, a, { _via: m[0] })); return; }
    unresolved.push(a);
  });

  const claimed = {};
  ars.forEach(a => { if (S(a.invNo)) claimed[S(a.invNo)] = 1; });
  // A342 — a receivable the director removed on purpose (removeReceivable) answers its invoice for good
  (removedInv || []).forEach(n => { if (S(n)) claimed[S(n)] = 1; });
  viaSo.forEach(a => { if (a._via && S(a._via.invNo)) claimed[S(a._via.invNo)] = 1; });
  const unaged = invs.filter(v => !claimed[S(v.invNo)]);

  /* A249 — THE BASELINE IS WHAT MAKES THIS ACTIONABLE.
   *
   * The AR ledger begins the day it was bulk-imported — 48 of the 55 rows share one timestamp, a
   * snapshot of what was still owed that day. balance-sheet.js states the policy for everything
   * before it: "Migrated (legacy) invoices/receiving are historical records for P&L reporting only —
   * the real cash/inventory/AR they represent predates the new-system baseline ... so they are
   * EXCLUDED here to keep Assets = Liabilities + Equity intact."
   *
   * So a pre-baseline invoice without a receivable is behaving as designed, and reporting 65 of them
   * as a problem is how a warning becomes wallpaper. Only invoices dated ON OR AFTER the baseline
   * were supposed to produce one. That is 9 today, not 65 — and ₱1.98M, not ₱37.3M.
   *
   * DERIVED, never hardcoded: it moves with the book, and an empty AR ledger puts everything in the
   * live tier rather than silently declaring the whole book settled. */
  const days = ars.map(a => S(a.createdAt).slice(0, 10)).filter(Boolean).sort();
  const baseline = days.length ? days[0] : '';
  const isLive = v => !baseline || S(v.date).slice(0, 10) >= baseline;

  const unagedLive = unaged.filter(isLive);
  const unagedHistory = unaged.filter(v => !isLive(v));
  /* A278 — the receivable that OUGHT to exist is the gross, not the net revenue. totalDue falls
     back to totalSales so an un-pasted backend still reports a coherent figure. */
  const val = list => Math.round(list.reduce((t, v) => t + N(v.totalDue != null ? v.totalDue : v.totalSales), 0) * 100) / 100;
  return {
    direct, viaSo, unresolved, unaged, baseline,
    unagedValue: val(unaged),
    unagedLive, unagedLiveValue: val(unagedLive),
    unagedHistory, unagedHistoryValue: val(unagedHistory),
    unresolvedAllPaid: unresolved.length > 0 &&
      unresolved.every(a => S(a.status).toLowerCase() === 'paid'),
    unresolvedValue: Math.round(unresolved.reduce((t, a) => t + N(a.amountPHP), 0) * 100) / 100
  };
}

async function loadAR() {
  const c = document.getElementById('container');
  /* A428 — the last figures read in this tab, greyed and labelled, while the fresh read runs (it takes seconds) */
  const lk = !arData.length ? flowLastKnown('getARAging') : null;
  if (lk) {
    try {
      arData = lk.data.data || []; arRemovedInv = lk.data.removedInvoices || [];
      arO2C = !!lk.data.o2c && await arO2CLoad();
      render(); flowStale('container', lk.t);
    } catch (e) { arData = []; flowStale('container', 0); }
  }
  if (!lk) c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    /* Invoices ride along so the page can see what is NOT here. Caught separately: a convenience
       beside the ledger must never stop the ledger drawing. */
    const [res, invs] = await Promise.all([
      fetchFlow('getARAging'),
      fetchFlow('getInvoices').catch(() => null)
    ]);
    arData = (res && res.data) || [];
    arRemovedInv = (res && res.removedInvoices) || [];   // A342
    arInvoices = (invs && invs.data) || null;
    arO2C = !!(res && res.o2c);   // A426
    if (arO2C) {
      const [adv, ok] = await Promise.all([fetchFlow('getCustomerAdvances').catch(() => null), arO2CLoad()]);
      arAdv = (adv && adv.data) || [];
      if (!ok) { arO2C = false; flowMsg('msg', 'The new receivables tools could not load. Refresh the page to try again.', false); }
    }
    render();
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
  finally { flowStale('container', 0); }
}

// Newest-created first; fall back to AR No (AR-YYYYMM-NNN) when Created At is missing/equal.
function arNewestFirst(a, b) {
  const t = new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  return t || String(b.arNo || '').localeCompare(String(a.arNo || ''));
}

/* The banner. Same ranking discipline as the AP anomaly banner (flow-ap-aging.js, A247): a gap that
   needs a person is red, an inferred-but-sound link is amber, settled history is a muted footnote.
   Showing all three as one list is how a warning becomes wallpaper. */
/* A254 — CREATE THE MISSING RECEIVABLES, AND ONLY THOSE.
 *
 * backfillMissingAR takes an `invNos` scope (A249) and nothing ever sent it. The one button that
 * called it — on the lifecycle page — sent an empty payload, and unscoped the function creates a
 * receivable for EVERY invoice lacking one: 95 rows, PHP 49,748,568.78, of which 85 are
 * pre-baseline history already carried by the June snapshot. That button is gone; this is its
 * replacement, and the difference is the scope.
 *
 * The list is `unagedLive` — the same set the banner above is printing, so what you press is what
 * you were just shown, and it cannot drift from it. Two exclusions come for free by construction:
 * pre-baseline invoices (the architecture excludes them on purpose) and invoices whose receivable
 * is already attached through the sales order under the older INV-YYYY-NNN numbering. Backfilling
 * that second group would raise a SECOND receivable for a sale already carried, because the server
 * matches on invoice number alone and cannot see the sales-order link.
 *
 * The action is _SECURED: it mints debt, so it needs a real signed-in session and is refused to a
 * direct call. Management and director reach this page as viewers, so they never see the button. */
async function arBackfillLive() {
  const r = arReconcile(arData, arInvoices, arRemovedInv);
  if (!r.unagedLive.length) { alert('Nothing to create — every live invoice already has a receivable.'); return; }
  const money = v => flowMoney(flowNum(v), 'PHP');
  const rows = r.unagedLive.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const list = rows.map(v => '  • ' + v.invNo + '   ' + String(v.date).slice(0, 10) + '   '
    + String(v.customer || '').slice(0, 30) + '   ' + money(v.totalDue != null ? v.totalDue : v.totalSales)).join('\n');
  if (!await flowConfirm('Create ' + rows.length + ' receivable(s), ' + money(r.unagedLiveValue) + ' in total?\n\n'
      + list + '\n\nThese are invoices dated on or after ' + r.baseline + ', when this ledger begins.\n'
      + 'Pre-baseline history is NOT included, and neither is any invoice whose receivable is\n'
      + 'already attached through its sales order.\n\nThis writes to the ledger.')) return;

  const btn = document.getElementById('arBackfillBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
  try {
    const res = await postFlow('backfillMissingAR', {
      invNos: JSON.stringify(rows.map(v => String(v.invNo)))
    });
    if (!res || !res.success) throw new Error((res && res.message) || 'Could not create the receivables.');
    alert(res.message);
    await loadAR();
  } catch (e) {
    alert(e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Create these receivables'; }
  }
}

function arReconcileBanner() {
  if (!arInvoices) return '';                      // invoices could not be read — say nothing
  const r = arReconcile(arData, arInvoices, arRemovedInv);
  const money = v => flowMoney(flowNum(v), 'PHP');
  const esc = v => flowEsc(v);
  const out = [];

  if (r.unagedLive.length) {
    const rows = r.unagedLive.slice().sort((a2, b2) => String(a2.date).localeCompare(String(b2.date)));
    out.push(`<div style="border:1px solid var(--hx-red-line);background:var(--hx-red-soft);color:var(--hx-red);border-radius:10px;
        padding:0.6rem 0.8rem;margin-bottom:0.6rem;font-size:0.8rem;">
      <div style="font-weight:700;margin-bottom:0.3rem;">
        ⚠ ${r.unagedLive.length} invoice(s) totalling ${money(r.unagedLiveValue)} should have a
        receivable and do not</div>
      <div style="margin-bottom:0.35rem;">Dated on or after ${esc(r.baseline)}, when this ledger
        begins — so they are not migration history. They are in no aging bucket and no outstanding
        total.</div>
      ${rows.map(v => `<div style="margin-left:0.4rem;">${esc(v.invNo)} ·
        ${esc(String(v.customer || '').slice(0, 34))} · ${esc(String(v.date).slice(0, 10))} ·
        ${money(v.totalDue != null ? v.totalDue : v.totalSales)}</div>`).join('')}
      ${(arSession && (arSession.role === 'admin' || arSession.role === 'accounting'))
        ? `<button type="button" id="arBackfillBtn" class="btn btn-sm btn-primary"
             style="margin-top:0.5rem;" onclick="arBackfillLive()"
             title="Creates a receivable for exactly the invoices listed above — nothing else"
           >Create these receivables</button>`
        : ''}
    </div>`);
  }

  if (r.viaSo.length) {
    out.push(`<div style="border:1px solid var(--hx-warn-line);background:var(--hx-warn-soft);color:var(--hx-warn);border-radius:10px;
        padding:0.55rem 0.8rem;margin-bottom:0.6rem;font-size:0.78rem;">
      <strong>${r.viaSo.length} receivable(s) are matched to their invoice through the sales order,
      not the invoice number.</strong> They carry the older INV-YYYY-NNN numbering while invoices now
      use INV-YYYYMM-NNN. The link is inferred, and only where exactly one invoice claims that
      order — never where it is ambiguous.</div>`);
  }

  /* The two lines below account for money without calling it work. Both are stated once, in muted
     type, because they are explanations rather than tasks — and an explanation repeated in red is
     how people learn to stop reading the banner. */
  const notes = [];
  if (r.unagedHistory.length) {
    notes.push(`${r.unagedHistory.length} invoice(s) (${money(r.unagedHistoryValue)}) predate
      ${esc(r.baseline)} and have no receivable by design — migrated records are historical for P&amp;L
      only, and the receivable they represented is already carried by this ledger's opening import.`);
  }
  if (r.unresolved.length) {
    notes.push(`${r.unresolved.length} legacy receivable(s) (${money(r.unresolvedValue)}) name an
      invoice that does not exist and carry no sales order, so they can never roll up to an
      order${r.unresolvedAllPaid ? ' — all settled, nothing to chase' : ''}.`);
  }
  if (notes.length) {
    out.push(`<div style="color:var(--hx-ink-3);font-size:0.75rem;margin-bottom:0.6rem;">
      ${notes.map(t => `<div style="margin-bottom:0.2rem;">${t}</div>`).join('')}
      <div style="color:var(--hx-ink-3);">Baseline ${esc(r.baseline)} is the earliest row in
        this ledger, derived rather than fixed.</div></div>`);
  }
  /* A432 — 4.3: one band that folds, with a count, so the notices never push the receivables down */
  const n = r.unagedLive.length + r.viaSo.length;
  const hint = [r.unagedLive.length ? r.unagedLive.length + ' invoice' + (r.unagedLive.length === 1 ? '' : 's') + ' with no receivable' : '',
    r.viaSo.length ? r.viaSo.length + ' matched through the sales order' : ''].filter(Boolean).join(' · ');
  return typeof hxWarnBand === 'function' ? hxWarnBand('arAging', out.join(''), n, { bad: r.unagedLive.length > 0, hint }) : out.join('');
}

function render() {
  const c = document.getElementById('container');
  flowLedgerInjectCss();
  if (!arData.length) {
    /* A248 — this used to say "Issue an invoice to generate one", which is the wrong instruction in
       the one case that matters: an invoice WAS issued and produced nothing. The banner runs first,
       so if that is what happened the reader is told so instead of being sent to do it again. */
    c.innerHTML = arReconcileBanner() +
      '<p class="flow-empty">No receivables recorded' +
      (arInvoices && arInvoices.length ? ' — even though there are invoices on the book.' : ' yet.') +
      '</p>' + (arO2C ? arO2CBar() + arAdvHtml() : '');   // A426: an advance can come before any invoice
    updateKpis([]); return;
  }
  // A157: filter on Due Date — every AR carries one and it spreads across the real business months,
  // whereas Created At is only the import stamp (the 52 migrated rows all share it).
  flowLedgerBuildPeriod(arData, 'dueDate', 'arYear', 'arMonth');
  const rows = flowLedgerFilterPeriod(arData, 'dueDate', 'arYear', 'arMonth');
  // Open = still owed. History = settled receivables AND the migrated legacy ledger.
  let { open, history } = flowLedgerSplit(rows, arIsOpen);
  open.sort(arNewestFirst); history.sort(arNewestFirst);

  /* A432 — 4.1: 25 a page, most overdue first (the order the groups show); the totals row still covers every open
     receivable of the period, so it keeps matching the figures above. No field in a row: a row opens its details. */
  open.sort(arLateFirst);
  /* A432 — 4.2: "N receivables past due · Collect" on the accounting home opens this with ?late=1: only the late ones. */
  const today = flowToday();
  const openAll = open;
  if (arLateOnly) open = open.filter(r => flowDate(r.dueDate) && flowDate(r.dueDate) < today);
  const pg = hxPage('arOpen', open, 'render'), hp = hxPage('arHist', history, 'render');
  arShown = {}; pg.rows.concat(hp.rows).forEach(r => { arShown[String(r.arNo)] = r; });
  const lateNote = arLateOnly ? hxFilterNote('Showing only the ' + open.length + ' receivable' + (open.length === 1 ? '' : 's') + ' past due (of ' + openAll.length + ' open).', 'arShowAllLate()') : '';   // A432
  const openTable = lateNote + (open.length
    ? `<table class="flow-table flow-items hx-l-table">${arHead()}${flowLedgerGroupedBody(pg.rows, rowHtml, { due: r => r.dueDate, owed: r => flowNum(r.outstanding), cols: arCols(), foot: arFoot(open) })}</table>${pg.pager}`
    : '<p class="flow-empty">No open receivables in this period.</p>');
  const histTable = history.length
    ? `<table class="flow-table flow-items hx-l-table">${arHead()}<tbody>${hp.rows.map(rowHtml).join('')}</tbody></table>${hp.pager}` : '';

  c.innerHTML =
    arReconcileBanner()
    + (arO2C ? arO2CBar() : '')
    + `<div class="lv-sec-title">Open receivables <span class="lv-sub">· ${open.length} listed · the totals above cover exactly these</span></div>`
    + openTable
    + flowLedgerHistoryBlock({
        title: 'Settled & migrated (legacy) receivables',
        count: history.length,
        subtotalLabel: 'collected',
        subtotal: history.reduce((t, r) => t + flowNum(r.collectedPHP), 0),
        tableHtml: histTable
      })
    + (arO2C ? arAdvHtml() : '');
  updateKpis(open);
}

/** Still owed: anything not fully collected. */
function arIsOpen(r) { return String(r.status || '').toLowerCase() !== 'paid'; }
/** Collected more than the amount due — always worth explaining rather than quietly excluding. */
function arOverCollected(r) { return Math.max(0, flowNum(r.collectedPHP) - flowNum(r.amountPHP)); }

/* A432 — six columns (seven with Days late); the invoice, order, amount, collected, client-received date and notes are in
   the details a row click opens, where the due date and notes are edited. */
function arHead() {
  return `<thead><tr>
    <th>AR No</th><th>Customer</th><th class="num">Outstanding</th><th>Status</th><th>Due date</th>${arO2C ? '<th class="num">Days late</th>' : ''}<th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead>`;
}
let arShown = {};   // A432 — the receivables on screen, by AR No (the details read from it)
let arLateOnly = (typeof hxUrlFlag === 'function') && hxUrlFlag('late') === '1';   // A432 — from a home's "Needs you" line
function arShowAllLate() { arLateOnly = false; if (typeof hxUrlDrop === 'function') hxUrlDrop('late'); if (typeof hxPageReset === 'function') hxPageReset('arOpen'); render(); }
function arLateFirst(a, b) {
  const da = a.dueDate ? flowDate(a.dueDate) : '9999', db = b.dueDate ? flowDate(b.dueDate) : '9999';
  return da < db ? -1 : da > db ? 1 : arNewestFirst(a, b);
}

/** Totals footer — the Outstanding column visibly adds to the Outstanding KPI. */
function arFoot(open) {
  return flowLedgerFootRow([
    { at: 2, value: flowMoney(open.reduce((t, r) => t + flowNum(r.outstanding), 0), 'PHP') }
  ], arCols(), open.length > HX_LIST_PAGE ? 'Total (all ' + open.length + ' open)' : '');
}

/* A323 — the director's latest "not collected" from his phone (collect.html): the reason, when, and
   the date they promised to pay — red once that date has passed with the invoice still open. */
function arFollowUpChip(f) {
  if (!f) return '';
  const d = (v) => flowDate(v);
  const promise = f.promiseDate ? (f.missed ? ' · promise missed ' + d(f.promiseDate) : ' · promised ' + d(f.promiseDate)) : '';
  const title = 'Not collected on ' + d(f.date) + ' by ' + (f.by || '') + (f.notes ? ': ' + f.notes : '');
  return ` <span class="ar-follow${f.missed ? ' missed' : ''}" title="${flowEsc(title)}">${flowEsc(f.reason)}${flowEsc(promise)}</span>`;
}

function rowHtml(r) {
  const done = r.status === 'Paid';
  // A157: an over-collected row is why a total can stop matching its column — say so on the row.
  const over = arOverCollected(r);
  const warn = over > 0.005
    /* A278 — this used to say the excess was "usually withholding tax". That was the wrong
        diagnosis and acting on it booked output VAT into Creditable Tax 2307: until A278 the
        receivable was booked NET while the client paid GROSS, so a correct full payment looked
        over-collected by 12%. On a receivable raised before A278, the fix is the VAT repair. */
    ? ` <span class="lv-warn" title="Collected ${flowMoney(over, 'PHP')} more than the amount due. If this receivable was raised before VAT was recorded on invoices, its amount is net of VAT — run the invoice VAT repair. Otherwise it is a genuine overpayment or a mis-split collection.">⚠ over ${flowMoney(over, 'PHP')}</span>` : '';
  const id = JSON.stringify(String(r.arNo)).replace(/"/g, '&quot;');
  return `<tr data-ar="${flowEsc(r.arNo)}" class="hx-l-row" tabindex="0" onclick="arOpen(${id})" onkeydown="if(event.key==='Enter'){arOpen(${id})}">
    <td>${flowEsc(r.arNo)}${r.invNo ? `<div class="ar-sub">${flowEsc(r.invNo)}</div>` : ''}</td><td class="hx-l-wrap">${flowEsc(r.customer)}${arFollowUpChip(r.followUp)}</td>
    <td class="num">${flowMoney(r.outstanding, 'PHP')}${warn}</td>
    <td>${flowStatusBadge(r.status)}</td>
    <td class="hx-l-wrap">${r.dueDate ? `<span class="hx-l-nw">${flowDate(r.dueDate)}</span>` : '<span style="color:var(--hx-ink-3);">—</span>'}${arO2C && !done && r.dueFlag ? `<div style="font-size:11.5px;color:var(--hx-ink-3);margin-top:2px;"${r.dueByRule ? ` title="By the rule it is due ${flowEsc(r.dueByRule)}"` : ''}>${flowEsc(arDueNote(r.dueFlag))}</div>` : ''}</td>${arO2C ? `<td class="num">${done ? '' : arLate(r.daysLate)}</td>` : ''}
    <td class="hx-l-act">${done || !arMayCollect()
      ? `<button type="button" class="hx-l-main" onclick='event.stopPropagation();openDocsModal("AR Aging","${flowEsc(r.arNo)}")'>Docs</button>`
      : `<button type="button" class="hx-l-main" onclick='event.stopPropagation();openCollect("${flowEsc(r.arNo)}")'>Collect</button>`}<button type="button" class="hx-l-more" aria-label="More for ${flowEsc(r.arNo)}" onclick="event.stopPropagation();arOpen(${id})">•••</button></td></tr>`;
}

/* A432 — the details of one receivable: everything the row leaves out, the due date and notes to edit (with Save), the
   client-received date on the new way, and the actions. */
function arDetailHtml(r) {
  const over = arOverCollected(r);
  const mayEdit = !(typeof _flowViewerOnly !== 'undefined' && _flowViewerOnly);
  return `<div data-ar-edit="${flowEsc(r.arNo)}">` + hxListDL([
    ['Invoice', flowEsc(r.invNo)], ['Sales order', flowSoLink(r.soNo)], ['Customer', flowEsc(r.customer) + arFollowUpChip(r.followUp)],
    ['Amount', flowMoney(r.amountPHP, 'PHP')],
    ['Collected', flowMoney(r.collectedPHP, 'PHP') + (over > 0.005 ? ` <span class="lv-warn">over by ${flowMoney(over, 'PHP')}</span>` : '')],
    ['Outstanding', flowMoney(r.outstanding, 'PHP')], ['Status', flowEsc(r.status)],
    arO2C ? ['Client received', arRecvCell(r)] : null,
    arO2C && r.dueFlag ? ['Why this due date', flowEsc(arDueNote(r.dueFlag))] : null,
    ['Due date', mayEdit ? `<input type="date" class="f-due hx-ask-f" value="${flowDate(r.dueDate)}" aria-label="Due date">` : (r.dueDate ? flowDate(r.dueDate) : '')],
    ['Notes', mayEdit ? `<input type="text" class="f-notes hx-ask-f" value="${flowEsc(r.notes)}" aria-label="Notes">` : flowEsc(r.notes)]
  ]) + '</div>';
}
function arOpen(arNo) {
  const r = arShown[String(arNo)] || arData.filter(x => String(x.arNo) === String(arNo))[0];
  if (!r) return;
  const done = r.status === 'Paid', mayEdit = !(typeof _flowViewerOnly !== 'undefined' && _flowViewerOnly);
  hxDetail('Receivable ' + r.arNo, arDetailHtml(r), [
    { label: 'Docs', run: () => openDocsModal('AR Aging', String(r.arNo)) },
    arBook ? { label: 'Collection details', run: () => arCdSheet(r.customer, null) } : null,
    !done && arMayCollect() ? { label: 'Collect', run: () => openCollect(String(r.arNo)) } : null,
    mayEdit ? { label: 'Save', primary: true, keepOpen: true, run: (btn) => saveRow(String(r.arNo), btn) } : null
  ]);
}

/* A157: computed from the SAME open rows the table lists, so the Outstanding KPI is by construction
   the sum of the Outstanding column — the discrepancy that started this was a Paid row carrying a
   negative outstanding, counted by the column but skipped by the headline. Over-collection is now
   surfaced as its own figure instead of silently vanishing. */
function updateKpis(open) {
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const today = new Date();
  const b = { cur: 0, b30: 0, b60: 0, b60p: 0 };
  let out = 0;
  (open || []).forEach(r => {
    const o = flowNum(r.outstanding);
    out += o;
    const due = r.dueDate ? new Date(flowDate(r.dueDate)) : null;
    const days = due && !isNaN(due) ? Math.floor((today - due) / 86400000) : 0;
    if (days <= 0) b.cur += o; else if (days <= 30) b.b30 += o;
    else if (days <= 60) b.b60 += o; else b.b60p += o;
  });
  set('kpiCount', (open || []).length);
  set('kpiOut', flowMoney(out, 'PHP'));
  set('kpiCollected', flowMoney((open || []).reduce((t, r) => t + flowNum(r.collectedPHP), 0), 'PHP'));
  set('arCur', flowMoney(b.cur, 'PHP'));
  set('arB30', flowMoney(b.b30, 'PHP'));
  set('arB60', flowMoney(b.b60, 'PHP'));
  set('arB60p', flowMoney(b.b60p, 'PHP'));

  // Over-collected across the WHOLE ledger, not just the open rows: it is a credit owed back /
  // unrecorded withholding tax, and it must be explainable wherever it sits.
  const over = arData.reduce((t, r) => t + arOverCollected(r), 0);
  const el = document.getElementById('arOverWrap');
  if (el) {
    el.style.display = over > 0.005 ? '' : 'none';
    const v = document.getElementById('arOver');
    if (v) v.textContent = flowMoney(over, 'PHP');
  }
}

function arApplyFilter() { render(); }

async function saveRow(arNo, btn) {
  const tr = (btn.closest('.hx-ask-in') && btn.closest('.hx-ask-in').querySelector('[data-ar-edit]')) || btn.closest('tr');   // A432 — the details window
  btn.disabled = true; btn.textContent = '...';
  try {
    const res = await postFlow('updateARAging', {
      arNo, dueDate: tr.querySelector('.f-due').value, notes: tr.querySelector('.f-notes').value
    });
    if (!res.success) throw new Error(res.message);
    const dlg = document.getElementById('hxListDetail'); if (dlg && dlg.open) dlg.close();
    flowMsg('msg', 'AR entry saved.', true);
    await loadAR();
  } catch (e) { flowMsg('msg', e.message, false); btn.disabled = false; btn.textContent = 'Save'; }
}

// ─── Collection modal ─────────────────────────────
/* A331 — one clientRef per OPEN form, not per click: a resubmit after a timeout, or after the reason
   dialog, is the same payment and the server records it once. A new form gets a new one. */
let collectClientRef = '';
let collectGuide = null;   // { check, perPeso, basis } from getPaymentGuide, or null while unknown
let collectOutstanding = 0;

function openCollect(arNo) {
  const r = arData.find(x => x.arNo === arNo);
  if (!r) return;
  collectClientRef = flowClientRef();
  collectGuide = null;
  collectOutstanding = flowNum(r.outstanding);
  document.getElementById('collectArNo').value = arNo;
  document.getElementById('collectSub').textContent = `${arNo} · ${r.customer} · outstanding ${flowMoney(r.outstanding, 'PHP')}`;
  document.getElementById('collectAmountLbl').textContent = arSg ? 'Cash received (PHP) *' : 'Amount (PHP) *';
  document.getElementById('collectEwtLbl').textContent = arSg ? 'EWT withheld, per the 2307 (PHP)' : 'EWT / 2307 (PHP)';
  document.getElementById('collectAmount').value = arSg ? '' : (r.outstanding > 0 ? r.outstanding : '');
  document.getElementById('collectEwt').value = '';
  collectEwtChoice = ''; collectEwtAsked = false;            // A430 — never filled by itself: the person says
  const rh = document.getElementById('collectRefHint'); if (rh) rh.hidden = true;
  const guide = document.getElementById('collectGuide');
  if (guide) { guide.hidden = !arSg; guide.textContent = arSg ? (arGuides[arNo] ? '' : 'Checking the EWT this customer withholds…') : ''; }
  if (arSg) collectLoadGuide(arNo);
  arRefsLoad();   // A430 P2 — the used cheques are read while the form is filled, not when the cheque is typed
  document.getElementById('collectDate').value = flowToday();
  document.getElementById('collectRef').value = '';
  document.getElementById('collectNotes').value = '';
  const dep = document.getElementById('collectDepositedTo'); if (dep) dep.value = '';   // A320
  const chq = document.getElementById('collectCheque'); if (chq) chq.value = '';
  document.getElementById('collectMsg').style.display = 'none';
  arCdFill(r.customer);
  collectRecalcNet();
  document.getElementById('collectModal').classList.add('open');
}

/* ── A384 — the client's collection details, read only ─────────────────────────────────────────── */
function arCdLink(customer) { return 'collection-details.html?client=' + encodeURIComponent(customer || ''); }
/** The Record Collection form: who pays and how, and Method and Deposited to started from it (both still changeable). */
function arCdFill(customer) {
  const box = document.getElementById('collectCd');
  if (!box) return;
  if (!arBook) { box.hidden = true; box.innerHTML = ''; return; }
  const rec = cdFind(arBook.records, customer), pre = cdPrefill(rec), filled = [];
  const method = document.getElementById('collectMethod'), dep = document.getElementById('collectDepositedTo');
  if (pre.method && method) { method.value = pre.method; filled.push('Method'); }
  if (pre.depositedTo && dep && Array.prototype.some.call(dep.options, o => o.value === pre.depositedTo)) { dep.value = pre.depositedTo; filled.push('Deposited to'); }
  const places = (arBook.lists && arBook.lists.places) || [];
  box.innerHTML = '<div class="cd-brief-card"><h4 class="cd-gh">Collection details</h4>' +
    cdCardHtml(rec, { compact: true, places, empty: 'No collection details yet for this client.' }) +
    '<p class="cd-brief-foot">' + (filled.length ? '<span>' + filled.join(' and ') + ' filled from them.</span>' : '') +
    '<a href="' + flowEsc(arCdLink(customer)) + '">' + (rec ? 'See all' : 'Add them') + '</a></p></div>';
  box.hidden = false;
}
/** A row's Details: the client's whole card in a sheet (a bottom sheet on phones). */
function arCdSheet(customer, back) {
  if (!arBook) return;
  let ov = document.getElementById('cdSheet');
  if (!ov) {
    ov = document.createElement('div');
    ov.className = 'flow-modal-overlay cd-arsheet';
    ov.id = 'cdSheet';
    ov.innerHTML = '<div class="flow-modal cd-modal" role="dialog" aria-modal="true" aria-labelledby="cdSheetTitle"></div>';
    document.body.appendChild(ov);
    const close = () => { ov.classList.remove('open'); if (ov._back && ov._back.focus) ov._back.focus(); };
    ov.addEventListener('click', (e) => { if (e.target === ov || (e.target.closest && e.target.closest('[data-close]'))) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov.classList.contains('open')) close(); });
  }
  ov._back = back || null;
  const rec = cdFind(arBook.records, customer), places = (arBook.lists && arBook.lists.places) || [];
  ov.querySelector('.cd-modal').innerHTML = '<div class="cd-sheet"><header class="cd-dhead"><div class="cd-dtop"><div class="cd-dtitle"><h3 id="cdSheetTitle">' + flowEsc(customer) + '</h3>' +
    '<p class="cd-dmeta">' + (rec && rec.updatedAt ? 'Updated ' + flowEsc(cdDay(rec.updatedAt)) + (rec.updatedBy ? ' by ' + flowEsc(rec.updatedBy) : '') : 'Collection details') + '</p></div>' +
    '<button type="button" class="btn btn-secondary" data-close>Close</button></div></header><div class="cd-body">' +
    cdCardHtml(rec, { places, empty: 'No collection details yet for this client.' }) +
    '<p class="cd-sub"><a href="' + flowEsc(arCdLink(customer)) + '">' + (rec ? 'Open in Collection details' : 'Add them in Collection details') + '</a></p></div></div>';
  ov.classList.add('open');
  const btn = ov.querySelector('[data-close]'); if (btn) btn.focus();
}
function closeCollect() { document.getElementById('collectModal').classList.remove('open'); }

/* A428 — the EWT guide of the open receivables is read once, in the background after the page draws (60 at a time,
   the server's limit), so the form has it on opening instead of "Checking…" for six seconds. */
const arGuides = {};
let arGuidesAsked = false;
function arGuidesPrefetch() {
  if (arGuidesAsked || !arSg || !arMayCollect()) return;
  arGuidesAsked = true;
  const open = arData.filter(r => arIsOpen(r) && flowNum(r.outstanding) > 0.005).sort(arNewestFirst).slice(0, 60).map(r => r.arNo);
  if (!open.length) return;
  postFlow('getPaymentGuide', { arNos: open.join(',') }).then(g => {
    if (g && g.success && g.data) open.forEach(no => { if (g.data[no]) arGuides[no] = g.data[no]; });
  }).catch(() => {});
}
async function collectLoadGuide(arNo) {
  if (arGuides[arNo]) collectGuide = arGuides[arNo];
  else try {
    const g = await postFlow('getPaymentGuide', { arNos: arNo });   // a secured read: through Flask, which says who is asking
    if (document.getElementById('collectArNo').value !== arNo) return;   // the form moved on
    collectGuide = (g && g.success && g.data && g.data[arNo]) || { check: false };
    if (g && g.success && g.data && g.data[arNo]) arGuides[arNo] = g.data[arNo];
  } catch (e) { collectGuide = { check: false }; }
  // A full settlement is the usual case: offer the cash that, with the expected EWT, clears the balance.
  const cash = document.getElementById('collectAmount');
  if (!cash.value && collectOutstanding > 0) {
    const e = collectGuide.check ? Math.round(collectGuide.perPeso * collectOutstanding * 100) / 100 : 0;
    cash.placeholder = collectGuide.check ? (collectOutstanding - e).toFixed(2) + ' clears it, with ' + e.toFixed(2) + ' EWT'
                                          : collectOutstanding.toFixed(2) + ' clears it, less any EWT';
  }
  collectRecalcNet();
}

/* Why the server cannot work out an expected EWT here — said truthfully, from the invoice list this
   page already loads (arInvoices, A248): the server skips migrated invoices and receivables with none. */
function collectUncheckedWhy() {
  const r = arData.find(x => x.arNo === document.getElementById('collectArNo').value) || {};
  const inv = (arInvoices || []).find(v => String(v.invNo).trim() === String(r.invNo || '').trim());
  const tail = ' Enter the EWT as the customer\u2019s 2307 shows; it is not checked.';
  if (!String(r.invNo || '').trim() || (arInvoices && !inv)) return 'This receivable has no invoice on file, so there is nothing to work the EWT out from.' + tail;
  if (inv && String(inv.createdBy || '').indexOf('Migrated') === 0)
    return 'Invoice ' + inv.invNo + ' came over from the old records, where VAT was not kept reliably, so the expected EWT cannot be worked out.' + tail;
  return 'The expected EWT cannot be worked out for this receivable.' + tail;
}

/* The EWT the server will expect for what the form now settles: rate × before-VAT share × (cash + EWT). */
function collectExpectedEwt() {
  if (!collectGuide || !collectGuide.check) return null;
  const cash = flowNum(document.getElementById('collectAmount').value);
  const ewt = flowNum(document.getElementById('collectEwt').value);
  return Math.round(collectGuide.perPeso * (cash + ewt) * 100) / 100;
}
/* "Use" — the EWT that makes cash + EWT consistent: E = k·(cash + E)  →  E = k·cash / (1 − k). */
function collectUseExpected() {
  if (!collectGuide || !collectGuide.check) return;
  const cash = flowNum(document.getElementById('collectAmount').value);
  const fit = collectFitEwt(collectGuide.perPeso, cash, collectOutstanding);
  if (fit.capped) { collectUseSplit(); return; }   // the cash already reaches the balance: split the balance instead
  const ewtEl = document.getElementById('collectEwt');
  ewtEl.value = fit.ewt.toFixed(2); collectEwtChoice = 'withheld';
  collectRecalcNet();
}
/* A429 — the EWT that goes with a cash amount (E = k·cash / (1 − k)), never taking cash + EWT above the balance.
   A428 filled it blindly: the full balance typed as cash got an EWT on top, and the form then said "MORE than is
   due". capped: the cash leaves no room for the whole of it (cash = the balance → EWT 0). */
function collectFitEwt(k, cash, outstanding) {
  const r2 = v => Math.round(v * 100) / 100;
  const want = cash > 0 ? r2(k * cash / (1 - k)) : 0, room = Math.max(0, r2(flowNum(outstanding) - cash));
  return want > room + 0.005 ? { ewt: room, capped: true } : { ewt: want, capped: false };
}
/** The whole balance, split the way the 2307 would: EWT k × balance, the rest in cash. */
function collectSplit(k, outstanding) {
  const ewt = Math.round(k * flowNum(outstanding) * 100) / 100;
  return { ewt, cash: Math.round((flowNum(outstanding) - ewt) * 100) / 100 };
}
function collectUseSplit() {
  if (!collectGuide || !collectGuide.check) return;
  const sp = collectSplit(collectGuide.perPeso, collectOutstanding), ewtEl = document.getElementById('collectEwt');
  document.getElementById('collectAmount').value = sp.cash.toFixed(2);
  ewtEl.value = sp.ewt.toFixed(2); collectEwtChoice = 'withheld';
  collectRecalcNet();
}

/* A430 (round 5 test, 14 Dec 2026) — the EWT is the person's answer, never the page's. Since A428 the box followed the
   cash until typed in, so a client who paid without withholding got EWT recorded unless someone noticed and cleared
   it (no client has its EWT rate set yet, so every one is expected to withhold). Now the box starts empty and stays
   as typed; when an EWT is expected, two buttons answer the question in one tap, and Record waits for an answer. */
let collectEwtChoice = '';   // '' not answered · 'withheld' · 'none' · 'typed'
const COLLECT_NO_EWT = 'No EWT withheld: the client paid without a 2307.';
function collectEwtTyped() { collectEwtChoice = 'typed'; collectRecalcNet(); }
function collectEwtWithheld() { collectUseExpected(); }
function collectEwtNone() {
  document.getElementById('collectEwt').value = '0';
  collectEwtChoice = 'none';
  collectRecalcNet();
}
/** The EWT this payment is expected to carry, for the cash typed (0 when none is expected or nothing is typed). */
function collectEwtDue() {
  if (!arSg || !collectGuide || !collectGuide.check) return 0;
  const cash = flowNum(document.getElementById('collectAmount').value);
  if (!(cash > 0)) return 0;
  const fit = collectFitEwt(collectGuide.perPeso, cash, collectOutstanding);
  return fit.capped ? collectSplit(collectGuide.perPeso, collectOutstanding).ewt : fit.ewt;
}
/** The question still open: an EWT is expected and none of the three answers is given. */
function collectEwtOpen() { return !collectEwtChoice && collectEwtDue() > 1; }
function collectEwtButtons(due, capped) {
  const on = (c) => collectEwtChoice === c ? ' on' : '';
  const sp = capped ? collectSplit(collectGuide.perPeso, collectOutstanding) : null;
  return `<span class="ewt-q" role="group" aria-label="Did the client withhold tax?">` +
    `<button type="button" class="ewt-opt${on('withheld')}" aria-pressed="${collectEwtChoice === 'withheld'}" onclick="collectEwtWithheld()">Withheld ${flowMoney(due, 'PHP')}` +
    (sp ? `<small>cash ${flowMoney(sp.cash, 'PHP')}</small>` : '') + `</button>` +
    `<button type="button" class="ewt-opt${on('none')}" aria-pressed="${collectEwtChoice === 'none'}" onclick="collectEwtNone()">No EWT withheld</button></span>`;
}

function collectRecalcNet() {
  const amount = flowNum(document.getElementById('collectAmount').value);
  const ewtEl = document.getElementById('collectEwt');
  /* A430 — nothing is written into the EWT box unless the person said "Withheld": then it is the EWT that goes with the
     cash, and follows the cash; once the cash reaches the balance the question is asked again (the split) */
  const fit = arSg && collectGuide && collectGuide.check && amount > 0 ? collectFitEwt(collectGuide.perPeso, amount, collectOutstanding) : null;
  if (collectEwtChoice === 'withheld' && fit) {
    const sp = collectSplit(collectGuide.perPeso, collectOutstanding);
    const isSplit = Math.abs(amount - sp.cash) < 0.005 && Math.abs(flowNum(ewtEl.value) - sp.ewt) < 0.005;
    if (!isSplit) { if (fit.capped) { collectEwtChoice = ''; ewtEl.value = ''; } else ewtEl.value = fit.ewt.toFixed(2); }
  }
  const ewt = flowNum(ewtEl.value);
  if (!arSg) {
    const net = amount - ewt;
    document.getElementById('collectNet').textContent =
      `Net cash = ${flowMoney(net, 'PHP')}  (Amount ${flowMoney(amount, 'PHP')} − EWT ${flowMoney(ewt, 'PHP')})`;
    return;
  }
  const settled = amount + ewt, left = collectOutstanding - settled;
  const unanswered = collectEwtOpen();
  if (!unanswered) {   // answered: the "Choose whether…" line goes
    const m = document.getElementById('collectMsg');
    if (m && /^Choose whether the client withheld tax/.test(m.textContent || '')) m.style.display = 'none';
  }
  document.getElementById('collectNet').textContent =
    `Amount settled = ${flowMoney(settled, 'PHP')} (cash ${flowMoney(amount, 'PHP')} + EWT ${unanswered ? 'not answered yet' : flowMoney(ewt, 'PHP')}) · ` +
    (left > 0.005 ? `${flowMoney(left, 'PHP')} still due after this` : left < -0.005 ? `${flowMoney(-left, 'PHP')} MORE than is due` : 'clears the balance');
  const guide = document.getElementById('collectGuide');
  if (!guide || collectGuide === null) return;
  if (!collectGuide.check) { guide.textContent = collectUncheckedWhy(); guide.classList.remove('bad'); return; }
  if (!(amount + ewt > 0)) {   // nothing typed yet: the figures for paying the whole balance
    const full = Math.round(collectGuide.perPeso * collectOutstanding * 100) / 100;
    guide.classList.remove('bad');
    guide.innerHTML = `On the full balance the expected EWT is <b>${flowMoney(full, 'PHP')}</b> — ${flowEsc(collectGuide.basis)} — ` +
      `so <b>${flowMoney(collectOutstanding - full, 'PHP')}</b> in cash clears it.`;
    return;
  }
  const exp = collectExpectedEwt();
  const due = collectEwtDue(), capped = !!(fit && fit.capped);
  const master = ' <a class="link-btn" href="flow-clients.html" target="_blank" rel="noopener">This client never withholds? Set it in the Client master.</a>';
  if (due > 1 && collectEwtChoice !== 'typed') {   // A430 — the question, answered in one tap
    guide.classList.toggle('bad', unanswered && collectEwtAsked);
    const head = collectEwtChoice === 'withheld' ? `EWT <b>${flowMoney(ewt, 'PHP')}</b> entered, as the 2307 should show (${flowEsc(collectGuide.basis)}).`
      : collectEwtChoice === 'none' ? `No EWT withheld: that is recorded as the reason, and the Month check lists it so the 2307 can be chased.` + master
      : capped ? `The cash already covers the balance. Did the client withhold tax (${flowEsc(collectGuide.basis)})? If so, the cash was <b>${flowMoney(collectSplit(collectGuide.perPeso, collectOutstanding).cash, 'PHP')}</b>.`
      : `Expected EWT <b>${flowMoney(due, 'PHP')}</b> (${flowEsc(collectGuide.basis)}). Did the client withhold it?`;
    guide.innerHTML = head + ' ' + collectEwtButtons(due, capped);
    return;
  }
  const off = Math.abs(ewt - exp) > 1 && exp > 1;
  guide.classList.toggle('bad', off);
  guide.innerHTML = `Expected EWT <b>${flowMoney(exp, 'PHP')}</b> (${flowEsc(collectGuide.basis)}).` +
    (off ? ` What you entered differs, so saving will ask for the reason.` : '') +
    (amount > 0 && Math.abs(ewt - exp) > 0.005 && exp > 0 ? ` <button type="button" class="link-btn" onclick="collectUseExpected()">Use the expected EWT</button>` : '') +
    (amount > 0 && exp > 1 && !(ewt > 0.005) ? ` <button type="button" class="link-btn" onclick="collectEwtNone()">No EWT withheld</button>` : '');
}
let collectEwtAsked = false;   // Record was pressed with the question open: the line turns red

async function submitCollection() {
  const arNo = document.getElementById('collectArNo').value;
  const amount = flowNum(document.getElementById('collectAmount').value);
  if (!(amount > 0)) { flowMsg('collectMsg', arSg ? 'Enter the cash received.' : 'Enter an amount greater than zero.', false); return; }
  if (collectEwtOpen()) {   // A430 — the EWT is an answer: asked next to the box, never assumed
    collectEwtAsked = true; collectRecalcNet();
    const g = document.getElementById('collectGuide');
    if (g) { g.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); const b = g.querySelector('.ewt-opt'); if (b) b.focus(); }
    flowMsg('collectMsg', 'Choose whether the client withheld tax: Withheld, or No EWT withheld.', false);
    return;
  }
  const btn = document.getElementById('collectBtn');
  const busy = typeof flowSaving === 'function' ? flowSaving(btn, { msg: 'collectMsg' })   // A430 S4 — a slow save says so
    : { trip: p => p, stage() {}, done(l) { btn.disabled = false; btn.textContent = l; } };
  btn.disabled = true;
  try {
    const payload = {
      arNo, amount, ewt: flowNum(document.getElementById('collectEwt').value),
      date: document.getElementById('collectDate').value,
      method: document.getElementById('collectMethod').value,
      ref: document.getElementById('collectRef').value.trim(),
      notes: document.getElementById('collectNotes').value.trim(),
      clientRef: collectClientRef || flowClientRef(),       // idempotent create (safe retry) — one per open form (A331)
      /* A337 — Neil, 2026-10-16: a collection is recorded whether or not the official receipt is on file
         yet. The server's A195 document gate stays for other callers; this form always passes it, and the
         Collections list keeps saying "No proof of collection on file yet" until the receipt is filed. */
      confirmNoDocs: true
    };
    // A331 — the one payment model: the cash received plus the EWT withheld is what settles the invoice
    if (arSg) { delete payload.amount; payload.received = amount; }
    // A320 — the books: where it was deposited, and the cheque number (an older backend ignores both)
    const dep = document.getElementById('collectDepositedTo'), chq = document.getElementById('collectCheque');
    if (dep && dep.value) payload.depositedTo = dep.value;
    if (chq && chq.value.trim()) payload.chequeNo = chq.value.trim();
    /* A429 — what the page can see coming is asked before the trip: a cheque or reference this client used before
       (one tap when it is on another of their invoices: "one cheque, several invoices"), and the date rules. The
       server checks again, and asks in full for anything this did not show. */
    let pre = {};
    if (arSg && typeof flowPreAsk === 'function') {
      pre = await flowPreAsk(await collectPreProblems(payload));
      if (!pre) { flowMsg('collectMsg', 'Not recorded.', false); return; }
    }
    let res = await busy.trip(postFlow('recordCollection', Object.assign({}, payload, pre)));
    // A331 — a safeguard asks for the reason; the same payload (same clientRef) goes again with it.
    if (arSg) res = await flowWithReason(res, extra => busy.trip(postFlow('recordCollection', Object.assign({}, payload, extra))), arChequeHint(res, payload));
    // A158: this would collect more than the receivable is due — a real overpayment happens, but it
    // should be a decision rather than a silent entry that only gets flagged afterwards.
    if (!res.success && res.needsConfirm === 'overCollect') {
      if (!await flowConfirm(res.message, { title: 'More than is due', ok: 'Record it' })) { flowMsg('collectMsg', 'Not recorded — check the amount.', false); return; }
      res = await busy.trip(postFlow('recordCollection', Object.assign({}, payload, { confirmOver: true })));
    }
    if (!res.success) throw new Error(res.message);
    collectClientRef = '';                                   // recorded: the next form is a new payment
    arUsedRefs = null;                                       // its cheque number counts as used from now on
    flowMsg('collectMsg', `${res.message} (status: ${res.status})`, true, res._slow ? { stay: true } : undefined);
    /* A429 — recorded when the save answers: the form closes then, and the list is read again behind it (it was
       read first, the form and its button held for the 6–7 s that takes). */
    setTimeout(closeCollect, 800);
    loadAR();
  } catch (e) { flowMsg('collectMsg', e.message, false); }
  finally { busy.done('Record'); }
}

/** A429 — the questions the server will ask about this payment that the page can already answer for: in the
 *  server's shape (FlowAPI _sgDuplicatePayment, _o2cDateProblems). Empty when there is nothing to ask ahead. */
async function collectPreProblems(payload) {
  const ar = arData.find(r => String(r.arNo) === String(payload.arNo));
  if (!ar) return [];
  const out = [], cust = String(ar.customer || '').trim().toLowerCase();
  const typed = [payload.chequeNo, payload.ref].map(arRefKey).filter(k => k && /\d/.test(k));
  if (typed.length) {
    const used = (await arRefsLoad()).filter(c => !c.voided && String(c.customer || '').trim().toLowerCase() === cust &&
      typed.some(k => k === arRefKey(c.reference) || k === arRefKey(c.chequeNo)));
    if (used.length) {
      const on = used.map(c => String(c.invNo || c.arNo)).filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 4).join(', ');
      const others = used.every(c => String(c.arNo) !== String(ar.arNo));
      out.push({ rule: 'duplicateReference', ref: String(ar.arNo), kind: 'text', expected: 'a cheque or reference not used before', entered: payload.chequeNo || payload.ref,
        message: 'This cheque or reference was already used for ' + (ar.customer || 'this client') + ' on ' + on + '.',
        quick: others ? 'One cheque for several invoices: same cheque as ' + on : undefined });
    }
  }
  /* A430 — "No EWT withheld" was the person's own tap on the form: sent ahead as the answer, with no second question */
  const exp = collectExpectedEwt();
  if (collectEwtChoice === 'none' && exp > 1 && !(flowNum(payload.ewt) > 0.005)) {
    out.push({ rule: 'ewtMissing', ref: String(ar.arNo), expected: exp, entered: 0, answered: true, quick: COLLECT_NO_EWT,
      message: 'No EWT entered; ' + exp.toFixed(2) + ' is expected (' + ((collectGuide && collectGuide.basis) || 'the client’s rate') + ').' });
  }
  if (arO2C && typeof flowDatePre === 'function') {
    const inv = (arInvoices || []).find(v => String(v.invNo).trim() === String(ar.invNo || '').trim());
    flowDatePre('collection', payload.date, { ref: String(ar.arNo), invDate: inv ? inv.date : '' }).forEach(x => out.push(x));
  }
  return out;
}

/* A427 F7 — a cheque number used before is usually ONE cheque paying several invoices of the customer. Its form exists
   (Record one payment for several invoices, flow-ar-o2c.js) but nobody found it: the reason window now offers it,
   carrying over the customer, this invoice, the date, method and references typed here. */
function arChequeHint(res, payload) {
  if (!res || !/duplicateReference/.test(String(res.needsReason || '')) || typeof arBatchOpen !== 'function') return undefined;
  const ar = arData.find(r => String(r.arNo) === String(payload.arNo));
  if (!ar) return undefined;
  return { action: { note: 'Does this cheque pay several invoices of ' + (ar.customer || 'this customer') + '? Record it once over all of them instead.',
    label: 'One payment, several invoices', run: () => arToBatch(ar, payload) } };
}
/** Close the single form and carry what was typed into the form for one payment over several invoices. */
function arToBatch(ar, payload) {
      closeCollect();
      arBatchOpen();
      const set = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== '') el.value = v; };
      set('arbCust', ar.customer); arBatchFill();
      set('arbDate', payload.date); set('arbMethod', payload.method); set('arbRef', payload.ref); set('arbCheque', payload.chequeNo);
      set('arbDep', payload.depositedTo); set('arbNotes', payload.notes);
      const tr = document.querySelector(`#arbLines tr[data-ar="${CSS.escape(String(ar.arNo))}"] .arb-pick`);
      if (tr) { tr.checked = true; tr.dispatchEvent(new Event('change', { bubbles: true })); }
}

/* A428 — a cheque or reference already used for this client is said while it is typed, with the way to record it once
   over several invoices, instead of a reason asked after the save. Read from the collections list (cached; FlowAPI 207
   adds each collection's cheque number). The save still checks, as before. */
let arUsedRefs = null, arRefTimer = 0;
async function arRefsLoad() {
  if (arUsedRefs) return arUsedRefs;
  try { const r = await fetchFlow('getCollections'); arUsedRefs = (r && r.data) || []; } catch (e) { arUsedRefs = []; }
  return arUsedRefs;
}
const arRefKey = v => String(v == null ? '' : v).trim().toLowerCase().replace(/^0+(?=.)/, '');
function arRefCheck() {
  clearTimeout(arRefTimer);
  arRefTimer = setTimeout(async () => {
    const box = document.getElementById('collectRefHint'), arNo = document.getElementById('collectArNo').value;
    const ar = arData.find(r => String(r.arNo) === String(arNo));
    if (!box || !ar) return;
    const typed = ['collectCheque', 'collectRef'].map(id => (document.getElementById(id) || {}).value || '').map(arRefKey).filter(k => k && /\d/.test(k));
    if (!typed.length) { box.hidden = true; return; }
    const cust = String(ar.customer || '').trim().toLowerCase();
    const used = (await arRefsLoad()).filter(c => String(c.customer || '').trim().toLowerCase() === cust &&   // as the save checks: any receivable of the client
      typed.some(k => k === arRefKey(c.reference) || k === arRefKey(c.chequeNo)));
    if (document.getElementById('collectArNo').value !== arNo) return;   // the form moved on
    if (!used.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = 'Already used for ' + flowEsc(ar.customer) + ' on ' + used.slice(0, 4).map(c => flowEsc(c.invNo || c.arNo)).join(', ') +
      '. If this cheque pays several invoices, record it once over all of them. ' +
      (typeof arBatchOpen === 'function' ? '<button type="button" class="link-btn" id="collectRefBatch">One payment, several invoices</button>' : '');
    const b = document.getElementById('collectRefBatch');
    if (b) b.onclick = () => arToBatch(ar, { date: document.getElementById('collectDate').value, method: document.getElementById('collectMethod').value,
      ref: document.getElementById('collectRef').value.trim(), chequeNo: (document.getElementById('collectCheque') || {}).value || '',
      depositedTo: (document.getElementById('collectDepositedTo') || {}).value || '', notes: document.getElementById('collectNotes').value.trim() });
  }, 300);
}

/* A426 — the columns, and the script that draws everything new. flow-ar-o2c.js is fetched only once the server says o2c
   is on, so with the switch off this page loads and draws exactly what it did. If it cannot load, the page stays the old
   way and says so rather than drawing half a table. */
function arCols() { return arO2C ? 7 : 6; }   // A432
function arO2CLoad() {
  if (typeof arAdvHtml === 'function') return Promise.resolve(true);
  return (typeof loadLib === 'function' ? loadLib('js/flow-ar-o2c.js') : Promise.reject(new Error('no loader'))).then(() => true, () => false);
}
