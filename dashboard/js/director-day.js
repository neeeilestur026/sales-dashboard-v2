/* director-day.js — A444 · the director's home (director-home.html): Needs you, Money, Team today, Payroll.
 *
 * Neil, 23 Dec 2026: approvals first, then money, team and payroll, on about two screens. js/director-day-model.js works
 * everything out; this file reads, draws and approves. js/director-approvals.js keeps the one-by-one decisions (a commission,
 * a weekly itinerary, sending something back).
 *
 * Payments: he ticks the ones he wants, sees them listed with the total, and confirms once. Each is still its own
 * approvePaymentRequest, one after another, so each keeps its own approval record: one that is refused says why and the
 * others stand. Right before, the list is read again, and a payment that changed or was decided elsewhere is skipped.
 *
 * Drawing never moves what he is on: a kind that is open stays open and what is ticked stays ticked, by its number. */
const DD = { me: null, d: {}, needs: null, open: {}, all: {}, picked: {}, team: {}, sheet: null, loadedAt: 0, seq: 0, firstDraw: false,
             key: '', run: 0, busy: false, from: 0, readAt: 0 };   // A447 — the last copy: its key, when it was read

const _ddE = (v) => (typeof hxEsc === 'function' ? hxEsc(v) : String(v == null ? '' : v));
const _ddId = (id) => document.getElementById(id);
const _ddMoney = (v, cur) => (typeof flowMoney === 'function' ? flowMoney(v, cur || 'PHP') : String(v));
const _ddToday = () => (typeof flowToday === 'function' ? flowToday() : hxToday());
const _ddMin = () => { const d = new Date(); return ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes(); };   // Manila, UTC+8
const DD_READS = ['prs', 'pos', 'prices', 'itins', 'visits', 'travel', 'comms', 'commPay'];
const DD_FIRST = 8;          // rows of a kind shown before "Show the other N"
const DD_AWAY = 3 * 60000;   // back on this tab after this long: read again
const DD_ICO = {
  go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};

/* the old address of payroll: Home#payroll opens the Payroll page */
if (typeof location !== 'undefined' && location.hash === '#payroll') location.replace('director-payroll.html');

document.addEventListener('DOMContentLoaded', () => {
  if (!_ddId('ddKinds')) return;
  const s = requireDirector();
  if (!s) return;
  DD.me = s;
  DD.key = 'hx_dd1:' + (s.username || s.name);
  renderNavbar('director-home');
  _ddId('greeting').innerHTML = getGreeting(s.name);
  if (typeof hxDatePill === 'function') hxDatePill();
  ddWire();
  ddFromCopy();
  ddLoad();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - DD.loadedAt > DD_AWAY && !DD.sheet) ddLoad(); });
});

/* ── the reads ──────────────────────────────────────────────────────────────────────────────────── */

const _ddRows = (p) => p.then(r => (r && r.success !== false && Array.isArray(r.data) ? r.data : null)).catch(() => null);

/* A447 — FlowAPI 215 gives Home its blocks in small reads, shared with the bell (flowDirectorDay, js/flow-api.js). A part that
   did not come, or an older FlowAPI, gives null, and its lists are read as before. */
const ddAsk = (parts, fresh) => (typeof flowDirectorDay === 'function' ? flowDirectorDay(parts, { fresh: !!fresh }) : Promise.resolve(null));
const _ddPart = (ask, k) => Promise.resolve(ask).then(p => (p && p[k]) || null);

function ddLoad(fresh) {
  const run = ++DD.run;
  DD.loadedAt = Date.now(); DD.busy = true;
  ddSayWhen();
  if (fresh && typeof _flowCacheClear === 'function') _flowCacheClear();
  const at = Date.now();
  return Promise.all([ddLoadNeeds(ddAsk('needs', fresh)), ddLoadMoney(ddAsk('money', fresh), ddAsk('sales', fresh)), ddLoadTeam(ddAsk('team,chase', fresh)), ddLoadPay()].map(p => p.catch(() => null))).then(() => {
    if (run !== DD.run) return;   // a later load is on its way
    DD.busy = false; DD.readAt = at; DD.from = 0;
    ddKeep();
    ddSayWhen();
  });
}
/** Called after anything was approved or sent back (js/director-approvals.js calls it too): only the list and the bell. */
function ddReload() {
  ddLoadNeeds().then(ddKeep);
  if (typeof flowRefreshActions === 'function') flowRefreshActions();
}

/* A447 — the last copy, drawn at once and dated, while everything is read again (Neil, 23 Dec 2026). The team's block only
   comes from a copy of the same day, payroll's from the same cutoff. It is for looking: approving reads the list first. */
