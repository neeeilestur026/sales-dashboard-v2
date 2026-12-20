/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   order-recording.js — A426. The director's page for the new way of recording orders.

   Four parts, one at a time:
     The switch  — FlowSettings o2c (and the month lock and the due-date rule, which need it). Off by
                   default; off means every page works exactly as before. Only the director switches.
     Months      — which months are open or closed (getPeriodLocks); the director closes one now or
                   reopens one for 7 days, with a reason.
     Due dates   — previewDueDates: how each open receivable's due date and days late would move if it
                   counted from the day the client received the invoice. A preview; nothing is written.
     Clean-ups   — old records corrected the way the brief asks: preview → tick → reason → apply, every
                   change kept before/after, and Undo. Plus the duplicated receivables, through the A334
                   retire tool (its own dry run first).

   Everyone who keeps the books can look (requireOversight); the server refuses a change from anyone
   but the director, so the page only hides what would be refused.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */

let orS = null, orIsDir = false, orTab = 'switch', orKind = 'zeroCostReceivings';
let orSettings = {}, orPreview = null, orPicked = {};
const orE = (v) => flowEsc(v == null ? '' : v);
const orM = (v) => flowMoney(Number(v) || 0, 'PHP');
const OR_TABS = ['switch', 'months', 'due', 'clean'];
const OR_KINDS = [
  ['zeroCostReceivings', '₱0 receivings'], ['blankDueDates', 'Missing due dates'], ['dueDates', 'Due dates by the rule'],
  ['testRecords', 'Test records'], ['duplicates', 'Duplicated receivables'], ['stock', 'Stock on hand']
];

document.addEventListener('DOMContentLoaded', async () => {
  orS = requireOversight();
  if (!orS) return;
  orIsDir = String(orS.role || '').toLowerCase() === 'director';
  renderNavbar('flow-order-recording');
  document.querySelectorAll('.or-seg [data-tab]').forEach(b => b.addEventListener('click', () => orShow(b.dataset.tab)));
  document.querySelector('.or-seg').addEventListener('keydown', orSegKeys);
  document.getElementById('orRefresh').addEventListener('click', () => orShow(orTab, true));
  const want = (location.hash || '').slice(1);
  await orShow(OR_TABS.indexOf(want) >= 0 ? want : 'switch');
});

/* ── the segmented control: arrows move between parts, like a native one ────────────────────────── */
function orSegKeys(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const i = OR_TABS.indexOf(orTab), j = (i + (e.key === 'ArrowRight' ? 1 : OR_TABS.length - 1)) % OR_TABS.length;
  e.preventDefault();
  orShow(OR_TABS[j]).then(() => { const b = document.getElementById('orTab-' + OR_TABS[j]); if (b) b.focus(); });
}

async function orShow(tab, fresh) {
  orTab = tab;
  if (history.replaceState) history.replaceState(null, '', '#' + tab);
  OR_TABS.forEach(t => {
    const b = document.getElementById('orTab-' + t);
    b.setAttribute('aria-selected', t === tab ? 'true' : 'false');
    b.classList.toggle('active', t === tab);
    b.tabIndex = t === tab ? 0 : -1;
  });
  document.getElementById('orPane').setAttribute('aria-labelledby', 'orTab-' + tab);
  orMsg('');
  const pane = document.getElementById('orPane');
  pane.innerHTML = '<div class="dr-empty">Loading…</div>';
  let live = false;
  try { live = await flowVersionAtLeast(205); } catch (e) { live = false; }
  if (!live) {
    pane.innerHTML = '<div class="mc-banner">This page needs FlowAPI 205. Paste FlowAPI.gs into Apps Script, deploy it, then reload.</div>';
    document.getElementById('orMeta').textContent = '';
    return;
  }
  try {
    await orLoadSettings(fresh);
    if (tab === 'switch') orSwitchPane();
    else if (tab === 'months') await orMonthsPane();
    else if (tab === 'due') await orDuePane();
    else await orCleanPane(fresh);
  } catch (e) {
    pane.innerHTML = `<div class="mc-banner bad">${orE(e.message || e)}</div>`;
  }
}

function orMsg(text, ok) {
  const el = document.getElementById('orMsg');
  if (!text) { el.hidden = true; el.style.display = 'none'; el.textContent = ''; return; }
  el.hidden = false;
  flowMsg('orMsg', text, ok);
}

/* ── settings ────────────────────────────────────────────────────────────────────────────────────── */
async function orLoadSettings(fresh) {
  const r = await fetchFlow('getFlowSettings', {}, { fresh: !!fresh });
  orSettings = (r && r.data) || {};
  const on = orOn('o2c');
  document.getElementById('orMeta').textContent = on
    ? `Switched on · orders from ${orDay(orStart())} are recorded the new way`
    : 'Switched off · every order is recorded as before';
}
function orOn(k) { return String(orSettings[k] == null ? '' : orSettings[k]).trim().toLowerCase() === 'on'; }
function orStart() { const s = String(orSettings.o2cStart || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '2027-01-01'; }
function orLockFrom() { const s = String(orSettings.o2cLockFrom || '').slice(0, 7); return /^\d{4}-\d{2}$/.test(s) ? s : '2027-01'; }
function orCloseDay() { const n = Math.round(Number(orSettings.o2cCloseDay)); return n >= 1 && n <= 28 ? n : 10; }
function orMonthName(ym) { return new Date(ym + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }); }
function orDay(d) { return d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }

