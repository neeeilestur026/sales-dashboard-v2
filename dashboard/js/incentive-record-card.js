/* A417 — "Incentives to record": the director's incentives that are paid OUTSIDE payroll, waiting for
 * accounting to confirm them into Expenses.
 *
 * Neil, 29 Nov 2026: incentives no longer go through payroll from the 2nd cutoff of November 2026 —
 * "just inform the accounting dashboard they will confirm it and to be recorded, but once they confirmed it
 * it will be automatically there no need to fill it up again, but can be fully edited".
 *
 * ID-DRIVEN like my-payslip-card.js: it does nothing unless #incRecordCard is on the page (accounting and
 * admin homes). One read, Code.gs getIncentivesToRecord (accounting / admin / director). Record opens
 * flow-expenses.html?incentive=<ID>, where the Add Expense form arrives filled in. QUIET when the backend
 * does not know the action yet (an old Code.gs) or the role may not read it: the card simply stays hidden.
 * Hidden too when there is nothing to record — a card that only ever says "nothing" is noise on a home.
 *
 * Shown: every incentive not yet recorded, newest first; and an incentive VOIDED after it was recorded,
 * because its expense then has to be removed and accounting cannot delete (A399) — the row says who can. */
(function () {
  const CARD = 'incRecordCard';
  const esc = (v) => (typeof hxEsc === 'function' ? hxEsc(v) : String(v == null ? '' : v));
  const peso = (v) => '₱' + (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function cutLabel(period) {
    const m = /^(\d{4})-(\d{2})-([AB])$/.exec(String(period || ''));
    if (!m) return String(period || '');
    const mon = new Date(+m[1], +m[2] - 1, 1).toLocaleString('en-US', { month: 'long' });
    return (m[3] === 'A' ? '1st' : '2nd') + ' cutoff, ' + mon + ' ' + m[1];
  }

  function rowHtml(r) {
    const sub = [cutLabel(r.period), r.givenBy ? 'given by ' + r.givenBy : '', r.reason || ''].filter(Boolean).map(esc).join(' · ');
    return `<li class="ir-row">
        <div class="ir-main">
          <div class="ir-name">${esc(r.employee)} <span class="ir-type">${esc(r.category || 'Incentive')}</span></div>
          <div class="ir-sub">${sub}</div>
        </div>
        <div class="ir-amt">${peso(r.amount)}</div>
        <a class="btn btn-sm btn-primary ir-go" href="flow-expenses.html?incentive=${encodeURIComponent(r.incentiveId)}">Record</a>
      </li>`;
  }
  function voidHtml(r) {
    return `<li class="ir-row void">
        <div class="ir-main">
          <div class="ir-name">${esc(r.employee)} <span class="ir-type">${esc(r.category || 'Incentive')}</span></div>
          <div class="ir-sub">Voided after it was recorded — ${esc(r.expNo)} should be removed (the director or admin can).</div>
        </div>
        <div class="ir-amt">${peso(r.amount)}</div>
      </li>`;
  }

  async function load() {
    const el = document.getElementById(CARD);
    if (!el || typeof apiGetIncentivesToRecord !== 'function') return;
    let res = null;
    try { res = await apiGetIncentivesToRecord(); } catch (e) { return; }
    if (!res || res.success === false || !Array.isArray(res.data)) { el.style.display = 'none'; return; }
    const pending = res.data.filter(r => String(r.status || 'Active') !== 'Voided' && !r.expNo && (Number(r.amount) || 0) > 0);
    const undo = res.data.filter(r => String(r.status || '') === 'Voided' && r.expNo);
    if (!pending.length && !undo.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
    const total = pending.reduce((t, r) => t + (Number(r.amount) || 0), 0);
    /* A432 — 4.2: on the accounting home these are lines in "Needs you": who, the amount, and Record (the Expense form
       arrives filled in). Five at most, then one line for the rest. */
    if (el.dataset && el.dataset.line === '1') {
      const ico = (k) => (typeof _flowActionIconSvg === 'function' ? _flowActionIconSvg(k) : '');
      const line = (r) => `<a href="flow-expenses.html?incentive=${encodeURIComponent(r.incentiveId)}" class="fa-row" data-tone="warn"><span class="fa-ico" data-tone="warn">${ico('report')}</span>` +
        `<span class="fa-text">Incentive to record in Expenses: ${esc(r.employee)} (${esc(r.category || 'Incentive')}, ${esc(cutLabel(r.period))})</span><span class="fa-amt">${peso(r.amount)}</span><span class="fa-verb">Record</span></a>`;
      const rest = pending.slice(5);
      el.innerHTML = pending.slice(0, 5).map(line).join('') +
        (rest.length ? `<a href="flow-expenses.html?incentive=${encodeURIComponent(rest[0].incentiveId)}" class="fa-row" data-tone="warn"><span class="fa-ico" data-tone="warn">${ico('report')}</span>` +
          `<span class="fa-text">${rest.length} more incentive${rest.length === 1 ? '' : 's'} to record</span><span class="fa-amt">${peso(rest.reduce((t, r) => t + (Number(r.amount) || 0), 0))}</span><span class="fa-verb">Record</span></a>` : '') +
        undo.map(r => `<a href="flow-expenses.html" class="fa-row" data-tone="urgent"><span class="fa-ico" data-tone="urgent">${ico('urgent')}</span>` +
          `<span class="fa-text">${esc(r.employee)}'s incentive was voided after it was recorded: ${esc(r.expNo)} should be removed (the director or admin can)</span><span class="fa-amt">${peso(r.amount)}</span><span class="fa-verb">Open</span></a>`).join('');
      el.style.display = '';
      return;
    }
    el.innerHTML = `<div class="hx-head"><h2>Incentives to record</h2>
        <span class="hx-meta">Paid outside payroll${pending.length ? ` — ${pending.length} to put in Expenses, ${peso(total)}` : ''}</span></div>
      <ul class="ir-list">${pending.map(rowHtml).join('')}${undo.map(voidHtml).join('')}</ul>`;
    el.style.display = '';
  }

  window.incRecordCardLoad = load;
  const start = () => setTimeout(load, 450);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
