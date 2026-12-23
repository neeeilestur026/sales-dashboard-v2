/* hx-tools.js — A450 (Neil, 23 Dec 2026): the one-time tools of a page (import, renumber, fill in, correct old records) sit
 * behind ONE button for admin, and a risky action of a row sits behind More.
 *
 * Nothing is rebuilt: the page's own buttons stay in the page, marked data-tool="its name", and css/flow.css hides them only
 * in admin's Apple look. <button data-tools> lists the ones the page has switched on (a tool the page itself keeps hidden is
 * not listed) and presses the real one, so each keeps its own question and its own message. A tool that is a card opens in
 * its place. <button data-more> lists the data-more-item buttons beside it. The menu is the lists' own (.hx-l-menu). */
(function () {
  var open = null;   // { menu, btn }
  function shown(el) { return el.style.display !== 'none' && !el.hidden; }
  function nameOf(el) { return el.getAttribute('data-tool') || (el.textContent || '').trim(); }
  function held(btn) {
    if (btn.hasAttribute('data-tools')) return Array.prototype.filter.call(document.querySelectorAll('[data-tool]'), shown);
    return Array.prototype.slice.call(btn.parentNode.querySelectorAll('[data-more-item]'));
  }
  function close(back) {
    if (!open) return;
    var o = open; open = null;
    if (o.menu.parentNode) o.menu.parentNode.removeChild(o.menu);
    o.btn.setAttribute('aria-expanded', 'false');
    if (back) o.btn.focus();
  }
  function run(el) {
    if (/^(A|BUTTON)$/.test(el.tagName)) { el.click(); return; }
    var on = !el.classList.contains('tool-open');   // a card: it opens where it is, and the same line closes it
    el.classList.toggle('tool-open', on);
    if (!on) return;
    var d = el.querySelector('details'); if (d) d.open = true;
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    var f = el.querySelector('input,button'); if (f) f.focus({ preventScroll: true });
  }
  function show(btn) {
    var same = open && open.btn === btn;
    close(false);
    if (same) return;
    var list = held(btn), m = document.createElement('div');
    m.className = 'hx-l-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', (btn.textContent || '').trim());
    list.forEach(function (el) {
      var b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.textContent = (el.classList.contains('tool-open') ? 'Close ' : '') + nameOf(el);
      if (el.hasAttribute('data-danger')) b.className = 'danger';
      b.addEventListener('click', function () { close(false); run(el); });
      m.appendChild(b);
    });
    if (!list.length) { var p = document.createElement('div'); p.className = 'hx-l-none'; p.textContent = 'Nothing to run here now.'; m.appendChild(p); }
    document.body.appendChild(m);
    var r = btn.getBoundingClientRect();
    m.style.top = (window.scrollY + r.bottom + 4) + 'px';
    m.style.left = Math.max(8, window.scrollX + r.right - (m.offsetWidth || 180)) + 'px';
    m.style.transformOrigin = 'top right';
    btn.setAttribute('aria-expanded', 'true');
    open = { menu: m, btn: btn };
    var first = m.querySelector('button'); if (first) first.focus();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-tools],[data-more]') : null;
    if (b) { show(b); return; }
    if (open && !open.menu.contains(e.target)) close(false);
  });
  document.addEventListener('keydown', function (e) {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var l = Array.prototype.slice.call(open.menu.querySelectorAll('button')), i = l.indexOf(document.activeElement);
    if (!l.length) return;
    e.preventDefault(); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus();
  });
})();
