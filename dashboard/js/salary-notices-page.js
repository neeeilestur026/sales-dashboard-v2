/* salary-notices-page.js — A440 · salary-notices.html: what waits for you, what is on its way, what is finished. */
(function () {
  var sess = null, list = [];
  function draw() {
    var host = document.getElementById('snPage'), who = sess.role;
    var mine = list.filter(function (n) { return snWaits(n, who); }), rest = list.filter(function (n) { return mine.indexOf(n) < 0; });
    var end = rest.filter(function (n) { return n.status === 'Acknowledged' || n.status === 'Cancelled'; }), way = rest.filter(function (n) { return end.indexOf(n) < 0; });
    var part = function (id, title, rows, empty) {
      if (!rows.length && !empty) return '';
      return '<section class="chart-card" aria-labelledby="' + id + '"><h2 id="' + id + '">' + title + (rows.length ? '<span class="snl-count">' + rows.length + '</span>' : '') + '</h2>' + snListHtml(rows, { who: who, empty: empty }) + '</section>';
    };
    host.innerHTML = part('snA', 'Waiting for you', mine, who === 'hr' ? 'Nothing to sign.' : 'Nothing waits for you.') + part('snB', 'On the way', way, '') + part('snC', 'Finished', end, '');
  }
  function load() {
    return snLoad(true).then(function (r) {
      if (!r || !r.success) throw new Error((r && r.message) || 'The salary notices could not be read.');
      list = r.data || []; draw();
    }).catch(function (e) {
      var old = /Unknown/i.test(e.message);
      document.getElementById('snPage').innerHTML = '<section class="chart-card"><p class="snl-none">' + hxEsc(old ? 'Salary notices start when Code.gs 15 is pasted in Apps Script.' : e.message) + '</p>' + (old ? '' : '<p><button type="button" class="btn btn-sm" id="snAgain">Try again</button></p>') + '</section>';
      var b = document.getElementById('snAgain'); if (b) b.onclick = load;
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    sess = requireSalaryNoticeAccess(); if (!sess) return;
    if (typeof renderNavbar === 'function') renderNavbar('salary-notices');
    document.getElementById('snLead').textContent = sess.role === 'hr' ? 'The director sends a notice after a salary change. You sign it, it goes to the employee, and they sign to acknowledge it.'
      : 'A notice is made from a salary change on the payroll page. HR signs it, then the employee signs to acknowledge it.';
    snWireList(document.getElementById('snPage'), function (no) { return list.filter(function (n) { return n.no === no; })[0]; });
    document.addEventListener('hx:salary-notice', load);
    load();
  });
})();
