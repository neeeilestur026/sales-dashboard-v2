/* admin-day.js — A449 (23 Dec 2026) · admin's Home (admin.html): Needs you, Orders on the way, Money, Team today, Recent activity.
 *
 * Neil's plan: admin opens Home and sees what to do next, in the order the work happens, on about two screens. This file
 * reads and draws; js/admin-day-model.js works out the jobs and the orders, js/director-day-model.js what is owed and the
 * team's lines, js/accounting-profit.js the year's profit (the very function of Profit by month). Nothing is approved here:
 * every button opens the page where the work is done.
 *
 * Drawing never moves what admin is on: an open job stays open, and a block is only written when what it says changed. */
const AD = { me: null, d: {}, needs: null, orders: null, money: {}, team: {}, act: undefined, open: {}, all: {}, loadedAt: 0, run: 0, busy: false, from: 0, readAt: 0, key: '' };

const _adE = (v) => (typeof hxEsc === 'function' ? hxEsc(v) : String(v == null ? '' : v));
const _adId = (id) => document.getElementById(id);
const _adMoney = (v, cur) => (typeof flowMoney === 'function' ? flowMoney(v, cur || 'PHP') : String(v));
const _adToday = () => (typeof flowToday === 'function' ? flowToday() : hxToday());
const _adMin = () => { const d = new Date(); return ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes(); };   // Manila, UTC+8
const _adClock = (at) => { const d = new Date(at || ''); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }); };
const AD_AWAY = 3 * 60000;   // back on this tab after this long: read again
const AD_ACTS = 5;           // activity lines before "Show all"
const AD_GO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const AD_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/* the old addresses inside Home: the profit report and the inventory list have their own page, the queues are Needs you */
if (typeof location !== 'undefined') {
  if (location.hash === '#profit') location.replace('profit-by-month.html');
  else if (location.hash === '#inventory') location.replace('flow-inventory.html');
  else if (location.hash === '#queues') try { history.replaceState(history.state, '', location.pathname + location.search + '#inbox'); } catch (e) {}
}

document.addEventListener('DOMContentLoaded', () => {
  if (!_adId('adJobs')) return;
  const s = requireAdmin();
  if (!s) return;
  AD.me = s;
  AD.key = 'hx_ad1:' + (s.username || s.name);
  renderNavbar('admin-home');
  _adId('greeting').innerHTML = getGreeting(s.name);
  if (typeof hxDatePill === 'function') hxDatePill();
  adWire();
  adFromCopy();
  adLoad();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - AD.loadedAt > AD_AWAY) adLoad(); });
});

/* ── the reads ──────────────────────────────────────────────────────────────────────────────────── */

const _adRows = (p, key) => Promise.resolve(p).then(r => (r && r.success !== false && Array.isArray(r[key || 'data']) ? r[key || 'data'] : null)).catch(() => null);

function adLoad(fresh) {
  const run = ++AD.run, at = Date.now();
  AD.loadedAt = at; AD.busy = true;
  adSayWhen();
  if (fresh && typeof _flowCacheClear === 'function') _flowCacheClear();
  return Promise.all([adLoadWork(run, fresh), adLoadTeam(run, fresh), adLoadActivity(run, fresh)].map(p => p.catch(() => null))).then(() => {
    if (run !== AD.run) return;   // a later load is on its way
    AD.busy = false; AD.readAt = at; AD.from = 0;
    adKeep();
    adSayWhen();
  });
}
/** Something was recorded elsewhere (js/collect-alert.js calls it): read again, quietly. */
function adReload() { if (AD.me) adLoad(true); }

/* A451 — FlowAPI 216 gives Home its blocks in small reads, shared with the bell (flowAdminDay, js/flow-api.js). A list that did
   not come that way (an older FlowAPI, a part that failed) is read from its own page's list, as before. */
const adAsk = (parts, fresh) => (typeof flowAdminDay === 'function' ? flowAdminDay(parts, { fresh: !!fresh }) : Promise.resolve({}));

