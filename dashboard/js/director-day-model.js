/* director-day-model.js — A444 · what the director's home says, worked out from what was read (js/director-day.js reads and
 * draws). Pure: no page, no network, no clock of its own (now is given), so tests/flow/director-day.js runs it as it is.
 *
 *   ddNeeds   what waits on him, one entry per kind, longest wait first. A kind with nothing waiting is not there.
 *   ddOwed    what clients owe us and what we owe: the same rule as the AR aging and AP aging pages (the test compares them).
 *   ddSales   the year's sales against the year's targets, as the Sales plan's team table counts them.
 *   ddTeam    one line per rep, and the other staff in one line.
 *   ddPay     the cutoff payroll is on, and the one before when that one is still not approved.
 *
 * A read that failed is null and one still on its way is undefined, and both are said (ddNeeds().failed, .loading):
 * "nothing waits on you" is never a guess. */

var DD_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DD_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function _ddN(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
function _ddS(v) { return String(v == null ? '' : v).trim(); }
function _ddLow(v) { return _ddS(v).toLowerCase(); }
function _ddCur(x) { return typeof flowPrAmountCur === 'function' ? flowPrAmountCur(x) : (_ddS(x && x.currency) || 'PHP').toUpperCase(); }
function ddPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

/** Whole days a record has waited; null when its date is not known. */
function ddWait(at, now) {
  var t = Date.parse(at || '');
  return isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86400000));
}
function ddWaitWord(d) { return d == null ? '' : d <= 0 ? 'today' : ddPlural(d, 'day'); }
/** "Wed 26 Nov" from a yyyy-mm-dd day (the day itself, not a moment, so read in UTC). */
function ddDay(ymd) {
  var d = new Date(_ddS(ymd).slice(0, 10) + 'T00:00:00Z');
  return isNaN(d) ? _ddS(ymd) : DD_DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + DD_MON[d.getUTCMonth()];
}

/** Money that may be in several currencies: the pesos added up, every other currency beside them, never converted. */
function ddSum(rows) {
  var t = { php: 0, other: {} };
  (rows || []).forEach(function (r) { if (r.cur && r.cur !== 'PHP') t.other[r.cur] = (t.other[r.cur] || 0) + r.amount; else t.php += r.amount; });
  return t;
}
function ddSumText(t, money) {
  var parts = [];
  if (t.php || !Object.keys(t.other).length) parts.push(money(t.php, 'PHP'));
  Object.keys(t.other).sort().forEach(function (c) { parts.push(money(t.other[c], c)); });
  return parts.join(' + ');
}

/* ── what needs him ─────────────────────────────────────────────────────────────────────────────── */

function ddPayment(x, now) {
  var type = _ddS(x.type) === 'Other' ? 'Other' : 'PO';
  return { no: _ddS(x.prNo), who: _ddS(x.payee || x.supplier) || 'No payee', what: _ddS(x.purpose) || (x.poNo ? 'For ' + _ddS(x.poNo) : 'No purpose written'),
           ref: x.poNo && type === 'PO' ? _ddS(x.poNo) : '', portion: _ddS(x.paymentPortion), amount: _ddN(x.amount), cur: _ddCur(x), est: _ddCur(x) !== 'PHP' ? _ddN(x.amountPHPEst) : 0,
           type: type, method: _ddS(x.paymentMethod), by: _ddS(x.createdBy), wait: ddWait(x.acctApprovedAt || x.createdAt, now), status: _ddS(x.status) };
}
/** Who releases which payment is flowPayOwns (js/flow-api.js), the one rule the server mirrors. */
function _ddMine(x) { return typeof flowPayOwns === 'function' ? flowPayOwns(x.paymentMethod, 'director') : _ddLow(x.paymentMethod) !== 'telegraphic transfer'; }

/** d: { prs, pos, visits, comms, commPay, prices, travel, itins }, each the rows read (null: failed, undefined: on its way).
 *  → { kinds: [{ key, title, n, sum, wait, rows }], total, failed: [names], loading: [names] } */
