/* ═══════════════════════════════════════════════
   api.js — All fetch calls to Apps Script
   ═══════════════════════════════════════════════ */

// ─── Configuration ───────────────────────────────
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxWd3bhOWhMx0jc5CiaFKxaKDKpkQQgq-w7th4OSrB-QXpNl29L4BArzA-m8efKDDgvQA/exec';

/* ─── hx-util (A302) ─────────────────────────────────────────────────────────────────────────
   The one copy of the helpers every page script used to carry. api.js is on every page before any
   page script, so these are always defined; tests/flow/pageload.js evaluates this block (between
   the two markers) so the stub DOM has them too. flow-api.js keeps its own flowEsc/flowNum because
   it must also run without api.js. */
function hxEsc(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/* The older copies did String(v || ''): 0 and false render blank. Kept as its own name so every
   caller keeps the exact output it had. */
function hxEscBlank(v) { return hxEsc(v || ''); }
function hxNum(v) { const n = parseFloat(v); return isNaN(n) ? 0 : n; }
/* Today in the Philippines as 'yyyy-MM-dd'. new Date().toISOString() is UTC, so before 8am Manila it
   was still yesterday — the wrong default date, "due today" and, on the 1st, last month's report. */
function hxToday() {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); }
  catch (e) { const d = new Date(Date.now() + 8 * 3600000); return d.toISOString().slice(0, 10); }
}
/* A378 — a page's ?new=… link (the phone app's + button): fn(value) runs once, after the page's own start, and the
   parameter leaves the address so a reload or Back does not open the form again. The + button on the same page asks
   through the hx:new event instead of reloading. */
function hxDeepLink(fn) {
  const run = (v) => { try { fn(String(v || '')); } catch (e) {} };
  window.hxDeepLinkReady = true;
  document.addEventListener('hx:new', (e) => run(e.detail));
  let v = null;
  try { v = new URLSearchParams(location.search).get('new'); } catch (e) {}
  if (!v || !/^[a-z0-9-]{1,20}$/i.test(v)) return;
  try { const u = new URL(location.href); u.searchParams.delete('new'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) {}
  setTimeout(() => run(v), 0);
}
/* A CSS token at draw time — Chart.js paints on a canvas and needs a real colour, not var(). */
function hxToken(name, fallback) {
  try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); if (v) return v; } catch (e) {}
  return fallback == null ? '' : fallback;
}
/* A336 — a chart value that follows the Ledger look: the classic value exactly while the look is off,
   the token's value (read at draw time, like hxToken) while it is on. */
function hxSkinC(name, classic) { return window.hxSkinOn ? hxToken(name, classic) : classic; }
function hxDebounce(fn, ms) {
  let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
}
function hxRaf(fn) {
  let queued = false;
  return function () { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; fn(); }); };
}
/* The rail's date pill: dd, "Wed September" (or "Wed,<br>September" on the older header band) and
   the long day line when the page has one. */
function hxDatePill(style) {
  const d = new Date();
  const dd = document.getElementById('hbDay'), mm = document.getElementById('hbMon'), tl = document.getElementById('todayLabel');
  if (dd) dd.textContent = String(d.getDate()).padStart(2, '0');
  if (mm) {
    const wk = d.toLocaleDateString('en-US', { weekday: 'short' }), mo = d.toLocaleDateString('en-US', { month: 'long' });
    if (style === 'long') mm.innerHTML = wk + ',<br>' + mo; else mm.textContent = wk + ' ' + mo;
  }
  if (tl) tl.textContent = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
/* The list pages' "Show Form / Hide Form" section toggle (clients and the HR modules); two pages
   with a richer form define their own toggleForm inline and override this one. */
function toggleForm() {
  const section = document.getElementById('formSection');
  const label = document.getElementById('toggleLabel');
  if (!section) return;
  section.classList.toggle('open');
  if (label) label.textContent = section.classList.contains('open') ? 'Hide Form' : 'Show Form';
}
/* A shipment status badge; css/shipments.css paints the classes. */
/* A430 — a home's shipment filter: a new order's status is worked out ("In transit", "Ordered", "Paid", "Partly arrived",
   "Partly delivered"), so the filter compares without case and counts the steps in between with the nearest button. */
function hxSmMatch(status, filter) {
  const s = String(status || 'Pending').toLowerCase().trim(), f = String(filter || '').toLowerCase().trim();
  if (f === 'pending') return s === 'pending' || s === 'ordered' || s === 'paid';
  if (f === 'arrived') return s === 'arrived' || s === 'partly arrived' || s === 'partly delivered';
  return s === f;
}
function hxSmBadge(status) {
  const k = String(status || '').toLowerCase().trim();
  const cls = { pending: 'sbadge-pending', 'awaiting confirmation': 'sbadge-awaiting', 'payment processing': 'sbadge-payment', 'goods ready': 'sbadge-goodsready',
                booked: 'sbadge-booked', 'in transit': 'sbadge-intransit', 'customs clearance': 'sbadge-customs', arrived: 'sbadge-arrived', 'partly arrived': 'sbadge-arrived', 'partly delivered': 'sbadge-arrived', delivered: 'sbadge-delivered', cancelled: 'sbadge-rejected' }[k] || 'sbadge-default';
  return '<span class="sbadge ' + cls + '">' + hxEsc(status || '—') + '</span>';
}
/* Both read caches (api_ and flowCache: keys in sessionStorage): called on logout and on the login
   page, so the next person to sign in on this tab never sees the last one's rows. */
function hxClearCaches() {
  /* A452 — the names are collected first, then removed: the browser may put them in another order after each removal, so
     clearing while counting could leave one old list behind ("I saved it, but it still shows the old one"). */
  const names = (st) => { const out = []; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k) out.push(k); } return out; };
  try {
    names(sessionStorage).forEach(k => { if (k.startsWith('api_') || k.startsWith('flowCache:') || k.startsWith('flowLast:')) sessionStorage.removeItem(k); });   // A432 — the last-known copies too: the next person on this tab must not see them
  } catch (e) {}
  /* A447 — and the last copy a page keeps to draw at once (Home, Sales plan, Client hub) */
  try {
    names(localStorage).forEach(k => { if (HX_COPIES.some(p => k.startsWith(p))) localStorage.removeItem(k); });
  } catch (e) {}
}
/* ── A447 — the last copy of a slow page ─────────────────────────────────────────────────────────
   Drawn at once while the page reads again, always with the time it was read. Kept per person on this computer, for at
   most a week, and gone at sign-out. It is only something to look at: every save and approval still reads first. */
const HX_COPIES = ['hx_dd1:', 'hx_ad1:', 'hx_sp1:', 'hx_ch1:', 'hx_chs1:'];
function hxCopyRead(key) {
  try { const c = JSON.parse(localStorage.getItem(key) || 'null'); return c && c.at && Date.now() - c.at < 7 * 86400000 && Date.now() >= c.at - 60000 ? c : null; } catch (e) { return null; }
}
function hxCopyKeep(key, data) { try { localStorage.setItem(key, JSON.stringify(Object.assign({ at: Date.now() }, data))); } catch (e) { try { localStorage.removeItem(key); } catch (e2) {} } }
/** Beside a page drawn from its copy: what it is from, and whether the new one is on its way. day, today: yyyy-mm-dd. */
function hxCopyNote(day, today, updating) {
  const old = day && today && day !== today ? hxCopyWhen(Date.parse(day + 'T12:00:00+08:00'), Date.parse(today + 'T12:00:00+08:00')).replace(/,? \d+:\d+ [AP]M$/, '') : '';
  return updating ? 'Updating…' + (old ? ' This is from ' + old + '.' : '') : old ? 'This is from ' + old + '. It could not be updated.' : '';
}
/** "9:12 AM", "yesterday 5:40 PM", "Mon 21 Dec, 5:40 PM": when a copy was read, in Manila. */
function hxCopyWhen(at, now) {
  const d = new Date(at), day = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10), n = now || Date.now();
  const time = d.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
  if (day(at) === day(n)) return time;
  if (day(at) === day(n - 86400000)) return 'yesterday ' + time;
  const p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return p.weekday + ' ' + p.day + ' ' + p.month + ', ' + time;
}
/* ── A399 — accounting may not delete any record (Neil, 14 Nov 2026) ─────────────────────────────
   One rule for both backends: an action whose name starts with delete, remove, purge, erase or clear
   is a delete.
   Voids, cancels and archives keep the record, so they are not deletes. The servers refuse as well
   (Code.gs 7, and Flask's /flow/secure for every FlowAPI delete); this stops the request in the
   browser with a plain message, and hxMayDelete() is what pages ask before drawing a Delete button.
   It sits in hx-util so every page script (and every test harness that loads this block) has it. */
