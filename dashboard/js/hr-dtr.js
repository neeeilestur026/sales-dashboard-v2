/* hr-dtr.js — A422 · the daily time records page (hr-dtr.html).
 *
 * One page for every role that may see DTRs, each seeing what its role allows:
 *   • HR — starts a cutoff's records (prefilled), edits them while Draft or Correction asked, sends each to its
 *     employee, files confirmed ones with the director, keeps positions and work days.
 *   • the director — everything, at any stage, until the cutoff's payroll is approved; a save on a filed record
 *     updates that employee's payroll hours too (Code.gs does it).
 *   • admin and management — read every record and its PDF.
 * The hours are counted by dtr-model.js on the page and by its verbatim copy in Code.gs on the server. Nothing here
 * decides who may do what — the server does; the page only hides what would be refused.
 */
const DTR_TYPE_LABEL = { work: 'Work', rest: 'Rest', leave: 'Leave', absent: 'Absent', holiday: 'Holiday' };
const DTR_DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let dtrSess = null, dtrPer = '', dtrRes = null, dtrOpen = null, dtrBusy = false;

function dtrE(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function dtrToday() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
function dtrName(emp) { const p = String(emp || '').split(','); return dtrPersonName(p[0], (p[1] || '').trim()); }
function dtrDay(iso) {
  const d = new Date(String(iso || ''));
  if (isNaN(d.getTime())) return '';
  const m = new Date(d.getTime() + 8 * 3600000);
  return m.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m.getUTCMonth()];
}
function dtrToast(msg, tone) { if (typeof hxToast === 'function') hxToast(msg, { tone: tone || 'ok' }); else alert(msg); }
function dtrCanEdit() { return dtrRes && dtrRes.canEdit && !dtrRes.locked; }
function dtrMayChange(rec) {
  if (!dtrCanEdit() || !rec) return false;
  return dtrSess.role === 'director' || rec.status === 'Draft' || rec.status === 'Correction asked';
}