const OR_SWITCHES = [
  { key: 'o2c', title: 'Record new orders the new way',
    on: () => `Orders dated or typed in on or after ${orDay(orStart())} are recorded the new way: each delivery has its own receipt and invoice, the cost comes from the order's receivings and payments, and the statuses work themselves out. Older orders stay as they are, including the ones still open across the change. The director can move one order by hand.`,
    off: () => `Off: every page works as it does today. Switching on changes nothing about the orders already recorded.` },
  { key: 'o2cMonthLock', needs: 'o2c', title: 'Close each month by itself',
    on: () => `From ${orMonthName(orLockFrom())}, a month closes on the ${orCloseDay()}th of the next month. Nothing dated in a closed month can be saved. Only the director reopens one, for 7 days.`,
    off: () => `Off: months stay open, as today.` },
  { key: 'o2cDueDate', needs: 'o2c', title: 'Count the due date from the day the client received the invoice',
    on: () => `New invoices: due = the day the client received it + the client's terms (the invoice date until that day is entered). Existing receivables move only through the clean-up "Due dates by the rule".`,
    off: () => `Off: the due date counts from the invoice date, as today.` }
];

function orSwitchPane() {
  const rows = OR_SWITCHES.map(s => {
    const on = orOn(s.key), blocked = s.needs && !orOn(s.needs);
    const btn = orIsDir
      ? `<button type="button" class="btn btn-sm ${on ? 'btn-secondary' : 'btn-primary primary'}" data-switch="${s.key}" ${blocked && !on ? 'disabled title="Switch on the new way first"' : ''}>${on ? 'Switch off' : 'Switch on'}</button>`
      : '';
    return `<li class="or-switch${on ? ' is-on' : ''}">
      <div class="or-switch-text"><div class="or-switch-title"><span class="or-dot" aria-hidden="true"></span>${orE(s.title)}<span class="or-state">${on ? 'On' : 'Off'}</span></div>
        <p>${orE(on ? s.on() : s.off())}</p></div>${btn}</li>`;
  }).join('');
  const dates = `<div class="or-dates">
      <label>New way from <input type="date" id="orStart" value="${orE(orStart())}" ${orIsDir ? '' : 'disabled'}></label>
      <label>Month lock from <input type="month" id="orLockFrom" value="${orE(orLockFrom())}" ${orIsDir ? '' : 'disabled'}></label>
      <label>Closes on day <input type="number" id="orCloseDay" min="1" max="28" value="${orCloseDay()}" ${orIsDir ? '' : 'disabled'}></label>
      ${orIsDir ? '<button type="button" class="btn btn-sm btn-secondary" id="orSaveDates">Save dates</button>' : ''}
    </div>`;
  document.getElementById('orPane').innerHTML = `
    ${orIsDir ? '' : '<p class="or-note">Only the director switches these. You can read what each one does.</p>'}
    <ul class="or-switches">${rows}</ul>${dates}
    <p class="or-note">Switching back off is the way back: the records made the new way stay, and every page goes back to how it works today.</p>
    ${orIsDir && orOn('o2c') ? `<h2 class="or-h2">One order</h2>
    <p class="or-note">Open an order's sheet to see where each line is, its cost and its deliveries, or move it between the ways. An order moves to the new way only before its first invoice, so its cost is never counted twice. Back to the old way always works.</p>
    <div class="or-dates or-find">
      <label class="or-find-box">Find an order <input id="orMoveSo" type="search" autocomplete="off" placeholder="Order number or client"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="orFindList"></label>
      <label class="or-chk"><input type="checkbox" id="orCanMove"> Can still move to the new way</label>
      <label>Move to <select id="orMoveWay"><option value="new">The new way</option><option value="legacy">The old way</option></select></label>
      <button type="button" class="btn btn-sm btn-secondary" id="orSheetGo">Order sheet</button>
      <button type="button" class="btn btn-sm btn-primary primary" id="orMoveGo">Move</button>
    </div>
    <ul class="or-find-list" id="orFindList" role="listbox" aria-label="Orders" hidden></ul>
    <p class="or-quiet" id="orMoveNow" aria-live="polite"></p>
    <div class="or-sheet" id="orSheetHost" hidden><h3 class="or-sheet-title" id="soItemsTitle"></h3><div class="sub" id="soItemsSub"></div><div id="soItemsBody"></div></div>` : ''}`;
  document.querySelectorAll('[data-switch]').forEach(b => b.addEventListener('click', () => orFlip(b.dataset.switch)));
  const sd = document.getElementById('orSaveDates');
  if (sd) sd.addEventListener('click', orSaveDates);
  if (document.getElementById('orMoveGo')) orMoveInit();
}

