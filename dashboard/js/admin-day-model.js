/* admin-day-model.js — A449 (23 Dec 2026) · what admin's Home says, worked out from what was read (js/admin-day.js reads
 * and draws). Pure: no page, no network, no clock of its own (now and today are given), so tests/flow/admin-day.js runs it.
 *
 *   adNeeds    what waits on admin: five jobs in the order the work happens (Quote, Buy, Receive, Bill and collect, Stock),
 *              each made of its kinds. A job with nothing waiting is not there.
 *   adPick     the few rows shown first: the oldest of every kind in turn, so no kind hides another.
 *   adOrders   what is on the way: arriving this week, late, without an arrival date, and the step each open order waits at.
 *   adTrim     the same answer with fewer rows, for the last copy this browser keeps.
 *
 * Who has to do what is decided by the rules in js/flow-api.js (flowOrderSteps, flowPriceQueue, flowPaymentQueue,
 * flowLateRows, flowStockShort). The bell counts the same lists, so Home and the bell say the same numbers. The small words
 * and sums (ddWait, ddSum, ddPlural…) are js/director-day-model.js's, loaded before this file.
 *
 * A read that failed is null and one still on its way is undefined, and both are said (failed, loading). A kind that needs a
 * list that did not come is left out, never guessed: without the purchase orders every order would look as if it had none. */

var AD_JOBS = [['quote', 'Quote'], ['buy', 'Buy'], ['receive', 'Receive'], ['bill', 'Bill and collect'], ['stock', 'Stock']];
var AD_NAMES = { web: 'website requests', prices: 'purchase requests', quotes: 'quotations', sos: 'sales orders', pos: 'purchase orders', recs: 'receiving', invs: 'invoices',
                 prs: 'payment requests', ap: 'bills', ar: 'receivables', field: 'collections', inc: 'incentives', stock: 'stock', ships: 'shipments' };
var AD_FIRST = 8, AD_MOST = 40;   // rows shown at first; the most Home ever lists of one job (the rest is on its page)

function _adDays(day, today) { var a = Date.parse(day + 'T00:00:00Z'), b = Date.parse(today + 'T00:00:00Z'); return isNaN(a) || isNaN(b) ? null : Math.round((b - a) / 86400000); }
function _adCur(x) { return (_ddS(x && x.currency) || 'PHP').toUpperCase(); }
function _adUrl(page, key, v) { return v ? page + '?' + key + '=' + encodeURIComponent(v) : page; }

