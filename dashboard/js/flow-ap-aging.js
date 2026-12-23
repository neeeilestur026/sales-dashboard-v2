/* flow-ap-aging.js — edit PHP amount / status / payment on PO-generated payables */
let apData = [];
let apSession = null;
let apCanDelete = false;   // A145: only admin/accounting may remove a stale AP row
let apReqByNo = {};        // A224: PR No → the payment request, so the row knows its method + status
let apAnomalies = null;    // A247: previewAPAgingAnomalies, or null when it could not be read
/* A426 — FlowAPI 205's new way of recording orders, on when getAPAging says o2c. Then an overpayment is its own
   figure (each payable counts up to its amount, never below zero), a new order's PO shows the status its payments
   give, and only the director or admin records a payment made outside the system. Off: exactly as before. */
let apO2C = false;
const apOutsideOk = () => !apO2C || ['director', 'admin'].includes(String((apSession && apSession.role) || '').toLowerCase());

document.addEventListener('DOMContentLoaded', async () => {
  apSession = requireOversight();
  if (!apSession) return;
  apCanDelete = (apSession.role === 'admin' || apSession.role === 'accounting') && hxMayDelete();   // A399 — accounting no longer deletes
  renderNavbar('flow-ap-aging');
  renderFlowNav('flow-ap-aging.html');
  /* A224 — this page now hosts the Mark Paid dialog from flow-pr-actions.js. Two things it needs:
     the version gate that file owns, and a way to reload THIS page after a payment (the file was
     written for pages that define loadPRs()). */
  if (typeof prInitPayGate === 'function') await prInitPayGate();
  window.prReload = loadAP;
  await loadAP();
});

async function loadAP() {
  const c = document.getElementById('container');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    /* A224 — the payment requests come with the payables. The AP row already carries prNo and
       prStatus, but not the PAYMENT METHOD, and the method is what decides who may release the
       money — so without this the Pay button could not apply the same test the server applies. */
    /* A247 — the anomaly sweep rides along. It is read-only and unsecured, and it is caught
       separately so that an older backend without the handler, or any failure at all, costs nothing:
       the banner simply does not appear and the ledger renders exactly as before. Same best-effort
       shape so-cost-editor.js uses for its bank-charge lookup, and for the same reason — a
       convenience beside the data must never be able to stop the data. */
    const [res, reqs, anom] = await Promise.all([
      fetchFlow('getAPAging'),
      fetchFlow('getPaymentRequests', { type: 'PO' }).catch(() => ({ data: [] })),
      fetchFlow('previewAPAgingAnomalies').catch(() => null)
    ]);
    apAnomalies = (anom && anom.success) ? anom : null;
    apData = (res && res.data) || [];
    apO2C = !!(res && res.o2c);   // A426
    apReqByNo = {};
    ((reqs && reqs.data) || []).forEach(r => { apReqByNo[String(r.prNo)] = r; });
    render();
  } catch (e) { c.innerHTML = `<p style="color:#ef4444;">${flowEsc(e.message)}</p>`; }
}

function badgeClass(s) {
  s = (s || '').toLowerCase();
  if (s === 'paid') return 'b-paid';
  if (s === 'partial') return 'b-partial';
  return 'b-unpaid';
}

