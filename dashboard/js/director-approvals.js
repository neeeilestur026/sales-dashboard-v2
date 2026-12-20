/* ═══════════════════════════════════════════════
   director-approvals.js — the director's approvals queue (A190).

   Why this file exists: director-home.html is a payroll dashboard. Before A190 a director had no
   approvals queue anywhere — their only acting surface was the payment-requests page reached from
   the navbar, and the "what needs you" strip only ever linked, never acted. The weekly itinerary is
   approved DIRECTOR FIRST, so the first step of its chain had nowhere to happen.

   Deliberately its own file rather than more code inside director-home.js, which is 1300 lines of
   payroll and shares nothing with this.

   It shows only what is genuinely the director's to act on right now — a record sitting at another
   tier's stage is somebody else's queue, and listing it here would train people to ignore the list.

   A407 — client visits (VisitPlans, A369) replaced the weekly itinerary, and the director approves them first too:
   the visits waiting on him are listed here, one row per rep, and decided on client-visits.html.
   ═══════════════════════════════════════════════ */

let daItinByNo = {};
let daCommByNo = {};   // A207
/** A209/A211 — is the commission feature open to the person looking at this page? Defended
 *  against load order. This is the director's own queue, so it asks about the director. */
function _daCommLive() {
  return (typeof flowCommissionsLiveFor !== 'function') || flowCommissionsLiveFor('director');
}

function _dae(s) { return hxEsc(s); }
function _daCur(x) { return typeof flowPrAmountCur === 'function' ? flowPrAmountCur(x) : String((x && x.currency) || 'PHP').toUpperCase(); }   // A421
function _dam(v, cur) { const c = String(cur || 'PHP').toUpperCase(); return (typeof flowMoney === 'function') ? flowMoney(v, c) : (c === 'PHP' ? '₱' : c + ' ') + Number(v || 0).toFixed(2); }   // A421 — in its own currency
/** A407 — "Wed 26 Nov" from a yyyy-mm-dd day (the visit's own day, not a moment, so read in UTC). */
const _DA_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], _DA_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function _daDay(ymd) {
  const d = new Date(String(ymd || '') + 'T00:00:00Z');
  return isNaN(d) ? String(ymd || '') : _DA_DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + _DA_MON[d.getUTCMonth()];
}
/** A288 — how long a record has waited: "today", "1 d", "3 d"; empty when the date is unknown. */
function _daAge(iso) {
  const t = Date.parse(iso || '');
  if (isNaN(t)) return '';
  const days = Math.floor((Date.now() - t) / 86400000);
  if (days <= 0) return 'today';
  return days + ' d';
}

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('dirApprovals')) return;
  const btn = document.getElementById('dirApprRefresh');
  if (btn) btn.addEventListener('click', daLoad);
  setTimeout(daLoad, 400);   // let the payroll dashboard paint first
});

