/* flow-receiving-o2c.js — A427 · receiving in one save (FlowAPI 206).

   A428: loaded with the page (flow-receiving.html). It was fetched once the backend said 206, so a Receive pressed
   before that read came back got the old pop-ups. The save still asks for the checklist only on 206 or later
   (rcO2cReady), so an older backend keeps the page exactly as it was.
   It uses the page's own state (rcCurrent, rcO2c) and helpers (flowEsc, flowNum, flowMsg).

   E1. ONE CHECKLIST. The save is sent with `collect`, and the server answers every question it has at once (asks):
       missing documents, an order already received, part paid / unpaid, which shipment, a recorded reason. They are
       shown together in one window, each answered in place, and a single "Receive" sends everything back. Before,
       each was its own pop-up and its own 15–40 s round trip. The item picker (which stock row) stays its own window:
       it is a search, not a yes/no.
   E2. DELIVERED THE SAME DAY. On a new-way order, a switch under the date records the delivery to the client in the
       same save (delivery receipt no., blank = numbered, and who received it). The signed receipt is still attached
       to the delivery before invoicing. */

/** FlowAPI 206 or later (the version read is shared with the rest of the page, so this is one read at most). */
function rcO2cReady() { return typeof flowVersionAtLeast === 'function' ? flowVersionAtLeast(206).catch(() => false) : Promise.resolve(false); }

/** Injected once, on the A344 tokens. The switch answers on press; motion is a 200 ms ease-out, none when reduced. */
function rcO2cStyle() {
  if (document.getElementById('rcO2cStyle')) return;
  const st = document.createElement('style'); st.id = 'rcO2cStyle';
  st.textContent =
    '.rc-same{grid-column:1/-1;display:grid;gap:.5rem;padding:.65rem .8rem;border:1px solid var(--hx-hair-2);border-radius:var(--hx-r-md,10px)}' +
    '.rc-sw{display:flex;align-items:center;gap:.75rem;width:100%;background:none;border:0;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}' +
    '.rc-sw b{font-weight:600;font-size:14px}.rc-sw small{display:block;font-size:12px;color:var(--hx-ink-3);font-weight:400}' +
    '.rc-sw .t{position:relative;flex:none;width:44px;height:26px;border-radius:13px;background:var(--hx-hair-2);transition:background-color 200ms ease-out;margin-left:auto}' +
    '.rc-sw .t::after{content:"";position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 200ms ease-out}' +
    '.rc-sw[aria-checked="true"] .t{background:var(--hx-ok)}.rc-sw[aria-checked="true"] .t::after{transform:translateX(18px)}' +
    '.rc-sw:active .t::after{width:26px}.rc-sw[aria-checked="true"]:active .t::after{transform:translateX(14px)}' +
    '.rc-sw:focus-visible{outline:2px solid var(--hx-navy-line);outline-offset:4px;border-radius:8px}' +
    '.rc-same-f{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:.5rem .75rem}' +
    '.rc-same[hidden],.rc-same-f[hidden]{display:none}' +   /* display:grid would beat the hidden attribute (the A416 trap) */
    '.rc-opt{font-weight:400;color:var(--hx-ink-3)}.rc-same-f input[type=file]{font:inherit;font-size:13px;max-width:100%}' +   /* A428 */
    '.rc-ck{display:grid;gap:10px;margin:.6rem 0 .2rem;max-height:min(60vh,520px);overflow:auto}' +
    '.rc-ck-item{border:1px solid var(--hx-hair-2);border-radius:var(--hx-r-md,10px);padding:.65rem .75rem}' +
    '.rc-ck-item>b{display:block;font-size:13.5px;margin-bottom:.2rem}.rc-ck-item p{margin:0 0 .45rem;font-size:12.5px;color:var(--hx-ink-2,var(--hx-ink-3))}' +
    '.rc-ck-item label{display:flex;gap:.55rem;align-items:flex-start;font-weight:400;font-size:13.5px;margin:.25rem 0;cursor:pointer}' +
    '.rc-ck-item label input{width:auto;margin-top:.2rem}.rc-ck-item textarea{width:100%;min-height:64px;resize:vertical;font:inherit}' +
    '.rc-ck-item.todo{border-color:var(--hx-navy-line)}.rc-ck-item small{display:block;font-size:11.5px;color:var(--hx-ink-3)}' +
    '@media (prefers-reduced-motion: reduce){.rc-sw .t,.rc-sw .t::after{transition:none}}';
  document.head.appendChild(st);
}