const HX_NO_DELETE_ROLES = ['accounting'];
function hxIsDeleteAction(action) { return /^(delete|remove|purge|erase|clear)[A-Z]/.test(String(action || '')); }
function hxMayDelete() {
  let role = '';
  try { const s = JSON.parse(localStorage.getItem('session') || 'null'); role = (s && s.role) || ''; } catch (e) { /* no session: not accounting */ }
  return HX_NO_DELETE_ROLES.indexOf(String(role).toLowerCase()) === -1;
}
function hxDeleteRefusal(action) {
  if (!hxIsDeleteAction(action) || hxMayDelete()) return null;
  return { success: false, refused: true,
           message: 'Your role cannot delete records. Ask the director or an admin to delete it.' };
}

/* ─── end hx-util ─────────────────────────────────────────────────────────────────────────── */

// ─── API Cache (sessionStorage, 5-min TTL) ────────
const API_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const _inflight = {}; // de-duplicate concurrent identical requests

function _cacheKey(params) {
  const sorted = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  return 'api_' + sorted;
}

function _cacheGet(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (Date.now() - entry.ts > API_CACHE_TTL) {
      sessionStorage.removeItem(key);
      return null;
    }
    return entry.data;
  } catch { return null; }
}

function _cacheSet(key, data) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch { /* storage full — ignore */ }
}

function clearApiCache() {
  const keys = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const k = sessionStorage.key(i);
    if (k && k.startsWith('api_')) keys.push(k);
  }
  keys.forEach(k => sessionStorage.removeItem(k));
}

// Actions that should never be cached (mutations). A307: a mutation must POST — Code.gs refuses it over
// GET. A308: that note used to sit INSIDE this line, which commented out every name after it, so only
// five actions POSTed and every other save went out as a GET (payroll hours: a 400 for URL length).
const NO_CACHE_ACTIONS = ['login', 'logout', 'updateSalesOrder', 'markSentToSales', 'saveQuotationPDF', 'submitDailyReport', 'submitAdminDailyReport', 'updateTrackerRow', 'changePassword', 'setTargets', 'addOrder', 'updateOrder', 'deleteOrder', 'addExpense', 'updateExpense', 'deleteExpense', 'addSupplierQuotation', 'updateSupplierQuotation', 'deleteSupplierQuotation', 'uploadSQDocuments', 'updateSQDriveLink', 'addClient', 'updateClient', 'deleteClient', 'addUser', 'updateUser', 'deleteUser', 'resetUserPassword', 'updatePaymentRequestStatus', 'markBillPaid', 'saveCashVoucher', 'addInventoryItem', 'updateInventoryItem', 'deleteInventoryItem', 'approveQuotation', 'updateQuotationDriveLink', 'reviseQuotation', 'updatePRPricing', 'finalizeQuotation', 'getQuotationApprovalStatus', 'createSalesOrder', 'updateSOStatus', 'deleteSalesOrder', 'uploadSODocument', 'savePORecord', 'approvePO', 'sendPOEmail', 'sendAdminEmail', 'sendAcctEmail', 'savePOPDF', 'savePRPDF', 'savePricingSubmission', 'forwardPRToPricing', 'applyPricingToPR', 'submitHRDailyReport', 'addCandidate', 'updateCandidate', 'deleteCandidate', 'addHRTask', 'updateHRTask', 'deleteHRTask', 'addEmployee', 'updateEmployee', 'deleteEmployee', 'addLeaveRequest', 'updateLeaveRequest', 'deleteLeaveRequest', 'addPerformanceReview', 'updatePerformanceReview', 'deletePerformanceReview', 'addTrainingProgram', 'updateTrainingProgram', 'deleteTrainingProgram', 'addMemo', 'updateMemo', 'deleteMemo', 'addGrievance', 'updateGrievance', 'deleteGrievance', 'addCampaign', 'updateCampaign', 'deleteCampaign', 'addContentItem', 'updateContentItem', 'deleteContentItem', 'addAccreditation', 'updateAccreditation', 'deleteAccreditation', 'submitAccountingDailyReport', 'addCollection', 'deleteCollection', 'updateCollection', 'saveProfitReport', 'updateProfitReportEntry', 'saveShipment', 'uploadShipmentDoc', 'deleteShipmentDoc', 'advanceShipmentStage', 'restoreShipmentDoc', 'migrateShipmentDocs', 'exportAuditLogCsv', 'archiveHistoryNow', 'backfillHistory', 'savePayrollEmployee', 'deletePayrollEmployee', 'savePayrollHours', 'savePayrollRegister', 'submitPayrollForApproval', 'decidePayrollApproval', 'saveBankAccount', 'addBankTransaction', 'deleteBankTransaction', 'saveDirectorPayable', 'markDirectorPayablePaid', 'unmarkDirectorPayablePaid', 'deleteDirectorPayable', 'savePayrollIncentive', 'voidPayrollIncentive', 'markIncentiveRecorded', 'savePayrollHolidays', 'saveSalaryDeduction', 'attachSalaryDeductionForm', 'activateSalaryDeduction', 'cancelSalaryDeduction', 'voidSalaryDeductionPosting', 'skipSalaryDeductionCutoff',
  'releasePayslips',   // A312
  'markPayrollPaid', 'savePayrollContributionTables',   // A321
  'startDtrs', 'saveDtr', 'sendDtr', 'answerDtr', 'fileDtrs', 'saveDtrSettings',   // A422 — daily time records
  'undoDtrSign', 'resignDtr',   // A437 — signatures (the picture itself is saved through Flask)
  'timeIn', 'timeOut', 'undoTimeOut', 'attachTapLocation', 'saveAttendanceSettings', 'refreshDtrFromTaps',   // A435 — time in and out
  'save13thMonthImport', 'release13thMonth',   // A425 — the 13th month, imported and released
  'saveSalaryNotice', 'moveSalaryNotice',   // A440 — the Salary Adjustment Notice
  'save13thMonthFromPayroll'   // A431 — the finished year's approved payroll becomes the slips
];

// Read-only actions that must always fetch fresh data (use GET, skip cache).
// Stale cache caused approved quotations to revert to "Pending" on refresh.
const NO_CACHE_READS = ['getSalaryNotices', 'getMySalaryNotices', 'getMySignature', 'verifyDtrSign', 'getMyAttendance', 'getAttendance', 'getMyPayslips', 'get13thMonthImport', 'getIncentivesToRecord', 'getDtrs', 'getMyDtrs', 'getPendingQuotations', 'getAllPRs', 'getPaymentRequests', 'getBillingRecords', 'getBillingDetail', 'getPendingPOs', 'getShipmentTimeline', 'getShipmentHistory', 'getGlobalAuditLog', 'getAuditLogFilterValues', 'getProfitReports', 'getPayrollHours', 'getPayrollRegister', 'getPayrollIncentives', 'getPayrollHolidays', 'getSalaryDeductions', 'getMySalaryDeductions', 'getPayrollContributionTables', 'getPayrollEmployerShares'];

/**
 * General-purpose fetch wrapper with caching.
 * Mutations (NO_CACHE_ACTIONS) are automatically routed through POST.
 * Read-only actions use GET.
 */
