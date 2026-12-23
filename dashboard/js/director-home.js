/* ═══════════════════════════════════════════════
   director-home.js — the director's payroll (director-payroll.html since A444; the name is from when
   payroll was the bottom of the director's home)
   Tabs: Employees | Hours | Pay | 13th month | Deductions | Changes | Trends, with one cutoff switch
   ═══════════════════════════════════════════════ */

// ── State ─────────────────────────────────────────────────────
let _employees = [];   // master list from sheet
let _hoursA    = {};   // { "EmployeeName|YYYY-MM-DD": { employee, date, dayType, hours } }
let _hoursB    = {};
let _registerA = {};   // { "EmployeeName": { pagibig, sss, philhealth, advances, wtax } }
let _registerB = {};
/* A229 — incentives are per CUTOFF, never per employee-master, which is what stops a one-off bonus
   repeating next month. Two shapes per cutoff: the totals the grid and the pay maths read, and the
   line items behind them for the drill-down. */
let _incentivesA = {};     // { "EmployeeName": total of ACTIVE incentives }
let _incentivesB = {};
let _incentiveRowsA = {};  // { "EmployeeName": [ row, … ] }
let _incentiveRowsB = {};
/* A259 — THE COMPANY HOLIDAY CALENDAR, one entry per DATE. A holiday belongs to the day, not to a
   person, so one toggle marks it for everyone. Keying it by date is also what makes an UNWORKED
   regular holiday payable: the per-employee alternative would need a zero-hour Payroll Hours row per
   person per holiday, and both the client filter in saveHours and handleSavePayrollHours drop those.
     { "YYYY-MM-DD": "Regular Holiday" | "Special Non-Working" } */
let _holidaysA = {};
let _holidaysB = {};
/* The three rates, named once. HOL_REG and HOL_SPE are the DOLE premiums for a worked holiday;
   UNWORKED_REG is the day's basic pay an employee receives on a regular holiday they did not work.
   A special non-working day carries no such entitlement — no work, no pay — which is why there is no
   UNWORKED_SPE. */
const _RATE_OT          = 1.25;
const _RATE_HOL_REG     = 2.00;
const _RATE_HOL_SPE     = 1.30;
const _HOL_REG          = 'Regular Holiday';
const _HOL_SPE          = 'Special Non-Working';
let _currentYear  = null;
let _currentMonth = null;

/* A409 — WITHHOLDING TAX IS WORKED OUT, NOT TYPED. Neil, 27 Nov 2026: "it should be automatic … after
   deductions of benefits after gross pay". The WTax cell used to be a box that started at 0, so no
   tax was taken unless someone remembered to type it.

   The figure is the BIR semi-monthly table applied to the cutoff's taxable pay: gross pay less the
   employee's Pag-IBIG, SSS and PhilHealth for that cutoff. Advances and salary deductions are loans
   being repaid and do not lower the tax.

   It is applied only to a cutoff known to be OPEN. An approved cutoff has been paid, so it keeps the
   tax that was saved and paid; and when the approvals could not be read the page cannot tell, so it
   keeps the saved figures too and says so. `null` = not checked yet (nothing loaded). */
let _cutoffStateA = null;   // null | 'open' | 'approved' | 'unknown'
let _cutoffStateB = null;
let _cutoffWait = { A: false, B: false };   // A444 — sent for approval and not decided: shown on the switch, nothing is worked out from it

/* BIR withholding tax table on compensation, SEMI-MONTHLY, in force from 1 January 2023 (TRAIN law,
   RR 11-2018). Taxable pay over `over` pays `base` plus `rate` of the amount over it; ₱10,417 a
   cutoff and below pays nothing. Highest bracket first, so the first match is the one. */
const _WTAX_SEMI_MONTHLY = [
  { over: 333333, base: 91770.70, rate: 0.35 },
  { over:  83333, base: 16770.70, rate: 0.30 },
  { over:  33333, base:  4270.70, rate: 0.25 },
  { over:  16667, base:   937.50, rate: 0.20 },
  { over:  10417, base:     0,    rate: 0.15 },
];
function _wtaxBracket(taxable) { return _WTAX_SEMI_MONTHLY.find(b => (Number(taxable) || 0) > b.over) || null; }
function _wtaxSemiMonthly(taxable) {
  const b = _wtaxBracket(taxable);
  return b ? Math.round((b.base + b.rate * ((Number(taxable) || 0) - b.over)) * 100) / 100 : 0;
}
/** The rule that produced a figure, in words, for the cell's tooltip. */
function _wtaxRuleText(taxable) {
  const b = _wtaxBracket(taxable);
  if (!b) return 'No tax up to ₱10,417.00 a cutoff.';
  const pct = Math.round(b.rate * 100) + '% of the amount over ' + peso(b.over);
  return (b.base ? peso(b.base) + ' + ' : '') + pct + '.';
}

/* A411 — WHAT THE BIR DOES NOT TAX. Neil, 27 Nov 2026: "make sure we followed the right way especially
   in the Philippines with the wtax". Taxable pay is gross pay less only what the law excludes:
     • the employee's MANDATORY Pag-IBIG, SSS and PhilHealth. Pag-IBIG's mandatory share is ₱200 a
       month (HDMF Circular 460, Feb 2024); anything above it is voluntary and stays taxable
       (RMC 53-2011). It is deducted once a month (the 1st cutoff), so the cap is per cutoff;
     • "13th month pay and other benefits" (bonuses, productivity incentives) up to ₱90,000 a year
       (TRAIN). Performance Bonus and Perfect Attendance are those benefits; Commission, Sales
       Incentive, Referral and Other are pay for work done and are taxed. The year's earlier bonuses
       come from the incentives ledger; when it cannot be read, the bonus is taxed (too much withheld
       is refunded at the year-end adjustment, too little is the company's liability).
   A413 — Neil, 27 Nov 2026 (after being told the BIR has no fixed-salary exemption): "dont put wtax
   on the fixed salary people … only Estur Neil, Estur Daisy and John Steve Jepollo". So a FIXED pay
   type takes no withholding tax on an open cutoff (they are the only three on it); an approved
   cutoff still keeps what was saved and paid. The company's decision, recorded here on purpose. */
const _PAGIBIG_MANDATORY = 200;

/* A417 — FROM THIS CUTOFF ON, INCENTIVES ARE NOT PAID THROUGH PAYROLL. Neil, 29 Nov 2026: "other incomes
   doesn't come now in the payroll but goes to still expenses". An incentive is still given with the +
   (the ledger keeps who got what, and why), but it is not added into gross pay, the payslip, withholding
   tax or the approval totals: accounting is told on their dashboard, confirms it, and records it in
   Expenses. Cutoffs BEFORE this one keep the old rule. The same date is in apps-script/Code.gs
   (INCENTIVES_OUT_OF_PAYROLL_FROM), which applies it when the register is saved. */
const INCENTIVES_OUT_OF_PAYROLL_FROM = '2026-11-B';
const _INC_MIN_CODE_VERSION = 8;          // the Code.gs that stops adding incentives into gross
let _codeVersion = null;                  // read once by loadPeriod; null = not known yet
/* A422 — each cutoff's FILED daily time records: { 'LAST, FIRST': { dtrNo, hours: { 'YYYY-MM-DD': h } } }, or null
   until read (and on a backend before Code.gs v9). Filing writes these hours into Payroll Hours itself; the grid only
   tags whose hours came from a DTR, and marks a cell the director has typed over. */
let _dtrByCut = { A: null, B: null };
function _incInPayroll(period) { return String(period || '') < INCENTIVES_OUT_OF_PAYROLL_FROM; }
function _incInPayrollCut(cutoff) { return _incInPayroll(_currentYear + '-' + _currentMonth + '-' + cutoff); }
/** Old backend + a cutoff from the cutover on: saving would put the incentives back into gross. */
function _incBackendStale(cutoff) { return !_incInPayrollCut(cutoff) && _codeVersion !== null && _codeVersion < _INC_MIN_CODE_VERSION; }
const _TAX_FREE_BENEFITS = ['Performance Bonus', 'Perfect Attendance'];
const _OTHER_BENEFITS_CAP = 90000;
let _benefitsYtd = null;   // { "Employee": [{ period, amount }] } this year's tax-free-type bonuses; null = unknown

/* The year's bonus-type incentives from the ledger, for the ₱90,000 cap. Never rejects. */
async function _readBenefitsYtd(year) {
  if (typeof apiGetPayrollIncentives !== 'function') return null;
  try {
    const res = await apiGetPayrollIncentives({});
    if (!res || res.success === false || !Array.isArray(res.data)) return null;
    const out = {};
    res.data.forEach(r => {
      if (String((r || {}).status || 'Active') === 'Voided') return;
      if (_TAX_FREE_BENEFITS.indexOf(String(r.category || '').trim()) < 0) return;
      const p = String(r.period || '');
      if (p.slice(0, 4) !== String(year)) return;
      (out[r.employee] = out[r.employee] || []).push({ period: p, amount: parseFloat(r.amount) || 0 });
    });
    return out;
  } catch (e) { return null; }
}

/* This cutoff's bonus-type incentives, split into the part still under the year's ₱90,000 (tax-free)
   and the part over it (taxed). `before` = the same kind of bonus in this year's EARLIER cutoffs. */
function _taxFreeBenefits(empName, cutoff) {
  if (!_incInPayrollCut(cutoff)) return { now: 0, free: 0, taxed: 0, known: true };   // A417 — not in gross at all
  const now = Math.round(_incentiveItemsFor(empName, cutoff)
    .filter(it => _TAX_FREE_BENEFITS.indexOf(it.category) >= 0)
    .reduce((s, it) => s + it.amount, 0) * 100) / 100;
  if (!now) return { now: 0, free: 0, taxed: 0, known: !!_benefitsYtd };
  if (!_benefitsYtd) return { now, free: 0, taxed: now, known: false };
  const period = _currentYear + '-' + _currentMonth + '-' + cutoff;
  const before = (_benefitsYtd[empName] || []).filter(x => x.period < period).reduce((s, x) => s + x.amount, 0);
  const free = Math.round(Math.min(now, Math.max(0, _OTHER_BENEFITS_CAP - before)) * 100) / 100;
  return { now, free, taxed: Math.round((now - free) * 100) / 100, known: true, before };
}

/* A260 — a fixed-salary employee is paid a set amount per cutoff whatever their hours, and takes no
   statutory contribution. Anything that is not exactly 'Fixed' is hourly, so a blank pay type on
   every row written before this feature keeps its original behaviour with no migration. */
function _isFixedPay(emp) { return String((emp || {}).payType || '') === 'Fixed'; }
function _fixedAmount(emp) { return parseFloat((emp || {}).fixedAmount) || 0; }

/** The calendar for a cutoff. One accessor so nothing has to remember which map is which. */
function _holidayMap(cutoff) { return cutoff === 'A' ? _holidaysA : _holidaysB; }

/** What kind of day this is: 'Regular Holiday', 'Special Non-Working', or '' for an ordinary day.
 *  A259 — legacy Payroll Hours rows carry dayType 'Holiday' from before the calendar existed; they
 *  keep their original x2 meaning, so no stored row changes value under this feature. */
function _dayTypeFor(cutoff, dateStr, entry) {
  const cal = _holidayMap(cutoff)[dateStr];
  if (cal === _HOL_REG || cal === _HOL_SPE) return cal;
  const legacy = String((entry || {}).dayType || '');
  if (legacy === 'Holiday' || legacy === _HOL_REG) return _HOL_REG;
  if (legacy === _HOL_SPE) return _HOL_SPE;
  return '';
}

// ── Init ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  const session = requireDirector();
  if (!session) return;

  renderNavbar('director-payroll');

  // Restore last used period from localStorage, fall back to current month
  const asked = /[?&]cutoff=(\d{4})-(\d{2})-([AB])(?:&|$)/.exec((typeof location === 'object' && location && location.search) || '');   // A444 — the home's payroll line opens the cutoff it names
  if (asked) { _payCut = asked[3]; _payCutBy = parseInt(asked[1]) + '-' + asked[2]; }
  const saved = asked ? { year: asked[1], month: asked[2] } : _loadSavedPeriod();
  const now   = new Date();
  document.getElementById('payMonth').value = saved ? saved.month : String(now.getMonth() + 1).padStart(2, '0');
  document.getElementById('payYear').value  = saved ? saved.year  : now.getFullYear();

  // A285 — the spotlight's "Total payroll cost" adds the employer share the director types here.
  ['employerShareA', 'employerShareB'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', _updateKpis);
  });

  await loadEmployees();
  await loadPeriod();  // auto-load on every page open
});

// ── Tab switching ─────────────────────────────────────────────
const _TAB_MAP = { ee: 'EE', hours: 'Hours', pay: 'Pay', thirteenth: 'Thirteenth', deductions: 'Deductions', changes: 'Changes', trends: 'Trends' };
const _PANELS = ['EE', 'HoursA', 'PayA', 'HoursB', 'PayB', 'Thirteenth', 'Deductions', 'Changes', 'Trends'];
/* A444 — one switch says which cutoff the page is on: Hours and Pay show that one, and so do the figures on top. Until it
   is pressed the page picks: the 1st cutoff until it is approved (or its 2nd half has not begun), then the 2nd. */
let _payTab = 'ee', _payCut = null, _payCutBy = '';   // _payCutBy: the month the pick was made for, so another month picks again
// A285 — the payslip download glyph, as an icon rather than a "⬇" that fell back to whatever font had it.
/* A423 — the incentive slip's download: a ribbon, so it never reads as a second payslip button */
const _ICO_INC = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/></svg>';
const _ICO_DL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/></svg>';
// A312 — release to the employee's dashboard (a paper plane, same stroke as the download glyph).
const _ICO_SEND = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg>';