/* ── A247 — SURFACE THE SWEEP THAT NOBODY COULD SEE ───────────────────────────────────────────────
 *
 * previewAPAgingAnomalies has existed, worked, and been wired to NO PAGE AT ALL. It is read-only and
 * unsecured, so nothing was stopping it being shown — it simply never was.
 *
 * That is how AP-202607-001 sat at ₱446,393.80 for 720 USD — an implied ₱619.99/USD, against a paid
 * figure of ₱46,393.80 that was right all along. The row DID carry a red implied-rate cell, but a
 * settled payable lives inside the collapsed "Settled payables" block, so the loudest wrong number
 * on the book was behind a fold. ₱400,000 of phantom debt, invisible.
 *
 * THE RANKING IS THE WHOLE POINT. The sweep flags four rows today and they are not the same kind of
 * thing; showing them as one list would train people to ignore it:
 *
 *   · a TYPO       — blocking, and not explainable as a fee. AP-202607-001. This needs a person.
 *   · a BANK CHARGE— paid slightly over the payable on a foreign wire. A219 is explicit that this is
 *                    a real cost with nowhere else to sit and must NOT be "corrected" away, so it is
 *                    reported as explained, not as an error.
 *   · a NOTE       — non-blocking. AP-202607-007 is a PHP order whose payable is 12% higher because
 *                    VAT was typed onto it; A219 says flagging that as wrong is overreach.
 *
 * Best-effort throughout: an older backend has no such handler, and a convenience beside the ledger
 * must never be able to stop the ledger rendering. */
function apAnomalyBanner() {
  const a = apAnomalies;
  if (!a || !a.success || !Array.isArray(a.data) || !a.data.length) return '';
  const money = v => flowMoney(flowNum(v), 'PHP');
  const esc = s2 => flowEsc(s2);

  // A row that is null or not an object cannot be described; drop it rather than throw. This banner
  // sits above the ledger and must never be the reason the ledger fails to draw.
  const rows  = a.data.filter(r => r && typeof r === 'object');
  const typos = rows.filter(r => r.blocking && !r.likelyBankCharge);
  const fees  = rows.filter(r => r.likelyBankCharge);
  const notes = rows.filter(r => !r.blocking && !r.likelyBankCharge);
  const out = [];

  if (typos.length) {
    out.push(`<div class="lv-warn" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;
        border-radius:10px;padding:0.6rem 0.8rem;margin-bottom:0.6rem;font-size:0.8rem;">
        <div style="font-weight:700;margin-bottom:0.3rem;">
          ⚠ ${typos.length} payable(s) do not reconcile with what was paid</div>
        ${typos.map(r => `<div style="margin-top:0.25rem;">
            <strong>${esc(r.apNo)}</strong> · ${esc(r.supplier || '')} —
            payable ${money(r.amountPHP)}, paid ${money(r.paidPHP)}${
              r.impliedRate ? ` · implied <strong>₱${r.impliedRate}/${esc(r.currency)}</strong>` : ''}
            <div style="color:#7f1d1d;">${esc(r.why || '')}</div></div>`).join('')}
      </div>`);
  }
  if (fees.length) {
    /* Deliberately NOT red, and deliberately not called an error. The bank charge is OUR cost and
       must never reduce what the supplier is owed — A219 found ₱2,070.60 and ₱465.77 of exactly this
       folded into "paid" with nowhere else to go. Reported so it is visible, never so it is fixed. */
    out.push(`<div class="lv-warn" style="border:1px solid #fed7aa;background:#fffbeb;color:#92400e;
        border-radius:10px;padding:0.55rem 0.8rem;margin-bottom:0.6rem;font-size:0.78rem;">
        <strong>${fees.length} payable(s) were paid slightly over, most likely a bank charge${
          a.bankChargeTotal ? ` — ${money(a.bankChargeTotal)} in total` : ''}.</strong>
        ${fees.map(r => `${esc(r.apNo)} (${money(r.bankChargePHP)})`).join(', ')}.
        This is a real cost on a foreign transfer with nowhere else to be recorded, not an error —
        leave it alone.</div>`);
  }
  if (notes.length) {
    out.push(`<div style="color:var(--text-muted,#64748b);font-size:0.75rem;margin-bottom:0.6rem;">
        ${notes.map(r => `${esc(r.apNo)}: ${esc(r.why || '')}`).join(' · ')}</div>`);
  }
  if (out.length) {
    out.push(`<div style="color:var(--text-muted,#94a3b8);font-size:0.72rem;margin-bottom:0.7rem;">
        Checked ${a.checked} payable(s). This looks at settled rows too, which is where a wrong figure
        hides — a settled payable sits inside the collapsed block below.</div>`);
  }
  /* A432 — 4.3: one band that folds, with a count, so the notices never push the payables down */
  const hint = [typos.length ? typos.length + ' do not match what was paid' : '', fees.length ? fees.length + ' likely bank charge' + (fees.length === 1 ? '' : 's') : ''].filter(Boolean).join(' · ');
  return typeof hxWarnBand === 'function' ? hxWarnBand('apAging', out.join(''), typos.length + fees.length, { bad: typos.length > 0, hint }) : out.join('');
}