function ddFromCopy() {
  const c = typeof hxCopyRead === 'function' ? hxCopyRead(DD.key) : null;
  if (!c || !c.d) return;
  DD.from = c.at;
  DD.d = c.d; ddDrawNeeds();
  if (c.money) { DD.money = c.money; ddDrawMoney(); }
  if (c.pay && c.pay.cur === dtrPeriodOf(_ddToday())) { DD.pay = c.pay; ddDrawPay(); }
  if (c.team && c.team.day === _ddToday()) { DD.team = c.team; ddDrawTeam(); }
}
function ddKeep() {
  if (!DD.key || !DD.readAt || !ddWhole(DD.d) || typeof hxCopyKeep !== 'function') return;   // a list that could not be read is never kept as an empty one
  const M = DD.money || {};
  hxCopyKeep(DD.key, { at: DD.readAt, d: ddTrim(DD.d), money: M.ar && M.ap && M.sales ? M : null, team: ddTrimTeam(DD.team), pay: DD.pay && DD.pay.list ? ddTrimPay(DD.pay) : null });
}
/** "As of 9:12 AM. Updating…" while the copy is shown, "Updated 9:14 AM" after. */
function ddSayWhen() {
  const el = _ddId('ddWhen');
  if (!el) return;
  el.textContent = DD.busy ? (DD.from ? 'As of ' + hxCopyWhen(DD.from) + '. Updating…' : DD.readAt ? 'Updating…' : '') : DD.readAt && ddWhole(DD.d) ? 'Updated ' + hxCopyWhen(DD.readAt) : '';
}

function ddLoadNeeds(ask) {
  const seq = ++DD.seq, d = {}, live = typeof flowCommissionsLiveFor !== 'function' || flowCommissionsLiveFor('director');
  /* what has not come yet stays as it was on the screen */
  const take = () => { if (seq === DD.seq) { DD.d = Object.assign({}, DD.d, d); ddDrawNeeds(); } };
  return _ddPart(ask || ddAsk('needs'), 'needs').then(p => {
    if (p) {
      DD_READS.forEach(k => { d[k] = Array.isArray(p[k]) ? p[k] : null; });
      if (!live) d.comms = d.commPay = [];
      return take();
    }
    const reads = {
      prs: _ddRows(fetchFlow('getPaymentRequests')), pos: _ddRows(fetchFlow('getPurchaseOrders')), prices: _ddRows(fetchFlow('getPricingRequests')), itins: _ddRows(fetchFlow('getWeeklyItineraries')),
      visits: _ddRows(postFlow('getVisitPlans', {})), travel: _ddRows(postFlow('getTravelReplenishments', { status: 'Pending Director' })),
      comms: live ? _ddRows(postFlow('getCommissionRequests', { status: 'Pending Director' })) : Promise.resolve([]),
      commPay: live ? _ddRows(postFlow('getCommissionRequests', { status: 'Approved' })) : Promise.resolve([])
    };
    /* one drawing when everything is in; a slow read does not hold the others back past three seconds */
    const slow = setTimeout(take, 3000);
    return Promise.all(Object.keys(reads).map(k => reads[k].then(v => { d[k] = v; }))).then(() => { clearTimeout(slow); take(); });
  });
}

async function ddLoadMoney(ask, askSales) {
  const set = (v) => { DD.money = Object.assign({}, DD.money, v); ddDrawMoney(); };
  const owed = _ddPart(ask, 'money').then(async p => {
    const [ar, ap] = p ? [Array.isArray(p.ar) ? p.ar : null, p.ap] : await Promise.all([_ddRows(fetchFlow('getARAging')), fetchFlow('getAPAging').catch(() => null)]);
    set({ ar: ddOwed(ar, Date.now()), ap: ap && ap.success !== false && Array.isArray(ap.data) ? ddOwed(ap.data, Date.now(), { o2c: !!ap.o2c }) : null, read: true });
  });
  const year = _ddPart(askSales, 'sales').then(async p => {
    if (!p) await owed;   // the slow one of the old reads: it never holds the others
    const plan = p ? p.plan : await postFlow('getSalesPlan', { year: parseInt(_ddToday().slice(0, 4), 10), all: true }).catch(() => null);
    set({ sales: ddSales(plan), salesRead: true });
  });
  await Promise.all([owed, year]);
}