/** The lists behind Needs you, Orders on the way and Money: the same reads, shared with the bell. */
function adLoadWork(run, fresh) {
  const d = {}, asks = { web: adAsk('web,work', fresh), orders: adAsk('orders', fresh), profit: adAsk('profit', fresh) };
  asks.work = asks.web;
  /** the list `key` of a part, else its own read */
  const from = (part, key, whole) => asks[part].catch(() => null).then(p => {
    if (!p || !p[part]) return whole();
    if (key === 'web') d.webStale = !!p.web.webStale;
    if (key === 'ap') d.apO2c = !!p.work.apO2c;
    return Array.isArray(p[part][key]) ? p[part][key] : null;
  });
  const list = (part, key, action) => from(part, key, () => _adRows(fetchFlow(action)));
  const reads = {
    web: from('web', 'web', () => Promise.resolve(postFlow('getWebRequests', {})).then(r => {
      if (!r || !r.success) return null;
      d.webStale = !!(r.health && r.health.stale);
      return (r.data || []).filter(x => x && x.status === 'New');
    }).catch(() => null)),
    prices: list('work', 'prices', 'getPricingRequests'), quotes: list('work', 'quotes', 'getQuotations'), prs: list('work', 'prs', 'getPaymentRequests'), ar: list('work', 'ar', 'getARAging'),
    sos: list('orders', 'sos', 'getSalesOrders'), pos: list('orders', 'pos', 'getPurchaseOrders'), recs: list('orders', 'recs', 'getReceiving'), invs: list('orders', 'invs', 'getInvoices'),
    ap: from('work', 'ap', () => Promise.resolve(fetchFlow('getAPAging')).then(r => { if (!r || r.success === false || !Array.isArray(r.data)) return null; d.apO2c = !!r.o2c; return r.data; }).catch(() => null)),
    stock: list('work', 'stock', 'getInventory'), ships: list('orders', 'ships', 'getShipments'), field: from('work', 'field', () => _adRows(postFlow('getFieldCollectionNotices', {}), 'items')),
    inc: typeof apiGetIncentivesToRecord === 'function' ? _adRows(apiGetIncentivesToRecord()) : Promise.resolve([]),
    exps: list('profit', 'exps', 'getExpenses'), costs: list('profit', 'costs', 'getSOCostDetails')
  };
  /* one drawing when everything is in; after two seconds each block follows what has come, so a slow read holds nothing back */
  let slow = false, soon = 0;
  const take = () => { soon = 0; if (run === AD.run) { AD.d = Object.assign({}, AD.from ? {} : AD.d, d); adWork(!slow); } };
  const timer = setTimeout(() => { slow = true; if (!AD.from) take(); }, 2000);   // the last copy stays on the screen until all of it is replaced
  return Promise.all(Object.keys(reads).map(k => reads[k].then(v => { d[k] = v; if (slow && !AD.from && !soon) soon = setTimeout(take, 250); })))
    .then(() => { clearTimeout(timer); clearTimeout(soon); if (run === AD.run) { AD.d = d; adWork(true); } });
}
function adWork() {
  const now = Date.now(), today = _adToday(), d = AD.d;
  AD.needs = adNeeds(d, now, today); AD.needs.stale = !!d.webStale;
  adDrawNeeds();
  AD.orders = adOrders(d, now, today); adDrawOrders();
  adMoney(); adDrawMoney();
}
function adMoney() {
  const d = AD.d, now = Date.now(), year = _adToday().slice(0, 4), M = {};
  M.ar = d.ar === undefined ? undefined : ddOwed(d.ar, now);
  M.ap = d.ap === undefined ? undefined : ddOwed(d.ap, now, { o2c: !!d.apO2c });
  const need = ['sos', 'invs', 'exps', 'costs', 'pos', 'recs'];
  if (need.every(k => Array.isArray(d[k]))) {
    const t = pnlTotals(pnlBuildMonths(year, { sos: d.sos, invs: d.invs, exps: d.exps, costDetails: d.costs, pos: d.pos, recs: d.recs }));
    M.net = { year, net: t.net, noCost: t.noCost, words: pnlNoCostWords(t) };
  } else M.net = need.some(k => d[k] === null) ? null : undefined;
  AD.money = M;
}