/* A426 — the director moves one order between the ways (setOrderMode). The sales order pages are not the
   director's, so the control lives here. */
let orSOs = [];
async function orMoveInit() {
  const r = await fetchFlow('getSalesOrders', {}).catch(() => null);
  orSOs = (r && r.data) || [];
  const inp = document.getElementById('orMoveSo'), way = document.getElementById('orMoveWay');
  /* A430 (round 5 test) — the order is found, not typed: by part of its number or the client's name. "Can still move
     to the new way" lists the old-way orders with no invoice yet (the open December orders the director moves). */
  inp.addEventListener('input', () => { orFindRender(); orPickedSay(); });
  inp.addEventListener('focus', orFindRender);
  inp.addEventListener('keydown', orFindKey);
  inp.addEventListener('blur', () => setTimeout(() => orFindShow(false), 150));
  document.getElementById('orCanMove').addEventListener('change', () => { orFindRender(true); inp.focus(); });
  document.getElementById('orMoveGo').addEventListener('click', orMove);
  document.getElementById('orSheetGo').addEventListener('click', () => orOpenSheet(inp.value.trim()));
  void way;
  /* A428 — order-recording.html?so=… (the director's Sales orders list links here): that order's sheet, opened */
  const want = new URLSearchParams(location.search).get('so');
  if (want && !orSheetAsked) { orSheetAsked = true; inp.value = want; orPickedSay(); orOpenSheet(want); }
}

/* ── A430 · find an order ─────────────────────────────────────────────────────────────────────────── */
let orFindHits = [], orFindAt = -1;
const orWayWord = s => s.orderWay === 'new' ? 'new way' : 'old way';
function orFindShow(on) {
  const list = document.getElementById('orFindList'), inp = document.getElementById('orMoveSo');
  if (!list || !inp) return;
  list.hidden = !on; inp.setAttribute('aria-expanded', on ? 'true' : 'false');
}
/** The orders that fit what is typed (number or client), the movable ones only when the box is ticked; 8 at most. */
function orFindRender(force) {
  const inp = document.getElementById('orMoveSo'), list = document.getElementById('orFindList');
  if (!inp || !list) return;
  const q = inp.value.trim().toLowerCase(), movable = document.getElementById('orCanMove').checked;
  if (!q && !movable && !force) { orFindShow(false); return; }
  const fits = orSOs.filter(s => (!movable || (s.orderWay !== 'new' && !s.hasInvoice)) &&
    (!q || String(s.soNo).toLowerCase().includes(q) || String(s.customer || '').toLowerCase().includes(q)));
  fits.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  orFindHits = fits.slice(0, 8); orFindAt = -1;
  list.innerHTML = orFindHits.length ? orFindHits.map((s, i) => `<li role="option" id="orHit${i}" data-i="${i}" aria-selected="false">
      <b>${orE(s.soNo)}</b><span>${orE(s.customer || '')}</span><small>${orWayWord(s)}${s.hasInvoice ? ' · invoiced' : ''} · ${orE(s.status || '')}${s.date ? ' · ' + orE(orDay(s.date)) : ''}</small></li>`).join('') +
      (fits.length > 8 ? `<li class="or-find-more" aria-disabled="true">${fits.length - 8} more: type more of the number or the client</li>` : '')
    : `<li class="or-find-more" aria-disabled="true">${movable ? 'No old-way order without an invoice fits.' : 'No order fits.'}</li>`;
  list.querySelectorAll('[data-i]').forEach(li => li.addEventListener('mousedown', e => { e.preventDefault(); orFindPick(+li.dataset.i); }));
  orFindShow(true);
}
function orFindKey(e) {
  const n = orFindHits.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!n) return;
    e.preventDefault();
    if (document.getElementById('orFindList').hidden) orFindRender(true);
    orFindAt = (orFindAt + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    document.querySelectorAll('#orFindList [data-i]').forEach((li, i) => li.setAttribute('aria-selected', i === orFindAt ? 'true' : 'false'));
    e.target.setAttribute('aria-activedescendant', 'orHit' + orFindAt);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (orFindAt >= 0) orFindPick(orFindAt);
    else { orFindShow(false); orOpenSheet(e.target.value.trim()); }
  } else if (e.key === 'Escape') orFindShow(false);
}
function orFindPick(i) {
  const s = orFindHits[i], inp = document.getElementById('orMoveSo');
  if (!s || !inp) return;
  inp.value = s.soNo; inp.removeAttribute('aria-activedescendant');
  orFindShow(false);
  orPickedSay();
  orOpenSheet(s.soNo);
}
/** Under the box: the picked order's way, and which way Move takes it. */
function orPickedSay(text, ok) {
  const inp = document.getElementById('orMoveSo'), now = document.getElementById('orMoveNow'), way = document.getElementById('orMoveWay');
  if (!inp || !now) return;
  const so = orSOs.find(x => String(x.soNo) === inp.value.trim());
  if (so && way) way.value = so.orderWay === 'new' ? 'legacy' : 'new';
  now.classList.toggle('or-ok', !!ok);
  now.textContent = text || (so ? `${so.soNo} (${so.customer || ''}) is recorded the ${so.orderWay === 'new' ? 'new' : 'old'} way${so.hasInvoice ? ' and already has an invoice' : ''}.` : '');
}