async function fetchFromAPI(params, options = {}) {
  const action = params.action || '';
  const refused = hxDeleteRefusal(action);   // A399
  if (refused) return refused;
  const isMutation = NO_CACHE_ACTIONS.includes(action);
  const cacheable = !options.noCache && !isMutation && !NO_CACHE_READS.includes(action);
  const key = _cacheKey(params);

  // Return cached if available
  if (cacheable) {
    const cached = _cacheGet(key);
    if (cached) return cached;
    if (_inflight[key]) return _inflight[key];
  }

  // Attach session token + actor name (for per-user activity logging)
  const session = _getSessionForToken();
  if (session && session.token) {
    params.token = session.token;
  }
  if (session && session.name && !params.actorName) {
    params.actorName = session.name;
  }

  // Route mutations through POST
  if (isMutation) {
    return _postMutation(params);
  }

  // GET for read-only actions
  const query = new URLSearchParams(params).toString();
  const url = `${APPS_SCRIPT_URL}?${query}`;

  const promise = (async () => {
    // Retry 408/429/5xx + network blips with backoff. Apps Script also intermittently returns a
    // Google HTML error page WITH HTTP 200 on heavy reads (getStats/getClients/getCollections/…) —
    // response.json() then throws a SyntaxError, and one retry almost always succeeds, so
    // JSON-parse failures are retried below like timeouts.
    // A308: 404 too — under a burst of parallel reads (a home page fires ~17 at once) Google's echo hop
    // intermittently answers 404 'unable to open the file at this time' for an execution that never ran;
    // measured 10 of 17 parallel getCodeVersion calls. Reads are idempotent, so retry them like a 5xx.
    const _retryable = s => s === 404 || s === 408 || s === 429 || s >= 500;
    const _sleep = ms => new Promise(r => setTimeout(r, ms));
    const attempts = 3;
    let lastErr;
    try {
      for (let i = 0; i < attempts; i++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const response = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal
          });
          clearTimeout(timer);

          if (!response.ok) {
            if (_retryable(response.status) && i < attempts - 1) {
              lastErr = new Error(`Server responded with status ${response.status}`);
              await _sleep(500 * (i + 1));
              continue;
            }
            throw new Error(`Server responded with status ${response.status}`);
          }

          const data = await response.json();
          if (data.authError) { _handleAuthError(); throw new Error(data.message || 'Session expired.'); }
          if (cacheable) _cacheSet(key, data);
          return data;
        } catch (error) {
          clearTimeout(timer);
          if (error.name === 'AbortError') {
            lastErr = new Error('Request timed out. The server took too long to respond.');
            if (i < attempts - 1) { await _sleep(500 * (i + 1)); continue; }
            console.error('API Error:', lastErr);
            throw lastErr;
          }
          if (error.message && /Session expired/.test(error.message)) throw error;
          // Google's intermittent HTML-error-page-with-200 → JSON parse throws; retry it.
          if ((error.name === 'SyntaxError' || /Unexpected token|not valid JSON/i.test(error.message || '')) && i < attempts - 1) {
            lastErr = new Error('Server returned a non-JSON response.');
            await _sleep(500 * (i + 1));
            continue;
          }
          // Apps Script also intermittently answers without CORS headers mid-redirect — the browser
          // blocks the response and fetch throws a network-level TypeError ("Failed to fetch" Chrome,
          // "Load failed" Safari, "NetworkError…" Firefox). GETs are idempotent reads: retry them.
          // (_postMutation deliberately does NOT get this — a CORS-blocked response may mean the
          // mutation actually executed, and retrying risks a double-write.)
          if ((error.name === 'TypeError' || /Failed to fetch|Load failed|NetworkError/i.test(error.message || '')) && i < attempts - 1) {
            lastErr = new Error('Network hiccup reaching the server.');
            await _sleep(500 * (i + 1));
            continue;
          }
          console.error('API Error:', error);
          throw new Error(error.message || 'Unable to connect to the server.');
        }
      }
      console.error('API Error:', lastErr);
      throw lastErr || new Error('Unable to connect to the server.');
    } finally {
      delete _inflight[key];
    }
  })();

  if (cacheable) _inflight[key] = promise;
  return promise;
}

/**
 * Internal: POST mutations to Apps Script doPost
 */
async function _postMutation(params) {
  const refusedDel = hxDeleteRefusal(params && params.action);   // A399 — callers that skip fetchFromAPI too
  if (refusedDel) return refusedDel;
  // ── TRAINING MODE INTERCEPT ──
  // When the logged-in user has trainingMode=true, swallow mutations and
  // return a fake success so generators/UI keep working but nothing is
  // written to backend records. Exceptions stay live (login/logout,
  // daily-report submissions so management still sees trainee activity).
  try {
    const sess = _getSessionForToken();
    if (sess && sess.trainingMode === true) {
      const action = params && params.action || '';
      const ALLOW_THROUGH = ['login', 'logout', 'submitDailyReport', 'changePassword'];
      if (!ALLOW_THROUGH.includes(action)) {
        try {
          window.dispatchEvent(new CustomEvent('trainingmode:intercepted', { detail: { action } }));
        } catch (e) {}
        return {
          success: true,
          training: true,
          message: 'Training mode — this action was not saved.',
          data: []
        };
      }
    }
  } catch (e) {}

  // Apps Script POSTs bounce through a ONE-TIME googleusercontent echo URL that intermittently
  // returns 404/429/5xx before the handler even runs (seen live on login). Retry transients with
  // backoff — same pattern as flow-api.js postFlow. A bounced request never reached the handler,
  // so a retry doesn't double-write.
  const _transient = s => s === 404 || s === 408 || s === 429 || s >= 500;
  const _sleep = ms => new Promise(r => setTimeout(r, ms));
  const attempts = 3;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(params)
      });
      clearTimeout(timer);
      if (!response.ok) {
        if (_transient(response.status) && i < attempts - 1) {
          lastErr = new Error(`Server responded with status ${response.status}`);
          await _sleep(600 * (i + 1));
          continue;
        }
        throw new Error(`Server responded with status ${response.status}`);
      }
      const data = await response.json();
      if (data.authError) { _handleAuthError(); throw new Error(data.message || 'Session expired.'); }
      // Any mutation that reached the server invalidates every cached read — otherwise a refresh
      // within the 5-min TTL serves pre-save data (payroll hours "resetting to zero", quotation
      // approvals reverting, etc.). Mirrors flow-api.js postFlow's _flowCacheClear().
      clearApiCache();
      return data;
    } catch (error) {
      clearTimeout(timer);
      if (error.name === 'AbortError') throw new Error('Request timed out. The server took too long to respond.');
      if (error.message && /Session expired/.test(error.message)) throw error;   // never retry auth errors
      lastErr = new Error(error.message || 'Unable to connect to the server.');
      if (i < attempts - 1) { await _sleep(600 * (i + 1)); continue; }
      throw lastErr;
    }
  }
  throw lastErr || new Error('Unable to connect to the server.');
}

/**
 * Handle auth errors — clear session, redirect to login
 */
function _handleAuthError() {
  localStorage.removeItem('session');
  setTimeout(() => {
    alert('Your session has expired. Please log in again.');
    window.location.href = 'index.html';
  }, 100);
}

/**
 * Read session from localStorage (lightweight — avoids circular dep with auth.js)
 */
function _getSessionForToken() {
  try {
    const raw = localStorage.getItem('session');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/**
 * Logout API call (fire-and-forget)
 */
async function apiLogout(token) {
  try { return await _postMutation({ action: 'logout', token }); }
  catch { return { success: false }; }
}

/**
 * POST wrapper for Apps Script doPost (PDF uploads, etc.)
 */
async function postToAPI(body) {
  // Attach session token
  const session = _getSessionForToken();
  if (session && session.token) {
    body.token = session.token;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body)
    });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`Server responded with status ${response.status}`);
    return await response.json();
  } catch (error) {
    clearTimeout(timer);
    if (error.name === 'AbortError') throw new Error('Upload timed out. The file may be too large.');
    throw new Error(error.message || 'Unable to connect to the server.');
  }
}

// ─── Lazy Library Loader ─────────────────────────
// A301 — one pinned Chart.js for every chart page. 4.5.1 is what the unpinned URL served on the day
// it was pinned, so nothing drew differently; bump it here, once, on purpose.
const CHART_JS_CDN = 'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js';
const _loadedLibs = {};
function loadLib(url) {
  if (_loadedLibs[url]) return _loadedLibs[url];
  _loadedLibs[url] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Failed to load ' + url));
    document.head.appendChild(s);
  });
  return _loadedLibs[url];
}