function ddNeeds(d, now, today) {
  var kinds = [], failed = [], loading = [];
  var longest = function (rows) { return rows.reduce(function (m, r) { return r.wait != null && r.wait > m ? r.wait : m; }, -1); };
  var add = function (key, title, rows, money) {
    if (!rows.length) return;
    rows.sort(function (a, b) { return (b.wait == null ? -1 : b.wait) - (a.wait == null ? -1 : a.wait); });
    var w = longest(rows);
    kinds.push({ key: key, title: title, n: rows.reduce(function (t, r) { return t + (r.count || 1); }, 0), sum: money ? ddSum(rows) : null, wait: w < 0 ? null : w, rows: rows });
  };
  var read = function (name, rows) { if (rows == null) { (rows === null ? failed : loading).push(name); return []; } return rows; };
  var is = function (st) { return function (x) { return x && _ddS(x.status) === st; }; };

  var prs = read('payment requests', d.prs);
  /* 'Pending Final' is the old last step: still his while he has not signed it (the bell counts it the same way) */
  add('pay', 'Payments to approve', prs.filter(function (x) { return is('Pending Director')(x) || (is('Pending Final')(x) && !x.dirApprovedBy); }).map(function (x) { return ddPayment(x, now); }), true);
  add('topay', 'Payments to make', prs.filter(function (x) { return is('Approved')(x) && _ddMine(x); }).map(function (x) {
    var r = ddPayment(x, now); r.wait = ddWait(x.dirApprovedAt || x.updatedAt || x.createdAt, now); return r; }), true);
  add('po', 'Purchase orders to approve', read('purchase orders', d.pos).filter(is('Pending Management')).map(function (x) {
    return { no: _ddS(x.poNo), who: _ddS(x.supplier) || 'No supplier', what: x.soNo ? 'For ' + _ddS(x.soNo) : '', amount: _ddN(x.total), cur: (_ddS(x.currency) || 'PHP').toUpperCase(),
             est: _ddN(x.totalPHP), by: _ddS(x.createdBy), wait: ddWait(x.createdAt || x.date, now) }; }), true);

  /* one row per rep, each to its visit when there is one, to the page's Waiting list when there are several */
  var byRep = {};
  read('client visits', d.visits).filter(is('Pending Director')).forEach(function (x) { var k = _ddS(x.user); (byRep[k] = byRep[k] || []).push(x); });
  add('visits', 'Client visits to approve', Object.keys(byRep).map(function (rep) {
    var list = byRep[rep].slice().sort(function (a, b) { return _ddS(a.date).localeCompare(_ddS(b.date)) || _ddS(a.time).localeCompare(_ddS(b.time)); });
    var cos = list.map(function (x) { return _ddS(x.company); }).filter(function (c, i, all) { return c && all.indexOf(c) === i; });
    var first = list[0], last = list[list.length - 1];
    var since = list.map(function (x) { return x.submittedAt || x.updatedAt || x.createdAt; }).filter(Boolean).sort()[0];
    return { no: list.length === 1 ? _ddS(first.visitPlanNo) : '', who: rep, count: list.length, amount: 0, cur: 'PHP', wait: ddWait(since, now),
             what: cos.slice(0, 3).join(', ') + (cos.length > 3 ? ' and ' + (cos.length - 3) + ' more' : ''),
             when: first.date === last.date ? ddDay(first.date) : ddDay(first.date) + ' to ' + ddDay(last.date) };
  }));

  add('comm', 'Commissions to approve', read('commissions', d.comms).filter(is('Pending Director')).map(function (x) {
    return { no: _ddS(x.commNo), who: _ddS(x.salesperson), what: [_ddS(x.soNo), _ddS(x.customer)].filter(Boolean).join(', '), amount: _ddN(x.netPayable), cur: 'PHP', base: _ddN(x.base),
             note: _ddS(x.coverageNote), bad: /OVER-COLLECTED/.test(x.coverageNote || ''), warn: /PARTIAL/.test(x.coverageNote || ''), wait: ddWait(x.createdAt || x.submittedAt, now) }; }), true);
  add('commpay', 'Commissions for the next cutoff', read('approved commissions', d.commPay).filter(function (x) { return is('Approved')(x) && !x.releasedAt; }).map(function (x) {
    return { no: _ddS(x.commNo), who: _ddS(x.salesperson), what: [_ddS(x.soNo), _ddS(x.customer)].filter(Boolean).join(', '), amount: _ddN(x.netPayable), cur: 'PHP', wait: ddWait(x.mgmtApprovedAt || x.updatedAt || x.createdAt, now) }; }), true);
  add('price', 'Final prices to set', read('pricing requests', d.prices).filter(function (x) { return is('For Mgmt Pricing')(x) && !x.archived; }).map(function (x) {
    var n = (x.items || []).length;
    return { no: _ddS(x.prNo), who: _ddS(x.customer) || 'No client', what: [_ddS(x.salesperson || x.requestedBy), n ? ddPlural(n, 'item') : ''].filter(Boolean).join(', '), amount: 0, cur: 'PHP', wait: ddWait(x.lastUpdate || x.date, now) }; }));
  add('travel', 'Travel reports to sign', read('travel reports', d.travel).filter(is('Pending Director')).map(function (x) {
    return { no: _ddS(x.travNo), who: _ddS(x.user), what: [_ddS(x.purpose), x.weekStart ? ddDay(x.weekStart) + ' to ' + ddDay(x.weekEnd) : ''].filter(Boolean).join(', '), amount: _ddN(x.totalSpent), cur: 'PHP', wait: ddWait(x.acctApprovedAt || x.submittedAt || x.createdAt, now) }; }), true);
  /* the old weekly itinerary: only while its week is not over. A past week needs no decision (Neil, 23 Dec 2026). */
  add('itin', 'Weekly itineraries to approve', read('weekly itineraries', d.itins).filter(function (x) { return is('Pending Director')(x) && _ddS(x.weekEnd).slice(0, 10) >= today; }).map(function (x) {
    return { no: _ddS(x.itineraryNo), who: _ddS(x.user), what: ddPlural((x.items || []).length, 'visit') + ', ' + ddDay(x.weekStart) + ' to ' + ddDay(x.weekEnd), amount: 0, cur: 'PHP', wait: ddWait(x.createdAt, now) }; }));

  return { kinds: kinds, total: kinds.reduce(function (t, k) { return t + k.n; }, 0), failed: failed, loading: loading };
}

