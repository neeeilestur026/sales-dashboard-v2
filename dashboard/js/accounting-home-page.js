/* accounting-home-page.js — A292 · the accounting home's own glue, loaded last by accounting-home.html.
 *
 * accounting-home.js fills the shipments list and the timeline by id, accounting-profit.js the
 * revenue table and the profit report; this file carries what the page's inline scripts used to:
 * the date in the rail, the action strip's mount and its count, the KPI snapshot the slab shows
 * (four reads from the process flow), the document viewer the timeline opens by name, the
 * monitoring section's collapse, the rail links, the slab tag's tone and the one load moment.
 * A432 (20 Dec 2026, 4.2) — the slab and the shipment blocks left the home: "Needs you" is the main block (count, amount
 * and one button a line), and four key numbers sit under it (loadKeyNums). Nothing on the home appears twice.
 * The globals it defines on purpose are the three the markup calls by name: acctOpenDocViewer,
 * acctCloseDocViewer, acctSmToggleSection. Every browser API is feature-checked so the script
 * also runs inside the test harness's bare DOM. */
(function () {
  'use strict';
  if (document.body && document.body.classList) document.body.classList.add('ac-js');
  var REDUCED = false;
  try { REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  var $ = function (id) { return document.getElementById(id); };
  var on = function (target, ev, fn) { if (target && typeof target.addEventListener === 'function') target.addEventListener(ev, fn); };
  var later = function (fn, ms) { return setTimeout(fn, ms); };
  var observe = function (el, fn, opts) {
    if (!el || typeof MutationObserver !== 'function') return null;
    var mo = new MutationObserver(fn); mo.observe(el, opts); return mo;
  };
  var pop = function (el) { if (el && el.classList) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } };
  var esc = hxEsc;
  // ONE DOMContentLoaded listener for the whole file (the test harness keeps only the last one registered).
  var READY = []; var ready = function (fn) { READY.push(fn); };

  // ── Date and the day line ──
  if (typeof hxDatePill === 'function') hxDatePill();   // A302: the shared date pill

  // ── The action strip (A146) ──
  ready(function () {
    if (typeof flowActionsStrip === 'function') later(function () { flowActionsStrip('flowActionCenter', { rich: true }); }, 300);   // A432: count, amount, one button
  });

  // ── The inbox count follows whatever the strip renders ──
  (function () {
    var box = $('flowActionCenter'), count = $('inboxCount'), inbox = $('inbox');
    if (!box) return;
    var last = null;
    var all = inbox || box;   // A432 — the incentives and the daily report are lines in "Needs you" too
    function recount() {
      var n = typeof all.querySelectorAll === 'function' ? all.querySelectorAll('a.fa-row').length : 0;
      if (count) {
        count.textContent = String(n);
        if (count.classList) count.classList.toggle('zero', n === 0);
        if (last !== null && last !== n) pop(count);
      }
      if (inbox && inbox.classList) inbox.classList.toggle('zero', n === 0);
      last = n;
    }
    observe(all, recount, { childList: true, subtree: true });
    recount();
  })();

  /* ── A432 — 4.2: the four key numbers under "Needs you" (read-only, from the flow backend) ──
     Receivables outstanding (every open receivable), payables due this week (unpaid, due within seven days or past due),
     payment requests waiting (submitted, not yet paid), cash collected this month (net of EWT; voided ones are left out
     by the read). The old slab's sales, cost, profit and stock figures are on the reports page. */
  function loadKeyNums() {
    var set = function (id, v) { var el = $(id); if (el) el.textContent = v; };
    if (typeof _flowConfigured !== 'function' || !_flowConfigured()) { set('kArSub', 'Flow backend not configured'); return; }
    var today = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10);
    var wk = new Date(today + 'T00:00:00Z'); wk.setUTCDate(wk.getUTCDate() + 7); var week = wk.toISOString().slice(0, 10);
    var month = today.slice(0, 7);
    var day = function (v) { return typeof flowDate === 'function' ? (flowDate(v) || '') : String(v || '').slice(0, 10); };
    var many = function (n, one, more) { return n + ' ' + (n === 1 ? one : more); };
    Promise.all([
      fetchFlow('getARAging').catch(function () { return null; }),
      fetchFlow('getAPAging').catch(function () { return null; }),
      fetchFlow('getPaymentRequests').catch(function () { return null; }),
      fetchFlow('getCollections').catch(function () { return null; }),
    ]).then(function (r) {
      if (r[0]) {
        var ar = ((r[0].data) || []).filter(function (a) { return !/^(paid|void)/i.test(String(a.status || '').trim()) && flowNum(a.outstanding) > 0.005; });
        var late = ar.filter(function (a) { return day(a.dueDate) && day(a.dueDate) < today; });
        set('kAr', flowMoney(ar.reduce(function (t, a) { return t + flowNum(a.outstanding); }, 0), 'PHP'));
        set('kArSub', many(ar.length, 'receivable', 'receivables') + (late.length ? ', ' + late.length + ' past due' : ''));
      } else set('kArSub', 'Could not load');
      if (r[1]) {
        var ap = ((r[1].data) || []).filter(function (a) { var d = day(a.dueDate); return String(a.status || '').toLowerCase() !== 'paid' && d && d <= week && flowNum(a.amountPHP) - flowNum(a.paidPHP) > 0.005; });
        var apLate = ap.filter(function (a) { return day(a.dueDate) < today; });
        set('kAp', flowMoney(ap.reduce(function (t, a) { return t + Math.max(0, flowNum(a.amountPHP) - flowNum(a.paidPHP)); }, 0), 'PHP'));
        set('kApSub', many(ap.length, 'payable', 'payables') + (apLate.length ? ', ' + apLate.length + ' already past due' : ''));
      } else set('kApSub', 'Could not load');
      if (r[2]) {
        var php = function (p) { return (typeof flowPrAmountCur === 'function' && flowPrAmountCur(p) !== 'PHP') ? flowNum(p.amountPHPEst) : flowNum(p.amount); };
        var prs = ((r[2].data) || []).filter(function (p) { return /^pending|^approved$/i.test(String(p.status || '').trim()); });
        var toPay = prs.filter(function (p) { return /^approved$/i.test(String(p.status || '').trim()); }).length;
        set('kPr', flowMoney(prs.reduce(function (t, p) { return t + php(p); }, 0), 'PHP'));
        set('kPrSub', many(prs.length, 'request', 'requests') + (toPay ? ', ' + toPay + ' approved to pay' : ''));
      } else set('kPrSub', 'Could not load');
      if (r[3]) {
        var cols = ((r[3].data) || []).filter(function (c) { return day(c.date).slice(0, 7) === month; });
        set('kCol', flowMoney(cols.reduce(function (t, c) { return t + (c.netCash != null ? flowNum(c.netCash) : flowNum(c.amount) - flowNum(c.ewt)); }, 0), 'PHP'));
        set('kColSub', many(cols.length, 'payment', 'payments') + ', net of tax withheld');
      } else set('kColSub', 'Could not load');
    });
  }
  ready(loadKeyNums);


  // ── The document viewer the timeline opens by name ──
  function extractDriveFileId(url) {
    if (!url) return null;
    var m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  }
  window.acctOpenDocViewer = function (title, url) {
    var t = $('acctDocViewerTitle'), a = $('acctDocViewerOpenBtn'), body = $('acctDocViewerBody'), ov = $('acctDocViewerOverlay');
    if (t) t.textContent = title;
    if (a) a.href = url;
    var fileId = extractDriveFileId(url);
    if (body) {
      body.innerHTML = fileId
        ? '<iframe class="ac-docframe" src="https://drive.google.com/file/d/' + fileId + '/preview" allowfullscreen title="' + esc(title) + '"></iframe>'
        : '<div class="ac-docfallback"><p>Stored in the Drive folder</p><a href="' + esc(url) + '" target="_blank" class="btn btn-primary btn-sm">Open in Drive</a></div>';
    }
    if (ov) ov.style.display = 'flex';
  };
  window.acctCloseDocViewer = function () {
    var ov = $('acctDocViewerOverlay'), body = $('acctDocViewerBody');
    if (ov) ov.style.display = 'none';
    if (body) body.innerHTML = '';
  };

  // ── The monitoring section collapses under its header button ──
  window.acctSmToggleSection = function (btn) {
    var body = $('acctSmBody'); if (!body) return;
    var hidden = body.style.display === 'none';
    body.style.display = hidden ? '' : 'none';
    var b = btn || $('acctSmToggle');
    if (b && typeof b.setAttribute === 'function') b.setAttribute('aria-expanded', hidden ? 'true' : 'false');
  };

  // ── Rail links and the active section ──
  (function () {
    var scrollTo = function (el) { if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); };
    var links = Array.prototype.slice.call(document.querySelectorAll('.hx-rail-nav a[href^="#"]'));
    links.forEach(function (a) {
      on(a, 'click', function (ev) {
        var t = $(a.getAttribute('href').slice(1));
        if (!t) return;
        ev.preventDefault(); scrollTo(t);
        if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', a.getAttribute('href'));
      });
    });
    if (typeof IntersectionObserver !== 'function' || !links.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id); });
      });
    }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
    ['inbox', 'keyNums', 'profit'].forEach(function (id) { var el = $(id); if (el) io.observe(el); });
  })();

  // ── The one load moment: when gross profit lands, or after 1.5 s ──
  (function () {
    var armed = false, timer = null;
    function moment() {
      if (armed || REDUCED || !document.body || !document.body.classList) return;
      armed = true;
      document.body.classList.add('ac-load');
      later(function () { document.body.classList.remove('ac-load'); }, 2400);
    }
    var k = $('kAr');
    observe(k, function () { if (/\d/.test(k.textContent || '')) { clearTimeout(timer); moment(); } }, { childList: true, characterData: true, subtree: true });
    ready(function () { timer = later(moment, 1500); });
  })();

  on(document, 'DOMContentLoaded', function () { READY.forEach(function (f) { f(); }); });
})();
