/* salary-notice-card.js — A440 · the home card of the salary notice, on each person's own home (theme.js adds it).
 *   the employee   a notice waiting for their signature; then "Signed", while it can be undone (5 minutes); after that HR keeps it
 *   HR             the notices waiting for HR's signature or answer
 *   the director   a notice HR returned, or a question on one the director signed
 * It never shows an amount: a home is open on a desk. The window and its styles load only when there is a notice. */
(function () {
  var HOMES = { admin: 'admin.html', accounting: 'accounting-home.html', management: 'management-home.html', director: 'director-home.html',
                hr: 'hr-home.html', marketing: 'marketing-home.html', leadgen: 'leadgen-home.html', warehouse: 'scan.html' };
  var HOST = { hx: ['.hx-col', '.hx-mast', 'hx-glass'], dh: ['.dh-col', '.dh-mast', 'dh-glass'], lg: ['.lg-main', '.lg-top', 'bb-solo'] };
  function esc(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, ''); }
  function add(tag, src) {
    return new Promise(function (ok) {
      var css = tag === 'link', at = css ? 'href' : 'src';
      if (document.querySelector(tag + '[' + at + '="' + src + '"]')) { ok(); return; }
      var e = document.createElement(tag); if (css) e.rel = 'stylesheet'; else e.async = false;
      e.onload = e.onerror = function () { ok(); }; e[at] = src; document.head.appendChild(e);
    });
  }
  function need() {
    return Promise.all(['css/dtr-card.css', 'css/salary-notice.css'].map(function (h) { return add('link', h); })
      .concat(typeof dtrLabels === 'function' ? [] : [add('script', 'js/dtr-model.js')])
      .concat(typeof snOpen === 'function' ? [] : [add('script', 'js/salary-notice.js')]));
  }
  window.hxSalaryNeed = need;                                                  // my-payslips.html loads them the same way
  function person(n) { var p = String(n.employee).split(','); return dtrPersonName(p[0], (p[1] || '').trim()); }

  function mount() {
    var s = typeof getSession === 'function' ? getSession() : null;
    if (!s || !s.role || typeof apiGetMySalaryNotices !== 'function') return;
    var page = location.pathname.split('/').pop() || 'index.html';
    if (page !== (HOMES[s.role] || 'dashboard.html')) return;
    var h = HOST[page === 'director-home.html' || page === 'admin.html' ? 'dh' : page === 'leadgen-home.html' ? 'lg' : 'hx'], col = document.querySelector(h[0]);
    if (!col || document.getElementById('hxSalary')) return;
    var sec = document.createElement('section');
    sec.id = 'hxSalary'; sec.className = h[2] + ' dtrc'; sec.setAttribute('aria-labelledby', 'snCardH'); sec.hidden = true;
    var place = function () { var after = col.querySelector(h[1]); if (after && after.parentNode === col) col.insertBefore(sec, after.nextSibling); else col.insertBefore(sec, col.firstChild); };
    place();
    var mine = [], team = [];

    function rows() {
      var out = [];
      mine.forEach(function (n) {
        var t = n.status === 'With employee' ? (n.reply ? '<b>Your question is answered</b><br>Open your salary notice to read the answer, then sign it.' : '<b>You have a Salary Adjustment Notice</b><br>Read it, then sign to acknowledge that you received it.')
          : n.status === 'Question' ? '<b>Your salary notice</b><br>Your question is with ' + (n.signerRole === 'director' ? 'the director' : 'HR') + '.'
          : n.status === 'Acknowledged' && Date.now() - new Date(n.answeredAt).getTime() < 5 * 60000 ? '<b>Your salary notice is signed</b><br>HR keeps the signed copy.' : '';
        if (t) out.push([t, n.no, n.status === 'With employee' ? 'Read and sign' : 'Open', n.status === 'With employee']);
      });
      team.filter(function (n) { return n.status !== 'Draft' && snWaits(n, s.role); }).forEach(function (n) {
        var t = n.status === 'With HR' ? 'needs your signature' : n.status === 'Question' ? person(n).split(' ')[0] + ' asked a question' : n.status === 'With employee' ? 'print it for a paper signature' : 'HR returned it';
        out.push(['<b>Salary notice for ' + esc(person(n)) + '</b><br>' + esc(t.charAt(0).toUpperCase() + t.slice(1)) + '.', n.no, n.status === 'With HR' ? 'Review and sign' : 'Open', true]);
      });
      return out;
    }
    function draw() {
      var r = rows();
      sec.hidden = !r.length;
      sec.innerHTML = '<h2 id="snCardH" class="dtrc-sr">Salary notices</h2>' + r.slice(0, 4).map(function (x) {
        return '<div class="dtrc-line"><p>' + x[0] + '</p><button type="button" class="dtrc-btn' + (x[3] ? ' pri' : '') + '" data-no="' + esc(x[1]) + '">' + x[2] + '</button></div>';
      }).join('') + (r.length > 4 ? '<div class="dtrc-line"><p>' + (r.length - 4) + ' more</p><a class="dtrc-btn" href="salary-notices.html">All salary notices</a></div>' : '');
    }
    sec.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-no]'); if (!b) return;
      var no = b.getAttribute('data-no'), n = mine.concat(team).filter(function (x) { return x.no === no; })[0];
      if (n) snOpen(n);
    });
    function put(list, n) { var i = list.findIndex(function (x) { return x.no === n.no; }); if (i >= 0) list[i] = Object.assign({}, list[i], n); return i >= 0; }
    document.addEventListener('hx:salary-notice', function (e) {
      var n = e.detail; if (!n) return;
      if (!put(n.mine ? mine : team, n) && !n.mine) team.unshift(n);
      draw();
      if (n.mine && n.status === 'Acknowledged') setTimeout(draw, 5 * 60000 + 500);   // A441: signed, it leaves the home with the Undo
    });
    /* after the home's own reads, so the burst at sign-in stays as it is */
    setTimeout(function () {
      var jobs = [apiGetMySalaryNotices().then(function (r) { if (r && r.success) mine = r.data || []; })];
      if (s.role === 'hr') jobs.push(apiGetSalaryNotices().then(function (r) { if (r && r.success) team = r.data || []; }));
      if (s.role === 'director') jobs = [need().then(function () { return snLoad(); }).then(function (r) { if (r && r.success) team = r.data || []; })];
      Promise.all(jobs.map(function (j) { return j.catch(function () {}); })).then(function () {
        if (!mine.length && !team.length) return;
        return need().then(function () { draw(); place(); });
      }).catch(function () {});
    }, 900);
  }
  var ready = function (f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); };
  ready(function () { try { mount(); } catch (e) { /* the card never breaks a home */ } });
})();