async function loadXLSX() {
  await loadLib('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
}

async function loadJsPDF() {
  await loadLib('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  await loadLib('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
}

/**
 * Login with username and password
 * @param {string} user - Username
 * @param {string} pass - Password
 * @returns {Promise<Object>} Login response
 */
async function apiLogin(user, pass) {
  return fetchFromAPI({ action: 'login', user, pass });
}

/**
 * Get document stats for an agent
 * @param {string} agentName
 * @param {Object} sheetIds - { quotationSheetId, prSheetId, poSheetId }
 * @param {string} range - 'today' | 'week' | 'month'
 * @returns {Promise<Object>} { quotations, prs, pos }
 */
async function apiGetStats(agentName, sheetIds, range) {
  return fetchFromAPI({
    action: 'getStats',
    agentName,
    quotationSheetId: sheetIds.quotationSheetId,
    prSheetId: sheetIds.prSheetId,
    poSheetId: sheetIds.poSheetId,
    range
  });
}

/**
 * Get daily trend data for charts
 * @param {string} agentName
 * @param {Object} sheetIds
 * @param {number} days - Number of days to look back
 * @returns {Promise<Object>} { data: [ { date, quotations, prs, pos } ] }
 */
/**
 * Get client ranking by quotation count
 * @param {string} agentName
 * @param {string} quotationSheetId
 * @param {string} range - 'week' | 'month' | 'all'
 * @returns {Promise<Object>} { data: [ { client, count } ] }
 */
/**
 * Get client tracker data (PRs + Quotations sent by agent)
 * @param {string} agentName
 * @param {Object} sheetIds - { quotationSheetId, prSheetId }
 * @returns {Promise<Object>} { data: [ { type, clientName, documentNumber, dateSent, daysSinceSent, status, amount, rfqSource } ] }
 */
async function apiGetClientTracker(agentName, sheetIds) {
  return fetchFromAPI({
    action: 'getClientTracker',
    agentName,
    quotationSheetId: sheetIds.quotationSheetId
  });
}

/**
 * Update a client tracker row (status or follow-up date)
 * @param {Object} params - { sheetId, rowIndex, status, followUpDate }
 */
async function apiUpdateTrackerRow(params) {
  return fetchFromAPI({
    action: 'updateTrackerRow',
    ...params
  });
}

/** Get today's quotation/PR counts + submission status for an agent */
async function apiGetTodayCounts(agentName, quotationSheetId, prSheetId) {
  return fetchFromAPI({ action: 'getTodayCounts', agentName, quotationSheetId, prSheetId });
}

/** Submit a daily sales report */
/** Submit detailed (8-section) daily report. Tries new backend action first;
 *  falls back to legacy submitDailyReport on unknown-action errors or thrown
 *  network errors so the form keeps working until Apps Script is updated. */
/** Get daily reports for a given date (admin) */
async function apiGetDailyReports(date) {
  return fetchFromAPI({ action: 'getDailyReports', date });
}

/** Get an agent's quotations and PRs for a specific date (admin/management drill-in) */
async function apiGetAgentDayActivity(agentName, date) {
  return fetchFromAPI({ action: 'getAgentDayActivity', agentName, date });
}

// ─── Email Log (GoDaddy IMAP via Flask) ─────────────
// These hit the Flask backend, NOT Apps Script. Flask validates the session
// against Apps Script and decrypts stored credentials server-side.

/** A299 — the header every Flask route now requires. Pass extra headers to merge. */
function hxAuthHeaders(extra) {
  const session = _getSessionForToken();
  return Object.assign({ 'X-Session-Token': (session && session.token) || '' }, extra || {});
}

async function _flaskFetch(path, body) {
  const session = _getSessionForToken();
  const token = (session && session.token) || '';
  const opts = {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Session-Token': token },
  };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify({ sessionToken: token, ...body });
  }
  const resp = await fetch(path, opts);
  return resp.json();
}

/** Save GoDaddy email + password (server tests login + encrypts before storage). */
async function apiSetupEmailCredentials(godaddyEmail, godaddyPassword) {
  return _flaskFetch('/api/email/setup', { godaddyEmail, godaddyPassword });
}

/** Test GoDaddy IMAP credentials without storing them. */
async function apiTestEmailConnection(godaddyEmail, godaddyPassword) {
  return _flaskFetch('/api/email/test', { godaddyEmail, godaddyPassword });
}

/** Fetch sent emails from the agent's GoDaddy mailbox for a date (default today). Oversight roles may
 *  pass a target `user` (activity-log name); `date` is YYYY-MM-DD (omit for today). */
async function apiFetchEmailLogToday(user, date) {
  const body = {};
  if (user) body.user = user;
  if (date) body.date = date;
  return _flaskFetch('/api/email/today', body);
}

/** Fetch a recent feed from a GoDaddy folder ('inbox' | 'sent' | 'spam'); inbox/spam classified. */
async function apiFetchEmailFeed(folder, days, force) {
  // A208: `force` bypasses the server's 2-minute feed cache — what the Refresh button sends, so
  // "I sent it a minute ago" is always one click from being true.
  return _flaskFetch('/api/email/feed', { folder, days: days || 14, force: !!force });
}
/** A382 — the caller's own sent mail to one client or naming one quotation: match {to: [address or domain],
 *  subject: [text]} — up to 180 days back, at most 200 messages. A quotation's last follow-up is often older than
 *  the newest few hundred messages a plain feed keeps. */
async function apiFindSentEmails(match, days, force) {
  return _flaskFetch('/api/email/feed', { folder: 'sent', match: match || {}, days: days || 120, force: !!force });
}

/** A217 — has the client replied to any of these sent messages?
 *
 *  This route (blueprints/email_log.py:1067) was written for A208, does real RFC References /
 *  In-Reply-To matching with a normalised-subject fallback, and HAD NO CALLER ANYWHERE. It is the
 *  reason flowFollowUp's `replied` state has never fired in production.
 *
 *  Scoped to the caller's own mailbox by design — there is deliberately no `user` parameter, so an
 *  oversight role cannot read someone else's inbox through it. The server caps at 500 ids.
 *
 *  Returns { replies: { messageId: {repliedAt, repliedFrom, replySubject} }, checkedAt }. A message
 *  with no reply is simply ABSENT from `replies`; a failure returns success:false rather than an
 *  empty map, because "we could not check" must never read as "there was no reply". */
async function apiFetchQuotationThreads(messageIds, days) {
  return _flaskFetch('/api/email/quotation-threads',
                     { messageIds: messageIds || [], days: days || 60 });
}

/** Oversight-only user roster [{username, fullName, role}] for the sent-email aggregation.
 *  Proxied through Flask (POST) because the production Code.gs deployment 404s on GET getUsers. */
async function apiFetchEmailUsers() {
  return _flaskFetch('/api/email/users', {});
}

/** Whether the agent already has GoDaddy credentials configured. */
async function apiGetEmailStatus() {
  return _flaskFetch('/api/email/status', {});
}

/** Disconnect (clear) the agent's stored GoDaddy credentials. */
async function apiDisconnectEmail() {
  return _flaskFetch('/api/email/disconnect', {});
}

/** Change user password */
async function apiChangePassword(username, currentPassword, newPassword) {
  return fetchFromAPI({ action: 'changePassword', username, currentPassword, newPassword });
}

/** Get sales targets (optionally filter by month and/or agentName) */
async function apiGetTargets(month, agentName) {
  const params = { action: 'getTargets' };
  if (month) params.month = month;
  if (agentName) params.agentName = agentName;
  return fetchFromAPI(params);
}

/** Set sales targets for an agent in a given month (admin) */
async function apiSetTargets(month, agentName, quotationTarget, prTarget, callTarget) {
  return fetchFromAPI({
    action: 'setTargets', month, agentName,
    quotationTarget: String(quotationTarget),
    prTarget: String(prTarget),
    callTarget: String(callTarget)
  });
}

/** Get aggregated report summary for week or month (admin) */
async function apiGetReportSummary(range) {
  return fetchFromAPI({ action: 'getReportSummary', range });
}

/**
 * Get team summary (manager only)
 * @returns {Promise<Object>} { data: [ { name, quotations, prs, pos, total } ] }
 */
async function apiGetTeamSummary() {
  return fetchFromAPI({ action: 'getTeamSummary' });
}

/**
 * Get hot leads (admin only)
 * @returns {Promise<Object>} { data: [ { client, rfqCount, agents } ] }
 */
async function apiGetHotLeads() {
  return fetchFromAPI({ action: 'getHotLeads' });
}

// ─── Accounting API ──────────────────────────────

async function apiGetAccountingDashboard(range) {
  return fetchFromAPI({ action: 'getAccountingDashboard', range: range || 'month' });
}

async function apiGetOrders(status, client) {
  var params = { action: 'getOrders' };
  if (status) params.status = status;
  if (client) params.client = client;
  return fetchFromAPI(params);
}

async function apiSaveProfitReport(reportId, reportDate, entries) {
  return postToAPI({
    action: 'saveProfitReport',
    reportId: reportId,
    reportDate: reportDate,
    entries: JSON.stringify(entries)
  });
}

async function apiUpdateProfitReportEntry(reportId, soNo, entry) {
  return fetchFromAPI({
    action: 'updateProfitReportEntry',
    reportId: reportId,
    soNo: soNo,
    entry: JSON.stringify(entry)
  });
}

async function apiGetProfitReports() {
  return fetchFromAPI({ action: 'getProfitReports' });
}

async function apiAddOrder(data) {
  return fetchFromAPI({ action: 'addOrder', ...data });
}

// A325 — expectKey: the record's key as the page showed it; the server refuses if the row now holds another
const _xk = (k) => (k === undefined || k === null) ? {} : { expectKey: String(k) };
async function apiUpdateOrder(rowIndex, field, value, expectKey) {
  return fetchFromAPI({ action: 'updateOrder', rowIndex: String(rowIndex), field, value: String(value), ..._xk(expectKey) });
}

async function apiGetExpenses(category) {
  var params = { action: 'getExpenses' };
  if (category) params.category = category;
  return fetchFromAPI(params);
}

async function apiAddExpense(data) {
  return fetchFromAPI({ action: 'addExpense', ...data });
}

// ─── Supplier Quotation APIs ───────────────────────────────

async function apiGetSupplierQuotations(supplier) {
  return fetchFromAPI({ action: 'getSupplierQuotations', supplier: supplier || '' });
}

async function apiAddSupplierQuotation(data) {
  return fetchFromAPI({ action: 'addSupplierQuotation', ...data });
}

async function apiUploadSQDocuments(data) {
  return postToAPI({ action: 'uploadSQDocuments', ...data });
}

async function apiUpdateSQDriveLink(data) {
  return postToAPI({ action: 'updateSQDriveLink', ...data });
}

async function apiListSQFolderFiles(folderUrl) {
  return fetchFromAPI({ action: 'listSQFolderFiles', folderUrl });
}

// ─── Client List APIs ────────────────────────────

async function apiGetClients(agentName, search, clientType) {
  const params = { action: 'getClients' };
  if (agentName) params.agentName = agentName;
  if (search) params.search = search;
  if (clientType) params.clientType = clientType;
  return fetchFromAPI(params);
}

async function apiAddClient(data) {
  return fetchFromAPI({ action: 'addClient', ...data });
}

async function apiUpdateClient(data) {
  return fetchFromAPI({ action: 'updateClient', ...data });
}

async function apiDeleteClient(rowIndex, expectKey) {
  return fetchFromAPI({ action: 'deleteClient', rowIndex: String(rowIndex), ..._xk(expectKey) });
}

async function apiGetClientCount(agentName) {
  return fetchFromAPI({ action: 'getClientCount', agentName });
}

/**
 * Get login activity log (admin only)
 * @param {number} limit - Max number of entries to return
 * @returns {Promise<Object>} { data: [ { timestamp, username, fullName, role } ] }
 */
async function apiGetLoginLog(limit = 100) {
  return fetchFromAPI({ action: 'getLoginLog', limit });
}

// ─── Delete/Edit Order & Expense APIs ─────────────

async function apiDeleteOrder(rowIndex, expectKey) {
  return fetchFromAPI({ action: 'deleteOrder', rowIndex: String(rowIndex), ..._xk(expectKey) });
}

async function apiDeleteExpense(rowIndex, expectKey) {
  return fetchFromAPI({ action: 'deleteExpense', rowIndex: String(rowIndex), ..._xk(expectKey) });
}

async function apiUpdateExpense(data) {
  return fetchFromAPI({ action: 'updateExpense', ...data });
}

async function apiUpdateSupplierQuotation(data) {
  return fetchFromAPI({ action: 'updateSupplierQuotation', ...data });
}

async function apiDeleteSupplierQuotation(rowIndex) {
  return fetchFromAPI({ action: 'deleteSupplierQuotation', rowIndex: String(rowIndex) });
}

// ─── User Management APIs ─────────────────────────

async function apiGetUsers() {
  return fetchFromAPI({ action: 'getUsers' });
}

// ─── Collections (AR) API ─────────────────────────

async function apiGetCollections() {
  return fetchFromAPI({ action: 'getCollections' }, { noCache: true });
}

async function apiAddCollection(data) {
  return fetchFromAPI({ action: 'addCollection', ...data });
}

async function apiUpdateCollection(data) {
  return fetchFromAPI({ action: 'updateCollection', ...data });
}

async function apiDeleteCollection(rowIndex, expectKey) {
  return fetchFromAPI({ action: 'deleteCollection', rowIndex: String(rowIndex), ..._xk(expectKey) });
}

// ─── PR Tracker & Quotation Approval APIs ────────

async function apiGetAllPRs() {
  return fetchFromAPI({ action: 'getAllPRs' });
}

async function apiGetPendingQuotations() {
  return fetchFromAPI({ action: 'getPendingQuotations' });
}

async function apiApproveQuotation(data) {
  return fetchFromAPI({ action: 'approveQuotation', ...data });
}

async function apiUploadQuotationPDF(pdfBase64, fileName, agentName) {
  return postToAPI({ action: 'saveQuotationPDF', pdfBase64, fileName, agentName });
}

async function apiReviseQuotation(data) {
  return fetchFromAPI({ action: 'reviseQuotation', ...data });
}

async function apiGetPendingItems(params) {
  return fetchFromAPI({ action: 'getPendingItems', ...params });
}

async function apiGetQuotationSummary(agentName) {
  return fetchFromAPI({ action: 'getQuotationSummary', agentName: agentName || '' });
}

async function apiFinalizeQuotation(sheetId, rowIndex) {
  return fetchFromAPI({ action: 'finalizeQuotation', sheetId, rowIndex });
}

// ─── Sales Order APIs ─────────────────────────────

async function apiGetSalesOrders(status, search) {
  const params = { action: 'getSalesOrders' };
  if (status) params.status = status;
  if (search) params.search = search;
  return fetchFromAPI(params);
}

async function apiCreateSalesOrder(data) {
  return fetchFromAPI({ action: 'createSalesOrder', ...data });
}

async function apiUpdateSOStatus(soNo, status, invoiceNo, driveFolderLink) {
  return fetchFromAPI({ action: 'updateSOStatus', soNo, status, invoiceNo: invoiceNo || '', driveFolderLink: driveFolderLink || '' });
}

async function apiUpdateSalesOrder(data) {
  return fetchFromAPI({ action: 'updateSalesOrder', ...data });
}

async function apiDeleteSalesOrder(soNo) {
  return fetchFromAPI({ action: 'deleteSalesOrder', soNo });
}

async function apiGetSOStats() {
  return fetchFromAPI({ action: 'getSOStats' });
}

async function apiUploadSODocument(soNo, customerName, fileName, fileData, mimeType) {
  return fetchFromAPI({ action: 'uploadSODocument', soNo, customerName, fileName, fileData, mimeType });
}

async function apiGetSODocuments(soNo) {
  return fetchFromAPI({ action: 'getSODocuments', soNo }, { noCache: true });
}

async function apiGetPORecords(p = {}) {
  return fetchFromAPI({ action: 'getPORecords', ...p }, { noCache: true });
}
async function apiApprovePO(p) {
  return fetchFromAPI({ action: 'approvePO', ...p }, { noCache: true });
}
async function apiSendPOEmail(p) {
  return fetchFromAPI({ action: 'sendPOEmail', ...p }, { noCache: true });
}
async function apiSendAcctEmail(p) {
  return fetchFromAPI({ action: 'sendAcctEmail', ...p }, { noCache: true });
}
// ─── Pricing Submissions ────────────────────────
async function apiSavePricingSubmission(p) {
  return fetchFromAPI({ action: 'savePricingSubmission', ...p }, { noCache: true });
}
async function apiGetPricingSubmissions(status) {
  const params = { action: 'getPricingSubmissions' };
  if (status) params.status = status;
  return fetchFromAPI(params, { noCache: true });
}
async function apiGetPriceHistory(clientName) {
  return fetchFromAPI({ action: 'getPriceHistory', clientName: clientName || '' }, { noCache: true });
}

async function apiGetShipments(params) {
  return fetchFromAPI({ action: 'getShipments', ...(params || {}) }, { noCache: true });
}

async function apiSaveShipment(data) {
  return fetchFromAPI({ action: 'saveShipment', ...data }, { noCache: true });
}

async function apiUploadShipmentDoc(shipmentId, status, fileName, base64, mimeType) {
  return fetchFromAPI({ action: 'uploadShipmentDoc', shipmentId, status, fileName, base64, mimeType }, { noCache: true });
}

async function apiDeleteShipmentDoc(shipmentId, status, fileId, fileName) {
  return fetchFromAPI({ action: 'deleteShipmentDoc', shipmentId, status, fileId, fileName }, { noCache: true });
}

async function apiForwardPRToPricing(p) {
  return fetchFromAPI({ action: 'forwardPRToPricing', ...p }, { noCache: true });
}
async function apiApplyPricingToPR(submissionId) {
  return fetchFromAPI({ action: 'applyPricingToPR', submissionId }, { noCache: true });
}
async function apiMarkSentToSales(submissionId) {
  return fetchFromAPI({ action: 'markSentToSales', submissionId }, { noCache: true });
}

// ─── HR-Marketing APIs ──────────────────────────

async function apiSubmitHRDailyReport(params) {
  return fetchFromAPI({ action: 'submitHRDailyReport', ...params });
}

async function apiGetHRDailyReports(params = {}) {
  return fetchFromAPI({ action: 'getHRDailyReports', ...params });
}

async function apiGetRecruitmentPipeline() {
  return fetchFromAPI({ action: 'getRecruitmentPipeline' });
}

async function apiGetRecruitmentStats() {
  return fetchFromAPI({ action: 'getRecruitmentStats' });
}

async function apiAddCandidate(data) {
  return fetchFromAPI({ action: 'addCandidate', ...data });
}

async function apiUpdateCandidate(data) {
  return fetchFromAPI({ action: 'updateCandidate', ...data });
}

async function apiDeleteCandidate(rowIndex) {
  return fetchFromAPI({ action: 'deleteCandidate', rowIndex: String(rowIndex) });
}

async function apiGetHRTasks(params = {}) {
  return fetchFromAPI({ action: 'getHRTasks', ...params });
}

async function apiGetHRTaskStats() {
  return fetchFromAPI({ action: 'getHRTaskStats' });
}

async function apiAddHRTask(data) {
  return fetchFromAPI({ action: 'addHRTask', ...data });
}

async function apiUpdateHRTask(data) {
  return fetchFromAPI({ action: 'updateHRTask', ...data });
}

async function apiDeleteHRTask(rowIndex) {
  return fetchFromAPI({ action: 'deleteHRTask', rowIndex: String(rowIndex) });
}

async function apiGetEmployees() {
  return fetchFromAPI({ action: 'getEmployees' });
}

async function apiAddEmployee(data) {
  return fetchFromAPI({ action: 'addEmployee', ...data });
}

async function apiUpdateEmployee(data) {
  return fetchFromAPI({ action: 'updateEmployee', ...data });
}

async function apiDeleteEmployee(rowIndex, expectKey) {
  return fetchFromAPI({ action: 'deleteEmployee', rowIndex: String(rowIndex), ..._xk(expectKey) });
}

async function apiGetHRSummary() {
  return fetchFromAPI({ action: 'getHRSummary' });
}

// ─── Leave & Attendance APIs ────────────────────

async function apiGetLeaveRequests(params = {}) {
  return fetchFromAPI({ action: 'getLeaveRequests', ...params });
}
async function apiAddLeaveRequest(data) {
  return fetchFromAPI({ action: 'addLeaveRequest', ...data });
}
async function apiUpdateLeaveRequest(data) {
  return fetchFromAPI({ action: 'updateLeaveRequest', ...data });
}
async function apiDeleteLeaveRequest(rowIndex) {
  return fetchFromAPI({ action: 'deleteLeaveRequest', rowIndex: String(rowIndex) });
}
async function apiGetLeaveStats() {
  return fetchFromAPI({ action: 'getLeaveStats' });
}

// ─── Performance Review APIs ────────────────────

async function apiGetPerformanceReviews(params = {}) {
  return fetchFromAPI({ action: 'getPerformanceReviews', ...params });
}
async function apiAddPerformanceReview(data) {
  return fetchFromAPI({ action: 'addPerformanceReview', ...data });
}
async function apiUpdatePerformanceReview(data) {
  return fetchFromAPI({ action: 'updatePerformanceReview', ...data });
}
async function apiDeletePerformanceReview(rowIndex) {
  return fetchFromAPI({ action: 'deletePerformanceReview', rowIndex: String(rowIndex) });
}

// ─── Training & Development APIs ────────────────

async function apiGetTrainingPrograms(params = {}) {
  return fetchFromAPI({ action: 'getTrainingPrograms', ...params });
}
async function apiAddTrainingProgram(data) {
  return fetchFromAPI({ action: 'addTrainingProgram', ...data });
}
async function apiUpdateTrainingProgram(data) {
  return fetchFromAPI({ action: 'updateTrainingProgram', ...data });
}
async function apiDeleteTrainingProgram(rowIndex) {
  return fetchFromAPI({ action: 'deleteTrainingProgram', rowIndex: String(rowIndex) });
}

// ─── Memo & Announcement APIs ───────────────────

async function apiGetMemos(params = {}) {
  return fetchFromAPI({ action: 'getMemos', ...params });
}
async function apiAddMemo(data) {
  return fetchFromAPI({ action: 'addMemo', ...data });
}
async function apiUpdateMemo(data) {
  return fetchFromAPI({ action: 'updateMemo', ...data });
}
async function apiDeleteMemo(rowIndex) {
  return fetchFromAPI({ action: 'deleteMemo', rowIndex: String(rowIndex) });
}

// ─── Grievance & Complaint APIs ─────────────────

async function apiGetGrievances(params = {}) {
  return fetchFromAPI({ action: 'getGrievances', ...params });
}
async function apiAddGrievance(data) {
  return fetchFromAPI({ action: 'addGrievance', ...data });
}
async function apiUpdateGrievance(data) {
  return fetchFromAPI({ action: 'updateGrievance', ...data });
}
async function apiDeleteGrievance(rowIndex) {
  return fetchFromAPI({ action: 'deleteGrievance', rowIndex: String(rowIndex) });
}

// ─── Marketing Campaign APIs ────────────────────

async function apiGetCampaigns(params = {}) {
  return fetchFromAPI({ action: 'getCampaigns', ...params });
}
async function apiAddCampaign(data) {
  return fetchFromAPI({ action: 'addCampaign', ...data });
}
async function apiUpdateCampaign(data) {
  return fetchFromAPI({ action: 'updateCampaign', ...data });
}
async function apiDeleteCampaign(rowIndex) {
  return fetchFromAPI({ action: 'deleteCampaign', rowIndex: String(rowIndex) });
}
async function apiGetCampaignStats() {
  return fetchFromAPI({ action: 'getCampaignStats' });
}

// ─── Content Calendar APIs ──────────────────────

async function apiGetContentCalendar(params = {}) {
  return fetchFromAPI({ action: 'getContentCalendar', ...params });
}
async function apiAddContentItem(data) {
  return fetchFromAPI({ action: 'addContentItem', ...data });
}
async function apiUpdateContentItem(data) {
  return fetchFromAPI({ action: 'updateContentItem', ...data });
}
async function apiDeleteContentItem(rowIndex) {
  return fetchFromAPI({ action: 'deleteContentItem', rowIndex: String(rowIndex) });
}

// ─── Accreditation APIs ─────────────────────────

async function apiGetAccreditations(params = {}) {
  return fetchFromAPI({ action: 'getAccreditations', ...params });
}
async function apiAddAccreditation(data) {
  return fetchFromAPI({ action: 'addAccreditation', ...data });
}
async function apiUpdateAccreditation(data) {
  return fetchFromAPI({ action: 'updateAccreditation', ...data });
}
async function apiDeleteAccreditation(rowIndex) {
  return fetchFromAPI({ action: 'deleteAccreditation', rowIndex: String(rowIndex) });
}

// ─── HR Analytics & Birthday APIs ───────────────

async function apiGetHRAnalytics(params = {}) {
  return fetchFromAPI({ action: 'getHRAnalytics', ...params });
}
async function apiGetBirthdayAnniversary() {
  return fetchFromAPI({ action: 'getBirthdayAnniversary' });
}

// ─── UI Helpers ──────────────────────────────────

/**
 * Show a loading skeleton inside a container
 * @param {string} containerId
 * @param {string} type - 'stats' | 'chart' | 'table'
 */
function showLoading(containerId, type = 'chart') {
  const el = document.getElementById(containerId);
  if (!el) return;

  if (type === 'stats') {
    el.innerHTML = `
      <div class="stat-card">
        <div class="skeleton skeleton-text" style="width:60%"></div>
        <div class="skeleton skeleton-value"></div>
      </div>`.repeat(3);
  } else if (type === 'chart') {
    el.innerHTML = `<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading data...</span></div>`;
  } else if (type === 'table') {
    el.innerHTML = `<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading data...</span></div>`;
  }
}

/**
 * Show an error message inside a container
 * @param {string} containerId
 * @param {string} message
 */
function showError(containerId, message) {
  const el = document.getElementById(containerId);
  if (!el) return;

  el.innerHTML = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <h3>Something went wrong</h3>
      <p>${message}</p>
    </div>`;
}

/**
 * Show empty state inside a container
 * @param {string} containerId
 * @param {string} title
 * @param {string} subtitle
 */
function showEmpty(containerId, title = 'No data available yet', subtitle = 'Data will appear here once activity is recorded.') {
  const el = document.getElementById(containerId);
  if (!el) return;

  el.innerHTML = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>
      </svg>
      <h3>${title}</h3>
      <p>${subtitle}</p>
    </div>`;
}

// ─── Payroll API ──────────────────────────────────────────────
function apiGetPayrollEmployees() {
  return fetchFromAPI({ action: 'getPayrollEmployees' }, { noCache: true });
}

function apiSavePayrollEmployee(data) {
  return fetchFromAPI({ action: 'savePayrollEmployee', ...data }, { noCache: true });
}

function apiDeletePayrollEmployee(id, expectName) {
  return fetchFromAPI({ action: 'deletePayrollEmployee', id, expectName: expectName || '' }, { noCache: true });   // A325
}

// A198 — read-only salary-change audit; optional employee filter ("Last, First").
/* ─── A275 · Salary deductions ──────────────────────────────────
   The session token is attached by fetchFromAPI/_postMutation on every call, and these handlers
   re-validate it themselves rather than leaning on the shared doGet check — that one validates a
   token only IF ONE IS PRESENT, so omitting it would otherwise expose everyone's balances. */
function apiGetSalaryDeductions(employee) {
  return fetchFromAPI({ action: 'getSalaryDeductions', employee: employee || '' }, { noCache: true });
}

/** Whose it is comes from the session, not from here — there is deliberately no argument. */
/* A312 — the director files an employee's on-screen payslip under their login; the employee's home
   reads back its own. Identity for the read is the token alone (see getMySalaryDeductions). */
function apiReleasePayslips(period, rows) {
  return fetchFromAPI({ action: 'releasePayslips', period, rows: JSON.stringify(rows) }, { noCache: true });
}
function apiGetMyPayslips() {
  /* A425 — with13th asks for released 13th month slips too (Code.gs 10); an older backend ignores it. */
  return fetchFromAPI({ action: 'getMyPayslips', with13th: '1' }, { noCache: true });
}

/* A321 — what the books need from payroll. The contribution tables are typed from the agencies'
   circulars (nothing is seeded); the employer shares are computed from them per employee per month;
   "paid" records the bank's date and the account the net pay left. */
function apiGetPayrollContributionTables() {
  return fetchFromAPI({ action: 'getPayrollContributionTables' }, { noCache: true });
}
function apiSavePayrollContributionTables(agency, effectiveFrom, rows) {
  return fetchFromAPI({ action: 'savePayrollContributionTables', agency, effectiveFrom, rows: JSON.stringify(rows || []) }, { noCache: true });
}
function apiGetPayrollEmployerShares(month) {
  return fetchFromAPI({ action: 'getPayrollEmployerShares', month }, { noCache: true });
}
function apiMarkPayrollPaid(period, paidDate, bankAccountCode, undo) {
  return fetchFromAPI(undo ? { action: 'markPayrollPaid', period, undo: true } : { action: 'markPayrollPaid', period, paidDate, bankAccountCode }, { noCache: true });
}

function apiGetMySalaryDeductions() {
  return fetchFromAPI({ action: 'getMySalaryDeductions' }, { noCache: true });
}

function apiSaveSalaryDeduction(payload) {
  return fetchFromAPI(Object.assign({ action: 'saveSalaryDeduction' }, payload || {}), { noCache: true });
}

function apiAttachSalaryDeductionForm(deductionNo, link, docId, fileName) {
  return fetchFromAPI({ action: 'attachSalaryDeductionForm', deductionNo: deductionNo,
    link: link, docId: docId || '', fileName: fileName || '' }, { noCache: true });
}

function apiActivateSalaryDeduction(deductionNo) {
  return fetchFromAPI({ action: 'activateSalaryDeduction', deductionNo: deductionNo }, { noCache: true });
}

function apiCancelSalaryDeduction(deductionNo, reason) {
  return fetchFromAPI({ action: 'cancelSalaryDeduction', deductionNo: deductionNo,
    reason: reason || '' }, { noCache: true });
}

/* A284 — sit one cutoff out, or put it back. `skip` false un-skips; the server refuses either way
   once that cutoff has been collected or approved. */
function apiSkipSalaryDeductionCutoff(deductionNo, period, skip) {
  return fetchFromAPI({ action: 'skipSalaryDeductionCutoff', deductionNo: deductionNo,
    period: period, skip: (skip === false ? 'false' : 'true') }, { noCache: true });
}

function apiVoidSalaryDeductionPosting(postingId, reason) {
  return fetchFromAPI({ action: 'voidSalaryDeductionPosting', postingId: postingId,
    reason: reason || '' }, { noCache: true });
}

function apiGetPayrollRateHistory(employee) {
  return fetchFromAPI({ action: 'getPayrollRateHistory', employee: employee || '' }, { noCache: true });
}

/* A229 — per-cutoff incentives. Both filters are optional and independent: by employee for the
   per-person history, by period for the payroll grid's totals. */
function apiGetPayrollIncentives(opts) {
  var o = opts || {};
  return fetchFromAPI({
    action: 'getPayrollIncentives',
    employee: o.employee || '',
    period: o.period || ''
  }, { noCache: true });
}

function apiSavePayrollIncentive(payload) {
  return fetchFromAPI({
    action: 'savePayrollIncentive',
    period: payload.period,
    employee: payload.employee,
    amount: payload.amount,
    category: payload.category || '',
    reason: payload.reason || '',
    actorName: payload.actorName || '',
    source: payload.source || '',
    sourceRef: payload.sourceRef || ''
  }, { noCache: true });
}

/** Voids by ID — the row survives, so the history stays complete. */
function apiVoidPayrollIncentive(incentiveId, actorName) {
  return fetchFromAPI({
    action: 'voidPayrollIncentive',
    incentiveId: incentiveId,
    actorName: actorName || ''
  }, { noCache: true });
}

/* A417 — incentives paid outside payroll (from cutoff 2026-11-B): accounting's list, and the mark that
   ties one to the expense that recorded it. */
/* A422 — daily time records. HR enters, the employee answers (their own only: Code.gs takes who they are from the
   session), HR files with the director, and a filed record fills Payroll Hours. */
function apiGetDtrs(period) { return fetchFromAPI({ action: 'getDtrs', period: period }, { noCache: true }); }
function apiGetMyDtrs() { return fetchFromAPI({ action: 'getMyDtrs' }, { noCache: true }); }
function apiStartDtrs(period) { return fetchFromAPI({ action: 'startDtrs', period: period }, { noCache: true }); }
function apiSaveDtr(dtrNo, days, position) {
  return fetchFromAPI({ action: 'saveDtr', dtrNo: dtrNo, days: JSON.stringify(days || []), position: position }, { noCache: true });
}
function apiSendDtr(dtrNo) { return fetchFromAPI({ action: 'sendDtr', dtrNo: dtrNo }, { noCache: true }); }
function apiAnswerDtr(dtrNo, answer, note) { return fetchFromAPI({ action: 'answerDtr', dtrNo: dtrNo, answer: answer, note: note || '' }, { noCache: true }); }
function apiFileDtrs(dtrNos) { return fetchFromAPI({ action: 'fileDtrs', dtrNos: JSON.stringify(dtrNos || []) }, { noCache: true }); }
function apiSaveDtrSettings(p) {
  const q = { action: 'saveDtrSettings', rows: JSON.stringify((p && p.rows) || []) };
  if (p && p.checkedBy !== undefined) q.checkedBy = p.checkedBy;
  if (p && p.approvedBy !== undefined) q.approvedBy = p.approvedBy;
  if (p && p.sign !== undefined) q.sign = p.sign;   // A437 — signatures on or off (the director)
  return fetchFromAPI(q, { noCache: true });
}
/* A437 — the signature on a daily time record. A person's own picture is cleaned and saved by Flask; signing sends no
   picture (the server uses the saved one), so a page can only ever sign for the person signed in. */
function apiGetMySignature(use) { return fetchFromAPI(use ? { action: 'getMySignature', use: use } : { action: 'getMySignature' }, { noCache: true }); }   // A440 — use: 'notice' works while the DTR's switch is off
function apiUndoDtrSign(dtrNo) { return fetchFromAPI({ action: 'undoDtrSign', dtrNo: dtrNo }, { noCache: true }); }
function apiResignDtr(dtrNo, as) { return fetchFromAPI({ action: 'resignDtr', dtrNo: dtrNo, as: as || 'employee' }, { noCache: true }); }
function apiVerifyDtrSign(ref) { return fetchFromAPI({ action: 'verifyDtrSign', ref: ref }, { noCache: true }); }
async function _signPost(path, body, headers) {
  const resp = await fetch(path, { method: 'POST', headers: hxAuthHeaders(headers), body: body });
  return resp.json().catch(() => ({ success: false, message: 'The portal did not answer. Try again.' }));
}
function apiCleanSignature(blob) { const f = new FormData(); f.append('picture', blob, 'signature'); return _signPost('/payroll/signature-clean', f); }
function apiSaveMySignature(image, use) { return _signPost('/payroll/signature-save', JSON.stringify(use ? { image: image, consent: true, use: use } : { image: image, consent: true }), { 'Content-Type': 'application/json' }); }
/* A440 — the Salary Adjustment Notice. Who takes a step is the session's person; Code.gs checks each one. */
function apiGetSalaryNotices() { return fetchFromAPI({ action: 'getSalaryNotices' }, { noCache: true }); }
function apiGetMySalaryNotices() { return fetchFromAPI({ action: 'getMySalaryNotices' }, { noCache: true }); }
function apiSaveSalaryNotice(n) {
  const q = { action: 'saveSalaryNotice' };
  ['no', 'employee', 'key', 'prevAmount', 'prevUnit', 'newAmount', 'newUnit', 'cutoff', 'title', 'position', 'department', 'type', 'typeOther'].forEach(k => { q[k] = n[k] === undefined || n[k] === null ? '' : n[k]; });
  return fetchFromAPI(q, { noCache: true });
}
function apiMoveSalaryNotice(no, act, note) { return fetchFromAPI({ action: 'moveSalaryNotice', no: no, act: act, note: note || '' }, { noCache: true }); }
/** no may be a promise (a draft saved first): the tab opens on the click, so the browser never blocks it. */
async function apiOpenSalaryNoticePdf(no) {
  const win = window.open('', '_blank');
  try {
    const resp = await fetch('/payroll/salary-notice-pdf', { method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ no: await no }) });
    if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.message || 'The PDF could not be made.'); }
    const url = URL.createObjectURL(await resp.blob());
    if (win) win.location.href = url; else window.open(url, '_blank');
    return { success: true };
  } catch (e) {
    if (win) win.close();
    return { success: false, message: e.message };
  }
}
/* A435 — time in and time out. Who taps is the session's person (Code.gs); the time is the server's clock; the page
   sends no time. The place follows the tap (attachTapLocation, within 3 minutes). */