/* A428 — the order sheet, for the director to read (the Sales Orders page, where it lives, is not the director's).
   Read only: nothing is recorded from here, bar the move between the ways, which is the director's alone. */
let orSheetAsked = false;
async function orOpenSheet(soNo, stay) {   // A430 — stay: drawn again in place (after a move), no scroll
  const host = document.getElementById('orSheetHost');
  if (!host) return;
  const so = orSOs.find(x => String(x.soNo) === String(soNo));
  if (!soNo) { orPickedSay('Find a sales order first: type part of its number or the client.'); return; }
  if (!so) { host.hidden = true; orPickedSay(soNo + ' is not in the order records.'); return; }
  orMsg('');
  try { await loadLib('js/flow-docs.js'); await loadLib('js/flow-o2c-orders.js'); }
  catch (e) { orMsg('The order sheet could not load. Refresh and try again.', false); return; }
  O2C.readOnly = true;
  O2C.onMoved = async (no) => {
    const r = await fetchFlow('getSalesOrders', {}, { fresh: true }).catch(() => null);
    if (r && r.data) orSOs = r.data;
    orPickedSay();
    await orOpenSheet(no, true);
  };
  /* A432 (review 4.8.4) — after a move the sheet is drawn again in place: it keeps its height while it reads, so
     the page does not jump up and the director stays where they were. */
  const y = window.scrollY || 0;
  host.style.minHeight = stay && !host.hidden ? host.offsetHeight + 'px' : '';
  host.hidden = false;
  document.getElementById('soItemsTitle').textContent = so.soNo;
  document.getElementById('soItemsSub').innerHTML = `${orE(so.customer || '')} · ${orE(flowDate(so.date))} · ${so.orderWay === 'new' ? o2cSOStatus(so.status) : orE(so.status || '')}${o2cWayTag(so.orderWay)}`;
  const items = so.items || [];
  document.getElementById('soItemsBody').innerHTML = items.length
    ? `<table class="flow-table"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price/Unit</th></tr></thead><tbody>${items.map(it =>
        `<tr><td>${orE(it.itemName || it.itemNo || '—')}</td><td class="num">${flowNum(it.qty)}</td><td class="num">${orM(it.price)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="or-quiet">This order has no lines recorded.</p>';
  o2cOrderSheet(so);
  if (stay) window.scrollTo(0, y);
  if (!stay && host.scrollIntoView) host.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

async function orMove() {
  const soNo = document.getElementById('orMoveSo').value.trim(), mode = document.getElementById('orMoveWay').value;
  if (!soNo) { orPickedSay('Find the sales order to move first.'); return; }
  /* A430 — the reason stays (it is the audit trail), with ready ones to tap and edit */
  const reason = await orAsk({ title: `Move ${soNo} to the ${mode === 'new' ? 'new' : 'old'} way`,
    sub: mode === 'new' ? 'From now on its deliveries, invoices and cost are recorded the new way.' : 'It goes back to being recorded as today. Records already made the new way stay.',
    reason: true, ok: 'Move it',
    chips: mode === 'new' ? ['Still open: record it the new way', 'Needs an invoice per delivery'] : ['Moved by mistake: back to the old way', 'Costed by hand on its cost sheet'] });
  if (!reason) return;
  const go = document.getElementById('orMoveGo');
  if (go) { go.disabled = true; go.textContent = 'Moving…'; }
  let r = null;
  try { r = await postFlow('setOrderMode', { soNo, mode, note: reason }); } catch (e) { r = { success: false, message: e.message }; }
  finally { if (go) { go.disabled = false; go.textContent = 'Move'; } }
  if (!r || !r.success) { orPickedSay((r && r.message) || 'Not moved.'); return; }
  /* A430 — the page stays where it is: only this order changes (it used to draw the whole pane again, at the top) */
  const so = orSOs.find(x => String(x.soNo) === soNo);
  if (so && !r.unchanged) so.orderWay = mode === 'new' ? 'new' : 'legacy';
  orFindShow(false);   // a list opened while the window was up was drawn before the move
  orPickedSay(r.message || (soNo + ' moved.'), true);
  const host = document.getElementById('orSheetHost');
  if (host && !host.hidden) orOpenSheet(soNo, true);
}

async function orFlip(key) {
  const s = OR_SWITCHES.find(x => x.key === key), turnOn = !orOn(key);
  const patch = {}; patch[key] = turnOn ? 'on' : 'off';
  if (key === 'o2c' && !turnOn) { patch.o2cMonthLock = 'off'; patch.o2cDueDate = 'off'; }   // they need it
  const ok = await orAsk({ title: (turnOn ? 'Switch on: ' : 'Switch off: ') + s.title.toLowerCase(),
    sub: turnOn ? s.on() : (key === 'o2c' ? 'Every page goes back to how it works today. Records already made the new way stay as they are. The month lock and the due-date rule switch off with it.' : s.off()),
    ok: turnOn ? 'Switch on' : 'Switch off' });
  if (!ok) return;
  const r = await postFlow('setFlowSettings', { settings: JSON.stringify(patch) });
  if (!r || !r.success) { orMsg((r && r.message) || 'Not saved.', false); return; }
  await orShow('switch', true);
  orMsg(s.title + (turnOn ? ': on.' : ': off.'), true);
}

async function orSaveDates() {
  const start = document.getElementById('orStart').value, from = document.getElementById('orLockFrom').value;
  const day = Math.round(Number(document.getElementById('orCloseDay').value));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}$/.test(from) || !(day >= 1 && day <= 28)) { orMsg('Enter a start date, a month and a day from 1 to 28.', false); return; }
  const r = await postFlow('setFlowSettings', { settings: JSON.stringify({ o2cStart: start, o2cLockFrom: from, o2cCloseDay: day }) });
  if (!r || !r.success) { orMsg((r && r.message) || 'Not saved.', false); return; }
  await orShow('switch', true);
  orMsg('Dates saved.', true);
}