async function adLoadTeam(run, fresh) {
  const part = adAsk('team', fresh).then(p => p && p.team).catch(() => null);
  const day = _adToday(), was = AD.team && AD.team.day === day ? AD.team : {};   // what is on the screen stays until the new comes
  const T = Object.assign({}, was, { day });
  const put = (k, v) => { if (run !== AD.run) return; T[k] = v; AD.team = T; adDrawTeam(); };
  const roster = async () => {
    const keep = (list) => (list || []).filter(u => ['sales', 'accounting', 'leadgen', 'admin'].indexOf(String(u.role || '').toLowerCase()) >= 0);
    const users = typeof apiGetUsers === 'function' ? await apiGetUsers().then(r => keep((r && (r.data || r.users)) || [])).catch(() => []) : [];
    return users.length || typeof apiFetchEmailUsers !== 'function' ? users : apiFetchEmailUsers().then(r => keep(r && r.success ? r.users : [])).catch(() => []);
  };
  part.then(p => (p ? _flowHiddenKeep(flowHiddenParse(p.hiddenPeople)) : flowHiddenLoad())).then(() => { if (AD.team && AD.team.day) adDrawTeam(); }).catch(() => {});   // A446 — the names left out of the lists
  await Promise.all([
    /* who sent the daily report: read by admin from FlowAPI 216; before it the column is not there, and the roster still ties a rep to a login */
    Promise.all([roster(), part.then(p => (p ? (Array.isArray(p.reports) ? p.reports : null) : _adRows(postFlow('getProofReports', { kind: 'all', from: day, to: day }))))]).then(([users, rows]) => {
      T.reads = !!rows;
      put('reports', users.length || rows ? tdrGroups(users, rows || [], day, day, _adMin()) : null);
    }).catch(() => put('reports', null)),
    part.then(p => (p ? p.clients : postFlow('getClientDay', {}))).then(r => {
      if (!r || !r.success) return put('clients', null);
      T.starts = r.start && r.today < r.start ? r.start : '';   // counting starts later: say so instead of "0 of 0"
      T.off = !ctmWorkday(r.today, r);
      put('clients', T.starts ? (r.people || []).map(u => ({ user: u, updated: 0, total: 0 })) : ctmPeople(r.rows, r.people, r.today, r.today, r));
    }).catch(() => put('clients', null)),
    Promise.resolve(apiGetAttendance(day, day)).then(r => {
      T.trial = !!(r && r.start && r.today < r.start);
      put('board', r && r.success && r.on ? attBoard(r.today, r.people, r.rows, r.holidays, r.office, r.today) : null);
    }).catch(() => put('board', null))
  ]);
}

function adLoadActivity(run, fresh) {
  return adAsk('activity', fresh).then(p => (p && p.activity ? p.activity.rows : _adRows(fetchFlow('getActivityLog', { date: _adToday() })))).then(rows => {
    if (run !== AD.run) return;
    AD.act = rows && rows.slice(0, 60).map(e => ({ at: e.timestamp, user: e.user, action: e.action, module: e.module, ref: e.refNo }));
    adDrawActivity();
  });
}

/* ── the last copy, drawn at once and dated, while everything is read again ─────────────────────── */

function adFromCopy() {
  const c = typeof hxCopyRead === 'function' ? hxCopyRead(AD.key) : null, today = _adToday();
  if (!c || !c.needs) return;
  AD.from = c.at;
  AD.needs = c.needs; adDrawNeeds();
  if (c.orders && c.day === today) { AD.orders = c.orders; adDrawOrders(); }
  if (c.money) { AD.money = c.money; adDrawMoney(); }
  if (c.team && c.team.day === today) { AD.team = c.team; adDrawTeam(); }
  if (c.act && c.day === today) { AD.act = c.act; adDrawActivity(); }
}
function adKeep() {
  const N = AD.needs, M = AD.money, T = AD.team;
  if (!AD.key || !N || N.failed.length || N.loading.length || typeof hxCopyKeep !== 'function') return;   // a list that could not be read is never kept as an empty one
  const team = ddTrimTeam(T); if (team) { delete team.chase; team.reads = T.reads; }
  hxCopyKeep(AD.key, { at: AD.readAt, day: _adToday(), needs: adTrim(N), orders: AD.orders, money: M.ar && M.ap && M.net ? M : null, team, act: AD.act || null });
}
/** "As of 9:12 AM. Updating…" while the copy is shown, "Updated 9:14 AM" after. */
function adSayWhen() {
  const el = _adId('adWhen'), N = AD.needs;
  if (!el) return;
  el.textContent = AD.busy ? (AD.from ? 'As of ' + hxCopyWhen(AD.from) + '. Updating…' : AD.readAt ? 'Updating…' : '') : AD.readAt && N && !N.failed.length ? 'Updated ' + hxCopyWhen(AD.readAt) : '';
}

