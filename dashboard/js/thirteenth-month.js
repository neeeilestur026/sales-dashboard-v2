/* A425 — the 13th Month tab: the checked workbook imported, and each employee's 13th month slip
 * released to their own dashboard.
 *
 * Neil, 12 Dec 2026: "import this to the 13th month pay section that we have … same idea with the
 * payslip pdf file to be released on each of their own dashboard". The portal's own figure
 * (get13thMonthPay, "From payroll") cannot see the cutoffs paid from Excel before the portal and reads
 * a register edited after approval, so the year's truth is the workbook Neil keeps in his 2025 layout:
 * a row per employee, the 24 pay dates (December 15th … November 30th), basic pay ÷ 12.
 *
 * READING THE FILE. Pure functions, run in node by tests/flow/thirteenth-month.js:
 *   - the "13th Month <year>" sheet names the year, the 13th month column (a check) and the remarks;
 *   - the "Basic Pay" sheet, same layout, gives each cutoff's basic pay (the 13th Month sheet's cells
 *     are basic ÷ 12 and are used, ×12, only when there is no Basic Pay sheet);
 *   - a "Former employees" row marks the rows under it;
 *   - each name is matched to ONE payroll employee: the same last name, and every word of the first
 *     name in the file among the payroll first names ("Steve" → JEPOLLO, JOHN STEVE). No match, or two,
 *     is shown and imported as not on payroll: it can be downloaded, never released.
 * The server (Code.gs save13thMonthImport) works the totals out again from the cutoff lines.
 *
 * THE TAB. "Imported file" is the default once a year has an import; "From payroll" is the old view.
 * Releasing follows the payslip rule: hourly, active, a login linked. Fixed salary and former staff are
 * download only. Importing again keeps a release only where the amount did not change.
 *
 * APPLE DESIGN: the preview is a sheet that says what will happen before anything is saved; problems
 * are inline, in the row they belong to; one primary action per surface; toasts confirm, never block. */
