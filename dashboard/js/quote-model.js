/* quote-model.js — A452 · the new quotation page's rules (flow-quotations.html), pure and tested in node
 * (tests/flow/quote-model.js). No DOM, no network: js/quote-page.js draws what these return.
 *
 * The first part is shared with the server, word for word. The second part is the page's own: a quotation as the page holds
 * it (qm… items with every fact in its own place), what it becomes when it is saved, what the PDF is made from, and the
 * checks a quotation must pass before it can go out.
 */

/* A452-SHARED-BEGIN — the same text stands in apps-script/FlowAPI.gs and dashboard/js/quote-model.js, so the page and the
   server add up, compare and check a quotation the same way. tests/flow/quote-model.js fails when the two differ.
   A quotation here is its STORED form: {customer, date, subject, discountPct, vatOption, budget, cameBy, plantSite, clientRefNo,
   quoteType, serviceKind, recommendedOption, layoutJson, docJson, items:[{itemNo, itemName, qty, price, uom, lineKey, …}]}. */
function _qmTxt(v) { return String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim(); }
/** A typed number: "12,500", "₱ 1 200.50". Blank is 0; anything that is not one number is NaN (never "12" out of "12x500"). */
function _qmNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  var s = _qmTxt(v).replace(/^(php|₱)\s*/i, '').replace(/\s+/g, '');
  if (!s) return 0;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