/* ── a row that opens in place (Needs you, Arriving this week, Late) ────────────────────────────── */

/** rows: [{ key, row (html), body (html), cls }], in order. Each is its own element, written only when it changed. */
function _adOpeners(host, rows) {
  const keep = {};
  rows.forEach((x, i) => {
    const id = 'adk-' + x.key; keep[id] = 1;
    let el = _adId(id);
    if (!el) {
      el = document.createElement('div'); el.id = id; el.className = 'dd-kind';
      el.innerHTML = '<h3 class="dd-h"><button type="button" class="dd-row" data-ad="open" data-key="' + x.key + '" aria-expanded="false" aria-controls="adb-' + x.key + '"></button></h3><div class="dd-body" id="adb-' + x.key + '"><div class="dd-in" inert></div></div>';
    }
    if (host.children[i] !== el) host.insertBefore(el, host.children[i] || null);
    const row = el.querySelector('.dd-row'), body = el.querySelector('.dd-in');
    if (row._h !== x.row) { row.innerHTML = x.row; row._h = x.row; }
    if (body._h !== x.body) { body.innerHTML = x.body; body._h = x.body; }
    _adShow(el, !!AD.open[x.key]);
  });
  Array.from(host.children).forEach(c => { if (!keep[c.id]) c.remove(); });
}
function _adShow(el, on) {
  el.classList.toggle('open', on);
  el.querySelector('.dd-row').setAttribute('aria-expanded', on ? 'true' : 'false');
  el.querySelector('.dd-in').inert = !on;   // a closed row's buttons are not reachable by keyboard
}
const _adRow = (n, title, note, sum, sumNote) => '<span class="dd-n">' + n + '</span><span class="dd-t"><b>' + title + '</b><small>' + _adE(note) + '</small></span>' +
  '<span class="dd-sum">' + (sum ? _adE(sum) + (sumNote ? '<small>' + _adE(sumNote) + '</small>' : '') : '') + '</span><span class="dd-go">' + AD_GO + '</span>';

/* ── Needs you ──────────────────────────────────────────────────────────────────────────────────── */

const _adWaits = (w, late) => (w == null ? '' : late ? ddPlural(w, 'day') + ' late' : w <= 0 ? 'Came today' : 'Waiting ' + ddWaitWord(w));
function _adItem(r, late) {
  const facts = [r.no, r.ref && 'for ' + r.ref, r.portion].filter(Boolean).join(', ');
  return '<li class="dd-item"><span class="dd-main"><span class="dd-who"><b>' + _adE(r.who) + '</b>' + (r.what ? '<span>' + _adE(r.what) + '</span>' : '') +
    '<small>' + _adE([facts, _adWaits(r.wait, late)].filter(Boolean).join('. ')) + '</small></span>' +
    (r.amount ? '<span class="dd-amt">' + _adE(_adMoney(r.amount, r.cur)) + (r.est > 0 && r.cur !== 'PHP' ? '<small>about ' + _adE(_adMoney(r.est)) + '</small>' : '') + '</span>' : '') + '</span>' +
    '<span class="dd-acts"><a class="dd-btn" href="' + _adE(r.href) + '" aria-label="' + _adE(r.act + ': ' + [r.who, r.no].filter(Boolean).join(', ')) + '">' + _adE(r.act) + '</a></span></li>';
}
function _adBody(j) {
  const p = adPick(j, AD.all[j.key]), many = j.kinds.length > 1;
  const link = (k) => '<a href="' + _adE(k.href) + '">' + _adE(k.all) + '</a>';
  return p.kinds.map(x => (many ? '<div class="ad-kh"><h4>' + _adE(x.kind.title) + ' <span>' + x.kind.n + '</span></h4>' + link(x.kind) + '</div>' : '') +
    '<ul class="dd-items">' + x.rows.map(r => _adItem(r, x.kind.late)).join('') + '</ul>').join('') +
    '<p class="dd-foot">' + (p.more ? '<button type="button" class="dd-link" data-ad="more" data-key="' + j.key + '">Show the other ' + p.more + '</button>' : '') +
    (p.rest ? '<span>' + p.rest + ' more on ' + (many ? 'their pages' : 'its page') + '</span>' : '') + (many ? '' : link(j.kinds[0])) + '</p>';
}
function _adNote(j) {
  return j.says + (j.wait > 0 ? '. Longest wait ' + ddWaitWord(j.wait) : j.lateDays > 0 ? '. The oldest is ' + ddPlural(j.lateDays, 'day') + ' late' : '');
}
function adDrawNeeds() {
  const N = AD.needs, busy = N.loading.length;
  if (!_adId('adList')) _adId('adJobs').innerHTML = '<div id="adList"></div><div id="adSaid"></div>';
  _adId('adNeedsN').textContent = N.total ? ddPlural(N.total, 'thing') + ' waiting' : '';
  _adOpeners(_adId('adList'), N.jobs.map(j => ({ key: j.key, row: _adRow(j.n, _adE(j.title), _adNote(j), j.sum && (j.sum.php || Object.keys(j.sum.other).length) ? ddSumText(j.sum, _adMoney) : '', j.sumNote), body: _adBody(j) })));
  _adId('adSaid').innerHTML =
    (N.stale ? '<p class="dd-fail" role="alert">Website requests are not reaching the portal. <a href="website-requests.html">Check the connection</a></p>' : '') +
    (N.failed.length ? '<p class="dd-fail" role="alert">Could not read the ' + _adE(N.failed.join(', ')) + '. <button type="button" class="dd-link" data-ad="again">Try again</button></p>' : '') +
    (busy ? '<p class="dd-fail quiet">Still reading the ' + _adE(N.loading.join(', ')) + '…</p>' : '') +
    (!N.total && !busy && !N.failed.length ? '<p class="dd-zero">' + AD_OK + '<span><b>Nothing is waiting for you.</b>New work shows here as it comes.</span></p>' : '');
  _adId('inbox').setAttribute('aria-busy', busy ? 'true' : 'false');
}