/* ── A447 · the last copy (js/director-day.js keeps it in this browser and draws it at once) ─────────────────────── */

/** Every list was read (nothing failed, nothing still on its way). */
function ddWhole(d) { return !!d && ['prs', 'pos', 'prices', 'itins', 'visits', 'travel', 'comms', 'commPay'].every(function (k) { return Array.isArray(d[k]); }); }
/** Only the rows that can wait on him, and never an account number: ddNeeds says the same from this as from the whole lists. */
function ddTrim(d) {
  var of = function (rows, sts, more) { return rows.filter(function (x) { return x && sts.indexOf(_ddS(x.status)) >= 0 && (!more || more(x)); }); };
  return { prs: of(d.prs, ['Pending Director', 'Pending Final', 'Approved']).map(function (x) { var r = {}; Object.keys(x).forEach(function (k) { if (!/bank|account(name|no|number)|swift|iban/i.test(k)) r[k] = x[k]; }); return r; }),
    pos: of(d.pos, ['Pending Management']).map(function (x) { return { poNo: x.poNo, soNo: x.soNo, date: x.date, supplier: x.supplier, currency: x.currency, total: x.total, totalPHP: x.totalPHP, status: x.status, createdBy: x.createdBy, createdAt: x.createdAt }; }),
    prices: of(d.prices, ['For Mgmt Pricing'], function (x) { return !x.archived; }).map(function (x) { return { prNo: x.prNo, status: x.status, salesperson: x.salesperson, requestedBy: x.requestedBy, customer: x.customer, date: x.date, lastUpdate: x.lastUpdate, items: (x.items || []).map(function () { return 1; }) }; }),
    itins: of(d.itins, ['Pending Director']), visits: of(d.visits, ['Pending Director']), travel: of(d.travel, ['Pending Director']), comms: of(d.comms, ['Pending Director']),
    commPay: of(d.commPay, ['Approved'], function (x) { return !x.releasedAt; }) };
}
function ddTrimTeam(T) {
  if (!T || !T.day) return null;
  return { day: T.day, starts: T.starts, off: T.off, trial: T.trial, chase: T.chase || undefined,
    clients: T.clients ? T.clients.map(function (p) { return { user: p.user, updated: p.updated, total: p.total }; }) : undefined,
    reports: T.reports ? T.reports.map(function (g) { return { key: g.key, people: g.people.map(function (p) { return { name: p.name, username: p.username, inRoster: p.inRoster, state: p.state, at: p.at, late: p.late }; }) }; }) : undefined,
    board: T.board ? { list: T.board.list.map(function (x) { return { username: x.username, name: x.name, status: x.status, tin: x.tin, tout: x.tout, late: x.late, expected: x.expected }; }) } : undefined };
}
function ddTrimPay(P) {
  return { cur: P.cur, list: P.list, dtr: P.dtr ? { period: P.dtr.period, data: (P.dtr.data || []).map(function (x) { return { status: x.status }; }), eligible: (P.dtr.eligible || []).map(function (e) { return { hasDtr: e.hasDtr }; }) } : null };
}

