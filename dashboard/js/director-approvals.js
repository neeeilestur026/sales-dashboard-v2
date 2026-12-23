/* ═══════════════════════════════════════════════
   director-approvals.js — the director's one-by-one decisions (A190; since A444 the list itself is js/director-day.js).

   A commission is approved one by one, because the director checks the payments behind it (daViewCommission) before he
   signs for the cash; a weekly itinerary the same way; and anything sent back goes one by one, with a reason. Payments
   are approved together from the list (ddApproveMany).

   It shows and decides only what is genuinely the director's to act on right now — a record sitting at another tier's
   stage is somebody else's queue. After each decision ddReload() reads the list again.
   ═══════════════════════════════════════════════ */

const DA_SEEN = { comms: [], itins: [] };   // the rows on the screen, handed over by js/director-day.js when it draws
function _daRow(list, key, no) { return (list || []).filter(x => String(x[key]) === String(no))[0]; }
function _daAfter() { if (typeof ddReload === 'function') ddReload(); }
function _dae(s) { return hxEsc(s); }
function _dam(v, cur) { const c = String(cur || 'PHP').toUpperCase(); return (typeof flowMoney === 'function') ? flowMoney(v, c) : (c === 'PHP' ? '₱' : c + ' ') + Number(v || 0).toFixed(2); }   // A421 — in its own currency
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
    _daAfter();
    if (r.message) alert(r.message);
  } catch (e) { alert(e.message); }
}

/** The payments behind a commission claim. The director is being asked to sign for this cash, so it
 *  has to be readable before they do — the same principle as daViewItinerary below. */
function daViewCommission(no) {
  const x = _daRow(DA_SEEN.comms, 'commNo', no);
  if (!x) return;
  const day = v => (typeof flowDate === 'function' ? flowDate(v) : String(v || ''));
  const row = (a, b, cls) => '<div' + (cls ? ' class="' + cls + '"' : '') + '><dt>' + a + '</dt><dd>' + b + '</dd></div>';
  const paid = (x.items || []).map(i => '<li><span><b>' + _dae(i.collectionNo) + '</b><small>' + _dae(day(i.date)) + (i.voidedAtClaim ? ', <em>voided since</em>' : '') + '</small></span>' +
    '<span class="n">' + _dae(_dam(i.netCash)) + '<small>' + _dae(_dam(i.amount)) + ' received' + (i.ewt ? ', less ' + _dae(_dam(i.ewt)) + ' tax' : '') + '</small></span></li>').join('');
  /* A210: the SOA ladder (flowCommissionLadder), so this reads the same as the sheet accounting computes from */
  const ladder = typeof flowCommissionLadder === 'function' ? flowCommissionLadder(x) : 'NET PAYABLE  ' + _dam(x.netPayable);
  const steps = ladder.split('\n').map(l => { const m = /^(.*?)\s{2,}(.+)$/.exec(l.trim()); return m ? row(_dae(m[1] === 'NET PAYABLE' ? 'Net payable' : m[1]), _dae(m[2]), m[1] === 'NET PAYABLE' ? 'sum' : '') : '<p>' + _dae(l) + '</p>'; }).join('');
  _daDialog(_dae(x.salesperson) + ', ' + _dae(x.commNo), _dae(x.soNo) + ' ' + _dae(x.customer) + (x.quotationNo ? ', from quotation ' + _dae(x.quotationNo) : ''),
    '<h4>Payments claimed</h4><ul class="da-paid">' + (paid || '<li>None listed.</li>') + '</ul>' +
    '<h4>The order</h4><dl class="da-facts">' + row('Order value', _dae(_dam(x.soTotal))) + row('Invoiced to date', _dae(_dam(x.invoicedToDate))) + row('Already claimed', _dae(_dam(x.priorClaimed))) + '</dl>' +
    '<h4>The commission</h4><dl class="da-facts">' + steps + '</dl><p class="da-note">' + _dae([x.rateBasis && 'Rate: ' + x.rateBasis, x.coverageNote].filter(Boolean).join('. ')) + '</p>');
}

/** A444 — one window to read before deciding (html is already escaped by the caller). It was a notice that cut the list off. */
function _daDialog(title, sub, html) {
  const el = document.createElement('div'), back = document.activeElement;
  el.className = 'dh-overlay open'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title.replace(/&[a-z#0-9]+;/g, ' '));
  el.innerHTML = '<div class="dh-modal da-dialog" tabindex="-1"><h3>' + title + '</h3><p class="da-sub">' + sub + '</p>' + html + '<div class="modal-actions"><button type="button" class="dh-btn primary">Done</button></div></div>';
  const close = () => { el.remove(); if (back && back.focus) back.focus(); };
  el.querySelector('button').addEventListener('click', close);
  el.addEventListener('click', ev => { if (ev.target === el) close(); });
  el.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } if (ev.key === 'Tab') { ev.preventDefault(); el.querySelector('button').focus(); } });
  document.body.appendChild(el);
  el.querySelector('button').focus();
}

async function daReject(action, no, key) {
  const reason = (await hxPrompt('Reason for sending ' + no + ' back (optional):'));
  if (reason === null) return;
  try {
    const r = await postFlow(action, { [key]: no, reason });
    if (!r || !r.success) throw new Error((r && r.message) || 'Could not reject.');
    _daAfter();
  } catch (e) { alert(e.message); }
}

/** Read the week before signing it — the same principle as the A183 pricing review. */
function daViewItinerary(no) {
  const it = _daRow(DA_SEEN.itins, 'itineraryNo', no);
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