/* ── Orders on the way ──────────────────────────────────────────────────────────────────────────── */

function _adShip(s, late) {
  return '<li class="dd-item"><span class="dd-main"><span class="dd-who"><b>' + _adE(s.who) + '</b>' + (s.what ? '<span>' + _adE(s.what) + '</span>' : '') +
    '<small>' + _adE([s.so, s.po, s.status].filter(Boolean).join(', ')) + '</small></span>' +
    '<span class="dd-amt ad-eta">' + _adE(ddDay(s.eta)) + '<small' + (late ? ' class="bad"' : '') + '>' + (late ? ddPlural(s.days, 'day') + ' late' : s.days === 0 ? 'today' : 'in ' + ddPlural(-s.days, 'day')) + '</small></span></span>' +
    '<span class="dd-acts"><a class="dd-btn" href="' + _adE(s.href) + '" aria-label="' + _adE('Open the shipment of ' + s.who) + '">Open</a></span></li>';
}
function adDrawOrders() {
  const O = AD.orders, el = _adId('adOrders'), d = AD.d;
  if (!O) {
    const bad = ['sos', 'pos', 'recs', 'invs'].some(k => d[k] === null);
    if (bad) el.innerHTML = '<p class="dd-fail">The orders could not be read just now. <button type="button" class="dd-link" data-ad="again">Try again</button></p>';
    return;   // still reading: the skeleton stays
  }
  if (!_adId('adWay')) el.innerHTML = '<div id="adWay"></div><div id="adWaySaid"></div><div id="adSteps"></div>';
  const cap = (list) => list.slice(0, AD_MOST), foot = (list) => '<p class="dd-foot">' + (list.length > AD_MOST ? '<span>' + (list.length - AD_MOST) + ' more on Shipments</span>' : '') + '<a href="flow-shipments.html">Open shipments</a></p>';
  const rows = [];
  if (O.arriving.length) rows.push({ key: 'arriving', row: _adRow(O.arriving.length, 'Arriving this week', 'Next: ' + O.arriving[0].who + ', ' + ddDay(O.arriving[0].eta)), body: '<ul class="dd-items">' + cap(O.arriving).map(s => _adShip(s)).join('') + '</ul>' + foot(O.arriving) });
  if (O.late.length) rows.push({ key: 'late', row: _adRow(O.late.length, 'Late', 'Longest: ' + O.late[0].who + ', ' + ddPlural(O.late[0].days, 'day') + ' past its arrival date'), body: '<ul class="dd-items">' + cap(O.late).map(s => _adShip(s, true)).join('') + '</ul>' + foot(O.late) });
  _adOpeners(_adId('adWay'), rows);
  _adId('adWaySaid').innerHTML = (O.ships ? (rows.length ? '' : '<p class="ad-quiet">Nothing is set to arrive this week, and nothing is late.</p>') : '<p class="dd-fail">The shipments could not be read just now.</p>') +
    (O.none ? '<p class="ad-quiet">' + (O.none === 1 ? '1 open shipment has' : O.none + ' open shipments have') + ' no arrival date yet. <a href="flow-shipments.html">Add the dates</a></p>' : '');
  _adId('adSteps').innerHTML = O.steps ? '<ol class="ad-steps" aria-label="Open orders by the step they wait at">' + O.steps.map(s => '<li><a href="' + s.href + '"><b>' + s.n + '</b><span>' + s.label + '</span></a></li>').join('') + '</ol>' : '';
}