/* ── E2 · delivered to the client the same day ─────────────────────────────────────────────────── */

/** Show the switch for a new-way order's PO (getPurchaseOrders says orderWay); hide and clear it otherwise. */
function rcSameDayShow(p) {
  let box = document.getElementById('rcSameBlock');
  const on = !!(rcO2c && p && p.orderWay === 'new');
  if (!box && !on) return;
  if (!box) {
    rcO2cStyle();
    box = document.createElement('div'); box.id = 'rcSameBlock'; box.className = 'rc-same';
    box.innerHTML = `<button type="button" class="rc-sw" id="rcSameDay" role="switch" aria-checked="false" onclick="rcSameDayToggle()">
        <span><b>Delivered to the client the same day</b><small>Records the delivery with this receiving, in one save.</small></span><span class="t" aria-hidden="true"></span></button>
      <div class="rc-same-f" id="rcSameFields" hidden>
        <div><label for="rcSameDr">Delivery receipt no.</label><input type="text" id="rcSameDr" maxlength="40" placeholder="Blank = numbered for you"></div>
        <div><label for="rcSameBy">Received by</label><input type="text" id="rcSameBy" maxlength="120" placeholder="Name at the client's site" list="rcSameByList" autocomplete="off"><datalist id="rcSameByList"></datalist></div>
        <div><label for="rcSameFile">Signed receipt <span class="rc-opt">(optional)</span></label><input type="file" id="rcSameFile" accept="application/pdf,image/*"></div>
      </div>`;
    const date = document.getElementById('date'), cell = date && typeof date.closest === 'function' ? date.closest('div') : null;
    if (cell && cell.parentNode) cell.parentNode.insertBefore(box, cell.nextSibling);
  }
  box.hidden = !on;
  rcSameDaySet(false);
  if (on && p.soNo) rcSameDayReceivers(String(p.soNo));
}
/** A428 — who usually signs for this client (FlowAPI 207 sends it with the order's deliveries): offered, never forced. */
async function rcSameDayReceivers(soNo) {
  const list = document.getElementById('rcSameByList');
  if (!list) return;
  list.innerHTML = '';
  let r = null;
  try { r = await fetchFlow('getDeliveries', { soNo }); } catch (e) { return; }
  if (!rcCurrent || String(rcCurrent.soNo || '') !== soNo) return;   // another PO was picked meanwhile
  list.innerHTML = ((r && r.receivers) || []).map(n => `<option value="${flowEsc(n)}"></option>`).join('');
}
/** A428 — the signed receipt picked with the same-day delivery, if any (it goes up once the save has its DR No). */
function rcSameDayFile() {
  const box = document.getElementById('rcSameBlock'), sw = document.getElementById('rcSameDay'), f = document.getElementById('rcSameFile');
  if (!box || box.hidden || !sw || sw.getAttribute('aria-checked') !== 'true' || !f || !f.files || !f.files.length) return null;
  return f.files[0];
}
function rcSameDaySet(v) {
  const sw = document.getElementById('rcSameDay'), f = document.getElementById('rcSameFields');
  if (!sw) return;
  sw.setAttribute('aria-checked', v ? 'true' : 'false');
  if (f) f.hidden = !v;
  if (!v) ['rcSameDr', 'rcSameBy', 'rcSameFile'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
}
function rcSameDayToggle() {
  const sw = document.getElementById('rcSameDay');
  rcSameDaySet(sw && sw.getAttribute('aria-checked') !== 'true');
  if (sw && sw.getAttribute('aria-checked') === 'true') { const by = document.getElementById('rcSameBy'); if (by) by.focus({ preventScroll: true }); }
}
/** What the save sends for it: nothing while the switch is off or hidden. */
function rcSameDayPayload() {
  const box = document.getElementById('rcSameBlock'), sw = document.getElementById('rcSameDay');
  if (!box || box.hidden || !sw || sw.getAttribute('aria-checked') !== 'true') return {};
  return { deliverSameDay: true, deliveryDrNo: document.getElementById('rcSameDr').value.trim(),
           deliveryReceivedBy: document.getElementById('rcSameBy').value.trim() };
}

/* ── E1 · one checklist ────────────────────────────────────────────────────────────────────────── */

const RC_REASON_MIN = 10;
/** Every ask in one window. Resolves the answers to send ({ confirmNoDocs, additional, … }), { attach: [docs] } when
 *  the documents are to be attached first, or null for Go back. `prev` keeps what was answered in an earlier round. */
function rcChecklist(asks, prev) {
  rcO2cStyle();
  const esc = flowEsc, was = prev || {};
  return new Promise(resolve => {
    const before = document.activeElement;
    const item = (a, i) => {
      // A428 — the documents are named once, in the list under the title (the sentence named them a second time)
      const head = (t, quiet) => `<div class="rc-ck-item todo" data-k="${esc(a.kind)}"><b>${esc(t)}</b>${quiet ? '' : `<p>${esc(a.message || '')}</p>`}`;
      if (a.kind === 'docs') return head((a.docs || []).length === 1 ? 'A document is missing' : (a.docs || []).length + ' documents are missing', true) +
        `<small>${(a.docs || []).map(esc).join(' · ')}</small>
         <label><input type="radio" name="rcck-docs" value="attach"> Attach ${(a.docs || []).length === 1 ? 'it' : 'them'} now (nothing is received yet)</label>
         <label><input type="radio" name="rcck-docs" value="without"${was.confirmNoDocs ? ' checked' : ''}> Receive without ${(a.docs || []).length === 1 ? 'it' : 'them'}</label></div>`;
      if (a.kind === 'alreadyReceived') return head('Already received') +
        `<label><input type="checkbox" id="rcck-again"${was.additional ? ' checked' : ''}> This is another delivery of the same PO</label></div>`;
      if (a.kind === 'partialPay') return head('Only part of this order is paid') +
        `<label><input type="checkbox" id="rcck-part"${was.confirmPartialPay ? ' checked' : ''}> Receive at the reduced cost</label></div>`;
      if (a.kind === 'unpaid') return head('No payment recorded yet') +
        `<label><input type="checkbox" id="rcck-unpaid"${was.confirmUnpaid ? ' checked' : ''}> Receive at ₱0 cost</label></div>`;
      if (a.kind === 'shipment') return head('Which shipment did these goods come on?').replace(`<p>${esc(a.message || '')}</p>`, '') +
        (a.choose || []).map(s => `<label><input type="radio" name="rcck-ship" value="${esc(s.shipmentId)}"${was.shipmentId === s.shipmentId ? ' checked' : ''}>
          <span><b style="font-size:13.5px;">${esc(s.shipmentId)}</b><small>${esc([s.poNo ? (/^PO/i.test(s.poNo) ? s.poNo : 'PO ' + s.poNo) : '', s.eta ? 'ETA ' + flowDate(s.eta) : '', s.awb ? 'AWB ' + s.awb : ''].filter(Boolean).join(' · '))}</small></span></label>`).join('') + '</div>';
      if (a.kind === 'reason') return `<div class="rc-ck-item todo" data-k="reason"><b>A reason is needed</b>` +
        (a.problems || []).map(p => `<p>${esc(p.message || '')}</p>`).join('') +
        `<label for="rcck-reason" style="display:block;margin:.1rem 0 .25rem;">Your reason (at least ${RC_REASON_MIN} characters; recorded with your name)</label>
         <textarea id="rcck-reason" maxlength="300">${esc(was.overrideReason || '')}</textarea></div>`;
      return head(a.kind) + '</div>';
    };
    const ov = document.createElement('div');
    ov.className = 'flow-modal-overlay open rc-choice';
    ov.innerHTML = `<div class="flow-modal" role="dialog" aria-modal="true" aria-labelledby="rcCkTitle" style="width:min(560px,100%);">
        <h3 id="rcCkTitle">Before ${esc(rcCurrent ? rcCurrent.poNo : 'this PO')} is received</h3>
        <div class="sub">${asks.length === 1 ? 'One thing to answer.' : asks.length + ' things to answer.'} Nothing is saved until you press Receive.</div>
        <div class="rc-ck">${asks.map(item).join('')}</div>
        <div class="flow-modal-foot"><button type="button" class="btn btn-secondary rc-close" data-a="back">Go back</button>
          <button type="button" class="btn btn-primary primary" data-a="go" disabled>Receive</button></div></div>`;
    const go = ov.querySelector('[data-a="go"]');
    const read = () => {
      const v = {}, q = s => ov.querySelector(s);
      const docs = q('input[name="rcck-docs"]:checked');
      if (asks.some(a => a.kind === 'docs')) { if (docs && docs.value === 'without') v.confirmNoDocs = true; if (docs && docs.value === 'attach') v.attach = true; }
      if (q('#rcck-again') && q('#rcck-again').checked) v.additional = true;
      if (q('#rcck-part') && q('#rcck-part').checked) v.confirmPartialPay = true;
      if (q('#rcck-unpaid') && q('#rcck-unpaid').checked) v.confirmUnpaid = true;
      const sh = q('input[name="rcck-ship"]:checked'); if (sh) v.shipmentId = sh.value;
      const r = q('#rcck-reason'); if (r && r.value.trim()) v.overrideReason = r.value.trim();
      return v;
    };
    const answered = (a, v) => a.kind === 'docs' ? !!(v.confirmNoDocs || v.attach) : a.kind === 'alreadyReceived' ? !!v.additional
      : a.kind === 'partialPay' ? !!v.confirmPartialPay : a.kind === 'unpaid' ? !!v.confirmUnpaid : a.kind === 'shipment' ? !!v.shipmentId
      : a.kind === 'reason' ? String(v.overrideReason || '').length >= RC_REASON_MIN : true;
    const refresh = () => {
      const v = read();
      asks.forEach((a, i) => { const el = ov.querySelectorAll('.rc-ck-item')[i]; if (el) el.classList.toggle('todo', !answered(a, v)); });
      go.textContent = v.attach ? 'Attach the documents' : 'Receive';
      go.disabled = !v.attach && !asks.every(a => answered(a, v));
    };
    let settled = false;
    const done = (val) => {
      if (settled) return; settled = true;
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      if (before && before.focus) { try { before.focus(); } catch (e) { /* gone */ } }
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    ov.addEventListener('input', refresh); ov.addEventListener('change', refresh);
    ov.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-a]');
      if (b && b.dataset.a === 'back') done(null);
      else if (b && b.dataset.a === 'go' && !go.disabled) {
        const v = read();
        if (v.attach) done({ attach: (asks.find(a => a.kind === 'docs') || {}).docs || [] });
        else { delete v.attach; done(v); }
      } else if (e.target === ov) done(null);
    });
    document.body.appendChild(ov);
    document.addEventListener('keydown', onKey, true);
    refresh();
    const first = ov.querySelector('.rc-ck-item input, .rc-ck-item textarea');
    if (first) first.focus({ preventScroll: true });
  });
}