async function ddLoadTeam(ask) {
  const day = _ddToday(), was = DD.team && DD.team.day === day ? DD.team : {};   // what is on the screen stays until the new comes
  const T = { day, clients: was.clients, reports: was.reports, board: was.board, chase: was.chase, starts: was.starts, off: was.off, trial: was.trial };
  const put = (k, v) => { T[k] = v; DD.team = T; ddDrawTeam(); }, part = _ddPart(ask, 'team'), quotes = _ddPart(ask, 'chase');
  const roster = async () => {
    const keep = (list) => (list || []).filter(u => ['sales', 'accounting', 'leadgen', 'admin'].indexOf(String(u.role || '').toLowerCase()) >= 0);
    const users = typeof apiGetUsers === 'function' ? await apiGetUsers().then(r => keep((r && (r.data || r.users)) || [])).catch(() => []) : [];
    return users.length || typeof apiFetchEmailUsers !== 'function' ? users : apiFetchEmailUsers().then(r => keep(r && r.success ? r.users : [])).catch(() => []);
  };
  /* A446 — the names left out of the lists */
  part.then(p => (p ? _flowHiddenKeep(flowHiddenParse(p.hiddenPeople)) : flowHiddenLoad())).then(() => { if (DD.team) ddDrawTeam(); });
  await Promise.all([
    Promise.all([roster(), part.then(p => (p ? (Array.isArray(p.reports) ? p.reports : null) : _ddRows(postFlow('getProofReports', { kind: 'all', from: day, to: day }))))])
      .then(([users, rows]) => put('reports', users.length || rows ? tdrGroups(users, rows || [], day, day, _ddMin()) : null)).catch(() => put('reports', null)),
    part.then(p => (p ? p.clients : postFlow('getClientDay', {}))).then(r => {
      if (!r || !r.success) return put('clients', null);
      T.starts = r.start && r.today < r.start ? r.start : '';   // counting starts later: say so instead of "0 of 0"
      T.off = !ctmWorkday(r.today, r);
      put('clients', T.starts ? [] : ctmPeople(r.rows, r.people, r.today, r.today, r));
    }).catch(() => put('clients', null)),
    apiGetAttendance(day, day).then(r => {
      T.trial = !!(r && r.start && r.today < r.start);
      put('board', r && r.success && r.on ? attBoard(r.today, r.people, r.rows, r.holidays, r.office, r.today) : null);
    }).catch(() => put('board', null)),
    quotes.then(p => (p ? [{ data: p.quotes }, null, { data: p.mails }, { data: p.settings }]
      : Promise.all([fetchFlow('getQuotations'), fetchFlow('getSalesOrders'), fetchFlow('getQuotationEmails').catch(() => ({ data: [] })), fetchFlow('getFlowSettings').catch(() => ({ data: null }))]))).then(([q, so, le, cf]) => {
      const hasSO = {}, links = {}, chase = {};
      ((so && so.data) || []).forEach(x => { if (x.quotationNo) hasSO[String(x.quotationNo)] = true; });
      ((le && le.data) || []).forEach(l => { const k = String(l.quotationNo || ''); if (k) (links[k] = links[k] || []).push(l); });
      const list = quotationWorklist((q && q.data) || [], links, (cf && cf.data) || null, hasSO);
      quotationWorklistByRep(Object.assign({}, list, { rows: list.rows.filter(r => r.step !== 'no-send-date') })).forEach(r => { chase[r.rep] = { n: r.now.length, value: r.nowValue }; });
      put('chase', chase);
    }).catch(() => put('chase', null))
  ]);
}