/* ── Money ──────────────────────────────────────────────────────────────────────────────────────── */

function _adTile(href, label, value, note, late) {
  return '<a class="dd-tile' + (late ? ' late' : '') + '" href="' + href + '"><span class="l">' + label + '</span><b class="v">' + value + '</b><span class="s">' + note + '</span></a>';
}
function adDrawMoney() {
  const M = AD.money, m = (v) => _adE(_adMoney(v)), dash = (v) => (v === undefined ? '<span class="dd-wait" aria-label="Reading"></span>' : '–'), why = (v) => (v === undefined ? 'Reading…' : 'Could not be read');
  const ar = M.ar, ap = M.ap, p = M.net, html =
    (ar ? _adTile('flow-ar-aging.html', 'Owed to us', m(ar.total), ar.n ? ddPlural(ar.n, 'open receivable') : 'Nothing open') +
          _adTile('flow-ar-aging.html?late=1', 'Over 60 days late', m(ar.late60), ar.late60N ? ddPlural(ar.late60N, 'receivable') + '. ' + ar.lateN + ' past due in all' : ar.lateN ? 'None, but ' + ar.lateN + ' past due' : 'None late', ar.late60 > 0)
        : _adTile('flow-ar-aging.html', 'Owed to us', dash(ar), why(ar)) + _adTile('flow-ar-aging.html?late=1', 'Over 60 days late', dash(ar), why(ar))) +
    (ap ? _adTile('flow-ap-aging.html', 'We owe', m(ap.total), ap.n ? ddPlural(ap.n, 'open bill') + (ap.lateN ? ', ' + ap.lateN + ' past due' : '') : 'Nothing open') : _adTile('flow-ap-aging.html', 'We owe', dash(ap), why(ap))) +
    (p ? _adTile('profit-by-month.html', 'Net profit in ' + p.year, m(p.net), p.words ? _adE(p.words) : 'After every cost and expense') : _adTile('profit-by-month.html', 'Net profit this year', dash(p), why(p)));
  const el = _adId('adMoney');
  if (el._h !== html) { el.innerHTML = html; el._h = html; }
}

/* ── Team today ─────────────────────────────────────────────────────────────────────────────────── */