function render() {
  const c = document.getElementById('container');
  flowLedgerInjectCss();
  if (!apData.length) {
    c.innerHTML = '<p style="color:var(--text-muted,#64748b);">No payables yet. Create a Purchase Order to generate one.</p>';
    updateKpis([]); return;
  }
  flowLedgerBuildPeriod(apData, 'createdAt', 'apYear', 'apMonth');
  // A157: the period filter runs on Created At — AP due dates are mostly blank, so filtering on them
  // would silently hide most of the ledger.
  const rows = flowLedgerFilterPeriod(apData, 'createdAt', 'apYear', 'apMonth');
  let { open, history } = flowLedgerSplit(rows, apIsOpen);

  /* A432 — 4.1: 25 a page, most overdue first; the totals row still covers every open payable of the period. */
  open.sort(apLateFirst);
  /* A432 — 4.2: "N payables past due · Pay" on the accounting home opens this with ?late=1: only the late ones. */
  const today = flowToday(), openAll = open;
  if (apLateOnly) open = open.filter(r => flowDate(r.dueDate) && flowDate(r.dueDate) < today);
  const pg = hxPage('apOpen', open, 'render'), hp = hxPage('apHist', history, 'render');
  apShown = {}; pg.rows.concat(hp.rows).forEach(r => { apShown[String(r.apNo)] = r; });
  const lateNote = apLateOnly ? hxFilterNote('Showing only the ' + open.length + ' payable' + (open.length === 1 ? '' : 's') + ' past due (of ' + openAll.length + ' open).', 'apShowAllLate()') : '';   // A432
  const openTable = lateNote + (open.length
    ? `<table class="flow-table flow-items hx-l-table">${apHead()}${flowLedgerGroupedBody(pg.rows, rowHtml, { due: r => r.dueDate, owed: r => Math.max(0, flowNum(r.amountPHP) - flowNum(r.paidPHP)), cols: AP_COLS, foot: apFoot(open) })}</table>${pg.pager}`
    : '<p style="color:var(--text-muted,#64748b);">No open payables in this period.</p>');
  const histTable = history.length
    ? `<table class="flow-table flow-items hx-l-table">${apHead()}<tbody>${hp.rows.map(rowHtml).join('')}</tbody></table>${hp.pager}` : '';

  c.innerHTML =
    apAnomalyBanner()
    + apOverpaidNote(rows)
    + `<div class="lv-sec-title">Open payables <span class="lv-sub">· ${open.length} listed · the totals above cover exactly these</span></div>`
    + openTable
    /* A224 — this said "paid" and summed Amount (PHP), the PAYABLE. Two different facts, and A221
       exists because they were confused for each other once already. On the live book it reported
       ₱843,010.98 of settled payments when the cash was ₱443,476.75 — ₱399,534.23 of the gap is the
       AOLAI row alone, whose payable still carries the "4"-prefixed ₱446,393.80 against ₱46,393.80
       actually paid. flow-ar-aging.js next door has always summed collectedPHP correctly. */
    + flowLedgerHistoryBlock({
        title: 'Settled payables',
        count: history.length,
        subtotalLabel: 'paid',
        subtotal: history.reduce((t, r) => t + apPaidIn(r), 0),
        tableHtml: histTable
      });
  updateKpis(open);
}

/** Still in play: anything not fully settled. */
function apIsOpen(r) { return String(r.status || '').toLowerCase() !== 'paid'; }
/* A426 — with o2c on, a payable counts up to its amount: what was paid above it is the `overpaid` the server
   works out, shown apart (apOverpaidNote and the row's chip), so it can never make the total owed shrink. */