(function (root) {
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function words(v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean); }
  function sameSet(a, b) { return a.length === b.length && a.every(w => b.indexOf(w) >= 0); }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  /* A cell as money: numbers stay, "₱1,234.50" reads, blank and text are null. */
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const t = String(v).replace(/[₱,\s]/g, '');
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  }
  function cell(rows, r, c) { return rows[r] ? rows[r][c] : null; }

  /** One file name → the payroll employee. roster: [{lastName, firstName, status, payType, username}] */
  function m13Match(first, last, roster) {
    const fw = words(first), lw = words(last);
    const hits = (roster || []).filter(e => sameSet(words(e.lastName), lw) && fw.length && fw.every(w => words(e.firstName).indexOf(w) >= 0));
    if (hits.length === 1) {
      const e = hits[0];
      return { employee: String(e.lastName).toUpperCase() + ', ' + String(e.firstName).toUpperCase(), match: 'payroll',
               status: e.status || '', fixed: e.payType === 'Fixed', username: e.username || '' };
    }
    return { employee: (String(last).trim() + ', ' + String(first).trim()).toUpperCase(), match: hits.length > 1 ? 'two' : 'none',
             status: '', fixed: false, username: '' };
  }

  /** The header row: the first of the top ten rows with a "15th" and a "30th". */
  function headerRow(rows) {
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const cells = (rows[r] || []).map(v => String(v == null ? '' : v).trim().toLowerCase());
      if (cells.indexOf('15th') >= 0 && cells.indexOf('30th') >= 0) return r;
    }
    return -1;
  }

  /** sheets: [{ name, rows: [[cell…]…] }] in workbook order → { year, coverage, rows, total, problems } */
  function m13ParseWorkbook(sheets, roster) {
    const problems = [];
    const title = sh => String(cell(sh.rows, 0, 0) || '');
    /* The sheet NAMED "13th Month …" first; a sheet only titled so counts when it has the cutoff headings
       (Neil's Summary sheet is titled "13th month pay, …" and is a summary, not the grid). */
    const main = (sheets || []).find(sh => /^\s*13th\s*month\b/i.test(sh.name)) ||
      (sheets || []).find(sh => /^\s*13th\s*month\b/i.test(title(sh)) && headerRow(sh.rows) >= 0);
    if (!main) return { year: 0, coverage: '', rows: [], total: 0, problems: ['There is no "13th Month" sheet in this file.'] };
    const ym = (main.name + ' ' + title(main)).match(/\b(20\d\d)\b/);
    const year = ym ? Number(ym[1]) : 0;
    if (!year) problems.push('The sheet name does not say the year (e.g. "13th Month 2026").');
    const basic = (sheets || []).find(sh => /^\s*basic\s*pay\b/i.test(sh.name));
    const grid = basic || main, scale = basic ? 1 : 12;
    const h = headerRow(main.rows), hg = headerRow(grid.rows);
    if (h < 0 || hg < 0) return { year, coverage: '', rows: [], total: 0, problems: problems.concat(['The cutoff headings (15th / 30th) were not found.']) };

    /* The cutoff columns and their labels: the month above carries across its merged pair, and the
       year steps up when the months wrap (December 2025, then January 2026 …). */
    const head = grid.rows[hg] || [], above = grid.rows[hg - 1] || [];
    const cols = [];
    let month = -1, prev = -1, yr = 0;
    head.forEach((v, c) => {
      const t = String(v == null ? '' : v).trim().toLowerCase();
      const mName = String(above[c] == null ? '' : above[c]).trim().toLowerCase();
      const mi = MONTHS.indexOf(mName);
      if (mi >= 0) month = mi;
      if (t !== '15th' && t !== '30th') return;
      if (!cols.length) yr = (month === 11 && year) ? year - 1 : year;
      else if (month < prev) yr += 1;
      prev = month;
      cols.push({ c, label: (month >= 0 ? SHORT[month] + ' ' + yr : '?') + ' · ' + t });
    });
    const mHead = (main.rows[h] || []).map(v => String(v == null ? '' : v).trim().toLowerCase());
    const c13 = mHead.findIndex(t => /^13th\s*month/.test(t));
    const cRem = mHead.indexOf('remarks');

    /* The coverage, as the Basic Pay title says it ("… 26 Nov 2025 – 25 Nov 2026 (₱)"); else the months. */
    const cov = String(basic ? title(basic) : '').match(/(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\s*[–-]\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/);
    const coverage = cov ? cov[1] + ' – ' + cov[2] : (cols.length ? cols[0].label.split(' · ')[0] + ' – ' + cols[cols.length - 1].label.split(' · ')[0] : '');

    const gridAt = {};
    for (let r = hg + 1; r < grid.rows.length; r++) {
      const k = words(cell(grid.rows, r, 0)).join(' ') + '|' + words(cell(grid.rows, r, 1)).join(' ');
      if (!(k in gridAt)) gridAt[k] = r;
    }
    const out = [];
    let former = false;
    for (let r = h + 1; r < main.rows.length; r++) {
      const first = String(cell(main.rows, r, 0) == null ? '' : cell(main.rows, r, 0)).trim();
      const last = String(cell(main.rows, r, 1) == null ? '' : cell(main.rows, r, 1)).trim();
      if (/^former\b/i.test(first) && !last) { former = true; continue; }
      if (!first || !last) continue;                                     // the total row, blank rows
      const k = words(first).join(' ') + '|' + words(last).join(' ');
      const gr = basic ? gridAt[k] : r;
      if (basic && gr === undefined) { problems.push(first + ' ' + last + ' is not on the Basic Pay sheet.'); continue; }
      const lines = [];
      cols.forEach(col => {
        const v = num(cell(grid.rows, gr, col.c));
        if (v !== null) lines.push({ label: col.label, basic: r2(v * scale) });
      });
      const totalBasic = r2(lines.reduce((t, l) => t + l.basic, 0));
      const thirteenth = r2(totalBasic / 12);
      const fileM13 = c13 >= 0 ? num(cell(main.rows, r, c13)) : null;
      const m = m13Match(first, last, roster);
      out.push(Object.assign({ nameInFile: first + ' ' + last, former, lines, cutoffs: lines.filter(l => l.basic > 0).length,
        totalBasic, thirteenth, fileM13: fileM13 === null ? null : r2(fileM13),
        fileDiffers: fileM13 !== null && Math.abs(r2(fileM13) - thirteenth) > 0.01,
        remarks: cRem >= 0 ? String(cell(main.rows, r, cRem) == null ? '' : cell(main.rows, r, cRem)).trim() : '' }, m));
    }
    const dup = {};
    out.forEach(x => { if (dup[x.employee]) problems.push(x.employee + ' is in the file twice.'); dup[x.employee] = 1; });
    if (!out.length) problems.push('No employee rows were found under the headings.');
    return { year, coverage, rows: out, total: r2(out.reduce((t, x) => t + x.thirteenth, 0)), problems };
  }

  /** What the release column says for one imported row (the server decides the same way). */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(stamp) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(stamp || '')); return m ? Number(m[3]) + ' ' + MON[Number(m[2]) - 1] : ''; }
  /* text: the full sentence (tooltips, toasts); short: what fits in the table's Slip column. */
  function m13ReleaseState(x) {
    if (!x.onPayroll) return { can: false, text: 'Not on payroll', short: 'Not on payroll' };
    if (x.fixed) return { can: false, text: 'Fixed salary · download only', short: 'Download only' };
    if (x.inactive) return { can: false, text: 'Former employee · download only', short: 'Download only' };
    if (!x.username) return { can: false, text: 'No login linked', short: 'No login linked' };
    return x.releasedAt ? { can: true, released: true, text: 'Released ' + x.releasedAt.slice(0, 16), short: 'Released ' + day(x.releasedAt) }
      : { can: true, released: false, text: 'Not released yet', short: '' };
  }

  /* ═══ A431 — the year worked out from approved payroll (pure) ══════════════════════════════════
     Code.gs 11 answers get13thMonthPay with the year's 24 cutoffs and where each one stands; only an
     approved cutoff is counted. These turn that answer into what the tab says. */
  const M13_PAY_SOURCE = 'Approved payroll in the portal';
  /** The 13th month year a day is in: 26 November opens the next one (its first cutoff is paid 15 December). */
  function m13YearOf(d) { const m = d.getMonth(); return d.getFullYear() + (m === 11 || (m === 10 && d.getDate() >= 26) ? 1 : 0); }
  const M13_SAYS = {
    pending: 'sent, waiting for Management to approve it', rejected: 'sent back by Management, to correct and submit again',
    saved: 'saved, not sent for approval', missing: 'no payroll recorded' };
  const M13_STATE = { approved: 'Approved', pending: 'Waiting for approval', rejected: 'Sent back', saved: 'Not sent for approval',
    missing: 'Not recorded', future: 'Not yet due' };
  /** { approved, of, waiting, late:[{label, range, says}], differs:[label], cells:[{period, label, tone, title}], complete }
   *  `today` is 'YYYY-MM-DD'. A cutoff is late once its last day has passed and it is still not approved. */
  function m13PaySummary(res, today) {
    const ps = (res && res.periods) || [];
    const late = [], cells = [];
    let approved = 0, waiting = 0;
    ps.forEach(p => {
      const over = String(p.to) < String(today);
      let tone = '';
      if (p.state === 'approved') { approved++; tone = 'ok'; }
      else if (p.state === 'pending') { waiting++; tone = 'wait'; }
      else if (p.state !== 'future' && (over || p.state === 'rejected')) tone = 'late';
      if (p.state !== 'approved' && p.state !== 'future' && (over || p.state === 'rejected')) late.push({ label: p.label, range: p.range || '', says: M13_SAYS[p.state] || p.state });
      cells.push({ period: p.period, label: p.label, tone, title: p.label + (p.range ? ' (' + p.range + ')' : '') + ': ' + (M13_STATE[p.state] || p.state) });
    });
    return { approved, of: ps.length, waiting, late, cells, complete: !!(res && res.complete),
             differs: ps.filter(p => p.registerDiffers).map(p => p.label) };
  }

  const api = { m13Match, m13ParseWorkbook, m13ReleaseState, m13Num: num, m13YearOf, m13PaySummary, M13_PAY_SOURCE };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  Object.assign(root, api);

  /* ═══ the tab (browser only) ═══════════════════════════════════════════════════════════════════ */
  const MIN_CODE = 10;
  const AUTO_CODE = 11;                                  // A431 — the year worked out from approved payroll
  let st = { year: 0, mode: '', data: null, preview: null, code: null, pay: null, shown: 0 };
  const fromPay = () => !!(st.data && st.data.source === M13_PAY_SOURCE);
  const isoDay = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  const $ = id => document.getElementById(id);
  const esc = v => hxEsc(v);
  const peso = v => hxPeso(v);
  function toast(msg, tone) { if (typeof hxToast === 'function') hxToast(msg, { tone: tone || 'ok' }); else alert(msg); }
  function key(x) { const p = String(x.employee).split(','); return { lastName: (p[0] || '').trim(), firstName: (p.slice(1).join(',') || '').trim() }; }

  async function codeVersion() {
    if (st.code !== null) return st.code;
    try { const v = await fetchFromAPI({ action: 'getCodeVersion' }, { noCache: true }); st.code = Number(v && v.version) || 0; }
    catch (e) { st.code = 0; }
    return st.code;
  }

  /** The tab's entry point (director-home.js load13thMonth delegates here). */
  async function m13LoadTab() {
    const sel = $('thirteenthYear');
    st.year = parseInt(sel ? sel.value : m13YearOf(new Date()), 10);
    st.data = null; st.pay = null;
    if (st.shown !== st.year) { st.mode = ''; st.shown = st.year; }   // another year opens on its own best view
    const code = await codeVersion();
    if (code >= MIN_CODE) {
      try {
        const res = await fetchFromAPI({ action: 'get13thMonthImport', year: st.year }, { noCache: true });
        if (res && res.success) st.data = res;
      } catch (e) { /* the payroll view still works */ }
    }
    const has = !!(st.data && st.data.rows && st.data.rows.length);
    if (!st.mode || (st.mode === 'file' && !has)) st.mode = has ? 'file' : 'payroll';
    if (st.mode === 'payroll') {
      if (code < AUTO_CODE) { bar(); return _load13thFromPayroll(); }   // the older backend: its own January–December sum
      return loadPayroll();
    }
    renderFile();
  }

  /* ── A431 · from approved payroll ───────────────────────────────────────────────────────────── */
  const PAY_HEAD = done => `<tr><th>#</th><th>Employee</th><th>Status</th><th class="num">Cutoffs counted</th><th class="num">Basic pay counted (₱)</th>
    <th class="num">${done ? '13th month pay (₱)' : '13th month so far (₱)'}</th><th class="num">Not approved yet (₱)</th><th>Slip</th></tr>`;
  async function loadPayroll() {
    const table = $('thirteenthTable'), body = $('thirteenthBody');
    bar();                                              // the last view's bar and buttons leave while this one loads
    if (table && table.tHead) table.tHead.innerHTML = PAY_HEAD(false);
    body.innerHTML = '<tr><td colspan="8" class="dh-empty">Adding up the approved cutoffs…</td></tr>';
    $('thirteenthFoot').innerHTML = '';
    let res;
    try { res = await fetchFromAPI({ action: 'get13thMonthPay', year: st.year }, { noCache: true }); }
    catch (e) { res = { success: false, message: (e && e.message) || String(e) }; }
    if (!res || !res.success || !res.periods) {
      bar();
      body.innerHTML = `<tr><td colspan="8" class="dh-error">${esc((res && res.message) || 'The 13th month could not be worked out. Try Refresh.')}</td></tr>`;
      return;
    }
    st.pay = res;
    renderPayroll();
  }

  function renderPayroll() {
    const res = st.pay, rows = res.data || [], sum = m13PaySummary(res, isoDay(new Date()));
    bar();
    const table = $('thirteenthTable');
    if (table && table.tHead) table.tHead.innerHTML = PAY_HEAD(sum.complete);
    try {
      _thirteenthData = rows; _thirteenthYear = st.year;
      _thirteenthNote = `Approved payroll, ${res.coverage}: ${sum.approved} of ${sum.of} cutoffs approved` + (sum.complete ? '.' : '. Not the final figure.');
    } catch (e) { /* director-home.js's own bindings */ }
    if (!rows.length) {
      $('thirteenthBody').innerHTML = `<tr><td colspan="8" class="dh-empty">No cutoff of ${esc(res.coverage)} is approved yet. Each one is counted here as soon as Management approves it.</td></tr>`;
      $('thirteenthFoot').innerHTML = '';
    } else {
      $('thirteenthBody').innerHTML = rows.map((x, i) => {
        const active = String(x.status || '').toLowerCase() === 'active';
        const badge = !active ? `<span class="dh-badge s-inactive">${x.status === 'Unknown' ? 'Not on payroll' : 'Former'}</span>`
          : x.payType === 'Fixed' ? '<span class="dh-badge s-fixed">Fixed</span>' : '<span class="dh-badge s-active">Active</span>';
        return `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td>${badge}</td><td class="num">${x.periodsCount}</td>
          <td class="num">${peso(x.totalBasicPay)}</td><td class="num dh-pos">${peso(x.thirteenthMonth)}</td>
          <td class="num dh-dim">${x.waitingBasic ? peso(x.waitingBasic) + ` <span class="sm">· ${x.waitingCutoffs} cutoff${x.waitingCutoffs === 1 ? '' : 's'}</span>` : ''}</td>
          <td class="m13-slip">${x.totalBasicPay > 0 ? `<button type="button" class="btn-sm xs" data-m13run="${i}" title="${esc('Download ' + x.name + "'s figures" + (sum.complete ? '' : ' so far'))}">PDF</button>` : ''}</td></tr>`;
      }).join('');
      $('thirteenthFoot').innerHTML = `<tr class="total-row"><td colspan="4" class="num">TOTAL (${rows.length} employees)</td><td class="num">${peso(rows.reduce((t, x) => t + x.totalBasicPay, 0))}</td>
        <td class="num">${peso(rows.reduce((t, x) => t + x.thirteenthMonth, 0))}</td><td class="num dh-dim">${peso(rows.reduce((t, x) => t + (x.waitingBasic || 0), 0))}</td><td></td></tr>`;
      $('thirteenthBody').querySelectorAll('[data-m13run]').forEach(b => b.addEventListener('click', () => {
        const x = rows[Number(b.dataset.m13run)];
        hxRenderPayslipPdf(hx13thSlipHtml({ empName: x.name }, { year: st.year, coverage: res.coverage, lines: x.lines, cutoffs: x.periodsCount,
          totalBasic: x.totalBasicPay, thirteenth: x.thirteenthMonth },
          sum.complete ? undefined : { footer: `Figures so far: ${sum.approved} of ${sum.of} cutoffs approved. Not the final slip.` }),
          fileName({ employee: x.name }), true, { what: '13th month slip' });
      }));
    }
    if (typeof _updateKpis === 'function') _updateKpis();
  }

  /* The year at a glance: two squares per pay month, then in words what is holding it up. */
  function payBar(seg) {
    const res = st.pay, sum = m13PaySummary(res, isoDay(new Date()));
    const mons = [];
    sum.cells.forEach((c, i) => { if (i % 2 === 0) mons.push([c]); else mons[mons.length - 1].push(c); });
    const strip = mons.map(m => `<span class="m13-mo">${m.map(c => `<i class="${c.tone}" title="${esc(c.title)}"></i>`).join('')}<small>${esc(m[0].label.slice(0, 3))}</small></span>`).join('');
    const key = `<b>${sum.approved} of ${sum.of}</b> cutoffs approved` + (sum.late.length ? ` · ${sum.late.length} not approved yet, listed below`
      : sum.waiting ? ` · ${sum.waiting} waiting for approval` : '');
    const open = sum.late.map(l => `<li><b>${esc(l.label)}</b>${l.range ? ' (' + esc(l.range) + ')' : ''}: ${esc(l.says)}.</li>`)
      .concat(sum.differs.map(l => `<li><b>${esc(l)}</b>: the register was changed by hand after it was approved. The approved figures are the ones counted.</li>`)).join('');
    const made = st.data && st.data.rows && st.data.rows.length;
    return `${seg}<span class="m13-src">${esc(res.coverage)} · <b>${peso(res.total)}</b> ${sum.complete ? 'for the year' : 'so far'}</span>
      ${sum.complete ? `<span class="m13-acts"><button type="button" class="btn-sm primary" data-m13make>${made && fromPay() ? 'Make the slips again' : 'Make the slips'}</button></span>` : ''}
      <div class="m13-strip" role="img" aria-label="${esc(sum.approved + ' of ' + sum.of + ' cutoffs approved')}">${strip}</div>
      <p class="m13-key">${key}</p>${open ? `<ul class="m13-open">${open}</ul>` : ''}`;
  }

  async function makeSlips(btn) {
    const d = st.data, has = !!(d && d.rows && d.rows.length);
    if (has && !fromPay() && !(await askReplace())) return;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Making the slips…';
    let res;
    try { res = await fetchFromAPI({ action: 'save13thMonthFromPayroll', year: st.year }, { noCache: true }); }
    catch (e) { res = { success: false, message: (e && e.message) || String(e) }; }
    if (!res || !res.success) { btn.disabled = false; btn.textContent = label; toast('The slips were not made: ' + ((res && res.message) || 'unknown error'), 'error'); return; }
    toast(`Slips made for ${res.count} ${res.count === 1 ? 'person' : 'people'}: ${peso(res.total)}. Release them from the Slip column.` +
      (res.clearedReleases ? ` ${res.clearedReleases} slip${res.clearedReleases === 1 ? '' : 's'} changed and must be released again.` : ''));
    st.mode = 'file';
    m13LoadTab();
  }
  /* The year already holds figures from a file: replacing them is said first, in the page's own window. */
  function askReplace() {
    return new Promise(resolve => {
      const d = st.data, o = overlay(), box = o.querySelector('.dh-modal');
      const done = v => { closePreview(); resolve(v); };
      box.className = 'dh-modal';                      // a question, not the import's wide table
      box.innerHTML = `<h3 id="m13Title">Replace the ${esc(st.year)} figures from the file?</h3>
        <p class="dh-note">${esc(st.year)} already has figures imported from ${esc(d.source || 'a file')}: ${peso(d.rows.reduce((t, x) => t + x.thirteenth, 0))} for ${d.rows.length} ${d.rows.length === 1 ? 'person' : 'people'}.
          Making the slips from approved payroll replaces them with ${peso(st.pay.total)}. A slip already released stays released only where the amount is the same.</p>
        <div class="modal-actions"><button type="button" class="btn-sm" data-m13no>Keep the file's figures</button>
          <button type="button" class="btn-sm primary" data-m13yes>Replace with payroll figures</button></div>`;
      box.querySelector('[data-m13no]').addEventListener('click', () => done(false));
      box.querySelector('[data-m13yes]').addEventListener('click', () => done(true));
      o.classList.add('open');
      box.querySelector('[data-m13no]').focus();       // Return keeps what is there
    });
  }

  function setMode(m) { st.mode = m; m13LoadTab(); }

  function bar() {
    const el = $('m13Bar'), note = $('thirteenthNote');
    if (!el) return;
    const has = !!(st.data && st.data.rows && st.data.rows.length);
    const seg = has ? `<div class="m13-seg" role="tablist" aria-label="Which figures">
        <button type="button" role="tab" aria-selected="${st.mode === 'file'}" class="${st.mode === 'file' ? 'on' : ''}" data-m13mode="file">${fromPay() ? 'Slips' : 'Imported file'}</button>
        <button type="button" role="tab" aria-selected="${st.mode === 'payroll'}" class="${st.mode === 'payroll' ? 'on' : ''}" data-m13mode="payroll">From payroll</button></div>` : '';
    if (st.mode === 'file' && has) {
      const d = st.data, n = d.rows.length;
      const todo = d.rows.filter(x => { const s = m13ReleaseState(x); return s.can && !s.released; }).length;
      const done = d.rows.filter(x => m13ReleaseState(x).released).length;
      const relLabel = todo ? `Release to ${todo} dashboard${todo === 1 ? '' : 's'}` : done ? `Released to all ${done}` : 'Nobody to release';
      if (note) note.textContent = (fromPay() ? 'From approved payroll' : 'From the checked file') + ': each cutoff\'s basic pay, added up and divided by 12. Fixed-salary and former employees are download only.';
      el.innerHTML = `${seg}<span class="m13-src">${esc(d.source || 'Imported file')} · ${fromPay() ? 'made' : 'imported'} ${esc(String(d.importedAt || '').slice(0, 16))}${d.importedBy ? ' by ' + esc(d.importedBy) : ''} · ${n} ${n === 1 ? 'person' : 'people'} · <b>${peso(d.rows.reduce((t, x) => t + x.thirteenth, 0))}</b></span>
        <span class="m13-acts"><button type="button" class="btn-sm" data-m13all>Download all slips</button>
        <button type="button" class="btn-sm primary" data-m13rel${todo ? '' : ' disabled'}>${relLabel}</button></span>`;
    } else if (st.pay) {
      if (note) note.textContent = 'Counted from approved payroll: the basic pay of each approved cutoff, from the December 1st cutoff to the November 2nd cutoff, divided by 12. Holiday pay, overtime and incentives are not part of it.'
        + (st.pay.complete ? '' : ' The slips can be made once all 24 cutoffs are approved.');
      el.innerHTML = payBar(seg);
    } else {
      const old = st.code !== null && st.code < AUTO_CODE;   // not answered yet (loading), or the older backend
      if (note) note.textContent = old
        ? 'Computed from the payroll register: total basic pay earned in the selected year divided by 12. Inactive or resigned employees are prorated automatically, since their basic pay reflects only the months worked.'
        : 'Counted from approved payroll: the basic pay of each approved cutoff, from the December 1st cutoff to the November 2nd cutoff, divided by 12.';
      el.innerHTML = seg + (old
        ? `<span class="m13-src">Paste Code.gs version ${AUTO_CODE} to count the year from the December 1st cutoff to the November 2nd cutoff, approved cutoffs only. Until then this adds up January to December.</span>` : '');
    }
    const make = el.querySelector('[data-m13make]'); if (make) make.addEventListener('click', () => makeSlips(make));
    el.querySelectorAll('[data-m13mode]').forEach(b => b.addEventListener('click', () => { if (b.dataset.m13mode !== st.mode) setMode(b.dataset.m13mode); }));
    const all = el.querySelector('[data-m13all]'); if (all) all.addEventListener('click', downloadAll);
    const rel = el.querySelector('[data-m13rel]');   // only those not released yet; a released slip stays as it is
    if (rel) rel.addEventListener('click', () => release(st.data.rows.filter(x => { const s = m13ReleaseState(x); return s.can && !s.released; }).map(x => x.employee)));
  }

  function renderFile() {
    bar();
    const rows = st.data.rows;
    const table = $('thirteenthTable');
    if (table && table.tHead) table.tHead.innerHTML = '<tr><th>#</th><th>Employee</th><th>Status</th><th class="num">Cutoffs</th><th class="num">Total basic pay (₱)</th><th class="num">13th month pay (₱)</th><th>Remarks</th><th>Slip</th></tr>';
    /* The export, the print and the KPI read _thirteenthData: give them the imported figures. */
    const mapped = rows.map(x => Object.assign(key(x), {
      status: x.inactive ? 'Inactive' : (x.onPayroll ? 'Active' : 'Not on payroll'),
      monthsWorked: new Set(x.lines.filter(l => l.basic > 0).map(l => l.label.split(' · ')[0])).size,
      periodsCount: x.cutoffs, totalBasicPay: x.totalBasic, thirteenthMonth: x.thirteenth }));
    try { _thirteenthData = mapped; _thirteenthYear = st.year; _thirteenthNote = [st.data.source, st.data.coverage].filter(Boolean).join(', '); } catch (e) { /* director-home.js's own bindings */ }
    $('thirteenthBody').innerHTML = rows.map((x, i) => {
      const s = m13ReleaseState(x);
      const badge = x.inactive ? '<span class="dh-badge s-inactive">Former</span>' : x.fixed ? '<span class="dh-badge s-fixed">Fixed</span>'
        : x.onPayroll ? '<span class="dh-badge s-active">Active</span>' : '<span class="dh-badge s-draft">Not on payroll</span>';
      const pw = words(x.employee);   // "In the file" only when the file's name is not simply part of the payroll name
      const inFile = x.nameInFile && !words(x.nameInFile).every(w => pw.indexOf(w) >= 0) ? `<div class="dh-dim sm">In the file: ${esc(x.nameInFile)}</div>` : '';
      return `<tr><td>${i + 1}</td><td>${esc(x.employee)}${inFile}</td><td>${badge}</td><td class="num">${x.cutoffs}</td>
        <td class="num">${peso(x.totalBasic)}</td><td class="num dh-pos">${peso(x.thirteenth)}</td><td class="dh-dim m13-rem">${esc(x.remarks)}</td>
        <td class="m13-slip"><button type="button" class="btn-sm xs" data-m13pdf="${i}" title="Download ${esc(x.employee)}'s 13th month slip">PDF</button>
          ${s.can && !s.released ? `<button type="button" class="btn-sm xs" data-m13one="${i}" title="${esc("Release to " + x.employee + "'s dashboard")}">Release</button>` : ''}
          ${s.short ? `<span class="dh-dim sm${s.released ? ' m13-done' : ''}" title="${esc(s.text)}">${esc(s.short)}</span>` : ''}</td></tr>`;
    }).join('');
    $('thirteenthFoot').innerHTML = `<tr class="total-row"><td colspan="4" class="num">TOTAL (${rows.length} employees)</td><td class="num">${peso(rows.reduce((t, x) => t + x.totalBasic, 0))}</td><td class="num">${peso(rows.reduce((t, x) => t + x.thirteenth, 0))}</td><td colspan="2"></td></tr>`;
    $('thirteenthBody').querySelectorAll('[data-m13pdf]').forEach(b => b.addEventListener('click', () => downloadOne(rows[Number(b.dataset.m13pdf)])));
    $('thirteenthBody').querySelectorAll('[data-m13one]').forEach(b => b.addEventListener('click', () => release([rows[Number(b.dataset.m13one)].employee])));
    if (typeof _updateKpis === 'function') _updateKpis();
  }

  function slipOf(x, footer) {
    return hx13thSlipHtml({ empName: x.employee }, { year: st.year, coverage: x.coverage || st.data.coverage, lines: x.lines,
      cutoffs: x.cutoffs, totalBasic: x.totalBasic, thirteenth: x.thirteenth }, footer ? { footer } : undefined);
  }
  function fileName(x) { return '13th_Month_' + String(x.employee).replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') + '_' + st.year + '.pdf'; }
  function downloadOne(x) { hxRenderPayslipPdf(slipOf(x), fileName(x), true, { what: '13th month slip' }); }
  function downloadAll() {
    const rows = (st.data && st.data.rows) || [];
    if (!rows.length) return;
    const html = rows.map((x, i) => `<div style="${i < rows.length - 1 ? 'page-break-after:always;' : ''}">${slipOf(x)}</div>`).join('');
    hxRenderPayslipPdf(html, '13th_Month_' + st.year + '_all.pdf', false, { what: '13th month slips' });
  }

  async function release(names) {
    if (!names.length) return;
    let res;
    try { res = await fetchFromAPI({ action: 'release13thMonth', year: st.year, employees: JSON.stringify(names) }, { noCache: true }); }
    catch (e) { toast('Could not release: ' + ((e && e.message) || e), 'error'); return; }
    if (!res || !res.success) { toast('Could not release: ' + ((res && res.message) || 'unknown error'), 'error'); return; }
    const n = (res.released || []).length, miss = (res.unlinked || []).length + (res.skipped || []).length;
    toast(n ? `Released to ${n} dashboard${n === 1 ? '' : 's'}.` + (miss ? ` ${miss} not released (see the Slip column).` : '') : 'Nothing was released (see the Slip column).', n ? 'ok' : 'error');
    await m13LoadTab();
  }

  /* ── importing ──────────────────────────────────────────────────────────────────────────────── */
  function m13PickFile() {
    codeVersion().then(v => {
      if (v < MIN_CODE) { toast('Paste Code.gs version 10 first, then import the file.', 'error'); return; }
      let inp = $('m13File');
      if (!inp) {
        inp = document.createElement('input');
        inp.type = 'file'; inp.id = 'm13File'; inp.accept = '.xlsx,.xls'; inp.hidden = true;
        inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) readFile(f); });
        document.body.appendChild(inp);
      }
      inp.click();
    });
  }

  async function readFile(file) {
    try {
      if (typeof loadXLSX === 'function') await loadXLSX();
      if (typeof XLSX === 'undefined') { toast('The Excel reader could not load. Check the connection and try again.', 'error'); return; }
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheets = wb.SheetNames.map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) }));
      const emp = await fetchFromAPI({ action: 'getPayrollEmployees' }, { noCache: true });
      const parsed = m13ParseWorkbook(sheets, (emp && emp.data) || []);
      parsed.source = file.name;
      st.preview = parsed;
      showPreview();
    } catch (e) { toast('Could not read that file: ' + ((e && e.message) || e), 'error'); }
  }

  function overlay() {
    let o = $('m13Overlay');
    if (!o) {
      o = document.createElement('div');
      o.className = 'dh-overlay'; o.id = 'm13Overlay';
      o.innerHTML = '<div class="dh-modal wide m13-modal" role="dialog" aria-modal="true" aria-labelledby="m13Title"></div>';
      document.body.appendChild(o);
    }
    return o;
  }
  function closePreview() { const o = $('m13Overlay'); if (o) o.classList.remove('open'); }

  function showPreview() {
    const p = st.preview, o = overlay(), box = o.querySelector('.dh-modal');
    const replacing = p.year && st.data && st.data.year === p.year && st.data.rows && st.data.rows.length;
    const rows = p.rows.map(x => `<tr${x.match !== 'payroll' ? ' class="m13-warn"' : ''}>
        <td>${esc(x.nameInFile)}${x.former ? ' <span class="dh-dim sm">former</span>' : ''}</td>
        <td>${x.match === 'payroll' ? esc(x.employee) : `<span class="dh-warn-text">${x.match === 'two' ? 'Two payroll names fit' : 'Not on payroll'}</span><div class="dh-dim sm">download only</div>`}</td>
        <td class="num">${x.cutoffs}</td><td class="num">${peso(x.totalBasic)}</td><td class="num dh-pos">${peso(x.thirteenth)}</td>
        <td>${x.fileM13 === null ? '<span class="dh-dim sm">no figure in the file</span>' : x.fileDiffers ? `<span class="dh-warn-text">the file says ${peso(x.fileM13)}</span>` : '<span class="dh-dim sm">matches the file</span>'}</td></tr>`).join('');
    const ok = p.year && p.rows.length && !p.problems.length;
    box.className = 'dh-modal wide m13-modal';
    box.innerHTML = `<h3 id="m13Title">Import 13th month pay ${esc(p.year || '')}</h3>
      <p class="dh-note">${esc(p.source || '')}${p.coverage ? ' · covers ' + esc(p.coverage) : ''} · ${p.rows.length} ${p.rows.length === 1 ? 'person' : 'people'} · <b>${peso(p.total)}</b></p>
      ${replacing ? `<p class="dh-note">This replaces the ${esc(p.year)} import of ${esc(String(st.data.importedAt || '').slice(0, 10))}. A slip already released stays released only where the amount is the same.</p>` : ''}
      ${p.problems.length ? `<ul class="m13-problems">${p.problems.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="dh-scroll"><table class="pay-table m13-prev"><thead><tr><th>In the file</th><th>Payroll employee</th><th class="num">Cutoffs</th><th class="num">Total basic</th><th class="num">13th month</th><th>Check</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="modal-actions"><button type="button" class="btn-sm" data-m13cancel>Cancel</button>
        <button type="button" class="btn-sm primary" data-m13save${ok ? '' : ' disabled'}>Import ${p.rows.length} ${p.rows.length === 1 ? 'person' : 'people'}</button></div>`;
    box.querySelector('[data-m13cancel]').addEventListener('click', closePreview);
    const save = box.querySelector('[data-m13save]');
    if (save) save.addEventListener('click', () => saveImport(save));
    o.classList.add('open');
  }

  async function saveImport(btn) {
    const p = st.preview;
    if (!p || !p.year) return;
    btn.disabled = true; btn.textContent = 'Importing…';
    let res;
    try {
      res = await fetchFromAPI({ action: 'save13thMonthImport', year: p.year, source: p.source || '', coverage: p.coverage || '',
        rows: JSON.stringify(p.rows.map(x => ({ employee: x.employee, nameInFile: x.nameInFile, lines: x.lines, remarks: x.remarks }))) }, { noCache: true });
    } catch (e) { res = { success: false, message: (e && e.message) || String(e) }; }
    if (!res || !res.success) { btn.disabled = false; btn.textContent = 'Try again'; toast('Not imported: ' + ((res && res.message) || 'unknown error'), 'error'); return; }
    closePreview();
    toast(`Imported ${res.count} people for ${res.year}: ${peso(res.total)}.` + (res.clearedReleases ? ` ${res.clearedReleases} slip${res.clearedReleases === 1 ? '' : 's'} changed and must be released again.` : ''));
    const sel = $('thirteenthYear');
    if (sel && String(sel.value) !== String(res.year)) sel.value = String(res.year);
    st.mode = 'file';
    m13LoadTab();
  }

  root.m13LoadTab = m13LoadTab;
  root.m13PickFile = m13PickFile;
})(typeof window !== 'undefined' ? window : this);