function _qmN(v) { var n = _qmNum(v); return isNaN(n) ? 0 : n; }
/** Money to the centavo, half up. The PDF rounds the same way, so the page and the paper never differ by a centavo. */
function _qmR2(x) { return x < 0 ? -_qmR2(-x) : Math.floor(x * 100 + 0.5 + 1e-6) / 100; }
var _QM_TIME = /^(day|week|month|hour|manday|shift)s?\.?$/i;
function _qmSpan(it) { var d = it && _QM_TIME.test(_qmTxt(it.rateBasis)) ? _qmN(it.duration) : 0; return d > 0 ? d : 1; }
function _qmLine(it) { return _qmR2(_qmN(it.qty) * _qmN(it.price) * _qmSpan(it)); }
/** The option the total is made from: the one asked for, else the cheapest. '' when the lines have no options. */
function _qmPick(items, want) {
  var g = {}, w = _qmTxt(want);
  (items || []).forEach(function (it) { var k = _qmTxt(it.optionNo); if (k) g[k] = (g[k] || 0) + _qmLine(it); });
  var keys = Object.keys(g);
  if (!keys.length) return '';
  return g[w] !== undefined ? w : keys.sort(function (a, b) { return g[a] - g[b]; })[0];
}
/** {gross, disc, net, vatBase, vat, total, pick, pct}. VAT only when 12% is added; a hire's refundable deposit has none. */
function _qmTotals(q) {
  var pick = _qmPick(q.items, q.recommendedOption), gross = 0, base = 0, pct = Math.max(0, Math.min(100, _qmN(q.discountPct)));
  (q.items || []).forEach(function (it) {
    var k = _qmTxt(it.optionNo);
    if (k && k !== pick) return;
    var a = _qmLine(it);
    gross += a;
    if (!/^deposit$/i.test(_qmTxt(it.chargeKind))) base += a;
  });
  gross = _qmR2(gross); base = _qmR2(base);
  var disc = _qmR2(gross * pct / 100), net = _qmR2(gross - disc), vb = _qmR2(base - _qmR2(base * pct / 100));
  var vat = (_qmTxt(q.vatOption) || 'inclusive') === 'inclusive' ? _qmR2(vb * 0.12) : 0;
  return { gross: gross, disc: disc, net: net, vatBase: vb, vat: vat, total: _qmR2(net + vat), pick: pick, pct: pct };
}
/** Why these figures cannot be saved, in words, or ''. */
function _qmBad(q) {
  var i, it, n, d = _qmNum(q.discountPct);
  if (isNaN(d) || d < 0 || d >= 100) return 'The discount must be a number from 0 to 99.';
  for (i = 0; i < (q.items || []).length; i++) {
    it = q.items[i]; n = 'Item ' + (i + 1);
    if (!_qmTxt(it.itemName) && !_qmTxt(it.itemNo)) return n + ' has no name.';
    if (!(_qmNum(it.qty) > 0)) return n + ': the quantity must be a number above 0.';
    if (!(_qmNum(it.price) >= 0)) return n + ': the price must be a number, 0 or more.';
    if (_qmTxt(it.duration) && !(_qmNum(it.duration) >= 0)) return n + ': the duration must be a number.';
  }
  return (q.items || []).length ? '' : 'At least one item is required.';
}
function _qmJson(v) { if (v && typeof v === 'object') return v; try { return JSON.parse(v || '{}') || {}; } catch (e) { return {}; } }
/** An item code as Sheets may hand it back: '00412' comes back as 412. */
function _qmCode(v) { var s = _qmTxt(v).toLowerCase().replace(/^0+(?=.)/, ''); return s === 'n/a' || s === 'na' || s === '-' ? '' : s; }
function _qmMoney(n) { return _qmR2(_qmN(n)).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function _qmCut(s, n) { s = _qmTxt(s).replace(/\s*\n\s*/g, '; '); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
var _QM_VAT = { inclusive: 'VAT 12% added', exclusive: 'VAT not included', zero: 'Zero-rated' };
/** The line of the request an item was made from: its key says so (LKPR3Z… is line 3). */
function _qmPrLine(key) { var m = /^LKPR(\d+)Z/.exec(_qmTxt(key)); return m ? +m[1] : 0; }

/** What differs between two versions: [{k, what, from, to, big}]. big = money or a promise, so management approves it. */
function _qmChanges(a, b) {
  var out = [], la = _qmJson(a.layoutJson), lb = _qmJson(b.layoutJson), da = _qmJson(a.docJson), db = _qmJson(b.docJson);
  var add = function (k, what, from, to, big) { out.push({ k: k, what: what, from: _qmCut(from, 160), to: _qmCut(to, 160), big: !!big }); };
  var txt = function (k, what, x, y, big) { if (_qmTxt(x) !== _qmTxt(y)) add(k, what, x, y, big); };
  var list = function (k, what, x, y, big) {
    var p = _qmTxt(x).split('\n').map(_qmTxt).filter(Boolean), r = _qmTxt(y).split('\n').map(_qmTxt).filter(Boolean);
    if (p.join('\n') === r.join('\n')) return;
    var gone = p.filter(function (l) { return r.indexOf(l) < 0; }), more = r.filter(function (l) { return p.indexOf(l) < 0; });
    add(k, what, gone.length ? gone.join('\n') : (p.length ? 'same lines, another order' : ''), more.length ? more.join('\n') : (r.length ? (gone.length ? 'taken out' : 'moved') : 'taken out'), big);
  };
  txt('customer', 'Client', a.customer, b.customer, true);
  if (_qmN(a.discountPct) !== _qmN(b.discountPct)) add('discount', 'Discount', _qmN(a.discountPct) + '%', _qmN(b.discountPct) + '%', true);
  var va = _qmTxt(a.vatOption) || 'inclusive', vb = _qmTxt(b.vatOption) || 'inclusive';
  if (va !== vb) add('vat', 'VAT', _QM_VAT[va] || va, _QM_VAT[vb] || vb, true);
  if (!_qmTxt(a.budget) !== !_qmTxt(b.budget)) add('budget', 'Kind of price', _qmTxt(a.budget) ? 'Budget only' : 'Firm price', _qmTxt(b.budget) ? 'Budget only' : 'Firm price', true);
  txt('type', 'Kind of quotation', _qmTxt(a.quoteType) === 'Service' ? 'Hire or service' : 'Sale', _qmTxt(b.quoteType) === 'Service' ? 'Hire or service' : 'Sale', true);
  if (_qmPick(a.items, a.recommendedOption) !== _qmPick(b.items, b.recommendedOption)) add('option', 'Recommended option', _qmPick(a.items, a.recommendedOption), _qmPick(b.items, b.recommendedOption), true);
  [['validity', 'Price is good for'], ['delivery', 'Delivery'], ['payment', 'Payment'], ['warranty', 'Warranty'], ['availability', 'Availability'], ['support', 'Support']].forEach(function (f) {
    var service = _qmTxt(b.quoteType) === 'Service', only = f[0] === 'availability' || f[0] === 'support';
    if (!only || (service && _qmTxt(db[f[0]]) !== _qmTxt(db[f[0] === 'support' ? 'warranty' : 'delivery']))) txt(f[0], f[1], da[f[0]], db[f[0]], true);
  });
  list('terms', 'Rental terms', la.serviceTerms, lb.serviceTerms, true);
  var on = function (l, k) { return l.blocks && l.blocks[k] === false ? '' : l[k]; };
  list('scope', 'Scope of supply', on(la, 'scope'), on(lb, 'scope'), true);
  list('exclusions', 'Not included', on(la, 'exclusions'), on(lb, 'exclusions'), true);
  list('options', 'Extra offers', on(la, 'options'), on(lb, 'options'), true);
  // the items, by their own key
  var ex = function (l, it) { var e = (l.itemScopes || []).filter(function (x) { return x && _qmTxt(x.k) && _qmTxt(x.k) === _qmTxt(it.lineKey); })[0]; return e || {}; };
  var blk = function (x) { return (x.blocks || []).map(function (z) { return _qmTxt(z && z.t) + ': ' + _qmTxt(z && z.b); }).join('\n'); };
  var used = {}, name = function (it) { return _qmCut(_qmTxt(it.itemName).split('\n')[0] || it.itemNo, 60); };
  (b.items || []).forEach(function (n) {
    var o = (a.items || []).filter(function (x) { return _qmTxt(x.lineKey) && _qmTxt(x.lineKey) === _qmTxt(n.lineKey); })[0];
    if (!o) { add('item', 'Item added', '', name(n) + ', ' + _qmN(n.qty) + ' × ' + _qmMoney(n.price), true); return; }
    used[_qmTxt(o.lineKey)] = 1;
    var eo = ex(la, o), en = ex(lb, n), of = ' of ' + name(n);
    txt('name', 'Item offered', o.itemName, n.itemName, true);
    if (_qmN(o.qty) !== _qmN(n.qty)) add('qty', 'Quantity' + of, String(_qmN(o.qty)), String(_qmN(n.qty)), true);
    if (Math.abs(_qmN(o.price) - _qmN(n.price)) > 0.004) add('price', 'Price' + of, _qmMoney(o.price), _qmMoney(n.price), true);
    if (_qmCode(o.itemNo) !== _qmCode(n.itemNo)) add('code', 'Item code' + of, o.itemNo, n.itemNo, true);
    txt('uom', 'Unit' + of, o.uom, n.uom, true);
    txt('brand', 'Brand' + of, eo.br, en.br, true);
    txt('model', 'Model' + of, eo.md, en.md, true);
    list('specs', 'Details' + of, (eo.sp || []).join('\n'), (en.sp || []).join('\n'), true);
    txt('option', 'Option' + of, o.optionNo, n.optionNo, true);
    txt('charge', 'Charge' + of, o.chargeKind, n.chargeKind, true);
    if (_qmTxt(o.rateBasis) !== _qmTxt(n.rateBasis) || _qmSpan(o) !== _qmSpan(n)) add('time', 'Hire time' + of, _qmSpan(o) + ' ' + _qmTxt(o.rateBasis), _qmSpan(n) + ' ' + _qmTxt(n.rateBasis), true);
    if (!!eo.hide !== !!en.hide) add('hide', 'Price shown' + of, eo.hide ? 'Included' : 'Yes', en.hide ? 'Included' : 'Yes', true);
    list('iscope', 'What is included' + of, eo.s, en.s, true);
    list('iblock', 'Notes' + of, blk(eo), blk(en), true);
    txt('ask', 'Client asked for' + of, eo.ask, en.ask);
    txt('ccode', 'Client item code' + of, eo.cc, en.cc);
    txt('group', 'Group' + of, eo.g, en.g);
  });
  (a.items || []).forEach(function (o) { if (!used[_qmTxt(o.lineKey)]) add('item', 'Item taken out', name(o) + ', ' + _qmN(o.qty) + ' × ' + _qmMoney(o.price), '', true); });
  // small details: no approval
  txt('subject', 'Subject', a.subject, b.subject);
  txt('date', 'Date on the quotation', a.date, b.date);
  txt('site', 'Delivery site', a.plantSite, b.plantSite);
  txt('rfq', 'RFQ number', a.clientRefNo || da.rfqNo, b.clientRefNo || db.rfqNo);
  txt('came', 'How they asked', a.cameBy, b.cameBy);
  txt('address', 'Client address', da.address, db.address);
  txt('contact', 'Contact person', da.attention, db.attention);
  txt('position', 'Position', da.designation, db.designation);
  txt('email', 'Email', da.email, db.email);
  txt('note', 'Note', da.note, db.note);
  ['sigName', 'sigDesignation', 'sigMobile', 'sigViber', 'sigEmail'].forEach(function (k) { txt('sig', { sigName: 'Signed by', sigDesignation: 'Your title', sigMobile: 'Your mobile', sigViber: 'Your Viber', sigEmail: 'Your email' }[k], da[k], db[k]); });
  if ((da.descMode === 'short') !== (db.descMode === 'short')) add('details', 'Details under the items', da.descMode === 'short' ? 'Left out' : 'Shown', db.descMode === 'short' ? 'Left out' : 'Shown', true);
  if (!la.photos !== !lb.photos && la.photos !== undefined) add('photos', 'Photos', la.photos ? 'Shown' : 'Not shown', lb.photos ? 'Shown' : 'Not shown');
  return out.sort(function (x, y) { return (y.big ? 1 : 0) - (x.big ? 1 : 0); });
}
/** A short mark of everything the PDF prints. Two quotations with the same mark print the same page. */
function _qmStamp(q) {
  var l = _qmJson(q.layoutJson), d = _qmJson(q.docJson), t = _qmTxt;
  var s = JSON.stringify([t(q.customer), t(q.date).slice(0, 10), t(q.subject), _qmN(q.discountPct), t(q.vatOption) || 'inclusive', !!t(q.budget), t(q.cameBy), t(q.plantSite), t(q.quoteType), _qmPick(q.items, q.recommendedOption),
    ['address', 'attention', 'designation', 'email', 'note', 'rfqNo', 'validity', 'delivery', 'payment', 'warranty', 'sigName', 'sigDesignation', 'sigMobile', 'sigEmail'].map(function (k) { return t(d[k]); }),
    [t(l.scope), t(l.exclusions), t(l.options), t(l.serviceTerms)],
    (q.items || []).map(function (i) {
      var e = (l.itemScopes || []).filter(function (x) { return x && t(x.k) && t(x.k) === t(i.lineKey); })[0] || {};
      return [_qmCode(i.itemNo), t(i.itemName), _qmN(i.qty), _qmR2(_qmN(i.price)), t(i.uom), t(i.optionNo), t(i.chargeKind), t(i.rateBasis), _qmSpan(i), t(e.ask), t(e.br), t(e.md), t(e.cc), (e.sp || []).map(t).join('\n'), t(e.s), !!e.hide, t(e.g)];
    })]);
  var h = 5381, g = 52711, i;
  for (i = 0; i < s.length; i++) { h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; g = ((g * 31) ^ s.charCodeAt(i)) >>> 0; }
  return h.toString(36) + '.' + g.toString(36) + '.' + s.length;
}
/** The quotation against the prices management set on its request ([{line, itemNo, itemName, price}]):
 *  [{item, was, now, kind: 'price' | 'added' | 'discount'}]. A reworded item still finds its line by its key. */
function _qmPriceCheck(prItems, q) {
  var used = {}, lines = [], one = function (test) { return (prItems || []).filter(function (r) { return !used[r.line] && test(r); })[0]; };
  (q.items || []).map(function (it) {
    var n = _qmPrLine(it.lineKey), r = n ? one(function (x) { return _qmN(x.line) === n; }) : null;
    if (r) used[r.line] = 1;
    return [it, r];
  }).forEach(function (x) {
    var it = x[0], r = x[1], code = _qmCode(it.itemNo), nm = _qmTxt(it.itemName).toLowerCase();
    if (!r) {
      r = (code && one(function (y) { return _qmCode(y.itemNo) === code; })) || (nm && one(function (y) { return _qmTxt(y.itemName).toLowerCase() === nm; })) || null;
      if (r) used[r.line] = 1;
    }
    var name = _qmCut(_qmTxt(it.itemName).split('\n')[0] || it.itemNo, 80);
    if (!r) lines.push({ item: name, was: 0, now: _qmN(it.price), kind: 'added' });
    else if (Math.abs(_qmN(r.price) - _qmN(it.price)) > 0.005) lines.push({ item: name, was: _qmN(r.price), now: _qmN(it.price), kind: 'price' });
  });
  if (_qmN(q.discountPct) > 0) lines.push({ item: 'Discount', was: 0, now: _qmN(q.discountPct), kind: 'discount' });
  return lines;
}
/* A452-SHARED-END */

/* ═══ the page's own part ═══ */
const QM_VALID = ['15 days', '30 days', '60 days'];
const QM_DELIVERY = ['Ex stock', '1 to 3 weeks after order', '4 to 6 weeks after order', '6 to 8 weeks after order'];
const QM_PAYMENT = ['30 days after delivery and invoice', '50% down payment, 50% on delivery', 'Full payment before delivery'];
const QM_CAME = ['RFQ', 'Email', 'Viber', 'Phone'];
const QM_UNITS = ['pc', 'set', 'unit', 'lot', 'pair', 'box', 'roll', 'm', 'ft', 'kg', 'L'];
const QM_CHARGES = ['Rental', 'Operator', 'Mobilization', 'Demobilization', 'Consumable', 'Deposit'];
const QM_BASES = ['DAYS', 'WEEKS', 'MONTHS', 'HOURS', 'SHIFTS', 'MANDAYS', 'LOT', 'PC(S)'];
const QM_VATS = [['inclusive', 'VAT 12% added'], ['zero', 'Zero-rated'], ['exclusive', 'VAT not included']];
const QM_WARRANTY = ['1 year', '6 months', '2 years', 'No warranty'];
const _QM_CLIENT_CODE = /^\d{2}-\d{2}-\d{2}-\d{3,}$/;
const _qmBlank = (v) => /^(n\/?a|na|none|tba|tbd|-+|x+)?$/i.test(_qmTxt(v));
const _qmSame = (a, b) => _qmTxt(a).toLowerCase().replace(/[^a-z0-9]+/g, '') === _qmTxt(b).toLowerCase().replace(/[^a-z0-9]+/g, '');
let _qmSeq = 0;
/** A line key: letters and figures only, because a product photo is filed under it. A request's line says its number. */
function qmKey(prLine) { return (prLine ? 'LKPR' + prLine + 'Z' : 'LKQ') + (Date.now().toString(36) + (++_qmSeq).toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase(); }

/** One item as the page holds it. */
function qmItem(o) {
  return Object.assign({ key: qmKey(), itemId: '', itemNo: '', name: '', ask: '', askNo: '', asked: '', brand: '', model: '', code: '', specs: [], qty: 1, uom: 'pc', price: 0,
    opt: '', charge: '', basis: '', time: '', scope: '', blocks: [], hide: false, group: '', vat: '', prLine: 0, prPrice: null, own: false }, o || {});
}
/** An empty quotation. `me` is the signed-in person's own contact card, which signs it. */
function qmNew(me, today) {
  me = me || {};
  return { v: 3, customer: '', clientNo: '', date: today || '', subject: '', discountPct: 0, vatOption: '', vatReason: '', budget: false, cameBy: 'RFQ', plantSite: '', clientRefNo: '',
    quoteType: '', serviceKind: '', recommendedOption: '', salesperson: '',
    doc: { address: '', attention: '', designation: '', email: '', note: '', validity: '30 days', delivery: '', payment: '', warranty: '', sigName: me.name || '', sigDesignation: me.title || '',
           sigMobile: me.mobile || '', sigViber: me.viber || '', sigEmail: me.email || '', ok: {} },
    lay: { photos: true, scope: '', exclusions: '', options: '', serviceTerms: '' }, items: [], from: {} };
}
const qmHire = (q) => q.quoteType === 'Service';
const qmTimed = (it) => _QM_TIME.test(_qmTxt(it.basis));

/* ── text pasted from a supplier or a request ── */
const _QM_LABEL = /^(brand(?: name)?|make|manufacturer|model(?: ?(?:no|number|#)\.?)?|part ?(?:no|number|#)\.?|product name|item name|description)\s*[:：=]\s*(.+)$/i;
/** A pasted block read apart: {name, brand, model, specs}. A short plain name comes back as it is. */
function qmSplit(text) {
  const out = { name: '', brand: '', model: '', specs: [] };
  let lines = _qmTxt(text).split('\n').map((l) => l.replace(/^[\s\-–—•*·▪●◦>]+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length === 1 && typeof slmItemSpecs === 'function') {
    const t = slmItemSpecs(lines[0]);
    if (t.specs.length) lines = (t.title ? [t.title] : []).concat(t.specs.map((x) => x[0] + ': ' + x[1]));
  }
  lines.forEach((l) => {
    const m = _QM_LABEL.exec(l);
    if (m) {
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (/^(brand|make|manuf)/.test(k)) { if (!out.brand) { out.brand = v; return; } }
      else if (/^(model|part)/.test(k)) { if (!out.model) { out.model = v; return; } }
      else if (!out.name) { out.name = v; return; } else if (_qmSame(out.name, v)) return;
      out.specs.push(l); return;
    }
    if (!out.name) out.name = l.replace(/[\s:;,]+$/, ''); else if (!/^(specifications?|specs|details|features)\s*:?$/i.test(l)) out.specs.push(l);
  });
  return out;
}
/** Is this item's name really a whole spec sheet? */
function qmLong(it) { const t = _qmTxt(it.name); return t.indexOf('\n') >= 0 || t.length > 120 || qmSplit(t).specs.length > 0; }
/** The long text of an item put into its places. Nothing already typed is replaced. */
function qmTidy(it) {
  const s = qmSplit(it.name);
  return Object.assign({}, it, { name: s.name || it.name, brand: it.brand || s.brand, model: it.model || s.model, specs: (it.specs || []).concat(s.specs.filter((x) => (it.specs || []).indexOf(x) < 0)) });
}

/* ── where a quotation starts from ── */
/** From a priced request: `lines` are the ones still to quote (flowPrRemaining). Prices are management's and stay locked. */
function qmFromPr(q, pr, lines, books) {
  const d = _qmJson(pr.docJson), by = {};
  (books || []).forEach((b) => { if (b.itemId) by[String(b.itemId)] = b; });
  q = Object.assign({}, q, { customer: _qmTxt(pr.customer), clientNo: _qmTxt(pr.clientNo), plantSite: _qmTxt(pr.plantSite) || _qmTxt(d.plantSite), clientRefNo: _qmTxt(d.rfqNo) || _qmTxt(d.prNumberClient),
    from: { pr: String(pr.prNo), prClient: _qmTxt(pr.clientNo), total: (pr.items || []).filter((i) => i.included !== false).length } });
  q.cameBy = q.clientRefNo ? 'RFQ' : (QM_CAME.indexOf(_qmTxt(pr.cameBy)) >= 0 ? _qmTxt(pr.cameBy) : 'RFQ');
  q.doc = Object.assign({}, q.doc, { address: _qmTxt(d.companyAddress), attention: _qmTxt(d.contactPerson), designation: _qmTxt(d.designation), email: _qmTxt(d.contactEmail) });
  q.items = (lines || []).map((l) => {
    const n = +l.line || 0, s = qmSplit(l.itemName || l.itemNo), b = by[String(l.itemId || '')] || {}, ask = _qmTxt(l.origItemName), no = _qmBlank(l.itemNo) ? '' : _qmTxt(l.itemNo), askNo = _qmBlank(l.origItemNo) ? '' : _qmTxt(l.origItemNo);
    return qmItem({ key: qmKey(n), prLine: n, itemId: _qmTxt(l.itemId), itemNo: no, name: s.name, brand: _qmTxt(b.brand) || s.brand, model: s.model || _qmTxt(b.model) || no, specs: s.specs,
      ask: ask && !_qmSame(ask, l.itemName) ? _qmCut(ask, 220) : '', askNo, asked: ask, code: askNo && askNo !== no ? askNo : '', qty: _qmN(l.qty), uom: _qmTxt(l.uom) || 'pc', price: _qmR2(_qmN(l.finalPrice)), prPrice: _qmR2(_qmN(l.finalPrice)), prQty: _qmN(l.qty), vat: _qmTxt(l.vat) });
  });
  return q;
}
/** The stored form of a record as the server has it (the twin of _quoStored): what a change is compared with. */
function qmBase(rec, day) {
  const pd = _qmJson(rec.pdfData), D = day || ((x) => _qmTxt(x).slice(0, 10));
  return { customer: String(rec.customer || ''), date: D(rec.date), subject: String(rec.subject || ''), discountPct: _qmN(rec.discountPct), vatOption: String(rec.vatOption || pd.vatOption || ''),
    vatReason: String(rec.vatReason || ''), budget: String(rec.budget || ''), cameBy: String(rec.cameBy || ''), plantSite: String(rec.plantSite || ''), clientRefNo: String(rec.clientRefNo || ''),
    quoteType: String(rec.type || rec.quoteType || ''), serviceKind: String(rec.serviceKind || ''), recommendedOption: String(rec.recommendedOption || ''), layoutJson: String(rec.layoutJson || ''),
    docJson: String(rec.docJson || '') || (pd.doc ? JSON.stringify(pd.descMode === 'short' ? Object.assign({}, pd.doc, { descMode: 'short' }) : pd.doc) : ''),
    items: (rec.items || []).map((r, i) => ({ itemNo: String(r.itemNo == null ? '' : r.itemNo), itemName: String(r.itemName == null ? '' : r.itemName), qty: _qmN(r.qty), price: _qmN(r.price), origItemNo: String(r.origItemNo || ''),
      origItemName: String(r.origItemName || ''), vat: String(r.vat || ''), uom: String(r.uom || ''), itemId: String(r.itemId || ''), lineKey: String(r.lineKey || '') || 'L' + (i + 1), optionNo: String(r.optionNo || ''),
      chargeKind: String(r.chargeKind || ''), rateBasis: String(r.rateBasis || ''), duration: _qmN(r.duration) || '' })) };
}
/** A stored form opened on the page. Text that a switched-off block kept is left out, as the PDF leaves it out. */
function qmOpen(s, more) {
  const l = _qmJson(s.layoutJson), d = _qmJson(s.docJson), on = (k) => (l.blocks && l.blocks[k] === false ? '' : String(l[k] || '')), v = +l.v || 1, by = {}, prBy = (more && more.prLines) || {};
  (l.itemScopes || []).forEach((e) => { if (e && e.k) by[String(e.k)] = e; });
  const q = Object.assign(qmNew({}, s.date), { v, customer: s.customer, date: s.date, subject: s.subject, discountPct: s.discountPct, vatOption: s.vatOption || 'inclusive', vatReason: s.vatReason || '', budget: !!_qmTxt(s.budget),
    cameBy: s.cameBy, plantSite: s.plantSite, clientRefNo: s.clientRefNo || _qmTxt(d.rfqNo), quoteType: s.quoteType === 'Service' ? 'Service' : '', serviceKind: s.serviceKind, recommendedOption: s.recommendedOption });
  q.doc = Object.assign({}, d, { address: d.address || '', attention: d.attention || '', designation: d.designation || '', email: d.email || '', note: d.note || '', validity: d.validity || '', delivery: d.delivery || '',
    payment: d.payment || '', warranty: d.warranty || '', sigName: d.sigName || '', sigDesignation: d.sigDesignation || '', sigMobile: d.sigMobile || '', sigViber: d.sigViber || '', sigEmail: d.sigEmail || '', ok: Object.assign({}, d.ok) });
  q.lay = { photos: l.photos !== false, scope: on('scope'), exclusions: on('exclusions'), options: on('options'), serviceTerms: String(l.serviceTerms || '') };
  q.noSubject = !_qmTxt(s.subject);   // an old quotation with no subject stays without one
  q.items = (s.items || []).map((i) => {
    const e = by[i.lineKey] || {}, n = _qmPrLine(i.lineKey);
    return qmItem({ key: i.lineKey, itemId: i.itemId, itemNo: i.itemNo, name: i.itemName, ask: e.ask || '', askNo: i.origItemNo, asked: i.origItemName, brand: e.br || '', model: e.md || '', code: e.cc || '', specs: (e.sp || []).slice(), qty: i.qty, uom: i.uom, price: i.price,
      opt: i.optionNo, charge: i.chargeKind, basis: i.rateBasis, time: i.duration, scope: String(e.s || ''), blocks: (e.blocks || []).map((b) => ({ t: String(b.t || ''), b: String(b.b || '') })), hide: !!e.hide, group: String(e.g || ''), vat: i.vat,
      prLine: n, prPrice: prBy[n] === undefined ? null : prBy[n] });
  });
  return q;
}
/** Which design the PDF is printed in: a quotation made before this page keeps its look until one of the new facts is used. */
function qmDesign(q) {
  if (q.v >= 3 || q.budget || (q.items || []).some((i) => i.ask || i.brand || i.model || i.code || (i.specs || []).length)) return 3;
  return Math.max(2, +q.v || 1);
}
/** The same items for another client: the client, dates, number and request start new, and the prices must be looked at. */
function qmCopy(s, me, today, no) {
  const o = qmOpen(s), q = qmNew(me, today);
  q.quoteType = o.quoteType; q.serviceKind = o.serviceKind; q.lay = Object.assign({}, o.lay); q.recommendedOption = o.recommendedOption;
  q.doc.validity = o.doc.validity || '30 days';
  q.items = o.items.map((i) => { const t = qmLong(i) ? qmTidy(i) : i; return Object.assign({}, t, { key: qmKey(), itemId: t.itemId, ask: '', askNo: '', asked: '', code: '', prLine: 0, prPrice: null, model: t.model || (_qmBlank(t.itemNo) || _QM_CLIENT_CODE.test(t.itemNo) ? '' : t.itemNo) }); });
  q.from = { copy: no, on: s.date };
  return q;
}
/** Extra items for a client who already ordered: everything about the client stays, the items start empty. */
function qmExtra(s, today, no) {
  const o = qmOpen(s);
  return Object.assign(o, { v: 3, date: today, subject: '', items: [], discountPct: 0, recommendedOption: '', lay: { photos: true, scope: '', exclusions: '', options: '', serviceTerms: o.lay.serviceTerms }, doc: Object.assign({}, o.doc, { warranty: '', delivery: '', ok: {} }), from: { extra: no } });
}

/* ── what is saved ── */
/** "Torque wrench 3/4 in and 2 more": short, from the items, unless the rep typed one. */
function qmSubject(q) {
  if (_qmTxt(q.subject)) return _qmTxt(q.subject);
  const its = (q.items || []).filter((i) => _qmTxt(i.name));
  if (!its.length) return '';
  const first = _qmCut(qmSplit(its[0].name).name || its[0].name, 64);
  return (qmHire(q) ? 'Hire of ' : '') + first + (its.length > 1 ? ' and ' + (its.length - 1) + ' more' : '');
}
/** The warranty line: the one the rep typed, else from the brands of the items. '' when a brand has none set. */
function qmWarranty(q, brands) {
  if (_qmTxt(q.doc.warranty)) return _qmTxt(q.doc.warranty);
  const by = {}, order = [], look = {};
  Object.keys(brands || {}).forEach((k) => { look[k.toLowerCase()] = brands[k]; });
  for (const i of q.items || []) {
    const w = look[_qmTxt(i.brand).toLowerCase()];
    if (!w) return '';
    if (!by[w]) { by[w] = []; order.push(w); }
    if (by[w].indexOf(_qmTxt(i.brand)) < 0) by[w].push(_qmTxt(i.brand));
  }
  return order.length > 1 ? order.map((w) => w + ' (' + by[w].join(', ') + ')').join('; ') : (order[0] || '');
}
/** A quotation as the server stores it. `brands` fills the warranty from the brand when the rep typed none. */
function qmStored(q, brands) {
  const hire = qmHire(q), d = Object.assign({}, q.doc), v = qmDesign(q), t = _qmTxt;
  d.warranty = qmWarranty(q, brands); d.rfqNo = t(q.clientRefNo);
  if (hire) { d.availability = t(d.delivery); d.support = t(d.warranty); }
  if (!d.ok || !Object.keys(d.ok).length) delete d.ok;
  const lay = { template: 'full', photos: q.lay.photos !== false, blocks: { scope: !!t(q.lay.scope), exclusions: !!t(q.lay.exclusions), options: !!t(q.lay.options) }, scope: q.lay.scope || '', exclusions: q.lay.exclusions || '', options: q.lay.options || '' };
  if (hire && t(q.lay.serviceTerms)) lay.serviceTerms = q.lay.serviceTerms;
  lay.itemScopes = (q.items || []).map((i) => {
    const e = { k: i.key, s: i.scope || '' }, b = (i.blocks || []).filter((x) => t(x.t) || t(x.b)), sp = (i.specs || []).map(t).filter(Boolean);
    if (b.length) e.blocks = b.map((x) => ({ t: t(x.t), b: String(x.b || '') }));
    if (i.hide) e.hide = true;
    if (t(i.group)) e.g = t(i.group);
    if (t(i.ask)) e.ask = t(i.ask);
    if (t(i.brand)) e.br = t(i.brand);
    if (t(i.model)) e.md = t(i.model);
    if (t(i.code)) e.cc = t(i.code);
    if (sp.length) e.sp = sp;
    return e;
  });
  lay.v = v;
  return { customer: t(q.customer), date: q.date, subject: q.noSubject && !_qmTxt(q.subject) ? '' : qmSubject(q), discountPct: _qmN(q.discountPct), vatOption: q.vatOption || 'inclusive', vatReason: t(q.vatReason), budget: q.budget ? 'Yes' : '', cameBy: t(q.cameBy),
    plantSite: t(q.plantSite), clientRefNo: t(q.clientRefNo), quoteType: hire ? 'Service' : '', serviceKind: t(q.serviceKind), recommendedOption: t(q.recommendedOption), layoutJson: JSON.stringify(lay), docJson: JSON.stringify(d),
    items: (q.items || []).map((i) => ({ itemNo: t(i.itemNo) || 'N/A', itemName: t(i.name), qty: _qmNum(i.qty), price: _qmNum(i.price), uom: t(i.uom), origItemNo: t(i.askNo), origItemName: t(i.asked) || t(i.ask), vat: t(i.vat), itemId: t(i.itemId), lineKey: i.key,
      optionNo: t(i.opt), chargeKind: t(i.charge), rateBasis: t(i.basis), duration: _qmN(i.time) || '' })) };
}
function qmTotals(q) { return _qmTotals(qmStored(q)); }
/** What the page sends for a save of a quotation that has a number. `st` is the stored form. */
function qmParams(st) { return Object.assign({}, st, { items: JSON.stringify(st.items) }); }
/** What the page sends for a first save: [action, params]. The server gives the number, and it starts as a Draft: a
 *  quotation saved without that word went to approval at once, before its PDF was made (2026-6200). */
function qmCreate(q, st, ref) {
  const more = { autoNumber: true, status: 'Draft', clientRef: ref };
  if (q.salesperson) more.salesperson = q.salesperson;
  if (st.items.some((i) => _qmN(i.price) === 0)) more.confirmZero = true;      // asked and answered on the page ("It is free")
  if (q.from && q.from.pr) return ['createQuotationFromPR', Object.assign(qmPrParams(q, st), more)];
  if (q.clientNo) more.clientNo = q.clientNo;
  return ['createQuotation', Object.assign(qmParams(st), more)];
}
/** A first save from a request: the server builds the lines from management's prices; the page says what it changed. */
function qmPrParams(q, st) {
  const edits = {}, extra = [], order = [], lines = [];
  st.items.forEach((s, n) => {
    const i = q.items[n];
    order.push(s.lineKey);
    if (!i.prLine) { extra.push(s); return; }
    lines.push(i.prLine);
    const e = { lineKey: s.lineKey, itemNo: s.itemNo, itemName: s.itemName, uom: s.uom, optionNo: s.optionNo };
    if (_qmN(i.qty) !== _qmN(i.prQty)) e.qty = s.qty;
    if (i.prPrice !== null && Math.abs(_qmN(i.price) - _qmN(i.prPrice)) > 0.004) e.price = s.price;
    if (s.chargeKind) Object.assign(e, { chargeKind: s.chargeKind, rateBasis: s.rateBasis, duration: s.duration });
    edits[i.prLine] = e;
  });
  const p = Object.assign({}, st, { prNo: q.from.pr, edits: JSON.stringify(edits), order: JSON.stringify(order), lines: JSON.stringify(lines) });
  delete p.items; delete p.customer;
  if (extra.length) p.extraItems = JSON.stringify(extra);
  if (q.clientNo && !q.from.prClient) p.clientNo = q.clientNo;   // a request that was on no client gets the one the rep chose
  return p;
}
/** What the PDF route is given. `photos` is {lineKey: dataUrl}. The numbers and words come from the stored form only. */
function qmPdfPayload(st, o) {
  o = o || {};
  const l = _qmJson(st.layoutJson), d = _qmJson(st.docJson), by = {}, v = +l.v || 1, on = (k) => (l.blocks && l.blocks[k] === false ? '' : String(l[k] || ''));
  (l.itemScopes || []).forEach((e) => { if (e && e.k) by[e.k] = e; });
  return { quotationNo: o.no || 'DRAFT', rev: o.rev || 0, customer: st.customer, date: st.date, vatOption: st.vatOption || 'inclusive', discountPct: st.discountPct, descMode: d.descMode || 'long', photos: l.photos !== false, designVersion: v < 3 ? Math.max(2, v) : v,
    docType: st.quoteType === 'Service' ? 'Service' : '', recommendedOption: st.recommendedOption, budget: !!st.budget,
    items: (st.items || []).map((i) => {
      const e = by[i.lineKey] || {};
      return { itemNo: i.itemNo || 'N/A', itemName: i.itemName || i.itemNo, description: i.itemName || '', qty: i.qty, price: i.price, uom: i.uom || '', optionNo: i.optionNo || '', chargeKind: i.chargeKind || '', rateBasis: i.rateBasis || '', duration: i.duration || '',
        origItemNo: i.origItemNo || '', origItemName: i.origItemName || '', scope: e.s || '', blocks: e.blocks || [], hidePrice: !!e.hide, group: e.g || '', ask: e.ask || '', brand: e.br || '', model: e.md || '', clientCode: e.cc || '', specs: d.descMode === 'short' && v >= 3 ? [] : (e.sp || []),
        imageDataUrl: l.photos !== false && o.photos ? (o.photos[i.lineKey] || '') : '' };
    }),
    doc: Object.assign({}, d, { ok: undefined, subject: st.subject, rfqNo: st.clientRefNo || d.rfqNo || '', plantSite: st.plantSite, cameBy: st.cameBy, serviceTerms: st.quoteType === 'Service' ? String(l.serviceTerms || '') : '',
      sigViber: d.sigViber || d.sigMobile || '', scope: on('scope'), exclusions: on('exclusions'), options: on('options') }) };
}
/** What is written beside the saved PDF, so anyone can tell whether it still matches the quotation. */
function qmPdfData(st, hasImages) {
  const d = _qmJson(st.docJson);
  return { v: 1, doc: Object.assign({}, d, { ok: undefined, subject: st.subject, plantSite: st.plantSite }), vatOption: st.vatOption || 'inclusive', descMode: d.descMode || 'long', hasImages: !!hasImages,
    stamp: { customer: st.customer, date: st.date, subject: st.subject, discountPct: _qmN(st.discountPct), vatOption: st.vatOption || 'inclusive', items: st.items.map((i) => i.itemNo + '|' + _qmN(i.qty) + '|' + _qmN(i.price)), mark: _qmStamp(st) } };
}
/** Does the saved PDF show this record? 'none', 'fresh', 'stale' or 'unknown' (made before anything was written beside it). */
function qmPdfState(rec, st) {
  if (!rec.pdfLink) return 'none';
  const s = _qmJson(rec.pdfData).stamp;
  if (!s) return 'unknown';
  if (s.mark) return s.mark === _qmStamp(st) ? 'fresh' : 'stale';
  const same = s.customer === st.customer && _qmTxt(s.date).slice(0, 10) === st.date && _qmTxt(s.subject) === _qmTxt(st.subject) && _qmN(s.discountPct) === st.discountPct &&
    (s.items || []).join('~') === st.items.map((i) => i.itemNo + '|' + i.qty + '|' + i.price).join('~');
  return same ? 'fresh' : 'stale';
}

/* ── the checks ── */
const _QM_NCR = 'manila makati taguig pasig quezon city mandaluyong pasay paranaque muntinlupa caloocan valenzuela marikina malabon navotas las pinas san juan city'.split(' ');
const _QM_PROV = ['abra', 'agusan', 'aklan', 'albay', 'antique', 'apayao', 'aurora', 'basilan', 'bataan', 'batanes', 'batangas', 'benguet', 'biliran', 'bohol', 'bukidnon', 'bulacan', 'cagayan de oro', 'cagayan', 'camarines norte', 'camarines sur', 'camiguin',
  'capiz', 'catanduanes', 'cavite', 'cebu', 'cotabato', 'davao', 'dinagat', 'guimaras', 'ifugao', 'ilocos norte', 'ilocos sur', 'iloilo', 'isabela', 'kalinga', 'la union', 'laguna', 'lanao', 'leyte', 'maguindanao', 'marinduque', 'masbate', 'mindoro',
  'misamis', 'mountain province', 'negros occidental', 'negros oriental', 'nueva ecija', 'nueva vizcaya', 'palawan', 'pampanga', 'pangasinan', 'quirino', 'rizal', 'romblon', 'samar', 'sarangani', 'siquijor', 'sorsogon', 'sultan kudarat', 'sulu', 'surigao',
  'tarlac', 'tawi', 'zambales', 'zamboanga', 'quezon'];
/** The provinces a text names ('metro manila' for its cities). */
function qmPlaces(text) {
  let t = ' ' + _qmTxt(text).toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').replace(/ñ/g, 'n') + ' ';
  const out = [];
  if (/ (metro manila|ncr|makati|taguig|pasig|mandaluyong|pasay|paranaque|muntinlupa|caloocan|valenzuela|marikina|malabon|navotas|las pinas|quezon city|manila) /.test(t)) { out.push('metro manila'); t = t.replace(/ quezon city /g, ' '); }
  _QM_PROV.forEach((p) => { if (t.indexOf(' ' + p + ' ') >= 0) { out.push(p); t = t.split(' ' + p + ' ').join(' '); } });
  return out;
}
const _QM_NOTE = /\b(tbc|tbd|to be confirmed|for checking|pls\.? check|please check|double[- ]check|confirm (?:with|w\/)|ask (?:sir|ma'?am|boss)|not for (?:the )?client|internal (?:note|only)|supplier'?s? price|our cost|landed cost|delete this|remove this|sample text|lorem ipsum)\b|\?\?+|\bxxx+\b/i;
const _QM_BROKEN = /\uFFFD|â€|Ã.|Â[^\s\w]|\u0000|ï»¿/;
const _qmYears = (s) => { const m = /(\d+(?:\.\d+)?|one|two|three|six)\s*[-(\d)\s]*(year|yr|month)/i.exec(_qmTxt(s)); if (!m) return ''; const n = { one: 1, two: 2, three: 3, six: 6 }[m[1].toLowerCase()] || +m[1]; return n * (/^m/i.test(m[2]) ? 1 : 12); };

/** Everything that stands between this quotation and the client: [{id, lv: 'stop'|'ok', t, at, fix: [[label, act, …args]]}].
 *  `c` is what the page knows: {client: {vatType, places}|null, brands, photo(item), sameAs(item), one: approvals words}.
 *  A 'stop' is fixed, or answered ("Yes, 1 day"): the answer is kept with what it answered, so a later change asks again. */
function qmChecks(q, c) {
  c = c || {};
  const L = [], ok = (q.doc && q.doc.ok) || {}, hire = qmHire(q), items = q.items || [], many = items.length > 1;
  const stop = (id, t, at, fix) => L.push({ id, lv: 'stop', t, at, fix: fix || [] }), fine = (t) => L.push({ id: '', lv: 'ok', t, at: '', fix: [] });
  /** A question the rep may answer: shown as done once answered for this same text. */
  const ask = (id, mark, t, at, fix, yes, said) => { const m = String(mark); if (ok[id] === m) { if (said) fine(said); return; } stop(id, t, at, (fix || []).concat([[yes, 'ok', id, m]])); };
  const who = (i, n) => (many ? 'Item ' + (n + 1) : 'The item');
  if (!_qmTxt(q.customer)) stop('client', 'Choose the client', 'client', [['Choose', 'open', 'client']]);
  if (!items.length) stop('items', 'Add at least one item', 'add', [['Pick an item', 'open', 'add']]);
  const noPic = [];
  items.forEach((i, n) => {
    const W = who(i, n), at = 'i:' + i.key;
    if (!_qmTxt(i.name)) stop('name:' + i.key, W + ' has no name', at, [['Type it', 'open', at, 'name']]);
    if (!(_qmNum(i.qty) > 0)) stop('qty:' + i.key, W + ' needs a quantity', at, [['Type it', 'open', at, 'qty']]);
    if (!(_qmNum(i.price) >= 0)) stop('price:' + i.key, W + ' needs a price', at, [['Type it', 'open', at, 'price']]);
    else if (_qmN(i.price) === 0) ask('free:' + i.key, '0', W + ' has no price', at, [['Type the price', 'open', at, 'price']], 'It is free', W + ' is free of charge');
    if (_QM_CLIENT_CODE.test(_qmTxt(i.model))) stop('code:' + i.key, W + ': this model number looks like the client\'s own item code', at, [['Move it to client code', 'code', i.key]]);
    if (hire && qmTimed(i) && _qmN(i.time) <= 1 && !/deposit|mobil|consum/i.test(i.charge)) ask('time:' + i.key, i.basis, W + ': is the hire really 1 ' + _qmTxt(i.basis).toLowerCase().replace(/s$/, '') + '?', at, [['Set the time', 'open', at, 'time']], 'Yes, it is', '');
    if (qmLong(i) && qmDesign(q) >= 3) ask('long:' + i.key, i.name.length, W + ': the name is a whole block of text', at, [['Sort it into name, brand, model and details', 'tidy', i.key]], 'Leave it', '');
    if (q.lay.photos !== false && c.photo && !c.photo(i) && !/deposit|operator|mobil/i.test(i.charge)) noPic.push([i, n]);
    const same = c.sameAs && c.sameAs(i);
    if (same) ask('same:' + i.key, same.name, W + ' has the same photo as ' + _qmCut(same.name, 40), at, [['Change the photo', 'photo', i.key]], 'It is right', '');
  });
  if (noPic.length) {
    const mark = noPic.map((x) => x[0].key).join();
    ask('photo', mark, noPic.length === 1 ? who(noPic[0][0], noPic[0][1]) + ' has no photo' : 'Items ' + noPic.map((x) => x[1] + 1).join(', ').replace(/, (\d+)$/, ' and $1') + ' have no photo', 'i:' + noPic[0][0].key,
      [['Choose a photo', 'photo', noPic[0][0].key]], noPic.length === 1 ? 'Send without it' : 'Send without them', '');
  }
  if (q.from && q.from.copy) ask('old', q.from.copy, 'The prices come from ' + q.from.copy + (q.from.on ? ' of ' + (c.day ? c.day(q.from.on) : q.from.on) : ''), 'items', [['Ask management for new prices', 'askprice']], 'They are still right', 'You checked the old prices');
  const groups = {}; items.forEach((i) => { const k = _qmTxt(i.opt); if (k) groups[k] = 1; });
  const gk = Object.keys(groups);
  if (gk.length === 1) stop('opt1', 'Option ' + gk[0] + ' is the only option', 'items', [['Make it an ordinary item', 'nooption']]);
  else if (gk.length > 1 && !groups[_qmTxt(q.recommendedOption)]) stop('optrec', 'Which option do you recommend? The total uses it', 'total', gk.map((k) => ['Option ' + k, 'recommend', k]));
  if (_qmTxt(q.customer)) {
    if (!_qmTxt(q.doc.attention)) ask('contact', q.customer, 'Who is it addressed to?', 'client', [['Type the contact', 'open', 'client', 'doc.attention']], 'No contact person', '');
    const want = { 'VAT-12': 'inclusive', 'VAT-0': 'zero', 'VAT-EX': 'exclusive' }[(c.client && c.client.vatType) || ''], word = (k) => (QM_VATS.filter((x) => x[0] === k)[0] || ['', k])[1];
    if (!q.vatOption) stop('vat', 'This client has no tax type on record. Which one is it?', 'total', QM_VATS.map((x) => [x[1], 'vat', x[0]]));
    else if (want && want !== q.vatOption && !_qmTxt(q.vatReason)) stop('vat', 'The client\'s record says "' + word(want) + '", this quotation says "' + word(q.vatOption) + '"', 'total', [['Use the client\'s', 'vat', want], ['Say why', 'open', 'total', 'vatReason']]);
    else fine(want === q.vatOption ? word(want) + ', from the client\'s record' : word(q.vatOption) + (_qmTxt(q.vatReason) ? ': ' + _qmCut(q.vatReason, 60) : ''));
    if (q.cameBy === 'RFQ' && !_qmTxt(q.clientRefNo)) stop('rfq', 'The RFQ number is empty', 'client', [['Type it', 'open', 'client', 'clientRefNo'], ['Asked by email', 'came', 'Email'], ['By Viber', 'came', 'Viber'], ['By phone', 'came', 'Phone']]);
    const site = qmPlaces(q.plantSite), home = (c.client && c.client.places) || [];
    if (site.length && home.length && !site.some((p) => home.indexOf(p) >= 0)) ask('site', q.plantSite, 'Deliver to ' + _qmCut(q.plantSite, 50) + ': the client\'s record says ' + home.map((p) => p.replace(/\b\w/g, (x) => x.toUpperCase())).join(', '), 'client', [['Change it', 'open', 'client', 'plantSite']], 'It is right', '');
  }
  if (items.length) {
    if (!_qmTxt(q.doc.delivery)) stop('delivery', hire ? 'When is it available?' : 'When can you deliver?', 'terms', (hire ? ['Ready now', '1 week after order'] : QM_DELIVERY.slice(0, 3)).map((v) => [v, 'term', 'delivery', v]));
    if (!_qmTxt(q.doc.payment)) stop('payment', 'How will they pay?', 'terms', QM_PAYMENT.map((v) => [v, 'term', 'payment', v]));
    if (!_qmTxt(q.doc.validity)) stop('validity', 'How long is the price good for?', 'terms', QM_VALID.map((v) => [v, 'term', 'validity', v]));
    if (!hire && !qmWarranty(q, c.brands)) stop('warranty', 'Which warranty do you give?', 'terms', QM_WARRANTY.slice(0, 2).map((v) => [v, 'term', 'warranty', v]).concat([['Another', 'open', 'terms', 'doc.warranty']]));
    const wt = _qmYears(qmWarranty(q, c.brands)), other = items.map((i, n) => [i, n, (i.specs || []).concat(String(i.scope || '').split('\n'), String(i.name).split('\n')).filter((x) => /warranty/i.test(x)).map(_qmYears).filter(Boolean)[0]]).filter((x) => x[2] && wt && x[2] !== wt)[0];
    if (other) ask('two', other[2] + '/' + wt, who(other[0], other[1]) + ' says another warranty than the terms', 'i:' + other[0].key, [['See the item', 'open', 'i:' + other[0].key, 'specs'], ['See the terms', 'open', 'terms']], 'Both are right', '');
    const texts = [['Subject', q.subject, 'more'], ['Note', q.doc.note, 'more'], ['Scope of supply', q.lay.scope, 'more'], ['Not included', q.lay.exclusions, 'more'], ['Extra offers', q.lay.options, 'more'], ['Delivery', q.doc.delivery, 'terms'], ['Payment', q.doc.payment, 'terms']]
      .concat(items.map((i, n) => [who(i, n), [i.name, i.ask, (i.specs || []).join('\n'), i.scope, (i.blocks || []).map((b) => b.t + ' ' + b.b).join('\n')].join('\n'), 'i:' + i.key]));
    texts.forEach((x) => {
      const m = _QM_NOTE.exec(_qmTxt(x[1]));
      if (m) ask('note:' + x[0], m[0], x[0] + ' says "' + _qmCut(m[0], 24) + '". The client will read it', x[2], [['Open', 'open', x[2]]], 'It is meant', '');
      if (_QM_BROKEN.test(String(x[1] || ''))) stop('chars:' + x[0], x[0] + ' has broken characters from a paste', x[2], [['Clean them', 'clean', x[2]]]);
    });
    if (!_qmTxt(q.doc.sigName) || !_qmTxt(q.doc.sigDesignation) || !_qmTxt(q.doc.sigMobile || q.doc.sigEmail)) stop('sign', 'Your name, title and number are not complete', 'more', [['Fill them in', 'open', 'more', !_qmTxt(q.doc.sigName) ? 'doc.sigName' : !_qmTxt(q.doc.sigDesignation) ? 'doc.sigDesignation' : 'doc.sigMobile']]);
    const size = qmStored(q, c.brands).layoutJson.length;
    if (size > 45000) stop('size', 'The details are too long to save (' + size.toLocaleString() + ' characters, the most is 45,000)', 'items', [['Open the items', 'open', 'i:' + items[0].key]]);
    const fromReq = items.filter((i) => i.prPrice !== null), moved = fromReq.filter((i) => Math.abs(_qmN(i.price) - _qmN(i.prPrice)) > 0.004);
    if (moved.length) fine((moved.length > 1 ? moved.length + ' prices differ' : 'One price differs') + ' from management\'s: they see it in the approval');
    else if (fromReq.length && fromReq.length === items.length) fine('Prices are the same as management\'s');
    else if (fromReq.length < items.length) fine('Typed prices: management sees them in the approval');
    if (_qmN(q.discountPct) > 0) fine('A discount of ' + _qmN(q.discountPct) + '%: management sees it in the approval');
  }
  return L.sort((a, b) => (a.lv === 'ok' ? 1 : 0) - (b.lv === 'ok' ? 1 : 0));
}
/** The checks a change must pass: only what the version the client already has did not have too. */
function qmLateChecks(q, was, c) {
  const old = {};
  qmChecks(was, c).forEach((x) => { if (x.lv === 'stop') old[x.id + '|' + x.t] = 1; });
  return qmChecks(q, c).filter((x) => x.lv === 'stop' && !old[x.id + '|' + x.t]);
}
/** Sale to hire and back: the hire's own three facts come and go with it. */
function qmSetKind(q, kind) {
  q.quoteType = kind === 'Service' ? 'Service' : '';
  q.items.forEach((i) => {
    if (q.quoteType) { i.charge = i.charge || 'Rental'; if (!i.basis) { i.basis = 'DAYS'; i.time = i.time || 1; } } else { i.charge = ''; i.basis = ''; i.time = ''; }
  });
  if (!q.quoteType) { q.serviceKind = ''; q.lay.serviceTerms = ''; }
  return q;
}
/** Text cleaned of what a paste breaks. */
function qmClean(s) {
  return String(s || '').replace(/â€™|â€˜/g, "'").replace(/â€œ|â€\u009d|â€/g, '"').replace(/â€“|â€”/g, '-').replace(/Â(?=[^\w\s])/g, '').replace(/Ã‚/g, '').replace(/ï»¿|\u0000|\uFFFD/g, '');
}
/** Changes as the page lists them: a code that moved with its model is one change, not two. */
function qmShowChanges(list) {
  return (list || []).filter((c) => !(c.k === 'code' && (list || []).some((m) => m.k === 'model' && m.what.replace(/^Model/, '') === c.what.replace(/^Item code/, '') && m.to === c.to)));
}
/** Where a record stands: draft, back, wait, waitchange, sentback, approved, sent, ordered, closed. */
function qmStage(rec, ordered) {
  const st = _qmTxt(rec.status) || 'Draft', rs = _qmTxt(rec.revState);
  if (ordered) return 'ordered';
  if (st === 'Rejected') return 'back';
  if (/^Pending/.test(st)) return 'wait';
  if (['Lost', 'Not Pursued', 'Cancelled'].indexOf(st) >= 0) return 'closed';
  if (st === 'Approved' || st === 'Sent') return rs === 'Waiting' ? 'waitchange' : rs === 'Sent back' ? 'sentback' : st === 'Sent' ? 'sent' : 'approved';
  return 'draft';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { _qmTxt, _qmNum, _qmN, _qmR2, _qmTotals, _qmBad, _qmChanges, _qmStamp, _qmPriceCheck, _qmMoney, _qmJson, qmKey, qmItem, qmNew, qmSplit, qmLong, qmTidy, qmFromPr, qmBase, qmOpen, qmDesign, qmCopy, qmExtra, qmSubject,
    qmWarranty, qmStored, qmTotals, qmParams, qmCreate, qmPrParams, qmPdfPayload, qmPdfData, qmPdfState, qmPlaces, qmChecks, qmLateChecks, qmSetKind, qmClean, qmShowChanges, qmStage };
}