function apOutstanding(r) { const d = flowNum(r.amountPHP) - flowNum(r.paidPHP); return apO2C ? Math.max(0, d) : d; }
function apPaidIn(r) { return flowNum(r.paidPHP) - (apO2C ? flowNum(r.overpaid) : 0); }
function apOverpaidNote(rows) {
  const over = apO2C ? (rows || []).filter(r => flowNum(r.overpaid) > 0) : [];
  if (!over.length) return '';
  return `<div class="flow-guide-line" style="margin-bottom:0.6rem;"><b>${over.length} payable(s) were paid more than they owe — ${
    flowMoney(over.reduce((t, r) => t + flowNum(r.overpaid), 0), 'PHP')} in all:</b> ${over.map(r => `${flowEsc(r.apNo)} (${flowMoney(r.overpaid, 'PHP')})`).join(', ')}.
    Kept out of the totals, which count each payable up to its amount. Ask the supplier for it back or use it on their next bill.</div>`;
}

/* A432 — six columns; the currency, foreign amount, implied rate, notes and payment request are in the details a row click
   opens, where the peso amount, status, due date and notes are edited (no field in a row). */
const AP_COLS = 7;
function apHead() {
  return `<thead><tr>
    <th>AP No</th><th>Supplier</th><th class="num">Amount (PHP)</th><th class="num">Paid (PHP)</th><th>Status</th><th>Due date</th>
    <th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead>`;
}
let apShown = {};   // A432 — the payables on screen, by AP No
let apLateOnly = (typeof hxUrlFlag === 'function') && hxUrlFlag('late') === '1';   // A432 — from a home's "Needs you" line
function apShowAllLate() { apLateOnly = false; if (typeof hxUrlDrop === 'function') hxUrlDrop('late'); if (typeof hxPageReset === 'function') hxPageReset('apOpen'); render(); }
function apLateFirst(a, b) {
  const da = a.dueDate ? flowDate(a.dueDate) : '9999', db = b.dueDate ? flowDate(b.dueDate) : '9999';
  return da < db ? -1 : da > db ? 1 : String(b.apNo || '').localeCompare(String(a.apNo || ''), undefined, { numeric: true });
}

/** The on-screen proof that the Unpaid KPI is the sum of the Outstanding actually listed. */
function apFoot(open) {
  const amt = open.reduce((t, r) => t + flowNum(r.amountPHP), 0);
  const paid = open.reduce((t, r) => t + apPaidIn(r), 0);   // A426: an overpayment is not counted here
  // A432: Amount (PHP) and Paid (PHP) are the 3rd and 4th columns of seven.
  return flowLedgerFootRow([
    { at: 2, value: flowMoney(amt, 'PHP') },
    { at: 3, value: flowMoney(paid, 'PHP') }
  ], AP_COLS, open.length > HX_LIST_PAGE ? 'Total (all ' + open.length + ' open)' : '');
}

/* A221 — the implied exchange rate, shown rather than validated.
   There is no defined rate to check against: the peso value of a foreign payable is whatever the bank
   gives on the day, which is why three of the four foreign POs store a rate of 0. But a person spots
   ₱1,539/USD instantly when it is on the screen and never when it is not. Blank for PHP and for a
   zero FC amount, where the division would say nothing. */
function apImpliedRate(r) {
  const fc = flowNum(r.amountFC), php = flowNum(r.amountPHP);
  if (String(r.currency || 'PHP').toUpperCase() === 'PHP' || fc <= 0 || php <= 0) return '';
  const rate = php / fc;
  const odd = rate < 20 || rate > 200;      // the A171 sanity band, as a hint only — never a refusal
  return `<span title="₱${php.toFixed(2)} ÷ ${fc} ${flowEsc(r.currency)}"${odd
    ? ' style="color:#b91c1c;font-weight:700;"' : ''}>${rate.toFixed(2)}</span>`;
}