async function ddLoadPay() {
  const cur = dtrPeriodOf(_ddToday()), from = dtrPeriodRange(cur).from, prev = dtrPeriodOf(new Date(new Date(from + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10));
  const [led, a, b] = await Promise.all([apiGetPayrollApprovals().catch(() => null), apiGetDtrs(cur).catch(() => null), apiGetDtrs(prev).catch(() => null)]);
  const dtr = [a, b].filter(r => r && r.success && !r.off && (r.data || []).length)[0] || (a && a.success && !a.off ? a : null);
  DD.pay = { cur, list: led && led.success !== false && Array.isArray(led.data) ? ddPay(led.data, cur, prev) : null, dtr };
  ddDrawPay();
}

/* ── Needs you ──────────────────────────────────────────────────────────────────────────────────── */

const DD_LINKS = {   // the page where the whole kind is, said at the foot of the open row
  topay: ['flow-payment-requests.html?stage=pay', 'Open payment requests'], pay: ['flow-payment-requests.html?stage=dir', 'Open payment requests'], po: ['flow-purchase-orders.html?status=Pending%20Management', 'Open purchase orders'],
  visits: ['client-visits.html', 'Open client visits'], commpay: ['commission-payout-report.html', 'Open commissions for payroll'], price: ['flow-pricing-request.html', 'Open purchase requests'],
  travel: ['flow-travel.html', 'Open travel allowance'], itin: ['management-itinerary.html', 'Open weekly itineraries'] };

function _ddItemLink(k, r) {
  if (k === 'topay') return [r.type === 'Other' ? 'flow-other-payables.html' : 'flow-payment-requests.html?stage=pay', 'Pay'];
  if (k === 'po') return ['flow-purchase-orders.html?status=Pending%20Management', 'Review'];
  if (k === 'visits') return [r.no ? 'client-visits.html?visit=' + encodeURIComponent(r.no) : 'client-visits.html', 'Review'];
  if (k === 'commpay') return ['commission-payout-report.html', 'Include'];
  if (k === 'price') return ['flow-pricing-request.html?pr=' + encodeURIComponent(r.no), 'Set prices'];
  if (k === 'travel') return ['flow-travel.html', 'Review'];
  return null;
}
const _ddWaits = (w) => (w == null ? '' : w <= 0 ? 'Came today' : 'Waiting ' + ddWaitWord(w));

/** One waiting record inside an open kind. */
function _ddItem(k, r) {
  const amt = r.amount || k === 'pay' || k === 'topay' || k === 'po' ? '<span class="dd-amt">' + _ddE(_ddMoney(r.amount, r.cur)) + (r.est > 0 && r.cur !== 'PHP' ? '<small>about ' + _ddE(_ddMoney(r.est)) + '</small>' : '') + '</span>' : '';
  const facts = [r.no, r.ref && 'for ' + r.ref, r.portion, r.when].filter(Boolean).join(', ');
  const who = '<span class="dd-who"><b>' + _ddE(r.who) + '</b>' + (r.what ? '<span>' + _ddE(r.what) + '</span>' : '') +
    (r.base != null ? '<span>On ' + _ddE(_ddMoney(r.base)) + ' collected</span>' : '') + (r.note ? '<span class="' + (r.bad ? 'bad' : r.warn ? 'warn' : '') + '">' + _ddE(r.note) + '</span>' : '') +
    '<small>' + _ddE([facts, _ddWaits(r.wait)].filter(Boolean).join('. ')) + '</small></span>';
  const no = _ddE(r.no);
  if (k === 'pay') {
    return '<li class="dd-item tick"><label class="dd-main"><input type="checkbox" data-tick="' + no + '"' + (DD.picked[r.no] ? ' checked' : '') + ' aria-label="Choose ' + _ddE(r.who + ', ' + _ddMoney(r.amount, r.cur)) + '">' + who + amt + '</label>' +
      '<span class="dd-acts"><button type="button" class="dd-btn" data-dd="docs" data-no="' + no + '">Documents</button><button type="button" class="dd-btn bad" data-dd="reject" data-no="' + no + '">Reject</button></span></li>';
  }
  if (k === 'comm') {
    return '<li class="dd-item"><span class="dd-main">' + who + amt + '</span><span class="dd-acts"><button type="button" class="dd-btn" data-dd="commview" data-no="' + no + '">View payments</button>' +
      '<button type="button" class="dd-btn bad" data-dd="commno" data-no="' + no + '">Reject</button><button type="button" class="dd-btn pri" data-dd="commok" data-no="' + no + '">Approve</button></span></li>';
  }
  if (k === 'itin') {
    return '<li class="dd-item"><span class="dd-main">' + who + '</span><span class="dd-acts"><button type="button" class="dd-btn" data-dd="itinview" data-no="' + no + '">View plan</button>' +
      '<button type="button" class="dd-btn bad" data-dd="itinno" data-no="' + no + '">Reject</button><button type="button" class="dd-btn pri" data-dd="itinok" data-no="' + no + '">Approve</button></span></li>';
  }
  const l = _ddItemLink(k, r);
  return '<li class="dd-item"><span class="dd-main">' + who + amt + '</span><span class="dd-acts"><a class="dd-btn" href="' + _ddE(l[0]) + '" aria-label="' + _ddE(l[1] + ': ' + r.who) + '">' + l[1] + '</a></span></li>';
}

function _ddBody(k) {
  const few = k.rows.length > DD_FIRST && !DD.all[k.key], rows = few ? k.rows.slice(0, DD_FIRST) : k.rows, l = DD_LINKS[k.key];
  const picked = k.key === 'pay' ? ddPicked(k, DD.picked).n : 0;
  return (k.key === 'pay' && k.n > 1 ? '<div class="dd-pickall"><button type="button" class="dd-link" data-dd="' + (picked === k.n ? 'none">Clear all' : 'all">Choose all ' + k.n) + '</button></div>' : '') +
    '<ul class="dd-items">' + rows.map(r => _ddItem(k.key, r)).join('') + '</ul>' +
    '<p class="dd-foot">' + (few ? '<button type="button" class="dd-link" data-dd="more" data-kind="' + k.key + '">Show the other ' + (k.rows.length - DD_FIRST) + '</button>' : '') + (l ? '<a href="' + l[0] + '">' + l[1] + '</a>' : '') + '</p>';
}

function ddDrawNeeds() {
  const N = DD.needs = ddNeeds(DD.d, Date.now(), _ddToday()), host = _ddId('ddKinds');
  if (typeof DA_SEEN === 'object') { DA_SEEN.comms = DD.d.comms || []; DA_SEEN.itins = DD.d.itins || []; }   // what "View payments" and "View plan" open
  const pay = N.kinds.filter(k => k.key === 'pay')[0];
  Object.keys(DD.picked).forEach(no => { if (!pay || !pay.rows.some(r => r.no === no)) delete DD.picked[no]; });   // decided elsewhere: no longer ticked
  const busy = N.loading.length, count = _ddId('ddNeedsN');
  count.textContent = N.total ? ddPlural(N.total, 'thing') + ' waiting' : '';
  const said = (N.failed.length ? '<p class="dd-fail" role="alert">Could not read the ' + _ddE(N.failed.join(', ')) + '. <button type="button" class="dd-link" data-dd="again">Try again</button></p>' : '') +
    (busy ? '<p class="dd-fail quiet">Still reading the ' + _ddE(N.loading.join(', ')) + '…</p>' : '');
  /* each kind is its own element and is only written when it changed, so a drawing never closes or moves an open one */
  if (!DD.firstDraw) { host.innerHTML = '<div id="ddList"></div><div id="ddSaid"></div>'; DD.firstDraw = true; }
  const list = _ddId('ddList'), keep = {};
  N.kinds.forEach((k, i) => {
    keep['ddk-' + k.key] = 1;
    let el = _ddId('ddk-' + k.key);
    if (!el) {
      el = document.createElement('div'); el.id = 'ddk-' + k.key; el.className = 'dd-kind'; el.setAttribute('data-kind', k.key);
      el.innerHTML = '<h3 class="dd-h"><button type="button" class="dd-row" data-dd="open" data-kind="' + k.key + '" aria-expanded="false" aria-controls="ddb-' + k.key + '"></button></h3><div class="dd-body" id="ddb-' + k.key + '"><div class="dd-in" inert></div></div>';
    }
    if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null);
    const row = el.querySelector('.dd-row'), body = el.querySelector('.dd-in');
    const rowHtml = '<span class="dd-n">' + k.n + '</span><span class="dd-t"><b>' + k.title + '</b><small>' + (k.wait > 0 ? 'Longest wait ' + ddWaitWord(k.wait) : k.wait === 0 ? 'All came today' : '') + '</small></span>' +
      '<span class="dd-sum">' + (k.sum ? _ddE(ddSumText(k.sum, _ddMoney)) : '') + '</span><span class="dd-go">' + DD_ICO.go + '</span>', bodyHtml = _ddBody(k);
    if (row._h !== rowHtml) { row.innerHTML = rowHtml; row._h = rowHtml; }
    if (body._h !== bodyHtml) { body.innerHTML = bodyHtml; body._h = bodyHtml; }
    _ddShow(el, !!DD.open[k.key]);
  });
  Array.from(list.children).forEach(c => { if (!keep[c.id]) c.remove(); });
  _ddId('ddSaid').innerHTML = said + (!N.total && !busy && !N.failed.length ? '<p class="dd-zero">' + DD_ICO.ok + '<span><b>Nothing is waiting for you.</b>New requests show here as they come.</span></p>' : '');
  _ddId('inbox').setAttribute('aria-busy', busy ? 'true' : 'false');
  ddDrawBar();
}
function _ddShow(el, on) {
  el.classList.toggle('open', on);
  el.querySelector('.dd-row').setAttribute('aria-expanded', on ? 'true' : 'false');
  el.querySelector('.dd-in').inert = !on;   // a closed row's buttons are not reachable by keyboard
}

