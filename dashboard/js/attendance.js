/* attendance.js — A435 · the Today card: time in and time out, on each person's own home.
 *
 * theme.js loads this (with dtr-model.js, attendance-model.js and css/attendance.css) on the signed-in person's own
 * home. The card shows only for people on the daily time record (Code.gs answers on: false for anyone else — fixed
 * salary, no payroll link), and only the next thing to do:
 *   not in → Time in · in → Time out (asks first before 5:00 PM, Undo for 5 minutes) · done → the day's hours.
 * The time is the server's (Manila); the page sends none. The place is asked for at the tap, alongside it, and sent
 * after the server has stamped the time, so a slow GPS never holds a tap back. Nothing goes to localStorage; today's
 * answer is kept in sessionStorage for ten minutes so moving between pages does not ask the backend again.
 */
(function () {
  var HOMES = { admin: 'admin.html', accounting: 'accounting-home.html', management: 'management-home.html', director: 'director-home.html',
                hr: 'hr-home.html', marketing: 'marketing-home.html', leadgen: 'leadgen-home.html', warehouse: 'scan.html' };
  var HOST = { hx: ['.hx-col', '.hx-mast', 'hx-glass'], dh: ['.dh-col', '.dh-mast', 'dh-glass'], lg: ['.lg-main', '.lg-top', 'bb-solo'] };
  var ROLES = ['sales', 'admin', 'hr', 'leadgen', 'accounting', 'management', 'director'];   // A436 — accounting
  var KEEP_MS = 10 * 60000, DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var S = { sec: null, data: null, skew: 0, key: '', busy: false, place: { 'in': null, out: null }, tick: null, undoT: null };

  function esc(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, tone) { if (typeof hxToast === 'function') hxToast(m, { tone: tone || 'ok' }); }
  function unknown(r) { return r && !r.success && /Unknown|not a valid|no such|not a secured/i.test(String(r.message || '')); }
  function hostFor(page) { return page === 'director-home.html' || page === 'admin.html' ? 'dh' : page === 'leadgen-home.html' ? 'lg' : 'hx'; }
  function now() { return Date.now() + S.skew; }                       // the server's clock, as last read
  function nowMin() { return attManilaMin(now()); }
  function dayWords(ymd) { var d = new Date(ymd + 'T00:00:00Z'); return DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; }
  function device() { try { return matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer'; } catch (e) { return 'browser'; } }

  /* ── today's answer, kept for ten minutes in this tab ── */
  function keep(r) {
    S.data = r; S.skew = r.nowMs ? r.nowMs - Date.now() : 0;
    try { sessionStorage.setItem(S.key, JSON.stringify({ at: Date.now(), skew: S.skew, r: r })); } catch (e) {}
  }
  function kept() {
    try {
      var k = JSON.parse(sessionStorage.getItem(S.key) || 'null');
      if (!k || !k.r || Date.now() - k.at > KEEP_MS) return null;
      if (k.r.today && attManilaYmd(Date.now() + (k.skew || 0)) !== k.r.today) return null;   // a new day
      return k;
    } catch (e) { return null; }
  }

  /* ── drawing ── */
  function placeLine(which) {
    var d = S.data.day, raw = which === 'in' ? d.inPlace : d.outPlace, live = S.place[which];
    if (live === 'finding') return '<span class="att-where finding">Finding where you are…</span>';
    if (!raw) return '';
    var w = attPlace(raw, S.data.office), word = w.kind === 'saved' ? 'Location saved' : (w.short || w.text);   // the card's column is narrow: the short word, the whole one on hover
    return '<span class="att-where ' + w.kind + '" title="' + esc(w.text) + '">' + esc(word) + '</span>';
  }
  function fig(label, hm, extra, which) {
    return '<div class="att-fig"><span class="att-lab">' + label + '</span>' +
      '<b class="att-time">' + (hm ? esc(attClock(hm)) : '<span class="att-dash" aria-hidden="true">—</span><span class="att-sr">not yet</span>') + '</b>' +
      '<span class="att-meta">' + (extra || '') + (hm ? placeLine(which) : '') + '</span></div>';
  }
  function draw() {
    var r = S.data, sec = S.sec;
    if (!r || !r.on) { sec.hidden = true; return; }
    var d = r.day || {}, st = attState(d), m = nowMin(), pv = attPreview(d.tin, d.tout);
    var head = '<header class="att-head"><h2 id="attH">Today</h2><span class="att-day">' + esc(dayWords(r.today)) + '</span>' +
      (!r.counting ? '<span class="att-trial" title="Taps before ' + esc(dayWords(r.start)) + ' are a trial and do not go on your record">Trial</span>' : '') + '</header>';
    var figs = '<div class="att-figs">' +
      fig('In', d.tin, pv.late ? '<span class="att-late">Late</span>' : '', 'in') +
      fig('Out', d.tout, st === 'done' ? '<span class="att-hrs">' + esc(dtrHoursText(pv.hours)) + ' h</span>' : '', 'out') + '</div>';
    var act = '', note = '';
    if (st === 'none') {
      if (m < 300) note = 'Time in opens at 5:00 AM.';
      else if (m >= 1020) note = 'No time in today. If you worked, ask HR to add the day to your record.';
      else {
        act = '<button type="button" class="att-go" data-at="in">Time in</button>';
        note = (r.workDay ? '' : 'A rest day for you — time in only if you are working. ') + 'Your location is saved with each tap.';
      }
    } else if (st === 'in') {
      act = '<button type="button" class="att-go out" data-at="out">Time out</button>';
      note = attRemind(d, m) ? '' : 'Lunch 12:00–1:00 needs no tap.';
    } else {
      var undo = r.canUndo && r.undoUntil && now() < Date.parse(r.undoUntil);
      act = undo ? '<button type="button" class="att-quiet" data-at="undo">Undo time out</button>' : '';
      note = 'Done for today.';
    }
    var remind = st === 'in' && attRemind(d, m);
    sec.classList.toggle('att-remind', remind);
    sec.innerHTML = head + figs +
      (remind ? '<p class="att-nudge" role="status"><span aria-hidden="true">●</span> Time out before you leave.</p>' : '') +
      (act ? '<div class="att-acts">' + act + '</div>' : '') +
      (note ? '<p class="att-note">' + esc(note) + '</p>' : '') +
      '<p class="att-sr" aria-live="polite">' + esc(attSpoken(d, r.office)) + '</p>';
    sec.hidden = false;
    var go = sec.querySelector('.att-go');
    if (go && S.busy) { go.disabled = true; go.classList.add('busy'); }
  }

  /* ── the place: asked for at the tap, sent once the server has the time ── */
  function locate() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) { resolve({ none: 'unsupported' }); return; }
      var done = false, fin = function (v) { if (!done) { done = true; resolve(v); } };
      setTimeout(function () { fin({ none: 'timeout' }); }, 25000);
      try {
        navigator.geolocation.getCurrentPosition(function (p) {
          fin({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, device: device() });
        }, function (e) { fin({ none: e && e.code === 1 ? 'refused' : e && e.code === 3 ? 'timeout' : 'unavailable' }); },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      } catch (e) { fin({ none: 'unavailable' }); }
    });
  }
  function attach(which, where) {
    S.place[which] = 'finding'; draw();
    where.then(function (p) {
      return apiAttachTapLocation(which, p).then(function (r) {
        S.place[which] = null;
        if (r && r.success && S.data && S.data.day) { S.data.day[which === 'in' ? 'inPlace' : 'outPlace'] = r.place; keep(S.data); }
        if (p.none === 'refused') toast('Your time is saved without a location. To add it next time, allow location for this site.', 'warn');
        draw();
      });
    }).catch(function () { S.place[which] = null; draw(); });
  }

  /* ── the taps ── */
  function tap(kind) {
    if (S.busy) return;
    S.busy = true; draw();
    var where = kind === 'undo' ? null : locate();       // asked for now, alongside the tap
    var call = kind === 'in' ? apiTimeIn() : kind === 'out' ? apiTimeOut() : apiUndoTimeOut();
    call.then(function (r) {
      S.busy = false;
      if (r && r.day) keep(r);
      if (!r || !r.success) { draw(); toast((r && r.message) || 'Not saved — try again.', 'error'); return; }
      draw();
      if (kind === 'out' && typeof hxSnackbar === 'function') {
        hxSnackbar('Timed out at ' + attClock(r.day.tout) + '.', { action: 'Undo', duration: 8000, onAction: function () { tap('undo'); } });
      } else if (kind === 'undo') toast('Time out undone.');   // a time in needs no toast: the card itself now shows the time
      if (where) attach(kind, where);
      scheduleUndo();
    }).catch(function (e) { S.busy = false; draw(); toast(e && e.message ? e.message : 'Not saved — try again.', 'error'); });
  }
  function timeOut() {
    var m = nowMin(), d = S.data.day;
    if (!attEarly(m)) { tap('out'); return; }
    /* before 5:00 PM a time out shortens the paid day — the one time the card asks first */
    var hm = Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2), h = attPreview(d.tin, hm).hours;
    var ask = typeof hxConfirm === 'function' ? hxConfirm('It is ' + attClock(hm) + '. Today will count ' + dtrHoursText(h) + ' hours. A time out from 5:00 PM counts the full day.',
      { title: 'Time out before 5:00 PM?', ok: 'Time out', cancel: 'Not yet' }) : Promise.resolve(true);   // hx-feedback.js is on every page (theme.js)
    Promise.resolve(ask).then(function (yes) { if (yes) tap('out'); });
  }
  function scheduleUndo() {
    clearTimeout(S.undoT);
    var r = S.data;
    if (r && r.canUndo && r.undoUntil) S.undoT = setTimeout(draw, Math.max(0, Date.parse(r.undoUntil) - now()) + 500);
  }

  function load(force) {
    var k = !force && kept();
    if (k) { S.data = k.r; S.skew = k.skew || 0; draw(); scheduleUndo(); return; }
    apiGetMyAttendance().then(function (r) {
      if (!r || unknown(r) || !r.success) return;      // Code.gs before 13, or a dropped read: no card
      keep(r);
      draw(); scheduleUndo();
    }).catch(function () {});
  }

  function mount() {
    var s = typeof getSession === 'function' ? getSession() : null;
    if (!s || !s.role || ROLES.indexOf(s.role) < 0 || typeof apiGetMyAttendance !== 'function' || typeof attPlace !== 'function') return;
    var page = (location.pathname.split('/').pop() || 'index.html');
    if (page !== (HOMES[s.role] || 'dashboard.html')) return;
    var h = HOST[hostFor(page)], col = document.querySelector(h[0]);
    if (!col || document.getElementById('hxAtt')) return;
    var sec = document.createElement('section');
    sec.id = 'hxAtt'; sec.className = h[2] + ' att'; sec.setAttribute('aria-labelledby', 'attH'); sec.hidden = true;
    var place = function () {                          // first under the page's heading: the day starts here
      var mast = col.querySelector(h[1]);
      if (mast && mast.parentNode === col) col.insertBefore(sec, mast.nextSibling); else col.insertBefore(sec, col.firstChild);
    };
    place(); setTimeout(place, 1500);
    S.sec = sec; S.key = 'hx.att.' + String(s.username || s.name || '').toLowerCase();
    sec.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-at]');
      if (!b || b.disabled || S.busy) return;
      var a = b.getAttribute('data-at');
      if (a === 'in') tap('in'); else if (a === 'out') timeOut(); else if (a === 'undo') tap('undo');
    });
    load(false);
    /* the clock on the card: the 4:55 reminder, 5:00 PM, a new day — checked every 30 s, quietly */
    var last = '';
    S.tick = setInterval(function () {
      if (!S.data || !S.data.on || S.busy) return;
      if (attManilaYmd(now()) !== S.data.today) { load(true); return; }
      var m = nowMin(), sig = attState(S.data.day) + (m >= 1015) + (m >= 1020) + (m >= 300);
      if (sig !== last) { last = sig; draw(); }
    }, 30000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S.data && S.data.on) load(false); });
  }

  var ready = function (f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); };
  ready(function () { try { mount(); } catch (e) { /* the card never breaks a home */ } });
})();