/** The ticked payments as one sentence and one list: { rows, n, sum }. A ticked number that is no longer waiting drops out. */
function ddPicked(kind, picked) {
  var rows = ((kind && kind.rows) || []).filter(function (r) { return picked[r.no]; });
  return { rows: rows, n: rows.length, sum: ddSum(rows) };
}
/** Before each approval: is this payment, as it is on the sheet now, still the one he ticked? '' = yes, else why not. */
function ddStillSame(row, fresh) {
  if (!fresh) return 'It is no longer in the list.';
  if (_ddS(fresh.status) !== row.status) {
    var st = _ddS(fresh.status);
    return st === 'Approved' || st === 'Paid' ? 'Already ' + st.toLowerCase() + (fresh.dirApprovedBy ? ' by ' + _ddS(fresh.dirApprovedBy) : '') + '.' : 'It is now "' + st + '".';
  }
  if (Math.abs(_ddN(fresh.amount) - row.amount) > 0.004 || _ddCur(fresh) !== row.cur) return 'The amount changed. Look at it again.';
  if ((_ddS(fresh.payee || fresh.supplier) || 'No payee') !== row.who) return 'The payee changed. Look at it again.';
  return '';
}

/* ── the money ──────────────────────────────────────────────────────────────────────────────────── */

/** rows of getARAging / getAPAging → { total, n, late, lateN, late60, late60N } (pesos). Open = not marked paid; late = past
 *  its due date. ap: { o2c } for payables, where an overpaid one never makes the total smaller. */
function ddOwed(rows, now, ap) {
  var t = { total: 0, n: 0, late: 0, lateN: 0, late60: 0, late60N: 0 };
  if (!rows) return null;
  rows.forEach(function (r) {
    if (_ddLow(r.status) === 'paid') return;
    var out = ap ? _ddN(r.amountPHP) - _ddN(r.paidPHP) : _ddN(r.outstanding);
    if (ap && ap.o2c) out = Math.max(0, out);
    t.n++; t.total += out;
    var day = typeof flowDate === 'function' ? flowDate(r.dueDate) : _ddS(r.dueDate).slice(0, 10), due = r.dueDate ? new Date(day) : null;
    var days = due && !isNaN(due) ? Math.floor((now - due) / 86400000) : 0;
    if (days > 0) { t.late += out; t.lateN++; }
    if (days > 60) { t.late60 += out; t.late60N++; }
  });
  return t;
}
/** getSalesPlan {all} → { year, sold, target, share, orders, loose, looseN } or null. loose = orders in no one's plan. */
function ddSales(r) {
  if (!r || !r.success || !r.all) return null;
  var s = { year: r.year, sold: 0, target: 0, share: null, orders: 0, loose: 0, looseN: 0 };
  (r.people || []).forEach(function (p) { s.sold += _ddN(p.ytd); s.orders += _ddN(p.orders); s.target += _ddN(p.plan && p.plan.annual); });
  (r.unassigned || []).forEach(function (x) { s.loose += _ddN(x.amount); s.looseN++; });
  s.share = s.target > 0 ? s.sold / s.target : null;
  return s;
}

/* ── the team ───────────────────────────────────────────────────────────────────────────────────── */

/** o: { clients: ctmPeople rows | null, reports: tdrGroups | null, board: attBoard | null, chase: { rep: { n, value } } | null,
 *       hide: (name) => true for a name left out of the lists (A446), nowMin }
 *  → { reps: [{ name, clients, report, time, chase }], staff: { n, reports, expected, inNow, late, names } } */