/* ── ticking payments, the bar, the one confirm ─────────────────────────────────────────────────── */

const _ddPayKind = () => ((DD.needs && DD.needs.kinds) || []).filter(k => k.key === 'pay')[0] || null;
const _ddApproveWords = (p) => 'Approve ' + p.n + ' for ' + ddSumText(p.sum, _ddMoney);

function ddDrawBar() {
  const p = ddPicked(_ddPayKind(), DD.picked), bar = _ddId('ddBar'), on = p.n > 0;
  bar.classList.toggle('on', on);
  bar.inert = !on;
  if (on) { _ddId('ddBarN').textContent = p.n + ' chosen'; _ddId('ddBarGo').textContent = _ddApproveWords(p); }
}
function ddTick(no, on) {
  if (on) DD.picked[no] = 1; else delete DD.picked[no];
  const all = document.querySelector('#ddk-pay .dd-pickall button'), k = _ddPayKind();
  if (all && k) { const full = ddPicked(k, DD.picked).n === k.n; all.setAttribute('data-dd', full ? 'none' : 'all'); all.textContent = full ? 'Clear all' : 'Choose all ' + k.n; }
  ddDrawBar();
}
function ddTickAll(on) {
  const k = _ddPayKind();
  DD.picked = {};
  if (on && k) { k.rows.forEach(r => { DD.picked[r.no] = 1; }); DD.all.pay = true; }   // every one chosen is on the screen
  ddDrawNeeds();
}

function ddAskApprove(from) {
  const p = ddPicked(_ddPayKind(), DD.picked);
  if (!p.n || DD.sheet) return;
  DD.sheet = { rows: p.rows, state: 'ask', from: from || null, stop: false, res: {} };
  const el = _ddId('ddSheet');
  _ddId('ddSheetH').textContent = 'Approve ' + ddPlural(p.n, 'payment') + '?';
  _ddId('ddSheetL').textContent = 'Each one is recorded as its own approval, in your name.';
  _ddId('ddSheetList').innerHTML = p.rows.map(r => '<li data-no="' + _ddE(r.no) + '"><span class="dd-who"><b>' + _ddE(r.who) + '</b><span>' + _ddE(r.what) + '</span><small>' + _ddE(r.no) + '</small></span><span class="dd-amt">' + _ddE(_ddMoney(r.amount, r.cur)) +
    (r.est > 0 && r.cur !== 'PHP' ? '<small>about ' + _ddE(_ddMoney(r.est)) + '</small>' : '') + '</span><span class="dd-res" role="status"></span></li>').join('');
  _ddId('ddSheetSum').textContent = ddSumText(p.sum, _ddMoney); _ddId('ddSheetT').textContent = 'Total';
  _ddId('ddSheetNo').textContent = 'Cancel'; _ddId('ddSheetNo').disabled = false;
  const go = _ddId('ddSheetGo'); go.hidden = false; go.disabled = false; go.textContent = _ddApproveWords(p);
  el.classList.add('open'); el.setAttribute('aria-hidden', 'false');
  go.focus();
}
function ddCloseSheet() {
  const S = DD.sheet, el = _ddId('ddSheet');
  if (!S) return;
  if (S.state === 'run') { S.stop = true; _ddId('ddSheetNo').disabled = true; _ddId('ddSheetNo').textContent = 'Stopping…'; return; }   // the one on its way finishes; the rest are not sent
  el.classList.remove('open'); el.setAttribute('aria-hidden', 'true');
  DD.sheet = null;
  if (S.from && S.from.focus && document.contains(S.from) && !_ddId('ddBar').inert) S.from.focus();
  else { const row = document.querySelector('#ddList .dd-row'); if (row) row.focus(); }
}
function _ddSay(no, ok, text) {
  const li = Array.from(_ddId('ddSheetList').children).filter(x => x.getAttribute('data-no') === no)[0];
  if (!li) return;
  li.className = ok == null ? 'now' : ok ? 'done' : 'not';
  li.querySelector('.dd-res').innerHTML = (ok ? DD_ICO.ok : '') + '<span>' + _ddE(text) + '</span>';
  if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
}