async function daLoad() {
  const c = document.getElementById('dirApprovals');
  if (!c) return;
  c.innerHTML = '<div class="da-empty">Loading…</div>';
  try {
    const [itn, pr, cm, vp] = await Promise.all([
      fetchFlow('getWeeklyItineraries').catch(() => ({ data: [] })),
      fetchFlow('getPaymentRequests').catch(() => ({ data: [] })),
      /* A209 — commissions are not open yet, so do not even ask. Returns the same empty shape the
         .catch would, which keeps everything downstream on one code path. */
      (_daCommLive() ? postFlow('getCommissionRequests', { status: 'Pending Director' }).catch(() => ({ data: [] }))
                     : Promise.resolve({ data: [] })),
      /* A407 — client visits replaced the weekly itinerary; the director approves them first, so the ones waiting on him
         belong in this queue too. The deciding happens on client-visits.html, where he can read each stop. */
      postFlow('getVisitPlans', {}).catch(() => ({ data: [] })),
    ]);

    // The director is the FIRST approver on an itinerary and the LAST on a payment request — hence
    // the two different pending statuses. Getting these the wrong way round would show a director
    // work that is not theirs yet.
    const itins = ((itn && itn.data) || []).filter(x => x.status === 'Pending Director');
    const prs = ((pr && pr.data) || []).filter(x => x.status === 'Pending Director');
    // A207 — the director is the FIRST approver on a commission too, same as an itinerary.
    const comms = _daCommLive() ? ((cm && cm.data) || []).filter(x => x.status === 'Pending Director') : [];
    const visits = ((vp && vp.success && vp.data) || []).filter(x => x.status === 'Pending Director');
    daItinByNo = {}; itins.forEach(x => { daItinByNo[String(x.itineraryNo)] = x; });
    daCommByNo = {}; comms.forEach(x => { daCommByNo[String(x.commNo)] = x; });

    const prLine = typeof flowPrWaitingLine === 'function' ? flowPrWaitingLine((pr && pr.data) || []) : '';   // A432 — 5.5
    if (!itins.length && !prs.length && !comms.length && !visits.length) {
      c.innerHTML = prLine + '<div class="da-empty">Nothing waiting on you.</div>';
      return;
    }

    const iRows = itins.map(x => `<tr>
      <td class="da-type"><span class="flow-badge b-pending">Itinerary</span></td>
      <td class="da-no">${_dae(x.itineraryNo)}</td>
      <td class="da-who">${_dae(x.user)}</td>
      <td class="da-amt da-n">${(x.items || []).length} visit${(x.items || []).length === 1 ? '' : 's'}<div class="da-sub">${_dae(x.weekStart)} to ${_dae(x.weekEnd)}</div></td>
      <td class="da-age">${_daAge(x.createdAt)}</td>
      <td class="da-act">
        <button class="link-btn" onclick="daViewItinerary('${_dae(x.itineraryNo)}')">View plan</button>
        <button class="link-btn" onclick="daApprove('approveWeeklyItinerary','${_dae(x.itineraryNo)}','itineraryNo')">Approve</button>
        <button class="link-btn del-btn" onclick="daReject('rejectWeeklyItinerary','${_dae(x.itineraryNo)}','itineraryNo')">Reject</button></td></tr>`).join('');

    /* A407 — one row per rep: how many visits, the companies, the days, and one way in. A single visit opens on its own
       detail (client-visits.html?visit=), several on the page's Waiting list, grouped by rep the same way. */
    const vByRep = {};
    visits.forEach(x => { const k = String(x.user || '').trim(); (vByRep[k] = vByRep[k] || []).push(x); });
    const vRows = Object.keys(vByRep).sort().map(rep => {
      const list = vByRep[rep].slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || '')));
      const n = list.length, first = list[0], last = list[n - 1];
      const cos = list.map(x => String(x.company || '').trim()).filter((c, i, all) => c && all.indexOf(c) === i);
      const days = first.date === last.date ? _daDay(first.date) : _daDay(first.date) + ' to ' + _daDay(last.date);
      const since = list.map(x => x.submittedAt || x.updatedAt || x.createdAt).filter(Boolean).sort()[0];
      const href = n === 1 ? 'client-visits.html?visit=' + encodeURIComponent(first.visitPlanNo) : 'client-visits.html';
      return `<tr>
      <td class="da-type"><span class="flow-badge b-pending">Client visit${n === 1 ? '' : 's'}</span></td>
      <td class="da-no">${n === 1 ? _dae(first.visitPlanNo) : n + ' visits'}</td>
      <td class="da-who">${_dae(rep)}</td>
      <td class="da-amt da-n">${_dae(cos.slice(0, 3).join(', '))}${cos.length > 3 ? ' and ' + (cos.length - 3) + ' more' : ''}<div class="da-sub">${_dae(days)}</div></td>
      <td class="da-age">${_daAge(since)}</td>
      <td class="da-act"><a class="link-btn" href="${_dae(href)}">Review</a></td></tr>`;
    }).join('');

    const pRows = prs.map(x => `<tr>
      <td class="da-type"><span class="flow-badge b-pending">Payment Req</span></td>
      <td class="da-no">${_dae(x.prNo)}</td>
      <td class="da-who">${_dae(x.payee || x.supplier)}</td>
      <td class="da-amt num">${_dam(x.amount, _daCur(x))}${_daCur(x) !== 'PHP' && Number(x.amountPHPEst) > 0 ? `<div class="da-sub">≈ ${_dam(x.amountPHPEst)} est.</div>` : ''}</td>
      <td class="da-age">${_daAge(x.acctApprovedAt || x.createdAt)}</td>
      <td class="da-act">
        <button class="link-btn" onclick="daApprove('approvePaymentRequest','${_dae(x.prNo)}','prNo')">Approve</button>
        <button class="link-btn del-btn" onclick="daReject('rejectPaymentRequest','${_dae(x.prNo)}','prNo')">Reject</button></td></tr>`).join('');

    /* A207 — the whole reason a rep can file "any time" is that the DIRECTOR judges whether the
       order is collected enough to pay on. So the coverage sentence is in the row itself, not
       hidden behind the View button, and View opens the individual payments being claimed. */
    const cRows = comms.map(x => `<tr>
      <td class="da-type"><span class="flow-badge b-pending">Commission</span></td>
      <td class="da-no">${_dae(x.commNo)}</td>
      <td class="da-who">${_dae(x.salesperson)}</td>
      <td class="da-amt num">${_dam(x.netPayable)} <span class="da-sub">on ${_dam(x.base)} collected</span>
        <div class="da-sub">${_dae(x.soNo)}, ${_dae(x.customer)}</div>
        <div class="da-note ${/OVER-COLLECTED/.test(x.coverageNote || '') ? 'bad' : (/PARTIAL/.test(x.coverageNote || '') ? 'warn' : '')}">${_dae(x.coverageNote)}</div></td>
      <td class="da-age">${_daAge(x.createdAt || x.submittedAt)}</td>
      <td class="da-act">
        <button class="link-btn" onclick="daViewCommission('${_dae(x.commNo)}')">View payments</button>
        <button class="link-btn" onclick="daApprove('approveCommissionRequest','${_dae(x.commNo)}','commNo')">Approve</button>
        <button class="link-btn del-btn" onclick="daReject('rejectCommissionRequest','${_dae(x.commNo)}','commNo')">Reject</button></td></tr>`).join('');

    c.innerHTML = prLine + `<div class="da-wrap"><table class="flow-table">
      <thead><tr><th>Type</th><th>No</th><th>Who</th><th>Detail</th><th>Waiting</th><th>Decide</th></tr></thead>
      <tbody>${iRows}${vRows}${pRows}${cRows}</tbody></table></div>`;
  } catch (e) {
    c.innerHTML = `<div class="da-error">${_dae(e.message)}</div>`;
  }
}