function apiGetMyAttendance() { return fetchFromAPI({ action: 'getMyAttendance' }, { noCache: true }); }
function apiTimeIn() { return fetchFromAPI({ action: 'timeIn' }, { noCache: true }); }
function apiTimeOut() { return fetchFromAPI({ action: 'timeOut' }, { noCache: true }); }
function apiUndoTimeOut() { return fetchFromAPI({ action: 'undoTimeOut' }, { noCache: true }); }
function apiAttachTapLocation(which, place) { return fetchFromAPI(Object.assign({ action: 'attachTapLocation', which: which }, place || {}), { noCache: true }); }
function apiGetAttendance(from, to) { return fetchFromAPI({ action: 'getAttendance', from: from, to: to || from }, { noCache: true }); }
function apiSaveAttendanceOffice(office) { return fetchFromAPI({ action: 'saveAttendanceSettings', office: JSON.stringify(office || {}) }, { noCache: true }); }
function apiRefreshDtrFromTaps(dtrNo) { return fetchFromAPI({ action: 'refreshDtrFromTaps', dtrNo: dtrNo }, { noCache: true }); }
/** A422 — open a DTR as a PDF in a new tab: { dtrNo } for one person, { period } for the whole cutoff. Drawn by Flask
 *  as the signed-in person, so it shows only what their role may see. The tab opens first (a pop-up blocker allows
 *  that on the click) and is filled when the PDF arrives. */