/** d: the lists read, by the names of AD_NAMES. → { jobs: [{ key, title, n, wait, sum, sumNote, says, kinds }], total, failed, loading } */
function adNeeds(d, now, today) {
  var failed = [], loading = [], said = {}, by = {};
  var jobs = AD_JOBS.map(function (j) { return (by[j[0]] = { key: j[0], title: j[1], kinds: [] }); });
  /* every list a kind needs, or null (and the ones missing are named once) */
  var read = function () {
    var out = [], whole = true;
    Array.prototype.forEach.call(arguments, function (k) {
      if (Array.isArray(d[k])) { out.push(d[k]); return; }
      whole = false;
      if (!said[k]) { said[k] = 1; (d[k] === null ? failed : loading).push(AD_NAMES[k]); }
    });
    return whole ? out : null;
  };
  /* o: { word: "to source" beside the count, title: over its rows, href + all: the page where the whole kind is, late: its days are days late, money: counts in the job's amount } */
  var add = function (job, key, rows, o) {
    if (!rows.length) return;
    rows.sort(function (a, b) { return (b.wait == null ? -1 : b.wait) - (a.wait == null ? -1 : a.wait); });
    by[job].kinds.push({ key: key, n: rows.length, word: o.word, title: o.title, href: o.href, all: o.all, late: !!o.late, money: !!o.money, rows: rows });
  };
  var got;

  /* ── quote ── */
  if ((got = read('web'))) add('quote', 'web', got[0].map(function (x) {
    return { no: _ddS(x.ref), who: _ddS(x.company) || _ddS(x.name) || 'A visitor', what: x.itemCount ? ddPlural(_ddN(x.itemCount), 'item') : _ddS(x.subject) || 'A question', amount: 0, cur: 'PHP',
             wait: ddWait(x.receivedAt, now), href: 'website-requests.html', act: 'Answer' }; }), { word: 'from the website', title: 'Website requests to answer', href: 'website-requests.html', all: 'Open website requests' });
  if ((got = read('prices'))) {
    var Q = flowPriceQueue(got[0]), pr = function (act) { return function (x) {
      var n = Array.isArray(x.items) ? x.items.length : 0;
      return { no: _ddS(x.prNo), who: _ddS(x.customer) || 'No client', what: [_ddS(x.salesperson || x.requestedBy), n ? ddPlural(n, 'item') : ''].filter(Boolean).join(', '), amount: 0, cur: 'PHP',
               wait: ddWait(x.lastUpdate || x.date, now), href: _adUrl('flow-pricing-request.html', 'pr', _ddS(x.prNo)), act: act }; }; };
    var pall = { href: 'flow-pricing-request.html', all: 'Open purchase requests' };
    add('quote', 'source', Q.source.map(pr('Source')), Object.assign({ word: 'to source', title: 'Prices to get from suppliers' }, pall));
    add('quote', 'check', Q.check.map(pr('Check')), Object.assign({ word: 'to check', title: 'Final prices to check' }, pall));
    add('quote', 'toquote', Q.quote.map(pr('Quote')), Object.assign({ word: 'to quote', title: 'Priced, ready to quote' }, pall));
  }
  if ((got = read('quotes'))) add('quote', 'approve', got[0].filter(function (q) { return _ddS(q.status) === 'Pending Admin'; }).map(function (q) {
    return { no: _ddS(q.quotationNo), who: _ddS(q.customer) || 'No client', what: _ddS(q.salesperson || q.createdBy), amount: typeof flowQuotationNet === 'function' ? flowQuotationNet(q) : _ddN(q.total), cur: 'PHP',
             wait: ddWait(q.createdAt || q.date, now), href: _adUrl('flow-quotations.html', 'review', _ddS(q.quotationNo)), act: 'Review' }; }),
    { word: 'to approve', title: 'Quotations to approve', href: 'flow-quotations.html', all: 'Open quotations', money: true });

  /* ── buy, receive, and what is received but not invoiced: one rule for the steps of an order ── */
  if ((got = read('sos', 'pos', 'recs', 'invs'))) {
    var W = flowOrderSteps(got[0], got[1], got[2], got[3], today, { admin: true });
    var so = function (page, act) { return function (x) { return { no: _ddS(x.soNo), who: _ddS(x.customer) || 'No client', what: '', amount: _ddN(x.total), cur: 'PHP', wait: ddWait(x.date, now), href: _adUrl(page, 'so', _ddS(x.soNo)), act: act }; }; };
    add('buy', 'nopo', W.noPO.map(so('flow-purchase-orders.html', 'Raise PO')), { word: 'to order', title: 'Orders with no purchase order yet', href: 'flow-purchase-orders.html', all: 'Open purchase orders' });
    add('receive', 'norec', W.notReceived.map(function (p) {
      return { no: _ddS(p.poNo), who: _ddS(p.supplier) || 'No supplier', what: p.soNo ? 'For ' + _ddS(p.soNo) : 'For stock', amount: _ddN(p.total), cur: _adCur(p), wait: ddWait(p.approvedAt || p.date, now),
               href: p.soNo ? _adUrl('flow-receiving.html', 'so', _ddS(p.soNo)) : 'flow-receiving.html?new=1', act: 'Receive' }; }),
      { word: 'to receive', title: 'Purchase orders not received yet', href: 'flow-receiving.html', all: 'Open receiving', money: true });
    add('bill', 'noinv', W.notInvoiced.map(so('flow-invoices.html', 'Invoice')), { word: 'to invoice', title: 'Received, not invoiced yet', href: 'flow-lifecycle.html', all: 'Open order progress', money: true });
  }
  if ((got = read('prs'))) {
    var P = flowPaymentQueue(got[0], 'admin'), pay = function (act, stage) { return function (x) {
      var r = ddPayment(x, now);
      if (stage === 'pay') r.wait = ddWait(x.dirApprovedAt || x.updatedAt || x.createdAt, now); else r.wait = ddWait(x.createdAt, now);
      r.href = r.type === 'Other' ? 'flow-other-payables.html' : 'flow-payment-requests.html?stage=' + stage; r.act = act;
      return r; }; };
    add('buy', 'prapprove', P.approve.map(pay('Approve', 'admin')), { word: 'to approve', title: 'Payment requests to approve', href: 'flow-payment-requests.html?stage=admin', all: 'Open payment requests', money: true });
    add('buy', 'prpay', P.pay.map(pay('Pay', 'pay')), { word: 'to pay', title: 'Approved payments to make', href: 'flow-payment-requests.html?stage=pay', all: 'Open payments to make', money: true });
  }
  var late = function (x) { return _adDays(typeof flowDate === 'function' ? flowDate(x.dueDate) : _ddS(x.dueDate).slice(0, 10), today); };
  if ((got = read('ap'))) add('buy', 'aplate', flowLateRows(got[0], today).map(function (x) {
    return { no: _ddS(x.apNo), who: _ddS(x.supplier) || 'No supplier', what: x.poNo ? 'For ' + _ddS(x.poNo) : '', amount: Math.max(0, _ddN(x.amountPHP) - _ddN(x.paidPHP)), cur: 'PHP', wait: late(x), href: 'flow-ap-aging.html?late=1', act: 'Open' }; }),
    { word: 'bills past due', one: 'bill past due', title: 'Bills past due', href: 'flow-ap-aging.html?late=1', all: 'Open AP aging', late: true });

  /* ── bill and collect ── */
  if ((got = read('ar'))) add('bill', 'arlate', flowLateRows(got[0], today).map(function (x) {
    return { no: _ddS(x.invNo) || _ddS(x.arNo), who: _ddS(x.customer) || 'No client', what: x.soNo ? 'For ' + _ddS(x.soNo) : '', amount: Math.max(0, _ddN(x.outstanding)), cur: 'PHP', wait: late(x),
             href: x.soNo ? _adUrl('flow-ar-aging.html', 'so', _ddS(x.soNo)) : 'flow-ar-aging.html?late=1', act: 'Collect' }; }),
    { word: 'past due', title: 'Receivables past due', href: 'flow-ar-aging.html?late=1', all: 'Open AR aging', late: true, money: true });
  if ((got = read('field'))) add('bill', 'field', got[0].map(function (b) {
    return { no: _ddS(b.batchNo), who: _ddS(b.customer) || 'No client', what: 'Collected by ' + (_ddS(b.by) || 'the director'), amount: _ddN(b.received != null ? b.received : b.amount), cur: 'PHP', wait: ddWait(b.at, now), href: 'flow-collections.html#field', act: 'Acknowledge' }; }),
    { word: 'to acknowledge', title: 'Collections to acknowledge', href: 'flow-collections.html#field', all: 'Open collections' });
  if ((got = read('inc'))) {
    var void_ = function (r) { return _ddS(r.status) === 'Voided'; };
    add('bill', 'inc', got[0].filter(function (r) { return !void_(r) && !r.expNo && _ddN(r.amount) > 0; }).map(function (r) {
      return { no: '', who: _ddS(r.employee), what: [_ddS(r.category) || 'Incentive', _ddS(r.reason)].filter(Boolean).join(', '), amount: _ddN(r.amount), cur: 'PHP', wait: ddWait(r.recordedAt, now),
               href: _adUrl('flow-expenses.html', 'incentive', _ddS(r.incentiveId)), act: 'Record' }; }),
      { word: 'to record', title: 'Incentives to record in Expenses', href: 'flow-expenses.html', all: 'Open expenses' });
    add('bill', 'incvoid', got[0].filter(function (r) { return void_(r) && r.expNo; }).map(function (r) {
      return { no: _ddS(r.expNo), who: _ddS(r.employee), what: 'The incentive was voided after it was recorded, so its expense should be removed', amount: _ddN(r.amount), cur: 'PHP', wait: null, href: 'flow-expenses.html', act: 'Open' }; }),
      { word: 'to remove', title: 'Expenses of voided incentives', href: 'flow-expenses.html', all: 'Open expenses' });
  }

  /* ── stock ── */
  if ((got = read('stock'))) {
    var S = flowStockShort(got[0]), it = function (i) {
      var b = _ddN(i.balance);
      return { no: _ddS(i.itemNo), who: _ddS(i.itemName || i.description) || _ddS(i.itemNo) || 'No name', what: b > 0 ? b.toLocaleString('en-US') + ' left' : 'None left', amount: 0, cur: 'PHP', wait: null,
               href: i.itemId ? _adUrl('item-book.html', 'id', _ddS(i.itemId)) : 'flow-inventory.html', act: 'Open' }; };
    add('stock', 'low', S.low.slice().sort(function (a, b) { return _ddN(a.balance) - _ddN(b.balance); }).map(it), { word: 'low', title: 'Low, under 10 left', href: 'flow-inventory.html', all: 'Open inventory' });
    add('stock', 'out', S.out.map(it), { word: 'out of stock', title: 'Out of stock', href: 'flow-inventory.html', all: 'Open inventory' });
  }

  var NOTE = { quote: 'to approve', receive: 'on order', bill: 'to bill and collect' };
  jobs = jobs.filter(function (j) { return j.kinds.length; });
  jobs.forEach(function (j) {
    j.n = j.kinds.reduce(function (t, k) { return t + k.n; }, 0);
    j.says = j.kinds.map(function (k) { return k.n + ' ' + (k.key === 'aplate' && k.n === 1 ? 'bill past due' : k.word); }).join(', ');
    var most = function (l) { return j.kinds.filter(function (k) { return k.late === l; }).reduce(function (m, k) { var w = k.rows[0].wait; return w != null && w > m ? w : m; }, -1); };
    var w = most(false), o = most(true);
    j.wait = w < 0 ? null : w; j.lateDays = o < 0 ? null : o;
    var money = j.kinds.filter(function (k) { return k.money; });
    j.sum = money.length ? ddSum(money.reduce(function (all, k) { return all.concat(k.rows); }, [])) : null;
    j.sumNote = j.key === 'buy' ? money.map(function (k) { return k.word; }).join(' and ') : NOTE[j.key] || '';
  });
  return { jobs: jobs, total: jobs.reduce(function (t, j) { return t + j.n; }, 0), failed: failed, loading: loading };
}