async function daApprove(action, no, key, extra) {
  try {
    const r = await postFlow(action, Object.assign({ [key]: no }, extra || {}));
    if (!r || !r.success) {
      /* A207 — a collection can be voided or corrected between submission and signature. The server
         refuses rather than approving a figure that has quietly gone stale; show what moved and let
         the director decide. */
      if (r && r.needsConfirm === 'evidenceChanged') {
        if ((await hxConfirm(r.message))) return daApprove(action, no, key, { confirmEvidenceChanged: true });
        return;
      }
      throw new Error((r && r.message) || 'Could not approve.');
    }
    daLoad();
    if (r.message) alert(r.message);
  } catch (e) { alert(e.message); }
}

/** The payments behind a commission claim. The director is being asked to sign for this cash, so it
 *  has to be readable before they do — the same principle as daViewItinerary below. */
function daViewCommission(no) {
  const x = daCommByNo[String(no)];
  if (!x) return;
  const lines = (x.items || []).map(i =>
    '  ' + i.collectionNo + '   ' + (typeof flowDate === 'function' ? flowDate(i.date) : i.date) +
    '   received ' + _dam(i.amount) + (i.ewt ? '   less tax ' + _dam(i.ewt) : '') +
    '   counts as ' + _dam(i.netCash) + (i.voidedAtClaim ? '   [VOIDED SINCE]' : ''));
  alert(
    x.commNo + ' — ' + x.salesperson + '\n' +
    x.soNo + '  ' + x.customer + (x.quotationNo ? '  (from quotation ' + x.quotationNo + ')' : '') + '\n' +
    '-'.repeat(56) + '\n' +
    'Payments claimed:\n' + lines.join('\n') + '\n\n' +
    'Order value            ' + _dam(x.soTotal) + '\n' +
    'Invoiced to date       ' + _dam(x.invoicedToDate) + '\n' +
    'Already claimed        ' + _dam(x.priorClaimed) + '\n' +
    '-'.repeat(56) + '\n' +
    // A210: the SOA ladder, so this reads the same as the sheet accounting computes from.
    (typeof flowCommissionLadder === 'function' ? flowCommissionLadder(x) : _dam(x.netPayable)) + '\n' +
    'Rate basis: ' + x.rateBasis + '\n\n' +
    x.coverageNote + '\n'
  );
}