async function apiOpenDtrPdf(body) {
  const win = window.open('', '_blank');
  try {
    const resp = await fetch('/payroll/dtr-pdf', { method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body || {}) });
    if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.message || 'The PDF could not be made.'); }
    const url = URL.createObjectURL(await resp.blob());
    if (win) win.location.href = url; else window.open(url, '_blank');
    return { success: true };
  } catch (e) {
    if (win) win.close();
    return { success: false, message: e.message };
  }
}

function apiGetIncentivesToRecord() {
  return fetchFromAPI({ action: 'getIncentivesToRecord' }, { noCache: true });
}
function apiMarkIncentiveRecorded(incentiveId, expNo) {
  return fetchFromAPI({ action: 'markIncentiveRecorded', incentiveId: incentiveId, expNo: expNo }, { noCache: true });
}

function apiGetPayrollHours(period) {
  return fetchFromAPI({ action: 'getPayrollHours', period }, { noCache: true });
}

function apiSavePayrollHours(period, rows) {
  return fetchFromAPI({ action: 'savePayrollHours', period, rows: JSON.stringify(rows) }, { noCache: true });
}

/* A259 — the company holiday calendar for a cutoff. Same shape as the hours pair above; noCache
   for the same reason, since payroll is edited and re-read in one sitting. */