/** The confirm: read the list again, then one approval after another. Only "Approve" in the sheet gets here, once. */
async function ddApproveMany() {
  const S = DD.sheet;
  if (!S || S.state !== 'ask') return;   // a double tap finds it already running
  S.state = 'run';
  const go = _ddId('ddSheetGo'), no = _ddId('ddSheetNo');
  go.disabled = true; go.textContent = 'Checking the list…'; no.textContent = 'Stop';
  let now = null;
  try { now = await fetchFlow('getPaymentRequests', {}, { fresh: true }); } catch (e) { now = null; }
  if (!now || now.success === false || !Array.isArray(now.data)) {
    S.state = 'ask'; S.stop = false; go.disabled = false; go.textContent = _ddApproveWords({ n: S.rows.length, sum: ddSum(S.rows) }); no.disabled = false; no.textContent = 'Cancel';
    _ddId('ddSheetL').textContent = 'The list could not be read just now, so nothing was approved. Try again.';
    return;
  }
  const by = {}; now.data.forEach(x => { by[String(x.prNo)] = x; });
  const good = [];
  for (let i = 0; i < S.rows.length; i++) {
    const r = S.rows[i];
    if (S.stop) { _ddSay(r.no, false, 'Not sent. You stopped.'); continue; }
    const why = ddStillSame(r, by[r.no]);
    if (why) { _ddSay(r.no, false, 'Not approved. ' + why); continue; }
    go.textContent = 'Approving ' + (i + 1) + ' of ' + S.rows.length + '…';
    _ddSay(r.no, null, 'Approving…');
    let res = null;
    try { res = await postFlow('approvePaymentRequest', { prNo: r.no }); } catch (e) { res = null; }
    if (res && res.success) { good.push(r); delete DD.picked[r.no]; _ddSay(r.no, true, 'Approved'); }
    else _ddSay(r.no, false, res ? 'Not approved. ' + (res.message || 'The portal did not say why.') : 'No answer came back. It may have gone through: look at the list after this.');
  }
  S.state = 'end';
  go.hidden = true; no.disabled = false; no.textContent = 'Done'; no.focus();
  const bad = S.rows.length - good.length;
  _ddId('ddSheetH').textContent = bad ? good.length + ' approved, ' + bad + ' not' : ddPlural(good.length, 'payment') + ' approved';
  _ddId('ddSheetL').textContent = bad ? 'The ones not approved say why.' : '';
  _ddId('ddSheetSum').textContent = ddSumText(ddSum(good), _ddMoney); _ddId('ddSheetT').textContent = 'Approved';
  ddReload();
  if (!bad) { ddCloseSheet(); if (typeof hxToast === 'function') hxToast(ddPlural(good.length, 'payment') + ' approved, ' + ddSumText(ddSum(good), _ddMoney) + '.', { tone: 'ok' }); }
}

/* ── Money ──────────────────────────────────────────────────────────────────────────────────────── */