async function daReject(action, no, key) {
  const reason = (await hxPrompt('Reason for sending ' + no + ' back (optional):'));
  if (reason === null) return;
  try {
    const r = await postFlow(action, { [key]: no, reason });
    if (!r || !r.success) throw new Error((r && r.message) || 'Could not reject.');
    daLoad();
  } catch (e) { alert(e.message); }
}

/** Read the week before signing it — the same principle as the A183 pricing review. */
function daViewItinerary(no) {
  const it = daItinByNo[String(no)];
  if (!it) return;
  const rows = (it.items || []).slice().sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) ||
    String(a.plannedTime || '').localeCompare(String(b.plannedTime || '')));
  const body = rows.length ? rows.map(r => `<tr>
      <td>${_dae(r.day || '')}<div style="font-size:0.7rem;color:#64748b;">${_dae(r.date || '')}</div></td>
      <td>${_dae((typeof iwTime12 === 'function' ? iwTime12(r.plannedTime) : r.plannedTime) || '—')}</td>
      <td><strong>${_dae(r.company || '—')}</strong><div style="font-size:0.72rem;color:#64748b;">${_dae(r.personToMeet || '')}</div></td>
      <td>${_dae(r.cityArea || '—')}</td>
      <td>${_dae(r.purpose || '')}</td>
      <td>${_dae(r.agenda || '')}</td>
      <td>${_dae(r.expectedOutcome || '')}</td></tr>`).join('')
    : '<tr><td colspan="7" style="text-align:center;padding:1rem;color:#64748b;">No planned visits.</td></tr>';

  const el = document.createElement('div');
  /* Matches its management twin (mfViewItinerary) rather than relying on an accident: this overlay
     worked only because it carried NO class and so matched no stylesheet rule. The moment it gains
     `.flow-modal-overlay` it must also carry `.open`, or flow.css:49-50 hides it — which is exactly
     how "View plan" became a dead button on the management side. */
  el.className = 'flow-modal-overlay open';
  el.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:3000;overflow-y:auto;padding:2rem 1rem;display:flex;align-items:flex-start;justify-content:center;';
  el.innerHTML = `<div class="flow-modal" style="max-width:1000px;margin:0 auto;background:#fff;border-radius:12px;padding:1.2rem 1.4rem;">
    <div style="display:flex;align-items:center;gap:0.6rem;margin-bottom:0.8rem;">
      <h3 style="margin:0;font-size:1rem;">${_dae(it.itineraryNo)} — ${_dae(it.user)}</h3>
      <span style="font-size:0.8rem;color:#64748b;">${_dae(it.weekStart)} – ${_dae(it.weekEnd)}</span>
      <button class="btn btn-sm btn-secondary" style="margin-left:auto;">Close</button>
    </div>
    ${it.objectives ? `<p style="margin:0 0 0.5rem;font-size:0.85rem;"><strong>Objectives:</strong> ${_dae(it.objectives)}</p>` : ''}
    ${it.notes ? `<p style="margin:0 0 0.6rem;font-size:0.85rem;color:#64748b;">${_dae(it.notes)}</p>` : ''}
    <p style="margin:0 0 0.7rem;font-size:0.78rem;color:#b45309;">You are the first approver — management reviews it after you.</p>
    <div style="overflow-x:auto;"><table class="flow-table"><thead><tr>
      <th>Day</th><th>Time</th><th>Company / who</th><th>City / area</th><th>Purpose</th><th>Agenda</th><th>Expected outcome</th>
    </tr></thead><tbody>${body}</tbody></table></div>
  </div>`;
  const close = () => el.remove();
  el.querySelector('button').addEventListener('click', close);
  el.addEventListener('click', ev => { if (ev.target === el) close(); });
  document.body.appendChild(el);
}