function apiGetPayrollHolidays(period) {
  return fetchFromAPI({ action: 'getPayrollHolidays', period }, { noCache: true });
}

function apiSavePayrollHolidays(period, rows) {
  return fetchFromAPI({ action: 'savePayrollHolidays', period, rows: JSON.stringify(rows) }, { noCache: true });
}

function apiGetPayrollRegister(period) {
  return fetchFromAPI({ action: 'getPayrollRegister', period }, { noCache: true });
}

function apiSavePayrollRegister(period, rows) {
  return fetchFromAPI({ action: 'savePayrollRegister', period, rows: JSON.stringify(rows) }, { noCache: true });
}

function apiSubmitPayrollForApproval(payload) {
  return fetchFromAPI({
    action: 'submitPayrollForApproval',
    period: payload.period,
    cutoffLabel: payload.cutoffLabel,
    submittedBy: payload.submittedBy,
    totalsJSON: JSON.stringify(payload.totals || {}),
    snapshotHtml: payload.snapshotHtml || ''
  }, { noCache: true });
}

function apiGetPayrollApprovals(params) {
  var p = Object.assign({ action: 'getPayrollApprovals' }, params || {});
  return fetchFromAPI(p, { noCache: true });
}

function apiGetPayrollApprovalSnapshot(rowIndex) {
  return fetchFromAPI({ action: 'getPayrollApprovalSnapshot', rowIndex: rowIndex }, { noCache: true });
}