/* ── A224 — the request cell: the link, and Pay where it belongs ───────────────────────────────────
 *
 * ONE ACTION, TWO ENTRY POINTS. Pay here calls the SAME prMarkPaid() the payment request page calls,
 * opening the same dialog, posting the same payload to the same handler. It is not a second way to
 * pay — that is precisely what A221 spent itself removing, and a duplicated money guard is how a
 * ₱310,895.71 credit to Cash came to exist for a ₱12,447.24 obligation.
 *
 * What is solved is the hopping: the payable is where you notice the payment is due, and the request
 * is where the approval chain, the method ownership and the proof-of-payment gate all live. The
 * button carries you from one to the other without carrying the authority with it — every guard still
 * runs server-side, and the visibility test below is exactly prPayActions', so a button that appears
 * is a button the server will honour.
 *
 * The proof link answers the same question in reverse: the evidence for a payable is filed on its
 * REQUEST (markPaymentRequestPaid looks for it there and nowhere else), so this opens that window
 * rather than the payable's own — one click from the payable to the document that justifies it. */
function apRequestCell(r) {
  if (!r.prNo) return '<span style="color:var(--text-muted,#64748b);">—</span>';
  const no = flowEsc(r.prNo);
  const badge = r.prStatus
    ? ' ' + (typeof flowStatusBadge === 'function' ? flowStatusBadge(r.prStatus) : flowEsc(r.prStatus)) : '';
  let out = `<a class="link-btn" href="flow-payment-requests.html" title="Open Payment Requests">${no}</a>${badge}`;

  const req = apReqByNo[String(r.prNo)];
  const st = String((req && req.status) || r.prStatus || '');
  if (st === 'Paid') {
    out += `<button class="link-btn" style="display:block;font-size:0.68rem;"
      onclick='prAttachProof("${no}")' title="The proof of payment filed against this request">Proof</button>`;
  } else if (req && st === 'Approved' && typeof prMarkPaid === 'function'
             && typeof prPayOwns === 'function' && prPayOwns(req.paymentMethod, apSession.role)
             && (typeof prCanPay === 'undefined' || prCanPay)) {
    out += `<button class="link-btn" style="display:block;font-size:0.68rem;font-weight:700;"
      onclick='prMarkPaid("${no}")'
      title="Opens the same Mark Paid dialog as the payment request — same guards, same record">Pay</button>`;
  } else if (req && st === 'Approved' && typeof prPayOwnerLabel === 'function') {
    /* Approved but not yours. Saying whose it is beats a button that silently is not there — the
       absence of a control reads as a broken page rather than as somebody else's job. */
    out += `<div style="font-size:0.68rem;color:var(--text-muted,#64748b);">to be paid by ${flowEsc(prPayOwnerLabel(req.paymentMethod))}</div>`;
  }
  return out;
}