function _ddTile(href, label, value, note, o) {
  const x = o || {};
  return '<a class="dd-tile' + (x.late ? ' late' : '') + '" href="' + href + '"><span class="l">' + label + '</span><b class="v">' + value + '</b>' +
    (x.share != null ? '<span class="dd-meter" aria-hidden="true"><i style="transform:scaleX(' + Math.max(0, Math.min(1, x.share)).toFixed(4) + ')"></i></span>' : '') + '<span class="s">' + note + '</span></a>';
}
function ddDrawMoney() {
  const M = DD.money || {}, el = _ddId('ddMoney'), no = 'Could not be read';
  const ar = M.ar, ap = M.ap, s = M.sales, m = (v) => _ddE(_ddMoney(v)), whole = (v) => '₱' + Math.round(v).toLocaleString('en-US');
  el.innerHTML = (ar ? _ddTile('flow-ar-aging.html', 'Owed to us', m(ar.total), ar.n ? ddPlural(ar.n, 'open receivable') : 'Nothing open')
                   + _ddTile('flow-ar-aging.html?late=1', 'Over 60 days late', m(ar.late60), ar.late60N ? ddPlural(ar.late60N, 'receivable') + '. ' + ar.lateN + ' past due in all' : ar.lateN ? 'None, but ' + ar.lateN + ' past due' : 'None late', { late: ar.late60 > 0 })
                   : _ddTile('flow-ar-aging.html', 'Owed to us', '–', no) + _ddTile('flow-ar-aging.html?late=1', 'Over 60 days late', '–', no)) +
    (ap ? _ddTile('flow-ap-aging.html', 'We owe', m(ap.total), ap.n ? ddPlural(ap.n, 'open payable') + (ap.lateN ? ', ' + ap.lateN + ' past due' : '') : 'Nothing open') : _ddTile('flow-ap-aging.html', 'We owe', '–', no)) +
    (s ? _ddTile('sales-plan.html', 'Sales in ' + s.year, m(s.sold), (s.target ? Math.round(s.share * 100) + '% of the ' + whole(s.target) + ' target' : 'No target set') + (s.looseN ? '. ' + whole(s.loose) + ' more is in no one\'s plan' : ''), { share: s.target ? s.share : null })
       : _ddTile('sales-plan.html', 'Sales this year', M.salesRead ? '–' : '<span class="dd-wait" aria-label="Reading"></span>', M.salesRead ? no : 'Adding up the orders…'));
}

/* ── Team today ─────────────────────────────────────────────────────────────────────────────────── */

const _ddClock = (iso) => { const d = new Date(iso || ''); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }); };
function _ddCell(label, html, tone) { return '<td data-l="' + label + '"' + (tone ? ' class="' + tone + '"' : '') + '>' + html + '</td>'; }

function ddDrawTeam() {
  const T = DD.team, t = ddTeam({ clients: T.clients, reports: T.reports, board: T.board, chase: T.chase, hide: typeof flowHiddenNames === 'function' ? flowIsHidden : null }), el = _ddId('ddTeam');
  const wait = '<span class="dd-wait" aria-label="Reading"></span>', none = '<span class="dim">–</span>';
  const got = (k, html) => (T[k] === undefined ? wait : T[k] === null ? none : html());
  if (!t.reps.length) { el.innerHTML = T.reports === undefined ? '<div class="dh-skel"><i></i><i></i><i></i></div>' : '<p class="dd-fail quiet">The team could not be read just now.</p>'; return; }
  const rows = t.reps.map(r => {
    const c = r.clients, p = r.report || {}, a = r.time, q = r.chase;
    const time = !a || a.status === 'rest' ? ['Day off', 'dim'] : a.status === 'holiday' ? ['Holiday', 'dim'] : a.tin ? [(a.tout ? attClock(a.tin) + ' to ' + attClock(a.tout) : attClock(a.tin)) + (a.late ? ', late' : ''), a.late ? 'warn' : ''] : ['Not in yet', 'dim'];
    const rep = p.state === 'submitted' ? ['Sent ' + _ddClock(p.at), 'good'] : p.state === 'saved' ? ['Saved, not sent', p.late ? 'warn' : ''] : ['Not started', p.late ? 'warn' : 'dim'];
    return '<tr><th scope="row"><a href="team-daily-reports.html?person=' + encodeURIComponent('sales|' + r.name) + '">' + _ddE(r.name) + '</a></th>' +
      _ddCell('Clients today', got('clients', () => (T.starts ? 'Starts ' + _ddE(ddDay(T.starts)) : !c || !c.total ? (T.off ? 'Day off' : 'Not planned') : c.done + ' of ' + c.total + ' updated')), T.starts || (T.clients && (!c || !c.total)) ? 'dim' : '') +
      _ddCell('Daily report', got('reports', () => _ddE(rep[0])), T.reports ? rep[1] : '') +
      _ddCell('Time in', got('board', () => _ddE(time[0])), T.board ? time[1] : '') +
      _ddCell('To chase', got('chase', () => (q && q.n ? ddPlural(q.n, 'quotation') : 'None')), T.chase && !(q && q.n) ? 'dim' : '') + '</tr>';
  }).join('');
  const s = t.staff, bits = [];
  if (s.of) bits.push(s.inN + ' of ' + s.of + ' in' + (s.lateIn ? ', ' + s.lateIn + ' late' : ''));
  if (s.n) bits.push(s.sent === s.n ? 'every report sent' : s.sent + ' of ' + s.n + ' reports sent');
  el.innerHTML = '<table class="dd-team"><thead><tr><th scope="col">Rep</th><th scope="col">Clients today</th><th scope="col">Daily report</th><th scope="col">Time in</th><th scope="col">To chase</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    (bits.length ? '<p class="dd-staff"><b>Other staff</b><span>' + _ddE(bits.join('. ')) + '.' + (T.trial && T.board ? ' Time in is on trial.' : '') + '</span><a href="hr-dtr.html?view=taps">Time in</a><a href="team-daily-reports.html">Reports</a></p>' : '');
}

/* ── Payroll ────────────────────────────────────────────────────────────────────────────────────── */

