/* hr-attendance.js — A435 · the "Time in and out" view of the daily time records page (hr-dtr.html).
 *
 * One day at a time: who is in, at what time, late or not, and — for HR and the director only — where each tap was
 * made (Office · Away 2.3 km · Not precise · No location, with a map link). Admin and management see the times; the
 * server never sends them a place. HR and the director also keep the office point here ("Use where I am now").
 * The rows are worded by attendance-model.js (attBoard), so the board, the card and the record agree.
 */
(function () {
  let res = null, day = '', busy = false;
  const E = s => (typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toast = (m, tone) => { if (typeof hxToast === 'function') hxToast(m, { tone: tone || 'ok' }); };
  const today = () => attManilaYmd(Date.now());
  const shift = (ymd, n) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const STATUS = { in: ['In', 'sent'], out: ['Out', 'ok'], noout: ['No time out', 'fix'], waiting: ['Not in yet', 'none'], missing: ['No time in', 'fix'], rest: ['Rest day', 'none'], holiday: ['Holiday', 'none'] };

  /* ── the switch between Records and Time in and out ── */
  function show(v, push) {
    const att = v === 'att';
    document.getElementById('attView').hidden = !att;
    document.getElementById('dtrRecView').hidden = att;
    [['dtrTabRec', !att], ['dtrTabAtt', att]].forEach(([id, on]) => {
      const b = document.getElementById(id);
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
    });
    if (push) { const u = new URL(location.href); if (att) u.searchParams.set('view', 'taps'); else u.searchParams.delete('view'); history.replaceState(null, '', u); }
    if (att && !res) load();
  }

  async function load() {
    const list = document.getElementById('attList');
    list.innerHTML = '<p class="dtr-quiet">Loading…</p>';
    const r = await apiGetAttendance(day, day).catch(e => ({ success: false, message: e.message }));
    if (!r || !r.success) {
      const msg = String((r && r.message) || '');
      res = null;
      document.getElementById('attSum').textContent = '';
      document.getElementById('attActs').innerHTML = '';
      list.innerHTML = `<p class="dtr-quiet">${/Unknown|not a valid|no such|not a secured/i.test(msg) ? 'Time in and out needs Code.gs version 13 — paste it, then refresh.' : E(msg || 'Could not read the day.')}</p>`;
      return;
    }
    res = r;
    draw();
  }

  function whereHtml(w) {
    if (!w) return '';
    const t = `<span class="att-where ${w.kind}">${E(w.kind === 'saved' ? 'Location saved' : w.text)}</span>`;
    return w.map ? `<a class="att-map" href="${E(w.map)}" target="_blank" rel="noopener noreferrer" title="Open on a map">${t}</a>` : t;
  }
  function draw() {
    const r = res, b = attBoard(day, r.people, r.rows, r.holidays, r.office, r.today), isToday = day === r.today;
    const trial = day < r.start;
    document.getElementById('attSum').innerHTML = E(attSummaryText(b.summary, isToday)) + (b.holiday ? ' · ' + E(b.holiday) : '') +
      (trial ? ` · <span class="att-trial">Trial</span> <span class="dtr-hint">not counted before ${E(dtrDateLabel(r.start).date)}</span>` : '') + (!r.on ? ' · switched off' : '');
    document.getElementById('attActs').innerHTML = r.canSet ? '<button type="button" class="dtr-btn quiet" data-att="office">Office point</button>' : '';
    const places = r.places;
    document.getElementById('attList').innerHTML = b.list.length ? `<table class="dtr-table att-table"><thead><tr><th>Employee</th><th>Status</th><th class="num">In</th><th class="num">Out</th><th class="num">Hours</th>${places ? '<th>Where</th>' : ''}</tr></thead><tbody>` +
      b.list.map(x => {
        const [word, tone] = STATUS[x.status] || ['', 'none'];
        const where = places ? `<td class="att-wh">${x.tin ? '<span class="att-side">In</span>' + whereHtml(x.inPlace) : ''}${x.tout ? '<span class="att-side">Out</span>' + whereHtml(x.outPlace) : ''}</td>` : '';
        /* data-l names each time on a phone, where the row stacks and the table head is hidden */
        return `<tr${x.status === 'rest' || x.status === 'holiday' ? ' class="dtr-none"' : ''}><td class="att-n"><b>${E(x.name)}</b>${x.flags ? `<span class="dtr-sub">${E(x.flags)}</span>` : ''}</td>` +
          `<td class="att-s"><span class="dtr-chip ${tone}">${E(word)}</span></td>` +
          `<td class="num att-i" data-l="In">${x.tin ? E(attClock(x.tin)) + (x.late ? ' <span class="att-late">Late</span>' : '') : '—'}</td>` +
          `<td class="num att-o" data-l="Out">${x.tout ? E(attClock(x.tout)) : '—'}</td>` +
          `<td class="num att-h" data-l="Hours">${x.tin && (x.tout || x.status === 'noout') ? E(dtrHoursText(x.hours)) + (x.status === 'noout' ? '<span class="dtr-sub">to 5:00 PM</span>' : '') : '—'}</td>${where}</tr>`;
      }).join('') + '</tbody></table>' : '<p class="dtr-quiet">No active hourly employee with a login was found in payroll.</p>';
  }

  /* ── the office point (HR, director) ── */
  function office() {
    const box = document.getElementById('attOffice'), o = res && res.office;
    box.innerHTML = `<header class="dtr-ed-head"><div><h2 class="dtr-h" id="attOffH">Office point</h2>` +
      `<p class="dtr-sub">A tap within this distance reads “Office”; farther reads “Away”, with how far. Set it once, on a phone, standing in the office.</p></div></header>` +
      `<div class="att-off-row"><label class="dtr-pos"><span>Latitude</span><input id="attLat" type="text" inputmode="decimal" value="${o ? E(o.lat) : ''}" placeholder="14.5547"></label>` +
      `<label class="dtr-pos"><span>Longitude</span><input id="attLng" type="text" inputmode="decimal" value="${o ? E(o.lng) : ''}" placeholder="121.0244"></label>` +
      `<label class="dtr-pos"><span>Within (metres)</span><input id="attRad" type="number" min="50" max="1000" step="10" value="${o ? E(o.radius) : 150}"></label></div>` +
      `<p class="dtr-quiet" id="attHere" aria-live="polite">${o ? 'Saved: ' + E(o.lat + ', ' + o.lng) + ' · within ' + E(o.radius) + ' m' : 'Not set yet — until it is, each tap reads “Location saved” with its map link.'}</p>` +
      `<footer class="dtr-ed-foot"><button type="button" class="dtr-btn" data-att="here">Use where I am now</button><div class="dtr-ed-acts">` +
      `<button type="button" class="dtr-btn quiet" data-att="offclose">Close</button><button type="button" class="dtr-btn pri" data-att="offsave">Save office point</button></div></footer>`;
    box.hidden = false;
  }
  function here(btn) {
    const msg = document.getElementById('attHere');
    if (!navigator.geolocation) { msg.textContent = 'This browser cannot give a location.'; return; }
    btn.disabled = true; msg.textContent = 'Finding where you are…';
    navigator.geolocation.getCurrentPosition(p => {
      btn.disabled = false;
      const acc = Math.round(p.coords.accuracy);
      document.getElementById('attLat').value = p.coords.latitude.toFixed(6);
      document.getElementById('attLng').value = p.coords.longitude.toFixed(6);
      msg.textContent = acc > 100 ? `Found, but only to about ${attDistText(acc)} — a phone standing in the office gives a closer point.` : `Found, to about ${acc} m. Save to keep it.`;
    }, e => { btn.disabled = false; msg.textContent = e && e.code === 1 ? 'Location is not allowed for this site. Allow it in the browser, then try again.' : 'Could not find the location. Try again near a window.'; },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  async function saveOffice() {
    const lat = parseFloat(document.getElementById('attLat').value), lng = parseFloat(document.getElementById('attLng').value), radius = parseFloat(document.getElementById('attRad').value);
    if (!isFinite(lat) || !isFinite(lng)) { toast('Use where you are, or type the latitude and longitude.', 'warn'); return; }
    const r = await apiSaveAttendanceOffice({ lat, lng, radius }).catch(e => ({ success: false, message: e.message }));
    if (!r || !r.success) { toast((r && r.message) || 'Not saved.', 'error'); return; }
    toast(r.message || 'Saved.');
    document.getElementById('attOffice').hidden = true;
    load();
  }

  async function click(ev) {
    const t = ev.target.closest && ev.target.closest('[data-att], [data-v]');
    if (!t || t.disabled) return;
    if (t.hasAttribute('data-v')) { show(t.getAttribute('data-v'), true); return; }
    const a = t.getAttribute('data-att');
    if (a === 'prev' || a === 'next' || a === 'today') {
      day = a === 'today' ? today() : shift(day, a === 'prev' ? -1 : 1);
      document.getElementById('attDate').value = day; load(); return;
    }
    if (a === 'office') { office(); return; }
    if (a === 'offclose') { document.getElementById('attOffice').hidden = true; return; }
    if (a === 'here') { here(t); return; }
    if (a === 'offsave' && !busy) { busy = true; t.disabled = true; try { await saveOffice(); } finally { busy = false; t.disabled = false; } }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!document.getElementById('attView') || typeof apiGetAttendance !== 'function' || typeof attBoard !== 'function') return;
    const s = typeof getSession === 'function' ? getSession() : null;
    if (!s || ['hr', 'director', 'admin', 'management'].indexOf(s.role) < 0) return;
    day = today();
    const inp = document.getElementById('attDate');
    inp.value = day;
    inp.addEventListener('change', () => { if (/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) { day = inp.value; load(); } });
    document.addEventListener('click', click);
    /* arrow keys move between the two tabs (the usual tab-list keys) */
    const tabs = document.querySelector('.dtr-views');
    if (tabs) tabs.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      const to = document.getElementById('dtrTabAtt').classList.contains('on') ? 'rec' : 'att';
      show(to, true); document.getElementById(to === 'att' ? 'dtrTabAtt' : 'dtrTabRec').focus();
    });
    if (new URLSearchParams(location.search).get('view') === 'taps') show('att', false);
  });
})();