function ddTeam(o) {
  var show = function (n) { return _ddS(n) && !(o.hide && o.hide(n)); }, reps = [], by = {};
  var rep = function (name) {
    var k = _ddLow(name); if (!show(name)) return null;
    if (!by[k]) { by[k] = { name: _ddS(name), clients: null, report: null, time: null, chase: null }; reps.push(by[k]); }
    return by[k];
  };
  var groups = o.reports || [], sales = groups.filter(function (g) { return g.key === 'sales'; })[0];
  /* the reps are the sales logins; without the report list, the ones Clients for today knows */
  if (sales) sales.people.forEach(function (p) { if (p.inRoster !== false) rep(p.name); });
  else (o.clients || []).forEach(function (p) { rep(p.user); });
  (o.clients || []).forEach(function (p) { var r = by[_ddLow(p.user)]; if (r) r.clients = { done: p.updated, total: p.total }; });
  if (sales) sales.people.forEach(function (p) { var r = by[_ddLow(p.name)]; if (r) { r.report = { state: p.state, at: p.at, late: p.late }; r.username = p.username; } });
  Object.keys(o.chase || {}).forEach(function (k) { var r = by[_ddLow(k)]; if (r) r.chase = o.chase[k]; });
  if (o.chase) reps.forEach(function (r) { if (!r.chase) r.chase = { n: 0, value: 0 }; });

  var others = [], users = {};
  groups.forEach(function (g) { if (g.key !== 'sales') g.people.forEach(function (p) { if (show(p.name) && p.inRoster !== false) others.push(p); }); });
  reps.forEach(function (r) { if (r.username) users[_ddLow(r.username)] = r; });
  var staff = { n: others.length, sent: others.filter(function (p) { return p.state === 'submitted'; }).length, wait: others.filter(function (p) { return p.state !== 'submitted'; }).map(function (p) { return p.name; }),
                late: others.some(function (p) { return p.late; }), of: 0, inN: 0, lateIn: 0 };
  ((o.board && o.board.list) || []).forEach(function (x) {
    var r = users[_ddLow(x.username)];
    if (r) { r.time = { status: x.status, tin: x.tin, tout: x.tout, late: x.late, expected: x.expected }; return; }
    if (!show(x.name) || (!x.expected && !x.tin)) return;
    staff.of++; if (x.tin) staff.inN++; if (x.late) staff.lateIn++;
  });
  return { reps: reps.sort(function (a, b) { return a.name.localeCompare(b.name); }), staff: staff };
}

/* ── payroll ────────────────────────────────────────────────────────────────────────────────────── */

/** rows: the payroll approvals ledger; cur, prev: this cutoff's and the last one's key ('2026-12-B').
 *  → [{ period, state: 'approved' | 'waiting' | 'back' | 'none', total, net, prev }]: the last cutoff comes first while it
 *  is not approved (it is the one to pay), and is left out once it is. */
function ddPay(rows, cur, prev) {
  var of = function (p) {
    var all = (rows || []).filter(function (r) { return r && _ddS(r.period) === p; }).sort(function (a, b) { return _ddS(b.submittedAt).localeCompare(_ddS(a.submittedAt)); });
    var done = all.filter(function (r) { return _ddS(r.status) === 'Approved'; })[0], x = done || all[0] || null, t = (x && x.totals) || {};
    return { period: p, state: done ? 'approved' : !x ? 'none' : _ddS(x.status) === 'For Approval' ? 'waiting' : 'back',
             total: _ddN(t.totalPayrollCost) || (_ddN(t.grossPay) + _ddN(t.employerShare)), net: _ddN(t.netPay), prev: p === prev };
  };
  if (!rows) return null;
  var a = of(prev), b = of(cur);
  return (a.state === 'approved' ? [] : [a]).concat([b]);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ddNeeds: ddNeeds, ddSum: ddSum, ddSumText: ddSumText, ddWait: ddWait, ddWaitWord: ddWaitWord, ddDay: ddDay, ddPlural: ddPlural, ddPicked: ddPicked, ddStillSame: ddStillSame,
    ddWhole: ddWhole, ddTrim: ddTrim, ddTrimTeam: ddTrimTeam, ddTrimPay: ddTrimPay, ddOwed: ddOwed, ddSales: ddSales, ddTeam: ddTeam, ddPay: ddPay };
}