function ddDrawPay() {
  const P = DD.pay || {}, el = _ddId('ddPay'), word = { approved: ['Approved', 'ok'], waiting: ['Waiting for approval', 'wait'], back: ['Sent back', 'bad'], none: ['Not sent for approval yet', ''] };
  const name = (p) => (p.slice(-1) === 'A' ? '1st' : '2nd') + ' cutoff of ' + DTR_MONTHS[parseInt(p.slice(5, 7), 10) - 1];
  const lines = (P.list || []).map(x => '<a class="dd-payrow" href="director-payroll.html?cutoff=' + x.period + '"><span class="dd-t"><b>' + name(x.period) + '</b><small>' + _ddE(dtrLabels(x.period).short) + (x.prev ? ', still to finish' : '') + '</small></span>' +
    '<span class="dd-chip ' + word[x.state][1] + '">' + word[x.state][0] + '</span><span class="dd-sum">' + (x.total ? _ddE(_ddMoney(x.total)) : '') + '</span><span class="dd-go">' + DD_ICO.go + '</span></a>').join('');
  let dtr = '';
  if (P.dtr) {
    const c = (st) => (P.dtr.data || []).filter(d => d.status === st).length, miss = (P.dtr.eligible || []).filter(e => !e.hasDtr).length;
    const bits = [[c('Filed'), 'filed'], [c('Confirmed'), 'confirmed'], [c('With employee'), 'with the employee'], [c('Correction asked'), 'to correct'], [c('Draft'), 'draft'], [miss, 'not started']].filter(x => x[0]).map(x => x[0] + ' ' + x[1]);
    dtr = '<a class="dd-payrow" href="hr-dtr.html?period=' + encodeURIComponent(P.dtr.period) + '"><span class="dd-t"><b>Daily time records</b><small>' + _ddE(dtrLabels(P.dtr.period).short) + '</small></span><span class="dd-dtr">' + _ddE(bits.join(', ') || 'None yet') + '</span><span class="dd-go">' + DD_ICO.go + '</span></a>';
  }
  el.innerHTML = (lines || '<p class="dd-fail quiet">The payroll approvals could not be read just now.</p>') + dtr;
}

/* ── one listener for the page ──────────────────────────────────────────────────────────────────── */

function ddWire() {
  _ddId('ddRefresh').addEventListener('click', () => ddLoad(true));
  _ddId('inbox').addEventListener('change', (e) => { const t = e.target.closest('[data-tick]'); if (t) ddTick(t.getAttribute('data-tick'), t.checked); });
  _ddId('inbox').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dd]');
    if (!b) return;
    const act = b.getAttribute('data-dd'), no = b.getAttribute('data-no'), kind = b.getAttribute('data-kind');
    if (act === 'open') { DD.open[kind] = !DD.open[kind]; _ddShow(_ddId('ddk-' + kind), DD.open[kind]); }
    else if (act === 'more') { DD.all[kind] = true; ddDrawNeeds(); }
    else if (act === 'all' || act === 'none') ddTickAll(act === 'all');
    else if (act === 'again') ddLoad(true);
    else if (act === 'docs') { const r = (_ddPayKind() || { rows: [] }).rows.filter(x => x.no === no)[0]; openDocsModal('Payment Request', no, no + (r ? ', ' + r.who : '')); }
    else if (act === 'reject') daReject('rejectPaymentRequest', no, 'prNo');
    else if (act === 'commview') daViewCommission(no);
    else if (act === 'commno') daReject('rejectCommissionRequest', no, 'commNo');
    else if (act === 'commok') ddApproveOne(no);
    else if (act === 'itinview') daViewItinerary(no);
    else if (act === 'itinno') daReject('rejectWeeklyItinerary', no, 'itineraryNo');
    else if (act === 'itinok') daApprove('approveWeeklyItinerary', no, 'itineraryNo');
  });
  _ddId('ddBarGo').addEventListener('click', (e) => ddAskApprove(e.currentTarget));
  _ddId('ddBarNo').addEventListener('click', () => ddTickAll(false));
  _ddId('ddSheetGo').addEventListener('click', ddApproveMany);
  _ddId('ddSheetNo').addEventListener('click', ddCloseSheet);
  const sh = _ddId('ddSheet');
  sh.addEventListener('click', (e) => { if (e.target === sh && DD.sheet && DD.sheet.state !== 'run') ddCloseSheet(); });
  sh.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (DD.sheet && DD.sheet.state !== 'run') ddCloseSheet(); return; }
    if (e.key !== 'Tab') return;
    const f = Array.from(sh.querySelectorAll('button')).filter(x => !x.hidden && !x.disabled), first = f[0], last = f[f.length - 1];
    if (!first) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
/** A commission stays one by one: he looks at the payments behind it, then this asks once. */
async function ddApproveOne(no) {
  const k = ((DD.needs && DD.needs.kinds) || []).filter(x => x.key === 'comm')[0], r = k && k.rows.filter(x => x.no === no)[0];
  if (!r || !(await hxConfirm('Approve ' + _ddMoney(r.amount) + ' commission for ' + r.who + '? (' + r.no + ')', { ok: 'Approve' }))) return;
  daApprove('approveCommissionRequest', no, 'commNo');
}