// ─── Bank Accounts API ────────────────────────────────────────
function apiGetBankAccounts() {
  return fetchFromAPI({ action: 'getBankAccounts' }, { noCache: true });
}
function apiGetBankTransactions(params) {
  return fetchFromAPI(Object.assign({ action: 'getBankTransactions' }, params || {}), { noCache: true });
}
function apiSaveBankAccount(data) {
  return fetchFromAPI(Object.assign({ action: 'saveBankAccount' }, data || {}), { noCache: true });
}
function apiAddBankTransaction(data) {
  return fetchFromAPI(Object.assign({ action: 'addBankTransaction' }, data || {}), { noCache: true });
}
function apiDeleteBankTransaction(id) {
  return fetchFromAPI({ action: 'deleteBankTransaction', id: id }, { noCache: true });
}

// ─── Director Payables API ────────────────────────────────────
function apiGetDirectorPayables(params) {
  return fetchFromAPI(Object.assign({ action: 'getDirectorPayables' }, params || {}), { noCache: true });
}
function apiSaveDirectorPayable(data) {
  return fetchFromAPI(Object.assign({ action: 'saveDirectorPayable' }, data || {}), { noCache: true });
}
function apiMarkDirectorPayablePaid(data) {
  return fetchFromAPI(Object.assign({ action: 'markDirectorPayablePaid' }, data || {}), { noCache: true });
}
function apiUnmarkDirectorPayablePaid(id) {
  return fetchFromAPI({ action: 'unmarkDirectorPayablePaid', id: id }, { noCache: true });
}
function apiDeleteDirectorPayable(id) {
  return fetchFromAPI({ action: 'deleteDirectorPayable', id: id }, { noCache: true });
}

/* A275 — `period` is what the caller BELIEVES it is deciding. The server refuses if the row at
   rowIndex says otherwise, because a re-submission in between shifts every index. */
function apiDecidePayrollApproval(rowIndex, decision, approvedBy, notes, pdfBase64, period) {
  return fetchFromAPI({
    action: 'decidePayrollApproval',
    rowIndex: rowIndex,
    decision: decision,
    approvedBy: approvedBy,
    notes: notes || '',
    pdfBase64: pdfBase64 || '',
    period: period || ''
  }, { noCache: true });
}

async function apiGetActiveMemosForUser(userName, role) {
  return fetchFromAPI({ action: 'getActiveMemosForUser', userName: userName || '', role: role || '' });
}

async function apiGetFinancialBreakdown(metric, range) {
  return fetchFromAPI({ action: 'getFinancialBreakdown', metric: metric, range: range || 'month' });
}

async function apiGetHrDailyAutofill(userName, date) {
  return fetchFromAPI({ action: 'getHrDailyAutofill', userName: userName || '', date: date || '' }, { noCache: true });
}