/** The rows of an open job: at first eight, taken from every kind in turn, the oldest first (a long list of old bills must
 *  not hide an order that needs a purchase order today), or all of them, never more than AD_MOST. → { kinds: [{ kind, rows }], shown, more (behind "Show the other N"), rest (only on their page) } */
function adPick(job, all) {
  var total = job.kinds.reduce(function (t, k) { return t + k.rows.length; }, 0), cap = Math.min(total, all ? AD_MOST : AD_FIRST), take = {}, left = cap;
  job.kinds.forEach(function (k) { take[k.key] = 0; });
  while (left > 0) job.kinds.forEach(function (k) { if (left > 0 && take[k.key] < k.rows.length) { take[k.key]++; left--; } });
  return { kinds: job.kinds.map(function (k) { return { kind: k, rows: k.rows.slice(0, take[k.key]) }; }).filter(function (x) { return x.rows.length; }),
           shown: cap, more: all ? 0 : Math.min(total, AD_MOST) - cap, rest: job.n - (all ? cap : Math.min(total, AD_MOST)) };
}

/* ── orders on the way ──────────────────────────────────────────────────────────────────────────── */

/** The Sunday that ends the week of a day (the week starts on Monday). */
function adSunday(today) { var t = new Date(today + 'T00:00:00Z'); return new Date(t.getTime() + ((7 - t.getUTCDay()) % 7) * 86400000).toISOString().slice(0, 10); }

