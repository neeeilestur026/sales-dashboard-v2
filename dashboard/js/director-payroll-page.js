/* director-payroll-page.js — A444 · the Payroll page's own glue (the parts of A288's page script that belong to payroll):
   the figures that count up, the bar of what the cost is made of, and the mark that slides under the open tab. The payroll
   itself is js/director-home.js; dhSetNumber is the only global made here, and that script calls it when it exists. Every
   browser API is feature-checked so the script also runs inside the test harness's bare DOM. */
(function () {
  'use strict';
  document.body.classList.add('dh-js');
  var REDUCED = false;
  try { REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  var on = function (target, ev, fn) { if (target && typeof target.addEventListener === 'function') target.addEventListener(ev, fn); };
  var later = function (fn, ms) { return setTimeout(fn, ms); };

  // ── Numbers count up. Writes the exact final text on the last frame; synchronous under reduced motion. ──
  window.dhSetNumber = function (el, text) {
    if (!el) return;
    text = String(text);
    var num = function (s) { return parseFloat(String(s || '').replace(/[^0-9.\-]/g, '')); };
    var to = num(text), from = num(el.textContent);
    var canAnimate = !REDUCED && typeof requestAnimationFrame === 'function' && window.performance && !isNaN(to) && !isNaN(from) && from !== to;
    if (!canAnimate) { el.textContent = text; return; }
    var prefix = (text.match(/^[^0-9\-]*/) || [''])[0];
    var decimals = ((text.split('.')[1] || '').match(/^[0-9]*/) || [''])[0].length;
    var t0 = performance.now(), dur = 450;
    if (el._dhRaf) cancelAnimationFrame(el._dhRaf);
    var step = function (now) {
      var p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      var v = from + (to - from) * e;
      el.textContent = p < 1
        ? prefix + v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
        : text;
      if (p < 1) el._dhRaf = requestAnimationFrame(step); else el._dhRaf = null;
    };
    el._dhRaf = requestAnimationFrame(step);
  };

  // ── What the cost is made of: net pay, deductions, employer share ──
  on(document, 'dh:kpis', function (ev) {
    var d = (ev && ev.detail) || {}, tot = (d.gross || 0) + (d.share || 0), comp = document.querySelector('.dh-comp');
    if (!comp || !(tot > 0)) return;
    var set = function (cls, v) { var i = comp.querySelector('i.' + cls); if (i && i.style && typeof i.style.setProperty === 'function') i.style.setProperty('--dh-w', String(Math.max(0, Math.min(1, v / tot)))); };
    set('net', d.net || 0); set('ded', d.ded || 0); set('share', d.share || 0);
  });

  // ── The mark slides under whichever .dh-tab is open ──
  (function () {
    var seg = document.querySelector('.dh-seg'); var ind = seg && seg.querySelector('.dh-seg-ind');
    if (!seg || !ind) return;
    var tabs = Array.prototype.slice.call(seg.querySelectorAll('.dh-tab'));
    function place() {
      var a = seg.querySelector('.dh-tab.active'); if (!a || typeof seg.getBoundingClientRect !== 'function') return;
      var sr = seg.getBoundingClientRect(), ar = a.getBoundingClientRect();
      ind.style.width = ar.width + 'px';
      ind.style.transform = 'translateX(' + (ar.left - sr.left - seg.clientLeft + seg.scrollLeft) + 'px)';
      if (!seg.classList.contains('has-ind')) seg.classList.add('has-ind');
    }
    if (REDUCED) return;   // the CSS fallback paints the open tab itself
    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(place);
      tabs.forEach(function (t) { mo.observe(t, { attributes: true, attributeFilter: ['class'] }); });
    } else {
      on(seg, 'click', function () { later(place, 0); });
    }
    var timer = null;
    on(window, 'resize', function () { clearTimeout(timer); timer = later(place, 80); });
    on(seg, 'scroll', place);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    on(window, 'load', place);
    place();
  })();
})();
