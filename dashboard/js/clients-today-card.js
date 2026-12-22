/* clients-today-card.js — A438 · "Clients for today" on the homes of sales, HR, admin, management and the director.
 * ID-DRIVEN: does nothing unless #clientsToday is on the page. It took the place of Today's follow-ups (sales) and
 * Follow-ups this week (director, management).
 * Sales: how many are updated and the first five still waiting; a row opens its Update sheet on clients-today.html. The
 * rep's home is where an unplanned day is filled (checkClientDay {fill}). The others: one row per rep, read only.
 * This browser's last copy of today is drawn at once, then the fast read, then (sales) the slower check. Hidden before
 * FlowAPI 213, when switched off, or when nothing can be read. The rules are js/clients-today-model.js. */
(function () {
  const CARD = 'clientsToday';
  const esc = (v) => (typeof flowEsc === 'function' ? flowEsc(v) : String(v == null ? '' : v));
  let KEY = '', own = false, busy = false, last = 0;
  const today = () => (typeof flowToday === 'function' ? flowToday() : '');
  const bar = (a, b) => '<span class="ctc-bar" aria-hidden="true"><i style="transform:scaleX(' + (b ? a / b : 0).toFixed(3) + ')"></i></span>';

  function render(el, r) {
    const cls = document.body && document.body.classList, h = cls && cls.contains('dh') ? 'dh' : 'hx', day = ctmListDay(r.today, r), before = r.start && r.today < r.start, on = before ? r.start : day;
    let sub, body;
    if (own) {
      const d = ctmDay(r.rows, on, r.today, r), wait = d.moved.concat(d.planned);
      sub = before ? 'Starts on ' + ctmDayLabel(r.start, '') + '. ' + (d.total ? d.total + ' planned for that day.' : 'Plan that week now.') : d.total ? d.updated + ' of ' + d.total + ' updated' + (d.moved.length ? ', ' + d.moved.length + ' moved from earlier' : '') : busy ? 'Looking at your list…' : 'No clients planned for today yet.';
      body = (before || !d.total ? '' : bar(d.updated, d.total)) + (before ? '' : wait.length ? '<ul class="ctc-list">' + wait.slice(0, 5).map(x => '<li><a class="ctc-row" href="clients-today.html?no=' + encodeURIComponent(x.no) + '"><span class="ctc-who"><b>' + esc(x.company) + '</b><span>' +
        esc([ctmPurpose(x), x.reason].filter(Boolean).join(' · ')) + '</span></span>' + (x.planned < on ? '<span class="ctc-flag">' + esc(ctmMovedWord(x.planned, on)) + '</span>' : '') + '</a></li>').join('') + '</ul>' : d.total ? '<p class="ctc-all">All clients updated.</p>' : '') +
        '<p class="ctc-foot"><a href="clients-today.html' + (before || !d.total ? '?view=week' : '') + '">' + (before || !d.total ? 'Plan the week' : wait.length > 5 ? 'See all ' + wait.length + ' waiting' : 'Open the list') + '</a></p>';
    } else {
      const ps = ctmPeople(r.rows, r.people, on, r.today, r);
      if (!ps.length) { el.style.display = 'none'; return; }
      sub = before ? 'Starts on ' + ctmDayLabel(r.start, '') + '. What each rep has planned for that day.' : 'Who each sales rep is reaching out to' + (day === r.today ? ' today.' : ' on ' + ctmDayLabel(day, r.today) + '.');
      body = '<ul class="ctc-list">' + ps.map(p => '<li><a class="ctc-row" href="clients-today.html?user=' + encodeURIComponent(p.user) + '"><span class="ctc-who"><b>' + esc(p.user) + '</b>' + (before ? '' : '<span>' +
        esc([p.moved ? p.moved + ' moved from earlier' : '', p.noAnswer ? p.noAnswer + ' with no answer' : ''].filter(Boolean).join(', ') || (p.total && p.updated === p.total ? 'All clients updated' : '')) + '</span>') + '</span>' +
        (p.total ? '<span class="ctc-n"><span><strong>' + (before ? p.total : p.updated) + '</strong> ' + (before ? 'planned' : 'of ' + p.total) + '</span>' + (before ? '' : bar(p.updated, p.total)) + '</span>' : '<span class="ctc-flag">Not planned yet</span>') + '</a></li>').join('') +
        '</ul><p class="ctc-foot"><a href="clients-today.html">Open the list</a></p>';
    }
    el.style.display = '';
    el.innerHTML = '<div class="' + h + '-head"><h2>Clients for today</h2><span class="' + h + '-meta">' + esc(sub) + '</span></div>' + body;
  }
  const cached = () => { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && c.success && c.today === today() ? c : null; } catch (e) { return null; } };
  function take(el, r) {
    if (!r || !r.success) return false;
    try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, r, { suggestions: undefined, quotesBy: undefined }))); } catch (e) { /* storage full or blocked: fine */ }
    render(el, r); return true;
  }
  async function load(el, shown) {
    if (busy) return;
    busy = own; last = Date.now();
    try {
      const ok = take(el, await postFlow('getClientDay', {}));
      if (!ok && !shown) { el.style.display = 'none'; return; }
      if (own && ok) { const r = await postFlow('checkClientDay', { fill: true }); busy = false; take(el, r); }
    } catch (e) { if (!shown && !el.innerHTML) el.style.display = 'none'; }
    finally { busy = false; }
  }
  document.addEventListener('DOMContentLoaded', function () {
    const el = document.getElementById(CARD);
    if (!el || typeof postFlow !== 'function' || typeof getSession !== 'function' || typeof ctmDay !== 'function') return;
    const s = getSession();
    if (!s || ['sales', 'hr', 'admin', 'management', 'director'].indexOf(s.role) < 0) return;
    own = s.role === 'sales';
    KEY = 'hx_ctd1:' + String(s.username || s.name || '');
    const c = cached();
    if (c) render(el, c);
    load(el, !!c);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - last > 60 * 1000) load(el, el.style.display !== 'none'); });
  });
})();