/* ── months ──────────────────────────────────────────────────────────────────────────────────────── */
async function orMonthsPane() {
  const r = await fetchFlow('getPeriodLocks', { months: 12 }, { fresh: true });
  if (!r || !r.success) throw new Error((r && r.message) || 'Could not read the months.');
  const head = r.on
    ? `<p class="or-note">Months from ${orE(orMonthName(r.lockFrom))} close by themselves on the ${r.closeDay}th of the next month. A reopened month closes again after 7 days.</p>`
    : `<div class="mc-banner">The month lock is off, so every month is open. Switch it on under <a href="#switch" data-go="switch">The switch</a>.</div>`;
  const rows = (r.data || []).map(m => {
    const closed = m.status === 'Closed';
    const act = orIsDir && r.on && m.period >= r.lockFrom
      ? `<button type="button" class="btn btn-sm btn-secondary" data-period="${orE(m.period)}" data-lock="${closed ? 'reopen' : 'close'}">${closed ? 'Reopen' : 'Close now'}</button>` : '';
    return `<tr><td>${orE(orMonthName(m.period))}</td><td><span class="or-pill ${closed ? 'closed' : 'open'}">${orE(m.status)}</span></td>
      <td class="detail">${orE(String(m.why || '').replace(/\d{4}-\d{2}-\d{2}/g, orDay))}</td><td class="act">${act}</td></tr>`;
  }).join('');
  document.getElementById('orPane').innerHTML = head +
    `<div class="mc-wrap"><table class="flow-table mc-table"><thead><tr><th>Month</th><th>Status</th><th>Why</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  document.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); orShow(a.dataset.go); }));
  document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => orLock(b.dataset.period, b.dataset.lock)));
}

async function orLock(period, lock) {
  const reason = await orAsk({ title: (lock === 'close' ? 'Close ' : 'Reopen ') + orMonthName(period),
    sub: lock === 'close' ? 'Nothing dated in this month can be saved after this, until you reopen it.' : 'It stays open for 7 days, then closes again by itself.',
    reason: true, ok: lock === 'close' ? 'Close it' : 'Reopen it' });
  if (!reason) return;
  const r = await postFlow('setPeriodLock', { period, lock, reason });
  if (!r || !r.success) { orMsg((r && r.message) || 'Not saved.', false); return; }
  await orShow('months', true);
  orMsg((r && r.message) || 'Saved.', true);
}

/* ── due dates (preview) ─────────────────────────────────────────────────────────────────────────── */
async function orDuePane() {
  const r = await postFlow('previewDueDates', {});
  if (!r || !r.success) throw new Error((r && r.message) || 'Could not work out the due dates.');
  const moving = (r.rows || []).filter(x => x.changes);
  const facts = [[r.count, 'open receivables'], [r.later, 'would fall due later'], [r.earlier, 'earlier'], [r.same, 'unchanged'],
                 [r.blankNow, 'have no due date now'], [r.flagged, 'counted from the invoice date or 30 days assumed']];
  const rows = moving.slice(0, 200).map(x => `<tr>
      <td>${orE(x.invNo)}<div class="or-quiet">${orE(x.arNo)}</div></td><td>${orE(x.customer)}</td><td class="num">${orM(x.outstanding)}</td>
      <td class="when">${orE(x.dueNow ? orDay(x.dueNow) : '—')}</td><td class="when">${orE(x.dueNew ? orDay(x.dueNew) : '—')}</td>
      <td class="num">${x.daysLateNow == null ? '—' : x.daysLateNow} → ${x.daysLateNew == null ? '—' : x.daysLateNew}</td>
      <td class="detail">${orE(x.flag || '')}</td></tr>`).join('');
  document.getElementById('orPane').innerHTML = `
    <p class="or-note">If due dates counted from the day the client received the invoice (${r.ruleOn ? 'switched on for new invoices' : 'not switched on'}). A preview: nothing is written here. To move them, use the clean-up <a href="#clean" data-kind="dueDates">Due dates by the rule</a>.</p>
    <ul class="or-facts">${facts.map(f => `<li><b>${f[0]}</b> ${orE(f[1])}</li>`).join('')}</ul>
    ${moving.length ? `<div class="mc-wrap"><table class="flow-table mc-table"><thead><tr><th>Invoice</th><th>Customer</th><th class="num">Outstanding</th><th>Due now</th><th>By the rule</th><th class="num">Days late</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="mc-none">No due date would move.</p>'}`;
  document.querySelectorAll('[data-kind]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); orKind = a.dataset.kind; orShow('clean'); }));
}

/* ── clean-ups ───────────────────────────────────────────────────────────────────────────────────── */
async function orCleanPane() {
  const kinds = `<div class="or-kinds" role="group" aria-label="Clean-up">${OR_KINDS.map(k =>
    `<button type="button" class="or-chip" data-ck="${k[0]}" aria-pressed="${k[0] === orKind ? 'true' : 'false'}">${orE(k[1])}</button>`).join('')}</div>`;
  document.getElementById('orPane').innerHTML = kinds + '<div id="orCleanBody"><div class="dr-empty">Loading…</div></div><div id="orHistory"></div>';
  document.querySelectorAll('[data-ck]').forEach(b => b.addEventListener('click', () => { orKind = b.dataset.ck; orCleanPane(); }));
  await (orKind === 'duplicates' ? orDupBody() : orKindBody());
  await orHistory();
}

async function orKindBody() {
  const r = await postFlow('previewCleanup', { kind: orKind });
  if (!r || !r.success) throw new Error((r && r.message) || 'Could not preview it.');
  orPreview = r; orPicked = {};
  const can = orIsDir && r.applyable;
  const items = r.items || [];
  const rows = items.map((it, i) => {
    const box = can && !it.blocked ? `<input type="checkbox" class="or-pick" data-i="${i}" aria-label="Include ${orE(it.ref)}">` : '';
    const fig = it.before != null ? `${orM(it.before)} → <b>${orM(it.after)}</b>` : (it.value != null ? `${it.qty} × ${orM(it.unitCost)} = ${orM(it.value)}` : (it.outstanding != null ? orM(it.outstanding) + ' open' : ''));
    return `<li class="or-item${it.blocked ? ' blocked' : ''}"><label>${box}<span class="or-item-main"><span class="or-item-label">${orE(it.label)}</span>
        ${fig ? `<span class="or-item-fig">${fig}</span>` : ''}
        ${it.rateFrom ? `<span class="or-item-detail">${/peso/.test(it.rateFrom) ? 'A peso order: no conversion.' : `Rate ${orE(it.rate)}, from ${orE(it.rateFrom)}.`}</span>` : ''}
        ${it.detail ? `<span class="or-item-detail">${orE(it.detail)}</span>` : ''}
        ${it.blocked ? `<span class="or-item-detail warn">${orE(it.blocked)}</span>` : ''}</span></label></li>`;
  }).join('');
  const notes = (r.notes || []).map(n => `<li>${orE(n)}</li>`).join('');
  document.getElementById('orCleanBody').innerHTML = `
    <h2 class="or-h2">${orE(r.title)} <span class="c">${items.length ? items.length : 'none'}</span></h2>
    ${notes ? `<ul class="or-notes">${notes}</ul>` : ''}
    ${items.length ? `<ul class="or-items">${rows}</ul>` : '<p class="mc-none">Nothing to correct.</p>'}
    ${can && items.some(it => !it.blocked) ? `<div class="or-bar"><button type="button" class="btn btn-sm btn-secondary" id="orAll">Tick all</button>
      <button type="button" class="btn btn-sm btn-primary primary" id="orApply" disabled>Apply</button></div>`
      : (orIsDir || !r.applyable ? '' : '<p class="or-note">Only the director applies a clean-up.</p>')}`;
  const sync = () => {
    const n = Object.keys(orPicked).length, b = document.getElementById('orApply');
    if (b) { b.disabled = !n; b.textContent = n ? `Apply to ${n}` : 'Apply'; }
  };
  document.querySelectorAll('.or-pick').forEach(c => c.addEventListener('change', () => {
    const it = items[+c.dataset.i]; if (c.checked) orPicked[it.ref] = true; else delete orPicked[it.ref]; sync();
  }));
  const all = document.getElementById('orAll');
  if (all) all.addEventListener('click', () => { document.querySelectorAll('.or-pick').forEach(c => { c.checked = true; orPicked[items[+c.dataset.i].ref] = true; }); sync(); });
  const ap = document.getElementById('orApply');
  if (ap) ap.addEventListener('click', orApply);
}

async function orApply() {
  const refs = Object.keys(orPicked);
  if (!refs.length) return;
  const list = (orPreview.items || []).filter(it => orPicked[it.ref]);
  const reason = await orAsk({ title: `${orPreview.title}: apply to ${refs.length}`,
    sub: 'Each change is kept before and after, logged on the Month check, and can be undone below while nobody has changed the record since.',
    body: `<ul class="or-confirm">${list.slice(0, 12).map(it => `<li>${orE(it.label)}</li>`).join('')}${list.length > 12 ? `<li>and ${list.length - 12} more</li>` : ''}</ul>`,
    reason: true, ok: 'Apply' });
  if (!reason) return;
  const r = await postFlow('applyCleanup', { kind: orKind, refs: JSON.stringify(refs), reason, clientRef: 'cln-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) });
  if (!r || !r.success) { orMsg((r && r.message) || 'Not applied.', false); return; }
  await orCleanPane(true);
  orMsg(r.message, true);
}

async function orHistory() {
  const r = await postFlow('getCleanups', {});
  const list = (r && r.success && r.data) || [];
  const el = document.getElementById('orHistory');
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<h2 class="or-h2">Applied <span class="c">${list.length}</span></h2>
    <div class="mc-wrap"><table class="flow-table mc-table"><thead><tr><th>Clean-up</th><th>What</th><th>When, who</th><th>Reason</th><th></th></tr></thead><tbody>
    ${list.map(c => {
      const undone = c.undone >= c.changes;
      return `<tr><td>${orE(c.cleanupNo)}</td><td>${orE(c.title)}<div class="or-quiet">${orE(c.refs.slice(0, 4).join(', '))}${c.refs.length > 4 ? ' …' : ''}</div></td>
        <td class="when">${orE(orDay(c.appliedAt))}<div class="or-quiet">${orE(c.appliedBy)}</div></td><td class="detail reason">${orE(c.reason)}</td>
        <td class="act">${undone ? `<span class="or-pill">Undone ${orE(orDay(c.undoneAt))}</span>` : (orIsDir ? `<button type="button" class="btn btn-sm btn-secondary" data-undo="${orE(c.cleanupNo)}">Undo</button>` : '')}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  el.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => orUndo(b.dataset.undo)));
}

async function orUndo(no) {
  const reason = await orAsk({ title: 'Undo ' + no, sub: 'Every value goes back to what it was before. A record changed since is not touched, and you are told which.', reason: true, ok: 'Undo it' });
  if (!reason) return;
  const r = await postFlow('undoCleanup', { cleanupNo: no, reason });
  if (!r || !r.success) { orMsg((r && r.message) || 'Not undone.', false); return; }
  await orCleanPane(true);
  orMsg(r.message, true);
}

/* Duplicated receivables: the Month check finds them; the A334 tool retires the copy that goes (its
   payments voided, the receivable copied whole into Overrides). Pick the copy that stays per group. */
async function orDupBody() {
  const r = await postFlow('getMonthCheck', {});
  if (!r || !r.success) throw new Error((r && r.message) || 'Could not read the receivables.');
  const chk = monthCheck(r, '', flowToday()).checks.find(c => c.key === 'duplicateReceivables');
  const groups = (chk && chk.items) || [];
  const ars = {}; (r.receivables || []).forEach(a => { ars[a.arNo] = a; });
  const body = document.getElementById('orCleanBody');
  body.innerHTML = `<h2 class="or-h2">Duplicated receivables <span class="c">${groups.length ? groups.length : 'none'}</span></h2>
    <ul class="or-notes"><li>Pick the copy that stays in each group. The other copy's payments are voided (each with the reason), the copy is kept whole in Overrides and removed. Check first: nothing is written until you retire them.</li></ul>
    ${groups.length ? `<ul class="or-items">${groups.map((g, gi) => { const keep = orDupKeep(g.rows, ars); return `<li class="or-item"><fieldset class="or-dup"><legend>${orE(g.customer)} · ${orE(g.detail)}</legend>
      ${g.rows.map((no) => { const a = ars[no] || {}; return `<label class="or-dup-row"><input type="radio" name="orKeep${gi}" value="${orE(no)}" ${no === keep ? 'checked' : ''} ${orIsDir ? '' : 'disabled'}>
        <span><b>${orE(no)}</b> · ${orE(a.invNo || '—')} · ${orM(a.amount)} · collected ${orM(a.collected)} · ${orE(a.status || '')} · made ${orE(orDay(a.createdAt))}</span></label>`; }).join('')}
      <label class="or-dup-row"><input type="checkbox" class="or-dup-pick" data-g="${gi}" ${orIsDir ? '' : 'disabled'}> <span>Retire the other copy</span></label></fieldset></li>`; }).join('')}</ul>
      ${orIsDir ? '<div class="or-bar"><button type="button" class="btn btn-sm btn-primary primary" id="orDupCheck">Check what would change</button></div>' : '<p class="or-note">Only the director retires them.</p>'}`
    : '<p class="mc-none">None found.</p>'}`;
  const btn = document.getElementById('orDupCheck');
  if (btn) btn.addEventListener('click', () => orDupRun(groups));
}

/* The copy that stays by default: the one with the most already collected (so retiring the other voids the
   least), then the older one. The director can pick the other. */
function orDupKeep(rows, ars) {
  return rows.slice().sort((x, y) => {
    const a = ars[x] || {}, b = ars[y] || {};
    return (Number(b.collected) || 0) - (Number(a.collected) || 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  })[0];
}

async function orDupRun(groups) {
  const pairs = [];
  document.querySelectorAll('.or-dup-pick:checked').forEach(c => {
    const g = groups[+c.dataset.g], keep = (document.querySelector(`input[name="orKeep${c.dataset.g}"]:checked`) || {}).value;
    g.rows.filter(no => no !== keep).forEach(no => pairs.push({ removeArNo: no, keepArNo: keep }));
  });
  if (!pairs.length) { orMsg('Tick "Retire the other copy" on at least one group.', false); return; }
  const reason = await orAsk({ title: `Check ${pairs.length} duplicate${pairs.length === 1 ? '' : 's'}`, sub: 'A dry run first: nothing is written yet.', reason: true, ok: 'Check' });
  if (!reason) return;
  const base = { pairs: JSON.stringify(pairs), reason };
  const dry = await postFlow('retireDuplicateReceivables', Object.assign({ dryRun: true }, base));
  if (!dry || !dry.success) { orMsg((dry && dry.message) || 'The check failed.', false); return; }
  const plan = (dry.plan || []).map(x => `<li>${orE(x.removeArNo)} goes, ${orE(x.keepArNo)} stays${x.payments && x.payments.length ? ` · voids ${orE(x.payments.join(', '))} (${orM(x.paid)})` : ''}${x.relinkTo ? ` · the kept copy moves to invoice ${orE(x.relinkTo)}` : ''}</li>`).join('');
  const go = await orAsk({ title: 'Retire them?', sub: dry.message || 'This is what would change.', body: plan ? `<ul class="or-confirm">${plan}</ul>` : '', ok: 'Retire them' });
  if (!go) return;
  const r = await postFlow('retireDuplicateReceivables', base);
  if (!r || !r.success) { orMsg((r && r.message) || 'Not retired.', false); return; }
  await orCleanPane(true);
  orMsg(r.message || 'Retired.', true);
}

/* ── one dialog for every confirmation: resolves the reason (or true), or null when cancelled ──────── */
function orAsk(o) {
  const el = document.getElementById('orDlg');
  document.getElementById('orDlgTitle').textContent = o.title || '';
  document.getElementById('orDlgSub').textContent = o.sub || '';
  document.getElementById('orDlgBody').innerHTML = o.body || '';
  const wrap = document.getElementById('orDlgReasonWrap'), txt = document.getElementById('orDlgReason');
  const ok = document.getElementById('orDlgOk'), cancel = document.getElementById('orDlgCancel');
  wrap.hidden = !o.reason; txt.value = '';
  ok.textContent = o.ok || 'OK';
  const refresh = () => { ok.disabled = !!o.reason && txt.value.trim().length < 10; };
  refresh();
  /* A430 — ready reasons: a tap fills the box, which can still be edited */
  if (o.reason && o.chips && o.chips.length) {
    const body = document.getElementById('orDlgBody');
    body.innerHTML = (o.body || '') + `<div class="or-chips" role="group" aria-label="Ready reasons">${o.chips.map((c, i) =>
      `<button type="button" class="or-chip" data-chip="${i}">${orE(c)}</button>`).join('')}</div>`;
    body.querySelectorAll('[data-chip]').forEach(b => b.addEventListener('click', () => {
      txt.value = o.chips[+b.dataset.chip]; refresh(); txt.focus();
      body.querySelectorAll('[data-chip]').forEach(x => x.classList.toggle('on', x === b));
    }));
  }
  const back = document.activeElement;
  el.classList.add('open');
  setTimeout(() => (o.reason ? txt : ok).focus(), 30);
  return new Promise(resolve => {
    const done = (v) => {
      el.classList.remove('open');
      txt.oninput = ok.onclick = cancel.onclick = el.onclick = el.onkeydown = null;
      if (back && back.focus) try { back.focus(); } catch (e) { /* gone */ }
      resolve(v);
    };
    txt.oninput = refresh;
    ok.onclick = () => { if (!ok.disabled) done(o.reason ? txt.value.trim() : true); };
    cancel.onclick = () => done(null);
    el.onclick = (e) => { if (e.target === el) done(null); };
    el.onkeydown = (e) => { if (e.key === 'Escape') done(null); };
  });
}
