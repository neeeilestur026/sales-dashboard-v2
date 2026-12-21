/* dtr-card.js — A422 · the daily time record on each person's own home.
 *
 * theme.js loads this (with dtr-model.js and css/dtr-card.css) only on the signed-in person's own home, for the
 * roles that have a DTR or read them. It draws one card under the bulletin board:
 *   • an hourly employee whose record is waiting for them — the cutoff, days and hours, the remarks, View PDF,
 *     Confirm (a 6 s Undo before it is sent) and Ask HR to correct (with a note). Who they are comes from their
 *     sign-in on the server; the card only shows what getMyDtrs returns for them.
 *   • HR, admin, management and the director — one line on the latest cutoff ("3 filed · 2 confirmed …") with Open.
 *   • A435 — HR and the director also get today's time in line ("Today: 5 of 6 in · 1 late") with Open.
 * Quiet when there is nothing to say, when the backend does not know the actions yet (Code.gs before v9), or when
 * the switch is off. Tokens only; feedback on press; reduced motion respected.
 */
(function () {
  var HOMES = { admin: 'admin.html', accounting: 'accounting-home.html', management: 'management-home.html', director: 'director-home.html',
                hr: 'hr-home.html', marketing: 'marketing-home.html', leadgen: 'leadgen-home.html', warehouse: 'scan.html' };
  var HOST = { hx: ['.hx-col', '.hx-mast', 'hx-glass'], dh: ['.dh-col', '.dh-mast', 'dh-glass'], lg: ['.lg-main', '.lg-top', 'bb-solo'] };
  var MINE = ['sales', 'admin', 'hr', 'leadgen', 'accounting'], TEAM = ['hr', 'admin', 'management', 'director'];   // A436 — accounting has its own record too; Code.gs answers nothing for a login with no record
  function hostFor(page) { return page === 'director-home.html' ? 'dh' : page === 'leadgen-home.html' ? 'lg' : 'hx'; }
  function esc(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
  function still() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function toast(m, tone) { if (typeof hxToast === 'function') hxToast(m, { tone: tone || 'ok' }); }
  function unknown(r) { return r && !r.success && /Unknown|not a valid|no such/i.test(String(r.message || '')); }

  function mineHtml(d) {
    var l = dtrLabels(d.period).short, rem = (d.days || []).filter(function (x) { return x.remark || x.late; });
    var remHtml = rem.length ? '<ul class="dtrc-rem">' + rem.slice(0, 4).map(function (x) {
      var dl = dtrDateLabel(x.date);
      return '<li><span>' + esc(dl.weekday.slice(0, 3) + ' ' + dl.date.replace(/ \d{4}$/, '').replace(/ (\w{3})\w*$/, ' $1')) + '</span>' + esc(x.remark || 'Late') + '</li>';
    }).join('') + (rem.length > 4 ? '<li class="dtrc-more">' + (rem.length - 4) + ' more on the record</li>' : '') + '</ul>' : '';
    return '<header class="dtrc-head"><h2 id="dtrcH">Your daily time record</h2><span class="dtrc-per">' + esc(l) + '</span></header>' +
      '<p class="dtrc-fig"><b>' + d.daysPresent + '</b> days · <b>' + esc(dtrHoursText(d.totalHours)) + '</b> hours</p>' + remHtml +
      '<p class="dtrc-ask-q">Check it, then confirm. If something is wrong, ask HR to correct it.</p>' +
      '<div class="dtrc-acts"><button type="button" class="dtrc-btn" data-dc="pdf">View PDF</button>' +
      '<button type="button" class="dtrc-btn quiet" data-dc="ask">Ask HR to correct</button>' +
      '<button type="button" class="dtrc-btn pri" data-dc="ok">Confirm</button></div>' +
      '<div class="dtrc-note" hidden><label for="dtrcNote">What should HR correct?</label><textarea id="dtrcNote" rows="2" maxlength="500" placeholder="e.g. Dec 5 I was on leave"></textarea>' +
      '<div class="dtrc-acts"><button type="button" class="dtrc-btn quiet" data-dc="cancel">Cancel</button><button type="button" class="dtrc-btn pri" data-dc="send">Send to HR</button></div></div>';
  }
  function lineHtml(text, btn) {
    return '<div class="dtrc-line"><p>' + text + '</p>' + (btn || '') + '</div>';
  }

  function mount() {
    var s = typeof getSession === 'function' ? getSession() : null;
    if (!s || !s.role || typeof apiGetMyDtrs !== 'function' || typeof dtrLabels !== 'function') return;
    var page = (location.pathname.split('/').pop() || 'index.html');
    if (page !== (HOMES[s.role] || 'dashboard.html')) return;
    var mine = MINE.indexOf(s.role) >= 0, team = TEAM.indexOf(s.role) >= 0;
    if (!mine && !team) return;
    var h = HOST[hostFor(page)], col = document.querySelector(h[0]);
    if (!col || document.getElementById('hxDtr')) return;
    var sec = document.createElement('section');
    sec.id = 'hxDtr'; sec.className = h[2] + ' dtrc'; sec.setAttribute('aria-labelledby', 'dtrcH'); sec.hidden = true;
    /* A436 — the accounting home keeps its bulletin under the key numbers, so there the record goes up top instead,
       under the Today card (or the heading), where a record waiting for its owner is seen */
    var upTop = page === 'accounting-home.html';
    var place = function () {
      var after = (upTop ? document.getElementById('hxAtt') : document.getElementById('hxBoard')) || col.querySelector(h[1]);
      if (after && after.parentNode === col) col.insertBefore(sec, after.nextSibling); else col.insertBefore(sec, col.firstChild);
    };
    place();
    setTimeout(place, 1500);   // the bulletin may mount after this card; stay under it

    var waiting = null, parts = [];
    var cur = dtrPeriodOf(today()), prevR = dtrPeriodRange(cur), prev = dtrPeriodOf(new Date(new Date(prevR.from + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10));
    var jobs = [];
    if (mine) jobs.push(apiGetMyDtrs().then(function (r) {
      if (!r || !r.success || r.off) return;
      var list = r.data || [];
      waiting = list.filter(function (d) { return d.status === 'With employee'; })[0] || null;
      if (!waiting) {
        var fix = list.filter(function (d) { return d.status === 'Correction asked'; })[0];
        var filed = list.filter(function (d) { return d.status === 'Filed' && d.filedAt && Date.now() - new Date(d.filedAt).getTime() < 15 * 86400000; })[0];
        if (fix) parts.push(lineHtml('HR is correcting your daily time record for ' + esc(dtrLabels(fix.period).short) + '.', ''));
        else if (filed) parts.push(lineHtml('Your daily time record for ' + esc(dtrLabels(filed.period).short) + ' is filed with the director.',
          '<button type="button" class="dtrc-btn" data-dc="pdf" data-no="' + esc(filed.dtrNo) + '">View PDF</button>'));
      }
    }).catch(function () {}));
    if (team) jobs.push(Promise.all([apiGetDtrs(cur), apiGetDtrs(prev)]).then(function (rs) {
      var pick = rs.filter(function (r) { return r && r.success && !r.off && (r.data || []).length; })[0] || (rs[0] && rs[0].success && !rs[0].off ? rs[0] : null);
      if (!pick) return;
      var c = function (st) { return pick.data.filter(function (d) { return d.status === st; }).length; };
      var bits = [[c('Filed'), 'filed'], [c('Confirmed'), 'confirmed'], [c('With employee'), 'with the employee'], [c('Correction asked'), 'to correct'], [c('Draft'), 'draft']]
        .filter(function (x) { return x[0]; }).map(function (x) { return x[0] + ' ' + x[1]; });
      var missing = (pick.eligible || []).filter(function (e) { return !e.hasDtr; }).length;
      var text = '<b>Daily time records</b> · ' + esc(dtrLabels(pick.period).short) + ': ' + (bits.length ? bits.join(' · ') : 'not started') + (missing && bits.length ? ' · ' + missing + ' not started' : '');
      parts.push(lineHtml(text, '<a class="dtrc-btn" href="hr-dtr.html?period=' + encodeURIComponent(pick.period) + '">Open</a>'));
    }).catch(function () {}));
    /* A435 — today's time in, for HR and the director (attendance-model.js loads right after this file) */
    var taps = null;
    if ((s.role === 'hr' || s.role === 'director') && typeof apiGetAttendance === 'function') jobs.push(apiGetAttendance(today(), today()).then(function (r) {
      if (!r || !r.success || !r.on || typeof attBoard !== 'function') return;
      var b = attBoard(r.today, r.people, r.rows, r.holidays, r.office, r.today);
      if (!b.summary.of && !b.summary.in) return;
      taps = lineHtml('<b>Time in</b> · ' + esc(attSummaryText(b.summary, true)) + (r.today < r.start ? ' · trial' : ''), '<a class="dtrc-btn" href="hr-dtr.html?view=taps">Open</a>');
    }).catch(function () {}));

    Promise.all(jobs).then(function () {
      if (taps) parts.unshift(taps);
      if (!waiting && !parts.length) return;
      sec.innerHTML = (waiting ? '<div class="dtrc-mine">' + mineHtml(waiting) + '</div>' : '<h2 id="dtrcH" class="dtrc-sr">Daily time records</h2>') + parts.join('');
      sec.hidden = false;
      wire(sec, waiting);
    });
  }

  function wire(sec, rec) {
    var pending = null;
    sec.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-dc]');
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-dc'), note = sec.querySelector('.dtrc-note'), mine = sec.querySelector('.dtrc-mine') || sec;   // only the person's own part changes; the team line stays
      if (a === 'pdf') { apiOpenDtrPdf({ dtrNo: b.getAttribute('data-no') || (rec && rec.dtrNo) }).then(function (r) { if (!r.success) toast(r.message, 'error'); }); return; }
      if (a === 'ask') { note.hidden = false; var t = sec.querySelector('#dtrcNote'); if (t) t.focus(); return; }
      if (a === 'cancel') { note.hidden = true; return; }
      if (a === 'send') {
        var txt = (sec.querySelector('#dtrcNote').value || '').trim();
        if (!txt) { toast('Say what HR should correct.', 'warn'); return; }
        b.disabled = true;
        apiAnswerDtr(rec.dtrNo, 'correct', txt).then(function (r) {
          if (!r || !r.success) throw new Error((r && r.message) || 'Not sent.');
          mine.innerHTML = lineHtml('Sent to HR with your note. They will correct it and send it back.', '');
          toast(r.message);
        }).catch(function (e) { b.disabled = false; toast(e.message, 'error'); });
        return;
      }
      if (a === 'ok') {
        /* forgiveness, not a "are you sure": the card steps back, and the answer is sent only after 6 s */
        var body = mine.innerHTML;
        mine.innerHTML = '<h2 id="dtrcH" class="dtrc-sr">Your daily time record</h2>' + lineHtml('Confirmed. HR files it with the director.', '');
        sec.classList.add('dtrc-done');
        var send = function () {
          pending = null;
          apiAnswerDtr(rec.dtrNo, 'confirm').then(function (r) {
            if (!r || !r.success) throw new Error((r && r.message) || 'Not confirmed.');
          }).catch(function (e) { mine.innerHTML = body; sec.classList.remove('dtrc-done'); toast(e.message, 'error'); });
        };
        pending = setTimeout(send, 6000);
        if (typeof hxSnackbar === 'function') hxSnackbar('Daily time record confirmed.', { action: 'Undo', duration: 6000, onAction: function () {
          if (pending) { clearTimeout(pending); pending = null; mine.innerHTML = body; sec.classList.remove('dtrc-done'); }
        } });
        window.addEventListener('pagehide', function () { if (pending) { clearTimeout(pending); send(); } }, { once: true });
      }
    });
  }

  var ready = function (f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); };
  ready(function () { try { mount(); } catch (e) { /* the card never breaks a home */ } });
})();