document.addEventListener('DOMContentLoaded', () => {
  dtrSess = requireDtrAccess();   // hr, director, admin, management (auth.js)
  if (!dtrSess) return;
  if (typeof renderNavbar === 'function') renderNavbar('hr-dtr');
  const sel = document.getElementById('dtrPeriod'), cur = dtrPeriodOf(dtrToday());
  const opts = [];
  let p = cur;
  const step = (per, n) => { const d = dtrPeriodRange(per); const base = n > 0 ? d.to : d.from; const t = new Date(base + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return dtrPeriodOf(t.toISOString().slice(0, 10)); };
  opts.push(step(cur, 1));
  for (let i = 0; i < 6; i++) { opts.push(p); p = step(p, -1); }
  sel.innerHTML = opts.map(x => `<option value="${x}"${x === cur ? ' selected' : ''}>${dtrE(dtrLabels(x).short)}${x === cur ? ' · this cutoff' : ''}</option>`).join('');
  const want = new URLSearchParams(location.search).get('period');
  if (want && dtrPeriodRange(want)) { if (opts.indexOf(want) < 0) sel.insertAdjacentHTML('afterbegin', `<option value="${want}">${dtrE(dtrLabels(want).short)}</option>`); sel.value = want; }
  sel.addEventListener('change', () => { dtrOpen = null; dtrLoad(); });
  document.addEventListener('click', dtrClick);
  dtrLoad();
});

async function dtrLoad() {
  dtrPer = document.getElementById('dtrPeriod').value;
  const list = document.getElementById('dtrList');
  list.innerHTML = '<p class="dtr-quiet">Loading…</p>';
  const r = await apiGetDtrs(dtrPer).catch(e => ({ success: false, message: e.message }));
  if (!r || !r.success) {
    const msg = String((r && r.message) || '');
    dtrRes = null;
    document.getElementById('dtrSum').textContent = '';
    document.getElementById('dtrActs').innerHTML = '';
    list.innerHTML = `<p class="dtr-quiet">${/Unknown|not a valid|no such/i.test(msg) ? 'Daily time records need Code.gs version 9 — paste it, then refresh.' : dtrE(msg || 'Could not read the records.')}</p>`;
    return;
  }
  if (r.off) { dtrRes = null; list.innerHTML = '<p class="dtr-quiet">Daily time records are switched off.</p>'; return; }
  dtrRes = r;
  dtrDraw();
  if (dtrOpen) { const rec = r.data.find(d => d.dtrNo === dtrOpen.dtrNo); if (rec) dtrEditor(rec); else dtrClose(); }
}

function dtrStatusChip(st) {
  const k = { 'Draft': 'draft', 'With employee': 'sent', 'Confirmed': 'ok', 'Correction asked': 'fix', 'Filed': 'filed' }[st] || 'draft';
  return `<span class="dtr-chip ${k}">${dtrE(st)}</span>`;
}
function dtrLastStep(d) {
  const first = dtrName(d.employee).split(' ')[0];
  switch (d.status) {
    case 'Draft': return `Prepared by ${dtrE(d.preparedBy)}${d.updatedAt ? ', ' + dtrDay(d.updatedAt) : ''}`;
    case 'With employee': return `Sent ${dtrDay(d.sentAt)} · waiting for ${dtrE(first)}`;
    case 'Confirmed': return `${dtrE(first)} confirmed ${dtrDay(d.answeredAt)}`;
    case 'Correction asked': return `${dtrE(first)} asked: “${dtrE(d.employeeNote)}”`;
    case 'Filed': return `Filed by ${dtrE(d.filedBy)}, ${dtrDay(d.filedAt)}`;
    default: return '';
  }
}

function dtrDraw() {
  const r = dtrRes, canEdit = dtrCanEdit();
  const byEmp = {}; r.data.forEach(d => { byEmp[d.employee] = d; });
  const rows = r.eligible.map(e => ({ e, d: byEmp[e.employee] }))
    .concat(r.data.filter(d => !r.eligible.some(e => e.employee === d.employee)).map(d => ({ e: { employee: d.employee, position: d.position }, d })));
  const count = st => r.data.filter(d => d.status === st).length;
  const parts = [['Filed', 'filed'], ['Confirmed', 'confirmed'], ['With employee', 'with the employee'], ['Correction asked', 'to correct'], ['Draft', 'draft']]
    .map(([st, w]) => count(st) ? count(st) + ' ' + w : '').filter(Boolean);
  const missing = r.eligible.filter(e => !byEmp[e.employee]).length;
  document.getElementById('dtrSum').textContent = (parts.length ? parts.join(' · ') : 'No records yet') + (missing ? ' · ' + missing + ' not started' : '');
  const ok = r.data.filter(d => d.status === 'Confirmed');
  document.getElementById('dtrActs').innerHTML =
    (canEdit && missing ? `<button type="button" class="dtr-btn pri" data-a="start">Start ${missing === r.eligible.length ? 'this cutoff\'s records' : 'the missing ' + missing}</button>` : '') +
    (canEdit && ok.length ? `<button type="button" class="dtr-btn pri" data-a="fileall">File ${ok.length} confirmed with the director</button>` : '') +
    (r.data.length ? '<button type="button" class="dtr-btn" data-a="pdfall">Download all PDFs</button>' : '') +
    (r.canEdit ? '<button type="button" class="dtr-btn quiet" data-a="settings">Positions &amp; work days</button>' : '');
  const note = document.getElementById('dtrNote');
  note.hidden = !r.locked;
  note.textContent = r.locked ? 'This cutoff\'s payroll is approved, so its records are locked.' : '';
  document.getElementById('dtrList').innerHTML = rows.length ? `<table class="dtr-table"><thead><tr><th>Employee</th><th>Status</th><th class="num">Days</th><th class="num">Hours</th><th>Last step</th><th></th></tr></thead><tbody>` +
    rows.map(({ e, d }) => {
      if (!d) return `<tr class="dtr-none"><td><b>${dtrE(dtrName(e.employee))}</b><span class="dtr-sub">${dtrE(e.position || 'Position not set')}</span></td><td><span class="dtr-chip none">Not started</span></td><td class="num">—</td><td class="num">—</td><td class="dtr-last">—</td><td></td></tr>`;
      const acts = [`<button type="button" class="dtr-link" data-a="open" data-no="${dtrE(d.dtrNo)}">${dtrMayChange(d) ? 'Edit' : 'Details'}</button>`,
        `<button type="button" class="dtr-link" data-a="pdf" data-no="${dtrE(d.dtrNo)}">PDF</button>`];
      if (canEdit && (d.status === 'Draft' || d.status === 'Correction asked')) acts.push(`<button type="button" class="dtr-link strong" data-a="send" data-no="${dtrE(d.dtrNo)}">Send to ${dtrE(dtrName(d.employee).split(' ')[0])}</button>`);
      if (canEdit && d.status === 'Confirmed') acts.push(`<button type="button" class="dtr-link strong" data-a="file" data-no="${dtrE(d.dtrNo)}">File</button>`);
      return `<tr><td><b>${dtrE(dtrName(d.employee))}</b><span class="dtr-sub">${dtrE(d.position || 'Position not set')}</span></td><td>${dtrStatusChip(d.status)}</td>` +
        `<td class="num">${d.daysPresent}</td><td class="num">${dtrHoursText(d.totalHours)}</td><td class="dtr-last">${dtrLastStep(d)}</td><td class="dtr-row-acts">${acts.join('')}</td></tr>`;
    }).join('') + '</tbody></table>' : '<p class="dtr-quiet">No active hourly employee with a login was found in payroll.</p>';
}

/* ── the editor ───────────────────────────────────────────────────────────────────────────────── */
function dtrEditor(rec) {
  dtrOpen = JSON.parse(JSON.stringify(rec));
  const box = document.getElementById('dtrEditor'), may = dtrMayChange(rec), dis = may ? '' : ' disabled';
  const head = `<header class="dtr-ed-head"><div><h2 class="dtr-h" id="dtrEdH">${dtrE(dtrName(rec.employee))}</h2>` +
    `<p class="dtr-sub">${dtrE(dtrLabels(rec.period).short)} · ${dtrStatusChip(rec.status)}${rec.status === 'Filed' && dtrSess.role === 'director' && may ? ' <span class="dtr-hint">A save also updates the payroll hours.</span>' : ''}</p></div>` +
    `<label class="dtr-pos"><span>Position</span><input id="dtrPos" type="text" maxlength="60" value="${dtrE(rec.position)}" placeholder="e.g. Purchasing Officer"${dis}></label></header>` +
    (rec.status === 'Correction asked' && rec.employeeNote ? `<p class="dtr-ask">${dtrE(dtrName(rec.employee).split(' ')[0])} asked: “${dtrE(rec.employeeNote)}”</p>` : '');
  const rows = dtrOpen.days.map((d, i) => dtrDayRow(d, i, may)).join('');
  box.innerHTML = head + `<div class="dtr-days" role="table" aria-label="Days of the cutoff"><div class="dtr-day dtr-day-h" role="row"><span>Date</span><span>Day</span><span>Morning in</span><span>out</span><span>Afternoon in</span><span>out</span><span class="num">Hours</span><span>Remarks</span></div>${rows}</div>` +
    `<footer class="dtr-ed-foot"><p class="dtr-tot" id="dtrTot" aria-live="polite"></p><div class="dtr-ed-acts">` +
    `<button type="button" class="dtr-btn quiet" data-a="close">Close</button>` +
    `<button type="button" class="dtr-btn" data-a="pdf" data-no="${dtrE(rec.dtrNo)}">PDF</button>` +
    (may && (rec.status === 'Draft' || rec.status === 'Correction asked') && rec.days.some(d => d.src === 'tap') ? `<button type="button" class="dtr-btn quiet" data-a="taps" title="Saves your changes first; days you changed stay as they are">Update from time in and out</button>` : '') +
    (may ? `<button type="button" class="dtr-btn${rec.status === 'Draft' || rec.status === 'Correction asked' ? '' : ' pri'}" data-a="save">Save</button>` : '') +
    (may && (rec.status === 'Draft' || rec.status === 'Correction asked') ? `<button type="button" class="dtr-btn pri" data-a="savesend">Save &amp; send to ${dtrE(dtrName(rec.employee).split(' ')[0])}</button>` : '') +
    `</div></footer>`;
  box.hidden = false;
  box.querySelectorAll('input[data-k], input[data-rem]').forEach(inp => inp.addEventListener('input', dtrOnInput));
  box.querySelectorAll('input[data-k]').forEach(inp => inp.addEventListener('blur', () => { const t = dtrTidy(inp.value); if (t) inp.value = t; }));
  dtrTotals_();
  box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
function dtrDayRow(d, i, may) {
  const dl = dtrDateLabel(d.date), dis = may ? '' : ' disabled', timed = d.type === 'work' || d.type === 'holiday';
  const seg = Object.keys(DTR_TYPE_LABEL).map(t => `<button type="button" class="dtr-seg${d.type === t ? ' on' : ''}" data-a="type" data-i="${i}" data-t="${t}" aria-pressed="${d.type === t}"${dis}>${DTR_TYPE_LABEL[t]}</button>`).join('');
  const lab = { in1: 'Morning in', out1: 'Morning out', in2: 'Afternoon in', out2: 'Afternoon out' };
  const tin = k => `<input type="text" inputmode="numeric" class="dtr-time" data-i="${i}" data-k="${k}" value="${dtrE(d[k] || '')}" placeholder="${d.type === 'work' ? DTR_STD[k] : ''}" aria-label="${lab[k]}"${dis}${timed ? '' : ' hidden'}>`;
  return `<div class="dtr-day${d.type === 'rest' ? ' rest' : ''}" role="row" data-row="${i}">` +
    `<span class="dtr-date"><b>${DTR_DOW_SHORT[dtrDow(d.date)]}</b> ${dtrE(dl.date.replace(/ \d{4}$/, '').replace(/ (\w{3})\w*$/, ' $1'))}</span>` +
    `<span class="dtr-segs" role="group" aria-label="Day type">${seg}</span>` +
    `${tin('in1')}${tin('out1')}${tin('in2')}${tin('out2')}` +
    `<span class="num dtr-hrs" data-h="${i}"></span>` +
    `<input type="text" class="dtr-rem" data-i="${i}" data-rem="1" maxlength="80" value="${dtrE(d.remark || '')}" placeholder="${d.type === 'leave' ? 'Which leave? (required)' : ''}"${dis}>` +
    `<span class="dtr-prob" data-p="${i}" role="status"></span>${dtrTapLine(d)}</div>`;
}
/** A435 — the taps a day came from, kept beside whatever HR types ("Tapped in 8:40 · out 15:20 · changed by HR"). */
function dtrTapLine(d) {
  if (!d.tap && d.src !== 'hr' && !(d.src === 'tap' && d.type === 'work')) return '';   // a rest day or holiday nobody tapped: nothing to say
  if (!d.tap && d.src === 'tap' && d.date >= dtrToday()) return '<span class="dtr-tap">Tapped: not yet</span>';
  const t = d.tap || {}, bits = [t.in ? 'in ' + t.in : 'no time in', t.in ? (t.out ? 'out ' + t.out : 'no time out') : ''].filter(Boolean);
  return `<span class="dtr-tap">Tapped: ${dtrE(bits.join(' · '))}${d.src === 'hr' ? ' · <b>changed by HR</b>' : ''}</span>`;
}
function dtrOnInput(ev) {
  const inp = ev.target, i = +inp.getAttribute('data-i'), d = dtrOpen.days[i];
  if (inp.hasAttribute('data-rem')) d.remark = inp.value; else d[inp.getAttribute('data-k')] = inp.value;
  dtrTotals_();
}
function dtrTotals_() {
  if (!dtrOpen) return;
  dtrOpen.days.forEach((d, i) => {
    const h = dtrDayHours(d), hc = document.querySelector(`[data-h="${i}"]`), pc = document.querySelector(`[data-p="${i}"]`);
    if (hc) hc.textContent = d.type === 'rest' ? '—' : dtrHoursText(h.hours) + (h.late ? ' · late' : '');
    if (pc) pc.textContent = h.problems[0] || '';
  });
  const t = dtrTotals(dtrOpen.days);
  const el = document.getElementById('dtrTot');
  if (el) el.innerHTML = `<b>${t.present}</b> days present · <b>${dtrHoursText(t.hours)}</b> hours` + (t.late ? ` · ${t.late} late` : '') +
    (t.problems.length ? ` · <span class="dtr-warn">${t.problems.length} day${t.problems.length === 1 ? '' : 's'} to fix</span>` : '');
}
function dtrSetType(i, t) {
  const d = dtrOpen.days[i], was = d.type;
  d.type = t;
  if (t === 'work' && was !== 'work' && was !== 'holiday') Object.assign(d, { in1: DTR_STD.in1, out1: DTR_STD.out1, in2: DTR_STD.in2, out2: DTR_STD.out2 });   // back to work: the standard day
  if (t !== 'work' && t !== 'holiday') Object.assign(d, { in1: '', out1: '', in2: '', out2: '' });
  const row = document.querySelector(`[data-row="${i}"]`);
  if (row) row.outerHTML = dtrDayRow(d, i, true);
  const nr = document.querySelector(`[data-row="${i}"]`);
  nr.querySelectorAll('input[data-k], input[data-rem]').forEach(inp => inp.addEventListener('input', dtrOnInput));
  nr.querySelectorAll('input[data-k]').forEach(inp => inp.addEventListener('blur', () => { const tt = dtrTidy(inp.value); if (tt) inp.value = tt; }));
  dtrTotals_();
  const first = nr.querySelector(t === 'leave' ? 'input[data-rem]' : 'input[data-k]');
  if (first) first.focus();
}
function dtrClose() { dtrOpen = null; const b = document.getElementById('dtrEditor'); b.hidden = true; b.innerHTML = ''; }

/** A435 — save what HR typed (so those days become HR's), then bring in the taps made since the record was started. */
async function dtrRefreshTaps() {
  if (!dtrOpen || dtrBusy) return;
  dtrBusy = true;
  try {
    const pos = (document.getElementById('dtrPos') || {}).value;
    const s = await apiSaveDtr(dtrOpen.dtrNo, dtrOpen.days, pos);
    if (!s || !s.success) throw new Error((s && s.message) || 'Not saved.');
    const r = await apiRefreshDtrFromTaps(dtrOpen.dtrNo);
    if (!r || !r.success) throw new Error((r && r.message) || 'Not updated.');
    dtrToast(r.message || 'Updated.');
    await dtrLoad();
  } catch (e) { dtrToast(e.message, 'error'); } finally { dtrBusy = false; }
}
async function dtrSave(andSend) {
  if (!dtrOpen || dtrBusy) return;
  const t = dtrTotals(dtrOpen.days);
  if (andSend && t.problems.length) { dtrToast('Fix the ' + t.problems.length + ' day(s) marked in red first.', 'warn'); return; }
  dtrBusy = true;
  const pos = (document.getElementById('dtrPos') || {}).value;
  try {
    const r = await apiSaveDtr(dtrOpen.dtrNo, dtrOpen.days, pos);
    if (!r || !r.success) throw new Error((r && r.message) || 'Not saved.');
    if (andSend) {
      const s = await apiSendDtr(dtrOpen.dtrNo);
      if (!s || !s.success) throw new Error((s && s.message) || 'Saved, but not sent.');
      dtrToast(s.message);
      dtrClose();
    } else dtrToast(r.message || 'Saved.');
    await dtrLoad();
  } catch (e) { dtrToast(e.message, 'error'); } finally { dtrBusy = false; }
}

/* ── settings: positions and work days (HR, director); sign-off names (director) ───────────────── */
function dtrSettings() {
  const r = dtrRes, box = document.getElementById('dtrSettings'), dir = dtrSess.role === 'director';
  const chips = wd => { const on = dtrWorkDays(wd); return [1, 2, 3, 4, 5, 6, 0].map(i => `<button type="button" class="dtr-seg${on.indexOf(i) >= 0 ? ' on' : ''}" data-a="wd" data-d="${i}" aria-pressed="${on.indexOf(i) >= 0}">${DTR_DOW_SHORT[i]}</button>`).join(''); };
  box.innerHTML = `<header class="dtr-ed-head"><h2 class="dtr-h" id="dtrSetH">Positions &amp; work days</h2><p class="dtr-sub">Work days decide the rest days of the next records started. Days off that change week to week are marked on the record itself.</p></header>` +
    `<div class="dtr-set">${r.eligible.map(e => `<div class="dtr-set-row" data-emp="${dtrE(e.employee)}"><b>${dtrE(dtrName(e.employee))}</b>` +
      `<input type="text" class="dtr-set-pos" maxlength="60" value="${dtrE(e.position)}" placeholder="Position" aria-label="Position of ${dtrE(dtrName(e.employee))}">` +
      `<span class="dtr-segs" role="group" aria-label="Work days">${chips(e.workDays)}</span></div>`).join('')}</div>` +
    (dir ? `<div class="dtr-sign"><label><span>Checked by</span><input id="dtrChecked" type="text" maxlength="60" value="${dtrE(r.signOffs.checkedBy)}"></label>` +
      `<label><span>Approved by</span><input id="dtrApproved" type="text" maxlength="60" value="${dtrE(r.signOffs.approvedBy)}"></label></div>` : '') +
    `<footer class="dtr-ed-foot"><span></span><div class="dtr-ed-acts"><button type="button" class="dtr-btn quiet" data-a="setclose">Close</button><button type="button" class="dtr-btn pri" data-a="setsave">Save</button></div></footer>`;
  box.hidden = false;
  box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
async function dtrSettingsSave() {
  const box = document.getElementById('dtrSettings');
  const rows = [...box.querySelectorAll('.dtr-set-row')].map(row => ({
    employee: row.getAttribute('data-emp'), position: row.querySelector('.dtr-set-pos').value,
    workDays: [...row.querySelectorAll('.dtr-seg.on')].map(b => DTR_DOW_SHORT[+b.getAttribute('data-d')]).join(',')
  }));
  const p = { rows };
  if (dtrSess.role === 'director') { p.checkedBy = document.getElementById('dtrChecked').value; p.approvedBy = document.getElementById('dtrApproved').value; }
  const r = await apiSaveDtrSettings(p).catch(e => ({ success: false, message: e.message }));
  if (!r || !r.success) { dtrToast((r && r.message) || 'Not saved.', 'error'); return; }
  dtrToast('Saved.');
  box.hidden = true;
  dtrLoad();
}

/* ── one click handler for the page ───────────────────────────────────────────────────────────── */
async function dtrClick(ev) {
  const b = ev.target.closest && ev.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const a = b.getAttribute('data-a'), no = b.getAttribute('data-no');
  const rec = no && dtrRes ? dtrRes.data.find(d => d.dtrNo === no) : null;
  if (a === 'type') { dtrSetType(+b.getAttribute('data-i'), b.getAttribute('data-t')); return; }
  if (a === 'wd') { const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); return; }
  if (a === 'open' && rec) { dtrEditor(rec); return; }
  if (a === 'close') { dtrClose(); return; }
  if (a === 'save') { dtrSave(false); return; }
  if (a === 'savesend') { dtrSave(true); return; }
  if (a === 'taps') { dtrRefreshTaps(); return; }
  if (a === 'settings') { dtrSettings(); return; }
  if (a === 'setclose') { document.getElementById('dtrSettings').hidden = true; return; }
  if (a === 'setsave') { dtrSettingsSave(); return; }
  if (a === 'pdf' && no) { const r = await apiOpenDtrPdf({ dtrNo: no }); if (!r.success) dtrToast(r.message, 'error'); return; }
  if (a === 'pdfall') { const r = await apiOpenDtrPdf({ period: dtrPer }); if (!r.success) dtrToast(r.message, 'error'); return; }
  if (dtrBusy) return;
  dtrBusy = true; b.disabled = true;
  try {
    let r;
    if (a === 'start') r = await apiStartDtrs(dtrPer);
    else if (a === 'send' && rec) r = await apiSendDtr(no);
    else if (a === 'file' && rec) r = await apiFileDtrs([no]);
    else if (a === 'fileall') r = await apiFileDtrs(dtrRes.data.filter(d => d.status === 'Confirmed').map(d => d.dtrNo));
    else return;
    if (!r || !r.success) throw new Error((r && r.message) || 'That did not go through.');
    dtrToast(r.message || 'Done.');
    await dtrLoad();
  } catch (e) { dtrToast(e.message, 'error'); } finally { dtrBusy = false; b.disabled = false; }
}