function switchPayTab(tab) {
  const m = /^(hours|pay)([AB])$/.exec(tab);   // 'payA' still names one cutoff's grid
  if (m) { tab = m[1]; _payCut = m[2]; _payCutBy = _currentYear + '-' + _currentMonth; }
  _payTab = tab;
  _PANELS.forEach(k => document.getElementById('panel' + k).classList.remove('active'));
  Object.keys(_TAB_MAP).forEach(t => {
    const b = document.getElementById('tab' + _TAB_MAP[t]);
    b.classList.remove('active');
    if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', t === tab ? 'true' : 'false');
  });
  const cut = _payCutNow();
  document.getElementById('panel' + _TAB_MAP[tab] + (tab === 'hours' || tab === 'pay' ? cut : '')).classList.add('active');
  document.getElementById('tab'   + _TAB_MAP[tab]).classList.add('active');
  _payCutShow(cut);

  if (tab === 'trends' && typeof dhPulse === 'object' && dhPulse && typeof dhPulse.show === 'function') dhPulse.show();   // the chart draws when its tab is on the screen
  if (tab === 'thirteenth') {
    _initThirteenthYearSelector();
    load13thMonth();
  }
  if (tab === 'deductions') loadSalaryDeductions();   // A275 — loaded on demand, like the 13th month
}
function switchPayCutoff(cutoff) {
  _payCut = cutoff === 'A' ? 'A' : 'B';
  _payCutBy = _currentYear + '-' + _currentMonth;
  switchPayTab(_payTab);
  _updateKpis();
}
/** The cutoff to open a month on: the one still to be paid. */
function _payCutGuess() {
  const open = typeof dtrPeriodOf === 'function' ? _openCutoff() : '';
  return _cutoffStateA === 'open' || open === _currentYear + '-' + _currentMonth + '-A' ? 'A' : 'B';
}
function _payCutNow() { return _payCut || _payCutGuess(); }
function _payCutShow(cut) {
  ['A', 'B'].forEach(c => {
    const b = document.getElementById('cut' + c);
    if (b && typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', c === cut ? 'true' : 'false');
  });
  const el = document.getElementById('cutState'), st = _cutoffWait[cut] ? 'waiting' : cut === 'A' ? _cutoffStateA : _cutoffStateB;
  if (!el) return;
  el.textContent = st === 'approved' ? 'Approved' : st === 'waiting' ? 'Waiting for approval' : st === 'open' ? 'Not approved yet' : '';
  el.className = st === 'approved' ? 'ok' : st === 'waiting' ? 'wait' : '';
}

// ── Period Load ───────────────────────────────────────────────
function _loadSavedPeriod() {
  try { return JSON.parse(localStorage.getItem('payroll_period')); } catch(e) { return null; }
}

async function loadPeriod() {
  const month = document.getElementById('payMonth').value;
  const year  = parseInt(document.getElementById('payYear').value) || 0;
  if (!year || !month) return;

  _currentYear  = year;
  _currentMonth = month;

  // Remember this period for next page load
  localStorage.setItem('payroll_period', JSON.stringify({ year, month }));

  const monthName = document.getElementById('payMonth').options[
    document.getElementById('payMonth').selectedIndex
  ].text;
  document.getElementById('periodLabel').textContent = monthName + ' ' + year;

  // Update titles to reflect actual cutoff date ranges
  const prevMonthDate = new Date(year, parseInt(month) - 1, 0); // last day of prev month
  const prevMonthName = prevMonthDate.toLocaleString('default', { month: 'short' });
  const curMonthName  = new Date(year, parseInt(month) - 1, 1).toLocaleString('default', { month: 'short' });
  document.getElementById('hoursATitle').textContent =
    `1st Cutoff Timesheet — ${prevMonthName} 26 – ${curMonthName} 10`;
  document.getElementById('hoursBTitle').textContent =
    `2nd Cutoff Timesheet — ${curMonthName} 11 – ${curMonthName} 25`;
  [['cutADates', `${prevMonthName} 26 to ${curMonthName} 10`], ['cutBDates', `${curMonthName} 11 to 25`]].forEach(([id, t]) => {
    const el = document.getElementById(id); if (el) el.textContent = t;   // A444 — on the switch itself
  });
  if (_payCutBy !== year + '-' + month) _payCut = null;   // another month: pick its cutoff again

  const periodA = year + '-' + month + '-A';
  const periodB = year + '-' + month + '-B';

  // Load hours and register for both cutoffs. A transient backend failure must render an
  // inline error, not abort as an unhandled rejection leaving the grids stuck on the intro text.
  let hA, hB, rA, rB, iA, iB, xA, xB;
  /* A409 — whether each cutoff is approved decides whether its withholding tax is worked out. Started
     here so it runs alongside the reads below, but kept OUT of their Promise.all: the older suites pin
     that literal, and this read never fails the load (it answers 'unknown' instead). */
  _cutoffWait = { A: false, B: false };
  _cutoffStateA = null; _cutoffStateB = null;   // the last period's answer is not this one's
  const statesP = _readCutoffStates(periodA, periodB);
  const ytdP = _readBenefitsYtd(year);           // A411 — this year's bonuses, for the ₱90,000 cap
  const verP = _readCodeVersion();               // A417 — is the backend new enough to keep incentives out of gross
  try {
    /* A229 — the two incentive reads join THIS Promise.all rather than awaiting after it. Six
       round trips to Apps Script in parallel is already slow; two more in sequence would be felt. */
    [hA, hB, rA, rB, iA, iB, xA, xB] = await Promise.all([
      apiGetPayrollHours(periodA),
      apiGetPayrollHours(periodB),
      apiGetPayrollRegister(periodA),
      apiGetPayrollRegister(periodB),
      apiGetPayrollIncentives({ period: periodA }),
      apiGetPayrollIncentives({ period: periodB }),
      /* A259 — the holiday calendars ride the same Promise.all for the reason A229 gives about the
         incentive reads: these round trips are slow, and two more in sequence would be felt. A
         backend that does not know the action yet resolves to no holidays, which is the old
         behaviour exactly. */
      apiGetPayrollHolidays(periodA).catch(() => ({ data: [] })),
      apiGetPayrollHolidays(periodB).catch(() => ({ data: [] }))
    ]);
  } catch (e) {
    ['hoursAGrid', 'payAGrid', 'hoursBGrid', 'payBGrid'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<p class="dh-error">Could not load payroll data: ${esc(e.message)} — click Load again to retry.</p>`;
    });
    return;
  }

  // Build lookup maps
  _hoursA = {};
  (hA.data || []).forEach(r => { _hoursA[r.employee + '|' + r.date] = r; });

  _hoursB = {};
  (hB.data || []).forEach(r => { _hoursB[r.employee + '|' + r.date] = r; });

  _applyRegisterResponse('A', rA);
  _applyRegisterResponse('B', rB);

  _holidaysA = {};
  (((xA && xA.data) || [])).forEach(r => { if (r && r.date && r.type) _holidaysA[r.date] = r.type; });
  _holidaysB = {};
  (((xB && xB.data) || [])).forEach(r => { if (r && r.date && r.type) _holidaysB[r.date] = r.type; });

  _applyIncentives('A', (iA && iA.data) || []);
  _applyIncentives('B', (iB && iB.data) || []);

  _benefitsYtd = await ytdP;                   // A411
  _codeVersion = await verP;                   // A417
  const states = await statesP;                // A409 — before the pay grids draw their WTax
  _cutoffStateA = states.A;
  _cutoffStateB = states.B;

  renderHoursGrid('A');
  renderHoursGrid('B');
  renderPayGrid('A');
  renderPayGrid('B');
  const wait = (p, st) => st === 'open' && (states.rows || []).some(r => String((r || {}).period || '') === p && String((r || {}).status || '') === 'For Approval');
  _cutoffWait = { A: wait(periodA, states.A), B: wait(periodB, states.B) };
  switchPayTab(_payTab);                                   // A444 — the cutoff this month opens on, now that the approvals are known
  _updateKpis();
  _prefillEmployerShare(periodA, periodB, states.rows);   // A288 — fire-and-forget; never delays the grids
  _readDtrs(periodA, periodB);                             // A422 — fire-and-forget too; tags the hours grids when it lands
}

/* A422 — the filed DTRs of both cutoffs, read after the grids draw (never inside the pinned Promise.all above). */
async function _readDtrs(periodA, periodB) {
  _dtrByCut = { A: null, B: null };
  if (typeof apiGetDtrs !== 'function') return;
  const map = r => {
    if (!r || !r.success || r.off) return null;
    const m = {};
    (r.data || []).filter(d => d.status === 'Filed').forEach(d => {
      const h = {}; (d.days || []).forEach(x => { h[x.date] = parseFloat(x.hours) || 0; });
      m[d.employee] = { dtrNo: d.dtrNo, hours: h };
    });
    return m;
  };
  const [a, b] = await Promise.all([apiGetDtrs(periodA).catch(() => null), apiGetDtrs(periodB).catch(() => null)]);
  _dtrByCut = { A: map(a), B: map(b) };
  _dtrDecorate('A');
  _dtrDecorate('B');
}
/** A422 — on the hours grid: a DTR tag on each employee whose record is filed, a dot on any day that differs from it. */
function _dtrDecorate(cutoff) {
  const m = _dtrByCut[cutoff], table = document.getElementById('hoursTable' + cutoff);
  if (!m || !table) return;
  table.querySelectorAll('tr[data-emp]').forEach(tr => {
    const rec = m[tr.getAttribute('data-emp')];
    const first = tr.querySelector('td.sticky');
    const old = first && first.querySelector('.dh-dtr-tag');
    if (old) old.remove();
    tr.querySelectorAll('td.dh-dtr-diff').forEach(td => { td.classList.remove('dh-dtr-diff'); td.removeAttribute('title'); });
    if (!rec || !first) return;
    first.insertAdjacentHTML('beforeend', `<span class="dh-dtr-tag" title="Daily time record ${esc(rec.dtrNo)} is filed — these hours came from it">DTR</span>`);
    tr.querySelectorAll('input.dh-hrs').forEach(inp => {
      const want = rec.hours[inp.dataset.date] || 0, got = parseFloat(inp.value) || 0;
      if (Math.abs(want - got) > 0.005) { const td = inp.closest('td'); td.classList.add('dh-dtr-diff'); td.title = 'The DTR says ' + want; }
    });
  });
}

/* A417 — the Code.gs version, the way payroll-books.js reads it. Never rejects; null = unknown, which is
   treated as new enough (an unreadable version must not freeze payroll). */
async function _readCodeVersion() {
  if (typeof fetchFromAPI !== 'function') return null;
  try {
    const v = await fetchFromAPI({ action: 'getCodeVersion' }, { noCache: true });
    const n = Number(v && (v.version !== undefined ? v.version : v.data));
    return isFinite(n) && n > 0 ? n : null;
  } catch (e) { return null; }
}

/* A409 — each cutoff's state from the payroll-approvals ledger, by the server's own rule
   (_sdPeriodApproved): approved when any submission of that period says 'Approved'. A missing action
   or a failed read is 'unknown', never 'open': guessing open would put a worked-out tax on a cutoff
   that may already have been paid. Never rejects. */
async function _readCutoffStates(pA, pB) {
  const unknown = { A: 'unknown', B: 'unknown', rows: null };
  if (typeof apiGetPayrollApprovals !== 'function') return unknown;
  try {
    const res = await apiGetPayrollApprovals();
    if (!res || res.success === false || !Array.isArray(res.data)) return unknown;
    const approved = (p) => res.data.some(r => String((r || {}).period || '') === p && String((r || {}).status || '') === 'Approved');
    return { A: approved(pA) ? 'approved' : 'open', B: approved(pB) ? 'approved' : 'open', rows: res.data };
  } catch (e) { return unknown; }
}

/* A288 — the employer share was only ever read from the two inputs and never persisted, so the
   rail's "employer share" read ₱0.00 on every load. The payroll-approvals ledger stores the share
   with every submitted cutoff: when an input is empty, carry the latest submitted figure for that
   period (else the newest submission overall). The director's own figure always wins — a filled
   input is never overwritten. Outside loadPeriod's Promise.all on purpose: the older suites stub
   the payroll reads by name and pin that literal, and this must be free to fail quietly. */
async function _prefillEmployerShare(pA, pB, given) {
  let rows = Array.isArray(given) ? given : [];   // A409 — loadPeriod already read the ledger once
  if (!Array.isArray(given)) {
    if (typeof apiGetPayrollApprovals !== 'function') return;
    try { rows = ((await apiGetPayrollApprovals()) || {}).data || []; } catch (e) { return; }
  }
  if (!Array.isArray(rows) || !rows.length) return;
  const newestFirst = (list) => list.slice().sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
  const newest = newestFirst(rows)[0];
  let touched = false;
  [['A', pA], ['B', pB]].forEach(([c, p]) => {
    const el = document.getElementById('employerShare' + c);
    if (!el || String(el.value || '').trim() !== '') return;
    const src = newestFirst(rows.filter(r => r.period === p))[0] || newest;
    const v = src && src.totals && Number(src.totals.employerShare);
    if (!v || isNaN(v)) return;
    el.value = v.toFixed(2);
    if (el.classList) el.classList.add('dh-prefilled');
    el.title = 'Carried from ' + (src.cutoffLabel || '') + ' ' + (src.period || '');
    touched = true;
  });
  if (touched) _updateKpis();
}

/* ── A440: the salary of a cutoff ────────────────────────────────────────────────────────────────
   A change starts with a cutoff. The employee row holds the newest salary; rateSteps (Code.gs) says what it was in the
   cutoffs before. Everything that works out pay asks _empAt first, so an open cutoff keeps the old rate when the change
   starts with the next one, and an older cutoff opened again shows what was paid. */
let _cutoffRates = false;
function _empAt(emp, cutoff) {
  const st = emp && emp.rateSteps;
  if (!st) return emp;
  const period = _currentYear + '-' + _currentMonth + '-' + cutoff;
  let out = emp;
  Object.keys(st).forEach(k => {
    const v = st[k].filter(s => s.from <= period).pop().value;
    if (v === emp[k]) return;
    if (out === emp) out = Object.assign({}, emp, { rateSteps: null, rateOld: true });
    out[k] = v;
  });
  if (out !== emp) out.hourlyRate = out.dailyRate / 8;
  return out;
}
function _openCutoff() { return dtrPeriodOf(_eeToday()); }
function _nextCutoff() { const t = dtrParts(dtrPeriodRange(_openCutoff()).to); return dtrPeriodOf(dtrYmd(t.y, t.m, t.d + 1)); }
/** Under a rate in the employee list: when it starts, while the cutoff before it is still open. */
function _rateStartsHtml(e, key) {
  const st = ((e.rateSteps || {})[key] || []).filter(s => s.from).pop();
  if (!st || typeof dtrPeriodOf !== 'function' || st.from <= _openCutoff()) return '';
  return `<div class="dh-dim sm">from the ${esc(snCutoffShort(st.from))} cutoff</div>`;
}

// ── EE: Load ──────────────────────────────────────────────────
async function loadEmployees() {
  try {
    const res = await apiGetPayrollEmployees();
    _employees = (res.data || []).filter(e => e.status !== 'Inactive');
    _cutoffRates = !!res.cutoffRates;                               // A440 — Code.gs 15 or later
    renderEETable();
    if (typeof loadSalaryNotices === 'function') loadSalaryNotices();
    if (typeof loadRateChanges === 'function') loadRateChanges();   // A198 — refresh the recent-changes panel
    if (typeof loadRecentIncentives === 'function') loadRecentIncentives();  // A229
    // Re-render grids in case period was already loaded (they need employee list)
    if (_currentYear && _currentMonth) {
      renderHoursGrid('A');
      renderHoursGrid('B');
      renderPayGrid('A');
      renderPayGrid('B');
    }
  } catch (err) {
    document.getElementById('eeBody').innerHTML =
      `<tr><td colspan="14" class="dh-error">Error: ${esc(err.message)}</td></tr>`;
  }
}

function renderEETable() {
  const tbody = document.getElementById('eeBody');
  if (!_employees.length) {
    tbody.innerHTML = '<tr><td colspan="14" class="dh-empty">No employees. Add one above.</td></tr>';
    _updateKpis();                                   // A285 — the Active count is data, not a scraped column
    return;
  }
  tbody.innerHTML = _employees.map((e, i) => `
    <tr${_isFixedPay(e) ? ' class="fixed"' : ''}>
      <td>${i + 1}</td>
      <td>${esc(e.lastName)}</td>
      <td>${esc(e.firstName)}</td>
      <td>${_isFixedPay(e)
            ? `<span class="dh-badge s-fixed" title="Fixed salary per cutoff — no Pag-IBIG, SSS or PhilHealth, and holiday pay does not apply">FIXED ${peso(e.fixedAmount)}</span>${_rateStartsHtml(e, 'fixedAmount')}`
            : '<span class="dh-dim">Hourly</span>'}</td>
      <td class="num">${_isFixedPay(e) ? '—' : peso(e.dailyRate) + _rateStartsHtml(e, 'dailyRate')}</td>
      <td class="num">${_isFixedPay(e) ? '—' : peso(e.hourlyRate)}</td>
      <td class="num">${peso(e.otherIncome)}</td>
      <td class="num">${_isFixedPay(e) ? '—' : peso(e.hdmfAmount || 200)}</td>
      <td class="num">${_isFixedPay(e) ? '—' : peso(e.sssAmount || 600)}</td>
      <td class="num">${_isFixedPay(e) ? '—' : peso(e.philhealthAmount || 200)}</td>
      <td>${esc(e.dateHired || '—')}</td>
      <td>${esc(e.username || '—')}</td>
      <td>${esc(e.status)}</td>
      <td class="ee-act">
        <button class="btn-sm" onclick="openEEModal(${i})">Edit</button>
        <button class="btn-sm" onclick="openRateHistory(${i})" title="Salary change history">Salary</button>
        <button class="btn-sm" onclick="openIncentiveHistory(${i})" title="Every incentive ever given">Incentives</button>
        <button class="btn-sm danger" onclick="deleteEE(${e.id})">Del</button>
      </td>
    </tr>
  `).join('');
  _updateKpis();                                     // A285
}

// ── EE Modal ──────────────────────────────────────────────────
// A198 — the stored pay values when the modal opened, so we can tell whether the director actually
// changed the rate (and only then ask for an effective date + reason).
let _eeOrig = { dailyRate: null, otherIncome: null, hdmf: null, sss: null, phic: null };
let _eeExpectName = '';   // A325 — "Last, First" of the employee the modal opened, sent so a stale row cannot be overwritten

function _eeToday() { return (typeof flowToday === 'function') ? flowToday() : hxToday(); }
// The logged-in director's name for the audit stamp — `session` is scoped to the init handler.
function _eeActor() { try { return (JSON.parse(localStorage.getItem('session') || '{}').name) || ''; } catch (e) { return ''; } }

/* Reveal the effective-date/reason block only when a PAY field differs from what was stored. Adding a
   new employee (no original) never shows it — the starting rate is an initial record, not a change. */
/* A260 — a fixed employee's Daily Rate is not used for pay, so showing both boxes with equal weight
   invites someone to keep them in step and wonder which one counts. Only the one that decides the
   pay is shown; the other keeps its stored value untouched. */
function _eeSyncPayType() {
  const fixed = document.getElementById('eePayType').value === 'Fixed';
  const fr = document.getElementById('eeFixedRow'), dr = document.getElementById('eeDailyRow');
  if (fr) fr.style.display = fixed ? '' : 'none';
  if (dr) dr.style.display = fixed ? 'none' : '';
  _eeCheckPayChange();
}

function _eeCheckPayChange() {
  const block = document.getElementById('eePayChange');
  if (!block) return;
  if (_eeOrig.dailyRate === null) { block.style.display = 'none'; return; }
  const dr = parseFloat(document.getElementById('eeDailyRate').value) || 0;
  const oi = parseFloat(document.getElementById('eeOtherIncome').value) || 0;
  const hd = parseFloat(document.getElementById('eeHdmf').value) || 0;
  const fx = parseFloat((document.getElementById('eeFixedAmount') || {}).value) || 0;   // A260
  const ss = parseFloat((document.getElementById('eeSss') || {}).value) || 0;           // A309
  const ph = parseFloat((document.getElementById('eePhilhealth') || {}).value) || 0;    // A309
  const changed = dr !== _eeOrig.dailyRate || oi !== _eeOrig.otherIncome || hd !== _eeOrig.hdmf
                  || ss !== (_eeOrig.sss || 0) || ph !== (_eeOrig.phic || 0)
                  || (_eeOrig.fixed !== null && _eeOrig.fixed !== undefined && fx !== _eeOrig.fixed);
  block.style.display = changed ? '' : 'none';
  if (changed) {
    const parts = [];
    if (dr !== _eeOrig.dailyRate) parts.push(`daily rate ${peso(_eeOrig.dailyRate)} → ${peso(dr)}`);
    if (oi !== _eeOrig.otherIncome) parts.push(`other income ${peso(_eeOrig.otherIncome)} → ${peso(oi)}`);
    if (hd !== _eeOrig.hdmf) parts.push(`HDMF ${peso(_eeOrig.hdmf)} → ${peso(hd)}`);
    if (ss !== (_eeOrig.sss || 0)) parts.push(`SSS ${peso(_eeOrig.sss)} → ${peso(ss)}`);            // A309
    if (ph !== (_eeOrig.phic || 0)) parts.push(`PhilHealth ${peso(_eeOrig.phic)} → ${peso(ph)}`);   // A309
    if (_eeOrig.fixed !== null && _eeOrig.fixed !== undefined && fx !== _eeOrig.fixed) {
      parts.push(`fixed salary ${peso(_eeOrig.fixed)} → ${peso(fx)}`);          // A260
    }
    document.getElementById('eePayChangeMsg').textContent = 'Pay change (' + parts.join(', ') + ') — recorded in the salary history';
  }
}

/* A440 — the two cutoffs the change can start with, by name and by date, and what each choice does. */
function _eeCutoffs() {
  const box = document.getElementById('eeStart');
  if (!box) return;
  box.style.display = _cutoffRates ? '' : 'none';
  if (!_cutoffRates) return;
  [['eeCutoffThis', _openCutoff()], ['eeCutoffNext', _nextCutoff()]].forEach(([id, p]) => {
    const el = document.getElementById(id);
    el.value = p; el.checked = false; el.onchange = _eeCutoffHelp;
    document.getElementById(id + 'L').textContent = snCutoffShort(p);
  });
  _eeCutoffHelp();
}
function _eeCutoff() {
  const t = document.getElementById('eeCutoffThis'), n = document.getElementById('eeCutoffNext');
  return t && t.checked ? t.value : n && n.checked ? n.value : '';
}
function _eeCutoffHelp() {
  const c = _eeCutoff(), h = document.getElementById('eeCutoffHelp');
  if (h) h.textContent = !c ? 'Choose one. The cutoffs before it stay at the old pay.'
    : c === _openCutoff() ? 'The payroll of ' + snCutoffShort(c) + ' is paid at the new pay.'
    : 'The payroll of ' + snCutoffShort(_openCutoff()) + ' stays at the old pay. The new pay starts ' + snCutoffShort(c) + '.';
}

function openEEModal(idx) {
  const overlay = document.getElementById('eeOverlay');
  _eeCutoffs();
  document.getElementById('eeReason').value = '';
  if (idx === null) {
    _eeOrig = { dailyRate: null, otherIncome: null, hdmf: null, fixed: null, sss: null, phic: null };   // a new employee has no prior pay
    _eeExpectName = '';
    document.getElementById('eeModalTitle').textContent = 'Add Employee';
    document.getElementById('eeEditId').value     = '';
    document.getElementById('eeLastName').value   = '';
    document.getElementById('eeFirstName').value  = '';
    document.getElementById('eeDailyRate').value  = '';
    document.getElementById('eeOtherIncome').value = '';
    document.getElementById('eeHdmf').value       = '';
    document.getElementById('eeSss').value        = '';            // A309
    document.getElementById('eePhilhealth').value = '';            // A309
    document.getElementById('eeDateHired').value  = '';            // A309
    document.getElementById('eeStatus').value     = 'Active';
    _eeFillUsername('', '');                                        // A312
    if (document.getElementById('eeTin')) document.getElementById('eeTin').value = '';   // A321
    document.getElementById('eePayType').value    = 'Hourly';        // A260
    document.getElementById('eeFixedAmount').value = '';
  } else {
    const e = _employees[idx];
    _eeExpectName = e.lastName + ', ' + e.firstName;
    _eeOrig = { dailyRate: e.dailyRate || 0, otherIncome: e.otherIncome || 0, hdmf: e.hdmfAmount || 0,
                fixed: e.fixedAmount || 0,                            // A260
                sss: e.sssAmount || 0, phic: e.philhealthAmount || 0 };   // A309
    document.getElementById('eeModalTitle').textContent = 'Edit Employee';
    document.getElementById('eeEditId').value     = e.id;
    document.getElementById('eeLastName').value   = e.lastName;
    document.getElementById('eeFirstName').value  = e.firstName;
    document.getElementById('eeDailyRate').value  = e.dailyRate;
    document.getElementById('eeOtherIncome').value = e.otherIncome;
    document.getElementById('eeHdmf').value       = e.hdmfAmount;
    document.getElementById('eeSss').value        = e.sssAmount || '';          // A309
    document.getElementById('eePhilhealth').value = e.philhealthAmount || '';   // A309
    document.getElementById('eeDateHired').value  = e.dateHired || '';          // A309
    document.getElementById('eeStatus').value     = e.status;
    _eeFillUsername(e.username || '', e.lastName + ', ' + e.firstName);        // A312
    if (document.getElementById('eeTin')) document.getElementById('eeTin').value = e.tin || '';   // A321
    document.getElementById('eePayType').value    = _isFixedPay(e) ? 'Fixed' : 'Hourly';   // A260
    document.getElementById('eeFixedAmount').value = e.fixedAmount || '';
  }
  _eeSyncPayType();                                                   // A260
  _eeCheckPayChange();
  ['eeDailyRate', 'eeOtherIncome', 'eeHdmf', 'eeFixedAmount', 'eeSss', 'eePhilhealth'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.oninput = _eeCheckPayChange;
  });
  overlay.classList.add('open');
}

/* A312 — the login account that sees this employee's released payslip. Pre-selected from the name
   the same way the salary-deduction form does, and never silently: the hint says it was guessed. */
async function _eeFillUsername(selected, empName) {
  const sel = document.getElementById('eeUsername');
  const hint = document.getElementById('eeUserHint');
  if (!sel) return;
  sel.innerHTML = `<option value="${esc(selected || '')}">${esc(selected || '— loading the roster —')}</option>`;
  let users = [];
  try { const res = await apiGetUsers(); users = (res && res.data) || res.users || []; } catch (e) { users = []; }
  if (!users.length) { if (hint) hint.textContent = 'Could not load the login roster; the stored account is kept.'; return; }
  sel.innerHTML = '<option value="">— not linked (no payslip on a dashboard) —</option>' +
    users.map(u => {
      const un = u.username || '';
      return `<option value="${esc(un)}"${un === selected ? ' selected' : ''}>${esc(u.fullName || u.name || un)} (${esc(un)})</option>`;
    }).join('');
  if (selected) { if (hint) hint.textContent = ''; return; }
  const hit = empName ? users.filter(u => _nameKey(u.fullName || u.name) === _nameKey(empName))[0] : null;
  if (hit) { sel.value = hit.username; if (hint) hint.textContent = 'Suggested from the name — check it is the right account.'; }
  else if (hint) hint.textContent = empName ? 'No login matches that name. Pick the account deliberately.' : '';
}

/* A321 — the TIN as BIR writes it (123-456-789 or 123-456-789-00000), whatever separators were typed.
   '' when blank, null when it is not a TIN, undefined when the page has no TIN field. */
function _eeTin() {
  const el = document.getElementById('eeTin');
  if (!el) return undefined;
  const raw = String(el.value || '').trim();
  if (!raw) return '';
  const d = raw.replace(/[\s-]/g, '');
  if (!/^\d{9}(\d{3,5})?$/.test(d)) return null;
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].concat(d.length > 9 ? [d.slice(9)] : []).join('-');
}

function closeEEModal() {
  document.getElementById('eeOverlay').classList.remove('open');
}

async function saveEE() {
  const data = {
    id:          document.getElementById('eeEditId').value,
    expectName:  _eeExpectName,                                       // A325
    lastName:    document.getElementById('eeLastName').value.trim(),
    firstName:   document.getElementById('eeFirstName').value.trim(),
    dailyRate:   document.getElementById('eeDailyRate').value,
    otherIncome: document.getElementById('eeOtherIncome').value,
    hdmfAmount:  document.getElementById('eeHdmf').value,
    sssAmount:        document.getElementById('eeSss').value,          // A309
    philhealthAmount: document.getElementById('eePhilhealth').value,   // A309
    dateHired:        document.getElementById('eeDateHired').value,    // A309
    username:         (document.getElementById('eeUsername') || {}).value || '',   // A312
    tin:              _eeTin(),                                           // A321 — null when malformed (refused below)
    status:      document.getElementById('eeStatus').value,
    payType:     document.getElementById('eePayType').value,             // A260
    fixedAmount: document.getElementById('eeFixedAmount').value,
    // A198 — passed through so the backend stamps the history row; ignored when nothing pay-related changed.
    // A440 — the cutoff it starts with; Code.gs writes that cutoff's first day as the effective date
    effectiveDate: _eeToday(),
    effectiveCutoff: _eeCutoff(),
    reason:        document.getElementById('eeReason').value.trim(),
    actorName:     _eeActor()   // `session` is scoped to init; read the actor from localStorage instead
  };
  if (!data.lastName || !data.firstName) { alert('Last name and first name are required.'); return; }
  if (data.tin === null) { alert('A TIN is 9 digits, with a 3- to 5-digit branch code if there is one (123-456-789-00000).'); return; }
  if (data.tin === undefined) delete data.tin;                        // no field on the page: Code.gs keeps the stored TIN
  const paid = document.getElementById('eePayChange').style.display !== 'none';
  if (_cutoffRates && paid && !data.effectiveCutoff) {                // A440 — it decides what the open cutoff pays
    alert('Choose when the new pay starts: this cutoff or the next one.');
    document.getElementById('eeCutoffThis').focus(); return;
  }
  const res = await apiSavePayrollEmployee(data);
  if (!res.success) { alert('Error: ' + res.message); return; }
  closeEEModal();
  await loadEmployees();
  if (res.salaryChange && typeof snOpenNew === 'function') snOpenNew(res.salaryChange);   // A440 — the notice, already filled
  if (typeof loadRateChanges === 'function') loadRateChanges();
  if (typeof loadRecentIncentives === 'function') loadRecentIncentives();   // A229
}

// ── A198: salary-change history ───────────────────────────────
function closeRateHistory() { document.getElementById('rhOverlay').classList.remove('open'); }

function _rhRowsHtml(rows) {
  if (!rows.length) return '<div class="dh-empty">No changes recorded yet.</div>';
  return `<table class="pay-table compact"><thead>
    <tr><th>Effective</th><th>Field</th><th class="num">Old</th><th class="num">New</th><th class="num">Change</th><th>Reason</th><th>By</th><th>Recorded</th><th></th></tr></thead><tbody>
    ${rows.map(h => {
      const chg = h.change === '' ? '—' : (h.change >= 0 ? '+' : '') + peso(h.change);
      const chgCls = h.change === '' ? '' : (h.change >= 0 ? ' dh-pos' : ' dh-neg');
      return `<tr>
        <td>${_rhWhen(h)}</td>
        <td>${esc(h.field || 'Daily Rate')}</td>
        <td class="num">${h.oldValue === '' ? '—' : _rhVal(h, h.oldValue)}</td>
        <td class="num">${_rhVal(h, h.newValue)}</td>
        <td class="num${chgCls}">${chg}</td>
        <td>${esc(h.reason || '')}</td>
        <td>${esc(h.changedBy || '')}</td>
        <td class="dh-dim">${esc(String(h.recordedAt || '').slice(0, 10))}</td>
        <td>${_rhNoticeBtn(h, rows)}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

/* ── A440: the Salary Adjustment Notice, from any recorded change of salary ────────────────────── */
let _snRowsSeen = [], _snNotices = null;
function _rhVal(h, v) { return h.field === 'Pay Type' ? esc(v) : peso(v); }
function _rhWhen(h) { return h.effectiveCutoff ? esc(snCutoffShort(h.effectiveCutoff)) + ' <span class="dh-dim sm">cutoff</span>' : esc(h.effectiveDate || '—'); }
/** What the notice would say about one history row; null when the salary itself did not change. */
function _rhChange(h, rows) {
  if (h.oldValue === '' || (h.field !== 'Daily Rate' && h.field !== 'Fixed Amount')) return null;
  const near = f => rows.filter(x => x.employee === h.employee && x.field === f && Math.abs(new Date(x.recordedAt) - new Date(h.recordedAt)) <= (h.effectiveCutoff ? 0 : 5000))[0];
  const type = near('Pay Type'), emp = _employees.find(e => e.lastName + ', ' + e.firstName === h.employee);
  if (!emp) return null;
  const now = type ? type.newValue : h.field === 'Fixed Amount' ? 'Fixed' : 'Hourly', was = type ? type.oldValue : now;
  if (type && h.field !== (now === 'Fixed' ? 'Fixed Amount' : 'Daily Rate')) return null;      // one button for the pair
  const old = was === now ? h : near(was === 'Fixed' ? 'Fixed Amount' : 'Daily Rate');
  return { employee: h.employee, key: h.recordedAt, cutoff: h.effectiveCutoff || dtrPeriodOf(h.effectiveDate || String(h.recordedAt).slice(0, 10)),
           prevAmount: old ? old.oldValue : was === 'Fixed' ? emp.fixedAmount : emp.dailyRate, prevUnit: was === 'Fixed' ? 'cutoff' : 'day',
           newAmount: h.newValue, newUnit: now === 'Fixed' ? 'cutoff' : 'day' };
}
function _rhNoticeBtn(h, rows) {
  if (!_cutoffRates || !_snNotices || typeof snOpenNew !== 'function') return '';
  const c = _rhChange(h, rows);
  if (!c || !(c.newAmount > 0)) return '';
  const n = _snNotices.filter(x => x.status !== 'Cancelled' && x.employee === c.employee && x.newAmount === c.newAmount && Math.abs(new Date(x.key) - new Date(c.key)) <= 5000)[0];
  const at = _snRowsSeen.push(n ? { notice: n } : { change: c }) - 1;
  return `<button type="button" class="btn-sm xs" onclick="openSalaryNotice(${at})">${n ? 'Open notice' : 'Make notice'}</button>`;
}
function openSalaryNotice(at) {
  const x = _snRowsSeen[at];
  if (!x) return;
  closeRateHistory();
  if (x.notice) snOpen(x.notice); else snOpenNew(x.change);
}
/** The panel: what is unfinished first, then the latest finished ones. */
async function loadSalaryNotices(fresh) {
  const box = document.getElementById('salaryNoticesBox');
  if (!box || typeof snLoad !== 'function') return;
  if (!_cutoffRates) { box.innerHTML = '<div class="dh-empty">Salary notices start when Code.gs 15 is pasted in Apps Script.</div>'; return; }
  try {
    const r = await snLoad(fresh);
    if (!r || !r.success) throw new Error((r && r.message) || 'The salary notices could not be read.');
    _snNotices = r.data || [];
    const end = n => n.status === 'Acknowledged' || n.status === 'Cancelled';
    const show = _snNotices.filter(n => !end(n)).concat(_snNotices.filter(end).slice(0, 4));
    box.innerHTML = snListHtml(show, { who: 'director', empty: 'No salary notices yet. Change a salary, or press Make notice beside a change above.' }) +
      (_snNotices.length > show.length ? '<p class="dh-note"><a href="salary-notices.html">All ' + _snNotices.length + ' salary notices</a></p>' : '');
    snWireList(box, no => _snNotices.filter(n => n.no === no)[0]);
    loadRateChanges();                                                // its Make notice / Open notice buttons
  } catch (e) { box.innerHTML = `<div class="dh-empty">${esc(e.message)}</div>`; }
}
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('hx:salary-notice', () => loadSalaryNotices(true));

async function openRateHistory(idx) {
  const e = _employees[idx];
  const name = e.lastName + ', ' + e.firstName;
  document.getElementById('rhTitle').textContent = 'Salary History — ' + name;
  document.getElementById('rhBody').innerHTML = '<div class="dh-empty">Loading…</div>';
  document.getElementById('rhOverlay').classList.add('open');
  try {
    const res = await apiGetPayrollRateHistory(name);
    document.getElementById('rhBody').innerHTML = _rhRowsHtml((res && res.data) || []);
  } catch (err) {
    document.getElementById('rhBody').innerHTML = `<div class="dh-error">${esc(err.message)}</div>`;
  }
}

/* ── A229: every incentive this employee has ever been given ────────────────────────────────────
   Mirrors the salary-history modal above deliberately — same overlay classes, same shape, so anyone
   who has used one already knows this one.

   VOIDED ROWS ARE SHOWN, struck through, not hidden. "Every incentive ever given" includes the ones
   that were given and then withdrawn; hiding them would make the ledger a summary rather than a
   record, and the withdrawal is exactly the thing somebody will later want to explain. */
let _ihEmpName = '';
function closeIncentiveHistory() { document.getElementById('ihOverlay').classList.remove('open'); }

function _ihRowsHtml(rows) {
  if (!rows.length) return '<div class="dh-empty">No incentives recorded for this employee yet.</div>';
  const live = rows.filter(r => String(r.status || 'Active') !== 'Voided');
  const total = live.reduce((t, r) => t + (parseFloat(r.amount) || 0), 0);
  return `<div class="dh-note" style="padding:10px 12px 0;">
      ${live.length} incentive${live.length === 1 ? '' : 's'} paid, ${peso(total)} in total${
      rows.length > live.length ? ` · ${rows.length - live.length} voided` : ''}
    </div>
    <table class="pay-table compact"><thead>
    <tr><th>Cutoff</th><th class="num">Amount</th><th>What for</th><th>Reason</th><th>Given by</th><th>Recorded</th><th></th></tr>
    </thead><tbody>
    ${rows.map(r => {
      const voided = String(r.status || 'Active') === 'Voided';
      return `<tr${voided ? ' class="dh-void"' : ''}>
        <td>${esc(r.period || '')}</td>
        <td class="num">${peso(r.amount)}</td>
        <td>${esc(r.category || '')}</td>
        <td>${esc(r.reason || '')}</td>
        <td>${esc(r.givenBy || '')}</td>
        <td class="dh-dim">${esc(String(r.recordedAt || '').slice(0, 10))}</td>
        <td>${voided
          ? `<span class="dh-dim sm" title="Voided by ${esc(r.voidedBy || '')}">voided</span>`
          : `<button class="btn-sm" title="Void this incentive — it stays in the history"
               onclick="voidIncentive('${esc(r.incentiveId)}','${esc(String(r.period || '').slice(-1))}','${esc(r.expNo || '')}')">Void</button>`}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

async function openIncentiveHistory(idx) {
  const e = _employees[idx];
  openIncentiveHistoryByName(e.lastName + ', ' + e.firstName);
}

async function openIncentiveHistoryByName(name) {
  _ihEmpName = name;
  document.getElementById('ihTitle').textContent = 'Incentive History — ' + name;
  document.getElementById('ihBody').innerHTML = '<div class="dh-empty">Loading…</div>';
  document.getElementById('ihOverlay').classList.add('open');
  try {
    const res = await apiGetPayrollIncentives({ employee: name });
    document.getElementById('ihBody').innerHTML = _ihRowsHtml((res && res.data) || []);
  } catch (err) {
    document.getElementById('ihBody').innerHTML = `<div class="dh-error">${esc(err.message)}</div>`;
  }
}

/** The last few incentives across everyone, so the cutoff's bonuses read without opening each person. */
async function loadRecentIncentives() {
  const box = document.getElementById('incentivesBox');
  if (!box) return;
  try {
    const res = await apiGetPayrollIncentives({});
    const rows = ((res && res.data) || []).slice(0, 20);
    if (!rows.length) { box.innerHTML = '<div class="dh-empty">No incentives recorded yet.</div>'; return; }
    box.innerHTML = `<table class="pay-table compact"><thead>
      <tr><th>Employee</th><th>Cutoff</th><th class="num">Amount</th><th>What for</th><th>Reason</th><th>Given by</th></tr></thead><tbody>
      ${rows.map(r => {
        const voided = String(r.status || 'Active') === 'Voided';
        return `<tr${voided ? ' class="dh-void"' : ''}>
          <td>${esc(r.employee || '')}</td>
          <td>${esc(r.period || '')}</td>
          <td class="num">${peso(r.amount)}</td>
          <td>${esc(r.category || '')}</td>
          <td>${esc(r.reason || '')}</td>
          <td>${esc(r.givenBy || '')}</td>
        </tr>`;
      }).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = ''; }
}

/* The last few changes across everyone, so the raise is visible without opening each person. Mounted
   into #rateChangesBox if the page provides it; silent if it does not (older markup). */
async function loadRateChanges() {
  const box = document.getElementById('rateChangesBox');
  if (!box) return;
  try {
    const res = await apiGetPayrollRateHistory('');
    /* real changes, not initial records; A444 — and pay only: the Pag-IBIG, SSS and PhilHealth amounts (all of October's rows
       were their set-up) stay in each person's salary history */
    const rows = ((res && res.data) || []).filter(h => h.oldValue !== '' && !/^(HDMF|SSS|PhilHealth) Amount$/.test(h.field || '')).slice(0, 20);
    if (!rows.length) { box.innerHTML = '<div class="dh-empty">No salary changes recorded yet.</div>'; return; }
    box.innerHTML = `<table class="pay-table compact"><thead>
      <tr><th>Employee</th><th>What</th><th>Starts</th><th class="num">Old</th><th class="num">New</th><th class="num">Change</th><th>Reason</th><th>By</th><th></th></tr></thead><tbody>
      ${rows.map(h => {
        const chgCls = h.change === '' ? '' : h.change >= 0 ? 'dh-pos' : 'dh-neg';
        return `<tr><td>${esc(h.employee)}</td><td>${esc(({ 'Daily Rate': 'Daily rate', 'Other Income': 'Other income', 'Fixed Amount': 'Fixed salary', 'Pay Type': 'Pay type' })[h.field] || h.field || '')}</td><td>${_rhWhen(h)}</td>
          <td class="num">${_rhVal(h, h.oldValue)}</td><td class="num">${_rhVal(h, h.newValue)}</td>
          <td class="num ${chgCls}">${h.change === '' ? '—' : (h.change >= 0 ? '+' : '') + peso(h.change)}</td>
          <td>${esc(h.reason || '')}</td><td>${esc(h.changedBy || '')}</td><td>${_rhNoticeBtn(h, rows)}</td></tr>`;
      }).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = ''; }
}

async function deleteEE(id) {
  const e = _employees.find(x => String(x.id) === String(id));
  const name = e ? e.lastName + ', ' + e.firstName : '';
  if (!(await hxConfirm('Delete ' + (name || 'this employee') + '?', { ok: 'Delete', danger: true }))) return;
  const res = await apiDeletePayrollEmployee(id, name);   // A325 — the server checks the row is still this person
  if (!res.success) { alert('Error: ' + res.message); return; }
  await loadEmployees();
}

// ── Hours grid ───────────────────────────────────────────────
// 1st cutoff (A): 26th of PREVIOUS month → 10th of SELECTED month
// 2nd cutoff (B): 11th → 25th of SELECTED month
//
// A207: those four boundary numbers used to be literals here, and this was the ONLY place in the
// codebase that knew them. Commission payouts have to land in the same windows, so the definition
// now lives in flowCutoffRange() (js/flow-api.js) and is read back here. The grid itself — the day
// labels and the 'p'/'c' uniqueKeys the hours data is keyed on — is deliberately unchanged.
function _buildDateRange(cutoff) {
  const year  = _currentYear;
  const month = parseInt(_currentMonth);
  const dates = [];
  // Read the boundaries from the shared definition, falling back to the literals if flow-api.js
  // somehow has not loaded — payroll must never render a blank grid.
  let firstDay = (cutoff === 'A') ? 26 : 11, lastDay = (cutoff === 'A') ? 10 : 25;
  if (typeof flowCutoffRange === 'function' && typeof flowCutoffKey === 'function') {
    const rng = flowCutoffRange(flowCutoffKey(year, month, cutoff === 'A' ? 'A' : 'B'));
    if (rng && rng.from && rng.to) {
      firstDay = parseInt(rng.from.slice(8, 10), 10);
      lastDay  = parseInt(rng.to.slice(8, 10), 10);
    }
  }

  if (cutoff === 'A') {
    let prevMonth = month - 1, prevYear = year;
    if (prevMonth === 0) { prevMonth = 12; prevYear--; }
    const daysInPrev = new Date(prevYear, prevMonth, 0).getDate();
    for (let d = firstDay; d <= daysInPrev; d++) {
      const dt = new Date(prevYear, prevMonth - 1, d);
      dates.push({ label: d + ' ' + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()],
        dateStr: prevYear + '-' + String(prevMonth).padStart(2,'0') + '-' + String(d).padStart(2,'0'),
        isSunday: dt.getDay() === 0, uniqueKey: 'p' + d });
    }
    for (let d = 1; d <= lastDay; d++) {
      const dt = new Date(year, month - 1, d);
      dates.push({ label: d + ' ' + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()],
        dateStr: year + '-' + String(month).padStart(2,'0') + '-' + String(d).padStart(2,'0'),
        isSunday: dt.getDay() === 0, uniqueKey: 'c' + d });
    }
  } else {
    for (let d = firstDay; d <= lastDay; d++) {
      const dt = new Date(year, month - 1, d);
      dates.push({ label: d + ' ' + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()],
        dateStr: year + '-' + String(month).padStart(2,'0') + '-' + String(d).padStart(2,'0'),
        isSunday: dt.getDay() === 0, uniqueKey: 'c' + d });
    }
  }
  return dates;
}

function renderHoursGrid(cutoff) {
  const containerId = 'hours' + cutoff + 'Grid';
  const container   = document.getElementById(containerId);

  if (!_currentYear || !_currentMonth) {
    container.innerHTML = '<div class="dh-empty">Load a period first.</div>';
    return;
  }

  const dates    = _buildDateRange(cutoff);
  const hoursMap = cutoff === 'A' ? _hoursA : _hoursB;
  const activeEE = _employees;

  if (!activeEE.length) {
    container.innerHTML = '<div class="dh-empty">No employees found. Add employees in the EE tab first.</div>';
    return;
  }

  // Quick-fill toolbar
  let html = `
    <div class="dh-quickfill">
      <span class="lbl">Quick fill:</span>
      <button class="btn-sm xs" onclick="fillAllHours('${cutoff}',8)">8h all weekdays</button>
      <button class="btn-sm xs" onclick="fillAllHours('${cutoff}',9)">9h all weekdays</button>
      <button class="btn-sm xs" onclick="fillAllHours('${cutoff}',0)">Clear all</button>
      <span class="help">Enter hours per day (e.g. 8, 8.5, 10). Reg = up to 8hrs, OT = beyond 8hrs. Sundays auto-skip.
        <strong>Click a date heading</strong> to mark it <span class="dh-leg spe">Special 130%</span> or <span class="dh-leg reg">Regular 200%</span>; a regular holiday nobody works still pays one day.</span>
    </div>`;

  html += `<table class="pay-table" id="hoursTable${cutoff}">
    <thead><tr>
      <th class="sticky" style="min-width:140px;">Employee</th>`;

  /* A259 — each date header is a toggle: ordinary -> Special 130% -> Regular 200% -> ordinary.
     Company-wide, because a holiday belongs to the day. Sundays keep their non-input cells but can
     still be toggled — an unworked regular holiday falling on a Sunday is still payable. */
  const cal = _holidayMap(cutoff);
  dates.forEach(dt => {
    const type = cal[dt.dateStr] || '';
    /* A285 — the tint is a class now. The old inline colours (#fecaca on rgba(239,68,68,.22)) were
       chosen for a dark theme and were close to unreadable on the white table this page has had
       since the bento redesign. */
    const dayCls = type === _HOL_REG ? ' hol-reg' : type === _HOL_SPE ? ' hol-spe' : (dt.isSunday ? ' sun' : '');
    const tag = type === _HOL_REG ? '<div class="dh-day-tag">REG 200%</div>'
              : type === _HOL_SPE ? '<div class="dh-day-tag">SPE 130%</div>'
              : '';
    const tip = type ? 'Marked ' + type + ' — click to change'
                     : 'Ordinary day — click to mark a holiday';
    html += `<th class="dh-day${dayCls}"
      title="${tip}" onclick="toggleHoliday('${cutoff}','${dt.dateStr}')">${dt.label}${tag}</th>`;
  });

  html += `<th class="num" style="min-width:60px;">Reg Hrs</th>
           <th class="num" style="min-width:55px;">OT Hrs</th>
           <th class="num" style="min-width:58px;" title="Hours worked on a holiday">Hol Hrs</th>
           <th class="num" style="min-width:80px;">Basic Pay</th>
           <th class="num" style="min-width:85px;" title="Regular 200% + Special 130% + unworked regular holidays">Holiday Pay</th>
           <th class="num" style="min-width:75px;">OT Pay</th>
           <th style="min-width:60px;">Fill</th>
    </tr></thead><tbody>`;

  activeEE.forEach(emp => {
    const empName    = emp.lastName + ', ' + emp.firstName;
    let rowRegHrs = 0, rowOTHrs = 0;

    html += `<tr data-emp="${esc(empName)}">
      <td class="sticky"><strong>${esc(empName)}</strong></td>`;

    dates.forEach(dt => {
      const key    = empName + '|' + dt.dateStr;
      const stored = hoursMap[key] || {};
      const hrs    = parseFloat(stored.hours) || 0;
      /* A259 — DEFECT FIX. This split hours into regular/OT with no regard for the day type while
         _payEarnings diverted holiday hours away entirely, so the grid would have shown Basic Pay
         for hours the payslip pays as Holiday. Invisible until holidays existed; wrong the moment
         they did. */
      if (!_dayTypeFor(cutoff, dt.dateStr, stored)) {
        rowRegHrs += Math.min(hrs, 8);
        rowOTHrs  += Math.max(hrs - 8, 0);
      }
      const val    = hrs > 0 ? hrs : '';

      if (dt.isSunday) {
        html += `<td class="dh-sun">—</td>`;
      } else {
        html += `<td class="dh-hrs-cell">
          <input type="number" min="0" max="16" step="0.5" value="${val}" class="dh-hrs"
            data-emp="${esc(empName)}" data-date="${dt.dateStr}" data-cutoff="${cutoff}"
            onchange="_onHoursInput(this)">
        </td>`;
      }
    });

    const k = _empKey(empName);
    const e = _payEarnings(emp, cutoff);      // A259 — one definition, so the grid cannot drift
    html += `
      <td class="num computed" id="regHrs_${cutoff}_${k}">${rowRegHrs > 0 ? rowRegHrs.toFixed(1) : '—'}</td>
      <td class="num computed" id="otHrs_${cutoff}_${k}">${rowOTHrs > 0 ? rowOTHrs.toFixed(1) : '—'}</td>
      <td class="num computed" id="holHrs_${cutoff}_${k}" title="Hours worked on a holiday">${e.holidayHrs > 0 ? e.holidayHrs.toFixed(1) : '—'}</td>
      <td class="num computed highlight" id="basicPay_${cutoff}_${k}">${peso(e.basicPay)}</td>
      <td class="num computed highlight" id="holPay_${cutoff}_${k}" title="Regular 200% + Special 130% + unworked regular holidays">${e.holidayPay > 0 ? peso(e.holidayPay) : '—'}</td>
      <td class="num computed highlight" id="otPay_${cutoff}_${k}">${e.otHrs > 0 ? peso(e.otPay) : '—'}</td>
      <td><button class="btn-sm xs" onclick="fillRowHours('${cutoff}',${_jsArg(empName)},8)">8h</button></td>
    </tr>`;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
  _dtrDecorate(cutoff);   // A422
}

function _empKey(name) {
  return name.replace(/[^a-z0-9]/gi, '_');
}

// ─── Per-employee payslip PDF (per cutoff, full breakdown, downloadable) ───────────
// Thermal-receipt style (80mm): monospace, dashed separators, label/value rows.
var _PAYSLIP_CSS = (typeof HX_PAYSLIP_CSS === 'string') ? HX_PAYSLIP_CSS : '';   // A312 — the sheet lives in js/payslip.js, shared with the employee ticket

// Period label + date range for a cutoff (reuses the existing date-range builder).
function _payslipPeriod(cutoff) {
  const dates = _buildDateRange(cutoff);
  const monthName = new Date(_currentYear, parseInt(_currentMonth) - 1, 1)
    .toLocaleString('default', { month: 'long' });
  const first = dates.length ? dates[0].dateStr : '';
  const last = dates.length ? dates[dates.length - 1].dateStr : '';
  return {
    label: (cutoff === 'A' ? '1st' : '2nd') + ' Cutoff — ' + monthName + ' ' + _currentYear,
    range: first + '  to  ' + last,
  };
}

// Compute one employee's full payslip breakdown — identical math to renderPayGrid,
// reading the same hours/register maps (so it reflects on-screen deduction edits).
function _computePaySlip(emp, cutoff) {
  emp = _empAt(emp, cutoff);                           // A440 — the salary of this cutoff
  const e = _payEarnings(emp, cutoff);                 // A229 — one definition of the earnings half
  const empName = e.empName;
  const grossPay = e.grossPay;
  const d = _payDeductions(emp, cutoff);          // A260 — one definition of the deduction half
  const { pagibig, sss, philhealth, advances, wtax, salaryDeduction, salaryDeductionLines, totalDed } = d;
  return {
    empName, hourlyRate: e.hourlyRate, dailyRate: emp.dailyRate,
    isFixed: e.isFixed, fixedAmount: e.fixedAmount, recordedHrs: e.recordedHrs,  // A260
    regHrs: e.regHrs, otHrs: e.otHrs, holidayHrs: e.holidayHrs,
    basicPay: e.basicPay, holidayPay: e.holidayPay, otPay: e.otPay,
    // A259 — the breakdown, so the payslip can name the rate it applied instead of guessing
    regHolHrs: e.regHolHrs, regHolPay: e.regHolPay,
    speHolHrs: e.speHolHrs, speHolPay: e.speHolPay,
    unworkedHolDays: e.unworkedHolDays, unworkedHolPay: e.unworkedHolPay,
    otherIncome: e.otherIncome, incentive: e.incentive, grossPay,
    incentiveLines: e.incentive > 0 ? _incentiveLinesFor(empName, cutoff) : [],   // A398 — printed by type; released with the slip
    // A417 — from the cutover an incentive is paid outside payroll: the payslip says so instead of adding it
    incentiveOutside: e.incentiveOutside || 0,
    incentiveOutsideLines: e.incentiveOutside > 0 ? _incentiveLinesFor(empName, cutoff) : [],
    /* A423 — each entry, for the incentive slip released in the same row: its type, amount and what it
       was for (never the office's correction notes, hxIncentiveReason). */
    incentiveItems: (e.incentive > 0 || e.incentiveOutside > 0)
      ? _incentiveItemsFor(empName, cutoff).map(it => ({ category: it.category, amount: it.amount, reason: typeof hxIncentiveReason === 'function' ? hxIncentiveReason(it.reason) : '' }))
      : [],
    pagibig, sss, philhealth, advances, wtax, salaryDeduction, salaryDeductionLines,
    totalDed, netPay: grossPay - totalDed,
    // A412 — how the tax was reached, printed under it and released with the slip
    wtaxTaxable: d.wtaxTaxable, wtaxNote: _wtaxSlipNote(d),
  };
}

/* A412 — the payslip's one-line account of the withholding tax. Only for a figure the page worked
   out itself (an approved cutoff's saved tax carries no note: the page did not produce it). */
function _wtaxSlipNote(d) {
  if (!d || !(d.wtax > 0) || !d.wtaxAuto) return '';
  const b = _wtaxBracket(d.wtaxTaxable);
  if (!b) return '';
  const free = (d.wtaxBenefits && d.wtaxBenefits.free) || 0;
  /* One short line per fact ("\n" = a new sub-line on the receipt): on the 400px Courier receipt a
     single long sentence broke mid-figure. */
  return 'Taxable pay ' + peso(d.wtaxTaxable) + ' · ' + (b.base ? peso(b.base) + ' + ' : '') +
    Math.round(b.rate * 100) + '% over ' + peso(b.over) +
    (free ? '\n' + peso(free) + ' bonus not taxed (up to ₱90,000 a year)' : '');
}

// One employee's payslip block — drawn by js/payslip.js from the computed figures (A312).
function _payslipHtml(emp, cutoff) {
  return hxPayslipHtml(_computePaySlip(emp, cutoff), _payslipPeriod(cutoff));
}

// A313 — the PDF renderer lives in js/payslip.js (hxRenderPayslipPdf), so an employee's own
// "Download PDF" produces the same file this page prints. The names below are kept for the callers
// and the tests; they resolve to the shared ones when payslip.js is loaded first.
var _HTML2PDF_CDN = (typeof HX_HTML2PDF_CDN === 'string') ? HX_HTML2PDF_CDN : '';
var _PS_BODY_PX = (typeof HX_PS_BODY_PX === 'number') ? HX_PS_BODY_PX : 400;
function _renderPayslipPdf(innerHtml, filename, singleMeasure, opts) {
  return hxRenderPayslipPdf(innerHtml, filename, singleMeasure, opts);
}

// Download one employee's payslip PDF for a cutoff.
function downloadPayslip(empName, cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  const emp = _employees.find(e => (e.lastName + ', ' + e.firstName) === empName);
  if (!emp) { alert('Employee not found.'); return; }
  const fn = 'Payslip_' + (emp.lastName + '_' + emp.firstName).replace(/[^a-z0-9]/gi, '_') +
    '_' + _currentYear + '-' + _currentMonth + '_' + cutoff + '.pdf';
  _renderPayslipPdf(_payslipHtml(emp, cutoff), fn, true);
}

/* A423 — one employee's incentive slip for a cutoff, drawn from the same figures as the payslip. */
function _incentiveSlipHtml(emp, cutoff) {
  const s = _computePaySlip(emp, cutoff);
  return hxHasIncentiveSlip(s) ? hxIncentiveSlipHtml(s, _payslipPeriod(cutoff)) : '';
}
function downloadIncentiveSlip(empName, cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  const emp = _employees.find(e => (e.lastName + ', ' + e.firstName) === empName);
  if (!emp) { alert('Employee not found.'); return; }
  const html = _incentiveSlipHtml(emp, cutoff);
  if (!html) { alert('No incentive for ' + empName + ' in this cutoff.'); return; }
  const fn = 'Incentive_Slip_' + (emp.lastName + '_' + emp.firstName).replace(/[^a-z0-9]/gi, '_') +
    '_' + _currentYear + '-' + _currentMonth + '_' + cutoff + '.pdf';
  _renderPayslipPdf(html, fn, true, { what: 'incentive slip' });
}

// Download all active employees' payslips for a cutoff as one multi-page PDF (one per page).
// A423 — an employee given an incentive has the incentive slip on the page right after the payslip.
function downloadAllPayslips(cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  const list = _employees || [];
  if (!list.length) { alert('No employees to generate payslips for.'); return; }
  const pages = [];
  list.forEach(emp => { pages.push(_payslipHtml(emp, cutoff)); const inc = _incentiveSlipHtml(emp, cutoff); if (inc) pages.push(inc); });
  const html = pages.map((pg, i) =>
    `<div style="${i < pages.length - 1 ? 'page-break-after:always;' : ''}">${pg}</div>`).join('');
  const fn = 'Payslips_' + _currentYear + '-' + _currentMonth + '_' + cutoff + '.pdf';
  _renderPayslipPdf(html, fn, false);
}

/* ── A312 — RELEASE a payslip to the employee's own dashboard ──────────────────────────────────
 * The button beside Download publishes EXACTLY the figures on screen — the same _computePaySlip
 * object the PDF is printed from, plus the period labels — and the server files them under the
 * employee's login. The employee's home page (js/my-payslip-card.js) then draws the same receipt
 * through js/payslip.js. Hourly employees only: a fixed-salary manager has no payslip to release.
 * Releasing again simply overwrites the cutoff's row, so a correction is one more click. */
function _releaseBtn(empName, cutoff) {
  const rel = (cutoff === 'A' ? _releasedA : _releasedB)[empName];
  const incSlip = _incentiveItemsFor(empName, cutoff).length ? ' (with the incentive slip)' : '';   // A423
  const title = rel ? 'Released ' + rel + incSlip + ' — click to release again' : 'Release to ' + empName + "'s dashboard" + incSlip;
  return `<button class="btn-sm xs${rel ? ' released' : ''}" title="${esc(title)}" onclick="releasePayslip(${_jsArg(empName)},'${cutoff}')">${_ICO_SEND}</button>`;
}
function _releaseRows(list, cutoff) {
  return list.filter(e => !_isFixedPay(_empAt(e, cutoff)))
    .map(e => ({ employee: e.lastName + ', ' + e.firstName, slip: { s: _computePaySlip(e, cutoff), pr: _payslipPeriod(cutoff) } }));
}
async function _releaseSend(rows, cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  if (!rows.length) { alert('No hourly employee to release.'); return; }
  const period = _currentYear + '-' + _currentMonth + '-' + cutoff;
  let res;
  try { res = await apiReleasePayslips(period, rows); } catch (e) { alert('Could not release: ' + (e && e.message || e)); return; }
  if (!res || !res.success) { alert('Could not release: ' + ((res && res.message) || 'unknown error')); return; }
  const unlinked = (res.unlinked || []);
  if (unlinked.length) {
    alert('Not released for ' + unlinked.join(', ') + ' — no login account is linked to that name. Open Edit Employee and pick the account they sign in with.');
  }
  try { await _refreshRegister(cutoff); renderPayGrid(cutoff); } catch (e) { /* the grid re-reads on the next Load */ }
}
function releasePayslip(empName, cutoff) {
  const emp = _employees.find(e => (e.lastName + ', ' + e.firstName) === empName);
  if (!emp) { alert('Employee not found.'); return; }
  return _releaseSend(_releaseRows([emp], cutoff), cutoff);
}
function releaseAllPayslips(cutoff) {
  return _releaseSend(_releaseRows(_employees || [], cutoff), cutoff);
}

function _onHoursInput(input) {
  const empName  = input.dataset.emp;
  const date     = input.dataset.date;
  const cutoff   = input.dataset.cutoff;
  const hoursMap = cutoff === 'A' ? _hoursA : _hoursB;
  const hrs      = parseFloat(input.value) || 0;
  const key      = empName + '|' + date;

  if (hrs > 0) {
    if (!hoursMap[key]) hoursMap[key] = { employee: empName, date, dayType: 'Regular' };
    hoursMap[key].hours = hrs;
  } else {
    delete hoursMap[key];
  }
  _recomputeEmpTotals(empName, cutoff);
  _dtrDecorate(cutoff);   // A422 — the dot follows what the director types
}

/* A259 — cycle a date through ordinary -> Special 130% -> Regular 200% -> ordinary.
   Re-renders the whole grid rather than patching one column: every employee's Reg/OT/Holiday totals
   change when a day changes type, and patching a subset is how a grid comes to disagree with the
   payslip. The calendar is saved with the hours, so nothing is written until the user saves. */
function toggleHoliday(cutoff, dateStr) {
  const cal = _holidayMap(cutoff);
  const cur = cal[dateStr] || '';
  if (cur === '') cal[dateStr] = _HOL_SPE;
  else if (cur === _HOL_SPE) cal[dateStr] = _HOL_REG;
  else delete cal[dateStr];
  renderHoursGrid(cutoff);
  try { renderPayGrid(cutoff); } catch (e) { /* pay grid refreshes on its own tab */ }
}

// Fill a single employee's row for all non-Sunday days
function fillRowHours(cutoff, empName, hrs) {
  const hoursMap = cutoff === 'A' ? _hoursA : _hoursB;
  const dates    = _buildDateRange(cutoff);
  const container = document.getElementById('hours' + cutoff + 'Grid');

  dates.forEach(dt => {
    if (dt.isSunday) return;
    const key = empName + '|' + dt.dateStr;
    if (hrs > 0) {
      if (!hoursMap[key]) hoursMap[key] = { employee: empName, date: dt.dateStr, dayType: 'Regular' };
      hoursMap[key].hours = hrs;
    } else {
      delete hoursMap[key];
    }
    // Update the input in the DOM
    const input = container.querySelector(`input[data-emp="${empName}"][data-date="${dt.dateStr}"]`);
    if (input) input.value = hrs > 0 ? hrs : '';
  });
  _recomputeEmpTotals(empName, cutoff);
}

// Fill ALL employees' non-Sunday days
function fillAllHours(cutoff, hrs) {
  _employees.forEach(emp => {
    fillRowHours(cutoff, emp.lastName + ', ' + emp.firstName, hrs);
  });
}

function _recomputeEmpTotals(empName, cutoff) {
  const emp = _employees.find(e => (e.lastName + ', ' + e.firstName) === empName);
  if (!emp) return;

  /* A259 — DEFECT FIX, the live half of the one in renderHoursGrid. This recomputed reg/OT from
     every stored row with no regard for the day type, so typing hours into a holiday column moved
     the money into Basic Pay on screen while the payslip paid it as Holiday. Both now read the same
     _payEarnings, so the grid cannot say one thing and the payslip another. */
  const e = _payEarnings(emp, cutoff);
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const k = _empKey(empName);
  set(`regHrs_${cutoff}_${k}`,   e.regHrs     > 0 ? e.regHrs.toFixed(1)     : '—');
  set(`otHrs_${cutoff}_${k}`,    e.otHrs      > 0 ? e.otHrs.toFixed(1)      : '—');
  set(`holHrs_${cutoff}_${k}`,   e.holidayHrs > 0 ? e.holidayHrs.toFixed(1) : '—');
  set(`basicPay_${cutoff}_${k}`, peso(e.basicPay));
  set(`holPay_${cutoff}_${k}`,   e.holidayPay > 0 ? peso(e.holidayPay)      : '—');
  set(`otPay_${cutoff}_${k}`,    e.otHrs      > 0 ? peso(e.otPay)           : '—');
}

// ── Save Hours ────────────────────────────────────────────────
async function saveHours(cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  const period   = _currentYear + '-' + _currentMonth + '-' + cutoff;
  const hoursMap = cutoff === 'A' ? _hoursA : _hoursB;

  const rows = Object.values(hoursMap).filter(r => (parseFloat(r.hours) || 0) > 0);
  try {
    const res = await apiSavePayrollHours(period, rows);
    if (!res.success) { alert('Error saving hours: ' + (res.message || 'Unknown error')); return; }
    /* A259 — the holiday calendar saves with the hours, so one button means one consistent state.
       Sent whole: the server replaces the period, so a holiday the user un-toggled disappears.
       An older backend that does not know the action leaves the calendar unsaved and says so
       rather than reporting a success the sheet does not have. */
    const holRows = Object.keys(_holidayMap(cutoff)).map(d => ({ date: d, type: _holidayMap(cutoff)[d] }));
    try {
      const hres = await apiSavePayrollHolidays(period, holRows);
      if (!hres || !hres.success) {
        alert('Hours saved, but the holiday markings did not: ' + ((hres && hres.message) || 'unknown error'));
      }
    } catch (err2) {
      alert('Hours saved, but the holiday markings did not: ' + err2.message);
    }
  } catch (err) {
    alert('Error saving hours: ' + err.message);
    return;
  }

  const msgEl = document.getElementById('saveHours' + cutoff + 'Msg');
  msgEl.style.display = 'inline';
  setTimeout(() => { msgEl.style.display = 'none'; }, 2000);

  // Auto-refresh pay grid
  try {
    await _refreshRegister(cutoff);
    renderPayGrid(cutoff);
  } catch (e) { /* non-critical — grid will refresh on next load */ }
}

// ── Pay grid ─────────────────────────────────────────────────
/* A275 — what WOULD come off this cutoff, for a period nobody has saved yet.
   The register is written only by a save, so a freshly loaded cutoff has no rows and the deduction
   column read blank — which is the first thing anyone looks at. The server sends the projection
   alongside the stored rows and the grid falls back to it, marked as unsaved. */
let _sdDueA = {}, _sdDueB = {};
let _sdDraftsA = [], _sdDraftsB = [];
let _sdStaleA = false, _sdStaleB = false;
let _releasedA = {}, _releasedB = {};   // A312 — { "Last, First": "released at" } for the loaded period

/* A275 — THE ONLY PLACE A REGISTER RESPONSE IS UNPACKED.
 *
 * There are two paths into the pay grid — loadPeriod (the Load button) and _refreshRegister (after a
 * save) — and they each built the register map with their own copy of the same two lines. When the
 * salary-deduction projection arrived it was wired into the second one only, so the figure appeared
 * after a save and never on Load, which is the path everybody actually uses. Splitting the response
 * across two readers is what made that possible, so now there is one. */
function _applyRegisterResponse(cutoff, res) {
  const map = cutoff === 'A' ? _registerA : _registerB;
  Object.keys(map).forEach(k => delete map[k]);
  ((res && res.data) || []).forEach(r => { map[r.employee] = r; });

  const due = (res && res.salaryDeductionDue) || {};
  const drafts = (res && res.salaryDeductionDrafts) || [];
  /* An OLD backend returns neither key. That is not "no deductions" — it is "this build does not
     know what a deduction is", and the two look identical on screen. Recorded so the grid can say
     which it is instead of showing an empty column and letting everyone guess. */
  const stale = !res || res.salaryDeductionDue === undefined;
  if (cutoff === 'A') { _sdDueA = due; _sdDraftsA = drafts; _sdStaleA = stale; _releasedA = (res && res.released) || {}; }
  else { _sdDueB = due; _sdDraftsB = drafts; _sdStaleB = stale; _releasedB = (res && res.released) || {}; }
}

async function _refreshRegister(cutoff) {
  const period = _currentYear + '-' + _currentMonth + '-' + cutoff;
  _applyRegisterResponse(cutoff, await apiGetPayrollRegister(period));
}

/* A275 — a Draft deducts nothing, so a deduction someone set up but never activated is completely
   invisible on this screen. That is the single most likely reason for "I made one and the column is
   still empty", so the grid says it out loud rather than leaving them to find it. */
function _sdDraftNotice(cutoff) {
  /* An out-of-date Apps Script and "nobody owes anything" produce the identical empty column, and
     telling them apart cost a deploy cycle. The response itself says which: a build that knows about
     salary deductions always sends the key, even when it is empty. */
  if (cutoff === 'A' ? _sdStaleA : _sdStaleB) {
    return `<div class="dh-banner bad">
        <strong>Salary deductions are not in the backend that is running.</strong>
        This screen is newer than the Apps Script it is talking to, so the column will stay empty.
        Paste <code>apps-script/Code.gs</code> and redeploy, then click Load again.
      </div>`;
  }
  const drafts = cutoff === 'A' ? _sdDraftsA : _sdDraftsB;
  if (!drafts.length) return '';
  const list = drafts.map(d =>
    `${esc(d.employee)} — ${esc(d.item || d.deductionNo)}${d.hasForm ? '' : ' (no signed form attached)'}`).join('; ');
  return `<div class="dh-banner warn">
      <strong>${drafts.length} salary deduction${drafts.length === 1 ? '' : 's'} not active yet</strong>
      — nothing is being deducted for ${list}.
      <a href="#" onclick="switchPayTab('deductions');return false;">Open Salary Deductions</a>
      to attach the signed form and activate.
    </div>`;
}

function renderPayGrid(cutoff) {
  const containerId = 'pay' + cutoff + 'Grid';
  const container   = document.getElementById(containerId);

  if (!_currentYear || !_currentMonth) {
    container.innerHTML = '<div class="dh-empty">Load a period first.</div>';
    return;
  }

  const hoursMap  = cutoff === 'A' ? _hoursA : _hoursB;
  const registerMap = cutoff === 'A' ? _registerA : _registerB;
  const activeEE  = _employees;

  if (!activeEE.length) {
    container.innerHTML = '<div class="dh-empty">No employees. Add employees in the EE tab.</div>';
    return;
  }

  let html = _sdDraftNotice(cutoff) + _incStaleNotice(cutoff) + _wtaxNotice(cutoff) + `<table class="pay-table">
    <thead><tr>
      <th class="sticky">Employee</th>
      <th class="num">Basic Pay</th>
      <th class="num">Holiday Pay</th>
      <th class="num">OT Pay</th>
      <th class="num">Other Income</th>
      <th class="num">Incentive</th>
      <th class="num">Gross Pay</th>
      <th class="num">Pag-IBIG</th>
      <th class="num">SSS</th>
      <th class="num">PhilHealth</th>
      <th class="num">Advances</th>
      <th class="num" title="Set by the salary-deduction agreement — recalculated on save">Salary Ded.</th>
      <th class="num" title="Worked out from the BIR semi-monthly table on taxable pay: gross less mandatory Pag-IBIG (up to ₱200), SSS, PhilHealth and bonuses still under ₱90,000 for the year. None on a fixed salary.">WTax</th>
      <th class="num">Total Ded.</th>
      <th class="num highlight">Net Pay</th>
      <th>Slip</th>
    </tr></thead>
    <tbody>`;

  let totBasic=0, totHol=0, totOT=0, totOther=0, totInc=0, totGross=0,
      totPag=0, totSSS=0, totPHIC=0, totAdv=0, totWTax=0, totDed=0, totNet=0, totSalDed=0;

  activeEE.forEach(emp => {
    emp = _empAt(emp, cutoff);                      // A440 — the salary of this cutoff
    const e = _payEarnings(emp, cutoff);            // A229 — one definition of the earnings half
    const empName = e.empName, hourlyRate = e.hourlyRate;
    const regHrs = e.regHrs, otHrs = e.otHrs, holidayHrs = e.holidayHrs;
    const basicPay = e.basicPay, holidayPay = e.holidayPay, otPay = e.otPay;
    const otherIncome = e.otherIncome, incentive = e.incentive, grossPay = e.grossPay;

    // A260 — one definition of the deduction half, waiver included.
    const d = _payDeductions(emp, cutoff);
    const { pagibig, sss, philhealth, advances, wtax, salaryDeduction, salaryDeductionLines,
            salaryDeductionProvisional, totalDed } = d;
    const netPay   = grossPay - totalDed;

    totBasic += basicPay; totHol += holidayPay; totOT += otPay; totOther += otherIncome;
    totInc += incentive;
    totGross += grossPay; totPag += pagibig; totSSS += sss; totPHIC += philhealth;
    totAdv += advances; totWTax += wtax; totDed += totalDed; totNet += netPay;
    totSalDed += salaryDeduction;

    const k = _empKey(empName);

    /* A229 — the Incentive cell is a TOTAL plus a "+", never a bare input like Advances beside it.
       An inline number box would say "type it and it saves with the register", which is the opposite
       of how this works, and it has nowhere to put the category or the reason that make the
       per-employee record worth having. */
    /* A275 — computed, like Incentive and unlike the Advances box beside it. An input here would say
       "type it and it saves", which is the opposite of how this works: the figure is the agreement's,
       the server sets it during the save, and it has nowhere to put the item or the balance that make
       it meaningful. Clicking opens the agreement instead. */
    const sdTip = salaryDeductionLines.length
      ? salaryDeductionLines.map(l => `${l.item || 'Deduction'} — ${peso(l.amount)}`).join(' · ') +
        (salaryDeductionProvisional ? ' — not saved to this cutoff yet; Save Pay Register to apply it' : '')
      : 'No salary deduction this cutoff';
    const sdCell = `<td class="num computed" title="${esc(sdTip)}">
        ${salaryDeduction > 0
          ? `<a href="#" onclick="switchPayTab('deductions');return false;"
                class="dh-sd-link${salaryDeductionProvisional ? ' prov' : ''}">${peso(salaryDeduction)}</a>${
             salaryDeductionProvisional ? '<span title="Not saved to this cutoff yet" class="dh-warn-text"> *</span>' : ''}`
          : '<span class="dh-dim">—</span>'}
      </td>`;
    /* Advances is described in this file as "a loan being repaid", which is exactly what someone
       typed the laptop instalment into before this feature existed. Both columns now exist side by
       side, so the one that is easy to double-enter says so on hover. */
    const advTitle = salaryDeduction > 0
      ? ' title="This employee already has a salary deduction this cutoff — do not re-enter it here."'
      : '';
    const incTip = _incentiveLinesFor(empName, cutoff).map(l => `${l.category} — ${peso(l.amount)}`).join(' · ');   // A398
    /* A417 — from the cutover the amount is shown, dimmed, and is NOT in Gross Pay beside it.
       A418 — and nothing about accounting: Neil, 29 Nov: "it will only be prompted on the accounting dashboard
       not here in the payroll pdf and in the cutoff payroll register". */
    const outside = e.incentiveOutside || 0;
    const incCell = `<td class="num computed"${incTip ? ` title="${esc(incTip + (outside > 0 ? ' — paid outside payroll, not in this pay' : ''))}"` : ''}>
        ${incentive > 0 ? `<strong>${peso(incentive)}</strong>`
          : outside > 0 ? `<span class="dh-dim dh-inc-out">${peso(outside)}</span>`
          : '<span class="dh-dim">—</span>'}
        <button class="btn-sm xs" title="Add an incentive for this cutoff"
          onclick="openIncentiveAdd(${_jsArg(empName)},'${cutoff}')">+</button>
      </td>`;

    html += `<tr data-emp="${esc(empName)}">
      <td class="sticky"><strong>${esc(empName)}</strong></td>
      <td class="num computed">${peso(basicPay)}</td>
      <td class="num computed">${peso(holidayPay)}</td>
      <td class="num computed">${peso(otPay)}</td>
      <td class="num computed">${peso(otherIncome)}</td>
      ${incCell}
      <td class="num computed highlight">${peso(grossPay)}</td>
      ${/* A260 — a fixed-salary employee takes no statutory contribution. The cells are shown
             READ-ONLY at zero rather than left editable: an input the maths ignores is a trap, and
             typing into it would look like it had been applied. */''}
      ${_isFixedPay(emp)
        ? `<td class="num" title="Waived — fixed salary">0.00</td>
           <td class="num" title="Waived — fixed salary">0.00</td>
           <td class="num" title="Waived — fixed salary">0.00</td>`
        : `<td class="num"><input type="number" min="0" step="0.01" value="${pagibig.toFixed(2)}" data-emp="${esc(empName)}" data-cutoff="${cutoff}" data-field="pagibig" onchange="_updateRegCell(this)" class="dh-num-in"></td>
           <td class="num"><input type="number" min="0" step="0.01" value="${sss.toFixed(2)}" data-emp="${esc(empName)}" data-cutoff="${cutoff}" data-field="sss" onchange="_updateRegCell(this)" class="dh-num-in"></td>
           <td class="num"><input type="number" min="0" step="0.01" value="${philhealth.toFixed(2)}" data-emp="${esc(empName)}" data-cutoff="${cutoff}" data-field="philhealth" onchange="_updateRegCell(this)" class="dh-num-in"></td>`}
      <td class="num"><input type="number" min="0" step="0.01" value="${advances.toFixed(2)}" data-emp="${esc(empName)}" data-cutoff="${cutoff}" data-field="advances" onchange="_updateRegCell(this)" class="dh-num-in"${advTitle}></td>
      ${sdCell}
      ${/* A409 — computed, like Salary Ded. beside it: a box here would say "type it", and the
             figure is the BIR table's. */''}
      <td class="num computed" id="wtax_${cutoff}_${k}" title="${esc(_wtaxTip(cutoff, d))}">${_wtaxInner(d)}</td>
      <td class="num computed" id="totalDed_${cutoff}_${k}">${peso(totalDed)}</td>
      <td class="num highlight" id="netPay_${cutoff}_${k}">${peso(netPay)}</td>
      <td class="ps-actions"><button class="btn-sm xs" title="Download payslip PDF" onclick="downloadPayslip(${_jsArg(empName)},'${cutoff}')">${_ICO_DL}</button>${
        /* A423 — only for someone given an incentive this cutoff, fixed salary included (their slip is downloaded, never released) */
        _incentiveItemsFor(empName, cutoff).length ? `<button class="btn-sm xs" title="Download incentive slip PDF" onclick="downloadIncentiveSlip(${_jsArg(empName)},'${cutoff}')">${_ICO_INC}</button>` : ''}${_isFixedPay(emp) ? '' : _releaseBtn(empName, cutoff)}</td>
    </tr>`;
  });

  html += `<tr class="total-row">
    <td class="sticky">TOTAL</td>
    <td class="num">${peso(totBasic)}</td>
    <td class="num">${peso(totHol)}</td>
    <td class="num">${peso(totOT)}</td>
    <td class="num">${peso(totOther)}</td>
    <td class="num">${peso(totInc)}</td>
    <td class="num">${peso(totGross)}</td>
    <td class="num">${peso(totPag)}</td>
    <td class="num">${peso(totSSS)}</td>
    <td class="num">${peso(totPHIC)}</td>
    <td class="num">${peso(totAdv)}</td>
    <td class="num">${peso(totSalDed)}</td>
    <td class="num">${peso(totWTax)}</td>
    <td class="num">${peso(totDed)}</td>
    <td class="num">${peso(totNet)}</td>
    <td></td>
  </tr></tbody></table>`;

  container.innerHTML = html;
  /* A285 — the spotlight shows the cutoff rendered LAST (Load renders A then B, so B; saving A
     re-renders A, so A) — the same rule the old DOM-scraping mirror followed, now from the data. */
  _kpiCutoff = cutoff;
  _updateKpis();
}

function _updateRegCell(input) {
  const empName = input.dataset.emp;
  const cutoff  = input.dataset.cutoff;
  const field   = input.dataset.field;
  const regMap  = cutoff === 'A' ? _registerA : _registerB;

  if (!regMap[empName]) regMap[empName] = {};
  regMap[empName][field] = parseFloat(input.value) || 0;

  // Recompute totals for this row
  const emp = _employees.find(e => (e.lastName + ', ' + e.firstName) === empName);
  if (!emp) return;

  const grossPay = _payEarnings(emp, cutoff).grossPay;   // A229 — one definition

  /* A409 — the row is recomputed through the one _payDeductions, the fifth site that reads it. The
     withholding tax follows the contributions: typing a new SSS figure changes the taxable pay, so
     WTax, Total Ded. and Net Pay all move together. The old private idiom here read an untyped field
     as 0, which on a row never saved dropped the Pag-IBIG, SSS and PhilHealth the grid was showing. */
  const d = _payDeductions(emp, cutoff);
  const netPay = grossPay - d.totalDed;

  const k = _empKey(empName);
  const tdEl  = document.getElementById(`totalDed_${cutoff}_${k}`);
  const npEl  = document.getElementById(`netPay_${cutoff}_${k}`);
  const wtEl  = document.getElementById(`wtax_${cutoff}_${k}`);
  if (tdEl) tdEl.textContent = peso(d.totalDed);
  if (npEl) npEl.textContent = peso(netPay);
  if (wtEl) { wtEl.innerHTML = _wtaxInner(d); wtEl.title = _wtaxTip(cutoff, d); }
}

/* A409 — the WTax cell: the figure, with the star the salary deduction uses when the worked-out tax
   is not what this cutoff has saved yet. */
function _wtaxInner(d) {
  return (d.wtax > 0 ? peso(d.wtax) : '<span class="dh-dim">—</span>') +
    (d.wtaxProvisional ? '<span title="Not saved to this cutoff yet" class="dh-warn-text"> *</span>' : '');
}
function _wtaxTip(cutoff, d) {
  const state = cutoff === 'A' ? _cutoffStateA : _cutoffStateB;
  if (state === 'approved') return 'This cutoff is approved: the withholding tax as saved and paid.';
  if (!d.wtaxAuto) return 'The saved figure. Click Load to work the tax out.';
  if (d.wtaxExempt) return 'Fixed salary: no withholding tax.' +                     // A413
    (d.wtaxProvisional ? ' Saved now as ' + peso(d.wtaxSaved) + '; Save Pay Register to apply it.' : '');
  const saveNote = d.wtaxProvisional ? ' Saved now as ' + peso(d.wtaxSaved) + '; Save Pay Register to apply it.' : '';
  /* A411 — say what was left out of taxable pay, and why, so the figure can be checked by hand. */
  const b = d.wtaxBenefits || { now: 0, free: 0, taxed: 0 };
  const less = [];
  if (d.pagibig || d.sss || d.philhealth) less.push('Pag-IBIG, SSS and PhilHealth');
  if (b.free) less.push(peso(b.free) + ' of bonus');
  const notes = [];
  if (b.free) notes.push('Bonuses are tax-free up to ₱90,000 a year with the 13th month.');
  if (d.wtaxPagibigExcess) notes.push('Pag-IBIG above ₱200 is voluntary and stays taxable.');
  if (b.taxed && b.known) notes.push(peso(b.taxed) + ' of bonus is over this year\'s ₱90,000 and is taxed.');
  if (b.taxed && !b.known) notes.push('The bonus is taxed for now: this year\'s earlier bonuses could not be read.');
  return 'Taxable pay ' + peso(d.wtaxTaxable) + (less.length ? ' = gross less ' + less.join(', less ') : ' = the whole gross') + '. ' +
    _wtaxRuleText(d.wtaxTaxable) + (notes.length ? ' ' + notes.join(' ') : '') + saveNote;
}
/* A417 — the backend that is running still adds incentives into gross pay. Saving now would put them back, so
   it is said here and Save Pay waits for the paste. */
function _incStaleNotice(cutoff) {
  if (!_incBackendStale(cutoff)) return '';
  return `<div class="dh-banner bad">
      <strong>Paste Code.gs version ${_INC_MIN_CODE_VERSION} before saving this cutoff.</strong>
      From this cutoff incentives are paid outside payroll, but the backend that is running (version ${esc(String(_codeVersion))})
      still adds them into gross pay. Paste <code>apps-script/Code.gs</code>, redeploy, then click Load again.
    </div>`;
}

/* A409 — said once above the grid when the approvals could not be read: the tax then stays at the
   saved figures, and nobody should mistake that for "no tax due". */
function _wtaxNotice(cutoff) {
  if ((cutoff === 'A' ? _cutoffStateA : _cutoffStateB) !== 'unknown') return '';
  return `<div class="dh-banner warn">
      <strong>Withholding tax shows the saved figures.</strong>
      The page could not check whether this cutoff is approved, so it did not work the tax out.
      Click Load again.
    </div>`;
}

// ── Save Register ─────────────────────────────────────────────
async function saveRegister(cutoff, submitting) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  if (_incBackendStale(cutoff)) {   // A417 — see _incStaleNotice
    alert('Paste Code.gs version ' + _INC_MIN_CODE_VERSION + ' first: the backend that is running still adds incentives into gross pay.');
    return false;
  }
  const period   = _currentYear + '-' + _currentMonth + '-' + cutoff;
  const hoursMap  = cutoff === 'A' ? _hoursA : _hoursB;
  const registerMap = cutoff === 'A' ? _registerA : _registerB;

  const rows = _employees.map(emp => {
    /* A229 — one definition of the earnings half. The statutory defaults must match exactly what was
       displayed, so saving never changes a number on screen — both this and the grid read
       the one _payDeductions. The incentive is NOT sent: the server recomputes it from the
       ledger and discards anything the client claims.
       A275 — the salary deduction is not sent either, and for a stronger reason: it is a function of
       the five deductions below it and of every posting ever made, so the browser has no way to know
       it. The server computes it here and the grid reads it back. */
    const e = _payEarnings(emp, cutoff);
    const saved = registerMap[e.empName] || {};
    const d = _payDeductions(emp, cutoff);        // A260 — one definition, and computed once

    return {
      employee:    e.empName,
      basicPay:    e.basicPay,
      holidayPay:  e.holidayPay,
      otPay:       e.otPay,
      otherIncome: e.otherIncome,
      pagibig:     d.pagibig,
      sss:         d.sss,
      philhealth:  d.philhealth,
      advances:    saved.advances   || 0,
      wtax:        d.wtax           || 0      // A409 — the worked-out tax the grid shows, not a typed one
    };
  });

  try {
    const res = await apiSavePayrollRegister(period, rows);
    if (!res.success) { alert('Error saving pay register: ' + (res.message || 'Unknown error')); return false; }
    /* A431 — this cutoff is waiting for Management and its figures just changed: they can only approve
       what they were sent (Code.gs 11 refuses the approval otherwise), so say it now, and keep it on screen. */
    if (res.resubmit && !submitting) {
      const say = 'Saved. This cutoff is waiting for Management\'s approval and its figures changed: press Submit for Approval again, or it cannot be approved.';
      if (typeof hxToast === 'function') hxToast(say, { tone: 'warn', title: 'Submit it again' }); else alert(say);
    }
  } catch (err) {
    alert('Error saving pay register: ' + err.message);
    return false;
  }

  // Reload saved state back into memory so edits reflect what's actually stored
  try {
    await _refreshRegister(cutoff);
    renderPayGrid(cutoff);
  } catch (e) { /* non-critical */ }

  const msgEl = document.getElementById('savePay' + cutoff + 'Msg');
  msgEl.style.display = 'inline';
  setTimeout(() => { msgEl.style.display = 'none'; }, 2000);
  return true;   // A275 — submitCutoffForApproval depends on knowing this landed
}

// ── Export to PDF ─────────────────────────────────────────────
/* A261 — this DOWNLOADS a PDF, which is what the button has always claimed to do.
   It used to open a blank tab, write the document into it and call window.print(). That is a print
   dialog, not an export: nothing reaches the user's folder unless they then choose "Save as PDF",
   and if the popup or the injected script is blocked they are left looking at a tab of HTML with no
   idea what went wrong. The payslips have downloaded properly since A178 through _renderPayslipPdf;
   this now uses the same path, with the cutoff document's own stylesheet.

   The snapshot HTML itself is UNTOUCHED — it is what submitCutoffForApproval sends to Management,
   so the styles and body are read out of it rather than the builder being restructured. */
function exportCutoff(cutoff) {
  const built = _buildCutoffHtml(cutoff);
  if (!built) return;
  const css  = (built.html.match(/<style>([\s\S]*?)<\/style>/i) || [, ''])[1];
  const body = (built.html.match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [, ''])[1];
  if (!body) { alert('Could not build the payroll document — nothing to export.'); return; }
  const safe = (built.period || 'payroll').replace(/[^A-Za-z0-9._-]+/g, '-');
  _renderPayslipPdf(body, 'Payroll_' + safe + '.pdf', true, {
    css: css,
    /* Wide enough that the timesheet's date columns lay out at their natural width — the page is
       then sized from the RENDERED width, so a wider cutoff simply produces a wider page instead of
       a cropped one. */
    bodyPx: 1400,
    fitContent: true,     // a wider cutoff makes a wider page rather than a cropped one
    what: 'payroll'
  });
}

// ── Submit for Approval ───────────────────────────────────────
/* A275 — SAVE BEFORE YOU SUBMIT.
 *
 * _buildCutoffHtml reads the in-memory register, and this snapshot becomes the PDF that Management
 * signs and Drive archives. Nothing forced the register to have been SAVED first, so a director who
 * edited a cell and hit Submit sent a document that did not match the stored register — the approved
 * PDF and the books disagreed, with no sign of it anywhere.
 *
 * A275 makes that worse if left alone: the salary-deduction figure is computed on the server during
 * the save, so an unsaved period would submit a document with the deduction missing entirely and then
 * bank money that the signed page never showed. So the save happens first, the register is re-read,
 * and only then is the snapshot built. */
async function submitCutoffForApproval(cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return; }
  const btn = document.getElementById('submitApproval' + cutoff + 'Btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving register...'; }
  const saved = await saveRegister(cutoff, true);
  if (!saved) {
    if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
    return;   // saveRegister has already said why
  }
  const built = _buildCutoffHtml(cutoff);
  if (!built) { if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; } return; }
  if (!(await hxConfirm('Submit ' + built.cutoffLabel + ' (' + built.period + ') to Management for approval?'))) {
    if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
    return;
  }
  const session = (typeof getSession === 'function') ? getSession() : null;
  const submittedBy = (session && (session.name || session.username)) || 'Director';
  if (btn) { btn.disabled = true; btn.textContent = 'Submitting...'; }
  try {
    const res = await apiSubmitPayrollForApproval({
      period: built.period,
      cutoffLabel: built.cutoffLabel,
      submittedBy: submittedBy,
      totals: built.totals,
      snapshotHtml: built.html
    });
    if (res && res.success) {
      if (btn) btn.textContent = 'Submitted ✓';
      alert('Submitted to Management for approval.');
    } else {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
      alert('Submit failed: ' + ((res && res.message) || 'unknown error'));
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
    alert('Error: ' + err.message);
  }
}

function _buildCutoffHtml(cutoff) {
  if (!_currentYear || !_currentMonth) { alert('Load a period first.'); return null; }

  const monthName = new Date(_currentYear, parseInt(_currentMonth) - 1, 1)
    .toLocaleString('default', { month: 'long' });
  const cutoffLabel = cutoff === 'A' ? '1st Cutoff' : '2nd Cutoff';
  const hoursMap    = cutoff === 'A' ? _hoursA : _hoursB;
  const registerMap = cutoff === 'A' ? _registerA : _registerB;
  const dates       = _buildDateRange(cutoff);
  const company     = 'HI-ESCORP';
  const period      = _currentYear + '-' + _currentMonth + '-' + cutoff;
  const employerShareEl = document.getElementById('employerShare' + cutoff);
  const employerShare = employerShareEl ? (parseFloat(employerShareEl.value) || 0) : 0;

  const p = v => '₱' + (Number(v)||0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* A259 — the approval document must SHOW which days were holidays, or an approver is asked to
     sign off a Holiday Pay figure with nothing on the page explaining where it came from. */
  const calS = _holidayMap(cutoff);
  let tsHead = `<tr><th>Employee</th>`;
  dates.forEach(dt => {
    const t = calS[dt.dateStr] || '';
    const mark = t === _HOL_REG ? '<br><span style="font-size:8px;">REG 200%</span>'
               : t === _HOL_SPE ? '<br><span style="font-size:8px;">SPE 130%</span>' : '';
    tsHead += `<th${dt.isSunday ? ' class="sun"' : ''}>${dt.label}${mark}</th>`;
  });
  tsHead += `<th>Reg Hrs</th><th>OT Hrs</th><th>Hol Hrs</th><th>Basic Pay</th><th>Holiday Pay</th><th>OT Pay</th></tr>`;

  let tsBody = '';
  let totReg = 0, totOT = 0, totHol = 0, totBasic = 0, totHolPay = 0, totOTPay = 0;

  _employees.forEach(emp => {
    emp = _empAt(emp, cutoff);                      // A440 — the salary of this cutoff
    const empName = emp.lastName + ', ' + emp.firstName;
    /* A259 — DEFECT FIX, the third copy of it. This split reg/OT with Math.min(hrs,8) regardless of
       the day type, so the approval document would have shown Basic Pay for hours the payslip and
       the register pay as Holiday — the one page an approver signs. It now reads the same
       _payEarnings as everything else. */
    const te = _payEarnings(emp, cutoff);

    /* A260 — an approver reading this timesheet must not be left wondering why a manager's Basic
       Pay does not follow from the hours beside it. */
    let row = `<tr><td class="name">${empName}${_isFixedPay(emp)
      ? ' <span style="font-size:8px;font-weight:700;">FIXED</span>' : ''}</td>`;
    dates.forEach(dt => {
      const key  = empName + '|' + dt.dateStr;
      const hrs  = parseFloat((hoursMap[key] || {}).hours) || 0;
      row       += dt.isSunday
        ? `<td class="sun">—</td>`
        : `<td class="num">${hrs > 0 ? hrs : ''}</td>`;
    });
    totReg    += te.regHrs;    totOT     += te.otHrs;    totHol    += te.holidayHrs;
    totBasic  += te.basicPay;  totHolPay += te.holidayPay; totOTPay += te.otPay;
    row += `<td class="num">${te.regHrs     > 0 ? te.regHrs.toFixed(1)     : '—'}</td>
            <td class="num">${te.otHrs      > 0 ? te.otHrs.toFixed(1)      : '—'}</td>
            <td class="num">${te.holidayHrs > 0 ? te.holidayHrs.toFixed(1) : '—'}</td>
            <td class="num">${p(te.basicPay)}</td>
            <td class="num">${te.holidayPay > 0 ? p(te.holidayPay) : '—'}</td>
            <td class="num">${te.otHrs      > 0 ? p(te.otPay)      : '—'}</td></tr>`;
    tsBody += row;
  });

  tsBody += `<tr class="total">
    <td colspan="${dates.length + 1}">TOTAL</td>
    <td class="num">${totReg.toFixed(1)}</td>
    <td class="num">${totOT.toFixed(1)}</td>
    <td class="num">${totHol.toFixed(1)}</td>
    <td class="num">${p(totBasic)}</td>
    <td class="num">${totHolPay > 0 ? p(totHolPay) : '—'}</td>
    <td class="num">${totOTPay > 0 ? p(totOTPay) : '—'}</td>
  </tr>`;

  let prBody = '';
  let gBasic=0,gHol=0,gOT=0,gOther=0,gInc=0,gGross=0,gPag=0,gSSS=0,gPHIC=0,gAdv=0,gWTax=0,gDed=0,gNet=0,gSalDed=0;
  let employeeCount = 0;
  /* A398 — each incentive by its type. The register cell names the types under the amount, and the
     table under the register lists every one with what it is for, so an approver can see what each
     peso of the Incentive column is. */
  const ex = v => hxEscBlank(v);
  let incBody = '';
  /* A412 — the withholding tax, worked through for each person who pays it, so an approver can follow
     the figure from gross pay to the BIR bracket instead of trusting a bare WTax column. */
  let taxBody = '', taxCount = 0;
  /* A417 — from the cutover the register has no Incentive column (none of it is in this pay), and the
     incentives are listed apart, with whether accounting has recorded them in Expenses yet. */
  const incOut = !_incInPayrollCut(cutoff);
  let incOutBody = '', gIncOut = 0;

  _employees.forEach(emp => {
    emp = _empAt(emp, cutoff);                      // A440 — the salary of this cutoff
    const e = _payEarnings(emp, cutoff);            // A229 — one definition of the earnings half
    const empName = e.empName;
    const basicPay = e.basicPay, holidayPay = e.holidayPay, otPay = e.otPay;
    const otherIncome = e.otherIncome, incentive = e.incentive, grossPay = e.grossPay;
    const regHrs = e.regHrs, otHrs = e.otHrs;
    const saved       = registerMap[empName] || {};
    // A260 — one definition, so the page management signs cannot disagree with the payslip.
    const dd = _payDeductions(emp, cutoff);
    const pagibig = dd.pagibig, sss = dd.sss, philhealth = dd.philhealth;
    const advances    = saved.advances   || 0;
    const wtax        = dd.wtax          || 0;      // A409 — the same worked-out tax as the grid
    const salaryDed   = dd.salaryDeduction || 0;      // A275 — server-set during the register save
    const totalDed    = pagibig + sss + philhealth + advances + wtax + salaryDed;
    const netPay      = grossPay - totalDed;

    employeeCount++;
    gBasic+=basicPay; gHol+=holidayPay; gOT+=otPay; gOther+=otherIncome; gInc+=incentive;
    gGross+=grossPay; gPag+=pagibig; gSSS+=sss; gPHIC+=philhealth;
    gAdv+=advances; gWTax+=wtax; gDed+=totalDed; gNet+=netPay; gSalDed+=salaryDed;

    const incItems = incentive > 0 ? _incentiveItemsFor(empName, cutoff) : [];   // A398
    if (e.incentiveOutside > 0) {                                                    // A417
      _incentiveItemsFor(empName, cutoff).forEach(it => {
        gIncOut += it.amount;
        incOutBody += `<tr><td class="name">${ex(empName)}</td><td>${ex(it.category)}</td>
          <td class="why">${it.reason ? ex(it.reason) : '—'}</td><td class="num">${p(it.amount)}</td></tr>`;
      });
    }
    const incTypes = _incentiveLinesFor(empName, cutoff).map(l => ex(l.category)).join('<br>');   // one type a line
    incItems.forEach(it => {
      incBody += `<tr><td class="name">${ex(empName)}</td><td>${ex(it.category)}</td>
        <td class="why">${it.reason ? ex(it.reason) : '—'}</td><td class="num">${p(it.amount)}</td></tr>`;
    });
    if (wtax > 0) {                                                       // A412
      taxCount++;
      const contrib = (pagibig - (dd.wtaxPagibigExcess || 0)) + sss + philhealth;
      const freeBonus = (dd.wtaxBenefits && dd.wtaxBenefits.free) || 0;
      const br = _wtaxBracket(dd.wtaxTaxable);
      const how = !dd.wtaxAuto ? 'As saved'
        : br ? (br.base ? p(br.base) + ' + ' : '') + Math.round(br.rate * 100) + '% over ' + p(br.over) : '—';
      taxBody += `<tr><td class="name">${ex(empName)}</td>
        <td class="num">${p(grossPay)}</td>
        <td class="num">${contrib > 0 ? '−' + p(contrib) : '—'}</td>
        <td class="num">${freeBonus > 0 ? '−' + p(freeBonus) : '—'}</td>
        <td class="num">${p(dd.wtaxTaxable)}</td>
        <td>${how}</td>
        <td class="num bold">${p(wtax)}</td></tr>`;
    }

    prBody += `<tr>
      <td class="name">${empName}</td>
      <td class="num">${p(basicPay)}</td>
      <td class="num">${holidayPay > 0 ? p(holidayPay) : '—'}</td>
      <td class="num">${otPay > 0 ? p(otPay) : '—'}</td>
      <td class="num">${otherIncome > 0 ? p(otherIncome) : '—'}</td>
      ${incOut ? '' : `<td class="num">${incentive > 0 ? p(incentive) + (incTypes ? `<div class="inc-type">${incTypes}</div>` : '') : '—'}</td>`}
      <td class="num bold">${p(grossPay)}</td>
      <td class="num">${pagibig > 0 ? p(pagibig) : '—'}</td>
      <td class="num">${sss > 0 ? p(sss) : '—'}</td>
      <td class="num">${philhealth > 0 ? p(philhealth) : '—'}</td>
      <td class="num">${advances > 0 ? p(advances) : '—'}</td>
      <td class="num">${salaryDed > 0 ? p(salaryDed) : '—'}</td>
      <td class="num">${wtax > 0 ? p(wtax) : '—'}</td>
      <td class="num">${p(totalDed)}</td>
      <td class="num bold green">${p(netPay)}</td>
    </tr>`;
  });

  prBody += `<tr class="total">
    <td>TOTAL</td>
    <td class="num">${p(gBasic)}</td>
    <td class="num">${gHol > 0 ? p(gHol) : '—'}</td>
    <td class="num">${gOT > 0 ? p(gOT) : '—'}</td>
    <td class="num">${gOther > 0 ? p(gOther) : '—'}</td>
    ${incOut ? '' : `<td class="num">${gInc > 0 ? p(gInc) : '—'}</td>`}
    <td class="num bold">${p(gGross)}</td>
    <td class="num">${p(gPag)}</td>
    <td class="num">${p(gSSS)}</td>
    <td class="num">${p(gPHIC)}</td>
    <td class="num">${gAdv > 0 ? p(gAdv) : '—'}</td>
    <td class="num">${gSalDed > 0 ? p(gSalDed) : '—'}</td>
    <td class="num">${gWTax > 0 ? p(gWTax) : '—'}</td>
    <td class="num">${p(gDed)}</td>
    <td class="num bold green">${p(gNet)}</td>
  </tr>`;

  let prevMonth = parseInt(_currentMonth) - 1, prevYear = _currentYear;
  if (prevMonth === 0) { prevMonth = 12; prevYear--; }
  const prevName = new Date(prevYear, prevMonth - 1, 1).toLocaleString('default', { month: 'long' });
  const dateRangeA = `${prevName} 26, ${prevYear} – ${monthName} 10, ${_currentYear}`;
  const dateRangeB = `${monthName} 11–25, ${_currentYear}`;
  const dateRange  = cutoff === 'A' ? dateRangeA : dateRangeB;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${company} Payroll — ${monthName} ${_currentYear} ${cutoffLabel}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: Arial, sans-serif; font-size: 9pt; color: #111; background: #fff; padding: 12mm 10mm; }
  h1 { font-size: 13pt; text-align: center; margin-bottom: 2px; }
  .subtitle { font-size: 9pt; text-align: center; color: #555; margin-bottom: 12px; }
  h2 { font-size: 10pt; margin: 14px 0 6px; border-bottom: 1.5px solid #333; padding-bottom: 3px; }
  table { width: 100%; border-collapse: collapse; font-size: 8pt; }
  th { background: #1e3a5f; color: #fff; padding: 4px 5px; text-align: left; white-space: nowrap; }
  th.num, td.num { text-align: right; }
  td { padding: 3px 5px; border-bottom: 1px solid #ddd; white-space: nowrap; }
  tr:nth-child(even) td { background: #f5f8ff; }
  tr.total td { font-weight: bold; border-top: 2px solid #333; background: #eef2ff !important; }
  td.sun, th.sun { color: #999; background: #f5f5f5 !important; }
  td.bold { font-weight: bold; }
  td.green { color: #16612a; font-weight: bold; }
  td.name { min-width: 120px; }
  .inc-type { font-size: 6.5pt; color: #555; font-weight: normal; line-height: 1.3; }
  h3 { font-size: 9pt; margin: 10px 0 4px; }
  table.incentives { width: auto; min-width: 520px; }
  table.incentives td.why { white-space: normal; max-width: 320px; }
  table.wtax { width: auto; min-width: 640px; }
  .note { font-size: 7.5pt; color: #555; margin-top: 4px; max-width: 640px; line-height: 1.4; }
  table.summary { width: 360px; margin-top: 4px; }
  table.summary td { border-bottom: 1px solid #e5e7eb; }
  table.summary tr.total td { font-weight: bold; border-top: 2px solid #333; background: #eef2ff !important; }
  .sig-block { margin-top: 30px; display: flex; gap: 40px; }
  .sig-line { flex: 1; border-top: 1px solid #333; padding-top: 4px; font-size: 8pt; text-align: center; }
  .meta { font-size: 7.5pt; color: #777; text-align: right; margin-top: 4px; }
  @media print {
    body { padding: 8mm 6mm; }
    @page { size: landscape; margin: 8mm; }
  }
</style>
</head>
<body>
<h1>${company} — Payroll ${cutoffLabel}</h1>
<div class="subtitle">${monthName} ${_currentYear} &nbsp;|&nbsp; ${dateRange}</div>

<h2>Section 1 — Timesheet (Hours Worked)</h2>
<table>
  <thead>${tsHead}</thead>
  <tbody>${tsBody}</tbody>
</table>

<h2>Section 2 — Payroll Register</h2>
<table>
  <thead>
    <tr>
      <th>Employee</th>
      <th>Basic Pay</th><th>Hol. Pay</th><th>OT Pay</th><th>Other Inc.</th>${incOut ? '' : '<th>Incentive</th>'}
      <th>Gross Pay</th>
      <th>Pag-IBIG</th><th>SSS</th><th>PhilHealth</th><th>Advances</th><th>Salary Ded.</th><th>WTax</th>
      <th>Total Ded.</th><th>Net Pay</th>
    </tr>
  </thead>
  <tbody>${prBody}</tbody>
</table>
${incBody ? `
<h3>Incentives by type</h3>
<table class="incentives">
  <thead><tr><th>Employee</th><th>Type</th><th>What it is for</th><th class="num">Amount</th></tr></thead>
  <tbody>${incBody}<tr class="total"><td colspan="3">TOTAL</td><td class="num">${p(gInc)}</td></tr></tbody>
</table>` : ''}
${incOutBody ? `
<h3>Incentives paid outside payroll</h3>
<table class="incentives">
  <thead><tr><th>Employee</th><th>Type</th><th>What it is for</th><th class="num">Amount</th></tr></thead>
  <tbody>${incOutBody}<tr class="total"><td colspan="3">TOTAL (not in this payroll)</td><td class="num">${p(gIncOut)}</td></tr></tbody>
</table>
<div class="note">From the 2nd cutoff of November 2026 incentives are not paid through payroll: they are not in Gross Pay, Net Pay or the
  withholding tax above.</div>` : ''}

<h3>Withholding tax</h3>
${taxBody ? `<table class="wtax">
  <thead><tr><th>Employee</th><th class="num">Gross Pay</th><th class="num">Less Pag-IBIG, SSS, PhilHealth</th>
    <th class="num">Less tax-free bonus</th><th class="num">Taxable Pay</th><th>BIR semi-monthly table</th><th class="num">WTax</th></tr></thead>
  <tbody>${taxBody}<tr class="total"><td colspan="6">TOTAL WITHHOLDING TAX (remit to BIR)</td><td class="num">${p(gWTax)}</td></tr></tbody>
</table>
<div class="note">Taxable pay is gross pay less the mandatory Pag-IBIG (up to ₱200), SSS and PhilHealth, and less bonuses
  still under ₱90,000 for the year. Fixed salaries take no withholding tax. Anyone else not listed has taxable pay of ₱10,417 or less this cutoff.</div>`
: `<div class="note">No withholding tax this cutoff: no one's taxable pay is over ₱10,417.</div>`}

<h2>Section 3 — Cutoff Cost Summary</h2>
<table class="summary">
  <tbody>
    <tr><td>Employees</td><td class="num">${employeeCount}</td></tr>
    <tr><td>Gross Pay (salaries expense)</td><td class="num">${p(gGross)}</td></tr>
    <tr><td>Total Deductions</td><td class="num">${p(gDed)}</td></tr>
    <tr><td>&nbsp;&nbsp;of which Withholding Tax (remit to BIR)</td><td class="num">${p(gWTax)}</td></tr>
    <tr><td>Net Pay (cash to employees)</td><td class="num green">${p(gNet)}</td></tr>
    <tr><td>Employer Share (SSS / PhilHealth / Pag-IBIG)</td><td class="num">${p(employerShare)}</td></tr>
    <tr class="total"><td>TOTAL PAYROLL COST (Gross + Employer Share)</td><td class="num bold">${p(gGross + employerShare)}</td></tr>
  </tbody>
</table>

<div class="sig-block">
  <div class="sig-line">Prepared by</div>
  <div class="sig-line">Checked by</div>
  <div class="sig-line">Approved by</div>
</div>
<div class="meta">Generated: ${new Date().toLocaleString()}</div>
</body>
</html>`;

  return {
    period: period,
    cutoffLabel: cutoffLabel,
    dateRange: dateRange,
    monthName: monthName,
    year: _currentYear,
    html: html,
    totals: {
      employeeCount: employeeCount,
      totalRegHours: totReg,
      totalOTHours: totOT,
      /* A259 — the approval record carried no holiday figure at all, so the totals stored against a
         submitted cutoff could not explain their own gross once holidays existed. */
      totalHolidayHours: totHol,
      totalHolidayPay: gHol,
      grossPay: gGross,
      totalDeductions: gDed,
      /* A275 — named in the totals for the same reason A259 added the holiday figure: an aggregate
         that cannot explain its own components is not an approval record. */
      totalSalaryDeductions: gSalDed,
      totalWithholdingTax: Math.round(gWTax * 100) / 100,   // A412 — what is to be remitted to the BIR for this cutoff
      withholdingTaxEmployees: taxCount,
      netPay: gNet,
      employerShare: employerShare,
      totalPayrollCost: gGross + employerShare
    }
  };
}

// ── Philippine statutory computation helpers ──────────────────
/* ── A229 — ONE definition of what an employee earns in a cutoff ────────────────────────────────
 *
 * The earnings arithmetic used to be copy-pasted at five call sites (the payslip, the on-screen grid,
 * the live per-row recompute, the save, and the export/approval snapshot). They agreed, but only by
 * luck — nothing made them agree, and adding a sixth earnings component to five places by hand is how
 * a payslip ends up disagreeing with the PDF it was printed from.
 *
 * ONLY THE EARNINGS HALF IS SHARED. The deduction half is deliberately left at each call site,
 * because those five sites are NOT identical there — they use four different default idioms
 * (`+(saved.advances !== undefined ? … : 0)`, a bare `saved.advances || 0`, and one with no default
 * at all). Folding those together would silently change behaviour while pretending to be a refactor.
 *
 * `statBase` is the pay before the incentive. It used to be what SSS and PhilHealth were computed
 * from (so a one-off bonus could not climb a bracket); since A309 those are fixed per-employee
 * amounts, and statBase stays only because `grossPay = statBase + incentive` — pay, the payslip
 * and the P&L still carry the incentive.
 */
function _incentiveFor(empName, cutoff) {
  const map = cutoff === 'A' ? _incentivesA : _incentivesB;
  return (map && map[empName]) || 0;
}

/* A398 — the TYPE of each incentive (the "What is it for" picked when it was added), so the payslip
   and the payroll PDF can say what the money is, not just how much. Read from the same ledger rows as
   _incentiveFor, so the lines always add up to the total it pays. Voided rows never print. The server
   lists newest first; these come out in the order they were given. */
function _incentiveItemsFor(empName, cutoff) {
  const rows = ((cutoff === 'A' ? _incentiveRowsA : _incentiveRowsB) || {})[empName] || [];
  return rows.slice().reverse()
    .filter(r => String(r.status || 'Active') !== 'Voided' && (parseFloat(r.amount) || 0) > 0)
    .map(r => ({ category: String(r.category || '').trim() || 'Other',
                 amount: parseFloat(r.amount) || 0, reason: String(r.reason || '').trim(),
                 expNo: String(r.expNo || '') }));                                  // A417
}
/* One line per type for the payslip: two Perfect Attendance entries print as one figure. */
function _incentiveLinesFor(empName, cutoff) {
  const out = [], at = {};
  _incentiveItemsFor(empName, cutoff).forEach(it => {
    if (!(it.category in at)) { at[it.category] = out.length; out.push({ category: it.category, amount: 0 }); }
    const l = out[at[it.category]];
    l.amount = Math.round((l.amount + it.amount) * 100) / 100;
  });
  return out;
}

/* Build both shapes for one cutoff from the handler's rows: the totals the pay maths reads, and the
   line items behind them. VOIDED ROWS ARE KEPT in the line items and excluded from the totals —
   the history has to show the mistake and the correction, but only live money may be paid. */
function _applyIncentives(cutoff, rows) {
  const totals = {}, byEmp = {};
  (rows || []).forEach(r => {
    const name = String(r.employee || '');
    if (!name) return;
    (byEmp[name] = byEmp[name] || []).push(r);
    if (String(r.status || 'Active') === 'Voided') return;
    totals[name] = (totals[name] || 0) + (parseFloat(r.amount) || 0);
  });
  if (cutoff === 'A') { _incentivesA = totals; _incentiveRowsA = byEmp; }
  else                { _incentivesB = totals; _incentiveRowsB = byEmp; }
}

/* ── Adding one ─────────────────────────────────────────────────────────────────────────────────
   This writes to the ledger IMMEDIATELY, on its own round trip — it is not staged into the register
   payload the way a deduction edit is. That is deliberate: money somebody has been promised should
   not depend on remembering to press "Save Pay" afterwards. */
let _incAddCutoff = 'A';
let _incAddEmp = '';

function openIncentiveAdd(empName, cutoff) {
  _incAddCutoff = cutoff; _incAddEmp = empName;
  document.getElementById('incAddTitle').textContent = 'Add incentive — ' + empName;
  document.getElementById('incAddPeriod').textContent =
    (cutoff === 'A' ? '1st' : '2nd') + ' cutoff · ' + _currentYear + '-' + _currentMonth;
  document.getElementById('incAmount').value = '';
  document.getElementById('incCategory').value = 'Performance Bonus';
  document.getElementById('incReason').value = '';
  document.getElementById('incAddMsg').textContent = '';
  // A417 — say where the money goes now
  const note = document.getElementById('incAddOut');
  if (note) note.style.display = _incInPayrollCut(cutoff) ? 'none' : '';
  document.getElementById('incAddOverlay').classList.add('open');
  setTimeout(() => { const a = document.getElementById('incAmount'); if (a) a.focus(); }, 50);
}
function closeIncentiveAdd() { document.getElementById('incAddOverlay').classList.remove('open'); }

async function saveIncentiveAdd() {
  const msg = document.getElementById('incAddMsg');
  const amount = parseFloat(document.getElementById('incAmount').value) || 0;
  if (!(amount > 0)) { msg.textContent = 'Enter an amount greater than zero.'; return; }
  const btn = document.getElementById('incSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  try {
    const res = await apiSavePayrollIncentive({
      period: _currentYear + '-' + _currentMonth + '-' + _incAddCutoff,
      employee: _incAddEmp,
      amount: amount,
      category: document.getElementById('incCategory').value,
      reason: document.getElementById('incReason').value,
      actorName: _eeActor()
    });
    if (!res || !res.success) throw new Error((res && res.message) || 'Save failed.');
    closeIncentiveAdd();
    await _refreshIncentives(_incAddCutoff);
  } catch (e) {
    msg.textContent = e.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Add incentive'; }
  }
}

/** Re-read one cutoff's ledger and repaint that grid. Also refreshes the recent panel. */
async function _refreshIncentives(cutoff) {
  const period = _currentYear + '-' + _currentMonth + '-' + cutoff;
  const res = await apiGetPayrollIncentives({ period: period });
  _applyIncentives(cutoff, (res && res.data) || []);
  renderPayGrid(cutoff);
  if (typeof loadRecentIncentives === 'function') loadRecentIncentives();
}

async function voidIncentive(incentiveId, cutoff, expNo) {
  const warn = expNo ? '\n\nIt was already recorded in Expenses as ' + expNo + ' — ask admin or the director to remove that expense.' : '';
  if (!(await hxConfirm('Void this incentive?\n\nIt stops being paid, but stays in the employee\'s history as a record that it was given and then withdrawn.' + warn, { ok: 'Void', danger: true }))) return;
  try {
    const res = await apiVoidPayrollIncentive(incentiveId, _eeActor());
    if (!res || !res.success) throw new Error((res && res.message) || 'Void failed.');
    await _refreshIncentives(cutoff);
    // The open history modal, if any, is re-rendered by its own caller below.
    if (document.getElementById('ihOverlay').classList.contains('open') && _ihEmpName) {
      openIncentiveHistoryByName(_ihEmpName);
    }
  } catch (e) { alert(e.message); }
}

/* A259 — EARNINGS, INCLUDING HOLIDAYS. Walks the cutoff's DATES rather than only the hours rows,
   because a regular holiday nobody worked still has to be paid and has no hours row to find.

     Regular Holiday, worked     hrs x hourly x 2.00
     Regular Holiday, NOT worked          dailyRate  (the entitlement; no hours exist to multiply)
     Special Non-Working, worked  hrs x hourly x 1.30
     Special Non-Working, not     nothing — no work, no pay
     ordinary day                 min(hrs,8) regular, the rest at 1.25

   Hours on a holiday are paid at the flat premium with no 8-hour split, which is what the original
   x2 code did and what the user confirmed. `holidayHrs` and `holidayPay` keep their old meaning as
   the COMBINED totals, so the payslip, the pay grid, the approval snapshot and saveRegister all keep
   working untouched; the breakdown rides alongside for the payslip that wants to name the rates. */
function _payEarnings(emp, cutoff) {
  emp = _empAt(emp, cutoff);                             // A440 — the salary of this cutoff
  const empName = emp.lastName + ', ' + emp.firstName;
  const hourlyRate = emp.dailyRate / 8;
  const hoursMap = cutoff === 'A' ? _hoursA : _hoursB;

  /* A260 — A FIXED SALARY IS THE WHOLE EARNING. Hours may still be recorded for attendance and
     simply do not affect pay, and EVERY holiday figure is forced to zero rather than left
     uncomputed: a fixed salary already covers the holiday, so a premium on top would pay it twice,
     and the pay grid and approval document print holidayPay directly. */
  if (_isFixedPay(emp)) {
    const fixed = _fixedAmount(emp);
    /* Attendance is still recorded for a fixed employee, and the payslip must not claim they worked
       nothing. `recordedHrs` is shown in the Hours Worked block and used NOWHERE in the arithmetic —
       reporting 0.0 hrs to someone who worked eight is a false statement on a document they keep. */
    let recordedHrs = 0;
    _buildDateRange(cutoff).forEach(dt => {
      recordedHrs += parseFloat((hoursMap[empName + '|' + dt.dateStr] || {}).hours) || 0;
    });
    const otherIncomeF = cutoff === 'B' ? (emp.otherIncome || 0) : 0;
    const incAllF = _incentiveFor(empName, cutoff);
    const incentiveF = _incInPayrollCut(cutoff) ? incAllF : 0;     // A417 — paid outside payroll from the cutover
    const statBaseF = fixed + otherIncomeF;
    return {
      empName, hourlyRate, regHrs: 0, otHrs: 0, holidayHrs: 0,
      basicPay: fixed, holidayPay: 0, otPay: 0,
      otherIncome: otherIncomeF, incentive: incentiveF, incentiveOutside: incAllF - incentiveF,
      regHolHrs: 0, regHolPay: 0, speHolHrs: 0, speHolPay: 0,
      unworkedHolDays: 0, unworkedHolPay: 0,
      isFixed: true, fixedAmount: fixed, recordedHrs,
      statBase: statBaseF,
      grossPay: statBaseF + incentiveF
    };
  }

  let regHrs = 0, otHrs = 0;
  let regHolHrs = 0, regHolPay = 0, speHolHrs = 0, speHolPay = 0;
  let unworkedHolDays = 0, unworkedHolPay = 0;

  _buildDateRange(cutoff).forEach(dt => {
    const entry = hoursMap[empName + '|' + dt.dateStr];
    const hrs = parseFloat((entry || {}).hours) || 0;
    const type = _dayTypeFor(cutoff, dt.dateStr, entry);
    if (type === _HOL_REG) {
      if (hrs > 0) { regHolHrs += hrs; regHolPay += hrs * hourlyRate * _RATE_HOL_REG; }
      else { unworkedHolDays += 1; unworkedHolPay += emp.dailyRate; }
    } else if (type === _HOL_SPE) {
      if (hrs > 0) { speHolHrs += hrs; speHolPay += hrs * hourlyRate * _RATE_HOL_SPE; }
    } else {
      regHrs += Math.min(hrs, 8);
      otHrs  += Math.max(hrs - 8, 0);
    }
  });

  /* A holiday row outside the rendered range would otherwise be dropped silently. There should be
     none — the grid only writes dates it drew — but a stale row from an edited cutoff definition
     must still be paid as ordinary time rather than vanish from the total. */
  const seen = {};
  _buildDateRange(cutoff).forEach(dt => { seen[dt.dateStr] = 1; });
  Object.keys(hoursMap).forEach(key => {
    if (!key.startsWith(empName + '|')) return;
    const d = key.slice(empName.length + 1);
    if (seen[d]) return;
    const hrs = parseFloat(hoursMap[key].hours) || 0;
    regHrs += Math.min(hrs, 8);
    otHrs  += Math.max(hrs - 8, 0);
  });

  const holidayHrs = regHolHrs + speHolHrs;
  const basicPay = regHrs * hourlyRate;
  const holidayPay = regHolPay + speHolPay + unworkedHolPay;
  const otPay = otHrs * hourlyRate * _RATE_OT;
  // Other Income is the STANDING allowance on the employee row, and it is 2nd-cutoff only. Untouched.
  const otherIncome = cutoff === 'B' ? (emp.otherIncome || 0) : 0;
  const incAll = _incentiveFor(empName, cutoff);
  const incentive = _incInPayrollCut(cutoff) ? incAll : 0;           // A417 — paid outside payroll from the cutover
  const statBase = basicPay + holidayPay + otPay + otherIncome;
  return {
    empName, hourlyRate, regHrs, otHrs, holidayHrs,
    basicPay, holidayPay, otPay, otherIncome, incentive, incentiveOutside: incAll - incentive,
    // A259 — the breakdown behind `holidayPay`, so a payslip can name the rate it actually applied
    regHolHrs, regHolPay, speHolHrs, speHolPay, unworkedHolDays, unworkedHolPay,
    isFixed: false, fixedAmount: 0, recordedHrs: 0,                              // A260
    statBase,                       // pay before the incentive (A309: no longer drives SSS / PhilHealth)
    grossPay: statBase + incentive  // what the employee is actually paid
  };
}

/* ── A260 — ONE definition of what is deducted from an employee in a cutoff ─────────────────────
 *
 * This arithmetic was copy-pasted at FOUR call sites — the payslip, the on-screen grid, the register
 * save and the approval snapshot — which is the same shape as the defect A259 had to fix in three
 * places for hours. It is also exactly where the fixed-salary waiver applies, and waiving it in
 * three of four would put a deduction on the payslip that the register does not have.
 *
 * A FIXED-SALARY employee takes no statutory contribution: Pag-IBIG, SSS and PhilHealth are zero.
 * A stored register override for those three is deliberately IGNORED rather than trusted — a figure
 * saved while the employee was still hourly would otherwise keep being deducted after the switch.
 * Cash advances are read exactly as before: an advance is a loan being repaid, which a pay type does
 * not change. A413 — a fixed salary takes NO withholding tax on an open cutoff (Neil's decision for
 * Neil Estur, Daisy Estur and John Steve Jepollo); an approved cutoff keeps whatever was saved and paid.
 *
 * A309 — THE STATUTORY SCHEDULE IS A RULE, NOT A TABLE. The company deducts Pag-IBIG on the 1st
 * cutoff only and SSS + PhilHealth on the 2nd only, at per-employee amounts kept on the employee
 * record (hdmfAmount / sssAmount / philhealthAmount, blank meaning 200 / 600 / 200). The old SSS
 * bracket table and the PhilHealth percentage were being typed over by hand every cutoff. A saved
 * register row still wins, so nothing saved or approved moves; and a new hire takes none of the
 * three in the month they were hired (_statutoryEligible). */
function _statutoryEligible(emp) {
  const hired = String((emp || {}).dateHired || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(hired)) return true;                        // no date → eligible now
  if (!_currentYear || !_currentMonth) return true;                      // no period loaded yet
  return (String(_currentYear) + '-' + String(_currentMonth).padStart(2, '0')) > hired;
}
function _payDeductions(emp, cutoff) {
  emp = _empAt(emp, cutoff);                             // A440 — and its contributions
  const empName = emp.lastName + ', ' + emp.firstName;
  const registerMap = cutoff === 'A' ? _registerA : _registerB;
  const saved = registerMap[empName] || {};
  const advances = +(saved.advances !== undefined ? saved.advances : 0);
  /* A275 — the SCHEDULE is never computed here. It depends on every posting ever made against the
     agreement and on whether the cutoff was approved, so the browser cannot know it and a guess
     would end up in the PDF Management signs. The server owns it, and this reads it back:

       • a saved cutoff  → salaryDeductionStored is the figure, full stop;
       • an unsaved one  → the server's projection for the period, shown as provisional.

     The one calculation done here is the AFFORDABILITY CAP, and only on the provisional path: the
     five deductions above are still being typed and have not reached the server, so it cannot know
     what is left to give. Capping the TOTAL is all Net Pay needs, and it lands on exactly the figure
     _sdAllocate arrives at server-side — that function distributes across agreements but still sums
     to min(total due, cap). So the preview and the save agree by construction. */
  const dueMap = cutoff === 'A' ? _sdDueA : _sdDueB;
  const due = dueMap[empName] || null;
  const stored = saved.salaryDeductionStored;
  const isStored = (stored !== undefined && stored !== null);

  if (_isFixedPay(emp)) {
    /* A260 — no statutory contribution, but a fixed-salary manager still repays what they bought:
       a deduction is a loan being repaid, which a pay type does not change. */
    const eF = _payEarnings(emp, cutoff);
    const bF = _taxFreeBenefits(empName, cutoff);                        // A411 — bonuses up to ₱90,000 a year
    const tF = _wtaxFor(cutoff, saved, eF.grossPay, bF.free, true);     // A413 — a fixed salary takes no withholding tax
    const wtax = tF.wtax;
    const sdF = isStored ? stored
      : _sdPreview((due && due.amount) || 0, eF.grossPay || 0, advances + wtax);
    return { pagibig: 0, sss: 0, philhealth: 0, advances, wtax,
             wtaxTaxable: tF.taxable, wtaxAuto: tF.auto, wtaxProvisional: tF.provisional, wtaxSaved: tF.saved,
             wtaxBenefits: bF, wtaxPagibigExcess: 0, wtaxExempt: tF.exempt,
             salaryDeduction: sdF, salaryDeductionLines: _sdLinesFor(saved, due, isStored),
             salaryDeductionProvisional: !isStored && sdF > 0,
             totalDed: advances + wtax + sdF };
  }
  const e = _payEarnings(emp, cutoff);
  const elig = _statutoryEligible(emp);                                   // A309
  const pagibig    = +(saved.pagibig    !== undefined ? saved.pagibig    : ((cutoff === 'A' && elig) ? (emp.hdmfAmount || 200) : 0));
  const sss        = +(saved.sss        !== undefined ? saved.sss        : ((cutoff === 'B' && elig) ? (emp.sssAmount || 600) : 0));
  const philhealth = +(saved.philhealth !== undefined ? saved.philhealth : ((cutoff === 'B' && elig) ? (emp.philhealthAmount || 200) : 0));
  /* A409/A411 — taxable pay: gross less the MANDATORY contributions (Pag-IBIG only up to ₱200) and
     the bonuses still under the year's ₱90,000. */
  const b = _taxFreeBenefits(empName, cutoff);
  const pagibigExcess = Math.max(0, pagibig - _PAGIBIG_MANDATORY);
  const t = _wtaxFor(cutoff, saved, e.grossPay, (pagibig - pagibigExcess) + sss + philhealth + b.free);
  const wtax = t.wtax;
  const salaryDeduction = isStored ? stored
    : _sdPreview((due && due.amount) || 0, e.grossPay || 0,
                 pagibig + sss + philhealth + advances + wtax);
  return { pagibig, sss, philhealth, advances, wtax,
           wtaxTaxable: t.taxable, wtaxAuto: t.auto, wtaxProvisional: t.provisional, wtaxSaved: t.saved,
           wtaxBenefits: b, wtaxPagibigExcess: pagibigExcess,
           salaryDeduction,
           salaryDeductionLines: _sdLinesFor(saved, due, isStored),
           salaryDeductionProvisional: !isStored && salaryDeduction > 0,
           totalDed: pagibig + sss + philhealth + advances + wtax + salaryDeduction };
}

/* A409 — one employee's withholding tax for one cutoff.
     open cutoff     → the BIR table on (gross − what the law does not tax), whatever was saved;
                       `provisional` when a saved row holds a different figure (Save applies it);
     anything else   → the saved figure, untouched (approved = paid; unknown / not loaded = can't tell).
   `taxable` is reported either way, for the tooltip. `nonTaxable` = the mandatory contributions plus
   the tax-free bonuses (A411). */
function _wtaxFor(cutoff, saved, grossPay, nonTaxable, exempt) {   // A413 — exempt: a fixed salary
  const state = cutoff === 'A' ? _cutoffStateA : _cutoffStateB;
  const savedTax = +(saved && saved.wtax !== undefined ? saved.wtax : 0) || 0;
  const taxable = Math.max(0, Math.round(((Number(grossPay) || 0) - (Number(nonTaxable) || 0)) * 100) / 100);
  if (state !== 'open') return { wtax: savedTax, taxable, auto: false, provisional: false, saved: savedTax, exempt: !!exempt };
  const wtax = exempt ? 0 : _wtaxSemiMonthly(taxable);
  const isSavedRow = !!(saved && saved.period);                      // a row the server returned
  return { wtax, taxable, auto: true, provisional: isSavedRow && Math.abs(savedTax - wtax) >= 0.005, saved: savedTax, exempt: !!exempt };
}

/* What to SHOW for a cutoff that has not been saved yet.
 *
 * Capped by what the pay can still bear, so the preview lands on the same figure the save will —
 * _sdAllocate distributes across agreements but still sums to min(total due, cap).
 *
 * WITH ONE EXCEPTION: gross is 0 until the hours are entered, and capping against that would hide
 * the deduction completely at exactly the moment someone opens the cutoff to check it is set up.
 * So with no pay yet, the scheduled amount is shown. Nothing is lost by it — the grid already prints
 * a negative net for a zero-hour employee, because the cutoff's statutory amounts apply regardless
 * of hours — and the save caps for real once there are hours behind it. */
function _sdPreview(scheduled, grossPay, otherDeductions) {
  if (!(scheduled > 0)) return 0;
  if (!(grossPay > 0)) return scheduled;
  return Math.min(scheduled, Math.max(0, grossPay - otherDeductions));
}

/** The per-agreement breakdown: the server's allocation once saved, the raw projection before. */
function _sdLinesFor(saved, due, isStored) {
  if (isStored) return saved.salaryDeductionLines || [];
  return (due && due.lines) || [];
}

// ── Formatting helpers ────────────────────────────────────────
function esc(value) { return hxEscBlank(value); }
/* A325 — a value as a quoted JS argument inside a double-quoted onclick. esc() alone inside '…' broke on
   an apostrophe: the browser decodes &#39; back to ' before the handler runs ("O'Neil" did nothing). */
function _jsArg(value) { return hxEsc(JSON.stringify(String(value == null ? '' : value))); }

function peso(value) {
  return '₱' + (Number(value) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

/* ── A285 · the spotlight + KPI tiles, computed from the DATA ──────────────────────────────────
   These used to be filled by an inline script that scraped the rendered tables with a
   MutationObserver and a 500ms poll, and read "Status" out of column 7 — which has been HDMF since
   the Pay Type column was added, so "Active employees" showed 0 for as long as anyone can remember.
   Now every figure comes from the same _payEarnings/_payDeductions the register itself is drawn
   from, and the count is a filter over _employees. Called at the end of renderEETable,
   renderPayGrid and render13thMonth, and when the employer-share field changes. */
let _kpiCutoff = null;   // the cutoff rendered last — what the spotlight is showing

function _updateKpis() {
  // Numbers count up when the page supplies dhSetNumber (its motion layer); a plain write otherwise.
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (typeof dhSetNumber === 'function') dhSetNumber(el, v); else el.textContent = v;
  };
  set('kpiActive', String(_employees.filter(e => String(e.status) === 'Active').length));
  const C = _kpiCutoff ? _payCutNow() : null;   // A444 — the cutoff on the switch, once a register has been drawn
  if (C && _currentYear && _currentMonth) {
    let gross = 0, ded = 0;
    _employees.forEach(emp => {
      gross += _payEarnings(emp, C).grossPay;
      ded   += _payDeductions(emp, C).totalDed;
    });
    const shareEl = document.getElementById('employerShare' + C);
    const share = shareEl ? (parseFloat(shareEl.value) || 0) : 0;
    const net = gross - ded;
    set('spotGross', peso(gross));
    set('spotDed', peso(ded));
    // A288 — gross + share: the approval document (:1669), the stored totalPayrollCost and the
    // Pulse trend all define total payroll cost this way; the rail used to say net + share.
    set('spotTotal', peso(gross + share));
    set('kpiNet', peso(net));
    set('kpiShare', peso(share));
    const tag = document.getElementById('spotTag');
    if (tag) tag.textContent = C === 'A' ? '1st cutoff' : '2nd cutoff';
    // A288 — the page's rail (composition bar) and the Pulse band listen; the numbers above stay the
    // only thing this function writes. Guarded: the test harness has no CustomEvent.
    if (typeof CustomEvent === 'function' && typeof document.dispatchEvent === 'function') {
      document.dispatchEvent(new CustomEvent('dh:kpis', { detail: {
        cutoff: C, gross, ded, net, share, total: gross + share,
        active: _employees.filter(e => String(e.status) === 'Active').length,
      } }));
    }
  }
  if (_thirteenthData.length) {
    set('kpi13', peso(_thirteenthData.reduce((s, r) => s + (Number(r.thirteenthMonth) || 0), 0)));
  }
}

// ═══════════════════════════════════════════════════════════════
// 13th Month Pay
// ═══════════════════════════════════════════════════════════════
let _thirteenthData = [];
let _thirteenthYear = null;
let _thirteenthNote = '';   // A431 — what the figures on screen are (dates, how many cutoffs are approved): printed and exported with them

function _initThirteenthYearSelector() {
  const sel = document.getElementById('thirteenthYear');
  if (!sel || sel.options.length > 0) return;
  /* A431 — a 13th month year is its 24 pay dates, 15 December … 30 November, so 26 November (the first
     day of the December 1st cutoff) opens the next one. On 20 Dec 2026 the year being earned is 2027. */
  const d = new Date(), m = d.getMonth();
  const now = d.getFullYear() + (m === 11 || (m === 10 && d.getDate() >= 26) ? 1 : 0);
  for (let y = now + 1; y >= now - 5; y--) {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y + ' (Dec ' + (y - 1) + ' – Nov ' + y + ')';
    if (y === now) opt.selected = true;
    sel.appendChild(opt);
  }
}

/* A425 — the tab opens on the imported checked file when the year has one (js/thirteenth-month.js,
   loaded the first time the tab is opened so the page's first paint does not carry it); the
   payroll-register figure below stays as the "From payroll" view, and is what shows if the script
   cannot load. */
function _m13Ready() {
  if (typeof m13LoadTab === 'function') return Promise.resolve(true);
  if (typeof loadLib !== 'function') return Promise.resolve(false);
  return loadLib('js/thirteenth-month.js').then(() => typeof m13LoadTab === 'function', () => false);
}
async function load13thMonth() {
  if (await _m13Ready()) return m13LoadTab();
  return _load13thFromPayroll();
}
async function m13Import() {
  if (await _m13Ready()) return m13PickFile();
  alert('The import could not load. Check the connection and try again.');
}
const _M13_PAYROLL_HEAD = '<tr><th>#</th><th>Last name</th><th>First name</th><th>Status</th><th class="num">Months worked</th><th class="num">Cutoffs</th><th class="num">Total basic pay (₱)</th><th class="num">13th month pay (₱)</th></tr>';
async function _load13thFromPayroll() {
  const table = document.getElementById('thirteenthTable');
  if (table && table.tHead) table.tHead.innerHTML = _M13_PAYROLL_HEAD;
  const sel = document.getElementById('thirteenthYear');
  const year = parseInt(sel ? sel.value : new Date().getFullYear(), 10);
  _thirteenthYear = year; _thirteenthNote = '';
  const body = document.getElementById('thirteenthBody');
  body.innerHTML = '<tr><td colspan="8" class="dh-empty">Computing 13th month pay…</td></tr>';
  try {
    const res = await fetchFromAPI({ action: 'get13thMonthPay', year: year }, { noCache: true });
    if (!res.success) throw new Error(res.message || 'Failed to compute');
    _thirteenthData = res.data || [];
    render13thMonth();
  } catch (err) {
    body.innerHTML = '<tr><td colspan="8" class="dh-error">' + esc(err.message) + '</td></tr>';
    document.getElementById('thirteenthFoot').innerHTML = '';
  }
}

function render13thMonth() {
  const body = document.getElementById('thirteenthBody');
  const foot = document.getElementById('thirteenthFoot');
  if (!_thirteenthData.length) {
    body.innerHTML = '<tr><td colspan="8" class="dh-empty">No payroll records for ' + _thirteenthYear + '.</td></tr>';
    foot.innerHTML = '';
    _updateKpis();                                   // A285
    return;
  }
  let totalBasic = 0, total13 = 0;
  body.innerHTML = _thirteenthData.map((r, i) => {
    totalBasic += r.totalBasicPay;
    total13    += r.thirteenthMonth;
    const statusCls = (r.status||'').toLowerCase() === 'active' ? 's-active' : 's-inactive';
    return '<tr>' +
      '<td>' + (i + 1) + '</td>' +
      '<td>' + esc(r.lastName) + '</td>' +
      '<td>' + esc(r.firstName) + '</td>' +
      '<td><span class="dh-badge ' + statusCls + '">' + esc(r.status) + '</span></td>' +
      '<td class="num">' + r.monthsWorked + '</td>' +
      '<td class="num">' + r.periodsCount + '</td>' +
      '<td class="num">' + peso(r.totalBasicPay) + '</td>' +
      '<td class="num dh-pos">' + peso(r.thirteenthMonth) + '</td>' +
      '</tr>';
  }).join('');
  foot.innerHTML = '<tr class="total-row">' +
    '<td colspan="6" class="num">TOTAL (' + _thirteenthData.length + ' employees)</td>' +
    '<td class="num">' + peso(totalBasic) + '</td>' +
    '<td class="num">' + peso(total13) + '</td>' +
    '</tr>';
  _updateKpis();                                     // A285
}

async function export13thMonthExcel() {
  if (!_thirteenthData.length) { alert('Nothing to export — load a year first.'); return; }
  if (typeof loadXLSX === 'function') await loadXLSX();
  if (typeof XLSX === 'undefined') { alert('Excel library failed to load.'); return; }
  const headers = ['#', 'Last Name', 'First Name', 'Status', 'Months Worked', 'Cutoffs', 'Total Basic Pay (PHP)', '13th Month Pay (PHP)'];
  const rows = _thirteenthData.map((r, i) => [
    i + 1, r.lastName, r.firstName, r.status, r.monthsWorked, r.periodsCount,
    Number(r.totalBasicPay.toFixed(2)), Number(r.thirteenthMonth.toFixed(2))
  ]);
  const totalBasic = _thirteenthData.reduce((s, r) => s + r.totalBasicPay, 0);
  const total13    = _thirteenthData.reduce((s, r) => s + r.thirteenthMonth, 0);
  rows.push(['', '', '', 'TOTAL', '', '', Number(totalBasic.toFixed(2)), Number(total13.toFixed(2))]);
  if (_thirteenthNote) rows.push([], [_thirteenthNote]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '13th Month ' + _thirteenthYear);
  XLSX.writeFile(wb, '13th-month-pay-' + _thirteenthYear + '.xlsx');
}

function print13thMonth() {
  if (!_thirteenthData.length) { alert('Nothing to print — load a year first.'); return; }
  let totalBasic = 0, total13 = 0;
  const rowsHtml = _thirteenthData.map((r, i) => {
    totalBasic += r.totalBasicPay;
    total13    += r.thirteenthMonth;
    return '<tr><td>' + (i+1) + '</td><td>' + esc(r.lastName) + '</td><td>' + esc(r.firstName) + '</td>' +
      '<td>' + esc(r.status) + '</td><td style="text-align:right;">' + r.monthsWorked + '</td>' +
      '<td style="text-align:right;">' + r.periodsCount + '</td>' +
      '<td style="text-align:right;">' + peso(r.totalBasicPay) + '</td>' +
      '<td style="text-align:right;font-weight:700;">' + peso(r.thirteenthMonth) + '</td></tr>';
  }).join('');
  const html = '<!doctype html><html><head><title>13th Month Pay ' + _thirteenthYear + '</title>' +
    '<style>body{font-family:Arial,sans-serif;padding:24px;color:#111;}h1{font-size:1.2rem;margin:0 0 4px;}' +
    'p.sub{margin:0 0 16px;color:#666;font-size:0.85rem;}' +
    'table{width:100%;border-collapse:collapse;font-size:0.85rem;}' +
    'th,td{border:1px solid #999;padding:6px 8px;}th{background:#f1f5f9;text-align:left;}' +
    'tfoot td{font-weight:700;background:#fafafa;}</style></head><body>' +
    '<h1>13th Month Pay — ' + _thirteenthYear + '</h1>' +
    '<p class="sub">Formula: total Basic Pay earned ÷ 12. Inactive/resigned employees prorated automatically.' + (_thirteenthNote ? ' ' + esc(_thirteenthNote) : '') + '</p>' +
    '<table><thead><tr><th>#</th><th>Last Name</th><th>First Name</th><th>Status</th>' +
    '<th>Months</th><th>Cutoffs</th><th>Total Basic Pay</th><th>13th Month Pay</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody>' +
    '<tfoot><tr><td colspan="6" style="text-align:right;">TOTAL (' + _thirteenthData.length + ' employees)</td>' +
    '<td style="text-align:right;">' + peso(totalBasic) + '</td>' +
    '<td style="text-align:right;">' + peso(total13) + '</td></tr></tfoot></table>' +
    '<script>window.onload=function(){window.print();};<\/script></body></html>';
  const win = window.open('', '_blank');
  if (!win) { alert('Pop-up blocked. Allow pop-ups to print.'); return; }
  win.document.write(html);
  win.document.close();
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   A275 — SALARY DEDUCTIONS TAB.

   Nothing here computes money. The schedule, the balance and the per-cutoff figure all come from the
   server, because they depend on postings and on the rest of the cutoff's deductions — see the
   header note on _payDeductions. What this screen does is capture the agreement, hold the signed
   form against it, and show where the repayment has got to.

   The projection under the form is the exception, and it is labelled as one: it is arithmetic on two
   numbers the user is typing, shown so the totals on the paper form can be checked BEFORE saving.
   The form this replaces had a total, a monthly figure and a month count that disagreed with each
   other three ways, and nobody noticed for a year.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */

let _deductions = [];
let _sdEditingNo = '';

function _sdPeso(n) { return '₱' + (Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/** '2026-09-A' → '1st Cutoff · September 2026'. The mirror of flowCutoffRange's label. */
function _sdLabel(period) {
  if (!/^\d{4}-\d{2}-[AB]$/.test(String(period || ''))) return period || '—';
  const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const mo = names[parseInt(period.slice(5, 7), 10) - 1] || '';
  return (period.slice(-1) === 'A' ? '1st' : '2nd') + ' Cutoff · ' + mo + ' ' + period.slice(0, 4);
}

function _sdNextCutoff(period) {
  if (typeof flowCutoffNext === 'function') return flowCutoffNext(period);
  let y = parseInt(period.slice(0, 4), 10), m = parseInt(period.slice(5, 7), 10);
  if (period.slice(-1) === 'A') return period.slice(0, 8) + 'B';
  m += 1; if (m === 13) { m = 1; y += 1; }
  return y + '-' + String(m).padStart(2, '0') + '-A';
}

async function loadSalaryDeductions() {
  const body = document.getElementById('sdBody');
  if (!body) return;
  body.innerHTML = '<div class="dh-empty">Loading…</div>';
  try {
    const res = await apiGetSalaryDeductions();
    if (!res.success) { body.innerHTML = `<div class="dh-error">${esc(res.message || 'Could not load salary deductions.')}</div>`; return; }
    _deductions = res.data || [];
    renderSalaryDeductions();
  } catch (err) {
    body.innerHTML = `<div class="dh-error">${esc(err.message)}</div>`;
  }
}

function renderSalaryDeductions() {
  const body = document.getElementById('sdBody');
  if (!body) return;
  if (!_deductions.length) {
    body.innerHTML = '<div class="dh-empty">' +
      'No salary deductions yet. “+ New Deduction” records one from a signed authorization form.</div>';
    return;
  }
  // A285 — a class per state; the colours live in director-home.css beside the other badges.
  const badge = (st) => `<span class="dh-badge s-${esc(String(st).toLowerCase())}">${esc(st)}</span>`;
  let html = `<table class="pay-table compact"><thead><tr>
      <th>Deduction</th><th>Employee</th><th>Item</th>
      <th class="num">Total</th><th class="num">Per cutoff</th><th>Cadence</th>
      <th class="num">Paid</th><th class="num">Remaining</th><th>Next</th><th>Status</th><th>Form</th><th></th>
    </tr></thead><tbody>`;
  _deductions.forEach(d => {
    const pct = d.totalAmount > 0 ? Math.min(100, Math.round((d.paid / d.totalAmount) * 100)) : 0;
    html += `<tr>
      <td><strong>${esc(d.deductionNo)}</strong></td>
      <td>${esc(d.employee)}<div class="dh-dim sm">${esc(d.username)}</div></td>
      <td>${esc(d.item)}</td>
      <td class="num">${_sdPeso(d.totalAmount)}</td>
      <td class="num">${_sdPeso(d.perCutoffAmount)}</td>
      <td>${d.cadence === 'First Cutoff Only' ? '1st cutoff only' : 'Every cutoff'}</td>
      <td class="num">${_sdPeso(d.paid)}
        <div class="dh-bar"><i style="width:${pct}%"></i></div></td>
      <td class="num"><strong>${_sdPeso(d.remaining)}</strong></td>
      <td>${d.status === 'Active' && d.remaining > 0
            ? `${esc(_sdLabel(d.nextPeriod))}<div class="dh-dim sm">${d.instalmentsLeft} left · ends ${esc(_sdLabel(d.projectedEndPeriod))}</div>`
            : '<span class="dh-dim">—</span>'}</td>
      <td>${badge(d.settled && d.status === 'Active' ? 'Settled' : d.status)}</td>
      <td>${d.formDocLink
            ? `<a href="${esc(d.formDocLink)}" target="_blank" class="link-btn">signed form</a>`
            : '<span class="dh-warn-text">not attached</span>'}</td>
      <td>
        <button class="btn-sm xs" onclick="openDeductionModal('${esc(d.deductionNo)}')">Open</button>
      </td>
    </tr>`;
  });
  body.innerHTML = html + '</tbody></table>';
}

// ── The agreement form ────────────────────────────────────────

function openDeductionModal(dedNo) {
  _sdEditingNo = dedNo || '';
  const d = dedNo ? _deductions.filter(x => x.deductionNo === dedNo)[0] : null;
  const employees = (_employees || []).map(e => e.lastName + ', ' + e.firstName);
  if (d && employees.indexOf(d.employee) === -1) employees.unshift(d.employee);

  /* The login account is a SEPARATE choice from the payroll employee, and it is not guessed.
     Payroll knows people as "Last, First", the login roster knows them as a display name, and the
     two lists have never been joined — FlowAPI says so in as many words: "a silent mis-match pays
     the wrong person". The dropdown is pre-selected by name similarity and must be confirmed. */
  const opts = (arr, sel) => arr.map(v =>
    `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');

  const el = document.getElementById('sdModal');
  el.innerHTML = `
    <div class="modal-box" style="max-width:660px;">
      <h3 style="margin:0 0 0.2rem;">${d ? esc(d.deductionNo) : 'New Salary Deduction'}</h3>
      <p style="margin:0 0 1rem;color:var(--text-muted);font-size:0.82rem;">
        Records an authorization that has already been signed on paper. Nothing is deducted until the
        signed form is attached and the record is activated.</p>
      <div class="sd-form">
        <label>Employee (payroll)
          <select id="sdEmployee">${opts(employees, d ? d.employee : '')}</select></label>
        <label>Login account
          <select id="sdUsername"><option value="">— pick the account they sign in with —</option></select>
          <span class="sd-hint" id="sdUserHint"></span></label>
        <label>Item bought
          <input type="text" id="sdItem" value="${d ? esc(d.item) : ''}" placeholder="Lenovo MT 82XQ IdeaPad Slim 3"></label>
        <label>Purpose / reason
          <input type="text" id="sdPurpose" value="${d ? esc(d.purpose) : ''}" placeholder="Request to buy laptop (MOP — salary deduction)"></label>
        <label>Total to deduct
          <input type="number" step="0.01" min="0" id="sdTotal" value="${d ? d.totalAmount : ''}" oninput="_sdProject()"></label>
        <label>Amount per cutoff
          <input type="number" step="0.01" min="0" id="sdPer" value="${d ? d.perCutoffAmount : ''}" oninput="_sdProject()"></label>
        <label>When
          <select id="sdCadence" onchange="_sdProject()">
            <option value="First Cutoff Only"${!d || d.cadence === 'First Cutoff Only' ? ' selected' : ''}>Every 1st cutoff only</option>
            <option value="Every Cutoff"${d && d.cadence === 'Every Cutoff' ? ' selected' : ''}>Every cutoff</option>
          </select></label>
        <label>First deduction
          <select id="sdStart" onchange="_sdProject()"></select></label>
      </div>
      <div id="sdProjection" class="sd-projection"></div>
      ${d ? `
        <div class="sd-docs">
          <div><strong>Signed authorization</strong>
            ${d.formDocLink ? `— <a href="${esc(d.formDocLink)}" target="_blank">${esc(d.formFileName || 'view')}</a>`
                            : '<span style="color:#b45309;"> — not attached yet</span>'}</div>
          <div style="margin-top:0.5rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button class="btn-sm" onclick="sdAttachForm('${esc(d.deductionNo)}')">Attach signed form</button>
            <button class="btn-sm" onclick="sdOpenDocs('${esc(d.deductionNo)}')">Receipts &amp; other documents</button>
          </div>
        </div>
        ${d.postings && d.postings.length ? `
          <div class="sd-docs"><strong>Collected so far</strong>
            <table class="pay-table" style="width:100%;font-size:0.8rem;margin-top:0.4rem;">
              <thead><tr><th>Cutoff</th><th class="num">Amount</th><th></th></tr></thead><tbody>
              ${d.postings.map(pg => `<tr><td>${esc(_sdLabel(pg.period))}</td>
                 <td class="num">${_sdPeso(pg.amount)}</td>
                 <td><button class="btn-sm" onclick="sdVoidPosting('${esc(pg.postingId)}')">Void</button></td></tr>`).join('')}
            </tbody></table></div>` : ''}
      ` : ''}
      ${d && d.skipPeriods ? `<div class="dh-banner warn" style="margin-top:12px;">
        <strong>Sitting out:</strong> ${esc(String(d.skipPeriods).split(',').map(x => _sdLabel(x.trim())).join(' · '))}
        <div class="dh-dim sm" style="opacity:.85;margin-top:2px;">Nothing is collected on these cutoffs. The balance is unchanged — collection resumes on the next one.</div>
      </div>` : ''}
      <div class="modal-actions">
        ${d && d.status === 'Draft' ? `<button class="btn-sm primary" onclick="sdActivate('${esc(d.deductionNo)}')">Activate</button>` : ''}
        ${d && d.status === 'Active' ? `<button class="btn-sm" onclick="sdSkipCutoff('${esc(d.deductionNo)}')">Skip a cutoff…</button>` : ''}
        ${d && d.status === 'Active' ? `<button class="btn-sm" onclick="sdCancel('${esc(d.deductionNo)}')">Stop collecting</button>` : ''}
        <span style="flex:1;"></span>
        <button class="btn-sm" onclick="closeDeductionModal()">Close</button>
        ${d && d.status === 'Cancelled' ? '' : '<button class="btn-sm primary" onclick="sdSave()">Save</button>'}
      </div>
    </div>`;
  el.style.display = 'flex';
  _sdFillStartPeriods(d ? d.startPeriod : '');
  _sdFillUsernames(d ? d.username : '');
  _sdProject();
}

function closeDeductionModal() {
  const el = document.getElementById('sdModal');
  if (el) { el.style.display = 'none'; el.innerHTML = ''; }
  _sdEditingNo = '';
}

/** Two years of cutoffs from the one this month falls in — a deduction never starts in the past. */
function _sdFillStartPeriods(selected) {
  const sel = document.getElementById('sdStart');
  if (!sel) return;
  let cur = (typeof flowCutoffKeyFor === 'function') ? flowCutoffKeyFor(new Date()) : '';
  if (!cur) {
    const now = new Date();
    cur = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-A';
  }
  const out = [];
  if (selected && selected < cur) out.push(selected);          // keep an existing record's own start
  let k = cur;
  for (let i = 0; i < 48; i++) { out.push(k); k = _sdNextCutoff(k); }
  sel.innerHTML = out.map(p =>
    `<option value="${p}"${p === selected ? ' selected' : ''}>${esc(_sdLabel(p))}</option>`).join('');
}

/** The login roster, so the account is chosen rather than inferred. */
async function _sdFillUsernames(selected) {
  const sel = document.getElementById('sdUsername');
  const hint = document.getElementById('sdUserHint');
  if (!sel) return;
  let users = [];
  try {
    const res = await apiGetUsers();
    users = (res && res.data) || res.users || [];
  } catch (e) { users = []; }
  if (!users.length) {
    sel.innerHTML = `<option value="${esc(selected || '')}">${esc(selected || '— roster unavailable —')}</option>`;
    if (hint) hint.textContent = 'Could not load the login roster; the stored account is kept.';
    return;
  }
  sel.innerHTML = '<option value="">— pick the account they sign in with —</option>' +
    users.map(u => {
      const un = u.username || '';
      const nm = u.fullName || u.name || un;
      return `<option value="${esc(un)}"${un === selected ? ' selected' : ''}>${esc(nm)} (${esc(un)})</option>`;
    }).join('');
  if (!selected) _sdSuggestUsername(users);
  else if (hint) hint.textContent = '';
}

/* Pre-select by name similarity, and SAY that it is a suggestion. The payroll key is "Last, First"
   and the roster holds "First Last", so this compares the word sets rather than the strings. */
/* "Last, First" and the roster's display name reduced to the same sorted word set (A312: shared by
   the salary-deduction form and the employee form; the server ports it for the release). */
function _nameKey(v) { return String(v || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' '); }
function _sdSuggestUsername(users) {
  const hint = document.getElementById('sdUserHint');
  const empSel = document.getElementById('sdEmployee');
  const sel = document.getElementById('sdUsername');
  if (!empSel || !sel) return;
  const want = _nameKey(empSel.value);
  const hit = users.filter(u => _nameKey(u.fullName || u.name) === want)[0];
  if (hit) {
    sel.value = hit.username;
    if (hint) hint.textContent = 'Suggested from the name — check it is the right account.';
  } else if (hint) {
    hint.textContent = 'No login matches that name. Pick the account deliberately.';
  }
}

/* What the agreement will actually do, before it is saved. Deliberately arithmetic on the two typed
   numbers only — it does not know about shortfalls, which is exactly why it says "projected". */
function _sdProject() {
  const box = document.getElementById('sdProjection');
  if (!box) return;
  const total = parseFloat((document.getElementById('sdTotal') || {}).value) || 0;
  const per   = parseFloat((document.getElementById('sdPer') || {}).value) || 0;
  const cad   = (document.getElementById('sdCadence') || {}).value || 'First Cutoff Only';
  const start = (document.getElementById('sdStart') || {}).value || '';
  if (!(total > 0) || !(per > 0) || !start) { box.innerHTML = ''; return; }
  if (per > total) {
    box.innerHTML = '<span style="color:#dc2626;">The per-cutoff amount is more than the total.</span>';
    return;
  }
  const n = Math.ceil(Math.round(total * 100) / Math.round(per * 100));
  const lastC = Math.round(total * 100) - Math.round(per * 100) * (n - 1);
  let k = start, count = 0, end = start, guard = 0;
  while (count < n && guard++ < 400) {
    if (cad === 'Every Cutoff' || k.slice(-1) === 'A') { count++; end = k; }
    if (count < n) k = _sdNextCutoff(k);
  }
  box.innerHTML = `<strong>${n}</strong> deduction${n === 1 ? '' : 's'} of <strong>${_sdPeso(per)}</strong>` +
    (lastC !== Math.round(per * 100) ? `, the last one <strong>${_sdPeso(lastC / 100)}</strong>` : '') +
    `, ${cad === 'Every Cutoff' ? 'every cutoff' : 'every 1st cutoff'},<br>` +
    `from <strong>${esc(_sdLabel(start))}</strong> to <strong>${esc(_sdLabel(end))}</strong>. ` +
    `They add up to exactly ${_sdPeso(total)}.` +
    `<div class="sd-hint">Projected — a cutoff that cannot cover the full amount takes what it can and the rest carries forward, so the end date can move.</div>`;
}

async function sdSave() {
  const payload = {
    deductionNo: _sdEditingNo,
    employee: (document.getElementById('sdEmployee') || {}).value || '',
    username: (document.getElementById('sdUsername') || {}).value || '',
    item: (document.getElementById('sdItem') || {}).value || '',
    purpose: (document.getElementById('sdPurpose') || {}).value || '',
    totalAmount: (document.getElementById('sdTotal') || {}).value || 0,
    perCutoffAmount: (document.getElementById('sdPer') || {}).value || 0,
    cadence: (document.getElementById('sdCadence') || {}).value || '',
    startPeriod: (document.getElementById('sdStart') || {}).value || ''
  };
  try {
    const res = await apiSaveSalaryDeduction(payload);
    if (!res.success) { alert(res.message || 'Could not save.'); return; }
    await loadSalaryDeductions();
    if (!_sdEditingNo && res.deductionNo) openDeductionModal(res.deductionNo);   // straight on to the form
    else closeDeductionModal();
  } catch (err) { alert('Error: ' + err.message); }
}

async function sdActivate(dedNo) {
  const res = await apiActivateSalaryDeduction(dedNo);
  if (!res.success) { alert(res.message || 'Could not activate.'); return; }
  await loadSalaryDeductions();
  openDeductionModal(dedNo);
}

/* A284 — SIT ONE CUTOFF OUT. Deliberately not "stop collecting": the agreement stays Active, the
   rate is untouched, and collection resumes by itself on the next cutoff. The case it was built for
   is a monthly figure entered as a per-cutoff rate, so one cutoff took a whole month and the next
   one is already paid for. Cancelling instead would be irreversible — handleActivateSalaryDeduction
   refuses a Cancelled record — and would leave the balance stranded as a receivable. */
async function sdSkipCutoff(dedNo) {
  const d = _deductions.filter(x => x.deductionNo === dedNo)[0];
  const already = d && d.skipPeriods ? String(d.skipPeriods).split(',').map(x => x.trim()).filter(Boolean) : [];
  let cur = (typeof flowCutoffKeyFor === 'function') ? flowCutoffKeyFor(new Date()) : '';
  if (!cur) {
    const now = new Date();
    cur = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-A';
  }
  const period = (await hxPrompt('Which cutoff should ' + dedNo + ' sit out?\n\n' +
    'Use the cutoff key, e.g. ' + cur + ' (A = 1st cutoff, B = 2nd).\n' +
    (already.length ? '\nAlready sitting out: ' + already.join(', ') + '\n' : '') +
    '\nNothing is collected that cutoff. The balance does not change and collection resumes on the next one.', { value: cur }));
  if (period === null) return;
  const key = String(period).trim().toUpperCase();
  if (!key) return;
  const putBack = already.indexOf(key) !== -1;
  if (putBack && !(await hxConfirm(key + ' is already being skipped.\n\nCollect it again?'))) return;
  const res = await apiSkipSalaryDeductionCutoff(dedNo, key, !putBack);
  if (!res.success) { alert(res.message || 'Could not change that cutoff.'); return; }
  await loadSalaryDeductions();
  /* A286 — the server may have rewritten that cutoff's saved register row; the grids in memory
     still hold the old figure. Reload the period so Pay A/B show what the sheet now says. */
  if (_currentYear && _currentMonth) await loadPeriod();
  closeDeductionModal();
  alert(res.message || 'Updated.');
}

async function sdCancel(dedNo) {
  const d = _deductions.filter(x => x.deductionNo === dedNo)[0];
  const owed = d ? _sdPeso(d.remaining) : '';
  const reason = (await hxPrompt('Stop collecting ' + dedNo + '?' +
    (d && d.remaining > 0 ? '\n\n' + owed + ' is still outstanding and stays on the record as a balance owed.' : '') +
    '\n\nReason:'));
  if (reason === null) return;
  const res = await apiCancelSalaryDeduction(dedNo, reason);
  if (!res.success) { alert(res.message || 'Could not cancel.'); return; }
  await loadSalaryDeductions();
  closeDeductionModal();
}

async function sdVoidPosting(postingId) {
  const reason = (await hxPrompt('Void this collection? The record is kept and struck out, and the balance re-opens.\n\nReason:'));
  if (reason === null) return;
  const res = await apiVoidSalaryDeductionPosting(postingId, reason);
  if (!res.success) { alert(res.message || 'Could not void.'); return; }
  const no = _sdEditingNo;
  await loadSalaryDeductions();
  if (no) openDeductionModal(no);
}

/* The file goes to the FlowAPI Documents registry — a different Apps Script deployment — and the
   resulting link is then copied onto the deduction record, because activation is gated on it and
   Code.gs cannot see FlowAPI's spreadsheet to check for itself. */
function sdAttachForm(dedNo) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.pdf,.doc,.docx,image/*';
  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > (typeof FLOW_DOC_MAX_MB === 'number' ? FLOW_DOC_MAX_MB : 10) * 1024 * 1024) {
      alert('That file is larger than the ' + (FLOW_DOC_MAX_MB || 10) + 'MB limit.');
      return;
    }
    try {
      const dataUrl = await fileToDataURL(file);
      const res = await postFlow('addDocument', {
        module: 'Salary Deduction', refNo: dedNo, docType: 'salary deduction authorization',
        fileName: file.name, fileBase64: String(dataUrl).split(',')[1],
        mimeType: file.type || 'application/octet-stream'
      });
      if (!res || !res.success) { alert('Upload failed: ' + ((res && res.message) || 'unknown error')); return; }
      const rec = await apiAttachSalaryDeductionForm(dedNo, res.link, res.docId, file.name);
      if (!rec.success) { alert('Uploaded, but could not record it: ' + rec.message); return; }
      await loadSalaryDeductions();
      openDeductionModal(dedNo);
    } catch (err) { alert('Error: ' + err.message); }
  };
  input.click();
}

/** Receipts and anything else — the shared registry panel, unchanged. */
function sdOpenDocs(dedNo) {
  if (typeof openDocsModal !== 'function') { alert('The documents panel is not loaded on this page.'); return; }
  openDocsModal('Salary Deduction', dedNo, 'Salary deduction ' + dedNo, 'purchase receipt');
}