function _adCell(label, html, tone) { return '<td data-l="' + label + '"' + (tone ? ' class="' + tone + '"' : '') + '>' + html + '</td>'; }
function adDrawTeam() {
  const T = AD.team, el = _adId('adTeam'), names = T.clients && T.clients.length ? T.clients : undefined;
  const t = ddTeam({ clients: names, reports: T.reports, board: T.board, hide: typeof flowHiddenNames === 'function' ? flowIsHidden : null });
  const wait = '<span class="dd-wait" aria-label="Reading"></span>', none = '<span class="dim">–</span>';
  const got = (k, html) => (T[k] === undefined ? wait : T[k] === null ? none : html());
  if (!t.reps.length) { if (T.reports !== undefined && T.clients !== undefined) el.innerHTML = '<p class="dd-fail quiet">The team could not be read just now.</p>'; return; }
  const link = (n) => (T.reads ? 'team-daily-reports.html?person=' + encodeURIComponent('sales|' + n) : 'clients-today.html?user=' + encodeURIComponent(n));
  const rows = t.reps.map(r => {
    const c = r.clients, p = r.report || {}, a = r.time;
    const time = !a || a.status === 'rest' ? ['Day off', 'dim'] : a.status === 'holiday' ? ['Holiday', 'dim'] : a.tin ? [(a.tout ? attClock(a.tin) + ' to ' + attClock(a.tout) : attClock(a.tin)) + (a.late ? ', late' : ''), a.late ? 'warn' : ''] : ['Not in yet', 'dim'];
    const rep = p.state === 'submitted' ? ['Sent ' + _adClock(p.at), 'good'] : p.state === 'saved' ? ['Saved, not sent', p.late ? 'warn' : ''] : ['Not started', p.late ? 'warn' : 'dim'];
    return '<tr><th scope="row"><a href="' + link(r.name) + '">' + _adE(r.name) + '</a></th>' +
      _adCell('Clients today', got('clients', () => (T.starts ? 'Starts ' + _adE(ddDay(T.starts)) : !c || !c.total ? (T.off ? 'Day off' : 'Not planned') : c.done + ' of ' + c.total + ' updated')), T.starts || (T.clients && (!c || !c.total)) ? 'dim' : '') +
      (T.reads ? _adCell('Daily report', got('reports', () => _adE(rep[0])), T.reports ? rep[1] : '') : '') +
      _adCell('Time in', got('board', () => _adE(time[0])), T.board ? time[1] : '') + '</tr>';
  }).join('');
  const s = t.staff, bits = [];
  if (s.of) bits.push(s.inN + ' of ' + s.of + ' in' + (s.lateIn ? ', ' + s.lateIn + ' late' : ''));
  if (T.reads && s.n) bits.push(s.sent === s.n ? 'every report sent' : s.sent + ' of ' + s.n + ' reports sent');
  const html = '<table class="dd-team"><thead><tr><th scope="col">Rep</th><th scope="col">Clients today</th>' + (T.reads ? '<th scope="col">Daily report</th>' : '') + '<th scope="col">Time in</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    (bits.length ? '<p class="dd-staff"><b>Other staff</b><span>' + _adE(bits.join('. ')) + '.' + (T.trial && T.board ? ' Time in is on trial.' : '') + '</span><a href="hr-dtr.html?view=taps">Time in</a>' + (T.reads ? '<a href="team-daily-reports.html">Reports</a>' : '') + '</p>' : '');
  if (el._h !== html) { el.innerHTML = html; el._h = html; }
}

/* ── Recent activity ────────────────────────────────────────────────────────────────────────────── */

function adDrawActivity() {
  const el = _adId('adActivity'), A = AD.act;
  if (A === undefined) return;
  if (A === null) { el.innerHTML = '<p class="dd-fail quiet">The activity could not be read just now.</p>'; return; }
  if (!A.length) { el.innerHTML = '<p class="ad-quiet">Nothing was recorded yet today.</p>'; return; }
  const few = A.length > AD_ACTS && !AD.all.activity;
  el.innerHTML = '<ul class="ad-acts">' + (few ? A.slice(0, AD_ACTS) : A).map(e => '<li><span><b>' + _adE(e.user || 'The portal') + '</b> ' + _adE(String(e.action || '').toLowerCase()) + ' ' + _adE(e.module) + (e.ref ? ' <span class="r">' + _adE(e.ref) + '</span>' : '') + '</span><time>' + _adE(_adClock(e.at)) + '</time></li>').join('') + '</ul>' +
    (few ? '<p class="ad-more"><button type="button" class="dd-link" data-ad="more" data-key="activity">Show all ' + A.length + '</button></p>' : '');
}

/* ── one listener for the page ──────────────────────────────────────────────────────────────────── */

function adWire() {
  _adId('adRefresh').addEventListener('click', () => adLoad(true));
  _adId('adHome').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ad]');
    if (!b) return;
    const act = b.getAttribute('data-ad'), key = b.getAttribute('data-key');
    if (act === 'open') { AD.open[key] = !AD.open[key]; _adShow(_adId('adk-' + key), AD.open[key]); }
    else if (act === 'more') { AD.all[key] = true; if (key === 'activity') adDrawActivity(); else adDrawNeeds(); }
    else if (act === 'again') adLoad(true);
  });
}