/** d: { ships, sos, pos, recs, invs, ar } → { arriving, late (rows), none (a count), steps: [{ key, label, n, href }] } or null
 *  while a list is missing. A shipment counts while its goods are still coming: its own status is not arrived, delivered or
 *  cancelled, its order is open, and nothing was received for its purchase order (or, without one, for its sales order). */
function adOrders(d, now, today) {
  if (!['sos', 'pos', 'recs', 'invs'].every(function (k) { return Array.isArray(d[k]); })) return null;
  var W = flowOrderSteps(d.sos, d.pos, d.recs, d.invs, today, { admin: true }), order = {}, rcSO = {}, hasPO = {}, invSO = {}, owe = {}, sunday = adSunday(today);
  d.sos.forEach(function (s) { order[_ddS(s.soNo)] = s; });
  d.recs.forEach(function (m) { if (m.soNo) rcSO[_ddS(m.soNo)] = 1; });
  d.pos.forEach(function (p) { if (p.soNo && _ddS(p.status) !== 'Rejected') hasPO[_ddS(p.soNo)] = 1; });
  d.invs.forEach(function (v) { if (v.soNo) invSO[_ddS(v.soNo)] = 1; });
  var out = { arriving: [], late: [], none: 0, ships: Array.isArray(d.ships), steps: null };
  (d.ships || []).forEach(function (s) {
    var so = _ddS(s.soNo), o = order[so], po = _ddS(s.poNo);
    if (/arrived|delivered|cancel|void|closed|complete/i.test(_ddS(s.status)) || (po ? W.received[po] : rcSO[so]) || (o && !flowActionable(o.status))) return;
    var eta = s.eta ? (typeof flowDate === 'function' ? flowDate(s.eta) : _ddS(s.eta).slice(0, 10)) : '', known = /^\d{4}-\d{2}-\d{2}$/.test(eta), days = known ? _adDays(eta, today) : null;
    if (!known) { if (o && !flowStale(o.date, 120, today)) out.none++; return; }
    var row = { no: _ddS(s.shipmentId), who: _ddS(s.customer) || 'No client', what: [_ddS(s.item), _ddS(s.principal) && 'from ' + _ddS(s.principal)].filter(Boolean).join(', '), so: so, po: po, eta: eta, days: days, status: _ddS(s.status),
                href: _adUrl('flow-shipments.html', 'q', _ddS(s.shipmentId) || so) };
    if (days > 0) { if (days <= 120) out.late.push(row); }          // months past its date on a record nobody closed is history, not a late order
    else if (eta <= sunday) out.arriving.push(row);
  });
  out.arriving.sort(function (a, b) { return a.eta < b.eta ? -1 : a.eta > b.eta ? 1 : 0; });
  out.late.sort(function (a, b) { return b.days - a.days; });

  /* the step each open order waits at: one step each, the furthest it has reached */
  if (Array.isArray(d.ar)) {
    var n = { po: 0, receive: 0, invoice: 0, collect: 0 }, noPO = {}, noInv = {};
    W.noPO.forEach(function (s) { noPO[_ddS(s.soNo)] = 1; }); W.notInvoiced.forEach(function (s) { noInv[_ddS(s.soNo)] = 1; });
    d.ar.forEach(function (a) { if (_ddLow(a.status) !== 'paid' && _ddN(a.outstanding) > 0.005) owe[_ddS(a.soNo) || 'inv ' + (_ddS(a.invNo) || _ddS(a.arNo))] = 1; });
    n.collect = Object.keys(owe).length;
    d.sos.forEach(function (s) {
      var k = _ddS(s.soNo);
      if (owe[k] || invSO[k]) return;
      if (noInv[k]) n.invoice++;
      else if (noPO[k]) n.po++;
      else if (hasPO[k] && !rcSO[k] && flowActionable(s.status) && !flowStale(s.date, 120, today)) n.receive++;
    });
    out.steps = [{ key: 'po', label: 'No purchase order', n: n.po, href: 'flow-purchase-orders.html' }, { key: 'receive', label: 'Not received', n: n.receive, href: 'flow-receiving.html' },
                 { key: 'invoice', label: 'Not invoiced', n: n.invoice, href: 'flow-lifecycle.html' }, { key: 'collect', label: 'Not collected', n: n.collect, href: 'flow-ar-aging.html' }];
  }
  return out;
}

/* ── the last copy ──────────────────────────────────────────────────────────────────────────────── */

/** What Home keeps to draw at once next time: only what it shows, never more than AD_MOST rows of a kind. */
function adTrim(N) {
  if (!N) return null;
  return { jobs: N.jobs.map(function (j) { return Object.assign({}, j, { kinds: j.kinds.map(function (k) { return Object.assign({}, k, { rows: k.rows.slice(0, AD_MOST).map(function (r) {
    return { no: r.no, who: r.who, what: r.what, ref: r.ref, portion: r.portion, amount: r.amount, cur: r.cur, est: r.est, wait: r.wait, href: r.href, act: r.act }; }) }); }) }); }), total: N.total, failed: [], loading: [] };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { AD_JOBS: AD_JOBS, AD_FIRST: AD_FIRST, AD_MOST: AD_MOST, adNeeds: adNeeds, adPick: adPick, adSunday: adSunday, adOrders: adOrders, adTrim: adTrim };