function rowHtml(r) {
  /* A221 — Paid (PHP) is READ-ONLY here. It used to be an ordinary number box, and that made this
     page a second way to pay a supplier with no approved request, no payment method and no proof of
     payment — the route that produced a ₱310,895.71 credit to Cash for a ₱12,447.24 obligation.
     Payment now happens on the payment request, which checks all three. The figure is still shown,
     with the requests that produced it, so the row stays explainable. */
  const settled = flowNum(r.paidPHP);
  /* A426 — a new order's PO: the status its payments give, read only (the server keeps it), and an overpayment
     as its own chip. "outside…" only for the director and admin while o2c is on (the server refuses the rest). */
  const computed = apO2C && r.statusComputed !== undefined && r.statusComputed !== null;
  const over = apO2C && flowNum(r.overpaid) > 0
    ? ` <span class="ar-follow" title="Paid ${flowMoney(r.overpaid, 'PHP')} more than this payable. Not in the totals.">overpaid ${flowMoney(r.overpaid, 'PHP')}</span>` : '';
  const id = JSON.stringify(String(r.apNo)).replace(/"/g, '&quot;');
  const pay = apMayPay(r);
  return `<tr data-row="${r.rowIndex}" data-apno="${flowEsc(r.apNo)}" class="hx-l-row" tabindex="0" onclick="apOpen(${id})" onkeydown="if(event.key==='Enter'){apOpen(${id})}">
    <td>${flowEsc(r.apNo)}${r.poNo ? `<div class="ar-sub">${flowEsc(r.poNo)}${r.currency && r.currency !== 'PHP' ? ' · ' + flowEsc(r.currency) : ''}</div>` : ''}</td><td class="hx-l-wrap">${flowEsc(r.supplier)}</td>
    <td class="num">${r.amountPHP ? flowMoney(r.amountPHP, 'PHP') : '<span style="color:var(--hx-ink-3);">—</span>'}</td>
    <td class="num">${settled ? flowMoney(settled, 'PHP') : '<span style="color:var(--text-muted,#64748b);">—</span>'}${over}</td>
    <td>${computed ? `<span title="Worked out from what was paid on this order's PO${r.statusSaved ? ' (saved as ' + flowEsc(r.statusSaved) + ')' : ''}">${flowStatusBadge(r.statusComputed)}</span>` : flowStatusBadge(r.status || 'Unpaid')}</td>
    <td>${r.dueDate ? flowDate(r.dueDate) : '<span style="color:var(--hx-ink-3);">—</span>'}</td>
    <td class="hx-l-act">${pay
      ? `<button type="button" class="hx-l-main" onclick='event.stopPropagation();prMarkPaid("${flowEsc(r.prNo)}")' title="The same Mark Paid window as the payment request">Pay</button>`
      : `<button type="button" class="hx-l-main" onclick='event.stopPropagation();openDocsModal("AP Aging","${flowEsc(r.apNo)}")'>Docs</button>`}<button type="button" class="hx-l-more" aria-label="More for ${flowEsc(r.apNo)}" onclick="event.stopPropagation();apOpen(${id})">•••</button></td></tr>`;
}

/** A432 — the row's Pay: an approved request this person pays (the same rule apRequestCell shows). */
function apMayPay(r) {
  const req = r.prNo ? apReqByNo[String(r.prNo)] : null;
  return !!(req && String(req.status || '') === 'Approved' && typeof prMarkPaid === 'function' && typeof prPayOwns === 'function'
    && prPayOwns(req.paymentMethod, apSession.role) && (typeof prCanPay === 'undefined' || prCanPay));
}

/* A432 — the details of one payable: everything the row leaves out, and the fields to edit (Save). */
function apDetailHtml(r) {
  const mayEdit = !(typeof _flowViewerOnly !== 'undefined' && _flowViewerOnly);
  const computed = apO2C && r.statusComputed !== undefined && r.statusComputed !== null;
  const fx = r.currency && r.currency !== 'PHP';
  return `<div data-ap-edit="1" data-apno="${flowEsc(r.apNo)}">` + hxListDL([
    ['Purchase order', flowEsc(r.poNo)], ['Supplier', flowEsc(r.supplier)],
    fx ? ['Amount (' + flowEsc(r.currency) + ')', flowMoney(r.amountFC, r.currency)] : null,
    fx ? ['Implied rate', apImpliedRate(r)] : null,
    ['Amount (PHP)', mayEdit ? `<input type="number" step="any" min="0" class="f-php hx-ask-f" value="${r.amountPHP || ''}" placeholder="0.00" aria-label="Amount in pesos">` : flowMoney(r.amountPHP, 'PHP')],
    ['Paid (PHP)', flowMoney(flowNum(r.paidPHP), 'PHP') + (apO2C && flowNum(r.overpaid) > 0 ? ` <span class="ar-follow">overpaid ${flowMoney(r.overpaid, 'PHP')}</span>` : '')],
    ['Status', computed || !mayEdit ? flowStatusBadge(computed ? r.statusComputed : (r.status || 'Unpaid'))
      : `<select class="f-status hx-ask-f" aria-label="Status">${['Unpaid', 'Partial', 'Paid'].map(s => `<option${s === r.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`],
    ['Due date', mayEdit ? `<input type="date" class="f-due hx-ask-f" value="${flowDate(r.dueDate)}" aria-label="Due date">` : (r.dueDate ? flowDate(r.dueDate) : '')],
    ['Payment request', apRequestCell(r)],
    ['Notes', mayEdit ? `<input type="text" class="f-notes hx-ask-f" value="${flowEsc(r.notes)}" aria-label="Notes">` : flowEsc(r.notes)]
  ]) + '</div>';
}
function apOpen(apNo) {
  const r = apShown[String(apNo)] || apData.filter(x => String(x.apNo) === String(apNo))[0];
  if (!r) return;
  const mayEdit = !(typeof _flowViewerOnly !== 'undefined' && _flowViewerOnly);
  hxDetail('Payable ' + r.apNo, apDetailHtml(r), [
    { label: 'Docs', run: () => openDocsModal('AP Aging', String(r.apNo)) },
    apOutsideOk() ? { label: 'Paid outside…', run: () => apExternalPayment(String(r.apNo), r.rowIndex, flowNum(r.paidPHP)) } : null,
    apCanDelete ? { label: 'Delete', danger: true, run: () => deleteAP(String(r.apNo)) } : null,
    mayEdit ? { label: 'Save', primary: true, keepOpen: true, run: (btn) => saveRow(r.rowIndex, btn) } : null
  ]);
}

/* A157: every card is computed from the SAME open rows the table just rendered — one fetch, one rule.
   The aging buckets used to live in a one-shot inline script with their own fetch that never re-ran
   after a save, so they could disagree with the list underneath them. */
function updateKpis(open) {
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  let unpaid = 0;
  const today = new Date();
  const b = { cur: 0, b30: 0, b60: 0, b60p: 0 };
  (open || []).forEach(r => {
    const out = apOutstanding(r);
    unpaid += out;
    // Same rule as the headline (no `out <= 0` skip), so the four buckets always add back to it.
    const due = r.dueDate ? new Date(flowDate(r.dueDate)) : null;
    const days = due && !isNaN(due) ? Math.floor((today - due) / 86400000) : 0;
    if (days <= 0) b.cur += out; else if (days <= 30) b.b30 += out;
    else if (days <= 60) b.b60 += out; else b.b60p += out;
  });
  set('kpiCount', (open || []).length);
  set('kpiUnpaid', flowMoney(unpaid, 'PHP'));
  set('kpiPaid', flowMoney(apData.filter(r => !apIsOpen(r)).reduce((t, r) => t + flowNum(r.amountPHP), 0), 'PHP'));
  set('kpiCurrent', flowMoney(b.cur, 'PHP'));
  set('kpiB30', flowMoney(b.b30, 'PHP'));
  set('kpiB60', flowMoney(b.b60, 'PHP'));
  set('kpiB60p', flowMoney(b.b60p, 'PHP'));
}

function apApplyFilter() { render(); }

async function saveRow(rowIndex, btn) {
  const tr = (btn.closest('.hx-ask-in') && btn.closest('.hx-ask-in').querySelector('[data-ap-edit]')) || btn.closest('tr');   // A432 — the details window
  const payload = {
    rowIndex,
    // A158: the row NUMBER alone isn't a safe key — a row deleted above shifts everything up and this
    // save would land on another supplier's payable. The server refuses if they disagree.
    apNo: tr.dataset.apno || '',
    // A171 — `value || 0` used to turn a BLANK box into a real ₱0 and wipe the payable. Send
    // undefined instead: the server's `set()` skips it and leaves the stored figure alone.
    amountPHP: tr.querySelector('.f-php').value === '' ? undefined : tr.querySelector('.f-php').value,
    status: tr.querySelector('.f-status') ? tr.querySelector('.f-status').value : undefined,   // A426: none on a computed row
    dueDate: tr.querySelector('.f-due').value,
    // A221: paidPHP is deliberately NOT sent. It is recorded by marking the payment request paid,
    // or — for a payment genuinely made outside the system — through apExternalPayment below.
    notes: tr.querySelector('.f-notes').value
  };
  btn.disabled = true; btn.textContent = '...';
  try {
    let res = await postFlow('updateAPAging', payload);
    // A219: the backend returns needsConfirm 'apAmount' when the peso figure cannot be reconciled
    // with the payments on the PO. Nothing handled it, so it surfaced as a bare red string.
    if (!res.success && res.needsConfirm === 'apAmount') {
      if (!await flowConfirm(res.message + '\n\nSave this amount anyway?')) {
        flowMsg('msg', 'Not saved.', false); btn.disabled = false; btn.textContent = 'Save'; return;
      }
      res = await postFlow('updateAPAging', Object.assign({}, payload, { confirmAmount: true }));
    }
    if (!res.success) throw new Error(res.message);
    const dlg = document.getElementById('hxListDetail'); if (dlg && dlg.open) dlg.close();
    flowMsg('msg', `AP entry saved.`, true);
    await loadAP();
  } catch (e) { flowMsg('msg', e.message, false); btn.disabled = false; btn.textContent = 'Save'; }
}

/* A221 — the documented exception. Payments really are made outside the system, so this is not
   sealed shut; it just stops being the silent default. It asks for the figure AND a reason, and the
   reason is stamped into the row's Notes where it stays visible afterwards. */
async function apExternalPayment(apNo, rowIndex, current) {
  if (!apOutsideOk()) { flowMsg('msg', 'Only the director or admin records a payment made outside the system.', false); return; }   // A426 F2
  const raw = await flowPrompt('Payment recorded OUTSIDE the system for ' + apNo +
    '.\n\nNormally you mark the payment request paid instead — that checks the approval, the payment ' +
    'method and the proof of payment.\n\nTotal paid (PHP) for this payable:', String(current || 0));
  if (raw === null) return;
  const amt = Number(String(raw).replace(/,/g, '').trim());
  if (!isFinite(amt) || amt < 0) { flowMsg('msg', 'That is not a valid amount.', false); return; }
  const why = (await flowPrompt('Why is this being recorded here rather than on the payment request?\n' +
    '(e.g. "paid at the bank counter 2026-07-30, OR #12345 attached")') || '').trim();
  if (!why) { flowMsg('msg', 'A reason is required — nothing was saved.', false); return; }
  try {
    let res = await postFlow('updateAPAging', {
      rowIndex, apNo, paidPHP: amt, externalPayment: true, externalPaymentReason: why,
      actorName: (apSession && apSession.name) || ''
    });
    if (!res.success && res.needsConfirm === 'apAmount') {
      if (!await flowConfirm(res.message + '\n\nRecord it anyway?')) { flowMsg('msg', 'Not saved.', false); return; }
      res = await postFlow('updateAPAging', {
        rowIndex, apNo, paidPHP: amt, externalPayment: true, externalPaymentReason: why,
        actorName: (apSession && apSession.name) || '', confirmAmount: true
      });
    }
    if (!res.success) throw new Error(res.message);
    flowMsg('msg', 'Recorded against ' + apNo + ', with the reason.', true);
    await loadAP();
  } catch (e) { flowMsg('msg', e.message, false); }
}

// A145: remove a stale/duplicate AP row (the A114 cleanup, now reachable). The backend refuses when a
// payment has been recorded, so a genuine payable can't be deleted out from under a payment request.
async function deleteAP(apNo) {
  if (!await flowConfirm('Delete AP entry ' + apNo + '? Use this only to clear a stale duplicate — a payable with a recorded payment cannot be deleted.')) return;
  try {
    const res = await postFlow('deleteAPEntry', { apNo });
    if (!res.success) throw new Error(res.message);
    flowMsg('msg', 'AP entry removed.', true);
    await loadAP();
  } catch (e) { flowMsg('msg', e.message, false); }
}
