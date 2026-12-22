/*
  ═══════════════════════════════════════════════
  MASTER SALES DASHBOARD — Google Apps Script Backend
  ═══════════════════════════════════════════════

  DEPLOYMENT STEPS:
  1. Open Google Apps Script at script.google.com
  2. Paste this Code.gs content
  3. Replace USERS_SHEET_ID with your actual Users Google Sheet ID
  4. Click Deploy → New Deployment → Web App
  5. Set "Execute as" → Me
  6. Set "Who has access" → Anyone
  7. Click Deploy and copy the Web App URL
  8. Paste that URL into js/api.js as the APPS_SCRIPT_URL constant
  9. Upload the frontend files to a GitHub repo
  10. Enable GitHub Pages under repo Settings → Pages → main branch

  SHEET STRUCTURE:
  - Users Sheet: Username | Password (Base64) | Role (admin/sales) | Full Name |
    Quotation Sheet ID | PR Sheet ID | PO Sheet ID |
    App URL - Quotation | App URL - PR | App URL - PO |
    MRO Sheet ID | App URL - MRO
  - Login Tracker Sheet (separate): Timestamp | Username | Full Name | Role
  - PO Sheet: Date | Agent Name | Client Name | PO Number | Amount | Status
  - PR Sheet: Date | Agent Name | Client Name | PR Number | Items Requested | Status
  - Quotation Sheet: Date | Agent Name | Client Name | Quotation Number | Amount | Status | RFQ Source

  SETTING UP THE DAILY TRIGGER:
  After deploying, run setupDailyTrigger() once from the script editor
  to create the 5 PM daily activity alert.
*/

/* A275 — WHICH BUILD IS ACTUALLY LIVE.
 *
 * FlowAPI.gs has carried FLOW_VERSION for exactly this reason; Code.gs never had one, so "the
 * feature does not work" and "the file was never pasted" looked identical from the outside and cost
 * a round trip to tell apart. Bump this whenever Code.gs changes in a way anyone might ask about.
 *   Check it:  <exec url>?action=getCodeVersion
 *
 *   1 — A275 salary deductions, and the payroll-approval row-index guard that had to precede them.
 *   2 — AS-1 sessions required on every action, server-side roles, hashed passwords, the sheet-id guard.
 *   3 — A309 SSS Amount / PhilHealth Amount / Date Hired on Payroll Employees (statutory schedule by rule).
 *   4 — A312 released payslips: the Payslips sheet, releasePayslips / getMyPayslips, Username on Payroll Employees.
 *   5 — A321 payroll and payments for the books: contribution tables, Mark payroll paid, getBooksFeed.
 *   6 — A325 the system scan: server-side roles on payroll/bank/billing/mail, the caller's own role on
 *       approvals, locks on the racing writes, stale-row checks, POST-only mutations, alert e-mail from
 *       the ADMIN_ALERT_EMAIL Script Property only, and the date / column fixes.
 *   7 — A399 accounting may not delete any record: _authenticate refuses every delete / remove / purge /
 *       erase / clear action for the accounting role.
 *   8 — A417 incentives leave payroll from cutoff 2026-11-B (INCENTIVES_OUT_OF_PAYROLL_FROM): they are no
 *       longer added into gross, and accounting confirms each one into Expenses (getIncentivesToRecord,
 *       markIncentiveRecorded; Payroll Incentives gains Expense No / Expense By / Expense At).
 *   9 — A422 daily time records: HR enters each hourly employee's DTR per cutoff, the employee confirms it,
 *       HR files it with the director and it fills that employee's Payroll Hours (getDtrs, getMyDtrs,
 *       getDtrForPdf, startDtrs, saveDtr, sendDtr, answerDtr, fileDtrs, saveDtrSettings; sheets DTR,
 *       DTR Log, DTR Settings; Script Properties dtr=off, dtrCheckedBy, dtrApprovedBy).
 *  10 — A425 the 13th month, imported and released: the director imports the checked 13th month workbook
 *       (get13thMonthImport, save13thMonthImport; sheet 13th Month Pay) and releases each employee's 13th
 *       month slip to their own dashboard (release13thMonth; getMyPayslips with13th=1). getMyPayslips also
 *       finds a payslip by the employee the login is linked to on Payroll Employees.
 *  11 — A431 the 13th month worked out from APPROVED payroll: get13thMonthPay adds the 24 cutoffs of the
 *       13th month year (pay dates 15 December … 30 November, so 2027 = periods 2026-12-A … 2027-11-B),
 *       counts approved cutoffs only and names the rest; save13thMonthFromPayroll turns the finished year
 *       into the slips to release. A cutoff sent for approval now carries its register rows (Payroll
 *       Approvals column 15, Pay Rows JSON): approving is refused when the register changed after it was
 *       sent, and the approved rows are what the 13th month counts.
 *  12 — A432 the portal clean-up of 20 Dec 2026 (carries 11): bank account numbers leave the backend as
 *       '•••• 1234' in the payment request and billing lists; the whole number only in getBillingDetail
 *       (one record, accounting / admin / director). getPaymentRequests is limited to the roles of its
 *       page (admin, accounting, management, director); it answered every signed-in login before.
 *  13 — A435 time in and time out: each hourly person taps their own time in and out (getMyAttendance,
 *       timeIn, timeOut, undoTimeOut, attachTapLocation; the server's Manila clock; the place follows the
 *       tap); from the start date (Attendance Settings, default 2027-01-11) the taps fill the daily time
 *       record HR starts (dtrPrefill with the taps; refreshDtrFromTaps); HR and the director see everyone
 *       with places, admin and management the times (getAttendance; saveAttendanceSettings for the office
 *       point). Sheets Attendance, Attendance Settings. A sign-in now lasts 10 hours (was 8), so one
 *       sign-in covers the working day.
 *  14 — A437 signatures on the daily time record: the employee's signature picture on the PDF when they
 *       approve it, HR's under Prepared by when it is sent (getMySignature, saveMySignature through Flask
 *       only, undoDtrSign, resignDtr, verifyDtrSign). A record changed after a signature asks for a new
 *       one. Sheets My Signatures, DTR Signatures. Off until the director turns it on (saveDtrSettings
 *       sign: on), so pasting it changes nothing by itself.
 *  15 — A440 the Salary Adjustment Notice: the director fills it from a salary change and sends it to HR,
 *       HR signs and forwards it, the employee acknowledges it with their signature (saveSalaryNotice,
 *       moveSalaryNotice, getSalaryNotices, getMySalaryNotices, getSalaryNoticeForPdf; sheets Salary
 *       Notices, Salary Notice Log). A salary change now takes effect from a cutoff (Payroll Rate History
 *       column 10, Effective Cutoff): the cutoffs before it are paid at the old rate (getPayrollEmployees
 *       rateSteps). A change recorded before this has no cutoff and works as it did.
 *  16 — A441 a salary notice leaves the employee's portal once they signed it (SN_HIDE_SIGNED): the 5 minutes
 *       of Undo still work, then only HR and the director read it. Nothing is deleted. */
var CODE_VERSION = 16;

// ─── Configuration ───────────────────────────────────────────
var USERS_SHEET_ID = _prop('USERS_SHEET_ID');   // AS-1 — set once under Project Settings → Script properties; never in this file
var LOGIN_TRACKER_SHEET_ID = ''; // Create a separate Google Sheet for login logs
var MANAGER_EMAIL = 'manager@company.com'; // a placeholder — never mailed (A325); set the ADMIN_ALERT_EMAIL Script Property
/* A325 — company.com is someone else's domain: the daily team summary and urgent alerts went to a
   stranger. The address now comes only from the ADMIN_ALERT_EMAIL Script Property; unset = no mail. */
function _alertEmail() {
  var v = _prop('ADMIN_ALERT_EMAIL').trim();
  return v.indexOf('@') > 0 ? v : '';
}
var INVENTORY_SHEET_ID_FOR_VIEWER = ''; // ← Paste your INVENTORY_SHEET_ID here (same spreadsheet MRO/MI use)
var QUOTATION_SUMMARY_SHEET_ID = ''; // ← Paste the shared Quotation Summary Sheet ID here
var MRO_SHEET_ID = ''; // Central Materials Receiving sheet
var COLLECTIONS_SHEET_ID = ''; // Collections (AR) sheet
var COLLECTIONS_SHEET_GID = 1313077456; // GID of the Collections tab
var SO_DRIVE_FOLDER_ID = ''; // Sales Order documents root folder

// ─── Shared Retry Helper ────────────────────────────────────
/**
 * Retry a function up to maxAttempts times with linear backoff.
 * @param {function} fn - The function to execute (must return a value)
 * @param {number} maxAttempts - Max retries (default 3)
 * @param {number} delayMs - Base delay in ms between attempts (default 1000)
 * @returns {*} Result of fn()
 */
function withRetry(fn, maxAttempts, delayMs) {
  maxAttempts = maxAttempts || 3;
  delayMs = delayMs || 1000;
  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return fn();
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      Utilities.sleep(delayMs * attempt);
    }
  }
}

// ─── AS-1 · Who is calling ───────────────────────────────────
/* Every action now needs a session — the old "no token = grace period" branch let anyone with the
   /exec URL run anything, including addUser with role admin. The server (Flask) calls with the
   shared secret and forwards the user's token; the browser calls with the token alone. Roles for the
   admin-page actions are checked here, not in the page. Sheet ids a request names must belong to the
   caller (or to anyone, for an oversight role): a sheet id the browser typed opens nothing.
   Passwords are stored as an iterated HMAC-SHA256 with a per-user salt; a row still holding the old
   Base64 value is verified the old way once and re-stored hashed on that login. */
var _SESSION = null;                                   // the caller of this execution
var _VIA_SERVER = false;                               // A437 — did this call come through Flask (the shared secret)?
var _AUTH_EXEMPT = { login: 1, validateSession: 1, getCodeVersion: 1, logout: 1 };
var ACTION_ROLES = {                                   // the pages behind these are requireAdmin()
  addUser: ['admin'], updateUser: ['admin'], deleteUser: ['admin'], resetUserPassword: ['admin'],
  getLoginLog: ['admin'], setTargets: ['admin'],
  releasePayslips: ['director'],                       // A312 — the director's Release button only
  // A321 — the books bridge and payroll's books facts
  getBooksFeed: ['accounting', 'admin', 'director'], markPayrollPaid: ['director', 'accounting'],
  savePayrollContributionTables: ['director', 'accounting', 'admin', 'hr'],
  getPayrollEmployerShares: ['director', 'accounting', 'admin', 'hr', 'management'],   // per-employee pay: not for every login
  /* A325 — the system scan. These were open to ANY signed-in login (the browser calls this script
     directly with its own token): a sales login could rewrite payroll, add itself an incentive,
     approve the cutoff, read every salary and bank balance, or mark a bill paid. Each list is exactly
     the roles whose pages call the action (the page guards in auth.js); Flask's backend calls are
     unaffected (they carry the shared secret). */
  // payroll — director-home.html (requireDirector) writes and reads it; management approves it
  savePayrollEmployee: ['director'], deletePayrollEmployee: ['director'], savePayrollHours: ['director'],
  savePayrollHolidays: ['director'], savePayrollRegister: ['director'], savePayrollIncentive: ['director'],
  voidPayrollIncentive: ['director'], submitPayrollForApproval: ['director'],
  // A417 — incentives paid outside payroll: accounting confirms each into Expenses
  getIncentivesToRecord: ['accounting', 'admin', 'director'], markIncentiveRecorded: ['accounting', 'admin', 'director'],
  // A422 — daily time records: HR enters, the director edits; the employee's own reads/answer check identity inside
  getDtrs: ['hr', 'director', 'admin', 'management'], startDtrs: ['hr', 'director'], saveDtr: ['hr', 'director'],
  sendDtr: ['hr', 'director'], fileDtrs: ['hr', 'director'], saveDtrSettings: ['hr', 'director'],
  // A440 — salary notices: only the director and HR read them all; each step checks who takes it inside
  getSalaryNotices: ['director', 'hr'], saveSalaryNotice: ['director'],
  verifyDtrSign: ['hr', 'director', 'admin', 'management'],   // A437 — a person's own signature actions check identity inside
  // A435 — time in and out: the board for the DTR's readers, its settings and the refresh for its editors
  getAttendance: ['hr', 'director', 'admin', 'management'], saveAttendanceSettings: ['hr', 'director'], refreshDtrFromTaps: ['hr', 'director'],
  // salary deductions: the handlers' own lists (attach had none at all)
  saveSalaryDeduction: ['director', 'management', 'admin', 'hr'], cancelSalaryDeduction: ['director', 'management', 'admin', 'hr'],
  activateSalaryDeduction: ['director', 'management', 'admin', 'hr'], attachSalaryDeductionForm: ['director', 'management', 'admin', 'hr'],
  skipSalaryDeductionCutoff: ['director', 'management', 'admin', 'hr'], voidSalaryDeductionPosting: ['director', 'management', 'admin'],
  getPayrollEmployees: ['director'], getPayrollRegister: ['director'], get13thMonthPay: ['director'],
  get13thMonthImport: ['director'], save13thMonthImport: ['director'], release13thMonth: ['director'],   // A425
  save13thMonthFromPayroll: ['director'],                                                                // A431
  getPayrollRateHistory: ['director'], getPayrollIncentives: ['director'], getPayrollHours: ['director'],
  getSalaryDeductions: ['director', 'management', 'admin', 'hr'],
  decidePayrollApproval: ['management'], getPayrollApprovalSnapshot: ['management', 'director'],
  getPayrollApprovals: ['director', 'management', 'accounting', 'admin', 'hr'],
  // the bank page and Director Payables — director-banks.html / director-payables.html (requireDirector)
  saveBankAccount: ['director'], addBankTransaction: ['director'], deleteBankTransaction: ['director'],
  getBankTransactions: ['director'],
  saveDirectorPayable: ['director'], markDirectorPayablePaid: ['director'], unmarkDirectorPayablePaid: ['director'],
  deleteDirectorPayable: ['director'], getDirectorPayables: ['director'],
  getBankAccounts: ['director', 'accounting', 'admin', 'management'],
  // billing — payment-requests.html (admin, accounting, management, director) and accounting-billing.html
  getBillingRecords: ['accounting', 'admin', 'director'], markBillPaid: ['director', 'accounting', 'admin'],
  getBillingDetail: ['accounting', 'admin', 'director'],                         // A432 — the whole account number
  getPaymentRequests: ['admin', 'accounting', 'management', 'director'],         // A432 — was open to every login
  updatePaymentRequestStatus: ['admin', 'accounting', 'management', 'director'],
  // outbound mail sent as the company — po-approvals (admin, management), accounting (accounting, admin)
  sendPOEmail: ['admin', 'management'], sendAcctEmail: ['accounting', 'admin'], sendAdminEmail: ['admin']
};
var _GET_MUTATIONS = {};                               // the doGet cases that change something: POST only
'login updateTrackerRow submitDailyReport changePassword setTargets addOrder updateOrder addExpense saveProfitReport addSupplierQuotation addClient updateClient deleteClient addPaymentRequest updatePaymentRequestStatus addUser updateUser deleteUser resetUserPassword deleteOrder deleteExpense updateExpense updateSupplierQuotation deleteSupplierQuotation addInventoryItem updateInventoryItem deleteInventoryItem approveQuotation updateQuotationDriveLink reviseQuotation updatePRPricing finalizeQuotation submitAdminDailyReport createSalesOrder updateSOStatus updateSalesOrder deleteSalesOrder savePORecord approvePO sendPOEmail sendAdminEmail sendAcctEmail savePricingSubmission saveShipment uploadShipmentDoc deleteShipmentDoc applyPricingToPR markSentToSales linkPRToQuotation submitAccountingDailyReport savePayrollEmployee deletePayrollEmployee savePayrollHours savePayrollHolidays savePayrollRegister savePayrollIncentive voidPayrollIncentive markIncentiveRecorded saveSalaryDeduction cancelSalaryDeduction voidSalaryDeductionPosting submitPayrollForApproval decidePayrollApproval setEmailCredentials releasePayslips markPayrollPaid savePayrollContributionTables forwardPRToPricing attachSalaryDeductionForm activateSalaryDeduction skipSalaryDeductionCutoff getNextQuotationNumber startDtrs saveDtr sendDtr answerDtr fileDtrs saveDtrSettings saveMySignature undoDtrSign resignDtr timeIn timeOut undoTimeOut attachTapLocation saveAttendanceSettings refreshDtrFromTaps save13thMonthImport release13thMonth save13thMonthFromPayroll saveSalaryNotice moveSalaryNotice'.split(' ').forEach(function (a) { _GET_MUTATIONS[a] = 1; });
var _OVERSIGHT_ROLES = { admin: 1, director: 1, management: 1, accounting: 1, hr: 1 };
/* A325 — the role an approval acts with is the SIGNED-IN user's, never one the request names: a sales
   login sending approverRole 'admin' then 'management' approved its own quotation. The browser pages
   already send their own role, so nothing changes for them. A backend call (Flask with the shared
   secret and no user token) is trusted to name the role it acts for. */
/* A325 — one script lock, re-entrant within an execution (a nested call just runs), for the writes
   the scan found racing: two "mark paid" clicks both saw no bank transaction and both debited the
   bank; two payroll saves deleted rows by stale index; two sales orders got the same number. */
var _LOCK_DEPTH = 0;
function _withLock(fn) {
  if (_LOCK_DEPTH > 0) return fn();
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { return { success: false, message: 'The system is busy — try again in a moment.' }; }
  _LOCK_DEPTH++;
  try { return fn(); } finally { _LOCK_DEPTH--; try { lock.releaseLock(); } catch (e) {} }
}
function _callerRole(claimed) {
  if (_SESSION && !_SESSION.backend) return String(_SESSION.role || '').toLowerCase();
  return String(claimed || '').toLowerCase();
}

function _prop(name) {
  try { return PropertiesService.getScriptProperties().getProperty(name) || ''; } catch (e) { return ''; }
}
function _json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
/** Constant-time equality for secrets: both sides are HMAC'd with a throwaway key and compared byte by byte. */
function _ctEq(a, b) {
  a = String(a == null ? '' : a); b = String(b == null ? '' : b);
  var key = Utilities.getUuid();
  var x = Utilities.computeHmacSha256Signature(a, key), y = Utilities.computeHmacSha256Signature(b, key);
  var diff = a.length === b.length ? 0 : 1;
  for (var i = 0; i < x.length; i++) diff |= (x[i] ^ y[i]);
  return diff === 0;
}
/** Null when the call may proceed (and _SESSION is set); otherwise the JSON reply that refuses it. */
var _NO_DELETE_ROLES = { accounting: 1 };                // A399
function _isDeleteAction(action) { return /^(delete|remove|purge|erase|clear)[A-Z]/.test(String(action || '')); }
function _authenticate(params, action) {
  _SESSION = null; _VIA_SERVER = false;
  params = params || {};
  if (!action || _AUTH_EXEMPT[action]) return null;
  if (!USERS_SHEET_ID) return { success: false, message: 'The USERS_SHEET_ID Script Property is not set.' };
  var secret = String(params.sharedSecret || '');
  if (secret) {
    var want = _prop('INTERNAL_SHARED_SECRET');
    if (!want || !_ctEq(secret, want)) return { success: false, message: 'Forbidden' };
    _VIA_SERVER = true;
    var fwd = String(params.token || '');
    var s = fwd ? validateSession(fwd) : null;
    _SESSION = s || { username: String(params.actorUsername || params.username || 'backend'), fullName: '', role: 'backend', backend: true };
  } else {
    var token = String(params.token || '');
    var session = token ? validateSession(token) : null;
    if (!session) return { success: false, message: 'Session expired or invalid. Please log in again.', authError: true };
    _SESSION = session;
  }
  var roles = ACTION_ROLES[action];
  if (roles && !_SESSION.backend && roles.indexOf(String(_SESSION.role || '').toLowerCase()) === -1) {
    return { success: false, message: 'Forbidden: this action is for ' + roles.join(', ') + ' only.' };
  }
  /* A399 — accounting may not delete any record (Neil, 14 Nov 2026). Checked on the caller's real role,
     including a session Flask forwards with the shared secret. Voids and cancels keep the record, so
     they are not deletes. */
  if (!_SESSION.backend && _NO_DELETE_ROLES[String(_SESSION.role || '').toLowerCase()] && _isDeleteAction(action)) {
    return { success: false, refused: true, message: 'Your role cannot delete records. Ask the director or an admin to delete it.' };
  }
  return _sheetIdGuard(params);
}
/** A request may only name sheets its caller is entitled to: their own roster row, or any row for an oversight role. */
function _sheetIdGuard(params) {
  if (!_SESSION || _SESSION.backend) return null;
  var ids = [];
  for (var k in params) if (/SheetId$|^sheetId$/.test(k) && params[k]) ids.push(String(params[k]).trim());
  if (!ids.length) return null;
  var allowed = _allowedSheetIds_(_SESSION);
  for (var i = 0; i < ids.length; i++) if (!allowed[ids[i]]) return { success: false, message: 'Forbidden: that sheet is not yours.' };
  return null;
}
function _allowedSheetIds_(session) {
  var role = String(session.role || '').toLowerCase(), user = String(session.username || '').trim().toLowerCase();
  var key = 'sheetIds_' + (_OVERSIGHT_ROLES[role] ? '*' : user);
  var cache = CacheService.getScriptCache(); var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var data = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0].getDataRange().getValues();
  var out = {};
  for (var i = 1; i < data.length; i++) {
    if (!_OVERSIGHT_ROLES[role] && String(data[i][0]).trim().toLowerCase() !== user) continue;
    [4, 5, 6, 10].forEach(function (c) { var v = String(data[i][c] || '').trim(); if (v) out[v] = 1; });
  }
  [INVENTORY_SHEET_ID_FOR_VIEWER, QUOTATION_SUMMARY_SHEET_ID, MRO_SHEET_ID, COLLECTIONS_SHEET_ID].forEach(function (v) { if (v) out[String(v)] = 1; });
  cache.put(key, JSON.stringify(out), 600);
  return out;
}

// ─── AS-1 · Passwords ────────────────────────────────────────
var _PW_ITER = 1500;                                   // iterations of HMAC-SHA256; raise when the editor measures under 100 ms
function _userCol_(sheet, name) {                      // a header-addressed column, created at the end if missing
  var header = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
  for (var c = 0; c < header.length; c++) if (String(header[c]).trim() === name) return c;
  var newCol = header.length + 1;
  sheet.getRange(1, newCol).setValue(name);
  return newCol - 1;
}
function _pwCols_(sheet) { return { hash: _userCol_(sheet, 'pwHash'), salt: _userCol_(sheet, 'pwSalt') }; }
function _pwDigest_(password, salt, iter) {
  var key = Utilities.newBlob(String(salt)).getBytes();
  var mac = Utilities.computeHmacSha256Signature(Utilities.newBlob(String(password)).getBytes(), key);
  for (var i = 1; i < iter; i++) mac = Utilities.computeHmacSha256Signature(mac, key);
  return 'h1$' + iter + '$' + Utilities.base64Encode(mac);
}
/** Store a password hashed and salted, and empty the legacy Base64 column. */
function _pwStore_(sheet, rowIndex, password) {
  var c = _pwCols_(sheet), salt = Utilities.getUuid();
  sheet.getRange(rowIndex, c.hash + 1).setValue(_pwDigest_(password, salt, _PW_ITER));
  sheet.getRange(rowIndex, c.salt + 1).setValue(salt);
  sheet.getRange(rowIndex, 2).setValue('');
}
/** True when `candidate` is this row's password. A row still on the legacy Base64 value is
 *  verified the old way once and re-stored hashed. */
function _pwCheck_(sheet, rowIndex, row, candidate) {
  var c = _pwCols_(sheet);
  var hash = String(row[c.hash] || '').trim(), salt = String(row[c.salt] || '');
  if (hash) {
    var m = /^h1\$(\d+)\$(.+)$/.exec(hash);
    if (!m || !salt) return false;
    return _ctEq(hash, _pwDigest_(candidate, salt, parseInt(m[1], 10)));
  }
  var legacy = String(row[1] || '').trim();
  if (!legacy) return false;
  var decoded;
  try { decoded = Utilities.newBlob(Utilities.base64Decode(legacy)).getDataAsString(); } catch (e) { return false; }
  if (!_ctEq(decoded, candidate)) return false;
  _pwStore_(sheet, rowIndex, candidate);
  return true;
}
/** A temporary password: 12 characters from an unambiguous alphabet, drawn from UUID randomness. */
function _pwRandom_(n) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ' + 'abcdefghjkmnpqrstuvwxyz23456789', out = '';
  while (out.length < n) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    for (var i = 0; i + 1 < hex.length && out.length < n; i += 2) out += chars.charAt(parseInt(hex.substr(i, 2), 16) % chars.length);
  }
  return out;
}

// ─── Session Management ─────────────────────────────────────

function _getOrCreateSessionsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName('Sessions');
  if (!sheet) {
    sheet = ss.insertSheet('Sessions');
    sheet.appendRow(['Token', 'Username', 'FullName', 'Role', 'CreatedAt', 'ExpiresAt']);
    sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
  }
  return sheet;
}

function generateSessionToken(username, fullName, role) {
  var token = Utilities.getUuid();
  var now = new Date();
  var expiresAt = new Date(now.getTime() + 10 * 60 * 60 * 1000); // 10 hours (A435 — one sign-in covers 8:00 to 5:00 and the time out)

  var sessionData = JSON.stringify({
    username: username,
    fullName: fullName,
    role: role,
    createdAt: now.getTime()
  });

  // Write to CacheService (max 21600s = 6 hours)
  CacheService.getScriptCache().put('session_' + token, sessionData, 21600);

  // Write to Sessions sheet (durable, covers 6-8 hour gap)
  _getOrCreateSessionsSheet().appendRow([
    token, username, fullName, role, now.toISOString(), expiresAt.toISOString()
  ]);

  return token;
}

function validateSession(token) {
  if (!token) return null;

  // 1. Try CacheService first (fast path)
  var cached = CacheService.getScriptCache().get('session_' + token);
  if (cached) return JSON.parse(cached);

  // 2. Fall back to Sessions sheet
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName('Sessions');
  if (!sheet) return null;

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === token) {
      var expiresAt = new Date(data[i][5]);
      if (new Date() > expiresAt) {
        sheet.deleteRow(i + 1);
        return null;
      }
      return {
        username: String(data[i][1]),
        fullName: String(data[i][2]),
        role: String(data[i][3]),
        createdAt: new Date(data[i][4]).getTime()
      };
    }
  }
  return null;
}

/* A325 — a deleted, demoted or reset user kept a working session for up to 8 hours (cached 6): end
   every session of that username, in the cache and in the Sessions sheet. */
function _invalidateUserSessions(username) {
  var u = String(username || '').trim().toLowerCase();
  if (!u) return;
  var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheetByName('Sessions');
  if (!sheet) return;
  var cache = CacheService.getScriptCache(), data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][1] || '').trim().toLowerCase() !== u) continue;
    try { cache.remove('session_' + String(data[i][0])); } catch (e) {}
    sheet.deleteRow(i + 1);
  }
  try { cache.remove('sheetIds_' + u); } catch (e) {}
}
/* A325 — a row number from the browser names whatever is in that row NOW; after someone else's
   delete it is the neighbour. The page sends the key it showed (`expectKey`; several columns joined
   with '|'), and a mismatch is refused. Absent = the old behaviour, so an older page still works. */
function _staleRow(sheet, rowIndex, cols, expected) {
  if (expected === undefined || expected === null) return '';
  if (rowIndex > sheet.getLastRow()) return 'That record is no longer there — reload the list.';
  var tz = Session.getScriptTimeZone();
  var norm = function (v) { return (v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v == null ? '' : v)).trim().toLowerCase(); };
  var got = cols.map(function (c) { return norm(sheet.getRange(rowIndex, c).getValue()); }).join('|');
  return got === String(expected).trim().toLowerCase() ? '' : 'The list has changed since it was loaded — reload it and try again.';
}
/** A325 — the row a user action names must still hold that user (a stale list hit the neighbour). */
function _userRowMismatch(sheet, rowIndex, expected) {
  if (!expected) return '';
  var at = String(sheet.getRange(rowIndex, 1).getValue() || '').trim().toLowerCase();
  return at === String(expected).trim().toLowerCase() ? '' : 'The user list has changed since it was loaded — reload it and try again.';
}

function invalidateSession(token) {
  if (!token) return;
  CacheService.getScriptCache().remove('session_' + token);

  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName('Sessions');
  if (!sheet) return;

  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0]) === token) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
}

function handleLogout(params) {
  invalidateSession(String(params.token || ''));
  return { success: true, message: 'Logged out.' };
}

function cleanupExpiredSessions() {
  // AS-1 — one read, one write. Install as a daily time-driven trigger (Triggers → add → cleanupExpiredSessions).
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName('Sessions');
  if (!sheet) return;
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  var now = new Date(), keep = [data[0]];
  for (var i = 1; i < data.length; i++) if (!(now > new Date(data[i][5]))) keep.push(data[i]);
  if (keep.length === data.length) return;
  sheet.clearContents();
  sheet.getRange(1, 1, keep.length, keep[0].length).setValues(keep);
}

// ─── Entry Point ─────────────────────────────────────────────
function doGet(e) {
  var params = e.parameter;
  var action = params.action;
  var result;

  // AS-1 — reads only over GET; every action needs the caller's session (or the server's secret)
  if (_GET_MUTATIONS[action]) return _json({ success: false, message: 'This action must be sent as POST.' });
  var auth = _authenticate(params, action);
  if (auth) return _json(auth);

  try {
    switch (action) {
      case 'login':
        result = handleLogin(params.user, params.pass);
        break;
      case 'getStats':
        result = handleGetStats(params);
        break;
      case 'getDailyTrend':
        result = handleGetDailyTrend(params);
        break;
      case 'getClientRanking':
        result = handleGetClientRanking(params);
        break;
      case 'getTeamSummary':
        result = handleGetTeamSummary();
        break;
      case 'getHotLeads':
        result = handleGetHotLeads();
        break;
      case 'getLoginLog':
        result = handleGetLoginLog(params);
        break;
      case 'getClientTracker':
        result = handleGetClientTracker(params);
        break;
      case 'updateTrackerRow':
        result = handleUpdateTrackerRow(params);
        break;
      case 'getTodayCounts':
        result = handleGetTodayCounts(params);
        break;
      case 'submitDailyReport':
        result = handleSubmitDailyReport(params);
        break;
      case 'getDailyReports':
        result = handleGetDailyReports(params);
        break;
      case 'getAgentDayActivity':
        result = handleGetAgentDayActivity(params);
        break;
      case 'changePassword':
        result = handleChangePassword(params);
        break;
      case 'getTargets':
        result = handleGetTargets(params);
        break;
      case 'setTargets':
        result = handleSetTargets(params);
        break;
      case 'getReportSummary':
        result = handleGetReportSummary(params);
        break;
      case 'getAccountingDashboard':
        result = handleGetAccountingDashboard(params);
        break;
      case 'getClientProfitReport':
        result = handleGetClientProfitReport(params);
        break;
      case 'getProfitReports':
        result = handleGetProfitReports(params);
        break;
      case 'getOrders':
        result = handleGetOrders(params);
        break;
      case 'addOrder':
        result = handleAddOrder(params);
        break;
      case 'updateOrder':
        result = handleUpdateOrder(params);
        break;
      case 'getExpenses':
        result = handleGetExpenses(params);
        break;
      case 'addExpense':
        result = handleAddExpense(params);
        break;
      case 'saveProfitReport':
        result = handleSaveProfitReport(params);
        break;
      case 'getSupplierQuotations':
        result = handleGetSupplierQuotations(params);
        break;
      case 'listSQFolderFiles':
        result = handleListSQFolderFiles(params);
        break;
      case 'addSupplierQuotation':
        result = handleAddSupplierQuotation(params);
        break;
      case 'getClients':
        result = handleGetClients(params);
        break;
      case 'addClient':
        result = handleAddClient(params);
        break;
      case 'updateClient':
        result = handleUpdateClient(params);
        break;
      case 'deleteClient':
        result = handleDeleteClient(params);
        break;
      case 'getClientCount':
        result = handleGetClientCount(params);
        break;
      case 'addPaymentRequest':
        result = handleAddPaymentRequest(params);
        break;
      case 'getPaymentRequests':
        result = handleGetPaymentRequests(params);
        break;
      case 'updatePaymentRequestStatus':
        result = handleUpdatePaymentRequestStatus(params);
        break;
      case 'getBillingRecords':
        result = handleGetBillingRecords(params);
        break;
      case 'getBillingDetail':
        result = handleGetBillingDetail(params);
        break;
      case 'getInventory':
        result = handleGetInventory(params);
        break;
      case 'getCollections':
        result = handleGetCollections(params);
        break;
      case 'getUsers':
        result = handleGetUsers(params);
        break;
      case 'addUser':
        result = handleAddUser(params);
        break;
      case 'updateUser':
        result = handleUpdateUser(params);
        break;
      case 'deleteUser':
        result = handleDeleteUser(params);
        break;
      case 'resetUserPassword':
        result = handleResetUserPassword(params);
        break;
      case 'deleteOrder':
        result = handleDeleteOrder(params);
        break;
      case 'deleteExpense':
        result = handleDeleteExpense(params);
        break;
      case 'updateExpense':
        result = handleUpdateExpense(params);
        break;
      case 'updateSupplierQuotation':
        result = handleUpdateSupplierQuotation(params);
        break;
      case 'deleteSupplierQuotation':
        result = handleDeleteSupplierQuotation(params);
        break;
      case 'addInventoryItem':
        result = handleAddInventoryItem(params);
        break;
      case 'updateInventoryItem':
        result = handleUpdateInventoryItem(params);
        break;
      case 'deleteInventoryItem':
        result = handleDeleteInventoryItem(params);
        break;
      case 'getAllPRs':
        result = handleGetAllPRs(params);
        break;
      case 'getPendingQuotations':
        result = handleGetPendingQuotations(params);
        break;
      case 'approveQuotation':
        result = handleApproveQuotation(params);
        break;
      case 'updateQuotationDriveLink':
        result = handleUpdateQuotationDriveLink(params);
        break;
      case 'reviseQuotation':
        result = handleReviseQuotation(params);
        break;
      case 'getMyRejectedQuotations':
        result = handleGetMyRejectedQuotations(params);
        break;
      case 'getPendingItems':
        result = handleGetPendingItems(params);
        break;
      case 'updatePRPricing':
        result = handleUpdatePRPricing(params);
        break;
      case 'getQuotationSummary':
        result = handleGetQuotationSummary(params);
        break;
      case 'getQuotationApprovalStatus':
        result = handleGetQuotationApprovalStatus(params);
        break;
      case 'finalizeQuotation':
        result = handleFinalizeQuotation(params);
        break;
      case 'getNextQuotationNumber':
        result = handleGetNextQuotationNumber(params);
        break;
      case 'submitAdminDailyReport':
        result = handleSubmitAdminDailyReport(params);
        break;
      case 'getAdminDailyReports':
        result = handleGetAdminDailyReports(params);
        break;
      case 'getSalesOrders':
        result = handleGetSalesOrders(params);
        break;
      case 'createSalesOrder':
        result = handleCreateSalesOrder(params);
        break;
      case 'updateSOStatus':
        result = handleUpdateSOStatus(params);
        break;
      case 'updateSalesOrder':
        result = handleUpdateSalesOrder(params);
        break;
      case 'deleteSalesOrder':
        result = handleDeleteSalesOrder(params);
        break;
      case 'getSOStats':
        result = handleGetSOStats();
        break;
      case 'getSODocuments':
        result = handleGetSODocuments(params);
        break;
      case 'savePORecord':
        result = handleSavePORecord(params);
        break;
      case 'getPORecords':
        result = handleGetPORecords(params);
        break;
      case 'approvePO':
        result = handleApprovePO(params);
        break;
      case 'sendPOEmail':
        result = handleSendPOEmail(params);
        break;
      case 'sendAdminEmail':
        result = handleSendAdminEmail(params);
        break;
      case 'sendAcctEmail':
        result = handleSendAcctEmail(params);
        break;
      case 'getPOStats':
        result = handleGetPOStats();
        break;
      case 'savePricingSubmission':
        result = handleSavePricingSubmission(params);
        break;
      case 'getPricingSubmissions':
        result = handleGetPricingSubmissions(params);
        break;
      case 'getPriceHistory':
        result = handleGetPriceHistory(params);
        break;
      case 'getShipments':
        result = handleGetShipments(params);
        break;
      case 'saveShipment':
        result = handleSaveShipment(params);
        break;
      case 'uploadShipmentDoc':
        result = handleUploadShipmentDoc(params);
        break;
      case 'deleteShipmentDoc':
        result = handleDeleteShipmentDoc(params);
        break;
      case 'forwardPRToPricing':
        result = handleForwardPRToPricing(params);
        break;
      case 'applyPricingToPR':
        result = handleApplyPricingToPR(params);
        break;
      case 'markSentToSales':
        result = handleMarkSentToSales(params);
        break;

      // HR-Marketing
      case 'getHRDailyReports':
        result = handleGetHRDailyReports(params);
        break;
      case 'getRecruitmentPipeline':
        result = handleGetRecruitmentPipeline(params);
        break;
      case 'getRecruitmentStats':
        result = handleGetRecruitmentStats(params);
        break;
      case 'getHRTasks':
        result = handleGetHRTasks(params);
        break;
      case 'getHRTaskStats':
        result = handleGetHRTaskStats(params);
        break;
      case 'getEmployees':
        result = handleGetEmployees(params);
        break;
      case 'getHRSummary':
        result = handleGetHRSummary(params);
        break;

      // Leave & Attendance
      case 'getLeaveRequests':
        result = handleGetLeaveRequests(params);
        break;
      case 'getLeaveStats':
        result = handleGetLeaveStats(params);
        break;

      // Performance Reviews
      case 'getPerformanceReviews':
        result = handleGetPerformanceReviews(params);
        break;

      // Training
      case 'getTrainingPrograms':
        result = handleGetTrainingPrograms(params);
        break;

      // Memos
      case 'getMemos':
        result = handleGetMemos(params);
        break;

      // Grievances
      case 'getGrievances':
        result = handleGetGrievances(params);
        break;

      // Marketing Campaigns
      case 'getCampaigns':
        result = handleGetCampaigns(params);
        break;
      case 'getCampaignStats':
        result = handleGetCampaignStats(params);
        break;

      // Content Calendar
      case 'getContentCalendar':
        result = handleGetContentCalendar(params);
        break;

      // Accreditations
      case 'getAccreditations':
        result = handleGetAccreditations(params);
        break;

      // HR Analytics
      case 'getHRAnalytics':
        result = handleGetHRAnalytics(params);
        break;
      case 'getBirthdayAnniversary':
        result = handleGetBirthdayAnniversary(params);
        break;

      // New: My Daily Reports (sales agent history)
      case 'getMyDailyReports':
        result = handleGetMyDailyReports(params);
        break;

      // New: Quotation approval notifications for sales

      // New: Link PR to Quotation by RFQ
      case 'linkPRToQuotation':
        result = handleLinkPRToQuotation(params);
        break;

      // New: Accounting Daily Report
      case 'submitAccountingDailyReport':
        result = handleSubmitAccountingDailyReport(params);
        break;

      // New: All daily reports for management
      case 'getAllDailyReports':
        result = handleGetAllDailyReports(params);
        break;

      // MRO/MI Queue
      case 'getAllMROs':
        result = handleGetAllMROs(params);
        break;
      case 'getAllMIs':
        result = handleGetAllMIs(params);
        break;

      // Payroll
      case 'getPayrollEmployees':
        result = handleGetPayrollEmployees();
        break;
      case 'savePayrollEmployee':
        result = handleSavePayrollEmployee(params);
        break;
      case 'deletePayrollEmployee':
        result = handleDeletePayrollEmployee(params);
        break;
      case 'getPayrollHours':
        result = handleGetPayrollHours(params);
        break;
      case 'savePayrollHours':
        result = handleSavePayrollHours(params);
        break;
      case 'getPayrollHolidays':                  // A259
        result = handleGetPayrollHolidays(params);
        break;
      case 'savePayrollHolidays':                 // A259
        result = handleSavePayrollHolidays(params);
        break;
      case 'getPayrollRegister':
        result = handleGetPayrollRegister(params);
        break;
      case 'savePayrollRegister':
        result = handleSavePayrollRegister(params);
        break;
      case 'get13thMonthPay':
        result = handleGet13thMonthPay(params);
        break;
      case 'get13thMonthImport':                   // A425 — the year's imported 13th month (director)
        result = handleGet13thMonthImport(params);
        break;
      case 'getPayrollRateHistory':               // A198 — read-only salary-change audit
        result = handleGetPayrollRateHistory(params);
        break;
      case 'getPayrollIncentives':                // A229 — per-cutoff incentives + the per-employee record
        result = handleGetPayrollIncentives(params);
        break;
      /* The two writes are registered on BOTH doors, matching savePayrollRegister above — api.js
         routes a NO_CACHE_ACTION through POST, but the GET path stays reachable. */
      case 'savePayrollIncentive':
        result = handleSavePayrollIncentive(params);
        break;
      case 'voidPayrollIncentive':
        result = handleVoidPayrollIncentive(params);
        break;
      case 'getIncentivesToRecord':               // A417 — accounting's list of incentives to put in Expenses
        result = handleGetIncentivesToRecord(params);
        break;
      case 'getDtrs':                             // A422 — a cutoff's daily time records (hr, director, admin, management)
        result = handleGetDtrs(params);
        break;
      case 'getMyDtrs':                           // A422 — the signed-in person's own (identity from the token)
        result = handleGetMyDtrs(params);
        break;
      case 'getMySignature':                      // A437 — the signed-in person's own signature picture
        result = handleGetMySignature(params);
        break;
      case 'verifyDtrSign':                       // A437 — what a printed Ref stands for (hr, director, admin, management)
        result = handleVerifyDtrSign(params);
        break;
      case 'getSalaryNotices':                    // A440 — every salary notice (director, hr)
        result = handleGetSalaryNotices(params);
        break;
      case 'getMySalaryNotices':                  // A440 — the signed-in person's own (identity from the token)
        result = handleGetMySalaryNotices(params);
        break;
      case 'getMyAttendance':                     // A435 — the signed-in person's time in and out today
        result = handleGetMyAttendance(params);
        break;
      case 'getAttendance':                       // A435 — everyone's taps (places for hr / director only)
        result = handleGetAttendance(params);
        break;
      case 'getDtrForPdf':                        // A422 — one record (owner or viewer) or a cutoff (viewer), for the PDF
        result = handleGetDtrForPdf(params);
        break;
      case 'markIncentiveRecorded':               // A417 — on both doors, like the incentive writes above
        result = handleMarkIncentiveRecorded(params);
        break;
      /* A275 — salary deductions. Registered on BOTH doors for the same reason the incentive
         writes are: api.js routes a NO_CACHE_ACTION through POST, but the GET path stays reachable. */
      case 'getSalaryDeductions':
        result = handleGetSalaryDeductions(params);
        break;
      case 'getMyPayslips':                        // A312 — identity-scoped, like the one below
        result = handleGetMyPayslips(params);
        break;
      case 'getMySalaryDeductions':
        result = handleGetMySalaryDeductions(params);
        break;
      case 'saveSalaryDeduction':
        result = handleSaveSalaryDeduction(params);
        break;
      case 'attachSalaryDeductionForm':
        result = handleAttachSalaryDeductionForm(params);
        break;
      case 'activateSalaryDeduction':
        result = handleActivateSalaryDeduction(params);
        break;
      case 'cancelSalaryDeduction':
        result = handleCancelSalaryDeduction(params);
        break;
      case 'voidSalaryDeductionPosting':
        result = handleVoidSalaryDeductionPosting(params);
        break;
      case 'skipSalaryDeductionCutoff':
        result = handleSkipSalaryDeductionCutoff(params);
        break;
      case 'getBankAccounts':
        result = handleGetBankAccounts();
        break;
      case 'getBankTransactions':
        result = handleGetBankTransactions(params);
        break;
      case 'getDirectorPayables':
        result = handleGetDirectorPayables(params);
        break;
      case 'getPayrollContributionTables':                  // A321
        result = handleGetPayrollContributionTables(params);
        break;
      case 'getPayrollEmployerShares':                      // A321
        result = handleGetPayrollEmployerShares(params);
        break;
      case 'getPayrollApprovals':
        result = handleGetPayrollApprovals(params);
        break;
      case 'getPayrollApprovalSnapshot':
        result = handleGetPayrollApprovalSnapshot(params);
        break;
      case 'submitPayrollForApproval':
        result = handleSubmitPayrollForApproval(params);
        break;
      case 'decidePayrollApproval':
        result = handleDecidePayrollApproval(params);
        break;

      case 'getShipmentTimeline':
        result = handleGetShipmentTimeline(params);
        break;

      case 'getShipmentHistory':
        result = handleGetShipmentHistory(params);
        break;
      case 'getGlobalAuditLog':
        result = handleGetGlobalAuditLog(params);
        break;
      case 'getAuditLogFilterValues':
        result = handleGetAuditLogFilterValues(params);
        break;

      case 'getCodeVersion':                       // A275 — is the pasted build the current one?
        result = { success: true, version: CODE_VERSION,
                   hasSalaryDeductions: (typeof handleGetSalaryDeductions === 'function') };
        break;
      case 'validateSession':
        result = handleValidateSession(params);
        break;
      case 'setEmailCredentials':
        result = handleSetEmailCredentials(params);
        break;
      case 'getEmailCredentialsForBackend':
        result = handleGetEmailCredentialsForBackend(params);
        break;
      case 'getUsersForBackend':
        result = handleGetUsersForBackend(params);
        break;
      case 'getMyLeaves':
        result = handleGetMyLeaves(params);
        break;
      case 'getActiveMemosForUser':
        result = handleGetActiveMemosForUser(params);
        break;
      case 'getFinancialBreakdown':
        result = handleGetFinancialBreakdown(params);
        break;
      case 'getAdminDailyAutofill':
        result = handleGetAdminDailyAutofill(params);
        break;
      case 'getAccountingDailyAutofill':
        result = handleGetAccountingDailyAutofill(params);
        break;
      case 'getHrDailyAutofill':
        result = handleGetHrDailyAutofill(params);
        break;

      default:
        result = { success: false, message: 'Unknown action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: 'Server error: ' + err.message };
  }

  var output = ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
  return output;
}

// ─── ACTION: validateSession (for Flask backend) ─────────────
function handleValidateSession(params) {
  var token = String(params.token || '');
  var session = validateSession(token);
  if (!session) return { success: true, valid: false };
  return {
    success: true,
    valid: true,
    username: session.username,
    name: session.fullName,
    role: session.role
  };
}

// ─── Email credential storage (Fernet-encrypted blob) ────────
function _emailCredsColumnIndex_(usersSheet) {
  var header = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
  for (var c = 0; c < header.length; c++) {
    if (String(header[c]).trim() === 'godaddyCredsEnc') return c;
  }
  // Auto-create header at end
  var newCol = header.length + 1;
  usersSheet.getRange(1, newCol).setValue('godaddyCredsEnc');
  return newCol - 1;
}

function _findUserRowByUsername_(usersSheet, username) {
  var data = usersSheet.getDataRange().getValues();
  var target = String(username || '').trim().toLowerCase();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === target) {
      return { rowIndex: i + 1, row: data[i] };
    }
  }
  return null;
}

function handleSetEmailCredentials(params) {
  var sharedSecret = PropertiesService.getScriptProperties().getProperty('INTERNAL_SHARED_SECRET');
  if (!sharedSecret || !_ctEq(String(params.sharedSecret || ''), sharedSecret)) {
    return { success: false, message: 'Forbidden' };
  }
  var token = String(params.token || '');
  var session = validateSession(token);
  if (!session) return { success: false, message: 'Invalid session' };

  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var found = _findUserRowByUsername_(usersSheet, session.username);
  if (!found) return { success: false, message: 'User not found' };

  var colIdx = _emailCredsColumnIndex_(usersSheet);
  usersSheet.getRange(found.rowIndex, colIdx + 1).setValue(String(params.encBlob || ''));
  return { success: true };
}

function handleGetEmailCredentialsForBackend(params) {
  var sharedSecret = PropertiesService.getScriptProperties().getProperty('INTERNAL_SHARED_SECRET');
  if (!sharedSecret || !_ctEq(String(params.sharedSecret || ''), sharedSecret)) {
    return { success: false, message: 'Forbidden' };
  }
  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var found = _findUserRowByUsername_(usersSheet, params.username);
  if (!found) return { success: false, message: 'User not found' };

  var colIdx = _emailCredsColumnIndex_(usersSheet);
  var encBlob = String(found.row[colIdx] || '');
  return { success: true, encBlob: encBlob };
}

// Backend-only user roster (shared-secret gated, like the creds handler above). Returns
// username/role/fullName ONLY — never the password or encrypted email-creds columns.
// Used by the Flask /api/email/users proxy for the oversight sent-email aggregation.
function handleGetUsersForBackend(params) {
  var sharedSecret = PropertiesService.getScriptProperties().getProperty('INTERNAL_SHARED_SECRET');
  if (!sharedSecret || !_ctEq(String(params.sharedSecret || ''), sharedSecret)) {
    return { success: false, message: 'Forbidden' };
  }
  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var data = usersSheet.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < data.length; i++) {
    var username = String(data[i][0] || '').trim();
    if (!username) continue;
    users.push({
      username: username,
      role: String(data[i][2] || '').trim().toLowerCase(),
      fullName: String(data[i][3] || '').trim()
    });
  }
  return { success: true, users: users };
}

// ─── ACTION: login ───────────────────────────────────────────
function handleLogin(user, pass) {
  if (!user || !pass) {
    return { success: false, message: 'Username and password are required' };
  }

  // Rate limiting: 5 attempts per 15 minutes per username
  var cacheKey = 'login_attempts_' + user.trim().toLowerCase();
  var cache = CacheService.getScriptCache();
  var attemptsRaw = cache.get(cacheKey);
  var attempts = attemptsRaw ? parseInt(attemptsRaw) : 0;

  if (attempts >= 5) {
    return { success: false, message: 'Too many login attempts. Please wait 15 minutes and try again.' };
  }

  var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var data = sheet.getDataRange().getValues();

  // Skip header row
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var username = String(row[0]).trim();
    var role = String(row[2]).trim().toLowerCase();
    var fullName = String(row[3]).trim();
    var quotationSheetId = String(row[4]).trim();
    var prSheetId = String(row[5]).trim();
    var poSheetId = String(row[6]).trim();
    var appUrlQuotation = String(row[7]).trim();
    var appUrlPR = String(row[8]).trim();
    var appUrlPO = String(row[9]).trim();
    var mroSheetId = String(row[10]).trim();
    var appUrlMRO = String(row[11]).trim();
    var trainingModeRaw = row[12];
    var trainingMode = (trainingModeRaw === true || String(trainingModeRaw).trim().toLowerCase() === 'true' || String(trainingModeRaw).trim() === '1');

    if (username === user.trim()) {
      if (_pwCheck_(sheet, i + 1, row, pass)) {      // AS-1 — hashed, or legacy Base64 migrated on this login
        // Reset rate limit on successful login
        cache.remove(cacheKey);
        logLogin(username, fullName, role);

        // Generate session token
        var token = generateSessionToken(username, fullName, role);

        return {
          success: true,
          token: token,
          name: fullName,
          role: role,
          username: username,
          quotationSheetId: quotationSheetId,
          prSheetId: prSheetId,
          poSheetId: poSheetId,
          mroSheetId: mroSheetId,
          appUrls: {
            quotation: appUrlQuotation,
            pr: appUrlPR,
            po: appUrlPO,
            mro: appUrlMRO
          },
          trainingMode: trainingMode
        };
      } else {
        // Increment failed attempts (expires in 900 seconds = 15 min)
        cache.put(cacheKey, String(attempts + 1), 900);
        var remaining = 4 - attempts;
        var msg = remaining > 0
          ? 'Invalid credentials. ' + remaining + ' attempt(s) remaining.'
          : 'Too many login attempts. Please wait 15 minutes and try again.';
        return { success: false, message: msg };
      }
    }
  }

  // User not found — still increment to prevent username enumeration
  cache.put(cacheKey, String(attempts + 1), 900);
  return { success: false, message: 'Invalid credentials' };
}

// ─── ACTION: getStats ────────────────────────────────────────
function handleGetStats(params) {
  var agentName = params.agentName;
  var quotationSheetId = params.quotationSheetId;
  var prSheetId = params.prSheetId;
  var poSheetId = params.poSheetId;
  var range = params.range || 'month';

  var dateRange = getDateRange(range);

  var quotations = countDocuments(quotationSheetId, agentName, dateRange);
  var prs = countPRDocuments(prSheetId, dateRange);
  var pos = countDocuments(poSheetId, agentName, dateRange);

  return {
    success: true,
    quotations: quotations,
    prs: prs,
    pos: pos
  };
}

// ─── ACTION: getDailyTrend ───────────────────────────────────
function handleGetDailyTrend(params) {
  var agentName = params.agentName;
  var quotationSheetId = params.quotationSheetId;
  var prSheetId = params.prSheetId;
  var poSheetId = params.poSheetId;
  var days = parseInt(params.days) || 30;

  var today = new Date();
  today.setHours(0, 0, 0, 0);

  // Build date map for last N days
  var dateMap = {};
  for (var d = days - 1; d >= 0; d--) {
    var date = new Date(today);
    date.setDate(date.getDate() - d);
    var key = formatDate(date);
    dateMap[key] = { date: key, quotations: 0, prs: 0, pos: 0 };
  }

  var startDate = new Date(today);
  startDate.setDate(startDate.getDate() - (days - 1));
  var dateRange = { start: startDate, end: new Date() };

  // Count quotations per day
  countDocumentsPerDay(quotationSheetId, agentName, dateRange, dateMap, 'quotations');
  countPRDocumentsPerDay(prSheetId, dateRange, dateMap, 'prs');
  countDocumentsPerDay(poSheetId, agentName, dateRange, dateMap, 'pos');

  // Convert map to sorted array
  var result = [];
  var keys = Object.keys(dateMap).sort();
  for (var i = 0; i < keys.length; i++) {
    result.push(dateMap[keys[i]]);
  }

  return { success: true, data: result };
}

// ─── ACTION: getClientRanking ────────────────────────────────
function handleGetClientRanking(params) {
  var agentName = params.agentName;
  var quotationSheetId = params.quotationSheetId;
  var range = params.range || 'month';

  var dateRange = getDateRange(range);

  try {
    var sheet = SpreadsheetApp.openById(quotationSheetId).getSheets()[0];
    var data = sheet.getDataRange().getValues();
  } catch (err) {
    return { success: true, data: [] };
  }

  var clientCount = {};

  for (var i = 1; i < data.length; i++) {
    var rowDate = parseSheetDate(data[i][0]);
    var rowAgent = String(data[i][1]).trim();
    var clientName = String(data[i][5]).trim();   // A325 — column F is the client; C is the (unique) reference no

    if (!rowDate || !clientName) continue;
    if (agentName && rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;
    if (rowDate < dateRange.start || rowDate > dateRange.end) continue;

    clientCount[clientName] = (clientCount[clientName] || 0) + 1;
  }

  // Sort and return top 10
  var sorted = Object.keys(clientCount).map(function(client) {
    return { client: client, count: clientCount[client] };
  }).sort(function(a, b) {
    return b.count - a.count;
  }).slice(0, 10);

  return { success: true, data: sorted };
}

// ─── ACTION: getTeamSummary ──────────────────────────────────
function handleGetTeamSummary() {
  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var usersData = usersSheet.getDataRange().getValues();
  var dateRange = getDateRange('month');
  var allTimeRange = getDateRange('all');

  // Last month range for trend comparison
  var now = new Date();
  var lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  lastMonthStart.setHours(0, 0, 0, 0);
  var lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  lastMonthEnd.setHours(23, 59, 59, 999);
  var lastMonthRange = { start: lastMonthStart, end: lastMonthEnd };

  // Load targets for current month
  var currentMonth = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2);
  var targetMap = {};
  try {
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var targetSheet = ss.getSheetByName('Sales Targets');
    if (targetSheet) {
      var tData = targetSheet.getDataRange().getValues();
      for (var t = 1; t < tData.length; t++) {
        var tMonth = String(tData[t][0]).trim();
        var tAgent = String(tData[t][1]).trim().toLowerCase();
        if (tMonth === currentMonth) {
          targetMap[tAgent] = {
            quotationTarget: parseInt(tData[t][2]) || 0,
            prTarget: parseInt(tData[t][3]) || 0,
            callTarget: parseInt(tData[t][4]) || 0
          };
        }
      }
    }
  } catch (e) {}

  var teamData = [];

  for (var i = 1; i < usersData.length; i++) {
    var role = String(usersData[i][2]).trim().toLowerCase();
    if (role !== 'sales') continue;

    var fullName = String(usersData[i][3]).trim();
    var quotationSheetId = String(usersData[i][4]).trim();
    var prSheetId = String(usersData[i][5]).trim();
    var poSheetId = String(usersData[i][6]).trim();

    var quotations = countDocuments(quotationSheetId, fullName, dateRange);
    var quotationsTotal = countDocuments(quotationSheetId, fullName, allTimeRange);
    var prs = countPRDocuments(prSheetId, dateRange);
    var pos = countDocuments(poSheetId, fullName, dateRange);

    // Last month for trend
    var prevQuotations = countDocuments(quotationSheetId, fullName, lastMonthRange);
    var prevPRs = countPRDocuments(prSheetId, lastMonthRange);
    var prevPOs = countDocuments(poSheetId, fullName, lastMonthRange);

    var targets = targetMap[fullName.toLowerCase()] || { quotationTarget: 0, prTarget: 0, callTarget: 0 };

    teamData.push({
      name: fullName,
      quotations: quotations,
      quotationsTotal: quotationsTotal,
      prs: prs,
      pos: pos,
      total: quotations + prs + pos,
      prevTotal: prevQuotations + prevPRs + prevPOs,
      quotationTarget: targets.quotationTarget,
      prTarget: targets.prTarget,
      callTarget: targets.callTarget
    });
  }

  // Sort by total descending
  teamData.sort(function(a, b) {
    return b.total - a.total;
  });

  return { success: true, data: teamData };
}

// ─── ACTION: getHotLeads ─────────────────────────────────────
function handleGetHotLeads() {
  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var usersData = usersSheet.getDataRange().getValues();
  var dateRange = getDateRange('month');

  var clientMap = {}; // { clientName: { count: N, agents: Set } }

  for (var i = 1; i < usersData.length; i++) {
    var role = String(usersData[i][2]).trim().toLowerCase();
    if (role === 'admin') continue;

    var agentName = String(usersData[i][3]).trim();
    var quotationSheetId = String(usersData[i][4]).trim();

    try {
      var sheet = SpreadsheetApp.openById(quotationSheetId).getSheets()[0];
      var data = sheet.getDataRange().getValues();
    } catch (err) {
      continue;
    }

    for (var j = 1; j < data.length; j++) {
      var rowDate = parseSheetDate(data[j][0]);
      var clientName = String(data[j][5]).trim();   // A325 — column F is the client; C is the (unique) reference no

      if (!rowDate || !clientName) continue;
      if (rowDate < dateRange.start || rowDate > dateRange.end) continue;

      if (!clientMap[clientName]) {
        clientMap[clientName] = { count: 0, agents: [] };
      }
      clientMap[clientName].count++;
      if (clientMap[clientName].agents.indexOf(agentName) === -1) {
        clientMap[clientName].agents.push(agentName);
      }
    }
  }

  // Filter clients with 3+ RFQs
  var hotLeads = [];
  var clients = Object.keys(clientMap);
  for (var k = 0; k < clients.length; k++) {
    var entry = clientMap[clients[k]];
    if (entry.count >= 3) {
      hotLeads.push({
        client: clients[k],
        rfqCount: entry.count,
        agents: entry.agents
      });
    }
  }

  hotLeads.sort(function(a, b) {
    return b.rfqCount - a.rfqCount;
  });

  return { success: true, data: hotLeads };
}

// ─── ACTION: getDailyActivityAlert ───────────────────────────
function handleDailyActivityAlert() {
  var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
  var usersData = usersSheet.getDataRange().getValues();
  var todayRange = getDateRange('today');

  var inactiveAgents = [];
  var teamTotals = { quotations: 0, prs: 0, pos: 0 };

  for (var i = 1; i < usersData.length; i++) {
    var role = String(usersData[i][2]).trim().toLowerCase();
    if (role === 'admin') continue;

    var fullName = String(usersData[i][3]).trim();
    var quotationSheetId = String(usersData[i][4]).trim();
    var prSheetId = String(usersData[i][5]).trim();
    var poSheetId = String(usersData[i][6]).trim();

    var q = countDocuments(quotationSheetId, fullName, todayRange);
    var p = countPRDocuments(prSheetId, todayRange);
    var o = countDocuments(poSheetId, fullName, todayRange);

    teamTotals.quotations += q;
    teamTotals.prs += p;
    teamTotals.pos += o;

    if (q + p + o === 0) {
      inactiveAgents.push({ name: fullName });
    }
  }

  // Send reminder emails to inactive agents
  for (var j = 0; j < inactiveAgents.length; j++) {
    try {
      // Note: You'd need email column in Users sheet for this to work.
      // For now, we log the inactive agent.
      Logger.log('Inactive agent: ' + inactiveAgents[j].name);
    } catch (err) {
      Logger.log('Email error: ' + err.message);
    }
  }

  // Send manager summary
  try {
    var managerRow = null;
    for (var m = 1; m < usersData.length; m++) {
      if (String(usersData[m][2]).trim().toLowerCase() === 'admin') {
        managerRow = usersData[m];
        break;
      }
    }

    if (managerRow && _alertEmail()) {
      var subject = 'Daily Sales Team Summary — ' + formatDate(new Date());
      var body = 'Team Totals Today:\n' +
        '- Quotations: ' + teamTotals.quotations + '\n' +
        '- PRs: ' + teamTotals.prs + '\n' +
        '- POs: ' + teamTotals.pos + '\n\n' +
        'Inactive Agents: ' + (inactiveAgents.length > 0
          ? inactiveAgents.map(function(a) { return a.name; }).join(', ')
          : 'None — all agents were active today!');

      MailApp.sendEmail(_alertEmail(), subject, body);
    }
  } catch (err) {
    Logger.log('Manager email error: ' + err.message);
  }

  return {
    success: true,
    inactiveAgents: inactiveAgents,
    teamTotals: teamTotals
  };
}

// ─── Trigger Setup (run once manually) ───────────────────────
function setupDailyTrigger() {
  // Delete existing triggers for this function
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runDailyAlert') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  // Create new daily trigger at 5 PM
  ScriptApp.newTrigger('runDailyAlert')
    .timeBased()
    .atHour(17)
    .everyDays(1)
    .create();

  Logger.log('Daily trigger set for 5 PM');
}

function runDailyAlert() {
  handleDailyActivityAlert();
}

// ─── Helper: Count documents in a sheet ──────────────────────
function countDocuments(sheetId, agentName, dateRange) {
  if (!sheetId || sheetId === 'undefined' || sheetId === '') return 0;

  try {
    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var data = sheet.getDataRange().getValues();
  } catch (err) {
    return 0;
  }

  var count = 0;
  for (var i = 1; i < data.length; i++) {
    var rowDate = parseSheetDate(data[i][0]);
    var rowAgent = String(data[i][1]).trim();

    if (!rowDate) continue;
    if (agentName && rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;
    if (rowDate < dateRange.start || rowDate > dateRange.end) continue;

    count++;
  }

  return count;
}

// ─── Helper: Count documents per day ─────────────────────────
function countDocumentsPerDay(sheetId, agentName, dateRange, dateMap, field) {
  if (!sheetId || sheetId === 'undefined' || sheetId === '') return;

  try {
    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var data = sheet.getDataRange().getValues();
  } catch (err) {
    return;
  }

  for (var i = 1; i < data.length; i++) {
    var rowDate = parseSheetDate(data[i][0]);
    var rowAgent = String(data[i][1]).trim();

    if (!rowDate) continue;
    if (agentName && rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;
    if (rowDate < dateRange.start || rowDate > dateRange.end) continue;

    var key = formatDate(rowDate);
    if (dateMap[key]) {
      dateMap[key][field]++;
    }
  }
}

// ─── Helper: Count PR documents (date in col E, index 4; per-agent sheet) ──
function countPRDocuments(sheetId, dateRange) {
  if (!sheetId || sheetId === 'undefined' || sheetId === '') return 0;

  try {
    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var data = sheet.getDataRange().getValues();
  } catch (err) {
    return 0;
  }

  var count = 0;
  for (var i = 1; i < data.length; i++) {
    var rowDate = parseSheetDate(data[i][4]); // PR date is in column E (index 4)
    if (!rowDate) continue;
    if (rowDate < dateRange.start || rowDate > dateRange.end) continue;
    count++;
  }
  return count;
}

// ─── Helper: Count PR documents per day ────────────────────────
function countPRDocumentsPerDay(sheetId, dateRange, dateMap, field) {
  if (!sheetId || sheetId === 'undefined' || sheetId === '') return;

  try {
    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var data = sheet.getDataRange().getValues();
  } catch (err) {
    return;
  }

  for (var i = 1; i < data.length; i++) {
    var rowDate = parseSheetDate(data[i][4]); // PR date is in column E (index 4)
    if (!rowDate) continue;
    if (rowDate < dateRange.start || rowDate > dateRange.end) continue;
    var key = formatDate(rowDate);
    if (dateMap[key]) {
      dateMap[key][field]++;
    }
  }
}

// ─── Helper: Get date range from filter ──────────────────────
function getDateRange(range) {
  var now = new Date();
  var start = new Date();
  var end = new Date();

  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  switch (range) {
    case 'today':
      // start and end are already today
      break;
    case 'week':
      var dayOfWeek = start.getDay();
      var diff = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // Monday start
      start.setDate(start.getDate() - diff);
      break;
    case 'month':
      start.setDate(1);
      break;
    case 'all':
      start = new Date(2000, 0, 1);
      break;
    default:
      start.setDate(1); // default to month
  }

  return { start: start, end: end };
}

// ─── Helper: Parse sheet date ────────────────────────────────
function parseSheetDate(value) {
  if (!value) return null;

  if (value instanceof Date) {
    var d = new Date(value);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  var str = String(value).trim();
  var parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    parsed.setHours(0, 0, 0, 0);
    return parsed;
  }

  return null;
}

// ─── Helper: Format date as YYYY-MM-DD ───────────────────────
function formatDate(date) {
  var y = date.getFullYear();
  var m = ('0' + (date.getMonth() + 1)).slice(-2);
  var d = ('0' + date.getDate()).slice(-2);
  return y + '-' + m + '-' + d;
}

// ─── Helper: Format date+time as YYYY-MM-DD HH:MM:SS ─────────
function formatDateTime(date) {
  if (!(date instanceof Date)) return String(date);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

// ─── Helper: Log login to Login Tracker Sheet ──────────────────
function logLogin(username, fullName, role) {
  try {
    if (!LOGIN_TRACKER_SHEET_ID || LOGIN_TRACKER_SHEET_ID === '') return;
    var sheet = SpreadsheetApp.openById(LOGIN_TRACKER_SHEET_ID).getSheets()[0];
    sheet.appendRow([new Date(), username, fullName, role]);
  } catch (err) {
    Logger.log('Login tracker error: ' + err.message);
  }
}

// ─── ACTION: getLoginLog ─────────────────────────────────────
function handleGetLoginLog(params) {
  try {
    if (!LOGIN_TRACKER_SHEET_ID || LOGIN_TRACKER_SHEET_ID === '') {
      return { success: false, message: 'Login tracker sheet not configured' };
    }

    var sheet = SpreadsheetApp.openById(LOGIN_TRACKER_SHEET_ID).getSheets()[0];
    var data = sheet.getDataRange().getValues();
    var limit = parseInt(params.limit) || 100;
    var logs = [];

    // Read in reverse order (newest first), skip header
    for (var i = data.length - 1; i >= 1; i--) {
      var row = data[i];
      logs.push({
        timestamp: formatDateTime(row[0]),
        username: String(row[1]).trim(),
        fullName: String(row[2]).trim(),
        role: String(row[3]).trim()
      });
      if (logs.length >= limit) break;
    }

    return { success: true, data: logs };
  } catch (err) {
    return { success: false, message: 'Unable to read login log: ' + err.message };
  }
}

// ─── ACTION: getClientTracker ───────────────────────────────
function handleGetClientTracker(params) {
  var agentName = params.agentName;
  var quotationSheetId = params.quotationSheetId;
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var documents = [];

  // Read Quotation Sheet only (PRs are on the Pending Items page)
  // Columns: Date | Agent Name | Reference No | RFQ No. | Subject | Client | Contact Person | Email | Total Amount | Status | Follow Up Date
  if (quotationSheetId && quotationSheetId !== 'undefined' && quotationSheetId !== '') {
    try {
      var qSheet = SpreadsheetApp.openById(quotationSheetId).getSheets()[0];
      var qData = qSheet.getDataRange().getValues();
      for (var i = 1; i < qData.length; i++) {
        var rowAgent = String(qData[i][1]).trim();
        if (agentName && rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;
        var rowDate = parseSheetDate(qData[i][0]);
        if (!rowDate) continue;
        var daysSince = Math.floor((today - rowDate) / (1000 * 60 * 60 * 24));
        var status = String(qData[i][9] || '').trim() || 'Pending';
        var followUpDate = '';
        if (qData[i][10]) {
          var fDate = parseSheetDate(qData[i][10]);
          if (fDate) followUpDate = formatDate(fDate);
        }
        documents.push({
          type: 'Quotation',
          clientName: String(qData[i][5]).trim(),
          documentNumber: String(qData[i][2]).trim(),
          dateSent: formatDate(rowDate),
          daysSinceSent: daysSince,
          status: status,
          amount: qData[i][8] || '',
          rfqSource: String(qData[i][3]).trim() || '',
          followUpDate: followUpDate,
          driveLink: String(qData[i][11] || '').trim(),
          adminApproval: String(qData[i][12] || '').trim(),
          managementApproval: String(qData[i][13] || '').trim(),
          overallStatus: String(qData[i][14] || '').trim(),
          sheetId: quotationSheetId,
          rowIndex: i + 1
        });
      }
    } catch (err) { /* skip if sheet not accessible */ }
  }

  // Sort by date descending (most recent first)
  documents.sort(function(a, b) {
    return a.daysSinceSent - b.daysSinceSent;
  });

  return { success: true, data: documents };
}

// ─── ACTION: updateTrackerRow ───────────────────────────────
function handleUpdateTrackerRow(params) {
  try {
    var sheetId = params.sheetId;
    var rowIndex = parseInt(params.rowIndex);
    var status = params.status || '';
    var followUpDate = params.followUpDate || '';
    var sheetType = params.sheetType || 'Quotation';

    if (!sheetId || !rowIndex) {
      return { success: false, message: 'Missing sheetId or rowIndex' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];

    if (sheetType === 'Quotation') {
      // Status = col J (10), Follow Up = col K (11)
      if (status) sheet.getRange(rowIndex, 10).setValue(status);
      if (followUpDate) sheet.getRange(rowIndex, 11).setValue(followUpDate);
    } else {
      // PR: Status = col K (11), Follow Up = col L (12)
      if (status) sheet.getRange(rowIndex, 11).setValue(status);
      if (followUpDate) sheet.getRange(rowIndex, 12).setValue(followUpDate);
    }

    return { success: true, message: 'Updated successfully' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getAllPRs (admin cross-agent view) ────────────
function handleGetAllPRs(params) {
  try {
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var allPRs = [];

    for (var i = 1; i < usersData.length; i++) {
      var role = String(usersData[i][2]).trim().toLowerCase();
      if (role !== 'sales' && role !== 'admin') continue;

      var agentName = String(usersData[i][3]).trim();
      var prSheetId = String(usersData[i][5]).trim();
      if (!prSheetId || prSheetId === 'undefined') continue;

      try {
        var pSheet = SpreadsheetApp.openById(prSheetId).getSheets()[0];
        var pData = pSheet.getDataRange().getValues();
        for (var j = 1; j < pData.length; j++) {
          var prDate = parseSheetDate(pData[j][4]);
          if (!prDate) continue;
          var daysSince = Math.floor((today - prDate) / (1000 * 60 * 60 * 24));
          var status = String(pData[j][10] || '').trim() || 'Pending';
          var followUp = '';
          if (pData[j][11]) {
            var fDate = parseSheetDate(pData[j][11]);
            if (fDate) followUp = formatDate(fDate);
          }
          allPRs.push({
            agentName: agentName,
            clientName: String(pData[j][0]).trim(),
            contactPerson: String(pData[j][1]).trim(),
            prNumber: String(pData[j][3]).trim(),
            refNumber: String(pData[j][2]).trim(),
            dateSent: formatDate(prDate),
            daysSinceSent: daysSince,
            itemDescription: String(pData[j][5]).trim(),
            status: status,
            followUpDate: followUp,
            driveLink: String(pData[j][14] || '').trim(),
            sheetId: prSheetId,
            rowIndex: j + 1
          });
        }
      } catch (err) { /* skip inaccessible sheets */ }
    }

    allPRs.sort(function(a, b) { return a.daysSinceSent - b.daysSinceSent; });
    return { success: true, data: allPRs };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getPendingQuotations (admin/management approval view) ──
function handleGetPendingQuotations(params) {
  try {
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();
    var pending = [];

    for (var i = 1; i < usersData.length; i++) {
      var role = String(usersData[i][2]).trim().toLowerCase();
      // Include admin-generated quotations so they appear on the approval page
      if (role !== 'sales' && role !== 'admin') continue;

      var agentName = String(usersData[i][3]).trim();
      var qSheetId = String(usersData[i][4]).trim();
      if (!qSheetId || qSheetId === 'undefined') continue;

      try {
        var qSheet = SpreadsheetApp.openById(qSheetId).getSheets()[0];
        var qData = qSheet.getDataRange().getValues();
        for (var j = 1; j < qData.length; j++) {
          var overallStatus = String(qData[j][14] || '').trim();
          var finalizeStatus = String(qData[j][9] || '').trim(); // Col J
          // Skip rejected, and Approved+already-Finalized ones
          if (overallStatus === 'Rejected') continue;
          if (overallStatus === 'Approved' && finalizeStatus === 'Finalized') continue;

          var rowDate = parseSheetDate(qData[j][0]);
          pending.push({
            agentName: agentName,
            clientName: String(qData[j][5]).trim(),
            contactPerson: String(qData[j][6]).trim(),
            email: String(qData[j][7]).trim(),
            refNo: String(qData[j][2]).trim(),
            rfqNo: String(qData[j][3]).trim(),
            subject: String(qData[j][4]).trim(),
            amount: qData[j][8] || '',
            dateSent: rowDate ? formatDate(rowDate) : '',
            driveLink: String(qData[j][11] || '').trim(),
            adminApproval: String(qData[j][12] || '').trim() || 'Pending',
            managementApproval: String(qData[j][13] || '').trim() || 'Pending',
            overallStatus: overallStatus || 'Pending Approval',
            finalizeStatus: finalizeStatus,
            sheetId: qSheetId,
            rowIndex: j + 1
          });
        }
      } catch (err) { /* skip inaccessible sheets */ }
    }

    // Sort by date descending (newest first)
    pending.sort(function(a, b) {
      return new Date(b.dateSent) - new Date(a.dateSent);
    });

    return { success: true, data: pending };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: approveQuotation ──────────────────────────────
function handleApproveQuotation(params) {
  try {
    var sheetId = params.sheetId;
    var rowIndex = parseInt(params.rowIndex);
    var approverRole = _callerRole(params.approverRole);   // A325
    var decision = params.decision; // 'Approved' or 'Rejected'

    if (!sheetId || !rowIndex || !approverRole || !decision) {
      return { success: false, message: 'Missing required parameters' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];

    // Admin writes col M (13), Management writes col N (14)
    if (approverRole === 'admin') {
      sheet.getRange(rowIndex, 13).setValue(decision);
      if (decision === 'Rejected' && params.reason) {
        sheet.getRange(rowIndex, 17).setValue(params.reason); // col Q = Admin Rejection Reason
      }
    } else if (approverRole === 'management') {
      sheet.getRange(rowIndex, 14).setValue(decision);
      if (decision === 'Rejected' && params.reason) {
        sheet.getRange(rowIndex, 18).setValue(params.reason); // col R = Mgmt Rejection Reason
      }
    } else {
      return { success: false, message: 'Invalid approver role' };
    }

    // Recalculate Overall Status in col O (15)
    var adminVal = String(sheet.getRange(rowIndex, 13).getValue() || '').trim() || 'Pending';
    var mgmtVal = String(sheet.getRange(rowIndex, 14).getValue() || '').trim() || 'Pending';

    var overall = 'Pending Approval';
    if (adminVal === 'Rejected' || mgmtVal === 'Rejected') {
      overall = 'Rejected';
    } else if (adminVal === 'Approved' && mgmtVal === 'Approved') {
      overall = 'Approved';
    } else if (adminVal === 'Approved' || mgmtVal === 'Approved') {
      overall = 'Partially Approved';
    }
    sheet.getRange(rowIndex, 15).setValue(overall);

    // When fully approved by both, move PDF from Pending to agent's folder
    if (overall === 'Approved') {
      try {
        var driveLink = String(sheet.getRange(rowIndex, 12).getValue() || '').trim();
        var agentName = String(sheet.getRange(rowIndex, 2).getValue() || '').trim();
        if (driveLink && agentName) {
          _moveQuotationToApproved(driveLink, agentName);
        }
      } catch (moveErr) {
        Logger.log('Move file error: ' + moveErr.message);
        // Non-fatal — approval status is still recorded even if move fails
      }
    }

    // Notify sales agent on final approval/rejection
    if (overall === 'Approved' || overall === 'Rejected') {
      var agentName = String(sheet.getRange(rowIndex, 2).getValue()).trim();
      var refNo = String(sheet.getRange(rowIndex, 3).getValue()).trim();
      if (agentName) {
        _addNotification(agentName, 'quotation_' + overall.toLowerCase(),
          'Quotation ' + overall,
          'Quotation ' + refNo + ' ' + overall.toLowerCase() + (overall === 'Rejected' && params.reason ? ': ' + params.reason : ''), '');
      }
    }

    return { success: true, message: 'Quotation ' + decision.toLowerCase(), overallStatus: overall };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateQuotationDriveLink ──────────────────────
function handleUpdateQuotationDriveLink(params) {
  try {
    var sheetId = params.sheetId;
    var rowIndex = parseInt(params.rowIndex) || 0;
    var driveLink = params.driveLink || '';
    var creatorRole = _callerRole(params.creatorRole);   // A325
    var refNo = (params.refNo || '').trim();

    if (!sheetId) {
      return { success: false, message: 'Missing sheetId' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];

    // A325 — a row that no longer holds this reference (rows moved) is looked up again by the number
    if (rowIndex >= 2 && refNo && String(sheet.getRange(rowIndex, 3).getValue()).trim() !== refNo) rowIndex = 0;
    // If rowIndex is 0 or missing, try to find the row by refNo (col C = index 2)
    if (!rowIndex || rowIndex < 2) {
      if (refNo) {
        var data = sheet.getDataRange().getValues();
        for (var i = 1; i < data.length; i++) {
          if (String(data[i][2]).trim() === refNo) {
            rowIndex = i + 1; // 1-based row index
            break;
          }
        }
      }
      // A325 — no "last row" fallback: it stamped this link and approval state onto another quotation
      if (!rowIndex || rowIndex < 2) {
        return { success: false, message: 'Quotation ' + (refNo || '(no reference)') + ' was not found in the sheet — the Drive link was not saved.' };
      }
    }

    // Col L (12) = Drive Link, M (13) = Admin Approval, N (14) = Mgmt Approval, O (15) = Overall
    sheet.getRange(rowIndex, 12).setValue(driveLink);
    if (!String(sheet.getRange(rowIndex, 13).getValue()).trim()) {
      // Admin-created quotations are auto-approved on the admin side; only mgmt approval is needed
      sheet.getRange(rowIndex, 13).setValue(creatorRole === 'admin' ? 'Approved' : 'Pending');
    }
    if (!String(sheet.getRange(rowIndex, 14).getValue()).trim()) {
      sheet.getRange(rowIndex, 14).setValue('Pending');
    }
    if (!String(sheet.getRange(rowIndex, 15).getValue()).trim()) {
      sheet.getRange(rowIndex, 15).setValue(creatorRole === 'admin' ? 'Partially Approved' : 'Pending Approval');
    }

    return { success: true, message: 'Drive link saved', rowIndex: rowIndex };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: reviseQuotation (agent resubmits rejected quotation) ──
function handleReviseQuotation(params) {
  try {
    var sheetId = params.sheetId;
    var rowIndex = parseInt(params.rowIndex);
    var driveLink = params.driveLink || '';
    var totalAmount = params.totalAmount || '';

    if (!sheetId || !rowIndex) {
      return { success: false, message: 'Missing sheetId or rowIndex' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];

    // Only allow revision of rejected quotations
    var currentOverall = String(sheet.getRange(rowIndex, 15).getValue()).trim();
    if (currentOverall !== 'Rejected') {
      return { success: false, message: 'Only rejected quotations can be revised. Current status: ' + currentOverall };
    }

    // Update summary columns if provided
    if (params.refNo) sheet.getRange(rowIndex, 3).setValue(params.refNo);
    if (params.rfqNo) sheet.getRange(rowIndex, 4).setValue(params.rfqNo);
    if (params.subject) sheet.getRange(rowIndex, 5).setValue(params.subject);
    if (params.clientName) sheet.getRange(rowIndex, 6).setValue(params.clientName);
    if (params.attention) sheet.getRange(rowIndex, 7).setValue(params.attention);
    if (params.clientEmail) sheet.getRange(rowIndex, 8).setValue(params.clientEmail);

    // Update total amount if changed
    if (totalAmount) {
      sheet.getRange(rowIndex, 9).setValue(totalAmount);
    }

    // Update drive link if a new PDF was uploaded
    if (driveLink) {
      sheet.getRange(rowIndex, 12).setValue(driveLink);
    }

    // Update quotation data JSON (column P = 16)
    if (params.quotationData) {
      sheet.getRange(rowIndex, 16).setValue(params.quotationData);
    }

    // Force-reset all approval columns
    // Admin-created quotations re-auto-approve the admin side on revision
    var creatorRole = _callerRole(params.creatorRole);   // A325
    sheet.getRange(rowIndex, 13).setValue(creatorRole === 'admin' ? 'Approved' : 'Pending'); // Admin Approval
    sheet.getRange(rowIndex, 14).setValue('Pending');                                         // Mgmt Approval
    sheet.getRange(rowIndex, 15).setValue(creatorRole === 'admin' ? 'Partially Approved' : 'Pending Approval'); // Overall

    return { success: true, message: 'Quotation revised and resubmitted for approval' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getMyRejectedQuotations (agent loads own rejected quotations) ──
function handleGetMyRejectedQuotations(params) {
  try {
    var sheetId = params.sheetId;
    if (!sheetId) {
      return { success: false, message: 'Missing sheetId' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      return { success: true, data: [] };
    }

    var data = sheet.getRange(2, 1, lastRow - 1, 16).getValues(); // A through P
    var results = [];

    for (var i = 0; i < data.length; i++) {
      var overallStatus = String(data[i][14] || '').trim(); // col O (index 14)
      if (overallStatus !== 'Rejected') continue;

      var rowDate = data[i][0]; // col A
      var formattedDate = '';
      if (rowDate instanceof Date) {
        formattedDate = Utilities.formatDate(rowDate, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      } else {
        formattedDate = String(rowDate || '');
      }

      results.push({
        rowIndex: i + 2, // 1-based, skip header
        date: formattedDate,
        refNo: String(data[i][2] || ''),       // col C
        rfqNo: String(data[i][3] || ''),       // col D
        subject: String(data[i][4] || ''),     // col E
        clientName: String(data[i][5] || ''),  // col F
        amount: data[i][8] || '',              // col I
        driveLink: String(data[i][11] || ''),  // col L
        quotationData: String(data[i][15] || '') // col P
      });
    }

    return { success: true, data: results, sheetId: sheetId };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getPendingItems (PRs needing pricing + quotations pending approval) ──
function handleGetPendingItems(params) {
  try {
    var role = _callerRole(params.role) || 'sales';   // A325 — role=admin returned every agent's items
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var prs = [];
    var quotations = [];

    if (role === 'admin') {
      // Admin: iterate all sales users
      var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
      var usersData = usersSheet.getDataRange().getValues();

      for (var i = 1; i < usersData.length; i++) {
        var uRole = String(usersData[i][2]).trim().toLowerCase();
        if (uRole !== 'sales' && uRole !== 'admin') continue;
        var agentName = String(usersData[i][3]).trim();
        var prSheetId = String(usersData[i][5]).trim();
        var qSheetId = String(usersData[i][4]).trim();

        // PRs
        if (prSheetId && prSheetId !== 'undefined') {
          try {
            var pSheet = SpreadsheetApp.openById(prSheetId).getSheets()[0];
            var pData = pSheet.getDataRange().getValues();
            for (var j = 1; j < pData.length; j++) {
              var st = String(pData[j][10] || '').trim();
              if (st === 'Approved' || st === 'Rejected') continue;
              var prDate = parseSheetDate(pData[j][4]);
              prs.push({
                agentName: agentName,
                clientName: String(pData[j][0]).trim(),
                contactPerson: String(pData[j][1]).trim(),
                refNumber: String(pData[j][2]).trim(),
                prNumber: String(pData[j][3]).trim(),
                dateSent: prDate ? formatDate(prDate) : '',
                daysSinceSent: prDate ? Math.floor((today - prDate) / 86400000) : 0,
                itemDescription: String(pData[j][5]).trim(),
                modelPartNo: String(pData[j][6] || '').trim(),
                quantity: pData[j][7] || '',
                unit: String(pData[j][8] || '').trim(),
                remarks: String(pData[j][9] || '').trim(),
                status: st || 'Pending',
                unitPrice: pData[j][12] || '',
                totalPrice: pData[j][13] || '',
                sheetId: prSheetId,
                rowIndex: j + 1
              });
            }
          } catch (err) { /* skip */ }
        }

        // Quotations
        if (qSheetId && qSheetId !== 'undefined') {
          try {
            var qSheet = SpreadsheetApp.openById(qSheetId).getSheets()[0];
            var qData = qSheet.getDataRange().getValues();
            for (var k = 1; k < qData.length; k++) {
              var ov = String(qData[k][14] || '').trim();
              if (ov === 'Approved' || ov === 'Rejected') continue;
              var qDate = parseSheetDate(qData[k][0]);
              quotations.push({
                agentName: agentName,
                clientName: String(qData[k][5]).trim(),
                refNo: String(qData[k][2]).trim(),
                rfqNo: String(qData[k][3]).trim(),
                subject: String(qData[k][4]).trim(),
                amount: qData[k][8] || '',
                dateSent: qDate ? formatDate(qDate) : '',
                driveLink: String(qData[k][11] || '').trim(),
                adminApproval: String(qData[k][12] || '').trim() || 'Pending',
                managementApproval: String(qData[k][13] || '').trim() || 'Pending',
                overallStatus: ov || 'Pending Approval',
                sheetId: qSheetId,
                rowIndex: k + 1
              });
            }
          } catch (err) { /* skip */ }
        }
      }
    } else {
      // Sales: single agent
      var prSheetId = (params.prSheetId || '').trim();
      var qSheetId = (params.quotationSheetId || '').trim();
      var agentName = (params.agentName || '').trim();

      if (prSheetId && prSheetId !== 'undefined') {
        try {
          var pSheet = SpreadsheetApp.openById(prSheetId).getSheets()[0];
          var pData = pSheet.getDataRange().getValues();
          for (var j = 1; j < pData.length; j++) {
            var st = String(pData[j][10] || '').trim();
            if (st === 'Approved' || st === 'Rejected') continue;
            var prDate = parseSheetDate(pData[j][4]);
            prs.push({
              agentName: agentName,
              clientName: String(pData[j][0]).trim(),
              contactPerson: String(pData[j][1]).trim(),
              refNumber: String(pData[j][2]).trim(),
              prNumber: String(pData[j][3]).trim(),
              dateSent: prDate ? formatDate(prDate) : '',
              daysSinceSent: prDate ? Math.floor((today - prDate) / 86400000) : 0,
              itemDescription: String(pData[j][5]).trim(),
              modelPartNo: String(pData[j][6] || '').trim(),
              quantity: pData[j][7] || '',
              unit: String(pData[j][8] || '').trim(),
              remarks: String(pData[j][9] || '').trim(),
              status: st || 'Pending',
              unitPrice: pData[j][12] || '',
              totalPrice: pData[j][13] || '',
              sheetId: prSheetId,
              rowIndex: j + 1
            });
          }
        } catch (err) { /* skip */ }
      }

      if (qSheetId && qSheetId !== 'undefined') {
        try {
          var qSheet = SpreadsheetApp.openById(qSheetId).getSheets()[0];
          var qData = qSheet.getDataRange().getValues();
          for (var k = 1; k < qData.length; k++) {
            var ov = String(qData[k][14] || '').trim();
            if (ov === 'Approved' || ov === 'Rejected') continue;
            var qDate = parseSheetDate(qData[k][0]);
            quotations.push({
              agentName: agentName,
              clientName: String(qData[k][5]).trim(),
              refNo: String(qData[k][2]).trim(),
              rfqNo: String(qData[k][3]).trim(),
              subject: String(qData[k][4]).trim(),
              amount: qData[k][8] || '',
              dateSent: qDate ? formatDate(qDate) : '',
              driveLink: String(qData[k][11] || '').trim(),
              adminApproval: String(qData[k][12] || '').trim() || 'Pending',
              managementApproval: String(qData[k][13] || '').trim() || 'Pending',
              overallStatus: ov || 'Pending Approval',
              sheetId: qSheetId,
              rowIndex: k + 1
            });
          }
        } catch (err) { /* skip */ }
      }
    }

    // Enrich PRs with linked Supplier Quotation data.
    // We previously used `prNumber|itemDescription` as a single key and the
    // last SQ row won. That collapsed multiple SQs for the same PR (e.g. two
    // line items, or two competing supplier quotes) into one price, so two
    // distinct SQ rows in the sheet showed identical prices in the portal.
    // Fix: group SQs by PR number (preserving sheet order) and assign them
    // to PR rows — first by exact item-description match, then positionally
    // for any leftovers. Each SQ row is consumed once.
    try {
      var sqSheet = _supplierQuotationsSheet();
      var sqData = sqSheet.getDataRange().getValues();
      var sqByPR = {}; // prNumber → array of SQ records (newest first)
      // Iterate sheet rows in reverse so newest SQs (highest row index) sit
      // at the front of each bucket and win the first-match scan below.
      // Without this, creating/updating an SQ for a PR that already had an
      // earlier SQ row would leave the pending-items page showing the older
      // (stale) price, because the first matching row in sheet order won.
      for (var s = sqData.length - 1; s >= 1; s--) {
        var sqPR = String(sqData[s][13] || '').trim();
        if (!sqPR) continue;
        if (!sqByPR[sqPR]) sqByPR[sqPR] = [];
        sqByPR[sqPR].push({
          buyPrice: parseFloat(sqData[s][8]) || 0,
          supplierDesc: String(sqData[s][6] || '').trim(),
          supplierCompany: String(sqData[s][1] || '').trim(),
          currency: String(sqData[s][10] || 'PHP').trim(),
          driveFolderLink: String(sqData[s][16] || '').trim(),
          prItemDesc: String(sqData[s][14] || '').trim(),
          _used: false
        });
      }
      function _normDesc(v) { return String(v || '').trim().toLowerCase(); }
      // Pass 1 — exact description match (per PR group)
      for (var p1 = 0; p1 < prs.length; p1++) {
        var pr = prs[p1];
        var bucket = sqByPR[pr.prNumber];
        if (!bucket) continue;
        var prDesc = _normDesc(pr.itemDescription);
        if (!prDesc) continue;
        for (var b = 0; b < bucket.length; b++) {
          if (bucket[b]._used) continue;
          if (_normDesc(bucket[b].prItemDesc) === prDesc) {
            bucket[b]._used = true;
            pr.hasSQ = true;
            pr.sqBuyPrice = bucket[b].buyPrice;
            pr.sqSupplierDesc = bucket[b].supplierDesc;
            pr.sqSupplierCompany = bucket[b].supplierCompany;
            pr.sqCurrency = bucket[b].currency;
            pr.sqDriveFolderLink = bucket[b].driveFolderLink;
            break;
          }
        }
      }
      // Pass 2 — positional fallback for unmatched PR rows
      for (var p2 = 0; p2 < prs.length; p2++) {
        if (prs[p2].hasSQ) continue;
        var bucket2 = sqByPR[prs[p2].prNumber];
        if (!bucket2) continue;
        for (var b2 = 0; b2 < bucket2.length; b2++) {
          if (bucket2[b2]._used) continue;
          bucket2[b2]._used = true;
          prs[p2].hasSQ = true;
          prs[p2].sqBuyPrice = bucket2[b2].buyPrice;
          prs[p2].sqSupplierDesc = bucket2[b2].supplierDesc;
          prs[p2].sqSupplierCompany = bucket2[b2].supplierCompany;
          prs[p2].sqCurrency = bucket2[b2].currency;
          prs[p2].sqDriveFolderLink = bucket2[b2].driveFolderLink;
          break;
        }
      }
    } catch (sqErr) { /* SQ lookup failed — continue without enrichment */ }

    // Deduplicate PRs — use rowIndex + sheetId to identify true duplicates only.
    // Previous key (refNumber|prNumber|itemDescription) dropped legitimate items
    // when a PR had two rows with the same description (e.g. same item, different qty).
    var seen = {};
    prs = prs.filter(function(pr) {
      var key = pr.sheetId + '|' + pr.rowIndex;
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });

    prs.sort(function(a, b) { return a.daysSinceSent - b.daysSinceSent; });
    return { success: true, data: { prs: prs, quotations: quotations } };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updatePRPricing (admin sets unit price on a PR item) ──
function handleUpdatePRPricing(params) {
  try {
    var sheetId = params.sheetId;
    var rowIndex = parseInt(params.rowIndex);
    var unitPrice = parseFloat(params.unitPrice);

    if (!sheetId || !rowIndex || isNaN(unitPrice)) {
      return { success: false, message: 'Missing sheetId, rowIndex, or unitPrice' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    // Write unit price to col M (13)
    sheet.getRange(rowIndex, 13).setValue(unitPrice);
    // Read quantity from col H (8)
    var qty = parseFloat(sheet.getRange(rowIndex, 8).getValue()) || 0;
    var totalPrice = qty * unitPrice;
    // Write total price to col N (14)
    sheet.getRange(rowIndex, 14).setValue(totalPrice);

    return { success: true, totalPrice: totalPrice };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getQuotationApprovalStatus ─────────────────────
function handleGetQuotationApprovalStatus(params) {
  try {
    var sheetId = params.sheetId || '';
    var rowIndex = parseInt(params.rowIndex);
    if (!sheetId || !rowIndex) {
      return { success: false, message: 'sheetId and rowIndex are required.' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var row = sheet.getRange(rowIndex, 1, 1, 16).getValues()[0];

    return {
      success: true,
      adminApproval: String(row[12] || '').trim(),
      mgmtApproval: String(row[13] || '').trim(),
      overallStatus: String(row[14] || '').trim()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: finalizeQuotation ──────────────────────────────
function handleFinalizeQuotation(params) {
  try {
    var sheetId = params.sheetId || '';
    var rowIndex = parseInt(params.rowIndex);
    if (!sheetId || !rowIndex) {
      return { success: false, message: 'sheetId and rowIndex are required.' };
    }

    var sheet = SpreadsheetApp.openById(sheetId).getSheets()[0];
    var row = sheet.getRange(rowIndex, 1, 1, 16).getValues()[0];
    var overallStatus = String(row[14] || '').trim();

    if (overallStatus !== 'Approved') {
      return { success: false, message: 'Cannot finalize — quotation is not approved (current status: ' + overallStatus + ').' };
    }

    // Write "Finalized" to Status col J (1-based col 10)
    sheet.getRange(rowIndex, 10).setValue('Finalized');
    return { success: true, message: 'Quotation finalized successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getQuotationSummary ────────────────────────────
// Aggregates from all agent quotation sheets + optional static summary sheet.
function handleGetQuotationSummary(params) {
  try {
    var agentFilter = (params.agentName || '').trim().toLowerCase();
    var results = [];
    var tz = Session.getScriptTimeZone();

    // ── 1. Pull from every agent's individual quotation sheet ──
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();

    for (var i = 1; i < usersData.length; i++) {
      var role = String(usersData[i][2]).trim().toLowerCase();
      if (role !== 'sales' && role !== 'admin') continue;

      var agentName = String(usersData[i][3]).trim();
      if (agentFilter && agentName.toLowerCase() !== agentFilter) continue;

      var qSheetId = String(usersData[i][4]).trim();
      if (!qSheetId || qSheetId === 'undefined') continue;

      try {
        var qSheet = SpreadsheetApp.openById(qSheetId).getSheets()[0];
        var qData = qSheet.getDataRange().getValues();

        for (var j = 1; j < qData.length; j++) {
          var row = qData[j];
          var clientName = String(row[5] || '').trim();
          if (!clientName) continue;

          var dateSent = parseSheetDate(row[0]);
          var month = dateSent
            ? Utilities.formatDate(dateSent, tz, 'yyyy-MM')
            : '';
          var dateSentFmt = dateSent
            ? Utilities.formatDate(dateSent, tz, 'yyyy-MM-dd')
            : '';

          results.push({
            month:       month,
            dueDate:     dateSentFmt,
            agentName:   agentName,
            companyName: clientName,
            prNo:        String(row[2] || '').trim(),
            quotationNo: String(row[3] || '').trim(),
            product:     '',
            description: String(row[4] || '').trim(),
            amount:      row[8] || '',
            total:       row[8] || '',
            poNo:        '',
            poAmount:    '',
            remarks:     String(row[14] || '').trim(),
            rowIndex:    j + 1
          });
        }
      } catch (err) { /* skip inaccessible sheets */ }
    }

    // ── 2. Also include rows from the static summary sheet (manual entries) ──
    if (QUOTATION_SUMMARY_SHEET_ID) {
      try {
        var sumSheet = SpreadsheetApp.openById(QUOTATION_SUMMARY_SHEET_ID).getSheets()[0];
        var sumData = sumSheet.getDataRange().getValues();

        for (var s = 1; s < sumData.length; s++) {
          var sAgent = String(sumData[s][2] || '').trim();
          if (agentFilter && sAgent.toLowerCase() !== agentFilter) continue;

          var sDue = sumData[s][1];
          var sDueFmt = '';
          if (sDue instanceof Date) {
            sDueFmt = Utilities.formatDate(sDue, tz, 'yyyy-MM-dd');
          } else {
            sDueFmt = String(sDue || '');
          }

          results.push({
            month:       String(sumData[s][0] || ''),
            dueDate:     sDueFmt,
            agentName:   sAgent,
            companyName: String(sumData[s][3] || '').trim(),
            prNo:        String(sumData[s][4] || '').trim(),
            quotationNo: String(sumData[s][5] || '').trim(),
            product:     String(sumData[s][6] || '').trim(),
            description: String(sumData[s][7] || '').trim(),
            amount:      sumData[s][8] || '',
            total:       sumData[s][9] || '',
            poNo:        String(sumData[s][10] || '').trim(),
            poAmount:    sumData[s][11] || '',
            remarks:     String(sumData[s][12] || '').trim(),
            rowIndex:    s + 1
          });
        }
      } catch (err) { /* skip if sheet inaccessible */ }
    }

    // Sort newest first by month descending
    results.sort(function(a, b) {
      return b.month.localeCompare(a.month);
    });

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: submitAdminDailyReport ─────────────────────────
function handleSubmitAdminDailyReport(params) {
  try {
    var adminName = params.adminName || '';
    if (!adminName) {
      return { success: false, message: 'Admin name is required.' };
    }

    var poStatus = params.poStatus || '[]';
    var internationalShipment = params.internationalShipment || '[]';
    var localShipment = params.localShipment || '[]';
    var deliveryForClient = params.deliveryForClient || '[]';
    var pendingInquiry = params.pendingInquiry || '[]';
    var receivedQuotation = params.receivedQuotation || '[]';
    var otherTasks = params.otherTasks || '[]';
    var snapshotData = params.snapshotData || '';
    var notes = params.notes || '';

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var sheet = ss.getSheetByName('Admin Daily Reports');

    if (!sheet) {
      sheet = ss.insertSheet('Admin Daily Reports');
      sheet.appendRow([
        'Date', 'Admin Name', 'PO Status', 'International Shipment', 'Local Shipment',
        'Delivery for Client', 'Pending Inquiry', 'Received Quotation', 'Other Tasks', 'Submitted At',
        'Snapshot Data', 'Notes'
      ]);
    } else {
      // Ensure new columns exist (idempotent migration)
      var headerRow = sheet.getRange(1, 1, 1, Math.max(12, sheet.getLastColumn())).getValues()[0];
      if (sheet.getLastColumn() < 11) sheet.getRange(1, 11).setValue('Snapshot Data');
      if (sheet.getLastColumn() < 12) sheet.getRange(1, 12).setValue('Notes');
    }

    // Duplicate check
    var todayStr = formatDate(new Date());
    var rData = sheet.getDataRange().getValues();
    for (var i = 1; i < rData.length; i++) {
      var parsedDate = parseSheetDate(rData[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
      var rowAdmin = String(rData[i][1]).trim();
      if (rowDate === todayStr && rowAdmin.toLowerCase() === adminName.toLowerCase()) {
        return { success: false, message: 'You have already submitted a report for today.' };
      }
    }

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    sheet.appendRow([
      todayStr, adminName, poStatus, internationalShipment, localShipment,
      deliveryForClient, pendingInquiry, receivedQuotation, otherTasks, now,
      snapshotData, notes
    ]);

    return { success: true, message: 'Admin daily report submitted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getAdminDailyReports ───────────────────────────
function handleGetAdminDailyReports(params) {
  try {
    var filterAdmin = params.adminName || '';
    var filterDate = params.date || '';

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var sheet = ss.getSheetByName('Admin Daily Reports');

    // Build reports map from submitted data
    var reports = {};
    if (sheet) {
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        var parsedDate = parseSheetDate(data[i][0]);
        var rowDate = parsedDate ? formatDate(parsedDate) : String(data[i][0]).trim();
        var rowAdmin = String(data[i][1]).trim();

        if (filterAdmin && rowAdmin.toLowerCase() !== filterAdmin.toLowerCase()) continue;
        if (filterDate && rowDate !== filterDate) continue;

        reports[rowAdmin.toLowerCase()] = {
          date: rowDate,
          adminName: rowAdmin,
          submitted: true,
          poStatus: String(data[i][2] || '[]'),
          internationalShipment: String(data[i][3] || '[]'),
          localShipment: String(data[i][4] || '[]'),
          deliveryForClient: String(data[i][5] || '[]'),
          pendingInquiry: String(data[i][6] || '[]'),
          receivedQuotation: String(data[i][7] || '[]'),
          otherTasks: String(data[i][8] || '[]'),
          submittedAt: String(data[i][9] || ''),
          snapshotData: String(data[i][10] || ''),
          notes: String(data[i][11] || '')
        };
      }
    }

    // When called without adminName filter (from getAllDailyReports),
    // build a full list of all admin users with submitted/not-submitted status
    if (!filterAdmin) {
      var usersSheet = ss.getSheets()[0];
      var usersData = usersSheet.getDataRange().getValues();
      var results = [];
      for (var j = 1; j < usersData.length; j++) {
        var role = String(usersData[j][2]).trim().toLowerCase();
        if (role !== 'admin') continue;
        var fullName = String(usersData[j][3]).trim();
        var key = fullName.toLowerCase();
        if (reports[key]) {
          results.push(reports[key]);
        } else {
          results.push({ adminName: fullName, submitted: false });
        }
      }
      return { success: true, data: results };
    }

    // When called with adminName filter (from admin dashboard), return matched reports
    var results = [];
    for (var k in reports) {
      results.push(reports[k]);
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── doPost: Mutations + PDF upload ─────────────────────────
function doPost(e) {
  var result;
  try {
    var body = JSON.parse(e.postData.contents);
    var action = body.action || '';

    // AS-1 — every action needs the caller's session (or the server's secret)
    var auth = _authenticate(body, action);
    if (auth) return _json(auth);

    switch (action) {
      // Auth
      case 'login':
        result = handleLogin(body.user, body.pass);
        break;
      case 'logout':
        result = handleLogout(body);
        break;
      case 'linkPRToQuotation':                      // AS-1 — a mutation; it used to exist only in doGet
        result = handleLinkPRToQuotation(body);
        break;
      case 'getNextQuotationNumber':                 // A325 — it advances the counter: POST only now
        result = handleGetNextQuotationNumber(body);
        break;
      case 'checkSheetAccess':                       // A325 — _authenticate's sheet guard has already said yes
        result = { success: true, allowed: true };
        break;

      // Reports
      case 'submitDailyReport':
        result = handleSubmitDailyReport(body);
        break;
      case 'submitAdminDailyReport':
        result = handleSubmitAdminDailyReport(body);
        break;
      case 'submitAccountingDailyReport':
        result = handleSubmitAccountingDailyReport(body);
        break;
      case 'updateTrackerRow':
        result = handleUpdateTrackerRow(body);
        break;

      // Auth/Settings
      case 'changePassword':
        result = handleChangePassword(body);
        break;
      case 'setTargets':
        result = handleSetTargets(body);
        break;

      // Accounting
      case 'addOrder':
        result = handleAddOrder(body);
        break;
      case 'updateOrder':
        result = handleUpdateOrder(body);
        break;
      case 'deleteOrder':
        result = handleDeleteOrder(body);
        break;
      case 'addExpense':
        result = handleAddExpense(body);
        break;
      case 'deleteExpense':
        result = handleDeleteExpense(body);
        break;
      case 'updateExpense':
        result = handleUpdateExpense(body);
        break;

      // Supplier Quotations
      case 'addSupplierQuotation':
        result = handleAddSupplierQuotation(body);
        break;
      case 'updateSupplierQuotation':
        result = handleUpdateSupplierQuotation(body);
        break;
      case 'deleteSupplierQuotation':
        result = handleDeleteSupplierQuotation(body);
        break;
      case 'uploadSQDocuments':
        result = handleUploadSQDocuments(body);
        break;
      case 'updateSQDriveLink':
        result = handleUpdateSQDriveLink(body);
        break;

      // Clients
      case 'addClient':
        result = handleAddClient(body);
        break;
      case 'updateClient':
        result = handleUpdateClient(body);
        break;
      case 'deleteClient':
        result = handleDeleteClient(body);
        break;

      // Users
      case 'addUser':
        result = handleAddUser(body);
        break;
      case 'updateUser':
        result = handleUpdateUser(body);
        break;
      case 'deleteUser':
        result = handleDeleteUser(body);
        break;
      case 'resetUserPassword':
        result = handleResetUserPassword(body);
        break;

      // Payment Requests
      case 'addPaymentRequest':
        result = handleAddPaymentRequest(body);
        break;
      case 'updatePaymentRequestStatus':
        result = handleUpdatePaymentRequestStatus(body);
        break;
      case 'markBillPaid':
        result = handleMarkBillPaid(body);
        break;
      // A321 — the books
      case 'getBooksFeed':
        result = handleGetBooksFeed(body);
        break;
      case 'markPayrollPaid':
        result = handleMarkPayrollPaid(body);
        break;
      case 'savePayrollContributionTables':
        result = handleSavePayrollContributionTables(body);
        break;
      case 'saveCashVoucher':
        result = handleSaveCashVoucher(body);
        break;
      // Inventory
      case 'addInventoryItem':
        result = handleAddInventoryItem(body);
        break;
      case 'updateInventoryItem':
        result = handleUpdateInventoryItem(body);
        break;
      case 'deleteInventoryItem':
        result = handleDeleteInventoryItem(body);
        break;

      // Collections
      case 'addCollection':
        result = handleAddCollection(body);
        break;
      case 'deleteCollection':
        result = handleDeleteCollection(body);
        break;
      case 'updateCollection':
        result = handleUpdateCollection(body);
        break;

      // Quotations
      case 'approveQuotation':
        result = handleApproveQuotation(body);
        break;
      case 'updateQuotationDriveLink':
        result = handleUpdateQuotationDriveLink(body);
        break;
      case 'reviseQuotation':
        result = handleReviseQuotation(body);
        break;
      case 'finalizeQuotation':
        result = handleFinalizeQuotation(body);
        break;
      case 'getQuotationApprovalStatus':
        result = handleGetQuotationApprovalStatus(body);
        break;

      // PRs
      case 'updatePRPricing':
        result = handleUpdatePRPricing(body);
        break;
      case 'savePRPDF':
        result = handleSavePRPDF(body);
        break;
      case 'savePRToSheet':
        result = handleSavePRToSheet(body);
        break;
      case 'savePaymentRequestPDF':
        result = handleSavePaymentRequestPDF(body);
        break;
      case 'savePaymentRequestAttachment':
        result = handleSavePaymentRequestAttachment(body);
        break;
      case 'saveMROPDF':
        result = handleSaveMROPDF(body);
        break;
      case 'saveMIPDF':
        result = handleSaveMIPDF(body);
        break;

      // Sales Orders
      case 'createSalesOrder':
        result = handleCreateSalesOrder(body);
        break;
      case 'updateSOStatus':
        result = handleUpdateSOStatus(body);
        break;
      case 'updateSalesOrder':
        result = handleUpdateSalesOrder(body);
        break;
      case 'deleteSalesOrder':
        result = handleDeleteSalesOrder(body);
        break;
      case 'uploadSODocument':
        result = handleUploadSODocument(body);
        break;

      // POs
      case 'savePORecord':
        result = handleSavePORecord(body);
        break;
      case 'savePOPDF':
        result = handleSavePOPDF(body);
        break;
      case 'approvePO':
        result = handleApprovePO(body);
        break;
      case 'sendPOEmail':
        result = handleSendPOEmail(body);
        break;
      case 'sendAdminEmail':
        result = handleSendAdminEmail(body);
        break;
      case 'sendAcctEmail':
        result = handleSendAcctEmail(body);
        break;

      // Pricing
      case 'savePricingSubmission':
        result = handleSavePricingSubmission(body);
        break;
      case 'getPriceHistory':
        result = handleGetPriceHistory(body);
        break;
      case 'getShipments':
        result = handleGetShipments(body);
        break;
      case 'saveShipment':
        result = handleSaveShipment(body);
        break;
      case 'uploadShipmentDoc':
        result = handleUploadShipmentDoc(body);
        break;
      case 'deleteShipmentDoc':
        result = handleDeleteShipmentDoc(body);
        break;
      case 'forwardPRToPricing':
        result = handleForwardPRToPricing(body);
        break;
      case 'applyPricingToPR':
        result = handleApplyPricingToPR(body);
        break;
      case 'markSentToSales':
        result = handleMarkSentToSales(body);
        break;

      // PDF Upload (existing)
      case 'saveQuotationPDF':
        result = handleSaveQuotationPDF(body);
        break;

      case 'saveDailyReportPDF':
        result = handleSaveDailyReportPDF(body);
        break;

      // Profit Report
      case 'saveProfitReport':
        result = handleSaveProfitReport(body);
        break;

      case 'updateProfitReportEntry':
        result = handleUpdateProfitReportEntry(body);
        break;

      case 'submitHRDailyReport':
        result = handleSubmitHRDailyReport(body);
        break;
      case 'addCandidate':
        result = handleAddCandidate(body);
        break;
      case 'updateCandidate':
        result = handleUpdateCandidate(body);
        break;
      case 'deleteCandidate':
        result = handleDeleteCandidate(body);
        break;
      case 'addHRTask':
        result = handleAddHRTask(body);
        break;
      case 'updateHRTask':
        result = handleUpdateHRTask(body);
        break;
      case 'deleteHRTask':
        result = handleDeleteHRTask(body);
        break;
      case 'addEmployee':
        result = handleAddEmployee(body);
        break;
      case 'updateEmployee':
        result = handleUpdateEmployee(body);
        break;
      case 'deleteEmployee':
        result = handleDeleteEmployee(body);
        break;

      // Leave & Attendance
      case 'addLeaveRequest':
        result = handleAddLeaveRequest(body);
        break;
      case 'updateLeaveRequest':
        result = handleUpdateLeaveRequest(body);
        break;
      case 'deleteLeaveRequest':
        result = handleDeleteLeaveRequest(body);
        break;

      // Performance Reviews
      case 'addPerformanceReview':
        result = handleAddPerformanceReview(body);
        break;
      case 'updatePerformanceReview':
        result = handleUpdatePerformanceReview(body);
        break;
      case 'deletePerformanceReview':
        result = handleDeletePerformanceReview(body);
        break;

      // Training
      case 'addTrainingProgram':
        result = handleAddTrainingProgram(body);
        break;
      case 'updateTrainingProgram':
        result = handleUpdateTrainingProgram(body);
        break;
      case 'deleteTrainingProgram':
        result = handleDeleteTrainingProgram(body);
        break;

      // Memos
      case 'addMemo':
        result = handleAddMemo(body);
        break;
      case 'updateMemo':
        result = handleUpdateMemo(body);
        break;
      case 'deleteMemo':
        result = handleDeleteMemo(body);
        break;

      // Grievances
      case 'addGrievance':
        result = handleAddGrievance(body);
        break;
      case 'updateGrievance':
        result = handleUpdateGrievance(body);
        break;
      case 'deleteGrievance':
        result = handleDeleteGrievance(body);
        break;

      // Marketing Campaigns
      case 'addCampaign':
        result = handleAddCampaign(body);
        break;
      case 'updateCampaign':
        result = handleUpdateCampaign(body);
        break;
      case 'deleteCampaign':
        result = handleDeleteCampaign(body);
        break;

      // Content Calendar
      case 'addContentItem':
        result = handleAddContentItem(body);
        break;
      case 'updateContentItem':
        result = handleUpdateContentItem(body);
        break;
      case 'deleteContentItem':
        result = handleDeleteContentItem(body);
        break;

      // Accreditations
      case 'addAccreditation':
        result = handleAddAccreditation(body);
        break;
      case 'updateAccreditation':
        result = handleUpdateAccreditation(body);
        break;
      case 'deleteAccreditation':
        result = handleDeleteAccreditation(body);
        break;

      // Payroll
      case 'savePayrollEmployee':
        result = handleSavePayrollEmployee(body);
        break;
      case 'deletePayrollEmployee':
        result = handleDeletePayrollEmployee(body);
        break;
      case 'savePayrollHours':
        result = handleSavePayrollHours(body);
        break;
      case 'savePayrollHolidays':                 // A259
        result = handleSavePayrollHolidays(body);
        break;
      case 'savePayrollRegister':
        result = handleSavePayrollRegister(body);
        break;
      case 'savePayrollIncentive':                // A229
        result = handleSavePayrollIncentive(body);
        break;
      case 'voidPayrollIncentive':                // A229
        result = handleVoidPayrollIncentive(body);
        break;
      case 'markIncentiveRecorded':               // A417
        result = handleMarkIncentiveRecorded(body);
        break;
      case 'startDtrs':                           // A422 — daily time records (POST only: _GET_MUTATIONS)
        result = handleStartDtrs(body);
        break;
      case 'saveDtr':
        result = handleSaveDtr(body);
        break;
      case 'sendDtr':
        result = handleSendDtr(body);
        break;
      case 'answerDtr':
        result = handleAnswerDtr(body);
        break;
      case 'fileDtrs':
        result = handleFileDtrs(body);
        break;
      case 'saveDtrSettings':
        result = handleSaveDtrSettings(body);
        break;
      case 'saveMySignature':                     // A437 — signatures (POST only; the picture comes through Flask)
        result = handleSaveMySignature(body);
        break;
      case 'undoDtrSign':
        result = handleUndoDtrSign(body);
        break;
      case 'resignDtr':
        result = handleResignDtr(body);
        break;
      case 'saveSalaryNotice':                    // A440 — salary notices (POST only: _GET_MUTATIONS)
        result = handleSaveSalaryNotice(body);
        break;
      case 'moveSalaryNotice':
        result = handleMoveSalaryNotice(body);
        break;
      case 'getSalaryNoticeForPdf':               // A440 — Flask reads it by POST with the viewer's token
        result = handleGetSalaryNoticeForPdf(body);
        break;
      case 'timeIn':                              // A435 — time in and out (POST only: _GET_MUTATIONS)
        result = handleTimeIn(body);
        break;
      case 'timeOut':
        result = handleTimeOut(body);
        break;
      case 'undoTimeOut':
        result = handleUndoTimeOut(body);
        break;
      case 'attachTapLocation':
        result = handleAttachTapLocation(body);
        break;
      case 'saveAttendanceSettings':
        result = handleSaveAttendanceSettings(body);
        break;
      case 'refreshDtrFromTaps':
        result = handleRefreshDtrFromTaps(body);
        break;
      case 'getDtrForPdf':                        // A422 — Flask reads it by POST with the viewer's token
        result = handleGetDtrForPdf(body);
        break;
      case 'submitPayrollForApproval':
        result = handleSubmitPayrollForApproval(body);
        break;
      case 'decidePayrollApproval':
        result = handleDecidePayrollApproval(body);
        break;
      case 'releasePayslips':                      // A312
        result = handleReleasePayslips(body);
        break;
      case 'save13thMonthImport':                  // A425 — the checked 13th month workbook, imported
        result = handleSave13thMonthImport(body);
        break;
      case 'release13thMonth':                     // A425 — each employee's 13th month slip to their dashboard
        result = handleRelease13thMonth(body);
        break;
      case 'save13thMonthFromPayroll':             // A431 — the finished year's approved payroll becomes the slips
        result = handleSave13thMonthFromPayroll(body);
        break;
      // A275 — salary deduction writes; the reads are registered on doGet.
      case 'saveSalaryDeduction':
        result = handleSaveSalaryDeduction(body);
        break;
      case 'attachSalaryDeductionForm':
        result = handleAttachSalaryDeductionForm(body);
        break;
      case 'activateSalaryDeduction':
        result = handleActivateSalaryDeduction(body);
        break;
      case 'cancelSalaryDeduction':
        result = handleCancelSalaryDeduction(body);
        break;
      case 'voidSalaryDeductionPosting':
        result = handleVoidSalaryDeductionPosting(body);
        break;
      case 'skipSalaryDeductionCutoff':
        result = handleSkipSalaryDeductionCutoff(body);
        break;
      case 'saveBankAccount':
        result = handleSaveBankAccount(body);
        break;
      case 'addBankTransaction':
        result = handleAddBankTransaction(body);
        break;
      case 'deleteBankTransaction':
        result = handleDeleteBankTransaction(body);
        break;
      case 'saveDirectorPayable':
        result = handleSaveDirectorPayable(body);
        break;
      case 'markDirectorPayablePaid':
        result = handleMarkDirectorPayablePaid(body);
        break;
      case 'unmarkDirectorPayablePaid':
        result = handleUnmarkDirectorPayablePaid(body);
        break;
      case 'deleteDirectorPayable':
        result = handleDeleteDirectorPayable(body);
        break;

      case 'advanceShipmentStage':
        result = handleAdvanceShipmentStage(body);
        break;

      case 'restoreShipmentDoc':
        result = handleRestoreShipmentDoc(body);
        break;
      case 'migrateShipmentDocs':
        result = handleMigrateShipmentDocs(body);
        break;
      case 'exportAuditLogCsv':
        result = handleExportAuditLogCsv(body);
        break;
      case 'backfillHistory':
        result = handleBackfillHistory(body);
        break;
      case 'archiveHistoryNow':
        archiveOldHistoryEvents();
        result = { success: true, message: 'Archival job triggered.' };
        break;

      case 'validateSession':
        result = handleValidateSession(body);
        break;
      case 'setEmailCredentials':
        result = handleSetEmailCredentials(body);
        break;
      case 'getEmailCredentialsForBackend':
        result = handleGetEmailCredentialsForBackend(body);
        break;
      case 'getUsersForBackend':
        result = handleGetUsersForBackend(body);
        break;

      default:
        result = { success: false, message: 'Unknown POST action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: 'POST error: ' + err.message };
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// ─── ACTION: getNextQuotationNumber (atomic counter) ────────
function handleGetNextQuotationNumber(params) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var currentYear = new Date().getFullYear();
    var counterSheet = ss.getSheetByName('Counters');
    if (!counterSheet) {
      counterSheet = ss.insertSheet('Counters');
      counterSheet.appendRow(['Year', 'QuotationCount']);
      counterSheet.appendRow([currentYear, 182]);
    }
    var data = counterSheet.getDataRange().getValues();
    var storedYear = parseInt(data[1][0]) || 0;
    var count = parseInt(data[1][1]) || 0;

    if (storedYear !== currentYear) {
      count = 1;
      counterSheet.getRange(2, 1).setValue(currentYear);
    } else {
      count = count + 1;
    }
    counterSheet.getRange(2, 2).setValue(count);

    return { success: true, year: currentYear, count: count };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

// ─── Save Daily Report PDF to Google Drive ─────────────────
function handleSaveDailyReportPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'daily-report.pdf';
    var agentName = body.agentName || '';
    var reportDate = body.reportDate || '';

    if (!base64Data) return { success: false, message: 'No PDF data provided' };
    if (!agentName || !reportDate) return { success: false, message: 'agentName and reportDate required' };

    var rootFolder = _getOrCreateDailyReportsFolder();
    var agentFolder = _getOrCreateSubFolder(rootFolder, agentName);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = agentFolder.createFile(blob);
    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/preview';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSaveDailyReportPDF: setAccess failed: ' + accessErr.message);
    }

    // Write link back to row (column O = index 15)
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var sheet = ss.getSheetByName('Daily Reports');
    if (sheet) {
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        var parsed = parseSheetDate(data[i][0]);
        var rowDate = parsed ? formatDate(parsed) : String(data[i][0]).trim();
        var rowAgent = String(data[i][1]).trim().toLowerCase();
        if (rowDate === reportDate && rowAgent === agentName.toLowerCase()) {
          sheet.getRange(i + 1, 15).setValue(driveLink);
          break;
        }
      }
    }

    return { success: true, driveLink: driveLink, fileId: file.getId() };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function _getOrCreateDailyReportsFolder() {
  var folders = DriveApp.getFoldersByName('Daily Reports');
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder('Daily Reports');
}

// ─── Save Quotation PDF to Google Drive ────────────────────
function handleSaveQuotationPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'quotation.pdf';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    // All new submissions go into Quotations/Pending/ until approved
    var rootFolder = _getOrCreateQuotationsFolder();
    var pendingFolder = _getOrCreateSubFolder(rootFolder, 'Pending');

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = pendingFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    // setAccess may fail due to domain/org policy — log but don't block the link
    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSaveQuotationPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// Move an approved PDF from Pending to the agent's own folder
function _moveQuotationToApproved(driveLink, agentName) {
  // Extract file ID from URL: .../file/d/FILE_ID/... or ?id=FILE_ID
  var fileId = '';
  var match = driveLink.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (match) {
    fileId = match[1];
  } else {
    match = driveLink.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match) fileId = match[1];
  }
  if (!fileId) return;

  var file = DriveApp.getFileById(fileId);
  var rootFolder = _getOrCreateQuotationsFolder();
  var pendingFolder = _getOrCreateSubFolder(rootFolder, 'Pending');
  var userFolder = _getOrCreateSubFolder(rootFolder, agentName);

  userFolder.addFile(file);
  pendingFolder.removeFile(file);
}

function _getOrCreateQuotationsFolder() {
  var folders = DriveApp.getFoldersByName('Quotations');
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder('Quotations');
}

function _getOrCreateSubFolder(parent, name) {
  var subs = parent.getFoldersByName(name);
  return subs.hasNext() ? subs.next() : parent.createFolder(name);
}

// ─── Sales Order Drive Folder Helper ────────────────────────
// Returns (creating if needed): Sales Order root / Customer Name / SO No
function _getSODocFolder(customerName, soNo) {
  var root = DriveApp.getFolderById(SO_DRIVE_FOLDER_ID);
  var customerFolder = _getOrCreateSubFolder(root, customerName);
  return _getOrCreateSubFolder(customerFolder, soNo);
}

// ─── Supplier Quotation Drive Functions ─────────────────────

function _getOrCreateSQFolder() {
  // Use the dedicated Supplier Quotations folder
  return DriveApp.getFolderById('1BErT7gQCwOgDSq6mt4PPdEeQQtJ-PWCI');
}

function handleUploadSQDocuments(body) {
  try {
    var prNumber = body.prNumber || 'Unknown-PR';
    var supplierCompany = body.supplierCompany || 'Unknown-Supplier';
    var itemDescriptions = body.itemDescriptions || '';
    var files = body.files; // array of {name, base64, mimeType}

    if (!files || !files.length) {
      return { success: false, message: 'No files provided.' };
    }

    // Build folder path: Supplier Quotations / {PR Number} / {Supplier - Items}
    var rootFolder = _getOrCreateSQFolder();
    var prFolder = _getOrCreateSubFolder(rootFolder, prNumber);
    // Truncate subfolder name to avoid Drive limits
    var subName = supplierCompany + ' - ' + (itemDescriptions.length > 60 ? itemDescriptions.substring(0, 60) + '...' : itemDescriptions);
    subName = subName.replace(/[\/\\:*?"<>|]/g, '_'); // sanitize
    var supplierFolder = _getOrCreateSubFolder(prFolder, subName);

    var uploaded = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var decoded = Utilities.base64Decode(f.base64);
      var blob = Utilities.newBlob(decoded, f.mimeType || 'application/pdf', f.name || 'document');
      var file = supplierFolder.createFile(blob);
      try {
        file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (accessErr) {
        Logger.log('handleUploadSQDocuments: file setAccess failed: ' + accessErr.message);
      }
      uploaded.push({ name: f.name, url: file.getUrl() });
    }

    // Set folder sharing too so management can browse
    try {
      supplierFolder.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleUploadSQDocuments: folder setAccess failed: ' + accessErr.message);
    }

    return {
      success: true,
      folderUrl: supplierFolder.getUrl(),
      files: uploaded
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleListSQFolderFiles(params) {
  try {
    var folderUrl = params.folderUrl || '';
    var match = folderUrl.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (!match) return { success: false, message: 'Invalid folder URL.' };
    var folderId = match[1];
    var folder = DriveApp.getFolderById(folderId);
    var files = folder.getFiles();
    var result = [];
    while (files.hasNext()) {
      var f = files.next();
      result.push({
        name: f.getName(),
        id: f.getId(),
        mimeType: f.getMimeType(),
        url: f.getUrl()
      });
    }
    return { success: true, files: result, folderName: folder.getName() };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateSQDriveLink(body) {
  try {
    var rowIndices = body.rowIndices;
    // rowIndices may arrive as a JSON string from the client
    if (typeof rowIndices === 'string') {
      try { rowIndices = JSON.parse(rowIndices); } catch (_) {}
    }
    var driveFolderLink = body.driveFolderLink || '';
    if (!rowIndices || !rowIndices.length) return { success: false, message: 'No rows specified.' };

    var sheet = _supplierQuotationsSheet();
    for (var i = 0; i < rowIndices.length; i++) {
      var row = parseInt(rowIndices[i]);
      if (row >= 2) {
        sheet.getRange(row, 17).setValue(driveFolderLink); // col Q
      }
    }
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── PO Drive Functions ─────────────────────────────────────

function _getOrCreatePOFolder() {
  try {
    return DriveApp.getFolderById('1Q5O1zXrpX-51h4RLHiYZPbfcZFsaw1F3');
  } catch (e) {
    Logger.log('_getOrCreatePOFolder: folder by ID failed, falling back to name: ' + e.message);
    var folders = DriveApp.getFoldersByName('Purchase Orders');
    if (folders.hasNext()) return folders.next();
    return DriveApp.createFolder('Purchase Orders');
  }
}

function handleSavePOPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'po.pdf';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    var rootFolder = _getOrCreatePOFolder();
    var pendingFolder = _getOrCreateSubFolder(rootFolder, 'Pending');

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = pendingFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    // setAccess may fail due to domain/org policy — log but don't block the link
    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSavePOPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function _movePOToApproved(driveLink, creatorName) {
  var fileId = '';
  var match = driveLink.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (match) {
    fileId = match[1];
  } else {
    match = driveLink.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match) fileId = match[1];
  }
  if (!fileId) return;

  var file = DriveApp.getFileById(fileId);
  var rootFolder = _getOrCreatePOFolder();
  var pendingFolder = _getOrCreateSubFolder(rootFolder, 'Pending');
  var approvedFolder = _getOrCreateSubFolder(rootFolder, 'Approved');

  approvedFolder.addFile(file);
  pendingFolder.removeFile(file);
}

// ═══════════════════════════════════════════════════════════════
// PURCHASE REQUEST Google Drive helpers
// ═══════════════════════════════════════════════════════════════

function _getOrCreatePRFolder() {
  var folders = DriveApp.getFoldersByName('Purchase Request');
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder('Purchase Request');
}

function handleSavePRPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'pr.pdf';
    var agentName = body.creatorName || 'Unknown';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    var rootFolder = _getOrCreatePRFolder();
    var agentFolder = _getOrCreateSubFolder(rootFolder, agentName);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = agentFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSavePRPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── Payment Request Drive Functions ──────────────────────

function _getOrCreatePaymentRequestsFolder() {
  try {
    return DriveApp.getFolderById('1KxxhhzDGslVOd8avPfrgK0OvipfrAl6J');
  } catch (e) {
    Logger.log('_getOrCreatePaymentRequestsFolder: folder by ID failed, falling back to name: ' + e.message);
    var folders = DriveApp.getFoldersByName('Payment Requests');
    if (folders.hasNext()) return folders.next();
    return DriveApp.createFolder('Payment Requests');
  }
}

function handleSavePaymentRequestPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'payment_request.pdf';
    var creatorName = body.creatorName || 'Unknown';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    // Save into requester subfolder inside the Payment Requests folder
    var rootFolder = _getOrCreatePaymentRequestsFolder();
    var folder = _getOrCreateSubFolder(rootFolder, creatorName);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = folder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSavePaymentRequestPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleSavePaymentRequestAttachment(body) {
  try {
    var base64Data = body.fileBase64;
    var fileName = body.fileName || 'attachment';
    var mimeType = body.mimeType || 'application/octet-stream';
    var prNumber = body.prNumber || 'Unknown';
    var creatorName = body.creatorName || '';

    if (!base64Data) {
      return { success: false, message: 'No file data provided' };
    }

    var rootFolder = _getOrCreatePaymentRequestsFolder();
    // Use requester subfolder (same folder as the PDF) if creatorName is provided;
    // fall back to a PR-number folder for legacy calls without creatorName.
    var subFolder = creatorName
      ? _getOrCreateSubFolder(rootFolder, creatorName)
      : _getOrCreateSubFolder(rootFolder, 'Attachments - ' + prNumber);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, mimeType, fileName);
    var file = subFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSavePaymentRequestAttachment: setAccess failed: ' + accessErr.message);
    }

    return { success: true, driveLink: driveLink, fileId: file.getId() };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── MRO Drive Functions ──────────────────────────────────

function _getOrCreateMROFolder() {
  var folders = DriveApp.getFoldersByName('Materials Receiving');
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder('Materials Receiving');
}

function handleSaveMROPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'mro.pdf';
    var creatorName = body.creatorName || 'Unknown';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    var rootFolder = _getOrCreateMROFolder();
    var creatorFolder = _getOrCreateSubFolder(rootFolder, creatorName);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = creatorFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSaveMROPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    _addNotification('admin', 'mro_submitted', 'New MRO',
      creatorName + ' submitted a Materials Receiving document.', '');

    _logActivity(_resolveActor(body) || creatorName, 'added', 'mro', fileName,
      'MRO ' + fileName, 0);

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── MI Drive Functions ───────────────────────────────────

function _getOrCreateMIFolder() {
  var folders = DriveApp.getFoldersByName('Materials Issuance');
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder('Materials Issuance');
}

function handleSaveMIPDF(body) {
  try {
    var base64Data = body.pdfBase64;
    var fileName = body.fileName || 'mi.pdf';
    var creatorName = body.creatorName || 'Unknown';

    if (!base64Data) {
      return { success: false, message: 'No PDF data provided' };
    }

    var rootFolder = _getOrCreateMIFolder();
    var creatorFolder = _getOrCreateSubFolder(rootFolder, creatorName);

    var decoded = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decoded, 'application/pdf', fileName);
    var file = creatorFolder.createFile(blob);

    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    try {
      file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (accessErr) {
      Logger.log('handleSaveMIPDF: setAccess failed (file still saved): ' + accessErr.message);
    }

    _addNotification('admin', 'mi_submitted', 'New MI',
      creatorName + ' submitted a Materials Issuance document.', '');

    _logActivity(_resolveActor(body) || creatorName, 'added', 'mi', fileName,
      'MI ' + fileName, 0);

    return {
      success: true,
      driveLink: driveLink,
      fileId: file.getId()
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: savePRToSheet — append PR rows to agent's sheet ──
function handleSavePRToSheet(body) {
  try {
    var sheetId = body.sheetId;
    var rows = body.rows;

    if (!sheetId) return { success: false, message: 'No sheetId provided' };
    if (!rows || !rows.length) return { success: false, message: 'No rows provided' };

    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheets()[0];

    for (var i = 0; i < rows.length; i++) {
      sheet.appendRow(rows[i]);
    }

    return { success: true, message: 'Appended ' + rows.length + ' row(s)' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getTodayCounts ─────────────────────────────────
function handleGetTodayCounts(params) {
  try {
    var agentName = params.agentName;
    var quotationSheetId = params.quotationSheetId || '';
    var prSheetId = params.prSheetId || '';
    var todayRange = getDateRange('today');

    var quotations = countDocuments(quotationSheetId, agentName, todayRange);
    var prs = countPRDocuments(prSheetId, todayRange);

    // Check if already submitted today
    var alreadySubmitted = false;
    var todayStr = formatDate(new Date());
    try {
      var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
      var reportSheet = ss.getSheetByName('Daily Reports');
      if (reportSheet) {
        var rData = reportSheet.getDataRange().getValues();
        for (var i = 1; i < rData.length; i++) {
          var parsedDate = parseSheetDate(rData[i][0]);
          var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
          var rowAgent = String(rData[i][1]).trim();
          if (rowDate === todayStr && rowAgent.toLowerCase() === agentName.toLowerCase()) {
            alreadySubmitted = true;
            break;
          }
        }
      }
    } catch (e) { /* ignore */ }

    return { success: true, quotations: quotations, prs: prs, alreadySubmitted: alreadySubmitted };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: submitDailyReport ──────────────────────────────
function handleSubmitDailyReport(params) {
  try {
    var agentName = params.agentName || '';
    var quotationsSent = parseInt(params.quotationsSent) || 0;
    var prsSent = parseInt(params.prsSent) || 0;
    var leadsEmails = parseInt(params.leadsEmails) || 0;
    var followUpEmails = parseInt(params.followUpEmails) || 0;
    var totalCalls = parseInt(params.totalCalls) || 0;
    var successfulCalls = parseInt(params.successfulCalls) || 0;
    var unsuccessfulCalls = parseInt(params.unsuccessfulCalls) || 0;
    var callDetails = params.callDetails || '[]';
    var leadsEmailDetails = params.leadsEmailDetails || '[]';
    var followUpEmailDetails = params.followUpEmailDetails || '[]';
    var urgentIssues = params.urgentIssues || '[]';
    var otherTask = params.otherTask || '';

    if (!agentName) {
      return { success: false, message: 'Agent name is required.' };
    }

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var reportSheet = ss.getSheetByName('Daily Reports');

    if (!reportSheet) {
      reportSheet = ss.insertSheet('Daily Reports');
      reportSheet.appendRow([
        'Date', 'Agent Name', 'Quotations Sent', 'PRs Sent', 'Leads Emails', 'Follow Up Emails',
        'Total Calls', 'Successful Calls', 'Unsuccessful Calls',
        'Call Details', 'Leads Email Details', 'Follow Up Email Details', 'Urgent Issues', 'Submitted At', 'PDF Link', 'Other Task'
      ]);
    } else {
      // Migrate existing sheet to include "Other Task" column (col 16) if missing
      var hdrLastCol = reportSheet.getLastColumn();
      if (hdrLastCol < 16) {
        reportSheet.getRange(1, 16).setValue('Other Task');
      }
    }

    // Duplicate check
    var todayStr = formatDate(new Date());
    var rData = reportSheet.getDataRange().getValues();
    for (var i = 1; i < rData.length; i++) {
      var parsedDate = parseSheetDate(rData[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
      var rowAgent = String(rData[i][1]).trim();
      if (rowDate === todayStr && rowAgent.toLowerCase() === agentName.toLowerCase()) {
        return { success: false, message: 'You have already submitted a report for today.' };
      }
    }

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    reportSheet.appendRow([
      todayStr, agentName, quotationsSent, prsSent, leadsEmails, followUpEmails,
      totalCalls, successfulCalls, unsuccessfulCalls,
      callDetails, leadsEmailDetails, followUpEmailDetails, urgentIssues, now, '', otherTask
    ]);

    // Email admin if there are urgent issues
    try {
      var parsedUrgent = JSON.parse(urgentIssues);
      if (parsedUrgent && parsedUrgent.length > 0) {
        var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
        var usersData = usersSheet.getDataRange().getValues();
        for (var ai = 1; ai < usersData.length; ai++) {
          if (String(usersData[ai][2]).trim().toLowerCase() === 'admin') {
            // A325 — index 12 is the Training Mode flag (MailApp.sendEmail('FALSE', …) threw and no alert
            // ever left), and the old fallback was a placeholder on someone else's domain
            var adminEmail = _alertEmail();
            if (!adminEmail) break;
            var issueList = parsedUrgent.map(function(u) {
              return '- [' + u.category + '] ' + u.description;
            }).join('\n');
            var subject = 'URGENT: ' + agentName + ' reported ' + parsedUrgent.length + ' urgent issue(s) — ' + todayStr;
            var body = 'Agent: ' + agentName + '\nDate: ' + todayStr + '\n\nUrgent Issues:\n' + issueList +
              '\n\nPlease review in the Hi-Escorp Portal.';
            MailApp.sendEmail(adminEmail, subject, body);
            break;
          }
        }
      }
    } catch (emailErr) {
      Logger.log('Urgent email error: ' + emailErr.message);
    }

    return { success: true, message: 'Daily report submitted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: changePassword ─────────────────────────────────
function handleChangePassword(params) {
  try {
    /* A325 — your own password only: the username came from the request, with no limit on guesses, so
       a signed-in user could try passwords against anyone and take the account on a hit. */
    var username = (_SESSION && !_SESSION.backend) ? String(_SESSION.username || '') : String(params.username || '');
    var currentPassword = params.currentPassword || '';
    var newPassword = params.newPassword || '';

    if (!username || !currentPassword || !newPassword) {
      return { success: false, message: 'All fields are required.' };
    }

    if (newPassword.length < 6) {
      return { success: false, message: 'New password must be at least 6 characters.' };
    }
    var cache = CacheService.getScriptCache(), attemptKey = 'pwchange_attempts_' + username.trim().toLowerCase();
    var attempts = parseInt(cache.get(attemptKey) || '0', 10) || 0;
    if (attempts >= 5) return { success: false, message: 'Too many attempts. Please wait 15 minutes and try again.' };

    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var data = sheet.getDataRange().getValues();

    for (var i = 1; i < data.length; i++) {
      var rowUsername = String(data[i][0]).trim();
      if (rowUsername !== username.trim()) continue;

      if (!_pwCheck_(sheet, i + 1, data[i], currentPassword)) {
        cache.put(attemptKey, String(attempts + 1), 900);
        return { success: false, message: 'Current password is incorrect.' };
      }
      _pwStore_(sheet, i + 1, newPassword);          // AS-1 — hashed and salted
      cache.remove(attemptKey);

      return { success: true, message: 'Password changed successfully.' };
    }

    return { success: false, message: 'User not found.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getTargets ─────────────────────────────────────
function handleGetTargets(params) {
  try {
    var month = params.month || ''; // YYYY-MM format
    var agentName = params.agentName || '';
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var targetSheet = ss.getSheetByName('Sales Targets');

    if (!targetSheet) {
      return { success: true, data: [] };
    }

    var data = targetSheet.getDataRange().getValues();
    var results = [];

    for (var i = 1; i < data.length; i++) {
      var rowMonth = String(data[i][0]).trim();
      var rowAgent = String(data[i][1]).trim();
      if (month && rowMonth !== month) continue;
      if (agentName && rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;

      results.push({
        month: rowMonth,
        agentName: rowAgent,
        quotationTarget: parseInt(data[i][2]) || 0,
        prTarget: parseInt(data[i][3]) || 0,
        callTarget: parseInt(data[i][4]) || 0
      });
    }

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: setTargets ─────────────────────────────────────
function handleSetTargets(params) {
  try {
    var month = params.month || '';
    var agentName = params.agentName || '';
    var quotationTarget = parseInt(params.quotationTarget) || 0;
    var prTarget = parseInt(params.prTarget) || 0;
    var callTarget = parseInt(params.callTarget) || 0;

    if (!month || !agentName) {
      return { success: false, message: 'Month and agent name are required.' };
    }

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var targetSheet = ss.getSheetByName('Sales Targets');

    if (!targetSheet) {
      targetSheet = ss.insertSheet('Sales Targets');
      targetSheet.appendRow(['Month', 'Agent Name', 'Quotation Target', 'PR Target', 'Call Target']);
    }

    // Check if target already exists for this month+agent
    var data = targetSheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var rowMonth = String(data[i][0]).trim();
      var rowAgent = String(data[i][1]).trim();
      if (rowMonth === month && rowAgent.toLowerCase() === agentName.toLowerCase()) {
        // Update existing row
        targetSheet.getRange(i + 1, 3).setValue(quotationTarget);
        targetSheet.getRange(i + 1, 4).setValue(prTarget);
        targetSheet.getRange(i + 1, 5).setValue(callTarget);
        return { success: true, message: 'Targets updated for ' + agentName + '.' };
      }
    }

    // Insert new row
    targetSheet.appendRow([month, agentName, quotationTarget, prTarget, callTarget]);
    return { success: true, message: 'Targets set for ' + agentName + '.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getReportSummary ───────────────────────────────
function handleGetReportSummary(params) {
  try {
    var range = params.range || 'month'; // 'week' or 'month'
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);

    // Get all sales agents
    var usersSheet = ss.getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();
    var agents = [];
    for (var i = 1; i < usersData.length; i++) {
      var role = String(usersData[i][2]).trim().toLowerCase();
      if (role === 'admin') continue;
      agents.push(String(usersData[i][3]).trim());
    }

    // Calculate date range
    var now = new Date();
    var startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    var endDate = new Date();
    endDate.setHours(23, 59, 59, 999);

    if (range === 'week') {
      var dayOfWeek = startDate.getDay();
      var diff = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      startDate.setDate(startDate.getDate() - diff);
    } else {
      startDate.setDate(1);
    }

    var startStr = formatDate(startDate);
    var endStr = formatDate(endDate);

    // Read daily reports
    var reportSheet = ss.getSheetByName('Daily Reports');
    var agentSummary = {};

    // Initialize all agents
    for (var a = 0; a < agents.length; a++) {
      agentSummary[agents[a].toLowerCase()] = {
        agentName: agents[a],
        daysSubmitted: 0,
        totalQuotations: 0,
        totalPRs: 0,
        totalLeadsEmails: 0,
        totalFollowUpEmails: 0,
        totalCalls: 0,
        successfulCalls: 0,
        unsuccessfulCalls: 0,
        urgentIssues: 0
      };
    }

    if (reportSheet) {
      var rData = reportSheet.getDataRange().getValues();
      for (var j = 1; j < rData.length; j++) {
        var parsedDate = parseSheetDate(rData[j][0]);
        var rowDateStr = parsedDate ? formatDate(parsedDate) : String(rData[j][0]).trim();
        if (rowDateStr < startStr || rowDateStr > endStr) continue;

        var agentName = String(rData[j][1]).trim();
        var key = agentName.toLowerCase();
        if (!agentSummary[key]) continue;

        agentSummary[key].daysSubmitted++;
        agentSummary[key].totalQuotations += parseInt(rData[j][2]) || 0;
        agentSummary[key].totalPRs += parseInt(rData[j][3]) || 0;
        agentSummary[key].totalLeadsEmails += parseInt(rData[j][4]) || 0;
        agentSummary[key].totalFollowUpEmails += parseInt(rData[j][5]) || 0;
        agentSummary[key].totalCalls += parseInt(rData[j][6]) || 0;
        agentSummary[key].successfulCalls += parseInt(rData[j][7]) || 0;
        agentSummary[key].unsuccessfulCalls += parseInt(rData[j][8]) || 0;

        var urgentRaw = String(rData[j][12] || '[]');
        try {
          var urgentArr = JSON.parse(urgentRaw);
          agentSummary[key].urgentIssues += urgentArr.length;
        } catch (e) {}
      }
    }

    // Convert to array
    var result = [];
    for (var k = 0; k < agents.length; k++) {
      result.push(agentSummary[agents[k].toLowerCase()]);
    }

    return {
      success: true,
      data: result,
      range: range,
      startDate: startStr,
      endDate: endStr
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getAgentDayActivity ─────────────────────────────
// Returns the quotation rows and PR rows an agent created on a given date.
// Used by admin/management daily-report tables so they can drill into the
// actual quotations/PRs behind the count cells.
function handleGetAgentDayActivity(params) {
  try {
    var agentName = String(params.agentName || '').trim();
    var dateStr = String(params.date || '').trim() || formatDate(new Date());
    if (!agentName) return { success: false, message: 'agentName required' };

    // Find the agent's quotation/PR sheet IDs in the Users sheet
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();
    var quotationSheetId = '';
    var prSheetId = '';
    for (var u = 1; u < usersData.length; u++) {
      var rowAgent = String(usersData[u][3] || '').trim();
      if (rowAgent.toLowerCase() === agentName.toLowerCase()) {
        quotationSheetId = String(usersData[u][4] || '').trim();
        prSheetId = String(usersData[u][5] || '').trim();
        break;
      }
    }

    var quotations = [];
    if (quotationSheetId && quotationSheetId !== 'undefined') {
      try {
        var qSheet = SpreadsheetApp.openById(quotationSheetId).getSheets()[0];
        var qData = qSheet.getDataRange().getValues();
        for (var i = 1; i < qData.length; i++) {
          var qDate = parseSheetDate(qData[i][0]);
          if (!qDate) continue;
          if (formatDate(qDate) !== dateStr) continue;
          quotations.push({
            date: formatDate(qDate),
            agentName: String(qData[i][1] || '').trim(),
            refNo: String(qData[i][2] || '').trim(),
            rfqNo: String(qData[i][3] || '').trim(),
            subject: String(qData[i][4] || '').trim(),
            clientName: String(qData[i][5] || '').trim(),
            amount: qData[i][8] || '',
            driveLink: String(qData[i][11] || '').trim(),
            adminApproval: String(qData[i][12] || '').trim() || 'Pending',
            managementApproval: String(qData[i][13] || '').trim() || 'Pending',
            overallStatus: String(qData[i][14] || '').trim() || 'Pending Approval'
          });
        }
      } catch (qErr) { /* skip */ }
    }

    var prs = [];
    if (prSheetId && prSheetId !== 'undefined') {
      try {
        var pSheet = SpreadsheetApp.openById(prSheetId).getSheets()[0];
        var pData = pSheet.getDataRange().getValues();
        for (var j = 1; j < pData.length; j++) {
          var pDate = parseSheetDate(pData[j][4]);
          if (!pDate) continue;
          if (formatDate(pDate) !== dateStr) continue;
          prs.push({
            date: formatDate(pDate),
            clientName: String(pData[j][0] || '').trim(),
            contactPerson: String(pData[j][1] || '').trim(),
            refNumber: String(pData[j][2] || '').trim(),
            prNumber: String(pData[j][3] || '').trim(),
            itemDescription: String(pData[j][5] || '').trim(),
            modelPartNo: String(pData[j][6] || '').trim(),
            quantity: pData[j][7] || '',
            unit: String(pData[j][8] || '').trim(),
            status: String(pData[j][10] || '').trim() || 'Pending',
            unitPrice: pData[j][12] || '',
            totalPrice: pData[j][13] || ''
          });
        }
      } catch (pErr) { /* skip */ }
    }

    return {
      success: true,
      date: dateStr,
      agentName: agentName,
      quotations: quotations,
      prs: prs
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getDailyReports ────────────────────────────────
function handleGetDailyReports(params) {
  try {
    var requestedDate = params.date || formatDate(new Date());
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);

    // Get all sales agents
    var usersSheet = ss.getSheets()[0];
    var usersData = usersSheet.getDataRange().getValues();
    var agents = [];
    for (var i = 1; i < usersData.length; i++) {
      var role = String(usersData[i][2]).trim().toLowerCase();
      if (role !== 'sales') continue;
      agents.push(String(usersData[i][3]).trim());
    }

    // Get reports for requested date
    var reportSheet = ss.getSheetByName('Daily Reports');
    var reports = {};
    if (reportSheet) {
      var rData = reportSheet.getDataRange().getValues();
      for (var j = 1; j < rData.length; j++) {
        var parsedDate = parseSheetDate(rData[j][0]);
        var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[j][0]).trim();
        if (rowDate !== requestedDate) continue;
        var agentName = String(rData[j][1]).trim();
        var callDetailsRaw = String(rData[j][9] || '[]');
        var callDetails = [];
        try { callDetails = JSON.parse(callDetailsRaw); } catch (e) { callDetails = []; }
        var leadsEmailDetailsRaw = String(rData[j][10] || '[]');
        var leadsEmailDetailsParsed = [];
        try { leadsEmailDetailsParsed = JSON.parse(leadsEmailDetailsRaw); } catch (e) { leadsEmailDetailsParsed = []; }
        var followUpEmailDetailsRaw = String(rData[j][11] || '[]');
        var followUpEmailDetailsParsed = [];
        try { followUpEmailDetailsParsed = JSON.parse(followUpEmailDetailsRaw); } catch (e) { followUpEmailDetailsParsed = []; }
        var urgentIssuesRaw = String(rData[j][12] || '[]');
        var urgentIssuesParsed = [];
        try { urgentIssuesParsed = JSON.parse(urgentIssuesRaw); } catch (e) { urgentIssuesParsed = []; }

        reports[agentName.toLowerCase()] = {
          agentName: agentName,
          submitted: true,
          quotationsSent: parseInt(rData[j][2]) || 0,
          prsSent: parseInt(rData[j][3]) || 0,
          leadsEmails: parseInt(rData[j][4]) || 0,
          followUpEmails: parseInt(rData[j][5]) || 0,
          totalCalls: parseInt(rData[j][6]) || 0,
          successfulCalls: parseInt(rData[j][7]) || 0,
          unsuccessfulCalls: parseInt(rData[j][8]) || 0,
          callDetails: callDetails,
          leadsEmailDetails: leadsEmailDetailsParsed,
          followUpEmailDetails: followUpEmailDetailsParsed,
          urgentIssues: urgentIssuesParsed,
          submittedAt: String(rData[j][13] || ''),
          pdfLink: String(rData[j][14] || ''),
          otherTask: String(rData[j][15] || '')
        };
      }
    }

    // Build result: all agents with their report or "not submitted"
    var result = [];
    for (var k = 0; k < agents.length; k++) {
      var key = agents[k].toLowerCase();
      if (reports[key]) {
        result.push(reports[key]);
      } else {
        result.push({ agentName: agents[k], submitted: false });
      }
    }

    return { success: true, data: result, date: requestedDate };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════
// ACCOUNTING MODULE
// ═══════════════════════════════════════════════════════
// Orders tab columns:
//   A=Order Date | B=Order # | C=Type | D=Client | E=Product | F=Qty | G=Selling Price (PHP)
//   H=Supplier | I=Purchase Cost (orig) | J=Currency | K=Exchange Rate | L=Purchase Cost (PHP)
//   M=Shipping Method | N=Shipping Cost | O=Duties & Taxes | P=Delivery Method | Q=Delivery Cost
//   R=Payment Terms | S=Due Date | T=Amount Received | U=Client Pay Status | V=Supplier Pay Status
//   W=Order Status | X=Notes
// Expenses tab columns:
//   A=Date | B=Category | C=Order # | D=Client | E=Description
//   F=Toll | G=Fuel | H=Meals | I=Load Balance | J=Other Amount | K=Total | L=Notes

function _getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  }
  return sheet;
}

function _ordersSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Orders', [
    'Order Date','Order #','Type','Client','Product Description','Qty','Selling Price (PHP)',
    'Supplier','Purchase Cost','Currency','Exchange Rate','Purchase Cost (PHP)',
    'Shipping Method','Shipping Cost (PHP)','Duties & Taxes (PHP)','Delivery Method','Delivery Cost (PHP)',
    'Payment Terms','Due Date','Amount Received (PHP)','Client Payment Status','Supplier Payment Status',
    'Order Status','Notes'
  ]);
}

function _expensesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Expenses', [
    'Date','Category','Order #','Client','Description',
    'Toll','Fuel','Meals','Load Balance','Other Amount','Total','Notes'
  ]);
}

function _parseOrderRow(row, idx) {
  return {
    date: row[0] ? formatDate(parseSheetDate(row[0]) || new Date()) : '',
    orderNumber: String(row[1] || '').trim(),
    type: String(row[2] || '').trim(),
    client: String(row[3] || '').trim(),
    product: String(row[4] || '').trim(),
    qty: parseInt(row[5]) || 0,
    sellingPrice: parseFloat(row[6]) || 0,
    supplier: String(row[7] || '').trim(),
    purchaseCost: parseFloat(row[8]) || 0,
    currency: String(row[9] || 'PHP').trim(),
    exchangeRate: parseFloat(row[10]) || 1,
    purchaseCostPHP: parseFloat(row[11]) || 0,
    shippingMethod: String(row[12] || '').trim(),
    shippingCost: parseFloat(row[13]) || 0,
    dutiesTaxes: parseFloat(row[14]) || 0,
    deliveryMethod: String(row[15] || '').trim(),
    deliveryCost: parseFloat(row[16]) || 0,
    paymentTerms: String(row[17] || '').trim(),
    dueDate: row[18] ? formatDate(parseSheetDate(row[18]) || new Date()) : '',
    amountReceived: parseFloat(row[19]) || 0,
    clientPayStatus: String(row[20] || 'Pending').trim(),
    supplierPayStatus: String(row[21] || 'Pending').trim(),
    orderStatus: String(row[22] || 'Processing').trim(),
    notes: String(row[23] || '').trim(),
    rowIndex: idx
  };
}

// ─── ACTION: getAccountingDashboard ─────────────────
function handleGetAccountingDashboard(params) {
  try {
    var range = params.range || 'month';

    // Read orders
    var sheet = _ordersSheet();
    var oData = sheet.getDataRange().getValues();
    var allOrders = [];
    for (var i = 1; i < oData.length; i++) {
      if (!oData[i][0]) continue;
      allOrders.push(_parseOrderRow(oData[i], i + 1));
    }

    // Read expenses
    var eSheet = _expensesSheet();
    var eData = eSheet.getDataRange().getValues();
    var allExpenses = [];
    for (var j = 1; j < eData.length; j++) {
      if (!eData[j][0]) continue;
      allExpenses.push({
        date: formatDate(parseSheetDate(eData[j][0]) || new Date()),
        category: String(eData[j][1] || '').trim(),
        total: parseFloat(eData[j][10]) || 0
      });
    }

    // Date filter
    var now = new Date();
    var startDate = new Date();
    startDate.setHours(0,0,0,0);
    var endStr = null;
    if (range === 'month') { startDate.setDate(1); }
    else if (range === 'quarter') { startDate.setMonth(startDate.getMonth() - 2); startDate.setDate(1); }
    else if (range === 'year') { startDate.setMonth(0); startDate.setDate(1); }
    else if (/^\d{4}-\d{2}$/.test(range)) {
      var rParts = range.split('-');
      var rYear = parseInt(rParts[0]), rMon = parseInt(rParts[1]) - 1;
      startDate = new Date(rYear, rMon, 1);
      endStr = formatDate(new Date(rYear, rMon + 1, 0));
    } else { startDate = new Date(2000, 0, 1); }
    var startStr = formatDate(startDate);

    var orders = allOrders.filter(function(o) { return o.date >= startStr && (!endStr || o.date <= endStr); });
    var expenses = allExpenses.filter(function(e) { return e.date >= startStr && (!endStr || e.date <= endStr); });

    // KPIs
    var totalRevenue = 0, totalCOGS = 0, totalShipping = 0, totalDuties = 0, totalDelivery = 0;
    var totalReceivables = 0, totalPayables = 0;
    var aging = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
    var payablesAging = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
    var statusCount = {};
    var clientRev = {};

    orders.forEach(function(o) {
      totalRevenue += o.sellingPrice;
      totalCOGS += o.purchaseCostPHP;
      totalShipping += o.shippingCost;
      totalDuties += o.dutiesTaxes;
      totalDelivery += o.deliveryCost;

      var balance = o.sellingPrice - o.amountReceived;
      if (balance > 0 && o.clientPayStatus !== 'Paid') {
        totalReceivables += balance;
        if (o.dueDate) {
          var daysOver = Math.floor((now - (parseSheetDate(o.dueDate) || now)) / 86400000);
          if (daysOver <= 0) aging.current += balance;
          else if (daysOver <= 30) aging.d30 += balance;
          else if (daysOver <= 60) aging.d60 += balance;
          else if (daysOver <= 90) aging.d90 += balance;
          else aging.over90 += balance;
        } else { aging.current += balance; }
      }
      if (o.supplierPayStatus !== 'Paid') {
        totalPayables += o.purchaseCostPHP;
        var orderDate = parseSheetDate(o.date) || now;
        var pDaysOver = Math.floor((now - orderDate) / 86400000);
        if (pDaysOver <= 0) payablesAging.current += o.purchaseCostPHP;
        else if (pDaysOver <= 30) payablesAging.d30 += o.purchaseCostPHP;
        else if (pDaysOver <= 60) payablesAging.d60 += o.purchaseCostPHP;
        else if (pDaysOver <= 90) payablesAging.d90 += o.purchaseCostPHP;
        else payablesAging.over90 += o.purchaseCostPHP;
      }

      statusCount[o.orderStatus] = (statusCount[o.orderStatus] || 0) + 1;
      clientRev[o.client] = (clientRev[o.client] || 0) + o.sellingPrice;
    });

    var totalOtherExp = 0;
    var expByCat = {};
    expenses.forEach(function(e) {
      totalOtherExp += e.total;
      expByCat[e.category || 'Uncategorized'] = (expByCat[e.category || 'Uncategorized'] || 0) + e.total;
    });

    var totalExpenses = totalCOGS + totalShipping + totalDuties + totalDelivery + totalOtherExp;
    var grossProfit = totalRevenue - totalCOGS;
    var netProfit = totalRevenue - totalExpenses;

    // Monthly P&L (last 6 months)
    var monthly = [];
    for (var m = 5; m >= 0; m--) {
      var mStart = new Date(now.getFullYear(), now.getMonth() - m, 1);
      var mEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0);
      var mStartStr = formatDate(mStart);
      var mEndStr = formatDate(mEnd);
      var mRev = 0, mCost = 0;
      allOrders.forEach(function(o) {
        if (o.date >= mStartStr && o.date <= mEndStr) {
          mRev += o.sellingPrice;
          mCost += o.purchaseCostPHP + o.shippingCost + o.dutiesTaxes + o.deliveryCost;
        }
      });
      allExpenses.forEach(function(e) {
        if (e.date >= mStartStr && e.date <= mEndStr) mCost += e.total;
      });
      monthly.push({
        month: mStartStr.substring(0, 7),
        revenue: mRev,
        expenses: mCost,
        profit: mRev - mCost
      });
    }

    // Top clients
    var topClients = Object.keys(clientRev).map(function(c) {
      return { client: c, revenue: clientRev[c] };
    }).sort(function(a,b) { return b.revenue - a.revenue; }).slice(0, 10);

    // Cash flow — last 30 days (from all orders, not date-filtered)
    var cashFlow = [];
    for (var d = 29; d >= 0; d--) {
      var cfDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - d);
      var cfKey = formatDate(cfDate);
      var cashIn = 0, cashOut = 0;
      allOrders.forEach(function(o) {
        if (o.date === cfKey) {
          cashIn += o.amountReceived || 0;
          cashOut += o.purchaseCostPHP + o.shippingCost + o.dutiesTaxes + o.deliveryCost;
        }
      });
      allExpenses.forEach(function(e) {
        if (e.date === cfKey) cashOut += e.total;
      });
      cashFlow.push({ date: cfKey, cashIn: cashIn, cashOut: cashOut });
    }

    // SO-based total revenue from Sales Orders sheet
    var soSheet = _salesOrdersSheet();
    var soRaw = soSheet.getDataRange().getValues();
    var soTotalRevenue = 0;
    var soSeen = {};
    for (var si = 1; si < soRaw.length; si++) {
      var soNo = String(soRaw[si][0] || '').trim();
      if (!soNo || soSeen[soNo]) continue;
      soSeen[soNo] = true;
      var soDateStr = formatDate(parseSheetDate(soRaw[si][1]) || new Date());
      if (soDateStr >= startStr && (!endStr || soDateStr <= endStr)) {
        soTotalRevenue += parseFloat(soRaw[si][12]) || 0;
      }
    }

    return {
      success: true,
      summary: {
        totalRevenue: totalRevenue,
        totalCOGS: totalCOGS,
        grossProfit: grossProfit,
        grossMargin: totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 100) : 0,
        totalShipping: totalShipping,
        totalDuties: totalDuties,
        totalDelivery: totalDelivery,
        totalOtherExpenses: totalOtherExp,
        totalExpenses: totalExpenses,
        netProfit: netProfit,
        netMargin: totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0,
        totalReceivables: totalReceivables,
        totalPayables: totalPayables,
        aging: aging,
        payablesAging: payablesAging,
        ordersByStatus: statusCount,
        expenseByCategory: expByCat
      },
      monthly: monthly,
      cashFlow: cashFlow,
      topClients: topClients,
      totalOrders: orders.length,
      soTotalRevenue: soTotalRevenue,
      range: range
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getOrders ──────────────────────────────
function handleGetOrders(params) {
  try {
    var sheet = _ordersSheet();
    var data = sheet.getDataRange().getValues();
    var status = (params.status || '').trim();
    var client = (params.client || '').trim().toLowerCase();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var o = _parseOrderRow(data[i], i + 1);
      if (status && o.orderStatus !== status) continue;
      if (client && o.client.toLowerCase().indexOf(client) === -1) continue;
      results.push(o);
    }
    results.reverse(); // newest first
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: addOrder ───────────────────────────────
function handleAddOrder(params) {
  try {
    var sheet = _ordersSheet();
    var purchaseCost = parseFloat(params.purchaseCost) || 0;
    var exchangeRate = parseFloat(params.exchangeRate) || 1;
    var purchaseCostPHP = purchaseCost * exchangeRate;
    var sellingPrice = parseFloat(params.sellingPrice) || 0;

    // Calculate due date from payment terms
    var dueDate = '';
    var terms = (params.paymentTerms || '').trim();
    if (terms) {
      var daysMatch = terms.match(/(\d+)\s*[Dd]ays?/);
      if (daysMatch) {
        var dd = new Date();
        dd.setDate(dd.getDate() + parseInt(daysMatch[1]));
        dueDate = formatDate(dd);
      } else if (params.dueDate) {
        dueDate = params.dueDate;
      }
    } else if (params.dueDate) {
      dueDate = params.dueDate;
    }

    sheet.appendRow([
      params.orderDate || formatDate(new Date()),
      params.orderNumber || '',
      params.type || 'Local',
      params.client || '',
      params.product || '',
      parseInt(params.qty) || 1,
      sellingPrice,
      params.supplier || '',
      purchaseCost,
      params.currency || 'PHP',
      exchangeRate,
      purchaseCostPHP,
      params.shippingMethod || '',
      parseFloat(params.shippingCost) || 0,
      parseFloat(params.dutiesTaxes) || 0,
      params.deliveryMethod || '',
      parseFloat(params.deliveryCost) || 0,
      terms,
      dueDate,
      parseFloat(params.amountReceived) || 0,
      params.clientPayStatus || 'Pending',
      params.supplierPayStatus || 'Pending',
      params.orderStatus || 'Processing',
      params.notes || ''
    ]);
    _writeCreatedBy(sheet, params.createdBy);

    _logActivity(_resolveActor(params), 'added', 'order',
      params.orderNumber || '',
      'Order ' + (params.orderNumber || '') + ' — ' + (params.client || '') + ' — ' + (params.product || ''),
      sellingPrice);

    return { success: true, message: 'Order added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateOrder ────────────────────────────
function handleUpdateOrder(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex) return { success: false, message: 'Missing rowIndex' };

    var sheet = _ordersSheet();
    var stale = _staleRow(sheet, rowIndex, [2], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var field = params.field || '';
    var value = params.value || '';

    // Map field to column index (1-based)
    var colMap = {
      amountReceived: 20,
      clientPayStatus: 21,
      supplierPayStatus: 22,
      orderStatus: 23,
      shippingCost: 14,
      dutiesTaxes: 15,
      deliveryCost: 17,
      notes: 24
    };

    if (!colMap[field]) return { success: false, message: 'Invalid field: ' + field };

    var numFields = ['amountReceived', 'shippingCost', 'dutiesTaxes', 'deliveryCost'];
    if (numFields.indexOf(field) !== -1) value = parseFloat(value) || 0;

    sheet.getRange(rowIndex, colMap[field]).setValue(value);

    // Get order # for activity log
    var orderNo = '';
    try { orderNo = String(sheet.getRange(rowIndex, 2).getValue() || ''); } catch (_) {}
    _logActivity(_resolveActor(params), 'updated', 'order', orderNo,
      'Order ' + orderNo + ' — ' + field + ' → ' + value,
      numFields.indexOf(field) !== -1 ? value : 0);

    return { success: true, message: 'Order updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getExpenses ────────────────────────────
function handleGetExpenses(params) {
  try {
    var sheet = _expensesSheet();
    var data = sheet.getDataRange().getValues();
    var category = (params.category || '').trim();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var cat = String(data[i][1] || '').trim();
      if (category && cat !== category) continue;
      results.push({
        date: formatDate(parseSheetDate(data[i][0]) || new Date()),
        category: cat,
        orderRef: String(data[i][2] || '').trim(),
        client: String(data[i][3] || '').trim(),
        description: String(data[i][4] || '').trim(),
        toll: parseFloat(data[i][5]) || 0,
        fuel: parseFloat(data[i][6]) || 0,
        meals: parseFloat(data[i][7]) || 0,
        loadBalance: parseFloat(data[i][8]) || 0,
        otherAmount: parseFloat(data[i][9]) || 0,
        total: parseFloat(data[i][10]) || 0,
        notes: String(data[i][11] || '').trim(),
        rowIndex: i + 1
      });
    }
    results.reverse();
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: addExpense ─────────────────────────────
function handleAddExpense(params) {
  try {
    var sheet = _expensesSheet();
    var toll = parseFloat(params.toll) || 0;
    var fuel = parseFloat(params.fuel) || 0;
    var meals = parseFloat(params.meals) || 0;
    var loadBalance = parseFloat(params.loadBalance) || 0;
    var otherAmount = parseFloat(params.otherAmount) || 0;
    var total = toll + fuel + meals + loadBalance + otherAmount;

    sheet.appendRow([
      params.date || formatDate(new Date()),
      params.category || 'Miscellaneous',
      params.orderRef || '',
      params.client || '',
      params.description || '',
      toll, fuel, meals, loadBalance, otherAmount, total,
      params.notes || ''
    ]);
    _writeCreatedBy(sheet, params.createdBy);

    _logActivity(_resolveActor(params), 'added', 'expense',
      params.orderRef || '',
      (params.category || 'Misc') + ' — ' + (params.description || params.client || ''),
      total);

    return { success: true, message: 'Expense recorded.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════
// SUPPLIER QUOTATIONS
// ═══════════════════════════════════════════════════════
// Columns: Date | Supplier Company | Contact Person | Contact # | Email |
//          Reference No | Item Description | Qty | Price per Unit | Total Amount |
//          Currency | Remarks | Submitted By

function _supplierQuotationsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = _getOrCreateSheet(ss, 'Supplier Quotations', [
    'Date', 'Supplier Company Name', 'Contact Person', 'Contact #', 'Email',
    'Reference No.', 'Item Description', 'Qty', 'Price per Unit', 'Total Amount',
    'Currency', 'Remarks', 'Submitted By', 'PR Number', 'PR Item Description', 'PR Agent Name',
    'Drive Folder Link'
  ]);
  // Migrate existing sheets to 17-col
  var lastCol = sheet.getLastColumn();
  if (lastCol < 17) {
    var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    if (lastCol < 14 || String(headers[13] || '').trim() !== 'PR Number') {
      sheet.getRange(1, 14).setValue('PR Number');
    }
    if (lastCol < 15) sheet.getRange(1, 15).setValue('PR Item Description');
    if (lastCol < 16) sheet.getRange(1, 16).setValue('PR Agent Name');
    if (lastCol < 17) sheet.getRange(1, 17).setValue('Drive Folder Link');
  }
  return sheet;
}

function handleGetSupplierQuotations(params) {
  try {
    var sheet = _supplierQuotationsSheet();
    var data = sheet.getDataRange().getValues();
    var supplier = (params.supplier || '').trim().toLowerCase();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var row = {
        date: formatDate(parseSheetDate(data[i][0]) || new Date()),
        supplierCompany: String(data[i][1] || '').trim(),
        contactPerson: String(data[i][2] || '').trim(),
        contactNumber: String(data[i][3] || '').trim(),
        email: String(data[i][4] || '').trim(),
        referenceNo: String(data[i][5] || '').trim(),
        itemDescription: String(data[i][6] || '').trim(),
        qty: parseInt(data[i][7]) || 0,
        pricePerUnit: parseFloat(data[i][8]) || 0,
        totalAmount: parseFloat(data[i][9]) || 0,
        currency: String(data[i][10] || 'PHP').trim(),
        remarks: String(data[i][11] || '').trim(),
        submittedBy: String(data[i][12] || '').trim(),
        prNumber: String(data[i][13] || '').trim(),
        prItemDescription: String(data[i][14] || '').trim(),
        prAgentName: String(data[i][15] || '').trim(),
        driveFolderLink: String(data[i][16] || '').trim(),
        rowIndex: i + 1
      };
      if (supplier && row.supplierCompany.toLowerCase().indexOf(supplier) === -1) continue;
      results.push(row);
    }
    results.reverse();
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddSupplierQuotation(params) {
  try {
    var sheet = _supplierQuotationsSheet();
    var date = params.date || formatDate(new Date());

    // Multi-item support: if itemsJson is provided, add one row per item
    if (params.itemsJson) {
      var items = JSON.parse(params.itemsJson);
      if (!items.length) return { success: false, message: 'No items provided.' };
      var rowIndices = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var qty = parseInt(it.qty) || 0;
        var price = parseFloat(it.pricePerUnit) || 0;
        var total = parseFloat(it.totalAmount) || (qty * price);
        sheet.appendRow([
          date,
          params.supplierCompany || '',
          params.contactPerson || '',
          params.contactNumber || '',
          params.email || '',
          params.referenceNo || '',
          it.itemDescription || '',
          qty,
          price,
          total,
          params.currency || 'PHP',
          params.remarks || '',
          params.submittedBy || '',
          params.prNumber || '',
          it.prItemDescription || '',
          params.prAgentName || '',
          '' // Drive Folder Link (set after upload)
        ]);
        rowIndices.push(sheet.getLastRow());
      }
      return { success: true, message: items.length + ' item(s) saved.', rowIndices: rowIndices };
    }

    // Single-item fallback (backward compatible)
    var qty = parseInt(params.qty) || 0;
    var pricePerUnit = parseFloat(params.pricePerUnit) || 0;
    var totalAmount = parseFloat(params.totalAmount) || (qty * pricePerUnit);

    sheet.appendRow([
      date,
      params.supplierCompany || '',
      params.contactPerson || '',
      params.contactNumber || '',
      params.email || '',
      params.referenceNo || '',
      params.itemDescription || '',
      qty,
      pricePerUnit,
      totalAmount,
      params.currency || 'PHP',
      params.remarks || '',
      params.submittedBy || '',
      params.prNumber || '',
      params.prItemDescription || '',
      params.prAgentName || '',
      '' // Drive Folder Link
    ]);

    return { success: true, message: 'Supplier quotation saved.', rowIndices: [sheet.getLastRow()] };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════
// CLIENT LIST
// ═══════════════════════════════════════════════════

function _clientsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Clients', [
    'Agent Name', 'Company Name', 'Industry', 'Site Address', 'Tel #',
    'Head Office', 'Head Office Tel #', 'Contact Person', 'Position',
    'Mobile #', 'Email', 'Client Type', 'Date Added', 'Notes'
  ]);
}

function handleGetClients(params) {
  try {
    var sheet = _clientsSheet();
    var data = sheet.getDataRange().getValues();
    var agentName = (params.agentName || '').trim().toLowerCase();
    var search = (params.search || '').trim().toLowerCase();
    var clientType = (params.clientType || '').trim();
    var results = [];

    for (var i = 1; i < data.length; i++) {
      if (!data[i][1]) continue; // skip empty company name
      var row = {
        agentName: String(data[i][0] || '').trim(),
        companyName: String(data[i][1] || '').trim(),
        industry: String(data[i][2] || '').trim(),
        siteAddress: String(data[i][3] || '').trim(),
        tel: String(data[i][4] || '').trim(),
        headOffice: String(data[i][5] || '').trim(),
        headOfficeTel: String(data[i][6] || '').trim(),
        contactPerson: String(data[i][7] || '').trim(),
        position: String(data[i][8] || '').trim(),
        mobile: String(data[i][9] || '').trim(),
        email: String(data[i][10] || '').trim(),
        clientType: String(data[i][11] || 'Active').trim(),
        dateAdded: formatDate(parseSheetDate(data[i][12]) || new Date()),
        notes: String(data[i][13] || '').trim(),
        rowIndex: i + 1
      };

      // Filter by agent
      if (agentName && row.agentName.toLowerCase() !== agentName) continue;
      // Filter by client type
      if (clientType && row.clientType !== clientType) continue;
      // Filter by search
      if (search) {
        var haystack = (row.companyName + ' ' + row.contactPerson + ' ' + row.industry + ' ' + row.email).toLowerCase();
        if (haystack.indexOf(search) === -1) continue;
      }

      results.push(row);
    }

    results.reverse();
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddClient(params) {
  try {
    var sheet = _clientsSheet();
    sheet.appendRow([
      params.agentName || '',
      params.companyName || '',
      params.industry || '',
      params.siteAddress || '',
      params.tel || '',
      params.headOffice || '',
      params.headOfficeTel || '',
      params.contactPerson || '',
      params.position || '',
      params.mobile || '',
      params.email || '',
      params.clientType || 'Active',
      formatDate(new Date()),
      params.notes || ''
    ]);
    return { success: true, message: 'Client added successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateClient(params) {
  try {
    var sheet = _clientsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var stale = _staleRow(sheet, rowIndex, [2], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var existingRow = sheet.getRange(rowIndex, 1, 1, 14).getValues()[0];
    var dateAdded = existingRow[12] || formatDate(new Date());
    // A325 — a field the form SENT blank is a clear; only a field it left out keeps the old value
    // (`params.x || old` brought a deleted email straight back). Name and type stay required.
    var pick = function (k, i) { return (params[k] !== undefined && params[k] !== null) ? String(params[k]).trim() : existingRow[i]; };

    sheet.getRange(rowIndex, 1, 1, 14).setValues([[
      params.agentName || existingRow[0],
      params.companyName || existingRow[1],
      pick('industry', 2),
      pick('siteAddress', 3),
      pick('tel', 4),
      pick('headOffice', 5),
      pick('headOfficeTel', 6),
      pick('contactPerson', 7),
      pick('position', 8),
      pick('mobile', 9),
      pick('email', 10),
      params.clientType || existingRow[11] || 'Active',
      dateAdded,
      pick('notes', 13)
    ]]);

    return { success: true, message: 'Client updated successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteClient(params) {
  try {
    var sheet = _clientsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };
    var stale = _staleRow(sheet, rowIndex, [2], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    sheet.deleteRow(rowIndex);
    return { success: true, message: 'Client deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetClientCount(params) {
  try {
    var sheet = _clientsSheet();
    var data = sheet.getDataRange().getValues();
    var agentName = (params.agentName || '').trim().toLowerCase();
    var count = 0;
    for (var i = 1; i < data.length; i++) {
      if (!data[i][1]) continue;
      if (agentName && String(data[i][0]).trim().toLowerCase() !== agentName) continue;
      count++;
    }
    return { success: true, count: count };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── Payment Request ──────────────────────────────────────────

function _paymentRequestsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName('PaymentRequests');
  if (!sheet) {
    sheet = ss.insertSheet('PaymentRequests');
    sheet.appendRow([
      'Request Date', 'PR Number', 'Requested By', 'Department', 'Purpose', 'Priority',
      'Payee Name', 'Payee Type', 'Bank Name', 'Bank Branch', 'Account Name', 'Account Number',
      'Payment Method', 'Currency', 'Amount', 'Due Date', 'Remarks', 'Supporting Docs',
      'Submitted At', 'Drive Link', 'Status', 'Admin Approval', 'Mgmt Approval', 'Attachment Links',
      'Billing Status', 'Paid At', 'Paid By', 'Payment Slip Link', 'Cash Voucher Link', 'CV Number'
    ]);
    sheet.getRange(1, 1, 1, 30).setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else {
    // Ensure Attachment Links header exists in col 24 for existing sheets
    if (sheet.getLastColumn() < 24 || !String(sheet.getRange(1, 24).getValue()).trim()) {
      sheet.getRange(1, 24).setValue('Attachment Links').setFontWeight('bold');
    }
    // Ensure billing columns 25-30 exist
    var billingHeaders = ['Billing Status', 'Paid At', 'Paid By', 'Payment Slip Link', 'Cash Voucher Link', 'CV Number'];
    for (var bh = 0; bh < billingHeaders.length; bh++) {
      var col = 25 + bh;
      if (sheet.getLastColumn() < col || !String(sheet.getRange(1, col).getValue()).trim()) {
        sheet.getRange(1, col).setValue(billingHeaders[bh]).setFontWeight('bold');
      }
    }
  }
  return sheet;
}

function handleAddPaymentRequest(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var now = new Date();

    // Deduplication: if prNumber already exists, update the driveLink only (don't append a new row)
    var prNumber = params.prNumber || '';
    if (prNumber) {
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][1]).trim() === prNumber.trim()) {
          // Row exists — update driveLink (col 20) and attachmentLinks (col 24) if better values provided
          if (params.driveLink && !String(data[i][19]).trim()) {
            sheet.getRange(i + 1, 20).setValue(params.driveLink);
          }
          if (params.attachmentLinks && !(data[i].length > 23 && String(data[i][23]).trim())) {
            sheet.getRange(i + 1, 24).setValue(params.attachmentLinks);
          }
          return { success: true, message: 'Payment request already exists; fields updated if needed.' };
        }
      }
    }

    sheet.appendRow([
      params.requestDate || '',
      params.prNumber || '',
      params.requestedBy || '',
      params.department || '',
      params.purpose || '',
      params.priority || '',
      params.payeeName || '',
      params.payeeType || '',
      params.bankName || '',
      params.bankBranch || '',
      params.accountName || '',
      params.accountNumber || '',
      params.paymentMethod || '',
      params.currency || 'PHP',
      params.amount || '',
      params.dueDate || '',
      params.remarks || '',
      params.supportingDocs || '',
      now.toISOString(),
      params.driveLink || '',
      '', // Status
      '', // adminApproval
      '', // mgmtApproval
      params.attachmentLinks || ''  // Attachment Links
    ]);
    return { success: true, message: 'Payment request saved.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetPaymentRequests(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][1] && !data[i][6]) continue; // skip empty rows
      var adminApproval = (data[i].length > 21 ? String(data[i][21] || '').trim() : '') || 'Pending';
      var mgmtApproval = (data[i].length > 22 ? String(data[i][22] || '').trim() : '') || 'Pending';

      // Derive overall status from approval columns
      var status = 'Pending';
      if (data[i].length > 20 && String(data[i][20]).trim()) {
        status = String(data[i][20]).trim();
      }
      // If new dual-approval columns exist, recalculate
      if (adminApproval !== 'Pending' || mgmtApproval !== 'Pending') {
        if (adminApproval === 'Rejected' || mgmtApproval === 'Rejected') {
          status = 'Rejected';
        } else if (adminApproval === 'Approved' && mgmtApproval === 'Approved') {
          status = 'Approved';
        } else {
          status = 'Pending Approval';
        }
      }
      // Backward compat: old rows without driveLink
      if (status === 'Pending' && data[i].length > 19 && String(data[i][19]).trim()) {
        var val19 = String(data[i][19]).trim();
        if (['Pending', 'Approved', 'Paid', 'Rejected'].indexOf(val19) !== -1) {
          status = val19;
        }
      }
      results.push({
        rowIndex: i + 1,
        requestDate: data[i][0] ? (function() { try { return Utilities.formatDate(new Date(data[i][0]), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e) { return String(data[i][0]); } })() : '',
        prNumber: data[i][1] || '',
        requestedBy: data[i][2] || '',
        department: data[i][3] || '',
        purpose: data[i][4] || '',
        priority: data[i][5] || '',
        payeeName: data[i][6] || '',
        payeeType: data[i][7] || '',
        bankName: data[i][8] || '',
        bankBranch: data[i][9] || '',
        accountName: data[i][10] || '',
        accountNumber: _cgMaskAcct(data[i][11]), accountLast4: _cgLast4(data[i][11]),   // A432 — the last 4 only
        paymentMethod: data[i][12] || '',
        currency: data[i][13] || '',
        amount: data[i][14] || '',
        dueDate: data[i][15] ? (function() { try { return Utilities.formatDate(new Date(data[i][15]), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e) { return String(data[i][15]); } })() : '',
        remarks: data[i][16] || '',
        supportingDocs: data[i][17] || '',
        submittedAt: data[i][18] || '',
        driveLink: String(data[i][19] || '').trim(),
        status: status,
        adminApproval: adminApproval,
        mgmtApproval: mgmtApproval,
        attachmentLinks: data[i].length > 23 ? String(data[i][23] || '').trim() : '',
        billingStatus: data[i].length > 24 ? (String(data[i][24] || '').trim() || 'Unpaid') : 'Unpaid',
        paidAt: data[i].length > 25 ? (data[i][25] ? (function() { try { return new Date(data[i][25]).toISOString(); } catch(e) { return String(data[i][25]); } })() : '') : '',
        paidBy: data[i].length > 26 ? String(data[i][26] || '').trim() : '',
        paymentSlipLink: data[i].length > 27 ? String(data[i][27] || '').trim() : ''
      });
    }
    return { success: true, data: results.reverse() };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updatePaymentRequestStatus (dual approval) ─────────────
function handleUpdatePaymentRequestStatus(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };

    // Ensure headers exist for new columns
    var headers = sheet.getRange(1, 1, 1, 23).getValues()[0];
    if (!headers[19] || String(headers[19]).trim() !== 'DriveLink') sheet.getRange(1, 20).setValue('DriveLink');
    if (!headers[20] || String(headers[20]).trim() !== 'Status') sheet.getRange(1, 21).setValue('Status');
    if (!headers[21] || String(headers[21]).trim() !== 'AdminApproval') sheet.getRange(1, 22).setValue('AdminApproval');
    if (!headers[22] || String(headers[22]).trim() !== 'MgmtApproval') sheet.getRange(1, 23).setValue('MgmtApproval');

    var approverRole = _callerRole(params.approverRole);   // A325
    var decision = params.decision || params.status || 'Pending';
    // A325 — a decision is one of three words; the legacy branch wrote any string (e.g. "Paid") into Status
    if (['Approved', 'Rejected', 'Pending'].indexOf(String(decision)) === -1) return { success: false, message: 'A decision is Approved, Rejected or Pending.' };

    if (approverRole === 'admin' || approverRole === 'accounting') {
      sheet.getRange(rowIndex, 22).setValue(decision); // AdminApproval col
    } else if (approverRole === 'management') {
      sheet.getRange(rowIndex, 23).setValue(decision); // MgmtApproval col
    } else if (_SESSION && _SESSION.backend) {
      // Legacy: direct status set — server calls only now; a signed-in role must be an approver
      sheet.getRange(rowIndex, 21).setValue(decision);
      return { success: true, message: 'Status updated to ' + decision };
    } else {
      return { success: false, message: 'Only admin, accounting or management approve payment requests.' };
    }

    // Recalculate overall status
    var adminA = String(sheet.getRange(rowIndex, 22).getValue() || '').trim() || 'Pending';
    var mgmtA = String(sheet.getRange(rowIndex, 23).getValue() || '').trim() || 'Pending';
    var overall;
    if (adminA === 'Rejected' || mgmtA === 'Rejected') {
      overall = 'Rejected';
    } else if (adminA === 'Approved' && mgmtA === 'Approved') {
      overall = 'Approved';
    } else if (adminA === 'Pending' && mgmtA === 'Pending') {
      overall = 'Pending';
    } else {
      overall = 'Pending Approval';
    }
    sheet.getRange(rowIndex, 21).setValue(overall);

    // Notify requester
    var requestedBy = String(sheet.getRange(rowIndex, 3).getValue()).trim();
    if (requestedBy && (overall === 'Approved' || overall === 'Rejected')) {
      _addNotification(requestedBy, 'payment_' + overall.toLowerCase(),
        'Payment ' + overall, 'Your payment request has been ' + overall.toLowerCase() + '.', '');
    }

    return { success: true, message: 'Approval updated. Overall: ' + overall };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── BILLING ──────────────────────────────────────────────────────────

/* A432 — a bank account number in a list is '•••• 1234'. The whole number only from getBillingDetail. */
function _cgLast4(v) { var d = String(v == null ? '' : v).replace(/\s+/g, ''); return d.length > 4 ? d.slice(-4) : ''; }
function _cgMaskAcct(v) {
  var d = String(v == null ? '' : v).replace(/\s+/g, '');
  if (!d) return '';
  return d.length > 4 ? '\u2022\u2022\u2022\u2022 ' + d.slice(-4) : '\u2022\u2022\u2022\u2022';
}
function _billingRowToObj(row, rowIndex, whole) {
  var adminApproval = String(row[21] || '').trim() || 'Pending';
  var mgmtApproval  = String(row[22] || '').trim() || 'Pending';
  var billingStatus = String(row.length > 24 ? row[24] || '' : '').trim() || 'Unpaid';
  return {
    rowIndex:        rowIndex,
    requestDate:     row[0] ? (function(){ try { return Utilities.formatDate(new Date(row[0]), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e){ return String(row[0]); } })() : '',
    prNumber:        String(row[1]  || '').trim(),
    requestedBy:     String(row[2]  || '').trim(),
    department:      String(row[3]  || '').trim(),
    purpose:         String(row[4]  || '').trim(),
    priority:        String(row[5]  || '').trim(),
    payeeName:       String(row[6]  || '').trim(),
    payeeType:       String(row[7]  || '').trim(),
    bankName:        String(row[8]  || '').trim(),
    bankBranch:      String(row[9]  || '').trim(),
    accountName:     String(row[10] || '').trim(),
    accountNumber:   whole ? String(row[11] || '').trim() : _cgMaskAcct(row[11]),   // A432 — lists: the last 4
    accountLast4:    _cgLast4(row[11]),
    paymentMethod:   String(row[12] || '').trim(),
    currency:        String(row[13] || '').trim(),
    amount:          row[14] || '',
    dueDate:         row[15] ? (function(){ try { return Utilities.formatDate(new Date(row[15]), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e){ return String(row[15]); } })() : '',
    remarks:         String(row[16] || '').trim(),
    supportingDocs:  String(row[17] || '').trim(),
    submittedAt:     String(row[18] || '').trim(),
    driveLink:       String(row[19] || '').trim(),
    status:          String(row[20] || '').trim(),
    adminApproval:   adminApproval,
    mgmtApproval:    mgmtApproval,
    attachmentLinks: String(row.length > 23 ? row[23] || '' : '').trim(),
    billingStatus:   billingStatus,
    paidAt:          String(row.length > 25 ? row[25] || '' : '').trim(),
    paidBy:          String(row.length > 26 ? row[26] || '' : '').trim(),
    paymentSlipLink: String(row.length > 27 ? row[27] || '' : '').trim(),
    cashVoucherLink: String(row.length > 28 ? row[28] || '' : '').trim(),
    cvNumber:        String(row.length > 29 ? row[29] || '' : '').trim()
  };
}

function handleGetBillingRecords(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][1] && !data[i][6]) continue;
      var mgmtApproval = String(data[i].length > 22 ? data[i][22] || '' : '').trim();
      if (mgmtApproval !== 'Approved') continue;
      results.push(_billingRowToObj(data[i], i + 1));
    }
    // newest first
    results.reverse();
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleMarkBillPaid(params) { return _withLock(function () { return _markBillPaidLocked(params); }); }   // A325
function _markBillPaidLocked(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    var bankAccountCode = String((params && params.bankAccountCode) || '').trim();
    if (!bankAccountCode) return { success: false, message: 'Bank account required.' };

    var now = new Date().toISOString();
    var paidBy = params.paidBy || '';
    var paymentSlipLink = params.paymentSlipLink || '';
    // A321 — the books need the bank's date and, for a foreign request, the pesos the bank took
    var valueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.valueDate || '')) ? String(params.valueDate) : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');   // A325 — Manila, not UTC
    var amountPHP = parseFloat(params.amountPHP) || 0;

    // Ensure columns 31 (Bank Account Code) and 32 (Bank Tx ID) exist
    if (sheet.getLastColumn() < 31 || !String(sheet.getRange(1, 31).getValue()).trim()) {
      sheet.getRange(1, 31).setValue('Bank Account Code').setFontWeight('bold');
    }
    if (sheet.getLastColumn() < 32 || !String(sheet.getRange(1, 32).getValue()).trim()) {
      sheet.getRange(1, 32).setValue('Bank Tx ID').setFontWeight('bold');
    }

    // Read amount/currency/payee/PR# from the row for the bank transaction
    var rowVals = sheet.getRange(rowIndex, 1, 1, 32).getValues()[0];
    var prNumber = String(rowVals[1] || '');
    var payee    = String(rowVals[6] || '');
    var currency = String(rowVals[13] || 'PHP');
    var amount   = parseFloat(rowVals[14]) || 0;
    var existingTxId = String(rowVals[31] || '');

    if (existingTxId) {
      return { success: false, message: 'PR already has bank transaction ' + existingTxId + '.' };
    }
    if (amount <= 0) {
      return { success: false, message: 'PR amount is zero — refusing to post bank transaction.' };
    }
    if (String(currency).toUpperCase() !== 'PHP' && !(amountPHP > 0)) {
      return { success: false, message: 'This request is in ' + currency + ': enter the pesos the bank actually debited.' };
    }
    if (!(amountPHP > 0)) amountPHP = amount;   // a peso request: the amount IS the pesos
    for (var hc = 33; hc <= 34; hc++) {
      if (sheet.getLastColumn() < hc || !String(sheet.getRange(1, hc).getValue()).trim()) sheet.getRange(1, hc).setValue(hc === 33 ? 'Value Date' : 'Amount PHP').setFontWeight('bold');
    }

    var bankTxId = _appendBankTransaction({
      accountCode: bankAccountCode,
      type: 'Payment Request Paid',
      direction: -1,
      amount: amountPHP,                       // A321 — the peso account is debited in pesos
      currency: 'PHP',
      description: 'PR ' + prNumber + ' — ' + payee,
      refType: 'PaymentRequest',
      refId: prNumber || ('row:' + rowIndex),
      createdBy: paidBy,
      date: now
    });

    sheet.getRange(rowIndex, 21).setValue('Paid');   // workflow Status
    sheet.getRange(rowIndex, 25).setValue('Paid');   // Billing Status
    sheet.getRange(rowIndex, 26).setValue(now);
    sheet.getRange(rowIndex, 27).setValue(paidBy);
    if (paymentSlipLink) sheet.getRange(rowIndex, 28).setValue(paymentSlipLink);
    sheet.getRange(rowIndex, 31).setValue(bankAccountCode);
    sheet.getRange(rowIndex, 32).setValue(bankTxId);
    sheet.getRange(rowIndex, 33, 1, 2).setValues([[valueDate, amountPHP]]);   // A321

    return { success: true, message: 'Marked as paid.', bankTxId: bankTxId };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleSaveCashVoucher(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    if (params.cashVoucherLink) sheet.getRange(rowIndex, 29).setValue(params.cashVoucherLink);
    if (params.cvNumber)        sheet.getRange(rowIndex, 30).setValue(params.cvNumber);
    return { success: true, message: 'Cash voucher saved.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetBillingDetail(params) {
  try {
    var sheet = _paymentRequestsSheet();
    var prNumber = (params.prNumber || '').trim();
    if (!prNumber) return { success: false, message: 'prNumber required.' };
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][1] || '').trim() === prNumber) {
        return { success: true, data: _billingRowToObj(data[i], i + 1, true) };   // A432 — one record: the whole number
      }
    }
    return { success: false, message: 'Record not found.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════
// INVENTORY
// ═══════════════════════════════════════════════════

function _getInventorySheet() {
  var sheetId = INVENTORY_SHEET_ID_FOR_VIEWER;
  if (!sheetId) throw new Error('INVENTORY_SHEET_ID_FOR_VIEWER is not configured in Code.gs');
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName('Inventory');
  if (!sheet) {
    sheet = ss.insertSheet('Inventory');
    sheet.appendRow(['Model No.', 'Item Description', 'Current Qty', 'Last Updated']);
    sheet.getRange(1, 1, 1, 4).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function handleGetInventory(params) {
  try {
    var sheet = _getInventorySheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      results.push({
        modelNo: String(data[i][0] || '').trim(),
        description: String(data[i][1] || '').trim(),
        qty: parseInt(data[i][2]) || 0,
        lastUpdated: data[i][3] ? Utilities.formatDate(new Date(data[i][3]), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') : '',
        rowIndex: i + 1
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddInventoryItem(params) {
  try {
    if (!params.modelNo || !params.description) throw new Error('Model No. and Description are required.');
    var sheet = _getInventorySheet();
    var qty = parseInt(params.qty) || 0;
    sheet.appendRow([params.modelNo.trim(), params.description.trim(), qty, new Date()]);
    _logActivity(_resolveActor(params), 'added', 'inventory', params.modelNo,
      params.modelNo + ' — ' + params.description + ' (qty ' + qty + ')', qty);
    return { success: true, message: 'Item added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateInventoryItem(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) throw new Error('Invalid row.');
    var sheet = _getInventorySheet();
    var modelNo = params.modelNo ? String(params.modelNo).trim() : '';
    var description = params.description ? String(params.description).trim() : '';
    if (!modelNo || !description) throw new Error('Model No and Description are required.');
    var qty = parseInt(params.qty) || 0;
    sheet.getRange(row, 1).setValue(modelNo);
    sheet.getRange(row, 2).setValue(description);
    sheet.getRange(row, 3).setValue(qty);
    sheet.getRange(row, 4).setValue(new Date());
    _logActivity(_resolveActor(params), 'updated', 'inventory', modelNo,
      modelNo + ' — ' + description + ' (qty ' + qty + ')', qty);
    return { success: true, message: 'Item updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteInventoryItem(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) throw new Error('Invalid row.');
    var sheet = _getInventorySheet();
    var modelNo = '';
    try { modelNo = String(sheet.getRange(row, 1).getValue() || ''); } catch (_) {}
    sheet.deleteRow(row);
    _logActivity(_resolveActor(params), 'deleted', 'inventory', modelNo, modelNo + ' deleted', 0);
    return { success: true, message: 'Item deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════
// USER MANAGEMENT
// ═══════════════════════════════════════════════════

function handleGetUsers(params) {
  try {
    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      results.push({
        rowIndex: i + 1,
        username: String(data[i][0]).trim(),
        fullName: String(data[i][3]).trim(),
        role: String(data[i][2]).trim().toLowerCase(),
        trainingMode: (data[i][12] === true || String(data[i][12]).trim().toLowerCase() === 'true' || String(data[i][12]).trim() === '1')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddUser(params) {
  try {
    var username = (params.username || '').trim();
    var password = params.password || '';
    var fullName = (params.fullName || '').trim();
    var role = (params.role || 'sales').trim().toLowerCase();

    if (!username || !password || !fullName) {
      return { success: false, message: 'Username, password, and full name are required.' };
    }
    if (password.length < 6) {
      return { success: false, message: 'Password must be at least 6 characters.' };
    }

    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var data = sheet.getDataRange().getValues();

    // Check for duplicate username
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim().toLowerCase() === username.toLowerCase()) {
        return { success: false, message: 'Username already exists.' };
      }
    }

    var trainingMode = (params.trainingMode === true || String(params.trainingMode).toLowerCase() === 'true');
    sheet.appendRow([username, '', role, fullName, '', '', '', '', '', '', '', '', trainingMode ? 'TRUE' : 'FALSE']);
    _pwStore_(sheet, sheet.getLastRow(), password);   // AS-1 — hashed and salted, never Base64

    return { success: true, message: 'User "' + username + '" added successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateUser(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var fullName = (params.fullName || '').trim();
    var role = (params.role || '').trim().toLowerCase();
    var password = params.password || '';

    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var bad = _userRowMismatch(sheet, rowIndex, params.username);   // A325
    if (bad) return { success: false, message: bad };
    var who = String(sheet.getRange(rowIndex, 1).getValue() || '').trim();
    var oldRole = String(sheet.getRange(rowIndex, 3).getValue() || '').trim().toLowerCase();

    if (fullName) sheet.getRange(rowIndex, 4).setValue(fullName);
    if (role) sheet.getRange(rowIndex, 3).setValue(role);
    if (password && password.length >= 6) _pwStore_(sheet, rowIndex, password);   // AS-1
    if ((role && role !== oldRole) || (password && password.length >= 6)) _invalidateUserSessions(who);   // A325
    if (typeof params.trainingMode !== 'undefined') {
      var tm = (params.trainingMode === true || String(params.trainingMode).toLowerCase() === 'true');
      sheet.getRange(rowIndex, 13).setValue(tm ? 'TRUE' : 'FALSE');
    }

    return { success: true, message: 'User updated successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteUser(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var bad = _userRowMismatch(sheet, rowIndex, params.username);   // A325
    if (bad) return { success: false, message: bad };
    var role = String(sheet.getRange(rowIndex, 3).getValue()).trim().toLowerCase();
    if (role === 'admin') return { success: false, message: 'Cannot delete admin users.' };
    var who = String(sheet.getRange(rowIndex, 1).getValue() || '').trim();

    sheet.deleteRow(rowIndex);
    _invalidateUserSessions(who);   // A325
    return { success: true, message: 'User deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleResetUserPassword(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var bad = _userRowMismatch(sheet, rowIndex, params.username);   // A325
    if (bad) return { success: false, message: bad };
    // AS-1 — the old alphabet was an empty string, so every reset produced an empty password.
    var tempPassword = _pwRandom_(12);
    _pwStore_(sheet, rowIndex, tempPassword);
    _invalidateUserSessions(sheet.getRange(rowIndex, 1).getValue());   // A325

    return { success: true, message: 'Password reset successfully.', tempPassword: tempPassword };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteOrder ─────────────────────────
function handleDeleteOrder(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    var sheet = _ordersSheet();
    if (rowIndex > sheet.getLastRow()) return { success: false, message: 'Row does not exist.' };
    var stale = _staleRow(sheet, rowIndex, [2], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var orderNo = ''; var client = ''; var amt = 0;
    try {
      var r = sheet.getRange(rowIndex, 1, 1, 7).getValues()[0];
      orderNo = String(r[1] || ''); client = String(r[3] || ''); amt = parseFloat(r[6]) || 0;
    } catch (_) {}
    sheet.deleteRow(rowIndex);
    _logActivity(_resolveActor(params), 'deleted', 'order', orderNo, 'Order ' + orderNo + ' — ' + client, amt);
    return { success: true, message: 'Order deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteExpense ───────────────────────
function handleDeleteExpense(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    var sheet = _expensesSheet();
    if (rowIndex > sheet.getLastRow()) return { success: false, message: 'Row does not exist.' };
    var stale = _staleRow(sheet, rowIndex, [2, 5], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var cat = ''; var amt = 0; var desc = '';
    try {
      var r = sheet.getRange(rowIndex, 1, 1, 12).getValues()[0];
      cat = String(r[1] || ''); desc = String(r[4] || ''); amt = parseFloat(r[10]) || 0;
    } catch (_) {}
    sheet.deleteRow(rowIndex);
    _logActivity(_resolveActor(params), 'deleted', 'expense', '', (cat || 'Expense') + ' — ' + desc, amt);
    return { success: true, message: 'Expense deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateExpense(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    var sheet = _expensesSheet();
    if (rowIndex > sheet.getLastRow()) return { success: false, message: 'Row does not exist.' };
    var stale = _staleRow(sheet, rowIndex, [2, 5], params.expectKey); if (stale) return { success: false, message: stale };   // A325

    var toll = parseFloat(params.toll) || 0;
    var fuel = parseFloat(params.fuel) || 0;
    var meals = parseFloat(params.meals) || 0;
    var loadBalance = parseFloat(params.loadBalance) || 0;
    var otherAmount = parseFloat(params.otherAmount) || 0;
    var total = toll + fuel + meals + loadBalance + otherAmount;

    sheet.getRange(rowIndex, 1, 1, 12).setValues([[
      params.date || formatDate(new Date()),
      params.category || 'Miscellaneous',
      params.orderRef || '',
      params.client || '',
      params.description || '',
      toll, fuel, meals, loadBalance, otherAmount, total,
      params.notes || ''
    ]]);

    _logActivity(_resolveActor(params), 'updated', 'expense',
      params.orderRef || '',
      (params.category || 'Misc') + ' — ' + (params.description || params.client || ''),
      total);

    return { success: true, message: 'Expense updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateSupplierQuotation ─────────────
function handleUpdateSupplierQuotation(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };

    var sheet = _supplierQuotationsSheet();
    var qty = parseInt(params.qty) || 0;
    var pricePerUnit = parseFloat(params.pricePerUnit) || 0;
    var totalAmount = parseFloat(params.totalAmount) || (qty * pricePerUnit);

    sheet.getRange(rowIndex, 1, 1, 17).setValues([[
      params.date || formatDate(new Date()),
      params.supplierCompany || '',
      params.contactPerson || '',
      params.contactNumber || '',
      params.email || '',
      params.referenceNo || '',
      params.itemDescription || '',
      qty,
      pricePerUnit,
      totalAmount,
      params.currency || 'PHP',
      params.remarks || '',
      params.submittedBy || '',
      params.prNumber || '',
      params.prItemDescription || '',
      params.prAgentName || '',
      params.driveFolderLink || ''
    ]]);

    return { success: true, message: 'Supplier quotation updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteSupplierQuotation ──────────────
function handleDeleteSupplierQuotation(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row.' };
    var sheet = _supplierQuotationsSheet();
    sheet.deleteRow(rowIndex);
    return { success: true, message: 'Supplier quotation deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
// PO RECORDS (Admin-generated POs awaiting management approval)
// Sheet: PO No | Date | Vendor Name | Vendor Email | Total Amount |
//   Currency | Reference No | Items Summary | Status |
//   Mgmt Approval | Mgmt Notes | Created By | Sent At
// ═══════════════════════════════════════════════════════════════

function _poRecordsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'PO Records', [
    'PO No', 'Date', 'Vendor Name', 'Vendor Email', 'Total Amount',
    'Currency', 'Reference No', 'Items Summary',
    'Status', 'Mgmt Approval', 'Mgmt Notes', 'Created By', 'Sent At',
    'Drive Link', 'Admin Approval', 'Overall Status'
  ]);
}

// ─── RECOVERY: backfill a PO row from an orphan PDF in Drive ───
// Use when a PDF made it to the Purchase Orders folder but the corresponding
// PO Records row was never appended (e.g. async savePORecord network failure).
// Run this manually from the Apps Script editor.
function recoverOrphanPOFromDrive(opts) {
  opts = opts || {};
  var fileName   = String(opts.fileName   || '').trim();
  var poNo       = String(opts.poNo       || '').trim();
  var vendorName = String(opts.vendorName || '').trim();
  if (!fileName || !poNo || !vendorName) {
    return { success: false, message: 'fileName, poNo and vendorName are required.' };
  }

  // Locate the PDF — PO PDFs live in subfolders (Pending / Approved / Rejected)
  // of the PO root folder. Search the root and every subfolder.
  var rootFolder;
  try {
    rootFolder = _getOrCreatePOFolder();
  } catch (e) {
    return { success: false, message: 'Could not open PO root folder: ' + e.message };
  }
  var foundFile = null;
  var foundLocation = '';
  // Recursive search — PDF may be nested several levels deep
  // (e.g. PO root / Pending / Pending / file.pdf)
  function _searchFolder(folder, pathPrefix, depth) {
    if (foundFile || depth > 6) return;
    var hits = folder.getFilesByName(fileName);
    if (hits.hasNext()) {
      foundFile = hits.next();
      foundLocation = pathPrefix;
      return;
    }
    var subs = folder.getFolders();
    while (subs.hasNext() && !foundFile) {
      var sub = subs.next();
      _searchFolder(sub, pathPrefix + '/' + sub.getName(), depth + 1);
    }
  }
  _searchFolder(rootFolder, rootFolder.getName(), 0);
  if (!foundFile) return { success: false, message: 'PDF "' + fileName + '" not found in PO root folder or any subfolder.' };
  var driveLink = 'https://drive.google.com/file/d/' + foundFile.getId() + '/view';
  var fileDate  = Utilities.formatDate(foundFile.getDateCreated(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  Logger.log('recoverOrphanPOFromDrive: located "' + fileName + '" in ' + foundLocation);

  // Try to extract Total Amount from the PDF via OCR (Drive advanced service).
  var extractedAmount = 0;
  var extractedItems  = '';
  try {
    var parsed = _extractPOAmountFromPDF(foundFile.getId());
    if (parsed && parsed.amount > 0) {
      extractedAmount = parsed.amount;
      Logger.log('recoverOrphanPOFromDrive: extracted amount ' + extractedAmount + ' from PDF');
    }
    if (parsed && parsed.itemsSummary) extractedItems = parsed.itemsSummary;
  } catch (ocrErr) {
    Logger.log('recoverOrphanPOFromDrive: OCR failed — ' + ocrErr.message + ' (enable Drive API advanced service if needed)');
  }

  var sheet = _poRecordsSheet();
  var data  = sheet.getDataRange().getValues();
  // If row exists, update missing fields in-place instead of refusing.
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === poNo) {
      var rowIdx = i + 1;
      var existingAmt = parseFloat(data[i][4]) || 0;
      var existingItems = String(data[i][7] || '').trim();
      var updates = [];
      if (existingAmt <= 0 && (opts.totalAmount || extractedAmount)) {
        var amtToSet = parseFloat(opts.totalAmount) || extractedAmount;
        sheet.getRange(rowIdx, 5).setValue(amtToSet);
        updates.push('amount=' + amtToSet);
      }
      if ((!existingItems || /Recovered from Drive PDF/i.test(existingItems)) && (opts.itemsSummary || extractedItems)) {
        var itemsToSet = opts.itemsSummary || extractedItems;
        sheet.getRange(rowIdx, 8).setValue(itemsToSet);
        updates.push('itemsSummary');
      }
      return {
        success: true,
        message: updates.length
          ? 'Row for PO ' + poNo + ' updated: ' + updates.join(', ')
          : 'A row for PO No "' + poNo + '" already exists at sheet row ' + rowIdx + ' (no missing fields to fill).'
      };
    }
  }

  return handleSavePORecord({
    poNo:         poNo,
    date:         opts.date         || fileDate,
    vendorName:   vendorName,
    vendorEmail:  opts.vendorEmail  || '',
    totalAmount:  opts.totalAmount  || extractedAmount || 0,
    currency:     opts.currency     || 'PHP',
    referenceNo:  opts.referenceNo  || '',
    itemsSummary: opts.itemsSummary || extractedItems || '(Recovered from Drive PDF — please update amount/items)',
    createdBy:    opts.createdBy    || 'recovery',
    driveLink:    driveLink,
    creatorRole:  opts.creatorRole  || ''
  });
}

// Convert a PDF in Drive to a Google Doc (with OCR), then parse out the
// Total Amount and a short items summary. Requires the Drive advanced
// service (Services > + > Drive) to be enabled in the Apps Script project.
function _extractPOAmountFromPDF(fileId) {
  if (typeof Drive === 'undefined' || !Drive.Files || !Drive.Files.copy) {
    throw new Error('Drive advanced service not enabled.');
  }
  var copy = Drive.Files.copy(
    { title: '__po_ocr_' + fileId, mimeType: 'application/vnd.google-apps.document' },
    fileId,
    { ocr: true, ocrLanguage: 'en' }
  );
  var docId = copy.id;
  var text  = '';
  try {
    text = DocumentApp.openById(docId).getBody().getText() || '';
  } finally {
    try { DriveApp.getFileById(docId).setTrashed(true); } catch (e) {}
  }
  if (!text) return null;

  // Find a "Total" line (Total, Grand Total, Total Amount, TOTAL PHP, etc.)
  // Grab the largest currency-like number on or near that line.
  var amount = 0;
  var lines = text.split(/\r?\n/);
  var moneyRe = /(?:PHP|USD|₱|\$)?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})/g;
  for (var i = 0; i < lines.length; i++) {
    if (/\b(grand\s+total|total\s+amount|total\s+due|total)\b/i.test(lines[i])) {
      var scanLines = [lines[i], lines[i+1] || '', lines[i+2] || ''];
      for (var k = 0; k < scanLines.length; k++) {
        var m, best = 0;
        moneyRe.lastIndex = 0;
        while ((m = moneyRe.exec(scanLines[k])) !== null) {
          var v = parseFloat(m[1].replace(/,/g, ''));
          if (isFinite(v) && v > best) best = v;
        }
        if (best > amount) amount = best;
      }
    }
  }

  // Items summary: first 3 non-empty lines after an "Item" / "Description" header
  var itemsSummary = '';
  for (var j = 0; j < lines.length; j++) {
    if (/\b(description|item\s*description|particulars)\b/i.test(lines[j])) {
      var picked = [];
      for (var n = j + 1; n < lines.length && picked.length < 3; n++) {
        var ln = lines[n].trim();
        if (ln && !/^\s*(qty|unit|amount|total|subtotal)/i.test(ln)) picked.push(ln);
      }
      if (picked.length) itemsSummary = picked.join(' | ');
      break;
    }
  }

  return { amount: amount, itemsSummary: itemsSummary };
}

// One-shot recovery for the KorWeld PO that was missing from PO Approval.
// Run this once from the Apps Script editor (Run menu > recoverKorWeldPO).
// After it succeeds, open the PO Records sheet and update Total Amount,
// Vendor Email, and Items Summary with the correct values from the PDF.
function recoverKorWeldPO(amountOverride) {
  var opts = {
    fileName:   'Purchase_Order_KorWeld_Inc_Manila_2026-26_KORWELD.pdf',
    poNo:       '2026-26 KORWELD',
    vendorName: 'KorWeld Inc Manila',
    currency:   'PHP'
  };
  if (amountOverride && parseFloat(amountOverride) > 0) {
    opts.totalAmount = parseFloat(amountOverride);
  }
  var res = recoverOrphanPOFromDrive(opts);
  Logger.log(JSON.stringify(res));
  return res;
}

// ─── ACTION: savePORecord ────────────────────────────────────
function handleSavePORecord(params) {
  try {
    var poNo        = params.poNo        || '';
    var date        = params.date        || formatDate(new Date());
    var vendorName  = params.vendorName  || '';
    var vendorEmail = params.vendorEmail || '';
    var totalAmount = parseFloat(params.totalAmount) || 0;
    var currency    = params.currency    || 'PHP';
    var referenceNo = params.referenceNo || '';
    var itemsSummary = params.itemsSummary || '';
    var createdBy   = params.createdBy   || '';
    var driveLink   = params.driveLink   || '';
    var creatorRole = _callerRole(params.creatorRole);   // A325

    if (!poNo)       return { success: false, message: 'PO No is required.' };
    if (!vendorName) return { success: false, message: 'Vendor Name is required.' };

    var sheet = _poRecordsSheet();

    // Check for duplicate PO No
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === poNo) {
        return { success: false, message: 'PO No ' + poNo + ' already exists.' };
      }
    }

    var adminApproval = (creatorRole === 'admin') ? 'Approved' : 'Pending';
    var overallStatus = (creatorRole === 'admin') ? 'Partially Approved' : 'Pending Approval';

    sheet.appendRow([
      poNo, date, vendorName, vendorEmail, totalAmount,
      currency, referenceNo, itemsSummary,
      'Pending', 'Pending', '', createdBy, '',
      driveLink, adminApproval, overallStatus
    ]);

    // Auto-create a shipment tracking record linked to this PO
    _autoCreateShipment(poNo, date, vendorName, referenceNo, itemsSummary);

    return { success: true, message: 'PO record saved.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getPORecords ────────────────────────────────────
function handleGetPORecords(params) {
  try {
    var sheet = _poRecordsSheet();
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { success: true, data: [] };

    var statusFilter = params.status || '';
    var search = (params.search || '').toLowerCase();

    var rows = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      var poNo = String(row[0]);
      if (!poNo) continue;
      var rec = {
        poNo:        poNo,
        date:        (row[1] instanceof Date) ? formatDate(row[1]) : String(row[1] || ''),
        vendorName:  row[2],
        vendorEmail: row[3],
        totalAmount: row[4],
        currency:    row[5],
        referenceNo: row[6],
        itemsSummary: row[7],
        status:      row[8],
        mgmtApproval: row[9],
        mgmtNotes:   row[10],
        createdBy:   row[11],
        sentAt:      (row[12] instanceof Date) ? formatDateTime(row[12]) : String(row[12] || ''),
        driveLink:      String(row[13] || ''),
        adminApproval:  String(row[14] || '').trim() || 'Pending',
        overallStatus:  String(row[15] || '').trim() || 'Pending Approval',
        rowIndex:    i + 1
      };
      if (statusFilter && rec.status !== statusFilter) continue;
      if (search) {
        var haystack = (rec.poNo + rec.vendorName + rec.referenceNo).toLowerCase();
        if (haystack.indexOf(search) < 0) continue;
      }
      rows.push(rec);
    }

    return { success: true, data: rows };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: approvePO ───────────────────────────────────────
// params: poNo, approverRole ('admin'|'management'), decision ('Approved'|'Rejected'), notes
// Backward compat: if params.approval is set and no approverRole, treat as management
function handleApprovePO(params) {
  try {
    var poNo = params.poNo || '';
    var role = _callerRole(params.approverRole);   // A325 — the signed-in role, never a default
    var decision = params.decision || params.approval || '';
    var notes = params.notes || '';

    if (!poNo)     return { success: false, message: 'Missing PO No.' };
    if (!decision) return { success: false, message: 'Missing approval decision.' };
    if (!role) return { success: false, message: 'Who is approving is not known.' };

    var sheet = _poRecordsSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) !== poNo) continue;
      var row = i + 1;

      if (role === 'admin') {
        // Admin Approval → col 15 (O)
        sheet.getRange(row, 15).setValue(decision);
      } else {
        // Management Approval → col 10 (J), Notes → col 11 (K)
        sheet.getRange(row, 10).setValue(decision);
        sheet.getRange(row, 11).setValue(notes);
      }

      // Re-read the row to compute overall
      var updated = sheet.getRange(row, 1, 1, 16).getValues()[0];
      var adminVal = String(updated[14] || '').trim() || 'Pending';
      var mgmtVal  = String(updated[9] || '').trim() || 'Pending';

      var overall;
      if (adminVal === 'Rejected' || mgmtVal === 'Rejected') {
        overall = 'Rejected';
      } else if (adminVal === 'Approved' && mgmtVal === 'Approved') {
        overall = 'Approved';
      } else if (adminVal === 'Approved' || mgmtVal === 'Approved') {
        overall = 'Partially Approved';
      } else {
        overall = 'Pending Approval';
      }

      // Write Overall Status to col 16 (P) and sync Status col 9 (I)
      sheet.getRange(row, 16).setValue(overall);
      sheet.getRange(row, 9).setValue(overall);

      // Notify PO creator
      var creatorName = String(updated[11] || '').trim();
      if (creatorName && (overall === 'Approved' || overall === 'Rejected')) {
        _addNotification(creatorName, 'po_' + overall.toLowerCase(),
          'PO ' + overall, 'Your PO ' + poNo + ' has been ' + overall.toLowerCase() + '.', '');
      }

      // When fully approved, move PDF from Pending to creator folder
      if (overall === 'Approved') {
        var driveLink   = String(updated[13] || '');
        var creatorName = String(updated[11] || '');
        if (driveLink) {
          try { _movePOToApproved(driveLink, creatorName); } catch (e) {
            Logger.log('PO Drive move error: ' + e.message);
          }
        }
      }

      return { success: true, message: 'PO ' + poNo + ' — ' + decision + '.', overallStatus: overall };
    }
    return { success: false, message: 'PO not found.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: sendPOEmail ─────────────────────────────────────
// params: poNo, to, subject, body
function handleSendPOEmail(params) {
  try {
    var poNo    = params.poNo    || '';
    var to      = params.to      || '';
    var subject = params.subject || '';
    var body    = params.body    || '';
    if (!to)      return { success: false, message: 'Recipient email is required.' };
    if (!subject) return { success: false, message: 'Subject is required.' };
    if (!body)    return { success: false, message: 'Message body is required.' };

    GmailApp.sendEmail(to, subject, body);

    // Mark as Sent in sheet
    if (poNo) {
      var sheet = _poRecordsSheet();
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]) === poNo) {
          sheet.getRange(i + 1, 9).setValue('Sent to Supplier');  // Status
          sheet.getRange(i + 1, 13).setValue(formatDateTime(new Date())); // Sent At
          sheet.getRange(i + 1, 16).setValue('Sent to Supplier'); // Overall Status
          break;
        }
      }
    }

    return { success: true, message: 'Email sent to ' + to };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: sendAdminEmail ──────────────────────────────────
// params: ref, type ('followup' | 'inquiry'), to, subject, body
function handleSendAdminEmail(params) {
  try {
    var to      = params.to      || '';
    var subject = params.subject || '';
    var body    = params.body    || '';
    if (!to)      return { success: false, message: 'Recipient email is required.' };
    if (!subject) return { success: false, message: 'Subject is required.' };
    if (!body)    return { success: false, message: 'Message body is required.' };
    GmailApp.sendEmail(to, subject, body);
    return { success: true, message: 'Email sent to ' + to };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: sendAcctEmail ───────────────────────────────────
// params: ref, type ('followup' | 'collection'), to, subject, body
function handleSendAcctEmail(params) {
  try {
    var to      = params.to      || '';
    var subject = params.subject || '';
    var body    = params.body    || '';
    if (!to)      return { success: false, message: 'Recipient email is required.' };
    if (!subject) return { success: false, message: 'Subject is required.' };
    if (!body)    return { success: false, message: 'Message body is required.' };
    GmailApp.sendEmail(to, subject, body);
    return { success: true, message: 'Email sent to ' + to };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getPOStats ──────────────────────────────────────
function handleGetPOStats() {
  try {
    var sheet = _poRecordsSheet();
    var data = sheet.getDataRange().getValues();
    var pending = 0, partial = 0, approved = 0, sent = 0, rejected = 0;
    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][8]);
      if (status === 'Pending Approval' || status === 'Pending') pending++;
      else if (status === 'Partially Approved') partial++;
      else if (status === 'Approved')    approved++;
      else if (status === 'Sent to Supplier') sent++;
      else if (status === 'Rejected')    rejected++;
    }
    return { success: true, pending: pending, partial: partial, approved: approved, sent: sent, rejected: rejected };
  } catch (err) {
    return { success: false, message: err.message };
  }
}
// Sheet: SO No | Date | Customer ID | Customer Name |
//   Product Code | Product Description | Quantity | Unit Price | Amount |
//   Total Amount | Sales | VAT | Total Amount (w/ VAT) | Status | Invoice No
// ═══════════════════════════════════════════════════════════════

function _salesOrdersSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Sales Orders', [
    'SO No', 'Date', 'Customer ID', 'Customer Name',
    'Product Code', 'Product Description', 'Quantity', 'Unit Price', 'Amount',
    'Total Amount', 'Sales', 'VAT', 'Total Amount (w/ VAT)',
    'Status', 'Invoice No', 'Drive Folder Link', 'VAT Type'
  ]);
}

function _nextSONumber() {
  return _withLock(function () {   // A325 — re-entrant: createSalesOrder holds it through the append
    var sheet = _salesOrdersSheet();
    var now = new Date();
    var mm = ('0' + (now.getMonth() + 1)).slice(-2);
    var yyyy = now.getFullYear();
    var prefix = 'SO-' + yyyy + mm + '-';
    var data = sheet.getDataRange().getValues();
    var max = 0;
    for (var i = 1; i < data.length; i++) {
      var soNo = String(data[i][0]);
      if (soNo.indexOf(prefix) === 0) {
        var seq = parseInt(soNo.replace(prefix, '')) || 0;
        if (seq > max) max = seq;
      }
    }
    return prefix + ('00' + (max + 1)).slice(-3);
  });
}

// ─── ACTION: getSalesOrders ──────────────────────────────────
function handleGetSalesOrders(params) {
  try {
    var sheet = _salesOrdersSheet();
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { success: true, data: [] };

    var soMap = {};
    var soOrder = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      var soNo = String(row[0]);
      if (!soNo) continue;
      if (!soMap[soNo]) {
        soMap[soNo] = {
          soNo: soNo,
          date: (row[1] instanceof Date) ? formatDate(row[1]) : String(row[1] || ''),
          customerId: row[2],
          customerName: row[3],
          totalAmount: row[9],
          sales: row[10],
          vat: row[11],
          grandTotal: row[12],
          status: row[13],
          invoiceNo: row[14],
          driveFolderLink: String(row[15] || ''),
          vatType: String(row[16] || 'VAT Exclusive'),
          items: []
        };
        soOrder.push(soNo);
      }
      soMap[soNo].items.push({
        productCode: row[4],
        productDescription: row[5],
        qty: row[6],
        unitPrice: row[7],
        amount: row[8],
        rowIndex: i + 1
      });
    }

    var statusFilter = params.status || '';
    var search = (params.search || '').toLowerCase();
    var result = soOrder.map(function(k) { return soMap[k]; });
    if (statusFilter) result = result.filter(function(s) { return s.status === statusFilter; });
    if (search) result = result.filter(function(s) {
      return s.soNo.toLowerCase().indexOf(search) >= 0 ||
             s.customerName.toLowerCase().indexOf(search) >= 0 ||
             String(s.invoiceNo || '').toLowerCase().indexOf(search) >= 0;
    });

    return { success: true, data: result };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: createSalesOrder ────────────────────────────────
function handleCreateSalesOrder(params) { return _withLock(function () { return _createSalesOrderLocked(params); }); }   // A325
function _createSalesOrderLocked(params) {
  try {
    var sheet = _salesOrdersSheet();
    if (params.soNo) {                       // A325 — a typed SO number must be new (items of two orders merged)
      var _ex = sheet.getDataRange().getValues();
      for (var _i = 1; _i < _ex.length; _i++) if (String(_ex[_i][0]).trim() === String(params.soNo).trim()) return { success: false, message: 'Sales order ' + params.soNo + ' already exists.' };
    }
    var soNo = params.soNo || _nextSONumber();
    var date = params.date || formatDate(new Date());
    var customerId = params.customerId || '';
    var customerName = params.customerName || '';
    var status = params.status || 'Pending';
    var invoiceNo = params.invoiceNo || '';
    var vatType = params.vatType || 'VAT Exclusive';
    var items = JSON.parse(params.items || '[]');
    if (!items.length) return { success: false, message: 'At least one item is required.' };

    var totalAmount = 0;
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var qty = parseFloat(item.qty) || 0;
      var unitPrice = parseFloat(item.unitPrice) || 0;
      var amount = qty * unitPrice;
      totalAmount += amount;
      rows.push([
        soNo, date, customerId, customerName,
        item.productCode || '', item.productDescription || '',
        qty, unitPrice, amount,
        0, 0, 0, 0, // totals filled below
        status, invoiceNo, '', vatType
      ]);
    }

    var sales, vat, grandTotal;
    if (vatType === 'VAT Inclusive') {
      grandTotal = totalAmount;
      vat        = totalAmount * (12 / 112);
      sales      = totalAmount - vat;
    } else if (vatType === 'Zero Rated' || vatType === 'VAT Exempt') {
      sales      = totalAmount;
      vat        = 0;
      grandTotal = totalAmount;
    } else {
      sales      = totalAmount;
      vat        = totalAmount * 0.12;
      grandTotal = totalAmount + vat;
    }

    for (var j = 0; j < rows.length; j++) {
      rows[j][9]  = totalAmount;
      rows[j][10] = sales;
      rows[j][11] = vat;
      rows[j][12] = grandTotal;
      sheet.appendRow(rows[j]);
      _writeCreatedBy(sheet, params.createdBy);
    }

    _logActivity(_resolveActor(params), 'added', 'sales_order', soNo,
      'SO ' + soNo + ' — ' + (params.customerName || ''), grandTotal);

    return { success: true, message: 'Sales Order ' + soNo + ' created.', soNo: soNo };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── AUTO-CREATE Shipment when PO is created ─────────────────
function _autoCreateShipment(poNo, date, principal, clientsPO, item) {
  try {
    var sheet = _shipmentSheet();
    var newId = 'SHM-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd') +
                '-' + String(Math.floor(Math.random() * 9000) + 1000);
    sheet.appendRow([
      newId,
      poNo,             // PO No (was SO No)
      '',               // Client (fill in manually)
      clientsPO || '',  // Clients PO = referenceNo from PO
      poNo,             // HI-ESCORP PO = the PO No itself
      principal || '',  // Principal = vendor name
      item || '',       // Item = items summary
      '',               // Mode
      '', '', '',       // Shipment Date, ETD, ETA
      '', '',           // AWB, Logistics
      '', '', '', '', '', // Freight-In, Import Duties, Brokerage, Handling, Delivery Expense
      '',               // Date Arrived
      '', '', '', '',   // Total Amount, Amount Paid, Balance, Date of Payment
      '', '',           // Payment Status, Payment Method
      '', '',           // Sales Invoice, Delivery Receipt
      'Pending', '', date
    ]);
  } catch (e) {
    // Non-critical — silently ignore
  }
}

// ─── ACTION: updateSOStatus ──────────────────────────────────
function handleUpdateSOStatus(params) {
  try {
    var sheet = _salesOrdersSheet();
    var soNo = params.soNo || '';
    var status = params.status || '';
    var invoiceNo = params.invoiceNo;
    var driveFolderLink = params.driveFolderLink || '';
    if (!soNo) return { success: false, message: 'Missing SO No.' };

    var data = sheet.getDataRange().getValues();
    var updated = 0;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === soNo) {
        if (status) sheet.getRange(i + 1, 14).setValue(status);
        if (invoiceNo !== undefined && invoiceNo !== null) sheet.getRange(i + 1, 15).setValue(invoiceNo);
        if (driveFolderLink) sheet.getRange(i + 1, 16).setValue(driveFolderLink);
        updated++;
      }
    }
    if (!updated) return { success: false, message: 'SO not found.' };
    _logActivity(_resolveActor(params), 'updated', 'sales_order', soNo,
      'SO ' + soNo + ' status → ' + status, 0);
    return { success: true, message: 'Status updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteSalesOrder ────────────────────────────────
// ─── ACTION: updateSalesOrder ────────────────────────────────
// Full replacement of all rows for a given SO No — replaces every detail
// (date, customer, vatType, status, invoice, items). Drive folder link and
// existing "Created By" are preserved when present.
function handleUpdateSalesOrder(params) {
  try {
    var sheet = _salesOrdersSheet();
    var soNo = String(params.soNo || '').trim();
    if (!soNo) return { success: false, message: 'Missing SO No.' };

    var items = JSON.parse(params.items || '[]');
    if (!items.length) return { success: false, message: 'At least one item is required.' };

    var date         = params.date         || formatDate(new Date());
    var customerId   = params.customerId   || '';
    var customerName = params.customerName || '';
    var status       = params.status       || 'Pending';
    var invoiceNo    = params.invoiceNo    || '';
    var vatType      = params.vatType      || 'VAT Exclusive';

    // Capture existing drive link + createdBy from any matching row
    var data = sheet.getDataRange().getValues();
    var existingDriveLink = '';
    var existingCreatedBy = '';
    var createdByCol = _getCreatedByColIdx(sheet); // 0-based
    var rowsToDelete = [];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === soNo) {
        if (!existingDriveLink && data[i][15]) existingDriveLink = String(data[i][15]);
        if (createdByCol >= 0 && !existingCreatedBy && data[i][createdByCol]) {
          existingCreatedBy = String(data[i][createdByCol]);
        }
        rowsToDelete.push(i + 1);
      }
    }
    if (!rowsToDelete.length) return { success: false, message: 'SO not found.' };

    // Delete bottom-up
    for (var d = rowsToDelete.length - 1; d >= 0; d--) sheet.deleteRow(rowsToDelete[d]);

    // Compute totals
    var totalAmount = 0;
    var rows = [];
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var qty = parseFloat(it.qty) || 0;
      var unitPrice = parseFloat(it.unitPrice) || 0;
      var amount = qty * unitPrice;
      totalAmount += amount;
      rows.push([
        soNo, date, customerId, customerName,
        it.productCode || '', it.productDescription || '',
        qty, unitPrice, amount,
        0, 0, 0, 0,
        status, invoiceNo, existingDriveLink, vatType
      ]);
    }

    var sales, vat, grandTotal;
    if (vatType === 'VAT Inclusive') {
      grandTotal = totalAmount;
      vat        = totalAmount * (12 / 112);
      sales      = totalAmount - vat;
    } else if (vatType === 'Zero Rated' || vatType === 'VAT Exempt') {
      sales      = totalAmount;
      vat        = 0;
      grandTotal = totalAmount;
    } else {
      sales      = totalAmount;
      vat        = totalAmount * 0.12;
      grandTotal = totalAmount + vat;
    }

    for (var r = 0; r < rows.length; r++) {
      rows[r][9]  = totalAmount;
      rows[r][10] = sales;
      rows[r][11] = vat;
      rows[r][12] = grandTotal;
      sheet.appendRow(rows[r]);
      _writeCreatedBy(sheet, existingCreatedBy); // preserve original creator
    }

    _logActivity(_resolveActor(params), 'updated', 'sales_order', soNo,
      'SO ' + soNo + ' edited — ' + (customerName || ''), grandTotal);

    return { success: true, message: 'Sales Order ' + soNo + ' updated.', soNo: soNo };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteSalesOrder(params) {
  try {
    var sheet = _salesOrdersSheet();
    var soNo = params.soNo || '';
    if (!soNo) return { success: false, message: 'Missing SO No.' };

    var data = sheet.getDataRange().getValues();
    var rowsToDelete = [];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === soNo) rowsToDelete.push(i + 1);
    }
    for (var j = rowsToDelete.length - 1; j >= 0; j--) {
      sheet.deleteRow(rowsToDelete[j]);
    }
    _logActivity(_resolveActor(params), 'deleted', 'sales_order', soNo, 'SO ' + soNo + ' deleted', 0);
    return { success: true, message: 'Sales Order deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: uploadSODocument ────────────────────────────────
// Uploads a file to Drive: Sales Order root / Customer Name / SO No /
// Also writes the folder link back to column 16 of every matching row.
function handleUploadSODocument(params) {
  try {
    var soNo         = (params.soNo || '').trim();
    var customerName = (params.customerName || '').trim();
    var fileName     = (params.fileName || 'document').trim();
    var fileData     = params.fileData || '';
    var mimeType     = params.mimeType || 'application/octet-stream';

    if (!soNo || !customerName || !fileData) {
      return { success: false, message: 'soNo, customerName and fileData are required.' };
    }

    // Sanitize folder names (Drive dislikes / \ : * ? " < > |)
    var safeName = customerName.replace(/[\/\\:*?"<>|]/g, '_');
    var safeSONo = soNo.replace(/[\/\\:*?"<>|]/g, '_');

    var folder = _getSODocFolder(safeName, safeSONo);
    var folderLink = 'https://drive.google.com/drive/folders/' + folder.getId();

    // Decode and upload
    var decoded = Utilities.base64Decode(fileData);
    var blob = Utilities.newBlob(decoded, mimeType, fileName);
    var file = folder.createFile(blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    var driveLink = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    // Persist folder link in sheet (col 16) for all rows of this SO
    var sheet = _salesOrdersSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === soNo) {
        sheet.getRange(i + 1, 16).setValue(folderLink);
      }
    }

    return { success: true, driveLink: driveLink, folderLink: folderLink };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getSODocuments ───────────────────────────────────
// Returns the Drive folder link and a list of files for a given SO.
function handleGetSODocuments(params) {
  try {
    var soNo = (params.soNo || '').trim();
    if (!soNo) return { success: false, message: 'Missing soNo.' };

    // Read the stored folder link from the sheet
    var sheet = _salesOrdersSheet();
    var data = sheet.getDataRange().getValues();
    var folderLink = '';
    var folderId = '';
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === soNo) {
        folderLink = String(data[i][15] || '');
        break;
      }
    }

    if (!folderLink) return { success: true, folderLink: '', files: [] };

    // Extract folder ID from the link
    var match = folderLink.match(/[-\w]{25,}/);
    if (match) folderId = match[0];

    var files = [];
    if (folderId) {
      try {
        var folder = DriveApp.getFolderById(folderId);
        var fileIter = folder.getFiles();
        while (fileIter.hasNext()) {
          var f = fileIter.next();
          files.push({
            name: f.getName(),
            link: 'https://drive.google.com/file/d/' + f.getId() + '/view',
            mimeType: f.getMimeType()
          });
        }
      } catch (e) { /* folder may not be accessible */ }
    }

    return { success: true, folderLink: folderLink, files: files };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getSOStats ───────────────────────────────────────
function handleGetSOStats() {
  try {
    var sheet = _salesOrdersSheet();
    var data = sheet.getDataRange().getValues();
    var pending = {}, delivered = {}, total = {};
    var totalRevenue = 0;
    for (var i = 1; i < data.length; i++) {
      var soNo = String(data[i][0]);
      var status = String(data[i][13]);
      if (!soNo) continue;
      if (!total[soNo]) {
        total[soNo] = true;
        totalRevenue += parseFloat(data[i][12]) || 0;
      }
      if (status === 'Pending') pending[soNo] = true;
      else if (status === 'Delivered') delivered[soNo] = true;
    }
    return {
      success: true,
      pending: Object.keys(pending).length,
      delivered: Object.keys(delivered).length,
      total: Object.keys(total).length,
      totalRevenue: totalRevenue
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════
// PRICING SUBMISSIONS
// ═══════════════════════════════════════════════

function _pricingSubmissionsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheetName = 'Pricing Submissions';
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['ID', 'Date', 'Submitted By', 'Principal', 'Destination', 'Items JSON', 'Status',
                     'PR Refs JSON', 'Forwarded By', 'Updated Date', 'Commission Pct', 'Margin Pct']);
    sheet.getRange(1, 1, 1, 12).setFontWeight('bold');
  }
  return sheet;
}

function _priceHistorySheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheetName = 'Price History';
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['Date', 'Client', 'Model No', 'Item Name', 'Principal', 'Destination',
                     'Unit Price (VAT-Ex)', 'Commission Pct', 'Margin Pct', 'Submission ID']);
    sheet.getRange(1, 1, 1, 10).setFontWeight('bold');
  }
  return sheet;
}

function handleGetPriceHistory(params) {
  try {
    var sheet = _priceHistorySheet();
    var data = sheet.getDataRange().getValues();
    var clientFilter = String(params.clientName || '').trim().toLowerCase();
    var records = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      if (clientFilter && String(row[1] || '').toLowerCase() !== clientFilter) continue;
      records.push({
        date:           String(row[0]),
        client:         String(row[1]),
        modelNo:        String(row[2]),
        itemName:       String(row[3]),
        principal:      String(row[4]),
        destination:    String(row[5]),
        unitPriceVatEx: parseFloat(row[6]) || 0,
        commissionPct:  String(row[7]),
        marginPct:      String(row[8]),
        submissionId:   String(row[9])
      });
    }
    // Return most recent record per modelNo (records in chronological order → last wins)
    var byModel = {};
    records.forEach(function(r) { byModel[r.modelNo] = r; });
    var out = [];
    for (var k in byModel) out.push(byModel[k]);
    return { success: true, data: out };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleSavePricingSubmission(params) {
  try {
    var sheet = _pricingSubmissionsSheet();
    var now = new Date();
    var dateStr = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    var existingId = String(params.existingId || '');

    // If existingId provided, find and update that row in-place
    if (existingId) {
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]) === existingId) {
          var rowNum = i + 1;
          // Determine status: if Forwarded, set to Priced; otherwise preserve old status
          var oldStatus = String(data[i][6] || '');
          var newStatus = (oldStatus === 'Forwarded') ? 'Priced' : String(params.status || oldStatus || 'Pending');
          sheet.getRange(rowNum, 3).setValue(String(params.submittedBy || data[i][2]));
          sheet.getRange(rowNum, 4).setValue(String(params.principal || ''));
          sheet.getRange(rowNum, 5).setValue(String(params.destination || ''));
          sheet.getRange(rowNum, 6).setValue(String(params.itemsJson || '[]'));
          sheet.getRange(rowNum, 7).setValue(newStatus);
          sheet.getRange(rowNum, 10).setValue(dateStr); // Updated Date
          if (params.commissionPct) sheet.getRange(rowNum, 11).setValue(String(params.commissionPct));
          if (params.marginPct) sheet.getRange(rowNum, 12).setValue(String(params.marginPct));
          _writePriceHistory(params, dateStr, existingId);
          return { success: true, id: existingId, updated: true };
        }
      }
      return { success: false, message: 'Submission ' + existingId + ' not found' };
    }

    // New submission
    var id = 'PRC-' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    var status = String(params.status || 'Priced');

    sheet.appendRow([
      id,
      dateStr,
      String(params.submittedBy || ''),
      String(params.principal || ''),
      String(params.destination || ''),
      String(params.itemsJson || '[]'),
      status,
      String(params.prRefsJson || ''),
      String(params.forwardedBy || ''),
      dateStr,
      String(params.commissionPct || ''),
      String(params.marginPct || '')
    ]);

    _writePriceHistory(params, dateStr, id);
    return { success: true, id: id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function _writePriceHistory(params, dateStr, submissionId) {
  try {
    var items = [];
    try { items = JSON.parse(String(params.itemsJson || '[]')); } catch(e) {}
    // Only write items that have a final unit price (i.e., management has priced them)
    var pricedItems = items.filter(function(it) { return parseFloat(it.unitPriceVatEx) > 0; });
    if (!pricedItems.length) return;
    var prRefs = [];
    try { prRefs = JSON.parse(String(params.prRefsJson || '[]')); } catch(e) {}
    var clientName = prRefs.length > 0 ? String(prRefs[0].clientName || '') : '';
    var histSheet = _priceHistorySheet();
    pricedItems.forEach(function(it) {
      histSheet.appendRow([
        dateStr,
        clientName,
        String(it.modelNo || ''),
        String(it.name || ''),
        String(params.principal || ''),
        String(params.destination || ''),
        parseFloat(it.unitPriceVatEx) || 0,
        String(params.commissionPct || ''),
        String(params.marginPct || ''),
        String(submissionId || '')
      ]);
    });
  } catch(e) {}
}

function handleGetPricingSubmissions(params) {
  try {
    var sheet = _pricingSubmissionsSheet();
    var data = sheet.getDataRange().getValues();
    var statusFilter = String(params.status || '').trim();
    var records = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      var rowStatus = String(row[6] || 'Pending');
      if (statusFilter && rowStatus !== statusFilter) continue;
      records.push({
        id: String(row[0]),
        date: String(row[1]),
        submittedBy: String(row[2]),
        principal: String(row[3]),
        destination: String(row[4]),
        itemsJson: String(row[5]),
        status: rowStatus,
        prRefsJson: String(row[7] || ''),
        forwardedBy: String(row[8] || ''),
        updatedDate: String(row[9] || ''),
        // A325 — a saved 0 is a value: `|| ''` sent it back blank and the page kept the previous rate
        commissionPct: (row[10] === '' || row[10] == null) ? '' : String(row[10]),
        marginPct: (row[11] === '' || row[11] == null) ? '' : String(row[11]),
        rowIndex: i + 1
      });
    }
    records.reverse();
    return { success: true, data: records };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: forwardPRToPricing (admin forwards PR items to management) ──
function handleForwardPRToPricing(params) {
  try {
    var prRefsJson = String(params.prRefsJson || '[]');
    var forwardedBy = String(params.forwardedBy || '');
    var itemsJson = String(params.itemsJson || '[]');
    var principal = String(params.principal || '');
    var destination = String(params.destination || '');

    if (!forwardedBy) return { success: false, message: 'forwardedBy is required' };

    var refs = JSON.parse(prRefsJson);
    if (!refs.length) return { success: false, message: 'No PR items to forward' };
    if (refs.length > 20) return { success: false, message: 'Maximum 20 items per submission' };
    // A325 — the sheet ids sit inside JSON, out of _sheetIdGuard's reach: check them here, before any write
    var allowedIds = (_SESSION && !_SESSION.backend) ? _allowedSheetIds_(_SESSION) : null;
    for (var v = 0; v < refs.length; v++) {
      if (!refs[v] || parseInt(refs[v].rowIndex) < 2) return { success: false, message: 'A PR item has no row — reload and try again.' };
      if (allowedIds && !allowedIds[String(refs[v].sheetId || '').trim()]) return { success: false, message: 'Forbidden: that sheet is not yours.' };
    }

    // Update each PR item's status to "For Pricing" in their respective sheets
    for (var r = 0; r < refs.length; r++) {
      try {
        var prSheet = SpreadsheetApp.openById(refs[r].sheetId).getSheets()[0];
        var rowIdx = parseInt(refs[r].rowIndex);
        prSheet.getRange(rowIdx, 11).setValue('For Pricing'); // Col K (11) = Status
      } catch (e) { /* skip if sheet access fails */ }
    }

    var sheet = _pricingSubmissionsSheet();
    var now = new Date();
    var id = 'PRC-' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    var dateStr = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');

    sheet.appendRow([
      id,
      dateStr,
      '',         // Submitted By (management fills on submit)
      principal,
      destination,
      itemsJson,  // items with buyPrice from admin
      'Forwarded',
      prRefsJson,
      forwardedBy,
      '',         // Updated Date
      '',         // Commission Pct
      ''          // Margin Pct
    ]);

    // Notify sales agents whose PRs were forwarded
    var notifiedAgents = {};
    for (var n = 0; n < refs.length; n++) {
      var sid = String(refs[n].sheetId || '');
      if (sid && !notifiedAgents[sid]) {
        notifiedAgents[sid] = true;
        var agentName = _getAgentNameByPRSheetId(sid);
        if (agentName) {
          _addNotification(agentName, 'pr_for_pricing', 'PR Forwarded for Pricing',
            'Your purchase request items have been forwarded for pricing.', '');
        }
      }
    }

    return { success: true, id: id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: applyPricingToPR (admin applies priced submission back to PR sheets) ──
function handleApplyPricingToPR(params) {
  try {
    var submissionId = String(params.submissionId || '');
    if (!submissionId) return { success: false, message: 'submissionId is required' };

    var sheet = _pricingSubmissionsSheet();
    var data = sheet.getDataRange().getValues();
    var targetRow = -1;
    var row;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === submissionId) {
        targetRow = i + 1;
        row = data[i];
        break;
      }
    }
    if (targetRow === -1) return { success: false, message: 'Submission not found' };

    var status = String(row[6] || '');
    if (status !== 'Priced') return { success: false, message: 'Submission must be in Priced status to apply' };

    var prRefsJson = String(row[7] || '');
    if (!prRefsJson) return { success: false, message: 'No PR references in this submission' };

    var prRefs = JSON.parse(prRefsJson);
    var items = JSON.parse(String(row[5] || '[]'));

    var applied = 0;
    var errors = [];
    for (var j = 0; j < prRefs.length; j++) {
      var ref = prRefs[j];
      try {
        var prSheet = SpreadsheetApp.openById(ref.sheetId).getSheets()[0];
        var rowIdx = parseInt(ref.rowIndex);
        // Match item by index (prRefs and items are parallel arrays)
        var item = items[j];
        if (!item) { errors.push('Item #' + (j + 1) + ': no matching pricing data'); continue; }
        var unitPriceVatEx = parseFloat(item.unitPriceVatEx || 0);
        if (unitPriceVatEx <= 0) { errors.push('Item #' + (j + 1) + ': unit price is zero or invalid'); continue; }
        // Write unit price (VAT exclusive) to col M (13)
        prSheet.getRange(rowIdx, 13).setValue(unitPriceVatEx);
        // Read quantity from col H (8)
        var qty = parseFloat(prSheet.getRange(rowIdx, 8).getValue()) || 0;
        var totalPrice = qty * unitPriceVatEx;
        // Write total price to col N (14)
        prSheet.getRange(rowIdx, 14).setValue(totalPrice);
        // Update status to "For Quotation" in col K (11)
        prSheet.getRange(rowIdx, 11).setValue('For Quotation');
        applied++;
      } catch (e) {
        errors.push('Row ' + (ref.rowIndex || '?') + ': ' + e.message);
      }
    }

    // Update status to Applied
    sheet.getRange(targetRow, 7).setValue('Applied');
    var now = new Date();
    sheet.getRange(targetRow, 10).setValue(Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'));

    // Notify sales agents whose PRs were priced
    var notifiedAgents = {};
    for (var na = 0; na < prRefs.length; na++) {
      var sid = String(prRefs[na].sheetId || '');
      if (sid && !notifiedAgents[sid]) {
        notifiedAgents[sid] = true;
        var agentName = _getAgentNameByPRSheetId(sid);
        if (agentName) {
          _addNotification(agentName, 'pr_priced', 'PR Pricing Applied',
            'Your purchase request items have been priced and are ready for quotation.', '');
        }
      }
    }

    return { success: true, applied: applied, errors: errors };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: markSentToSales (admin confirms pricing has been forwarded to sales agent) ──
function handleMarkSentToSales(params) {
  try {
    var submissionId = String(params.submissionId || '');
    if (!submissionId) return { success: false, message: 'submissionId is required' };

    var sheet = _pricingSubmissionsSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === submissionId) {
        var curStatus = String(data[i][6]);
        if (curStatus !== 'Applied' && curStatus !== 'Priced' && curStatus !== 'Pending') {
          return { success: false, message: 'Submission must be Pending, Priced, or Applied before forwarding to sales' };
        }
        sheet.getRange(i + 1, 7).setValue('Sent to Sales');
        var now = new Date();
        sheet.getRange(i + 1, 10).setValue(Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'));

        // Notify sales agents
        var prRefsJson2 = String(data[i][7] || '');
        if (prRefsJson2) {
          try {
            var prRefs2 = JSON.parse(prRefsJson2);
            var notifiedAgents = {};
            for (var na = 0; na < prRefs2.length; na++) {
              var sid = String(prRefs2[na].sheetId || '');
              if (sid && !notifiedAgents[sid]) {
                notifiedAgents[sid] = true;
                var agentName = _getAgentNameByPRSheetId(sid);
                if (agentName) {
                  _addNotification(agentName, 'pr_sent_to_sales', 'PR Ready',
                    'Your priced purchase request items are ready. Check your pending items.', '');
                }
              }
            }
          } catch (e2) { /* ignore parse errors */ }
        }

        return { success: true };
      }
    }
    return { success: false, message: 'Submission not found' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
// HR-MARKETING MODULE
// ═══════════════════════════════════════════════════════════════

// ─── Sheet Helpers ────────────────────────────────────────────

function _hrDailyReportsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'HR Daily Reports', [
    'Date', 'HR Name', 'Recruitment Activity', 'Onboarding Activity',
    'Employee Admin', 'Marketing Activity', 'Submitted At'
  ]);
}

function _recruitmentSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Recruitment Pipeline', [
    'Candidate Name', 'Position', 'Stage', 'Date Applied',
    'Assigned HR', 'Notes', 'Created At', 'Updated At',
    // A186: who actually touched the row. Without it the daily report can only ask "who is this
    // candidate assigned to?", which is a different question from "who did work today" — and the
    // reason recruitment work never showed up in anyone's report.
    'Updated By'
  ]);
}

function _hrTasksSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'HR Tasks', [
    'Title', 'Type', 'Assigned To', 'Status', 'Due Date',
    'Notes', 'Completed Date', 'Created At', 'Created By'
  ]);
}

function _employeesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Employee Masterlist', [
    'Employee Name', 'Position', 'Department', 'Date Hired',
    'Onboarding Status', 'Contact Info', 'Notes', 'Created At', 'Updated At', 'Birthdate', 'Leave Balance'
  ]);
}

// ─── Notifications sheet + helper ──────────────────────────────
function _notificationsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Notifications', [
    'ID', 'Date', 'Recipient', 'Type', 'Title', 'Message', 'Link', 'Read', 'Created At'
  ]);
}

function _getAgentNameByPRSheetId(prSheetId) {
  try {
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var data = usersSheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][5]).trim() === prSheetId) return String(data[i][3]).trim();
    }
  } catch (e) { Logger.log('_getAgentNameByPRSheetId error: ' + e.message); }
  return '';
}

function _addNotification(recipient, type, title, message, link) {
  try {
    var sheet = _notificationsSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    var id = Utilities.getUuid();
    sheet.appendRow([id, formatDate(new Date()), recipient, type, title, message, link || '', 'FALSE', now]);
  } catch (e) {
    Logger.log('_addNotification error: ' + e.message);
  }
}

// ─── ACTION: submitHRDailyReport ──────────────────────────────
function handleSubmitHRDailyReport(params) {
  try {
    var hrName = params.hrName || '';
    if (!hrName) return { success: false, message: 'HR name is required.' };

    var recruitmentActivity = params.recruitmentActivity || '[]';
    var onboardingActivity = params.onboardingActivity || '[]';
    var employeeAdmin = params.employeeAdmin || '[]';
    var marketingActivity = params.marketingActivity || '[]';
    var otherTasks = params.otherTasks || '[]';
    var otherTaskParagraph = params.otherTaskParagraph || '';
    var snapshotData = params.snapshotData || '';
    var notes = params.notes || '';

    var sheet = _hrDailyReportsSheet();
    if (sheet.getLastColumn() < 10) sheet.getRange(1, 10).setValue('Snapshot Data');
    if (sheet.getLastColumn() < 11) sheet.getRange(1, 11).setValue('Notes');

    // Duplicate check
    var todayStr = formatDate(new Date());
    var rData = sheet.getDataRange().getValues();
    for (var i = 1; i < rData.length; i++) {
      var parsedDate = parseSheetDate(rData[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
      var rowName = String(rData[i][1]).trim();
      if (rowDate === todayStr && rowName.toLowerCase() === hrName.toLowerCase()) {
        return { success: false, message: 'You have already submitted a report for today.' };
      }
    }

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    sheet.appendRow([todayStr, hrName, recruitmentActivity, onboardingActivity, employeeAdmin, marketingActivity, otherTasks, otherTaskParagraph, now, snapshotData, notes]);

    return { success: true, message: 'HR daily report submitted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getHRDailyReports ────────────────────────────────
function handleGetHRDailyReports(params) {
  try {
    var filterName = params.hrName || '';
    var filterDate = params.date || '';

    var sheet = _hrDailyReportsSheet();
    var data = sheet.getDataRange().getValues();
    var reports = {};

    for (var i = 1; i < data.length; i++) {
      var parsedDate = parseSheetDate(data[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(data[i][0]).trim();
      var rowName = String(data[i][1]).trim();

      if (filterName && rowName.toLowerCase() !== filterName.toLowerCase()) continue;
      if (filterDate && rowDate !== filterDate) continue;

      reports[rowName.toLowerCase()] = {
        rowIndex: i + 1,
        date: rowDate,
        hrName: rowName,
        submitted: true,
        recruitmentActivity: String(data[i][2] || '[]'),
        onboardingActivity: String(data[i][3] || '[]'),
        employeeAdmin: String(data[i][4] || '[]'),
        marketingActivity: String(data[i][5] || '[]'),
        otherTasks: String(data[i][6] || '[]'),
        otherTaskParagraph: String(data[i][7] || ''),
        submittedAt: String(data[i][8] || data[i][6] || ''),
        snapshotData: String(data[i][9] || ''),
        notes: String(data[i][10] || '')
      };
    }

    // When called without filter (from getAllDailyReports), return all HR users
    if (!filterName) {
      var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
      var usersSheet = ss.getSheets()[0];
      var usersData = usersSheet.getDataRange().getValues();
      var results = [];
      for (var j = 1; j < usersData.length; j++) {
        var role = String(usersData[j][2]).trim().toLowerCase();
        if (role !== 'hr') continue;
        var fullName = String(usersData[j][3]).trim();
        var key = fullName.toLowerCase();
        if (reports[key]) {
          results.push(reports[key]);
        } else {
          results.push({ hrName: fullName, submitted: false });
        }
      }
      return { success: true, data: results };
    }

    var results = [];
    for (var k in reports) { results.push(reports[k]); }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getRecruitmentPipeline ───────────────────────────
function handleGetRecruitmentPipeline(params) {
  try {
    var sheet = _recruitmentSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];

    for (var i = 1; i < data.length; i++) {
      var appliedDate = parseSheetDate(data[i][3]);
      results.push({
        rowIndex: i + 1,
        candidateName: String(data[i][0] || '').trim(),
        position: String(data[i][1] || '').trim(),
        stage: String(data[i][2] || '').trim(),
        dateApplied: appliedDate ? formatDate(appliedDate) : String(data[i][3] || '').trim(),
        assignedHR: String(data[i][4] || '').trim(),
        notes: String(data[i][5] || '').trim(),
        createdAt: String(data[i][6] || ''),
        updatedAt: String(data[i][7] || '')
      });
    }

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: addCandidate ─────────────────────────────────────
function handleAddCandidate(params) {
  try {
    var name = (params.candidateName || '').trim();
    if (!name) return { success: false, message: 'Candidate name is required.' };

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    var sheet = _recruitmentSheet();
    sheet.appendRow([
      name,
      (params.position || '').trim(),
      params.stage || 'Job Posted',
      (params.dateApplied || formatDate(new Date())),
      (params.assignedHR || '').trim(),
      (params.notes || '').trim(),
      now, now,
      _resolveActor(params)          // A186 Updated By — credits the adder in the daily report
    ]);

    return { success: true, message: 'Candidate added successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateCandidate ──────────────────────────────────
function handleUpdateCandidate(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _recruitmentSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    if (params.candidateName !== undefined) sheet.getRange(rowIndex, 1).setValue(params.candidateName);
    if (params.position !== undefined) sheet.getRange(rowIndex, 2).setValue(params.position);
    if (params.stage !== undefined) sheet.getRange(rowIndex, 3).setValue(params.stage);
    if (params.dateApplied !== undefined) sheet.getRange(rowIndex, 4).setValue(params.dateApplied);
    if (params.assignedHR !== undefined) sheet.getRange(rowIndex, 5).setValue(params.assignedHR);
    if (params.notes !== undefined) sheet.getRange(rowIndex, 6).setValue(params.notes);
    sheet.getRange(rowIndex, 8).setValue(now); // Updated At
    // A186 — stamp the actor so the daily report can credit whoever did the work, not just
    // whoever the candidate happens to be assigned to. Advancing a stage sends only
    // {rowIndex, stage}, so this is the ONLY signal that a person was involved at all.
    var _actor = _resolveActor(params);
    if (_actor) sheet.getRange(rowIndex, 9).setValue(_actor); // Updated By

    // Auto-create employee when candidate reaches Onboarding or Complete stage
    if (params.stage === 'Onboarding' || params.stage === 'Complete') {
      try {
        var candidateName = String(sheet.getRange(rowIndex, 1).getValue()).trim();
        var position = String(sheet.getRange(rowIndex, 2).getValue()).trim();
        if (candidateName) {
          var empSheet = _employeesSheet();
          var empData = empSheet.getDataRange().getValues();
          var exists = false;
          for (var e = 1; e < empData.length; e++) {
            if (String(empData[e][0]).trim().toLowerCase() === candidateName.toLowerCase()) { exists = true; break; }
          }
          if (!exists) {
            var todayStr = formatDate(new Date());
            empSheet.appendRow([candidateName, position, '', todayStr, 'Onboarding', '', 'Auto-created from recruitment', now, now, '', 15]);
          }
        }
      } catch (autoErr) { Logger.log('Auto-create employee error: ' + autoErr.message); }
    }

    return { success: true, message: 'Candidate updated successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteCandidate ──────────────────────────────────
function handleDeleteCandidate(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _recruitmentSheet();
    sheet.deleteRow(rowIndex);

    return { success: true, message: 'Candidate deleted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getRecruitmentStats ──────────────────────────────
function handleGetRecruitmentStats(params) {
  try {
    var sheet = _recruitmentSheet();
    var data = sheet.getDataRange().getValues();
    var stats = { total: 0, byStage: {} };
    var stages = ['Job Posted', 'Resume Screening', 'Initial Interview', 'Final Interview', 'Job Offer', 'Onboarding', 'Complete'];

    stages.forEach(function(s) { stats.byStage[s] = 0; });

    for (var i = 1; i < data.length; i++) {
      stats.total++;
      var stage = String(data[i][2] || '').trim();
      if (stats.byStage[stage] !== undefined) {
        stats.byStage[stage]++;
      }
    }

    return { success: true, data: stats };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getHRTasks ───────────────────────────────────────
function handleGetHRTasks(params) {
  try {
    var filterStatus = params.status || '';
    var filterType = params.type || '';
    var filterAssigned = params.assignedTo || '';

    var sheet = _hrTasksSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][3] || '').trim();
      var type = String(data[i][1] || '').trim();
      var assigned = String(data[i][2] || '').trim();

      if (filterStatus && status.toLowerCase() !== filterStatus.toLowerCase()) continue;
      if (filterType && type.toLowerCase() !== filterType.toLowerCase()) continue;
      if (filterAssigned && assigned.toLowerCase() !== filterAssigned.toLowerCase()) continue;

      var dueDate = parseSheetDate(data[i][4]);
      var completedDate = parseSheetDate(data[i][6]);

      results.push({
        rowIndex: i + 1,
        title: String(data[i][0] || '').trim(),
        type: type,
        assignedTo: assigned,
        status: status,
        dueDate: dueDate ? formatDate(dueDate) : String(data[i][4] || '').trim(),
        notes: String(data[i][5] || '').trim(),
        completedDate: completedDate ? formatDate(completedDate) : String(data[i][6] || '').trim(),
        createdAt: String(data[i][7] || ''),
        createdBy: String(data[i][8] || '').trim()
      });
    }

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: addHRTask ────────────────────────────────────────
function handleAddHRTask(params) {
  try {
    var title = (params.title || '').trim();
    if (!title) return { success: false, message: 'Task title is required.' };

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    var sheet = _hrTasksSheet();
    sheet.appendRow([
      title,
      params.type || 'HR',
      (params.assignedTo || '').trim(),
      params.status || 'Pending',
      (params.dueDate || '').trim(),
      (params.notes || '').trim(),
      '', // Completed Date
      now,
      (params.createdBy || '').trim()
    ]);

    return { success: true, message: 'Task added successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateHRTask ─────────────────────────────────────
function handleUpdateHRTask(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _hrTasksSheet();

    if (params.title !== undefined) sheet.getRange(rowIndex, 1).setValue(params.title);
    if (params.type !== undefined) sheet.getRange(rowIndex, 2).setValue(params.type);
    if (params.assignedTo !== undefined) sheet.getRange(rowIndex, 3).setValue(params.assignedTo);
    if (params.status !== undefined) {
      sheet.getRange(rowIndex, 4).setValue(params.status);
      // Auto-set completed date
      if (params.status === 'Completed') {
        var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        sheet.getRange(rowIndex, 7).setValue(now);
      }
    }
    if (params.dueDate !== undefined) sheet.getRange(rowIndex, 5).setValue(params.dueDate);
    if (params.notes !== undefined) sheet.getRange(rowIndex, 6).setValue(params.notes);

    return { success: true, message: 'Task updated successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteHRTask ─────────────────────────────────────
function handleDeleteHRTask(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _hrTasksSheet();
    sheet.deleteRow(rowIndex);

    return { success: true, message: 'Task deleted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getHRTaskStats ───────────────────────────────────
function handleGetHRTaskStats(params) {
  try {
    var sheet = _hrTasksSheet();
    var data = sheet.getDataRange().getValues();
    var stats = { total: 0, pending: 0, inProgress: 0, completed: 0, overdue: 0, byType: { HR: 0, Marketing: 0 } };
    var today = formatDate(new Date());

    for (var i = 1; i < data.length; i++) {
      stats.total++;
      var status = String(data[i][3] || '').trim();
      var type = String(data[i][1] || '').trim();

      if (status === 'Pending') stats.pending++;
      else if (status === 'In Progress') stats.inProgress++;
      else if (status === 'Completed') stats.completed++;

      if (type === 'HR') stats.byType.HR++;
      else if (type === 'Marketing') stats.byType.Marketing++;

      // Check overdue
      if (status !== 'Completed') {
        var dueDate = parseSheetDate(data[i][4]);
        if (dueDate && formatDate(dueDate) < today) {
          stats.overdue++;
        }
      }
    }

    return { success: true, data: stats };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getEmployees ─────────────────────────────────────
function handleGetEmployees(params) {
  try {
    var sheet = _employeesSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];

    for (var i = 1; i < data.length; i++) {
      var hireDate = parseSheetDate(data[i][3]);
      // A186 — Birthdate needs the SAME normalisation Date Hired has always had. setValue() on a
      // 'yyyy-MM-dd' string makes Sheets store a real Date, so a raw String() returns
      // "Mon Jan 01 1990 00:00:00 GMT+0800" — which <input type="date"> silently DISCARDS, leaving
      // the field blank. That read the user as "it didn't save", and was self-erasing: the blank
      // field posted back '' and wiped the cell on the next edit of any other field.
      var birthDate = parseSheetDate(data[i][9]);
      results.push({
        rowIndex: i + 1,
        employeeName: String(data[i][0] || '').trim(),
        position: String(data[i][1] || '').trim(),
        department: String(data[i][2] || '').trim(),
        dateHired: hireDate ? formatDate(hireDate) : String(data[i][3] || '').trim(),
        onboardingStatus: String(data[i][4] || '').trim(),
        contactInfo: String(data[i][5] || '').trim(),
        notes: String(data[i][6] || '').trim(),
        createdAt: String(data[i][7] || ''),
        updatedAt: String(data[i][8] || ''),
        birthdate: birthDate ? formatDate(birthDate) : String(data[i][9] || '').trim()
      });
    }

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: addEmployee ──────────────────────────────────────
function handleAddEmployee(params) {
  try {
    var name = (params.employeeName || '').trim();
    if (!name) return { success: false, message: 'Employee name is required.' };

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    var sheet = _employeesSheet();
    sheet.appendRow([
      name,
      (params.position || '').trim(),
      (params.department || '').trim(),
      (params.dateHired || '').trim(),
      params.onboardingStatus || 'Pending',
      (params.contactInfo || '').trim(),
      (params.notes || '').trim(),
      now, now,
      (params.birthdate || '').trim()
    ]);

    return { success: true, message: 'Employee added successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateEmployee ───────────────────────────────────
function handleUpdateEmployee(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _employeesSheet();
    var stale = _staleRow(sheet, rowIndex, [1], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    if (params.employeeName !== undefined) sheet.getRange(rowIndex, 1).setValue(params.employeeName);
    if (params.position !== undefined) sheet.getRange(rowIndex, 2).setValue(params.position);
    if (params.department !== undefined) sheet.getRange(rowIndex, 3).setValue(params.department);
    if (params.dateHired !== undefined) sheet.getRange(rowIndex, 4).setValue(params.dateHired);
    if (params.onboardingStatus !== undefined) sheet.getRange(rowIndex, 5).setValue(params.onboardingStatus);
    if (params.contactInfo !== undefined) sheet.getRange(rowIndex, 6).setValue(params.contactInfo);
    if (params.notes !== undefined) sheet.getRange(rowIndex, 7).setValue(params.notes);
    // A186 — a BLANK birthdate is ignored rather than written. Every other field here is visible in
    // the form, so an empty one is a real intent to clear; the birthdate spent months rendering
    // blank through no fault of the user, and any path that posts the form back would silently
    // erase it. Clearing a birthdate deliberately is not a workflow anyone has; losing one by
    // accident is what actually kept happening.
    if (params.birthdate !== undefined && String(params.birthdate).trim() !== '') {
      sheet.getRange(rowIndex, 10).setValue(String(params.birthdate).trim());
    }
    sheet.getRange(rowIndex, 9).setValue(now); // Updated At

    return { success: true, message: 'Employee updated successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteEmployee ───────────────────────────────────
function handleDeleteEmployee(params) {
  try {
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'Invalid row index.' };

    var sheet = _employeesSheet();
    var stale = _staleRow(sheet, rowIndex, [1], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    sheet.deleteRow(rowIndex);

    return { success: true, message: 'Employee deleted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getHRSummary ─────────────────────────────────────
function handleGetHRSummary(params) {
  try {
    // Recruitment stats
    var recSheet = _recruitmentSheet();
    var recData = recSheet.getDataRange().getValues();
    var openPositions = 0;
    var onboarding = 0;
    for (var i = 1; i < recData.length; i++) {
      var stage = String(recData[i][2] || '').trim();
      if (stage !== 'Complete') openPositions++;
      if (stage === 'Onboarding') onboarding++;
    }

    // Task stats
    var taskSheet = _hrTasksSheet();
    var taskData = taskSheet.getDataRange().getValues();
    var tasksCompleted = 0;
    var tasksPending = 0;
    for (var j = 1; j < taskData.length; j++) {
      var status = String(taskData[j][3] || '').trim();
      if (status === 'Completed') tasksCompleted++;
      else tasksPending++;
    }

    // Employee count
    var empSheet = _employeesSheet();
    var empData = empSheet.getDataRange().getValues();
    var totalEmployees = Math.max(empData.length - 1, 0);

    return {
      success: true,
      data: {
        openPositions: openPositions,
        onboarding: onboarding,
        tasksCompleted: tasksCompleted,
        tasksPending: tasksPending,
        totalEmployees: totalEmployees
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  10 NEW HR FEATURES — Sheet Helpers
// ═══════════════════════════════════════════════════════════════

function _leaveRequestsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Leave Requests', [
    'Employee', 'Type', 'Start Date', 'End Date', 'Days', 'Reason', 'Status', 'Approved By', 'Notes', 'Created At'
  ]);
}

function _performanceReviewsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Performance Reviews', [
    'Employee', 'Reviewer', 'Period', 'Rating', 'Category Scores', 'Strengths', 'Areas for Improvement', 'Status', 'Created At', 'Updated At'
  ]);
}

function _trainingSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Training Programs', [
    'Title', 'Type', 'Instructor', 'Date', 'Duration', 'Department', 'Attendees', 'Status', 'Notes', 'Created At'
  ]);
}

function _memosSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Memos', [
    'Title', 'Content', 'Type', 'Priority', 'Created By', 'Target', 'Status', 'Created At'
  ]);
}

function _grievancesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Grievances', [
    'Subject', 'Description', 'Submitted By', 'Anonymous', 'Category', 'Status', 'Assigned To', 'Resolution', 'Created At', 'Resolved At'
  ]);
}

function _campaignsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Marketing Campaigns', [
    'Name', 'Channel', 'Start Date', 'End Date', 'Budget', 'Spend', 'Leads', 'Status', 'Notes', 'Created By', 'Created At', 'Updated At'
  ]);
}

function _contentCalendarSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Content Calendar', [
    'Title', 'Type', 'Platform', 'Scheduled Date', 'Status', 'Content', 'Notes', 'Created By', 'Created At'
  ]);
}

function _accreditationsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Accreditations', [
    'Name', 'Issuing Body', 'Date Issued', 'Expiry Date', 'Status', 'Document Link', 'Notes', 'Created At', 'Updated At'
  ]);
}

// ═══════════════════════════════════════════════════════════════
//  LEAVE & ATTENDANCE HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetLeaveRequests(params) {
  try {
    var sheet = _leaveRequestsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterEmployee = (params.employee || '').toLowerCase();
    var filterStatus = (params.status || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var emp = String(data[i][0] || '');
      var status = String(data[i][6] || '');
      if (filterEmployee && emp.toLowerCase() !== filterEmployee) continue;
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      var requesterRole = '';
      try { requesterRole = _lookupUserRole(emp) || ''; } catch (e) { requesterRole = ''; }
      results.push({
        rowIndex: i + 1,
        employee: emp,
        type: String(data[i][1] || ''),
        startDate: String(data[i][2] || ''),
        endDate: String(data[i][3] || ''),
        days: Number(data[i][4]) || 0,
        reason: String(data[i][5] || ''),
        status: status,
        approvedBy: String(data[i][7] || ''),
        notes: String(data[i][8] || ''),
        createdAt: String(data[i][9] || ''),
        requesterRole: requesterRole
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetLeaveStats(params) {
  try {
    var sheet = _leaveRequestsSheet();
    var data = sheet.getDataRange().getValues();
    var pending = 0, approved = 0, rejected = 0;
    for (var i = 1; i < data.length; i++) {
      var s = String(data[i][6] || '').trim();
      if (s === 'Pending') pending++;
      else if (s === 'Approved') approved++;
      else if (s === 'Rejected') rejected++;
    }
    return { success: true, data: { pending: pending, approved: approved, rejected: rejected, total: data.length - 1 } };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddLeaveRequest(params) {
  try {
    if (!params.employee || !params.type || !params.startDate || !params.endDate) {
      return { success: false, message: 'Employee, type, start date, and end date are required.' };
    }
    var sheet = _leaveRequestsSheet();
    var now = new Date();

    // Generate PDF and upload to Drive (per-user subfolder).
    var pdfUrl = '';
    try {
      var up = _uploadLeaveRequestPdfToDrive(params);
      if (up && up.success) pdfUrl = up.url;
    } catch (e) { Logger.log('Leave PDF upload failed: ' + e.message); }

    var notes = params.notes || '';
    if (pdfUrl) notes = notes ? (notes + ' | PDF: ' + pdfUrl) : ('PDF: ' + pdfUrl);

    sheet.appendRow([
      params.employee, params.type, params.startDate, params.endDate,
      Number(params.days) || 1, params.reason || '', 'Pending', '',
      notes, Utilities.formatDate(now, Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss')
    ]);
    return { success: true, message: 'Leave request submitted.', pdfUrl: pdfUrl };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateLeaveRequest(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _leaveRequestsSheet();

    // Role-gated approval: only HR or Management can approve sales;
    // only Management can approve non-sales requests.
    if (params.status === 'Approved' || params.status === 'Rejected') {
      var approverRole = _callerRole(params.approverRole);   // A325 — an omitted role used to skip the gate
      if (!approverRole) return { success: false, message: 'Not authorized to approve this request.' };
      {
        var existingEmp = String(sheet.getRange(row, 1).getValue() || '').trim();
        var empName = params.employee || existingEmp;
        var requesterRole = _lookupUserRole(empName);
        var allowed = false;
        if (requesterRole === 'sales') {
          allowed = (approverRole === 'hr' || approverRole === 'management');
        } else {
          allowed = (approverRole === 'management');
        }
        if (!allowed) {
          return { success: false, message: 'Not authorized to approve this request.' };
        }
      }
    }

    // A325 — the balance moves only when the status CHANGES: approving twice took the days twice
    var before = sheet.getRange(row, 1, 1, 7).getValues()[0];
    var prevStatus = String(before[6] || '').trim(), prevDays = Number(before[4]) || 0;
    var prevEmp = String(before[0] || '').trim();

    if (params.employee) sheet.getRange(row, 1).setValue(params.employee);
    if (params.type) sheet.getRange(row, 2).setValue(params.type);
    if (params.startDate) sheet.getRange(row, 3).setValue(params.startDate);
    if (params.endDate) sheet.getRange(row, 4).setValue(params.endDate);
    if (params.days) sheet.getRange(row, 5).setValue(Number(params.days));
    if (params.reason !== undefined) sheet.getRange(row, 6).setValue(params.reason);
    if (params.status) sheet.getRange(row, 7).setValue(params.status);
    if (params.approvedBy) sheet.getRange(row, 8).setValue(params.approvedBy);
    if (params.notes !== undefined) sheet.getRange(row, 9).setValue(params.notes);

    if (params.status && params.status !== 'Approved' && prevStatus === 'Approved' && prevEmp && prevDays > 0) _adjustLeaveBalance(prevEmp, prevDays);   // un-approved: the days come back

    // Leave balance decrement on approval + notification
    if (params.status === 'Approved' || params.status === 'Rejected') {
      var empName = params.employee || String(sheet.getRange(row, 1).getValue()).trim();
      var days = Number(params.days || sheet.getRange(row, 5).getValue()) || 0;

      if (params.status === 'Approved' && prevStatus !== 'Approved' && empName && days > 0) _adjustLeaveBalance(empName, -days);

      if (params.status !== prevStatus) _addNotification(empName, 'leave_' + params.status.toLowerCase(),
        'Leave ' + params.status,
        'Your leave request (' + days + ' day(s)) has been ' + params.status.toLowerCase() + '.', '');
    }
    return { success: true, message: 'Leave request updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function _adjustLeaveBalance(empName, delta) {
  try {
    var empSheet = _employeesSheet();
    var empData = empSheet.getDataRange().getValues();
    for (var e = 1; e < empData.length; e++) {
      if (String(empData[e][0]).trim().toLowerCase() === String(empName).toLowerCase()) {
        empSheet.getRange(e + 1, 11).setValue((Number(empData[e][10]) || 0) + delta);
        return;
      }
    }
  } catch (balErr) { Logger.log('Leave balance error: ' + balErr.message); }
}

function handleDeleteLeaveRequest(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _leaveRequestsSheet().deleteRow(row);
    return { success: true, message: 'Leave request deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  PERFORMANCE REVIEWS HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetPerformanceReviews(params) {
  try {
    var sheet = _performanceReviewsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterEmp = (params.employee || '').toLowerCase();
    var filterStatus = (params.status || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var emp = String(data[i][0] || '');
      var status = String(data[i][7] || '');
      if (filterEmp && emp.toLowerCase() !== filterEmp) continue;
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      results.push({
        rowIndex: i + 1,
        employee: emp,
        reviewer: String(data[i][1] || ''),
        period: String(data[i][2] || ''),
        rating: Number(data[i][3]) || 0,
        categoryScores: String(data[i][4] || ''),
        strengths: String(data[i][5] || ''),
        areasForImprovement: String(data[i][6] || ''),
        status: status,
        createdAt: String(data[i][8] || ''),
        updatedAt: String(data[i][9] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddPerformanceReview(params) {
  try {
    if (!params.employee || !params.reviewer || !params.period) {
      return { success: false, message: 'Employee, reviewer, and period are required.' };
    }
    var sheet = _performanceReviewsSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.employee, params.reviewer, params.period,
      Number(params.rating) || 0, params.categoryScores || '',
      params.strengths || '', params.areasForImprovement || '',
      params.status || 'Draft', now, now
    ]);
    return { success: true, message: 'Performance review added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdatePerformanceReview(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _performanceReviewsSheet();
    if (params.employee) sheet.getRange(row, 1).setValue(params.employee);
    if (params.reviewer) sheet.getRange(row, 2).setValue(params.reviewer);
    if (params.period) sheet.getRange(row, 3).setValue(params.period);
    if (params.rating !== undefined) sheet.getRange(row, 4).setValue(Number(params.rating));
    if (params.categoryScores !== undefined) sheet.getRange(row, 5).setValue(params.categoryScores);
    if (params.strengths !== undefined) sheet.getRange(row, 6).setValue(params.strengths);
    if (params.areasForImprovement !== undefined) sheet.getRange(row, 7).setValue(params.areasForImprovement);
    if (params.status) sheet.getRange(row, 8).setValue(params.status);
    sheet.getRange(row, 10).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss'));
    return { success: true, message: 'Performance review updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeletePerformanceReview(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _performanceReviewsSheet().deleteRow(row);
    return { success: true, message: 'Performance review deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  TRAINING & DEVELOPMENT HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetTrainingPrograms(params) {
  try {
    var sheet = _trainingSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterStatus = (params.status || '').toLowerCase();
    var filterType = (params.type || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][7] || '');
      var type = String(data[i][1] || '');
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      if (filterType && type.toLowerCase() !== filterType) continue;
      results.push({
        rowIndex: i + 1,
        title: String(data[i][0] || ''),
        type: type,
        instructor: String(data[i][2] || ''),
        date: String(data[i][3] || ''),
        duration: String(data[i][4] || ''),
        department: String(data[i][5] || ''),
        attendees: (function() { var raw = String(data[i][6] || ''); try { return JSON.parse(raw); } catch(e) { return raw ? raw.split(',').map(function(s){return s.trim();}) : []; } })(),
        status: status,
        notes: String(data[i][8] || ''),
        createdAt: String(data[i][9] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddTrainingProgram(params) {
  try {
    if (!params.title || !params.type) {
      return { success: false, message: 'Title and type are required.' };
    }
    var sheet = _trainingSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.title, params.type, params.instructor || '',
      params.date || '', params.duration || '', params.department || '',
      params.attendees || '', params.status || 'Scheduled',
      params.notes || '', now
    ]);
    return { success: true, message: 'Training program added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateTrainingProgram(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _trainingSheet();
    if (params.title) sheet.getRange(row, 1).setValue(params.title);
    if (params.type) sheet.getRange(row, 2).setValue(params.type);
    if (params.instructor !== undefined) sheet.getRange(row, 3).setValue(params.instructor);
    if (params.date) sheet.getRange(row, 4).setValue(params.date);
    if (params.duration !== undefined) sheet.getRange(row, 5).setValue(params.duration);
    if (params.department) sheet.getRange(row, 6).setValue(params.department);
    if (params.attendees !== undefined) {
      var att = params.attendees;
      sheet.getRange(row, 7).setValue(Array.isArray(att) ? JSON.stringify(att) : att);
    }
    if (params.status) sheet.getRange(row, 8).setValue(params.status);
    if (params.notes !== undefined) sheet.getRange(row, 9).setValue(params.notes);
    return { success: true, message: 'Training program updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteTrainingProgram(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _trainingSheet().deleteRow(row);
    return { success: true, message: 'Training program deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  MEMO & ANNOUNCEMENT HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetMemos(params) {
  try {
    var sheet = _memosSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterType = (params.type || '').toLowerCase();
    var filterStatus = (params.status || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var type = String(data[i][2] || '');
      var status = String(data[i][6] || '');
      if (filterType && type.toLowerCase() !== filterType) continue;
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      results.push({
        rowIndex: i + 1,
        title: String(data[i][0] || ''),
        content: String(data[i][1] || ''),
        type: type,
        priority: String(data[i][3] || ''),
        createdBy: String(data[i][4] || ''),
        target: String(data[i][5] || ''),
        status: status,
        createdAt: String(data[i][7] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddMemo(params) {
  try {
    if (!params.title || !params.content) {
      return { success: false, message: 'Title and content are required.' };
    }
    var sheet = _memosSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.title, params.content, params.type || 'Memo',
      params.priority || 'Normal', params.createdBy || '',
      params.target || 'All', params.status || 'Active', now
    ]);
    return { success: true, message: 'Memo created.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateMemo(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _memosSheet();
    if (params.title) sheet.getRange(row, 1).setValue(params.title);
    if (params.content !== undefined) sheet.getRange(row, 2).setValue(params.content);
    if (params.type) sheet.getRange(row, 3).setValue(params.type);
    if (params.priority) sheet.getRange(row, 4).setValue(params.priority);
    if (params.target) sheet.getRange(row, 6).setValue(params.target);
    if (params.status) sheet.getRange(row, 7).setValue(params.status);
    return { success: true, message: 'Memo updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteMemo(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _memosSheet().deleteRow(row);
    return { success: true, message: 'Memo deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  GRIEVANCE & COMPLAINT HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetGrievances(params) {
  try {
    var sheet = _grievancesSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterStatus = (params.status || '').toLowerCase();
    var filterCategory = (params.category || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][5] || '');
      var category = String(data[i][4] || '');
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      if (filterCategory && category.toLowerCase() !== filterCategory) continue;
      results.push({
        rowIndex: i + 1,
        subject: String(data[i][0] || ''),
        description: String(data[i][1] || ''),
        submittedBy: String(data[i][2] || ''),
        anonymous: String(data[i][3] || ''),
        category: category,
        status: status,
        assignedTo: String(data[i][6] || ''),
        resolution: String(data[i][7] || ''),
        createdAt: String(data[i][8] || ''),
        resolvedAt: String(data[i][9] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddGrievance(params) {
  try {
    if (!params.subject || !params.description) {
      return { success: false, message: 'Subject and description are required.' };
    }
    var sheet = _grievancesSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.subject, params.description, params.submittedBy || '',
      params.anonymous || 'No', params.category || 'General',
      'Open', params.assignedTo || '', '', now, ''
    ]);
    return { success: true, message: 'Grievance submitted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateGrievance(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _grievancesSheet();
    if (params.subject) sheet.getRange(row, 1).setValue(params.subject);
    if (params.description !== undefined) sheet.getRange(row, 2).setValue(params.description);
    if (params.category) sheet.getRange(row, 5).setValue(params.category);
    if (params.status) sheet.getRange(row, 6).setValue(params.status);
    if (params.assignedTo !== undefined) sheet.getRange(row, 7).setValue(params.assignedTo);
    if (params.resolution !== undefined) sheet.getRange(row, 8).setValue(params.resolution);
    if (params.status === 'Resolved') {
      sheet.getRange(row, 10).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss'));
    }
    return { success: true, message: 'Grievance updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteGrievance(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _grievancesSheet().deleteRow(row);
    return { success: true, message: 'Grievance deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  MARKETING CAMPAIGN HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetCampaigns(params) {
  try {
    var sheet = _campaignsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterStatus = (params.status || '').toLowerCase();
    var filterChannel = (params.channel || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][7] || '');
      var channel = String(data[i][1] || '');
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      if (filterChannel && channel.toLowerCase() !== filterChannel) continue;
      results.push({
        rowIndex: i + 1,
        name: String(data[i][0] || ''),
        channel: channel,
        startDate: String(data[i][2] || ''),
        endDate: String(data[i][3] || ''),
        budget: Number(data[i][4]) || 0,
        spend: Number(data[i][5]) || 0,
        leads: Number(data[i][6]) || 0,
        status: status,
        notes: String(data[i][8] || ''),
        createdBy: String(data[i][9] || ''),
        createdAt: String(data[i][10] || ''),
        updatedAt: String(data[i][11] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetCampaignStats(params) {
  try {
    var sheet = _campaignsSheet();
    var data = sheet.getDataRange().getValues();
    var active = 0, completed = 0, totalBudget = 0, totalSpend = 0, totalLeads = 0;
    for (var i = 1; i < data.length; i++) {
      var s = String(data[i][7] || '').trim();
      if (s === 'Active') active++;
      else if (s === 'Completed') completed++;
      totalBudget += Number(data[i][4]) || 0;
      totalSpend += Number(data[i][5]) || 0;
      totalLeads += Number(data[i][6]) || 0;
    }
    return { success: true, data: { active: active, completed: completed, total: data.length - 1, totalBudget: totalBudget, totalSpend: totalSpend, totalLeads: totalLeads } };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddCampaign(params) {
  try {
    if (!params.name || !params.channel) {
      return { success: false, message: 'Name and channel are required.' };
    }
    var sheet = _campaignsSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.name, params.channel, params.startDate || '', params.endDate || '',
      Number(params.budget) || 0, Number(params.spend) || 0, Number(params.leads) || 0,
      params.status || 'Planning', params.notes || '', _resolveActor(params), now, now   // A325 — the page never sent createdBy
    ]);
    return { success: true, message: 'Campaign added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateCampaign(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _campaignsSheet();
    if (params.name) sheet.getRange(row, 1).setValue(params.name);
    if (params.channel) sheet.getRange(row, 2).setValue(params.channel);
    if (params.startDate) sheet.getRange(row, 3).setValue(params.startDate);
    if (params.endDate) sheet.getRange(row, 4).setValue(params.endDate);
    if (params.budget !== undefined) sheet.getRange(row, 5).setValue(Number(params.budget));
    if (params.spend !== undefined) sheet.getRange(row, 6).setValue(Number(params.spend));
    if (params.leads !== undefined) sheet.getRange(row, 7).setValue(Number(params.leads));
    if (params.status) sheet.getRange(row, 8).setValue(params.status);
    if (params.notes !== undefined) sheet.getRange(row, 9).setValue(params.notes);
    sheet.getRange(row, 12).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss'));
    return { success: true, message: 'Campaign updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteCampaign(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _campaignsSheet().deleteRow(row);
    return { success: true, message: 'Campaign deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  CONTENT & SOCIAL MEDIA CALENDAR HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetContentCalendar(params) {
  try {
    var sheet = _contentCalendarSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterStatus = (params.status || '').toLowerCase();
    var filterPlatform = (params.platform || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][4] || '');
      var platform = String(data[i][2] || '');
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      if (filterPlatform && platform.toLowerCase() !== filterPlatform) continue;
      results.push({
        rowIndex: i + 1,
        title: String(data[i][0] || ''),
        type: String(data[i][1] || ''),
        platform: platform,
        scheduledDate: String(data[i][3] || ''),
        status: status,
        content: String(data[i][5] || ''),
        notes: String(data[i][6] || ''),
        createdBy: String(data[i][7] || ''),
        createdAt: String(data[i][8] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddContentItem(params) {
  try {
    if (!params.title || !params.type || !params.platform) {
      return { success: false, message: 'Title, type, and platform are required.' };
    }
    var sheet = _contentCalendarSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.title, params.type, params.platform, params.scheduledDate || '',
      params.status || 'Draft', params.content || '', params.notes || '',
      params.createdBy || '', now
    ]);
    return { success: true, message: 'Content item added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateContentItem(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _contentCalendarSheet();
    if (params.title) sheet.getRange(row, 1).setValue(params.title);
    if (params.type) sheet.getRange(row, 2).setValue(params.type);
    if (params.platform) sheet.getRange(row, 3).setValue(params.platform);
    if (params.scheduledDate) sheet.getRange(row, 4).setValue(params.scheduledDate);
    if (params.status) sheet.getRange(row, 5).setValue(params.status);
    if (params.content !== undefined) sheet.getRange(row, 6).setValue(params.content);
    if (params.notes !== undefined) sheet.getRange(row, 7).setValue(params.notes);
    return { success: true, message: 'Content item updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteContentItem(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _contentCalendarSheet().deleteRow(row);
    return { success: true, message: 'Content item deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  ACCREDITATION & COMPLIANCE HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetAccreditations(params) {
  try {
    var sheet = _accreditationsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    var filterStatus = (params.status || '').toLowerCase();

    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][4] || '');
      if (filterStatus && status.toLowerCase() !== filterStatus) continue;
      results.push({
        rowIndex: i + 1,
        name: String(data[i][0] || ''),
        issuingBody: String(data[i][1] || ''),
        dateIssued: String(data[i][2] || ''),
        expiryDate: String(data[i][3] || ''),
        status: status,
        documentLink: String(data[i][5] || ''),
        notes: String(data[i][6] || ''),
        createdAt: String(data[i][7] || ''),
        updatedAt: String(data[i][8] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddAccreditation(params) {
  try {
    if (!params.name || !params.issuingBody) {
      return { success: false, message: 'Name and issuing body are required.' };
    }
    var sheet = _accreditationsSheet();
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss');
    sheet.appendRow([
      params.name, params.issuingBody, params.dateIssued || '',
      params.expiryDate || '', params.status || 'Active',
      params.documentLink || '', params.notes || '', now, now
    ]);
    return { success: true, message: 'Accreditation added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateAccreditation(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    var sheet = _accreditationsSheet();
    if (params.name) sheet.getRange(row, 1).setValue(params.name);
    if (params.issuingBody) sheet.getRange(row, 2).setValue(params.issuingBody);
    if (params.dateIssued) sheet.getRange(row, 3).setValue(params.dateIssued);
    if (params.expiryDate) sheet.getRange(row, 4).setValue(params.expiryDate);
    if (params.status) sheet.getRange(row, 5).setValue(params.status);
    if (params.documentLink !== undefined) sheet.getRange(row, 6).setValue(params.documentLink);
    if (params.notes !== undefined) sheet.getRange(row, 7).setValue(params.notes);
    sheet.getRange(row, 9).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MM/dd/yyyy HH:mm:ss'));
    return { success: true, message: 'Accreditation updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteAccreditation(params) {
  try {
    var row = parseInt(params.rowIndex);
    if (!row || row < 2) return { success: false, message: 'Invalid row index.' };
    _accreditationsSheet().deleteRow(row);
    return { success: true, message: 'Accreditation deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
//  HR ANALYTICS & BIRTHDAY/ANNIVERSARY HANDLERS
// ═══════════════════════════════════════════════════════════════

function handleGetHRAnalytics(params) {
  try {
    var period = params.period || 'month';
    var now = new Date();

    // Employee stats
    var empSheet = _employeesSheet();
    var empData = empSheet.getDataRange().getValues();
    var totalEmp = Math.max(empData.length - 1, 0);
    var deptCounts = {};
    for (var i = 1; i < empData.length; i++) {
      var dept = String(empData[i][2] || 'Unassigned').trim();
      deptCounts[dept] = (deptCounts[dept] || 0) + 1;
    }

    // Recruitment funnel
    var recSheet = _recruitmentSheet();
    var recData = recSheet.getDataRange().getValues();
    var stageCounts = {};
    for (var j = 1; j < recData.length; j++) {
      var stage = String(recData[j][2] || '').trim();
      stageCounts[stage] = (stageCounts[stage] || 0) + 1;
    }

    // Leave stats
    var leaveSheet = _leaveRequestsSheet();
    var leaveData = leaveSheet.getDataRange().getValues();
    var leavePending = 0, leaveApproved = 0;
    for (var k = 1; k < leaveData.length; k++) {
      var ls = String(leaveData[k][6] || '').trim();
      if (ls === 'Pending') leavePending++;
      else if (ls === 'Approved') leaveApproved++;
    }

    // Task completion
    var taskSheet = _hrTasksSheet();
    var taskData = taskSheet.getDataRange().getValues();
    var tDone = 0, tTotal = Math.max(taskData.length - 1, 0);
    for (var m = 1; m < taskData.length; m++) {
      if (String(taskData[m][3] || '').trim() === 'Completed') tDone++;
    }

    // Campaign stats
    var campSheet = _campaignsSheet();
    var campData = campSheet.getDataRange().getValues();
    var activeCampaigns = 0, totalLeads = 0;
    for (var n = 1; n < campData.length; n++) {
      if (String(campData[n][7] || '').trim() === 'Active') activeCampaigns++;
      totalLeads += Number(campData[n][6]) || 0;
    }

    // Grievance stats
    var gSheet = _grievancesSheet();
    var gData = gSheet.getDataRange().getValues();
    var openGrievances = 0;
    for (var p = 1; p < gData.length; p++) {
      var gs = String(gData[p][5] || '').trim();
      if (gs === 'Open' || gs === 'Under Investigation') openGrievances++;
    }

    return {
      success: true,
      data: {
        totalEmployees: totalEmp,
        departmentBreakdown: deptCounts,
        recruitmentFunnel: stageCounts,
        leavePending: leavePending,
        leaveApproved: leaveApproved,
        taskCompletion: { done: tDone, total: tTotal },
        activeCampaigns: activeCampaigns,
        totalLeads: totalLeads,
        openGrievances: openGrievances
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/* A325 — real days to the next occurrence of a month/day, this year or next. "(month − this month) × 30"
   went negative across December→January, so early-January birthdays never showed in late December. */
function _daysUntilNext(month, day, now) {
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var next = new Date(now.getFullYear(), month, day);
  if (next < today) next = new Date(now.getFullYear() + 1, month, day);
  return { days: Math.round((next - today) / 86400000), year: next.getFullYear() };
}

function handleGetBirthdayAnniversary(params) {
  try {
    var sheet = _employeesSheet();
    var data = sheet.getDataRange().getValues();
    var now = new Date();
    var upcoming = [];

    for (var i = 1; i < data.length; i++) {
      var name = String(data[i][0] || '');
      var dateHired = data[i][3];
      // A186 — index 9, not 8. Column I (index 8) is 'Updated At'; Birthdate is column J (index 9).
      // Reading 8 computed every "birthday" from the last-modified timestamp, so any employee
      // edited today was announced as having a birthday today.
      var birthdate = data[i][9]; // Column J — Birthdate

      // Check work anniversary
      if (dateHired) {
        var hd = new Date(dateHired);
        if (!isNaN(hd.getTime())) {
          var hMonth = hd.getMonth();
          var hDay = hd.getDate();
          var hNext = _daysUntilNext(hMonth, hDay, now), daysDiff = hNext.days;
          var years = hNext.year - hd.getFullYear();
          if (daysDiff >= 0 && daysDiff <= 30 && years >= 1) {
            upcoming.push({ name: name, type: 'Anniversary', date: (hMonth + 1) + '/' + hDay, detail: years + ' year(s)', daysAway: daysDiff });
          }
        }
      }

      // Check birthday
      if (birthdate) {
        var bd = new Date(birthdate);
        if (!isNaN(bd.getTime())) {
          var bMonth = bd.getMonth();
          var bDay = bd.getDate();
          var bDiff = _daysUntilNext(bMonth, bDay, now).days;
          if (bDiff >= 0 && bDiff <= 30) {
            upcoming.push({ name: name, type: 'Birthday', date: (bMonth + 1) + '/' + bDay, detail: '', daysAway: bDiff });
          }
        }
      }
    }

    upcoming.sort(function(a, b) { return a.daysAway - b.daysAway; });
    return { success: true, data: upcoming };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════
// NEW HANDLERS: My Daily Reports, Quotation Notifications,
//               PR-Quotation Linkage, Accounting Report,
//               All Daily Reports Aggregation
// ═══════════════════════════════════════════════════════

// ─── ACTION: getMyDailyReports (sales agent's own report history) ──
function handleGetMyDailyReports(params) {
  try {
    var agentName = params.agentName || '';
    if (!agentName) return { success: false, message: 'agentName required' };

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var reportSheet = ss.getSheetByName('Daily Reports');
    if (!reportSheet) return { success: true, data: [] };

    var rData = reportSheet.getDataRange().getValues();
    var reports = [];

    for (var i = 1; i < rData.length; i++) {
      var rowAgent = String(rData[i][1]).trim();
      if (rowAgent.toLowerCase() !== agentName.toLowerCase()) continue;

      var parsedDate = parseSheetDate(rData[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();

      var callDetails = [];
      try { callDetails = JSON.parse(String(rData[i][9] || '[]')); } catch (e) {}
      var leadsEmailDetails = [];
      try { leadsEmailDetails = JSON.parse(String(rData[i][10] || '[]')); } catch (e) {}
      var followUpEmailDetails = [];
      try { followUpEmailDetails = JSON.parse(String(rData[i][11] || '[]')); } catch (e) {}
      var urgentIssues = [];
      try { urgentIssues = JSON.parse(String(rData[i][12] || '[]')); } catch (e) {}

      reports.push({
        date: rowDate,
        quotationsSent: parseInt(rData[i][2]) || 0,
        prsSent: parseInt(rData[i][3]) || 0,
        leadsEmails: parseInt(rData[i][4]) || 0,
        followUpEmails: parseInt(rData[i][5]) || 0,
        totalCalls: parseInt(rData[i][6]) || 0,
        successfulCalls: parseInt(rData[i][7]) || 0,
        unsuccessfulCalls: parseInt(rData[i][8]) || 0,
        callDetails: callDetails,
        leadsEmailDetails: leadsEmailDetails,
        followUpEmailDetails: followUpEmailDetails,
        urgentIssues: urgentIssues,
        submittedAt: String(rData[i][13] || ''),
        otherTask: String(rData[i][15] || '')
      });
    }

    // Sort by date descending
    reports.sort(function(a, b) { return a.date > b.date ? -1 : a.date < b.date ? 1 : 0; });

    return { success: true, data: reports };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: linkPRToQuotation (auto-update PR status by RFQ match) ──
function handleLinkPRToQuotation(params) {
  try {
    var rfqNo = String(params.rfqNo || '').trim();
    var prSheetId = params.prSheetId || '';
    var quotationRef = params.quotationRef || '';
    if (!rfqNo || !prSheetId) return { success: false, message: 'rfqNo and prSheetId required' };

    var pSheet = SpreadsheetApp.openById(prSheetId).getSheets()[0];
    var pData = pSheet.getDataRange().getValues();
    var updated = 0;

    for (var j = 1; j < pData.length; j++) {
      var rowRef = String(pData[j][2] || '').trim(); // col C = RFQ/reference number
      if (rowRef.toLowerCase() !== rfqNo.toLowerCase()) continue;

      var currentStatus = String(pData[j][10] || '').trim();
      // Don't overwrite if already Approved or Quoted
      if (currentStatus === 'Approved' || currentStatus === 'Quoted') continue;

      pSheet.getRange(j + 1, 11).setValue('Quoted'); // col K = status (index 10, 1-based = 11)
      updated++;
    }

    return { success: true, updatedCount: updated, quotationRef: quotationRef };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: submitAccountingDailyReport ──────────────────────
function handleSubmitAccountingDailyReport(params) {
  try {
    var accountantName = params.accountantName || '';
    if (!accountantName) return { success: false, message: 'Accountant name is required.' };

    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var sheet = ss.getSheetByName('Accounting Daily Reports');

    if (!sheet) {
      sheet = ss.insertSheet('Accounting Daily Reports');
      sheet.appendRow([
        'Date', 'Accountant Name', 'Payments Processed', 'Invoices Issued',
        'Collections Received', 'Bank Reconciliation', 'Expenses Processed',
        'Other Tasks', 'Submitted At', 'Snapshot Data', 'Notes'
      ]);
    } else {
      if (sheet.getLastColumn() < 10) sheet.getRange(1, 10).setValue('Snapshot Data');
      if (sheet.getLastColumn() < 11) sheet.getRange(1, 11).setValue('Notes');
    }

    var snapshotData = params.snapshotData || '';
    var notes = params.notes || '';

    // Duplicate check
    var todayStr = formatDate(new Date());
    var rData = sheet.getDataRange().getValues();
    for (var i = 1; i < rData.length; i++) {
      var parsedDate = parseSheetDate(rData[i][0]);
      var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
      var rowName = String(rData[i][1]).trim();
      if (rowDate === todayStr && rowName.toLowerCase() === accountantName.toLowerCase()) {
        return { success: false, message: 'You have already submitted a report for today.' };
      }
    }

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    sheet.appendRow([
      todayStr, accountantName,
      params.paymentsProcessed || '[]',
      params.invoicesIssued || '[]',
      params.collectionsReceived || '[]',
      params.bankReconciliation || '',
      params.expensesProcessed || '[]',
      params.otherTasks || '',
      now,
      snapshotData,
      notes
    ]);

    return { success: true, message: 'Accounting daily report submitted successfully.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getAccountingDailyReports ────────────────────────
function handleGetAccountingDailyReports(params) {
  try {
    var filterDate = params.date || '';
    var filterName = params.accountantName || '';
    var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    var sheet = ss.getSheetByName('Accounting Daily Reports');

    var reports = {};
    if (sheet) {
      var rData = sheet.getDataRange().getValues();
      for (var i = 1; i < rData.length; i++) {
        var parsedDate = parseSheetDate(rData[i][0]);
        var rowDate = parsedDate ? formatDate(parsedDate) : String(rData[i][0]).trim();
        var rowName = String(rData[i][1]).trim();

        if (filterDate && rowDate !== filterDate) continue;
        if (filterName && rowName.toLowerCase() !== filterName.toLowerCase()) continue;

        var payments = [];
        try { payments = JSON.parse(String(rData[i][2] || '[]')); } catch (e) {}
        var invoices = [];
        try { invoices = JSON.parse(String(rData[i][3] || '[]')); } catch (e) {}
        var collections = [];
        try { collections = JSON.parse(String(rData[i][4] || '[]')); } catch (e) {}
        var expenses = [];
        try { expenses = JSON.parse(String(rData[i][6] || '[]')); } catch (e) {}

        reports[rowName.toLowerCase()] = {
          date: rowDate,
          accountantName: rowName,
          submitted: true,
          paymentsProcessed: payments,
          invoicesIssued: invoices,
          collectionsReceived: collections,
          bankReconciliation: String(rData[i][5] || ''),
          expensesProcessed: expenses,
          otherTasks: String(rData[i][7] || ''),
          submittedAt: String(rData[i][8] || ''),
          snapshotData: String(rData[i][9] || ''),
          notes: String(rData[i][10] || '')
        };
      }
    }

    // When called without filter (from getAllDailyReports), return all accounting users
    if (!filterName) {
      var usersSheet = ss.getSheets()[0];
      var usersData = usersSheet.getDataRange().getValues();
      var results = [];
      for (var j = 1; j < usersData.length; j++) {
        var role = String(usersData[j][2]).trim().toLowerCase();
        if (role !== 'accounting') continue;
        var fullName = String(usersData[j][3]).trim();
        var key = fullName.toLowerCase();
        if (reports[key]) {
          results.push(reports[key]);
        } else {
          results.push({ accountantName: fullName, submitted: false });
        }
      }
      return { success: true, data: results };
    }

    var results = [];
    for (var k in reports) { results.push(reports[k]); }
    return { success: true, data: reports };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getAllDailyReports (management dashboard aggregation) ──
function handleGetAllDailyReports(params) {
  try {
    var requestedDate = params.date || formatDate(new Date());

    // Sales reports
    var salesResult = handleGetDailyReports({ date: requestedDate });
    var salesData = salesResult.success ? salesResult.data : [];

    // Admin reports
    var adminResult = handleGetAdminDailyReports({ date: requestedDate });
    var adminData = adminResult.success ? adminResult.data : [];

    // HR reports
    var hrResult = handleGetHRDailyReports({ date: requestedDate });
    var hrData = hrResult.success ? hrResult.data : [];

    // Accounting reports
    var accountingResult = handleGetAccountingDailyReports({ date: requestedDate });
    var accountingData = accountingResult.success ? accountingResult.data : [];

    return {
      success: true,
      date: requestedDate,
      sales: { data: salesData },
      admin: { data: adminData },
      hr: { data: hrData },
      accounting: { data: accountingData }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════
// MRO/MI QUEUE — Admin read-only view
// ═══════════════════════════════════════════════════

function handleGetAllMROs(params) {
  try {
    if (!MRO_SHEET_ID) throw new Error('MRO_SHEET_ID is not configured in Code.gs');
    var ss = SpreadsheetApp.openById(MRO_SHEET_ID);
    var sheet = ss.getSheets()[0]; // first tab
    var data = sheet.getDataRange().getValues();
    var display = sheet.getDataRange().getDisplayValues();
    var allRows = [];

    for (var j = 1; j < data.length; j++) {
      if (!data[j][0] && !data[j][2]) continue; // skip blank rows
      allRows.push({
        vendorName: String(data[j][0] || ''),
        receivingDate: data[j][1] ? (function(v) { try { return Utilities.formatDate(new Date(v), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e) { return String(v); } })(data[j][1]) : '',
        salesInvoice: display[j][2] || '',
        purchaseOrderNo: display[j][3] || '',
        modelNo: display[j][4] || '',
        itemDescription: String(data[j][5] || ''),
        quantity: data[j][6] || 0,
        remarks: String(data[j][7] || ''),
        receivedBy: String(data[j][8] || ''),
        driveLink: String(data[j][9] || '')
      });
    }

    allRows.sort(function(a, b) { return (b.receivingDate || '').localeCompare(a.receivingDate || ''); });
    return { success: true, data: allRows };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleGetAllMIs(params) {
  try {
    var ss = SpreadsheetApp.openById(INVENTORY_SHEET_ID_FOR_VIEWER);
    var sheet = ss.getSheetByName('Issuance');
    if (!sheet) return { success: true, data: [] };

    var data = sheet.getDataRange().getValues();
    var display = sheet.getDataRange().getDisplayValues();
    var allRows = [];
    for (var j = 1; j < data.length; j++) {
      if (!data[j][0] && !data[j][2]) continue;
      allRows.push({
        issuanceDate: data[j][0] ? (function() { try { return Utilities.formatDate(new Date(data[j][0]), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch(e) { return String(data[j][0]); } })() : '',
        recipientName: String(data[j][1] || ''),
        issuanceNo: display[j][2] || '',
        requisitionNo: display[j][3] || '',
        modelNo: display[j][4] || '',
        itemDescription: String(data[j][5] || ''),
        quantity: data[j][6] || 0,
        remarks: String(data[j][7] || ''),
        issuedBy: String(data[j][8] || ''),
        driveLink: String(data[j][9] || '')
      });
    }

    allRows.sort(function(a, b) { return (b.issuanceDate || '').localeCompare(a.issuanceDate || ''); });
    return { success: true, data: allRows };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════
// COLLECTIONS (Accounts Receivable)
// ═══════════════════════════════════════════════════

function _getCollectionsSheet() {
  var ss = SpreadsheetApp.openById(COLLECTIONS_SHEET_ID);
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === COLLECTIONS_SHEET_GID) return sheets[i];
  }
  return sheets[0]; // fallback to first sheet
}

function _fmtDate(val) {
  if (!val) return '';
  try {
    return Utilities.formatDate(new Date(val), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  } catch (e) { return String(val); }
}

function _stripPeso(val) {
  return parseFloat(String(val || '').replace(/[₱,\s]/g, '')) || 0;
}

function handleGetCollections(params) {
  try {
    var sheet = _getCollectionsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!r[0] && !r[2] && !r[4]) continue; // skip blank rows
      results.push({
        rowIndex: i + 1,
        invoiceNo:      String(r[0] || ''),
        drNo:           String(r[1] || ''),
        date:           _fmtDate(r[2]),
        customerId:     String(r[3] || ''),
        companyName:    String(r[4] || ''),
        poNo:           String(r[5] || ''),
        dateReceived:   _fmtDate(r[6]),
        paymentTerms:   String(r[7] || ''),
        invoiceAmount:  _stripPeso(r[8]),
        netOfVat:       _stripPeso(r[9]),
        vat:            _stripPeso(r[10]),
        ewt:            _stripPeso(r[11]),
        totalAmountDue: _stripPeso(r[12]),
        dueDate:        _fmtDate(r[13]),
        dateCollected:  _fmtDate(r[14]),
        amountReceived: _stripPeso(r[15]),
        soNo:             String(r[17] || ''),
        siDate:           _fmtDate(r[18]),
        lastFollowUpDate: _fmtDate(r[19]),
        remarks:          String(r[20] || ''),
        notes:            String(r[21] || '')
      });
    }
    results.sort(function(a, b) { return (b.date || '').localeCompare(a.date || ''); });
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleAddCollection(params) {
  try {
    var sheet = _getCollectionsSheet();
    var invoiceAmt = parseFloat(params.invoiceAmount) || 0;
    var netOfVat   = parseFloat(params.netOfVat)      || (invoiceAmt ? Math.round(invoiceAmt / 1.12 * 100) / 100 : 0);
    var vat        = parseFloat(params.vat)           || (invoiceAmt - netOfVat);
    var ewt        = parseFloat(params.ewt)           || (netOfVat * 0.01);
    var totalDue   = parseFloat(params.totalAmountDue) || (invoiceAmt - ewt);
    sheet.appendRow([
      params.invoiceNo      || '',
      params.drNo           || '',
      params.date           || '',
      params.customerId     || '',
      params.companyName    || '',
      params.poNo           || '',
      params.dateReceived   || '',
      params.paymentTerms   || '',
      invoiceAmt,
      netOfVat,
      vat,
      ewt,
      totalDue,
      params.dueDate        || '',
      params.dateCollected  || '',
      parseFloat(params.amountReceived) || 0,
      '',
      params.soNo             || '',
      params.siDate           || '',
      params.lastFollowUpDate || '',
      params.remarks          || '',
      params.notes            || ''
    ]);
    _writeCreatedBy(sheet, params.createdBy);
    _logActivity(_resolveActor(params), 'added', 'collection',
      params.invoiceNo || '',
      'Invoice ' + (params.invoiceNo || '—') + ' — ' + (params.companyName || ''),
      invoiceAmt);
    return { success: true, message: 'Collection record added.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleDeleteCollection(params) {
  try {
    var sheet = _getCollectionsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) throw new Error('Invalid row index.');
    var stale = _staleRow(sheet, rowIndex, [1], params.expectKey); if (stale) return { success: false, message: stale };   // A325
    var inv = ''; var co = ''; var amt = 0;
    try {
      var r = sheet.getRange(rowIndex, 1, 1, 16).getValues()[0];
      inv = String(r[0] || ''); co = String(r[4] || ''); amt = _stripPeso(r[8]);
    } catch (_) {}
    sheet.deleteRow(rowIndex);
    _logActivity(_resolveActor(params), 'deleted', 'collection', inv, 'Invoice ' + inv + ' — ' + co, amt);
    return { success: true, message: 'Record deleted.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function handleUpdateCollection(params) {
  try {
    var sheet = _getCollectionsSheet();
    var rowIndex = parseInt(params.rowIndex);
    if (!rowIndex || rowIndex < 2) throw new Error('Invalid row index.');
    var stale = _staleRow(sheet, rowIndex, [1], params.expectKey); if (stale) return { success: false, message: stale };   // A325

    var COLS = 22; // A..V
    var existing = sheet.getRange(rowIndex, 1, 1, COLS).getValues()[0];

    function pick(key, idx, isNum) {
      if (params[key] === undefined || params[key] === null || params[key] === '') return existing[idx];
      return isNum ? (parseFloat(params[key]) || 0) : params[key];
    }

    var hasAmt = params.invoiceAmount !== undefined && params.invoiceAmount !== '';
    var invoiceAmt = hasAmt ? (parseFloat(params.invoiceAmount) || 0) : _stripPeso(existing[8]);
    var netOfVat   = (params.netOfVat !== undefined && params.netOfVat !== '') ? parseFloat(params.netOfVat)
                      : (hasAmt ? Math.round(invoiceAmt / 1.12 * 100) / 100 : _stripPeso(existing[9]));
    var vat        = (params.vat !== undefined && params.vat !== '') ? parseFloat(params.vat)
                      : (hasAmt ? (invoiceAmt - netOfVat) : _stripPeso(existing[10]));
    var ewt        = (params.ewt !== undefined && params.ewt !== '') ? parseFloat(params.ewt)
                      : (hasAmt ? (netOfVat * 0.01) : _stripPeso(existing[11]));
    var totalDue   = (params.totalAmountDue !== undefined && params.totalAmountDue !== '') ? parseFloat(params.totalAmountDue)
                      : (hasAmt ? (invoiceAmt - ewt) : _stripPeso(existing[12]));

    var row = [
      pick('invoiceNo', 0),
      pick('drNo', 1),
      pick('date', 2),
      pick('customerId', 3),
      pick('companyName', 4),
      pick('poNo', 5),
      pick('dateReceived', 6),
      pick('paymentTerms', 7),
      invoiceAmt, netOfVat, vat, ewt, totalDue,
      pick('dueDate', 13),
      pick('dateCollected', 14),
      pick('amountReceived', 15, true),
      existing[16] || '',
      pick('soNo', 17),
      pick('siDate', 18),
      pick('lastFollowUpDate', 19),
      pick('remarks', 20),
      pick('notes', 21)
    ];
    sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);

    // Classify update: AR Aging follow-up if lastFollowUpDate or remarks changed,
    // otherwise generic update.
    var action = 'updated';
    var entityType = 'collection';
    var isFollowUp = (params.lastFollowUpDate && params.lastFollowUpDate !== _fmtDate(existing[19])) ||
                     (params.remarks && params.remarks !== existing[20]);
    if (isFollowUp && (!hasAmt || invoiceAmt === _stripPeso(existing[8]))) {
      action = 'followed_up';
      entityType = 'ar_aging';
    }
    _logActivity(_resolveActor(params), action, entityType,
      row[0] || '',
      'Invoice ' + (row[0] || '—') + ' — ' + (row[4] || ''),
      invoiceAmt);

    return { success: true, message: 'Collection record updated.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getClientProfitReport ──────────────────────────────
function handleGetClientProfitReport(params) {
  try {
    var month = String(params.month || ''); // 'YYYY-MM'
    var sheet = _ordersSheet();
    var data = sheet.getDataRange().getValues();
    var orders = [];

    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var o = _parseOrderRow(data[i], i + 1);
      if (month && !o.date.startsWith(month)) continue;

      var totalCOGS = o.purchaseCostPHP + o.shippingCost + o.dutiesTaxes + o.deliveryCost;
      var grossProfit = o.sellingPrice - totalCOGS;

      orders.push({
        date:            o.date,
        orderNumber:     o.orderNumber,
        client:          o.client,
        sales:           o.sellingPrice,
        purchaseCostPHP: o.purchaseCostPHP,
        shippingCost:    o.shippingCost,
        dutiesTaxes:     o.dutiesTaxes,
        deliveryCost:    o.deliveryCost,
        totalCOGS:       totalCOGS,
        grossProfit:     grossProfit
      });
    }

    var totalGrossProfit = orders.reduce(function(s, o) { return s + o.grossProfit; }, 0);
    return { success: true, data: orders, totalGrossProfit: totalGrossProfit };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── Profit Reports sheet ────────────────────────────────────────
function _profitReportsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Profit Reports', [
    'Report ID', 'Report Date', 'Client', 'SO No', 'Sales',
    'COGS Type', 'Purchase of Goods', 'Bank Svc Charge (COGS)',
    'Duties & Taxes', 'Bank Svc Charge (Shipping)',
    'Shipping Company', 'Shipping Cost', 'Local Charges',
    'Delivery to Office', 'Delivery to Client',
    'Total COGS', 'Gross Profit', 'SO Date'
  ]);
}

// ─── ACTION: saveProfitReport ────────────────────────────────────
function handleSaveProfitReport(params) {
  try {
    var sheet = _profitReportsSheet();
    var reportId   = params.reportId   || Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyyMMdd-HHmmss');
    var reportDate = params.reportDate || formatDate(new Date());
    var entries    = JSON.parse(params.entries || '[]');

    entries.forEach(function(e) {
      sheet.appendRow([
        reportId, reportDate, e.customerName, e.soNo,
        parseFloat(e.sales)                    || 0,
        e.cogsType || 'local',
        parseFloat(e.purchaseOfGoods)          || 0,
        parseFloat(e.bankServiceChargeCOGS)    || 0,
        parseFloat(e.dutiesAndTaxes)           || 0,
        parseFloat(e.bankServiceChargeShipping)|| 0,
        e.shippingCompany || '',
        parseFloat(e.shippingCost)             || 0,
        parseFloat(e.localCharges)             || 0,
        parseFloat(e.deliveryToOffice)         || 0,
        parseFloat(e.deliveryToClient)         || 0,
        parseFloat(e.totalCOGS)               || 0,
        parseFloat(e.grossProfit)             || 0,
        e.soDate || reportDate
      ]);
    });

    _logActivity(_resolveActor(params), 'added', 'profit_report', reportId,
      'Profit Report ' + reportId + ' — ' + entries.length + ' entries', 0);

    return { success: true, reportId: reportId };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: getProfitReports ────────────────────────────────────
function handleGetProfitReports(params) {
  try {
    var sheet = _profitReportsSheet();
    var data  = sheet.getDataRange().getValues();
    var map   = {};
    var order = [];

    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var id = String(data[i][0]);
      if (!map[id]) {
        map[id] = { reportId: id, reportDate: String(data[i][1]), entries: [] };
        order.push(id);
      }
      map[id].entries.push({
        customerName:             String(data[i][2]  || ''),
        soNo:                     String(data[i][3]  || ''),
        sales:                    parseFloat(data[i][4])  || 0,
        cogsType:                 String(data[i][5]  || 'local'),
        purchaseOfGoods:          parseFloat(data[i][6])  || 0,
        bankServiceChargeCOGS:    parseFloat(data[i][7])  || 0,
        dutiesAndTaxes:           parseFloat(data[i][8])  || 0,
        bankServiceChargeShipping:parseFloat(data[i][9])  || 0,
        shippingCompany:          String(data[i][10] || ''),
        shippingCost:             parseFloat(data[i][11]) || 0,
        localCharges:             parseFloat(data[i][12]) || 0,
        deliveryToOffice:         parseFloat(data[i][13]) || 0,
        deliveryToClient:         parseFloat(data[i][14]) || 0,
        totalCOGS:                parseFloat(data[i][15]) || 0,
        grossProfit:              parseFloat(data[i][16]) || 0,
        soDate:                   String(data[i][17] || data[i][1] || '')
      });
    }

    // newest first
    var sorted = order.reverse().map(function(id) { return map[id]; });

    // Deduplicate: for each soNo, keep only the best entry across all reports.
    // "Best" = has actual COGS data (totalCOGS > 0). If multiple have COGS data,
    // keep the one from the newest report. If all are zero, keep the newest.
    // The entry stays in whichever report originally contained it — we just remove
    // the duplicate occurrences from older/inferior reports.

    // Step 1: find the "winning" reportId for each soNo
    var soWinner = {}; // soNo -> reportId that should display it
    sorted.forEach(function(report) {
      report.entries.forEach(function(e) {
        var key = e.soNo;
        if (!key) return;
        if (!soWinner[key]) {
          // First time we see this SO (sorted newest-first), tentatively assign it
          soWinner[key] = { reportId: report.reportId, hasCogs: e.totalCOGS > 0 };
        } else if (!soWinner[key].hasCogs && e.totalCOGS > 0) {
          // Current winner has no COGS but this older entry does — upgrade to this one
          soWinner[key] = { reportId: report.reportId, hasCogs: true };
        }
        // Otherwise: keep the already-assigned winner (newer or has COGS)
      });
    });

    // Step 2: filter each report to only the entries it "won"
    var result = [];
    sorted.forEach(function(report) {
      var uniqueEntries = report.entries.filter(function(e) {
        return e.soNo && soWinner[e.soNo] && soWinner[e.soNo].reportId === report.reportId;
      });
      if (uniqueEntries.length > 0) {
        result.push({ reportId: report.reportId, reportDate: report.reportDate, entries: uniqueEntries });
      }
    });

    return { success: true, data: result };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: updateProfitReportEntry ─────────────────────────────
function handleUpdateProfitReportEntry(params) {
  try {
    var sheet    = _profitReportsSheet();
    var data     = sheet.getDataRange().getValues();
    var reportId = String(params.reportId || '');
    var soNo     = String(params.soNo     || '');
    var e        = JSON.parse(params.entry || '{}');

    var cogs = (parseFloat(e.purchaseOfGoods) || 0) +
               (parseFloat(e.deliveryToOffice) || 0) +
               (parseFloat(e.deliveryToClient) || 0);
    if (e.cogsType === 'international') {
      cogs += (parseFloat(e.bankServiceChargeCOGS)    || 0) +
              (parseFloat(e.dutiesAndTaxes)           || 0) +
              (parseFloat(e.bankServiceChargeShipping)|| 0) +
              (parseFloat(e.shippingCost)             || 0) +
              (parseFloat(e.localCharges)             || 0);
    }
    var grossProfit = (parseFloat(e.sales) || 0) - cogs;
    var updated = 0;

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) !== reportId || String(data[i][3]) !== soNo) continue;
      var row = i + 1;
      sheet.getRange(row, 5).setValue(parseFloat(e.sales)                    || 0);
      sheet.getRange(row, 6).setValue(e.cogsType || 'local');
      sheet.getRange(row, 7).setValue(parseFloat(e.purchaseOfGoods)          || 0);
      sheet.getRange(row, 8).setValue(parseFloat(e.bankServiceChargeCOGS)    || 0);
      sheet.getRange(row, 9).setValue(parseFloat(e.dutiesAndTaxes)           || 0);
      sheet.getRange(row,10).setValue(parseFloat(e.bankServiceChargeShipping)|| 0);
      sheet.getRange(row,11).setValue(e.shippingCompany || '');
      sheet.getRange(row,12).setValue(parseFloat(e.shippingCost)             || 0);
      sheet.getRange(row,13).setValue(parseFloat(e.localCharges)             || 0);
      sheet.getRange(row,14).setValue(parseFloat(e.deliveryToOffice)         || 0);
      sheet.getRange(row,15).setValue(parseFloat(e.deliveryToClient)         || 0);
      sheet.getRange(row,16).setValue(cogs);
      sheet.getRange(row,17).setValue(grossProfit);
      sheet.getRange(row,18).setValue(e.soDate || '');
      updated++;
    }
    _logActivity(_resolveActor(params), 'updated', 'profit_report', reportId,
      'SO ' + soNo + ' — ' + (e.customerName || '') + ' (report ' + reportId + ')',
      parseFloat(e.sales) || 0);
    return { success: true, updated: updated };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
// SHIPMENT MONITORING
// ═══════════════════════════════════════════════════════════════

function _shipmentSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sh = ss.getSheetByName('Shipment Monitoring');
  if (!sh) {
    sh = ss.insertSheet('Shipment Monitoring');
    sh.appendRow([
      'Shipment ID', 'PO No', 'Client', 'Clients PO', 'HI-ESCORP PO',
      'Principal', 'Item', 'Mode', 'Shipment Date', 'ETD', 'ETA',
      'AWB', 'Logistics', 'Freight-In', 'Import Duties', 'Customs/Brokerage',
      'Handling', 'Delivery Expense', 'Date Arrived',
      'Total Amount', 'Amount Paid', 'Balance', 'Date of Payment',
      'Payment Status', 'Payment Method',
      'Sales Invoice', 'Delivery Receipt',
      'Status', 'Remarks', 'Created Date', 'Linked SOs', 'Documents', 'Stages'
    ]);
  } else {
    // Ensure Linked SOs column exists for older sheets
    var existingHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    if (existingHeaders.indexOf('Linked SOs') < 0) {
      sh.getRange(1, sh.getLastColumn() + 1).setValue('Linked SOs');
    }
    // Ensure Documents column exists
    existingHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    if (existingHeaders.indexOf('Documents') < 0) {
      sh.getRange(1, sh.getLastColumn() + 1).setValue('Documents');
    }
    // Ensure Stages column exists
    existingHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    if (existingHeaders.indexOf('Stages') < 0) {
      sh.getRange(1, sh.getLastColumn() + 1).setValue('Stages');
    }
  }
  return sh;
}

// ─── ACTION: getShipments ────────────────────────────────────
function handleGetShipments(params) {
  try {
    var sheet = _shipmentSheet();
    var data = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };

    var headers = data[0].map(function(h) { return String(h).trim(); });
    var filterPoNo   = String(params.poNo   || '').toLowerCase();
    var filterStatus = String(params.status || '').toLowerCase();
    var filterClient = String(params.client || '').toLowerCase();

    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0] && !row[1]) continue;

      var rec = {};
      headers.forEach(function(h, idx) { rec[h] = row[idx]; });

      if (filterPoNo   && String(rec['PO No']  || '').toLowerCase().indexOf(filterPoNo)   < 0) continue;
      if (filterStatus && String(rec['Status'] || '').toLowerCase().indexOf(filterStatus) < 0) continue;
      if (filterClient && String(rec['Client'] || '').toLowerCase().indexOf(filterClient) < 0) continue;

      var dateCols = ['Shipment Date','ETD','ETA','Date Arrived','Date of Payment','Created Date'];
      dateCols.forEach(function(col) {
        if (rec[col] instanceof Date) rec[col] = formatDate(rec[col]);
        else rec[col] = String(rec[col] || '');
      });

      results.push({
        shipmentId:      String(rec['Shipment ID']        || ''),
        poNo:            String(rec['PO No']              || ''),
        client:          String(rec['Client']             || ''),
        clientsPO:       String(rec['Clients PO']         || ''),
        hiescorpPO:      String(rec['HI-ESCORP PO']       || ''),
        principal:       String(rec['Principal']          || ''),
        item:            String(rec['Item']               || ''),
        mode:            String(rec['Mode']               || ''),
        shipmentDate:    String(rec['Shipment Date']      || ''),
        etd:             String(rec['ETD']                || ''),
        eta:             String(rec['ETA']                || ''),
        awb:             String(rec['AWB']                || ''),
        logistics:       String(rec['Logistics']          || ''),
        freightIn:       rec['Freight-In']                || '',
        importDuties:    rec['Import Duties']             || '',
        brokerage:       rec['Customs/Brokerage']         || '',
        handling:        rec['Handling']                  || '',
        deliveryExpense: rec['Delivery Expense']          || '',
        dateArrived:     String(rec['Date Arrived']       || ''),
        totalAmount:     rec['Total Amount']              || '',
        amountPaid:      rec['Amount Paid']               || '',
        balance:         rec['Balance']                   || '',
        dateOfPayment:   String(rec['Date of Payment']    || ''),
        paymentStatus:   String(rec['Payment Status']     || ''),
        paymentMethod:   String(rec['Payment Method']     || ''),
        salesInvoice:    String(rec['Sales Invoice']      || ''),
        deliveryReceipt: String(rec['Delivery Receipt']   || ''),
        status:          String(rec['Status']             || 'Pending'),
        remarks:         String(rec['Remarks']            || ''),
        createdDate:     String(rec['Created Date']       || ''),
        linkedSOs:       String(rec['Linked SOs']         || ''),
        documents:       String(rec['Documents']          || '{}'),
        stages:          String(rec['Stages']             || '{}')
      });
    }

    results.sort(function(a, b) {
      return String(b.createdDate).localeCompare(String(a.createdDate));
    });

    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: saveShipment ────────────────────────────────────
function handleSaveShipment(params) {
  try {
    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var shipmentId = String(params.shipmentId || '').trim();
    var dateStr = formatDate(new Date());

    function colIdx(name) { return headers.indexOf(name); }  // 0-based
    function colNo(name)  { return colIdx(name) + 1; }       // 1-based for getRange

    var fields = {
      'Mode':              params.mode            || '',
      'Shipment Date':     params.shipmentDate    || '',
      'ETD':               params.etd             || '',
      'ETA':               params.eta             || '',
      'AWB':               params.awb             || '',
      'Logistics':         params.logistics       || '',
      'Freight-In':        params.freightIn       || '',
      'Import Duties':     params.importDuties    || '',
      'Customs/Brokerage': params.brokerage       || '',
      'Handling':          params.handling        || '',
      'Delivery Expense':  params.deliveryExpense || '',
      'Date Arrived':      params.dateArrived     || '',
      'Total Amount':      params.totalAmount     || '',
      'Amount Paid':       params.amountPaid      || '',
      'Balance':           params.balance         || '',
      'Date of Payment':   params.dateOfPayment   || '',
      'Payment Status':    params.paymentStatus   || '',
      'Payment Method':    params.paymentMethod   || '',
      'Sales Invoice':     params.salesInvoice    || '',
      'Delivery Receipt':  params.deliveryReceipt || '',
      'Status':            params.status          || 'Pending',
      'Remarks':           params.remarks         || '',
      'Clients PO':        params.clientsPO       || '',
      'HI-ESCORP PO':      params.hiescorpPO      || '',
      'Principal':         params.principal       || '',
      'Item':              params.item            || '',
      'Linked SOs':        params.linkedSOs       || ''
    };
    // A325 — the request key behind each column: an update writes only the fields it was sent
    var FIELD_KEYS = {
      'Mode': 'mode',
      'Shipment Date': 'shipmentDate',
      'ETD': 'etd',
      'ETA': 'eta',
      'AWB': 'awb',
      'Logistics': 'logistics',
      'Freight-In': 'freightIn',
      'Import Duties': 'importDuties',
      'Customs/Brokerage': 'brokerage',
      'Handling': 'handling',
      'Delivery Expense': 'deliveryExpense',
      'Date Arrived': 'dateArrived',
      'Total Amount': 'totalAmount',
      'Amount Paid': 'amountPaid',
      'Balance': 'balance',
      'Date of Payment': 'dateOfPayment',
      'Payment Status': 'paymentStatus',
      'Payment Method': 'paymentMethod',
      'Sales Invoice': 'salesInvoice',
      'Delivery Receipt': 'deliveryReceipt',
      'Status': 'status',
      'Remarks': 'remarks',
      'Clients PO': 'clientsPO',
      'HI-ESCORP PO': 'hiescorpPO',
      'Principal': 'principal',
      'Item': 'item',
      'Linked SOs': 'linkedSOs'
    };

    if (shipmentId) {
      // Update existing record — diff fields first
      var updated = false;
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]) === shipmentId) {
          var rowNum = i + 1;

          // Capture old values for history diff
          var histEvents = [];
          var changedFields = [];
          Object.keys(fields).forEach(function(name) {
            var c = colIdx(name);
            if (c < 0) return;
            // A325 — a field the request did not carry keeps its value: the admin Edit modal has no cost
            // inputs, and saving it blanked Freight-In, Duties, Brokerage, Handling, Delivery and Balance
            // (and reset an unsent Status to Pending)
            if (params[FIELD_KEYS[name]] === undefined || params[FIELD_KEYS[name]] === null) return;
            var oldVal = String(data[i][c]).trim();
            var newVal = String(fields[name]).trim();
            if (oldVal !== newVal) {
              changedFields.push(name);
              histEvents.push({
                shipmentId: shipmentId,
                eventType:  'FIELD_CHANGE',
                fieldName:  _HISTORY_FIELD_MAP[name] || name,
                oldValue:   oldVal,
                newValue:   newVal,
                actorName:  String(params.user || _resolveActor(params) || ''),
                source:     'ui_edit',
              });
            }
            sheet.getRange(rowNum, c + 1).setValue(fields[name]);
          });

          updated = true;
          // Record history events after successful write
          if (histEvents.length) _recordHistoryEventsBatch(histEvents);
          // Activity log (per-user daily report)
          if (changedFields.length) {
            var clientName = String(data[i][2] || params.client || '');
            var poNoVal = String(data[i][1] || params.poNo || '');
            var totalAmt = parseFloat(params.totalAmount || data[i][19]) || 0;
            var summary = 'Updated ' + changedFields.slice(0, 4).join(', ') +
              (changedFields.length > 4 ? ' +' + (changedFields.length - 4) + ' more' : '') +
              (clientName ? ' · ' + clientName : '') +
              (poNoVal ? ' · PO ' + poNoVal : '');
            _logActivity(_resolveActor(params) || String(params.user || ''),
              'updated', 'shipment', shipmentId, summary, totalAmt);
          }
          break;
        }
      }
      if (!updated) return { success: false, message: 'Shipment not found.' };
    } else {
      // Create new
      var newId = 'SHM-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd') +
                  '-' + String(Math.floor(Math.random() * 9000) + 1000);
      sheet.appendRow([
        newId,
        params.poNo           || '',
        params.client         || '',
        fields['Clients PO'],
        fields['HI-ESCORP PO'],
        fields['Principal'],
        fields['Item'],
        fields['Mode'],
        fields['Shipment Date'],
        fields['ETD'],
        fields['ETA'],
        fields['AWB'],
        fields['Logistics'],
        fields['Freight-In'],
        fields['Import Duties'],
        fields['Customs/Brokerage'],
        fields['Handling'],
        fields['Delivery Expense'],
        fields['Date Arrived'],
        fields['Total Amount'],
        fields['Amount Paid'],
        fields['Balance'],
        fields['Date of Payment'],
        fields['Payment Status'],
        fields['Payment Method'],
        fields['Sales Invoice'],
        fields['Delivery Receipt'],
        fields['Status'],
        fields['Remarks'],
        dateStr,
        fields['Linked SOs'],
        '{}',   // Documents — populated via uploadShipmentDoc
        '{}'    // Stages — populated via advanceShipmentStage
      ]);
      shipmentId = newId;
      // Record creation event
      recordHistoryEvent({
        shipmentId:  shipmentId,
        eventType:   'SHIPMENT_CREATED',
        actorName:   String(params.user || _resolveActor(params) || ''),
        clientName:  String(params.client || ''),
        linkedPOs:   String(params.poNo  || ''),
        source:      'ui_edit',
        contextNote: 'Shipment created',
      });
      // Activity log
      var createSummary = 'Created shipment' +
        (params.client ? ' · ' + params.client : '') +
        (params.poNo ? ' · PO ' + params.poNo : '') +
        (params.mode ? ' · ' + params.mode : '');
      _logActivity(_resolveActor(params) || String(params.user || ''),
        'created', 'shipment', shipmentId, createSummary,
        parseFloat(params.totalAmount) || 0);
    }

    return { success: true, message: 'Shipment saved.', shipmentId: shipmentId };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── SHIPMENT DOCUMENT STORAGE — Drive + DocumentIndex ──────
//
// Folder hierarchy (LAZY — stage folders created on first upload):
//   HI-ESCORP Shipments/
//   └── {YEAR}/
//       └── {MM}-{MonthName}/
//           └── {SHM-ID} — {Client} — {Mode}/
//               ├── 01_Order / stage-01_sales-order / …
//               ├── 02_Payment / …
//               ├── 03_Documents / …
//               ├── 04_Logistics / …
//               ├── 05_Delivery / …
//               └── _Deleted/          ← soft-deleted files land here
//
// Files are renamed on upload:
//   {shipmentId}_stage-{NN}_{shortCode}_{date}_{originalName}
//
// Every upload/delete is recorded in the DocumentIndex sheet.

var SHIPMENT_DOCS_FOLDER_ID = '';

// Stage → { num, shortCode, slug, phase } for 21 stages
var STAGE_DEFS_EXT = {
  'so_received':             { num: 1,  shortCode: 'SO',   slug: 'sales-order',        phase: 1 },
  'po_created':              { num: 2,  shortCode: 'PO',   slug: 'purchase-order',     phase: 1 },
  'po_approved':             { num: 3,  shortCode: 'POA',  slug: 'po-approval',        phase: 1 },
  'po_sent':                 { num: 4,  shortCode: 'POS',  slug: 'po-sent',            phase: 1 },
  'proforma_received':       { num: 5,  shortCode: 'PI',   slug: 'proforma-invoice',   phase: 2 },
  'prf_created':             { num: 6,  shortCode: 'PRF',  slug: 'prf-created',        phase: 2 },
  'prf_approved':            { num: 7,  shortCode: 'PRFA', slug: 'prf-approved',       phase: 2 },
  'tt_sent':                 { num: 8,  shortCode: 'TT',   slug: 'tt-sent',            phase: 2 },
  'tt_forwarded':            { num: 9,  shortCode: 'TTF',  slug: 'tt-forwarded',       phase: 2 },
  'shipping_docs_received':  { num: 10, shortCode: 'PL',   slug: 'packing-list',       phase: 3 },
  'forwarder_quotes':        { num: 11, shortCode: 'FQ',   slug: 'forwarder-quotes',   phase: 3 },
  'forwarder_approved':      { num: 12, shortCode: 'FA',   slug: 'forwarder-approved', phase: 3 },
  'booked':                  { num: 13, shortCode: 'AWB',  slug: 'awb-booked',         phase: 4 },
  'pickup':                  { num: 14, shortCode: 'PU',   slug: 'pickup',             phase: 4 },
  'in_transit':              { num: 15, shortCode: 'IT',   slug: 'in-transit',         phase: 4 },
  'customs_clearance':       { num: 16, shortCode: 'CC',   slug: 'customs-clearance',  phase: 4 },
  'fan_sad_tan':             { num: 17, shortCode: 'CD',   slug: 'customs-docs',       phase: 4 },
  'debit_memo':              { num: 18, shortCode: 'BDM',  slug: 'bank-debit-memo',    phase: 5 },
  'forwarder_final_invoice': { num: 19, shortCode: 'FFI',  slug: 'forwarder-invoice',  phase: 5 },
  'local_charges':           { num: 20, shortCode: 'LC',   slug: 'local-charges',      phase: 5 },
  'delivered':               { num: 21, shortCode: 'DEL',  slug: 'delivered',          phase: 5 },
};

var PHASE_FOLDERS = ['01_Order','02_Payment','03_Documents','04_Logistics','05_Delivery'];
var MONTH_NAMES   = ['January','February','March','April','May','June','July',
                     'August','September','October','November','December'];
var DOC_INDEX_SHEET_NAME = 'DocumentIndex';

// ─── Folder helpers ──────────────────────────────────────────

// Returns (creating if needed) the stage folder inside the new hierarchy.
// shipmentRec: { shipmentId, client, mode, shipmentDate }
function _getShipmentStageFolder(shipmentId, stageKey, client, mode, shipmentDate) {
  var stageDef = STAGE_DEFS_EXT[stageKey];
  if (!stageDef) throw new Error('Unknown stage key: ' + stageKey);

  var root = DriveApp.getFolderById(SHIPMENT_DOCS_FOLDER_ID);

  // Year / Month
  var d    = shipmentDate ? new Date(shipmentDate) : new Date();
  var year = String(d.getFullYear());
  var mon  = String(d.getMonth() + 1);
  if (mon.length < 2) mon = '0' + mon;
  var monthLabel = mon + '-' + MONTH_NAMES[d.getMonth()];

  var yearFolder  = _getOrCreateSubFolder(root,       year);
  var monthFolder = _getOrCreateSubFolder(yearFolder, monthLabel);

  // Shipment folder: "SHM-001 — ClientName — AIR"
  var safeClient = (client || 'Unknown').trim();
  var safeMode   = (mode   || 'SEA').trim().toUpperCase();
  var shipFolderName = shipmentId + ' \u2014 ' + safeClient + ' \u2014 ' + safeMode;
  var shipFolder = _getOrCreateSubFolder(monthFolder, shipFolderName);

  // Phase folder (01_Order etc.)
  var phaseFolder = _getOrCreateSubFolder(shipFolder, PHASE_FOLDERS[stageDef.phase - 1]);

  // Stage folder (lazy) — stage-01_sales-order etc.
  var nn          = stageDef.num < 10 ? '0' + stageDef.num : String(stageDef.num);
  var stageFolderName = 'stage-' + nn + '_' + stageDef.slug;
  return _getOrCreateSubFolder(phaseFolder, stageFolderName);
}

// Returns (creating if needed) the _Deleted folder under the shipment folder.
function _getDeletedFolder(shipmentId, client, mode, shipmentDate) {
  var root = DriveApp.getFolderById(SHIPMENT_DOCS_FOLDER_ID);
  var d    = shipmentDate ? new Date(shipmentDate) : new Date();
  var year = String(d.getFullYear());
  var mon  = String(d.getMonth() + 1);
  if (mon.length < 2) mon = '0' + mon;
  var monthLabel = mon + '-' + MONTH_NAMES[d.getMonth()];

  var yearFolder  = _getOrCreateSubFolder(root,       year);
  var monthFolder = _getOrCreateSubFolder(yearFolder, monthLabel);

  var safeClient    = (client || 'Unknown').trim();
  var safeMode      = (mode   || 'SEA').trim().toUpperCase();
  var shipFolderName = shipmentId + ' \u2014 ' + safeClient + ' \u2014 ' + safeMode;
  var shipFolder    = _getOrCreateSubFolder(monthFolder, shipFolderName);
  return _getOrCreateSubFolder(shipFolder, '_Deleted');
}

// Builds the stored filename: SHM-001_stage-13_AWB_2026-04-29_orig.pdf
function _buildStoredFilename(shipmentId, stageKey, originalName) {
  var stageDef = STAGE_DEFS_EXT[stageKey] || { num: 0, shortCode: 'DOC' };
  var nn   = stageDef.num < 10 ? '0' + stageDef.num : String(stageDef.num);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  // Sanitise original name: keep alphanum, dots, hyphens, underscores
  var safeName = (originalName || 'document').replace(/[^a-zA-Z0-9.\-_]/g, '_');
  return shipmentId + '_stage-' + nn + '_' + stageDef.shortCode + '_' + today + '_' + safeName;
}

// ─── DocumentIndex helpers ───────────────────────────────────

function _docIndexSheet() {
  // A325 — a standalone web app has no active spreadsheet (null): every index write failed silently.
  // A bound copy keeps using its own file, so an index that already lives there is not orphaned.
  var ss    = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = ss.getSheetByName(DOC_INDEX_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(DOC_INDEX_SHEET_NAME);
    sheet.appendRow([
      'doc_id','shipment_id','linked_po_numbers','client_name',
      'stage_number','stage_short_code','phase_number',
      'filename_stored','filename_original','drive_file_id',
      'drive_url','preview_url','thumbnail_url','mime_type',
      'file_size_bytes','uploaded_by','uploaded_at',
      'deleted_at','deleted_by'
    ]);
    sheet.getRange(1,1,1,19).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Append one row to DocumentIndex. Returns the doc_id used.
function _writeDocIndex(rec) {
  var docId   = rec.doc_id || Utilities.getUuid();
  var stageDef = STAGE_DEFS_EXT[rec.stage_key] || { num: 0, shortCode: '', phase: 0 };
  _docIndexSheet().appendRow([
    docId,
    rec.shipment_id       || '',
    rec.linked_po_numbers || '',
    rec.client_name       || '',
    stageDef.num,
    stageDef.shortCode,
    stageDef.phase,
    rec.filename_stored   || '',
    rec.filename_original || '',
    rec.drive_file_id     || '',
    rec.drive_url         || '',
    rec.preview_url       || '',
    rec.thumbnail_url     || '',
    rec.mime_type         || '',
    rec.file_size_bytes   || 0,
    rec.uploaded_by       || '',
    rec.uploaded_at       || new Date().toISOString(),
    '',  // deleted_at
    '',  // deleted_by
  ]);
  return docId;
}

// Soft-delete: set deleted_at / deleted_by for rows matching drive_file_id.
function _softDeleteDocIndex(fileId, deletedBy) {
  var sheet  = _docIndexSheet();
  var data   = sheet.getDataRange().getValues();
  var now    = new Date().toISOString();
  var colFileId   = 9;  // 0-indexed column J = drive_file_id
  var colDelAt    = 17; // column R = deleted_at
  var colDelBy    = 18; // column S = deleted_by
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][colFileId]) === fileId && !data[i][colDelAt]) {
      sheet.getRange(i + 1, colDelAt + 1).setValue(now);
      sheet.getRange(i + 1, colDelBy + 1).setValue(deletedBy || '');
    }
  }
}

// Restore: clear deleted_at/deleted_by for a file.
function _restoreDocIndex(fileId) {
  var sheet = _docIndexSheet();
  var data  = sheet.getDataRange().getValues();
  var colFileId = 9;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][colFileId]) === fileId) {
      sheet.getRange(i + 1, 18).setValue('');
      sheet.getRange(i + 1, 19).setValue('');
    }
  }
}

// ─── ACTION: uploadShipmentDoc ───────────────────────────────
function handleUploadShipmentDoc(body) {
  try {
    var shipmentId = body.shipmentId || '';
    var stageKey   = body.status     || body.stageKey || 'pending'; // 'status' = stageKey per legacy naming
    var fileName   = body.fileName   || 'document';
    var base64Data = body.base64     || '';
    var mimeType   = body.mimeType   || 'application/pdf';
    var uploadedBy = body.user       || '';

    if (!shipmentId) return { success: false, message: 'Missing shipmentId.' };
    if (!base64Data) return { success: false, message: 'No file data.' };

    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var docsCol = headers.indexOf('Documents');
    if (docsCol < 0) return { success: false, message: 'Documents column not found.' };

    // Find shipment row — collect metadata for folder naming
    var rowNum = -1, currentDocs = {}, client = '', mode = '', shipmentDate = '', linkedSOs = '';
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === shipmentId) {
        rowNum = i + 1;
        try { currentDocs = JSON.parse(String(data[i][docsCol] || '{}')); } catch(e) { currentDocs = {}; }
        // Column indices (0-based): C=2 client, H=7 mode, I=8 shipmentDate, AE=30 linkedSOs
        client       = String(data[i][2]  || '');
        mode         = String(data[i][7]  || 'SEA');
        shipmentDate = String(data[i][8]  || '');
        linkedSOs    = String(data[i][30] || '');
        break;
      }
    }
    if (rowNum < 0) return { success: false, message: 'Shipment not found.' };

    // Enforce max 5 per stage
    var existing = currentDocs[stageKey] || [];
    if (existing.length >= 5) return { success: false, message: 'Max 5 files per stage reached.' };

    // Get the new-style stage folder (lazily created)
    var folder;
    try {
      folder = _getShipmentStageFolder(shipmentId, stageKey, client, mode, shipmentDate);
    } catch(e) {
      // Fallback to legacy folder on unknown stage key
      folder = _getShipmentDocFolder(shipmentId, stageKey);
    }

    // Build stored filename and upload
    var storedName = _buildStoredFilename(shipmentId, stageKey, fileName);
    var decoded    = Utilities.base64Decode(base64Data);
    var blob       = Utilities.newBlob(decoded, mimeType, storedName);
    var file       = folder.createFile(blob);
    try { file.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(e) {}

    var fileId     = file.getId();
    var fileUrl    = file.getUrl();
    var previewUrl = 'https://drive.google.com/file/d/' + fileId + '/preview';

    // Write to DocumentIndex
    try {
      _writeDocIndex({
        shipment_id:       shipmentId,
        linked_po_numbers: linkedSOs,
        client_name:       client,
        stage_key:         stageKey,
        filename_stored:   storedName,
        filename_original: fileName,
        drive_file_id:     fileId,
        drive_url:         fileUrl,
        preview_url:       previewUrl,
        thumbnail_url:     '',  // populated by scheduled refresh (requires Advanced Drive API)
        mime_type:         mimeType,
        file_size_bytes:   decoded.length,
        uploaded_by:       uploadedBy,
        uploaded_at:       new Date().toISOString(),
      });
    } catch(idxErr) {
      // Index write failure is logged but doesn't abort the upload
      Logger.log('DocumentIndex write failed: ' + idxErr.message);
    }

    // Append to legacy Documents JSON (backward compat — keep for one release)
    existing.push({ name: storedName, fileId: fileId, url: fileUrl, previewUrl: previewUrl, originalName: fileName });
    currentDocs[stageKey] = existing;
    sheet.getRange(rowNum, docsCol + 1).setValue(JSON.stringify(currentDocs));

    // Record history
    var sdUploadStageNum = SHIPMENT_STAGE_DEFS.map(function(d){ return d.key; }).indexOf(stageKey) + 1;
    recordHistoryEvent({
      shipmentId:  shipmentId,
      eventType:   'DOC_UPLOAD',
      stageNumber: sdUploadStageNum > 0 ? sdUploadStageNum : null,
      docId:       fileId,
      newValue:    storedName,
      actorName:   uploadedBy,
      source:      'ui_edit',
      contextNote: 'Size: ' + decoded.length + ' bytes',
    });

    // Activity log
    _logActivity(_resolveActor(body) || uploadedBy, 'doc_uploaded',
      'shipment', shipmentId,
      'Uploaded ' + fileName + ' (stage ' + (sdUploadStageNum > 0 ? sdUploadStageNum : stageKey) + ')' +
      (client ? ' · ' + client : ''), 0);

    return { success: true, fileId: fileId, url: fileUrl, previewUrl: previewUrl, name: storedName, originalName: fileName, documents: currentDocs };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: deleteShipmentDoc (soft delete) ─────────────────
function handleDeleteShipmentDoc(body) {
  try {
    var shipmentId = body.shipmentId || '';
    var stageKey   = body.status     || body.stageKey || '';
    var fileId     = body.fileId     || '';
    var fileName   = body.fileName   || '';
    var deletedBy  = body.user       || '';
    if (!shipmentId || !fileId) return { success: false, message: 'Missing params.' };

    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var docsCol = headers.indexOf('Documents');
    if (docsCol < 0) return { success: false, message: 'Documents column not found.' };

    var client = '', mode = '', shipmentDate = '';
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === shipmentId) {
        var rowNum = i + 1;
        var docs   = {};
        try { docs = JSON.parse(String(data[i][docsCol] || '{}')); } catch(e) {}
        client       = String(data[i][2] || '');
        mode         = String(data[i][7] || 'SEA');
        shipmentDate = String(data[i][8] || '');

        // Remove from legacy JSON
        if (docs[stageKey]) {
          docs[stageKey] = docs[stageKey].filter(function(f) { return f.fileId !== fileId; });
        }
        sheet.getRange(rowNum, docsCol + 1).setValue(JSON.stringify(docs));

        // Soft delete: move to _Deleted folder (DON'T trash)
        try {
          var deletedFolder = _getDeletedFolder(shipmentId, client, mode, shipmentDate);
          var driveFile     = DriveApp.getFileById(fileId);
          driveFile.moveTo(deletedFolder);
        } catch(moveErr) {
          Logger.log('Soft-delete move failed for ' + fileId + ': ' + moveErr.message);
          // Do NOT abort — index update still proceeds
        }

        // Mark deleted in DocumentIndex
        try { _softDeleteDocIndex(fileId, deletedBy); } catch(idxErr) {
          Logger.log('DocumentIndex soft-delete failed: ' + idxErr.message);
        }

        // Record history
        var sdDelStageNum = SHIPMENT_STAGE_DEFS.map(function(d){ return d.key; }).indexOf(stageKey) + 1;
        recordHistoryEvent({
          shipmentId:  shipmentId,
          eventType:   'DOC_DELETE',
          stageNumber: sdDelStageNum > 0 ? sdDelStageNum : null,
          docId:       fileId,
          oldValue:    fileName || fileId,
          actorName:   deletedBy,
          source:      'ui_edit',
          contextNote: 'Soft-deleted (moved to _Deleted folder)',
        });

        // Activity log
        _logActivity(_resolveActor(body) || deletedBy, 'doc_deleted',
          'shipment', shipmentId,
          'Deleted ' + (fileName || fileId) + ' (stage ' + (sdDelStageNum > 0 ? sdDelStageNum : stageKey) + ')' +
          (client ? ' · ' + client : ''), 0);

        return { success: true, documents: docs };
      }
    }
    return { success: false, message: 'Shipment not found.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: restoreShipmentDoc (admin only) ──────────────────
function handleRestoreShipmentDoc(body) {
  try {
    var shipmentId = body.shipmentId || '';
    var stageKey   = body.stageKey   || body.status || '';
    var fileId     = body.fileId     || '';
    if (!shipmentId || !fileId) return { success: false, message: 'Missing params.' };

    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var docsCol = headers.indexOf('Documents');
    var client = '', mode = '', shipmentDate = '', rowNum = -1;

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === shipmentId) {
        rowNum       = i + 1;
        client       = String(data[i][2] || '');
        mode         = String(data[i][7] || 'SEA');
        shipmentDate = String(data[i][8] || '');
        break;
      }
    }
    if (rowNum < 0) return { success: false, message: 'Shipment not found.' };

    // Move file back to its original stage folder
    try {
      var stageFolder = _getShipmentStageFolder(shipmentId, stageKey, client, mode, shipmentDate);
      DriveApp.getFileById(fileId).moveTo(stageFolder);
    } catch(e) { Logger.log('Restore move failed: ' + e.message); }

    // Restore in index
    try { _restoreDocIndex(fileId); } catch(e) {}

    // Re-append to legacy JSON if not already there
    if (docsCol >= 0) {
      var docs = {};
      try { docs = JSON.parse(String(data[rowNum - 1][docsCol] || '{}')); } catch(e) {}
      var existing = docs[stageKey] || [];
      if (!existing.some(function(f){ return f.fileId === fileId; })) {
        existing.push({ fileId: fileId, url: DriveApp.getFileById(fileId).getUrl(),
                        previewUrl: 'https://drive.google.com/file/d/' + fileId + '/preview',
                        name: body.fileName || fileId });
        docs[stageKey] = existing;
        sheet.getRange(rowNum, docsCol + 1).setValue(JSON.stringify(docs));
      }
    }

    // Record history
    var sdRestoreStageNum = SHIPMENT_STAGE_DEFS.map(function(d){ return d.key; }).indexOf(stageKey) + 1;
    recordHistoryEvent({
      shipmentId:  shipmentId,
      eventType:   'DOC_RESTORE',
      stageNumber: sdRestoreStageNum > 0 ? sdRestoreStageNum : null,
      docId:       fileId,
      newValue:    body.fileName || fileId,
      actorName:   String(body.user || ''),
      source:      'ui_edit',
      contextNote: 'Restored from _Deleted folder',
    });

    return { success: true };
  } catch(err) {
    return { success: false, message: err.message };
  }
}

// Helper: map a DocumentIndex data row to an object
function _docIndexRowToObj(row, hdrs) {
  var obj = {};
  for (var c = 0; c < hdrs.length; c++) {
    obj[String(hdrs[c])] = row[c] !== undefined ? String(row[c]) : '';
  }
  return obj;
}

// ─── MIGRATION (dry-run first) ────────────────────────────────
// POST body: { dryRun: true|false, startToken: 0 }
// Processes ~50 shipments at a time to stay within 6-min limit.
// Returns { success, processed, skipped, errors, nextToken }
function handleMigrateShipmentDocs(body) {
  var dryRun     = body.dryRun !== false && body.dryRun !== 'false';
  var startToken = parseInt(body.startToken || 0, 10) || 0;
  var BATCH      = 50;
  var log = [];

  try {
    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var docsCol = headers.indexOf('Documents');
    if (docsCol < 0) return { success: false, message: 'Documents column not found.' };

    var rows = data.slice(1); // skip header
    var end  = Math.min(startToken + BATCH, rows.length);
    var processed = 0, skipped = 0, errors = 0;

    for (var i = startToken; i < end; i++) {
      var row        = rows[i];
      var shipmentId = String(row[0] || '');
      if (!shipmentId) { skipped++; continue; }
      var client       = String(row[2] || '');
      var mode         = String(row[7] || 'SEA');
      var shipmentDate = String(row[8] || '');
      var linkedSOs    = String(row[30] || '');
      var docsJson     = {};
      try { docsJson = JSON.parse(String(row[docsCol] || '{}')); } catch(e) {}

      Object.keys(docsJson).forEach(function(stageKey) {
        var files = docsJson[stageKey] || [];
        files.forEach(function(f) {
          if (!f.fileId) return;
          var newName = _buildStoredFilename(shipmentId, stageKey, f.name || f.fileId);
          log.push({
            dryRun:     dryRun,
            shipmentId: shipmentId,
            fileId:     f.fileId,
            oldName:    f.name,
            newName:    newName,
            action:     'rename+move+index',
          });
          if (!dryRun) {
            try {
              var driveFile = DriveApp.getFileById(f.fileId);
              var stageFolder = _getShipmentStageFolder(shipmentId, stageKey, client, mode, shipmentDate);
              driveFile.setName(newName);
              driveFile.moveTo(stageFolder);
              _writeDocIndex({
                shipment_id:       shipmentId,
                linked_po_numbers: linkedSOs,
                client_name:       client,
                stage_key:         stageKey,
                filename_stored:   newName,
                filename_original: f.name || '',
                drive_file_id:     f.fileId,
                drive_url:         driveFile.getUrl(),
                preview_url:       'https://drive.google.com/file/d/' + f.fileId + '/preview',
                thumbnail_url:     '',
                mime_type:         driveFile.getMimeType(),
                file_size_bytes:   driveFile.getSize(),
                uploaded_by:       'migration',
                uploaded_at:       new Date().toISOString(),
              });
              processed++;
            } catch(fileErr) {
              log.push({ error: fileErr.message, fileId: f.fileId });
              errors++;
            }
          } else {
            processed++;
          }
        });
      });
    }

    var nextToken = end < rows.length ? end : null;
    return {
      success: true, dryRun: dryRun,
      processed: processed, skipped: skipped, errors: errors,
      nextToken: nextToken, log: log,
      message: dryRun
        ? 'DRY RUN complete — no changes made. Review log then run with dryRun:false.'
        : 'Migration batch complete.',
    };
  } catch(err) {
    return { success: false, message: err.message };
  }
}

// Legacy folder helper (kept for fallback on unknown stage keys)
function _getShipmentDocFolder(shipmentId, status) {
  var root = DriveApp.getFolderById(SHIPMENT_DOCS_FOLDER_ID);
  var shipFolder = _getOrCreateSubFolder(root, shipmentId);
  return _getOrCreateSubFolder(shipFolder, status);
}

// ═══════════════════════════════════════════════════════════════
// SHIPMENT TIMELINE — Stage management
// ═══════════════════════════════════════════════════════════════

var SHIPMENT_STAGE_DEFS = [
  { key: 'so_received',             label: 'Sales Order Received',          owner: 'Sales',     autoDerive: true  },
  { key: 'po_created',              label: 'Purchase Order Created',        owner: 'Admin',     autoDerive: true  },
  { key: 'po_approved',             label: 'PO Approved',                   owner: 'Sir Larry', autoDerive: true  },
  { key: 'po_sent',                 label: 'PO Sent to Supplier',           owner: 'Admin',     autoDerive: true  },
  { key: 'proforma_received',       label: 'Proforma / Order Confirmation', owner: 'Supplier',  autoDerive: false },
  { key: 'prf_created',             label: 'Payment Request Created',       owner: 'Acct',      autoDerive: true  },
  { key: 'prf_approved',            label: 'PRF Approved',                  owner: 'Sir Larry', autoDerive: true  },
  { key: 'tt_sent',                 label: 'Telegraphic Transfer Sent',     owner: 'Acct',      autoDerive: false },
  { key: 'tt_forwarded',            label: 'TT Forwarded to Supplier',      owner: 'Admin',     autoDerive: false },
  { key: 'shipping_docs_received',  label: 'Shipping Docs Received',        owner: 'Supplier',  autoDerive: false },
  { key: 'forwarder_quotes',        label: 'Forwarder Quotations',          owner: 'Admin',     autoDerive: false },
  { key: 'forwarder_approved',      label: 'Forwarder Approved',            owner: 'Sir Larry', autoDerive: false },
  { key: 'booked',                  label: 'Booked (Waybill / AWB)',        owner: 'Admin',     autoDerive: true  },
  { key: 'pickup',                  label: 'Picked Up by Forwarder',        owner: 'Forwarder', autoDerive: false },
  { key: 'in_transit',              label: 'In Transit',                    owner: '—',         autoDerive: true  },
  { key: 'customs_clearance',       label: 'Customs Clearance',             owner: 'Broker',    autoDerive: false },
  { key: 'fan_sad_tan',             label: 'FAN / SAD / TAN (Customs Docs)',owner: 'Broker',    autoDerive: false },
  { key: 'debit_memo',              label: 'Bank Debit Memo',               owner: 'Bank',      autoDerive: false },
  { key: 'forwarder_final_invoice', label: 'Forwarder Final Invoice',       owner: 'Forwarder', autoDerive: false },
  { key: 'local_charges',           label: 'Local Charges',                 owner: 'Forwarder', autoDerive: false },
  { key: 'delivered',               label: 'Delivered',                     owner: 'Admin',     autoDerive: true  }
];

function _buildStageTimeline(shipmentRec, poRec, prRec, stagesJson, docsJson) {
  var stages = stagesJson || {};
  var docs   = docsJson   || {};

  var shipStatus = String(shipmentRec.status || '');
  var poStatus   = poRec ? String(poRec.overallStatus || '') : '';
  var poSentAt   = poRec ? String(poRec.sentAt        || '') : '';
  var prAdminApp = prRec ? String(prRec.adminApproval || '') : '';
  var prMgmtApp  = prRec ? String(prRec.mgmtApproval  || '') : '';

  // Auto-derive: only fill if stage is not already manually set
  function autoDone(key, condition, note) {
    if (!condition) return;
    if (stages[key] && stages[key].status !== 'pending' && !stages[key].autoderived) return;
    stages[key] = stages[key] || {};
    stages[key].status          = 'done';
    stages[key].autoderived     = true;
    stages[key].autoderivedNote = note;
  }

  autoDone('so_received',  String(shipmentRec.linkedSOs || '').trim() !== '',              'Linked SOs present');
  autoDone('po_created',   poRec !== null,                                                 'PO record exists');
  autoDone('po_approved',  poStatus === 'Fully Approved',                                  'PO Overall Status = Fully Approved');
  autoDone('po_sent',      poSentAt !== '',                                                'PO Sent At is set');
  autoDone('prf_created',  prRec !== null,                                                 'Payment Request linked');
  autoDone('prf_approved', prAdminApp === 'Approved' && prMgmtApp === 'Approved',          'PRF Admin + Mgmt Approved');

  // STATUS MODEL: (b) Status is fully independent of stage completion.
  // The Status dropdown (Pending / In Transit / etc.) is manually set by admin in the Edit modal.
  // Stages 'in_transit' and 'delivered' are NOT auto-derived from Status — they must be
  // manually marked Done in the Timeline modal.
  // Only 'booked' still auto-derives (from the AWB field being set).
  autoDone('booked', String(shipmentRec.awb || '').trim() !== '', 'AWB field is set');

  return SHIPMENT_STAGE_DEFS.map(function(def) {
    var st = stages[def.key] || {};
    return {
      key:             def.key,
      label:           def.label,
      owner:           def.owner,
      autoDerive:      def.autoDerive,
      status:          st.status          || 'pending',
      completedAt:     st.completedAt     || '',
      completedBy:     st.completedBy     || '',
      notes:           st.notes           || '',
      autoderived:     st.autoderived     || false,
      autoderivedNote: st.autoderivedNote || '',
      skippedReason:   st.skippedReason   || '',
      docs:            docs[def.key]      || []
    };
  });
}

// ─── ACTION: getShipmentTimeline ─────────────────────────────
function handleGetShipmentTimeline(params) {
  try {
    var shipmentId = String(params.shipmentId || '').trim();
    if (!shipmentId) return { success: false, message: 'Missing shipmentId.' };

    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });

    var shipmentRec = null;
    var stagesRaw   = '{}';
    var docsRaw     = '{}';

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) !== shipmentId) continue;
      var rec = {};
      headers.forEach(function(h, idx) { rec[h] = data[i][idx]; });

      function fmtD(v) { return v instanceof Date ? formatDate(v) : String(v || ''); }

      shipmentRec = {
        shipmentId: String(rec['Shipment ID'] || ''),
        poNo:       String(rec['PO No']       || ''),
        client:     String(rec['Client']      || ''),
        principal:  String(rec['Principal']   || ''),
        item:       String(rec['Item']        || ''),
        mode:       String(rec['Mode']        || ''),
        status:     String(rec['Status']      || 'Pending'),
        awb:        String(rec['AWB']         || ''),
        linkedSOs:  String(rec['Linked SOs']  || ''),
        eta:        fmtD(rec['ETA']),
        etd:        fmtD(rec['ETD']),
        shipmentDate: fmtD(rec['Shipment Date']),
        dateArrived:  fmtD(rec['Date Arrived'])
      };
      var si = headers.indexOf('Stages');
      var di = headers.indexOf('Documents');
      stagesRaw = si >= 0 ? String(data[i][si] || '{}') : '{}';
      docsRaw   = di >= 0 ? String(data[i][di] || '{}') : '{}';
      break;
    }
    if (!shipmentRec) return { success: false, message: 'Shipment not found.' };

    var stagesJson = {}; try { stagesJson = JSON.parse(stagesRaw); } catch(e) {}
    var docsJson   = {}; try { docsJson   = JSON.parse(docsRaw);   } catch(e) {}

    // Fetch linked PO record
    var poRec = null;
    if (shipmentRec.poNo) {
      var poSheet = _poRecordsSheet();
      var poData  = poSheet.getDataRange().getValues();
      var poHdrs  = poData[0].map(function(h) { return String(h).trim(); });
      for (var k = 1; k < poData.length; k++) {
        if (String(poData[k][0]) !== shipmentRec.poNo) continue;
        var pr = {};
        poHdrs.forEach(function(h, idx) { pr[h] = poData[k][idx]; });
        poRec = {
          poNo:          String(pr['PO No']          || ''),
          overallStatus: String(pr['Overall Status'] || ''),
          adminApproval: String(pr['Admin Approval'] || ''),
          mgmtApproval:  String(pr['Mgmt Approval']  || ''),
          sentAt:        String(pr['Sent At']         || '')
        };
        break;
      }
    }

    // Fetch linked Payment Request (match PO No in Purpose field)
    var prRec = null;
    if (shipmentRec.poNo) {
      var prSheet = _paymentRequestsSheet();
      var prData  = prSheet.getDataRange().getValues();
      for (var m = 1; m < prData.length; m++) {
        var purpose = String(prData[m][4] || '');
        if (purpose.indexOf(shipmentRec.poNo) < 0) continue;
        prRec = {
          prNumber:      String(prData[m][1]  || ''),
          adminApproval: String(prData[m][21] || '').trim() || 'Pending',
          mgmtApproval:  String(prData[m][22] || '').trim() || 'Pending',
          status:        String(prData[m][20] || '').trim() || 'Pending'
        };
        break;
      }
    }

    var timeline = _buildStageTimeline(shipmentRec, poRec, prRec, stagesJson, docsJson);

    return {
      success:  true,
      shipment: shipmentRec,
      poRecord: poRec,
      prRecord: prRec,
      timeline: timeline
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── ACTION: advanceShipmentStage ───────────────────────────
function handleAdvanceShipmentStage(body) {
  try {
    var shipmentId    = String(body.shipmentId  || '').trim();
    var stageKey      = String(body.stageKey    || '').trim();
    var action        = String(body.stageStatus || '').trim(); // 'done' | 'skipped' | 'pending'
    var notes         = String(body.notes       || '').trim();
    var user          = String(body.user        || '').trim();
    var skippedReason = String(body.skippedReason || '').trim().slice(0, 200);

    if (!shipmentId || !stageKey || !action) {
      return { success: false, message: 'Missing required params (shipmentId, stageKey, action).' };
    }

    var validKeys = SHIPMENT_STAGE_DEFS.map(function(d) { return d.key; });
    if (validKeys.indexOf(stageKey) < 0) {
      return { success: false, message: 'Invalid stage key: ' + stageKey };
    }
    if (['done', 'skipped', 'pending'].indexOf(action) < 0) {
      return { success: false, message: 'Invalid action. Must be done, skipped, or pending.' };
    }

    var sheet   = _shipmentSheet();
    var data    = sheet.getDataRange().getValues();
    var headers = data[0].map(function(h) { return String(h).trim(); });
    var stagesCol = headers.indexOf('Stages');
    if (stagesCol < 0) return { success: false, message: 'Stages column not found.' };

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) !== shipmentId) continue;
      var rowNum = i + 1;
      var stages = {};
      try { stages = JSON.parse(String(data[i][stagesCol] || '{}')); } catch(e) {}

      // Capture old status for history
      var oldStatus = (stages[stageKey] || {}).status || 'pending';

      if (!stages[stageKey]) stages[stageKey] = {};
      stages[stageKey].status      = action;
      stages[stageKey].autoderived = false;
      if (notes) stages[stageKey].notes = notes;

      if (action === 'skipped' && skippedReason) {
        stages[stageKey].skippedReason = skippedReason;
      } else if (action !== 'skipped') {
        delete stages[stageKey].skippedReason;
      }

      if (action === 'done' || action === 'skipped') {
        stages[stageKey].completedAt = formatDate(new Date());
        stages[stageKey].completedBy = user;
      } else {
        delete stages[stageKey].completedAt;
        delete stages[stageKey].completedBy;
      }

      sheet.getRange(rowNum, stagesCol + 1).setValue(JSON.stringify(stages));

      // Record history event
      var stageNum = SHIPMENT_STAGE_DEFS.map(function(d){ return d.key; }).indexOf(stageKey) + 1;
      var evtType  = action === 'done'    ? 'STAGE_DONE'
                   : action === 'skipped' ? 'STAGE_SKIPPED'
                   : 'STAGE_RESET';
      var ctxNote  = action === 'skipped' && skippedReason ? skippedReason
                   : notes || '';
      recordHistoryEvent({
        shipmentId:  shipmentId,
        eventType:   evtType,
        stageNumber: stageNum > 0 ? stageNum : null,
        oldValue:    oldStatus,
        newValue:    action,
        actorName:   user,
        source:      'ui_edit',
        contextNote: ctxNote,
      });

      // Activity log (per-user daily report)
      var stageLabel = (SHIPMENT_STAGE_DEFS[stageNum - 1] && SHIPMENT_STAGE_DEFS[stageNum - 1].label) || stageKey;
      var stageSummary = 'Stage ' + (stageNum > 0 ? stageNum + ' ' : '') + stageLabel +
        ' → ' + action + (ctxNote ? ' · ' + String(ctxNote).slice(0, 80) : '');
      _logActivity(_resolveActor(body) || user, 'stage_' + action,
        'shipment', shipmentId, stageSummary, 0);

      // Record STAGE_NOTE separately if notes were changed
      if (notes && oldStatus === action) {
        recordHistoryEvent({
          shipmentId:  shipmentId,
          eventType:   'STAGE_NOTE',
          stageNumber: stageNum > 0 ? stageNum : null,
          newValue:    notes,
          actorName:   user,
          source:      'ui_edit',
        });
      }

      return { success: true, stages: stages };
    }
    return { success: false, message: 'Shipment not found.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ═══════════════════════════════════════════════════════════════
// SHIPMENT HISTORY — Audit Trail System
// ═══════════════════════════════════════════════════════════════

// ── Column order (17) ────────────────────────────────────────
var _HISTORY_HEADERS = [
  'event_id','shipment_id','event_timestamp','event_type','event_category',
  'field_name','old_value','new_value','stage_number','doc_id',
  'actor_email','actor_name','actor_role','source','context_note',
  'client_name','linked_po_numbers'
];

// event_type → event_category
var _HISTORY_CATEGORIES = {
  FIELD_CHANGE:      'field',
  STAGE_DONE:        'stage',    STAGE_SKIPPED:   'stage',
  STAGE_RESET:       'stage',    STAGE_NOTE:      'stage',
  DOC_UPLOAD:        'document', DOC_DELETE:      'document',
  DOC_RESTORE:       'document', DOC_RENAME:      'document',
  DOC_MOVE:          'document',
  SHIPMENT_CREATED:  'lifecycle',SHIPMENT_CLOSED: 'lifecycle',
  SHIPMENT_ARCHIVED: 'lifecycle',PHASE_COMPLETED: 'lifecycle',
  AUTO_DERIVATION:   'system',   CORRECTION:      'field',
  MANUAL_EDIT:       'system',
};

// Sheet column header → snake_case field_name for FIELD_CHANGE events
var _HISTORY_FIELD_MAP = {
  'Mode':              'mode',
  'Shipment Date':     'shipment_date',
  'ETD':               'etd',
  'ETA':               'eta',
  'AWB':               'awb',
  'Logistics':         'logistics_company',
  'Freight-In':        'freight_in',
  'Import Duties':     'import_duties',
  'Customs/Brokerage': 'customs_brokerage',
  'Handling':          'handling',
  'Delivery Expense':  'delivery_expense',
  'Date Arrived':      'date_arrived',
  'Total Amount':      'total_amount',
  'Amount Paid':       'amount_paid',
  'Balance':           'balance',
  'Date of Payment':   'date_of_payment',
  'Payment Status':    'payment_status',
  'Payment Method':    'payment_method',
  'Sales Invoice':     'sales_invoice',
  'Delivery Receipt':  'delivery_receipt',
  'Status':            'status',
  'Remarks':           'remarks',
  'Clients PO':        'clients_po',
  'HI-ESCORP PO':      'hiescorp_po',
  'Principal':         'principal',
  'Item':              'item',
  'Linked SOs':        'linked_sales_orders',
};

// ── Sheet accessors ──────────────────────────────────────────

function _historySheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'ShipmentHistory', _HISTORY_HEADERS);
}

function _historyArchiveSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'ShipmentHistoryArchive', _HISTORY_HEADERS);
}

function _historyFailuresSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'HistoryWriteFailures', [
    'failed_at','shipment_id','event_type','error_message','opts_json'
  ]);
}

function _historySettingsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sh = ss.getSheetByName('Settings');
  if (!sh) {
    sh = ss.insertSheet('Settings');
    sh.appendRow(['setting_key','value','notes']);
    sh.appendRow(['history_active_retention_days', '365', 'Days to keep events in active sheet']);
    sh.appendRow(['history_archive_retention_days', '2555', 'Days to keep in archive (~7 years)']);
    sh.appendRow(['history_archive_enabled', 'TRUE', 'Move old events to archive sheet']);
    sh.appendRow(['history_purge_enabled', 'FALSE', 'Delete archive rows after archive retention']);
    sh.appendRow(['history_tracking_start', new Date().toISOString(), 'Date history tracking began (Option B)']);
  }
  return sh;
}

function _historyRetentionSettings() {
  try {
    var sh   = _historySettingsSheet();
    var data = sh.getDataRange().getValues();
    var map  = {};
    for (var i = 1; i < data.length; i++) {
      map[String(data[i][0]).trim()] = String(data[i][1]).trim();
    }
    return {
      activeRetentionDays:  parseInt(map['history_active_retention_days']  || '365'),
      archiveRetentionDays: parseInt(map['history_archive_retention_days'] || '2555'),
      archiveEnabled:       (map['history_archive_enabled']  || 'TRUE').toUpperCase() === 'TRUE',
      purgeEnabled:         (map['history_purge_enabled']    || 'FALSE').toUpperCase() === 'TRUE',
      trackingStart:        map['history_tracking_start'] || '',
    };
  } catch(e) {
    return { activeRetentionDays: 365, archiveRetentionDays: 2555, archiveEnabled: true, purgeEnabled: false, trackingStart: '' };
  }
}

// ── Core recorder ────────────────────────────────────────────

function recordHistoryEvent(opts) {
  try {
    var shipmentId  = String(opts.shipmentId  || '').trim();
    var eventType   = String(opts.eventType   || '').trim();
    if (!shipmentId || !eventType) return null;

    var now         = new Date().toISOString();
    var eventId     = Utilities.getUuid();
    var category    = _HISTORY_CATEGORIES[eventType] || 'system';

    // Denormalize client + POs
    var clientName  = String(opts.clientName  || '').trim();
    var linkedPOs   = String(opts.linkedPOs   || '').trim();
    if (!clientName || !linkedPOs) {
      try {
        var sh   = _shipmentSheet();
        var rows = sh.getDataRange().getValues();
        var hdrs = rows[0].map(function(h){ return String(h).trim(); });
        var cIdx = hdrs.indexOf('Client');
        var pIdx = hdrs.indexOf('PO No');
        for (var r = 1; r < rows.length; r++) {
          if (String(rows[r][0]).trim() === shipmentId) {
            if (!clientName) clientName = String(rows[r][cIdx] || '');
            if (!linkedPOs)  linkedPOs  = String(rows[r][pIdx] || '');
            break;
          }
        }
      } catch(ex) { /* non-fatal */ }
    }

    var row = [
      eventId,
      shipmentId,
      now,
      eventType,
      category,
      String(opts.fieldName    || ''),
      String(opts.oldValue     || ''),
      String(opts.newValue     || ''),
      opts.stageNumber != null ? String(opts.stageNumber) : '',
      String(opts.docId        || ''),
      String(opts.actorEmail   || ''),
      String(opts.actorName    || opts.actor || ''),
      String(opts.actorRole    || ''),
      String(opts.source       || 'ui_edit'),
      String(opts.contextNote  || ''),
      clientName,
      linkedPOs,
    ];

    _historySheet().appendRow(row);
    return eventId;

  } catch(err) {
    // Never throw — log failure and continue
    try {
      _historyFailuresSheet().appendRow([
        new Date().toISOString(),
        String(opts.shipmentId || ''),
        String(opts.eventType  || ''),
        err.message,
        JSON.stringify(opts).slice(0, 500)
      ]);
    } catch(e2) { /* genuinely can't do anything */ }
    return null;
  }
}

// Batch variant — builds rows in memory, single sheet write
function _recordHistoryEventsBatch(eventsArr) {
  if (!eventsArr || !eventsArr.length) return;
  try {
    var now = new Date();
    var sh  = _historySheet();

    // Fetch shipment denorm data once if there are events that need it
    var denormCache = {};
    try {
      var smSh  = _shipmentSheet();
      var smRows = smSh.getDataRange().getValues();
      var smHdrs = smRows[0].map(function(h){ return String(h).trim(); });
      var cIdx   = smHdrs.indexOf('Client');
      var pIdx   = smHdrs.indexOf('PO No');
      for (var r = 1; r < smRows.length; r++) {
        var sid = String(smRows[r][0]).trim();
        if (sid) denormCache[sid] = { client: String(smRows[r][cIdx] || ''), po: String(smRows[r][pIdx] || '') };
      }
    } catch(e) { /* non-fatal */ }

    var rows = eventsArr.map(function(opts) {
      var shipmentId = String(opts.shipmentId || '').trim();
      var dn = denormCache[shipmentId] || { client: '', po: '' };
      return [
        Utilities.getUuid(),
        shipmentId,
        opts.timestamp || now.toISOString(),
        String(opts.eventType  || ''),
        _HISTORY_CATEGORIES[opts.eventType] || 'system',
        String(opts.fieldName  || ''),
        String(opts.oldValue   || ''),
        String(opts.newValue   || ''),
        opts.stageNumber != null ? String(opts.stageNumber) : '',
        String(opts.docId      || ''),
        String(opts.actorEmail || ''),
        String(opts.actorName  || opts.actor || ''),
        String(opts.actorRole  || ''),
        String(opts.source     || 'ui_edit'),
        String(opts.contextNote|| ''),
        String(opts.clientName || dn.client),
        String(opts.linkedPOs  || dn.po),
      ];
    });

    if (rows.length === 1) {
      sh.appendRow(rows[0]);
    } else {
      var lastRow = sh.getLastRow();
      sh.getRange(lastRow + 1, 1, rows.length, _HISTORY_HEADERS.length).setValues(rows);
    }
  } catch(err) {
    try {
      _historyFailuresSheet().appendRow([
        new Date().toISOString(), '', 'BATCH',
        err.message, JSON.stringify(eventsArr).slice(0, 500)
      ]);
    } catch(e2) {}
  }
}

// ── Row → object helper ──────────────────────────────────────

function _historyRowToObj(row) {
  var h = _HISTORY_HEADERS;
  var obj = {};
  for (var i = 0; i < h.length; i++) obj[h[i]] = row[i] != null ? String(row[i]) : '';
  return obj;
}

// ── Query: per-shipment history ──────────────────────────────

function handleGetShipmentHistory(params) {
  try {
    var shipmentId  = String(params.shipmentId || '').trim();
    if (!shipmentId) return { success: false, message: 'shipmentId required.' };

    var page        = Math.max(1, parseInt(params.page     || '1'));
    var pageSize    = Math.min(200, Math.max(1, parseInt(params.pageSize || '50')));
    var hideSystem  = params.hideSystem !== 'false' && params.hideSystem !== false;
    var eventTypes  = params.eventTypes
      ? (Array.isArray(params.eventTypes) ? params.eventTypes : String(params.eventTypes).split(',').map(function(s){ return s.trim(); }))
      : [];
    var dateFrom    = String(params.dateFrom || '').trim();
    var dateTo      = String(params.dateTo   || '').trim();
    var actor       = String(params.actor    || '').trim().toLowerCase();

    var settings    = _historyRetentionSettings();

    // Collect matching events from relevant sheets
    var allEvents = _queryHistorySheets(shipmentId, dateFrom, dateTo, settings);

    // Apply filters
    allEvents = allEvents.filter(function(e) {
      if (hideSystem && e.event_category === 'system') return false;
      if (eventTypes.length && eventTypes.indexOf(e.event_type) < 0) return false;
      if (actor && (e.actor_name || '').toLowerCase().indexOf(actor) < 0) return false;
      return true;
    });

    // Sort newest first
    allEvents.sort(function(a, b) {
      return String(b.event_timestamp).localeCompare(String(a.event_timestamp));
    });

    var totalCount = allEvents.length;
    var start      = (page - 1) * pageSize;
    var pageEvents = allEvents.slice(start, start + pageSize);

    return {
      success: true,
      events: pageEvents,
      totalCount: totalCount,
      page: page,
      pageSize: pageSize,
      hasMore: (start + pageSize) < totalCount,
      trackingStart: settings.trackingStart,
    };
  } catch(err) {
    return { success: false, message: 'Error: ' + err.message };
  }
}

// ── Query: global audit log ──────────────────────────────────

function handleGetGlobalAuditLog(params) {
  try {
    var dateFrom = String(params.dateFrom || '').trim();
    if (!dateFrom) return { success: false, message: 'dateFrom is required for the global audit log. Please specify a date range.' };

    var dateTo      = String(params.dateTo      || '').trim();
    var client      = String(params.client      || '').trim().toLowerCase();
    var shipmentId  = String(params.shipmentId  || '').trim();
    var fieldName   = String(params.fieldName   || '').trim().toLowerCase();
    var actor       = String(params.actor       || '').trim().toLowerCase();
    var eventTypes  = params.eventTypes
      ? (Array.isArray(params.eventTypes) ? params.eventTypes : String(params.eventTypes).split(',').map(function(s){ return s.trim(); }))
      : [];
    var page        = Math.max(1, parseInt(params.page     || '1'));
    var pageSize    = Math.min(200, Math.max(1, parseInt(params.pageSize || '100')));
    var settings    = _historyRetentionSettings();

    var allEvents = _queryHistorySheets(null, dateFrom, dateTo, settings);

    allEvents = allEvents.filter(function(e) {
      if (client     && (e.client_name || '').toLowerCase().indexOf(client)   < 0) return false;
      if (shipmentId && e.shipment_id !== shipmentId)                             return false;
      if (fieldName  && (e.field_name  || '').toLowerCase().indexOf(fieldName) < 0) return false;
      if (actor      && (e.actor_name  || '').toLowerCase().indexOf(actor)    < 0) return false;
      if (eventTypes.length && eventTypes.indexOf(e.event_type) < 0)              return false;
      return true;
    });

    allEvents.sort(function(a, b) {
      return String(b.event_timestamp).localeCompare(String(a.event_timestamp));
    });

    var totalCount  = allEvents.length;
    var start       = (page - 1) * pageSize;
    var pageEvents  = allEvents.slice(start, start + pageSize);

    return {
      success: true,
      events: pageEvents,
      totalCount: totalCount,
      page: page,
      pageSize: pageSize,
      hasMore: (start + pageSize) < totalCount,
    };
  } catch(err) {
    return { success: false, message: 'Error: ' + err.message };
  }
}

// Shared sheet reader used by both query functions
function _queryHistorySheets(shipmentIdFilter, dateFrom, dateTo, settings) {
  var events = [];
  var sheets = [_historySheet()];

  // Include archive if the date range extends back
  if (dateFrom) {
    var dfMs     = new Date(dateFrom).getTime();
    var cutoffMs = Date.now() - (settings.activeRetentionDays * 86400000);
    if (dfMs < cutoffMs) sheets.push(_historyArchiveSheet());
  }

  // A325 — the stamps are UTC ISO strings and the range is Manila days: compare UTC to UTC, or a
  // 7 a.m. event on dateFrom fell out and the next morning's crept in on dateTo
  var _utc = function (d, hms) { var t = new Date(d + 'T' + hms + '+08:00'); return isNaN(t.getTime()) ? d : t.toISOString(); };
  var fromUTC = dateFrom ? _utc(dateFrom, '00:00:00.000') : '';
  var toUTC   = dateTo ? _utc(dateTo, '23:59:59.999') : '';

  sheets.forEach(function(sh) {
    var data = sh.getDataRange().getValues();
    if (data.length < 2) return;
    var hdrs = data[0].map(function(h){ return String(h).trim(); });
    var tsIdx  = hdrs.indexOf('event_timestamp');
    var sidIdx = hdrs.indexOf('shipment_id');

    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue; // skip empty rows

      // shipment filter
      if (shipmentIdFilter && String(row[sidIdx]).trim() !== shipmentIdFilter) continue;

      // date filter
      if (dateFrom || dateTo) {
        var ts = String(row[tsIdx] || '');
        if (dateFrom && ts < fromUTC) continue;
        if (dateTo   && ts > toUTC) continue;
      }

      var obj = {};
      for (var j = 0; j < hdrs.length; j++) {
        obj[hdrs[j]] = row[j] != null ? String(row[j]) : '';
      }
      events.push(obj);
    }
  });

  return events;
}

// ── Query: filter values for dropdowns ──────────────────────

function handleGetAuditLogFilterValues(params) {
  var cacheKey = 'audit_filter_values_v1';
  var cache    = CacheService.getScriptCache();
  var cached   = cache.get(cacheKey);
  if (cached) {
    try { return { success: true, data: JSON.parse(cached) }; } catch(e) {}
  }

  try {
    var sh   = _historySheet();
    var data = sh.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: { clients: [], actors: [], eventTypes: [] } };

    var hdrs     = data[0].map(function(h){ return String(h).trim(); });
    var cIdx     = hdrs.indexOf('client_name');
    var aIdx     = hdrs.indexOf('actor_name');
    var etIdx    = hdrs.indexOf('event_type');

    var clients  = {}, actors = {}, eventTypes = {};
    for (var i = 1; i < data.length; i++) {
      if (!data[i][0]) continue;
      var c = String(data[i][cIdx] || '').trim();
      var a = String(data[i][aIdx] || '').trim();
      var t = String(data[i][etIdx]|| '').trim();
      if (c) clients[c]    = 1;
      if (a) actors[a]     = 1;
      if (t) eventTypes[t] = 1;
    }

    var result = {
      clients:    Object.keys(clients).sort(),
      actors:     Object.keys(actors).sort(),
      eventTypes: Object.keys(eventTypes).sort(),
    };

    cache.put(cacheKey, JSON.stringify(result), 900); // 15 min
    return { success: true, data: result };
  } catch(err) {
    return { success: false, message: err.message };
  }
}

// ── CSV export ───────────────────────────────────────────────

function handleExportAuditLogCsv(body) {
  try {
    var r = handleGetGlobalAuditLog(Object.assign({}, body, { pageSize: 5000, page: 1 }));
    if (!r.success) return r;

    var rows = [_HISTORY_HEADERS.join(',')];
    r.events.forEach(function(e) {
      var line = _HISTORY_HEADERS.map(function(h) {
        var v = String(e[h] || '').replace(/"/g,'""');
        return '"' + v + '"';
      }).join(',');
      rows.push(line);
    });

    return { success: true, csv: rows.join('\r\n'), rowCount: r.events.length };
  } catch(err) {
    return { success: false, message: err.message };
  }
}

// ── Archival job ─────────────────────────────────────────────

function archiveOldHistoryEvents() {
  var props    = PropertiesService.getScriptProperties();
  var settings = _historyRetentionSettings();
  if (!settings.archiveEnabled) return;

  var cutoff = new Date(Date.now() - settings.activeRetentionDays * 86400000).toISOString();
  var sh     = _historySheet();
  var data   = sh.getDataRange().getValues();
  if (data.length < 2) return;

  var hdrs   = data[0].map(function(h){ return String(h).trim(); });
  var tsIdx  = hdrs.indexOf('event_timestamp');

  // Find rows to move (oldest first to avoid row-shift issues)
  var toMove = [];
  for (var i = 1; i < data.length; i++) {
    var ts = String(data[i][tsIdx] || '');
    if (ts && ts < cutoff) toMove.push({ rowNum: i + 1, data: data[i] });
  }

  if (!toMove.length) return;

  var BATCH = 200;
  /* A325 — toMove is recomputed on every run AFTER the previous batch was deleted, so it always starts
     at the first row still to move. The old saved offset skipped past it: with 201-399 old rows the
     second run sliced nothing, getRange(…, 0 rows) threw, and the offset was never cleared again. */
  if (props.getProperty('archive_progress') !== null) props.deleteProperty('archive_progress');
  var batch     = toMove.slice(0, BATCH);

  // Write to archive
  var archSh    = _historyArchiveSheet();
  var archData  = batch.map(function(r){ return r.data; });
  archSh.getRange(archSh.getLastRow() + 1, 1, archData.length, _HISTORY_HEADERS.length).setValues(archData);

  // Delete from active (delete rows from bottom to top to preserve indices)
  var rowNums = batch.map(function(r){ return r.rowNum; }).sort(function(a,b){ return b-a; });
  rowNums.forEach(function(rn){ sh.deleteRow(rn); });

  // Check if archive needs year-bucketing
  _historyMaybeRotateArchive(archSh, settings);

  if (toMove.length > batch.length) {
    // Re-trigger for next batch
    ScriptApp.newTrigger('archiveOldHistoryEvents').timeBased().after(1000).create();
  }
}

function _historyMaybeRotateArchive(archSh, settings) {
  try {
    if (archSh.getLastRow() < 100000) return;
    var ss      = SpreadsheetApp.openById(USERS_SHEET_ID);
    var data    = archSh.getDataRange().getValues();
    var hdrs    = data[0].map(function(h){ return String(h).trim(); });
    var tsIdx   = hdrs.indexOf('event_timestamp');
    var yearMap = {};

    for (var i = 1; i < data.length; i++) {
      var ts = String(data[i][tsIdx] || '');
      if (!ts) continue;
      var yr = ts.substring(0, 4);
      if (!yearMap[yr]) yearMap[yr] = [];
      yearMap[yr].push(data[i]);
    }

    // Move oldest year to a bucketed sheet
    var years = Object.keys(yearMap).sort();
    if (years.length < 2) return; // keep at least 2 years active
    var yr    = years[0];
    var shName= 'ShipmentHistoryArchive_' + yr;
    var yrSh  = _getOrCreateSheet(ss, shName, _HISTORY_HEADERS);
    var rows  = yearMap[yr];
    if (rows.length) {
      yrSh.getRange(yrSh.getLastRow() + 1, 1, rows.length, _HISTORY_HEADERS.length).setValues(rows);
    }

    // Delete those rows from main archive (bottom-up by row index)
    var toDelete = [];
    for (var j = 1; j < data.length; j++) {
      if (String(data[j][tsIdx] || '').substring(0, 4) === yr) toDelete.push(j + 1);
    }
    toDelete.sort(function(a,b){ return b-a; }).forEach(function(rn){ archSh.deleteRow(rn); });

    // Purge if enabled
    if (settings.purgeEnabled) {
      var purgeCutoff = new Date(Date.now() - settings.archiveRetentionDays * 86400000).toISOString();
      var yrData = yrSh.getDataRange().getValues();
      var yrHdrs = yrData[0].map(function(h){ return String(h).trim(); });
      var yrTsIdx= yrHdrs.indexOf('event_timestamp');
      var purgeRows = [];
      for (var k = 1; k < yrData.length; k++) {
        if (String(yrData[k][yrTsIdx] || '') < purgeCutoff) purgeRows.push(k + 1);
      }
      purgeRows.sort(function(a,b){ return b-a; }).forEach(function(rn){ yrSh.deleteRow(rn); });
    }
  } catch(e) { /* non-fatal */ }
}

// ── Install archival trigger ─────────────────────────────────

function _installHistoryArchiveTrigger() {
  // Remove existing daily triggers for this function to avoid duplicates
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'archiveOldHistoryEvents') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('archiveOldHistoryEvents')
    .timeBased().everyDays(1).atHour(2).create();
}

// ── onEdit installable trigger — best-effort manual edit detection ──

function onShipmentSheetEdit(e) {
  try {
    var sh = e.source.getActiveSheet();
    if (sh.getName() !== 'Shipment Monitoring') return;
    var range   = e.range;
    var rowNum  = range.getRow();
    if (rowNum < 2) return; // header row

    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
      .map(function(h){ return String(h).trim(); });
    var colNum  = range.getColumn();
    var colName = headers[colNum - 1] || '';
    var fieldName = _HISTORY_FIELD_MAP[colName] || colName;

    var shipmentId = String(sh.getRange(rowNum, 1).getValue()).trim();
    if (!shipmentId) return;

    recordHistoryEvent({
      shipmentId:  shipmentId,
      eventType:   'MANUAL_EDIT',
      fieldName:   fieldName,
      oldValue:    String(e.oldValue || ''),
      newValue:    String(e.value    || ''),
      actorEmail:  String((e.user && e.user.getEmail()) || ''),
      actorName:   String((e.user && e.user.getEmail()) || 'unknown'),
      actorRole:   'unknown',
      source:      'manual_sheet_edit',
      contextNote: 'Manual sheet edit detected by onEdit trigger',
    });
  } catch(err) { /* never block the edit */ }
}

// ── Backfill (Option B — no-op) ─────────────────────────────

function handleBackfillHistory(body) {
  return {
    success: false,
    message: 'Backfill not applicable — this system uses Option B (empty start). History is recorded from deployment day onward.',
    trackingStart: _historyRetentionSettings().trackingStart,
  };
}

// ═══════════════════════════════════════════════════════════════
// PAYROLL SYSTEM
// ═══════════════════════════════════════════════════════════════

function _payrollEmployeesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  /* A260 — 'Pay Type' and 'Fixed Amount' are appended AFTER Status and must stay there. Every
     reader of this sheet indexes positionally: handleGetPayrollEmployees reads row[5] for Status
     and handleGet13thMonthPay reads er[5] for the same. Inserting a column ahead of Status would
     shift both silently, and the 13th-month report would begin reading a pay type as an employment
     status. A blank Pay Type means Hourly, so no existing row needs migrating.
     A309 — 'SSS Amount', 'PhilHealth Amount' and 'Date Hired' are appended after Fixed Amount for
     the same reason. _getOrCreateSheet only writes headers on a NEW sheet, so the live sheet is
     widened by hand below, exactly as _payrollRegisterSheet does for its columns 15 and 16. */
  var sheet = _getOrCreateSheet(ss, 'Payroll Employees', [
    'Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status',
    'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'
  ]);
  try {
    // A312 — column 12 'Username': the login whose dashboard receives this employee's released payslip
    // A321 — column 13 'TIN': the 1604-C alphalist and the 2316 need it
    [[9, 'SSS Amount'], [10, 'PhilHealth Amount'], [11, 'Date Hired'], [12, 'Username'], [13, 'TIN']].forEach(function (c) {
      if (sheet.getLastColumn() < c[0] || !String(sheet.getRange(1, c[0]).getValue()).trim()) sheet.getRange(1, c[0]).setValue(c[1]);
    });
  } catch (e) { /* labelling is cosmetic — a failure must not block payroll */ }
  return sheet;
}
/* A309 — the Date Hired cell as YYYY-MM-DD. Sheets coerces a written date string into a Date, so a
   Date comes back through formatDate (local getters); a string is trimmed to its date part. */
function _payrollDateCell(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : formatDate(v);
  var s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function _payrollHoursSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Payroll Hours', [
    'Period', 'Employee', 'Date', 'Day Type', 'Hours'
  ]);
}
/* A229 — 'Incentive' is column 15, and it is APPENDED. Never insert it.
 *
 * Every read of this sheet is positional (handleGetPayrollRegister walks row[0]..row[13]; the
 * 13th-month aggregator reads row[0] and row[2]). Putting Incentive between 'Other Income' and
 * 'Gross Pay' — where it belongs on screen — would shift Gross Pay into the Pag-IBIG slot on every
 * existing row and silently corrupt every deduction and net figure in the live book. Position 15 is
 * the only safe home; the SCREEN can order the columns however it likes.
 *
 * The header also has to be added by hand, because _getOrCreateSheet writes headers ONLY when it
 * creates the sheet — it never reconciles an existing one. So the array below covers a fresh
 * spreadsheet and the widener below covers the live one. Both are needed; neither alone is enough.
 * Same idiom already used at the MRO/MI sheets in this file; idempotent, so re-running is a no-op.
 *
 * Consequence worth knowing: the first payroll request after deploy performs a WRITE, even on a GET,
 * because that is the only entry point there is. */
function _payrollRegisterSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = _getOrCreateSheet(ss, 'Payroll Register', [
    'Period', 'Employee', 'Basic Pay', 'Holiday Pay', 'OT Pay',
    'Other Income', 'Gross Pay', 'Pag-IBIG', 'SSS', 'PhilHealth',
    'Advances', 'WTax', 'Total Deductions', 'Net Pay', 'Incentive', 'Salary Deduction'
  ]);
  try {
    if (sheet.getLastColumn() < 15 || !String(sheet.getRange(1, 15).getValue()).trim()) {
      sheet.getRange(1, 15).setValue('Incentive');
    }
    /* A275 — column 16, APPENDED for the same reason column 15 was: every read of this sheet is
       positional, so inserting 'Salary Deduction' anywhere sensible on screen would shift Gross Pay
       into the Pag-IBIG slot on every existing row. The array above covers a fresh spreadsheet, this
       covers the live one; neither alone is enough, and both are idempotent. */
    if (sheet.getLastColumn() < 16 || !String(sheet.getRange(1, 16).getValue()).trim()) {
      sheet.getRange(1, 16).setValue('Salary Deduction');
    }
  } catch (e) { /* labelling is cosmetic — a failure must not block payroll */ }
  return sheet;
}
function _payrollApprovalsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Payroll Approvals', [
    'Period', 'Cutoff Label', 'Submitted By', 'Submitted At',
    'Status', 'Approved By', 'Decided At', 'Notes',
    'Totals JSON', 'Snapshot HTML'
  ]);
}

// A198 — append-only audit of every pay-rate change: when, old→new, who, and why. The employee
// sheet only holds the CURRENT rate (overwritten on edit), so without this the prior value is lost.
function _payrollRateHistorySheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = _getOrCreateSheet(ss, 'Payroll Rate History', [
    'Recorded At', 'Employee', 'Field', 'Old Value', 'New Value', 'Change',
    'Effective Date', 'Reason', 'Changed By', 'Effective Cutoff'
  ]);
  // A440 — column 10, appended (every reader is positional); the live sheet is widened here
  try { if (!String(sheet.getRange(1, 10).getValue()).trim()) sheet.getRange(1, 10).setValue('Effective Cutoff'); } catch (e) { /* a label only */ }
  return sheet;
}

// A198 — record one pay-field change. Best-effort: a logging failure must never block the save.
function _logPayrollRateChange(employee, field, oldVal, newVal, params, isInitial) {
  try {
    var sheet = _payrollRateHistorySheet();
    var reason = String((params && params.reason) || '').trim() ||
      (isInitial ? 'Initial rate' : '');
    var words = field === 'Pay Type';                    // A440 — 'Hourly' → 'Fixed' is a change of pay too
    sheet.appendRow([
      (params && params._recordedAt) || new Date().toISOString(),   // A440 — one save, one time on all its rows
      String(employee || ''),
      String(field || 'Daily Rate'),
      isInitial ? '' : words ? String(oldVal) : (parseFloat(oldVal) || 0),
      words ? String(newVal) : parseFloat(newVal) || 0,
      isInitial || words ? '' : ((parseFloat(newVal) || 0) - (parseFloat(oldVal) || 0)),
      String((params && params.effectiveDate) || ''),
      reason,
      _resolveActor(params),
      String((params && params.effectiveCutoff) || '')              // A440
    ]);
  } catch (e) { /* swallow — history is an audit, not a gate */ }
}

function handleGetPayrollRateHistory(params) {
  try {
    var sheet = _payrollRateHistorySheet();
    var data  = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var wantEmp = params && params.employee ? String(params.employee).trim() : '';
    var out = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!r[1]) continue;
      if (wantEmp && String(r[1]).trim() !== wantEmp) continue;
      var words = String(r[2]) === 'Pay Type';                       // A440
      out.push({
        recordedAt: _dtrIso(r[0]), employee: String(r[1] || ''), field: String(r[2] || ''),
        oldValue: (r[3] === '' ? '' : words ? String(r[3]) : parseFloat(r[3]) || 0),
        newValue: words ? String(r[4]) : parseFloat(r[4]) || 0,
        change: (r[5] === '' ? '' : parseFloat(r[5]) || 0),
        effectiveDate: _payrollDateCell(r[6]) || String(r[6] || ''), reason: String(r[7] || ''), changedBy: String(r[8] || ''),
        effectiveCutoff: _snCutoff(r[9])                              // A440
      });
    }
    out.reverse();                       // newest first
    return { success: true, data: out };
  } catch (e) { return { success: false, message: e.message }; }
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   A229 — PER-CUTOFF INCENTIVES, and the per-employee record of every one ever given.

   WHY A LEDGER AND NOT A REGISTER COLUMN. The only additive earnings field before this was
   'Other Income', and it is the wrong shape for a bonus three ways at once: it lives on the EMPLOYEE
   MASTER row, so it silently re-pays every 2nd cutoff for ever; it is not editable on the payroll
   grid; and it is gated to cutoff B. A one-off bonus entered there becomes a permanent allowance
   nobody notices — which is exactly what the commission report used to instruct people to do.

   A 15th register column alone would not do either:
     • the real case is two line items ("perfect attendance 500" + "sales incentive 2,000"), and one
       column holds one number and no reason;
     • handleSavePayrollRegister DELETES every row for the period and re-appends. An employee who
       goes Inactive drops out of the client's employee list, never reaches the payload, and their
       row is erased — so their bonus history would be erased by a routine save. A history that a
       save can delete is not a history;
     • a correction would overwrite the prior figure with no trace, which is the precise failure
       Payroll Rate History was created to fix for the daily rate.

   So THIS SHEET IS THE SOURCE OF TRUTH and the register carries only a computed mirror in column 15.
   Because a row is keyed on the full 'YYYY-MM-A|B' period and NOTHING is derived from the employee
   master, an incentive cannot repeat and works identically on cutoff A. That one fact is the whole
   requirement.

   VOID, NEVER DELETE. The ask was "every incentive ever given". A typo fixed by deleting the row is
   not a record, so a mistake is voided: the row stays, renders struck through, and drops out of every
   sum via Status !== 'Voided'.

   'Source' / 'Source Ref' are blank for a manual entry. They are the landing pad for joining a
   commission to what was actually paid — free to add on a new sheet today, a migration if added later.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
var _PAYROLL_INCENTIVE_CATEGORIES = [
  'Perfect Attendance', 'Sales Incentive', 'Performance Bonus', 'Commission', 'Referral', 'Other'
];

/* A417 — FROM THIS CUTOFF ON, INCENTIVES ARE NOT PAID THROUGH PAYROLL. Neil, 29 Nov 2026: "other incomes
   doesn't come now in the payroll but goes to still expenses". An incentive is still given here (the
   ledger stays the record of who got what, and why), but it is no longer added into gross pay: accounting
   is told, confirms it, and records it in Expenses (getIncentivesToRecord / markIncentiveRecorded). Every
   cutoff BEFORE this one keeps the old rule, so nothing already saved or approved moves. The same date is
   in dashboard/js/director-home.js (INCENTIVES_OUT_OF_PAYROLL_FROM); 'YYYY-MM-A/B' compares as text. */
var INCENTIVES_OUT_OF_PAYROLL_FROM = '2026-11-B';
function _incInPayroll(period) { return String(period || '') < INCENTIVES_OUT_OF_PAYROLL_FROM; }

/* A417 — columns 15–17, APPENDED (every reader here is positional): which expense recorded it, who, when. */
var _INC_EXPENSE_HEADERS = ['Expense No', 'Expense By', 'Expense At'];
var _incColsChecked = false;
function _payrollIncentivesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sh = _getOrCreateSheet(ss, 'Payroll Incentives', [
    'Incentive ID', 'Period', 'Cutoff', 'Employee', 'Amount', 'Category', 'Reason',
    'Given By', 'Recorded At', 'Status', 'Voided By', 'Voided At', 'Source', 'Source Ref'
  ].concat(_INC_EXPENSE_HEADERS));
  if (!_incColsChecked) {                              // an existing 14-wide sheet: widen its header once
    _incColsChecked = true;
    try {
      var have = sh.getRange(1, 15, 1, 3).getValues()[0];
      if (String(have[0] || '') !== _INC_EXPENSE_HEADERS[0]) sh.getRange(1, 15, 1, 3).setValues([_INC_EXPENSE_HEADERS]);
    } catch (e) { /* a read-only moment: the headers are cosmetic, the readers are positional */ }
  }
  return sh;
}

/** Row indices shift on every delete; an ID does not. This is what void addresses. */
function _newIncentiveId() {
  return 'INC-' + Date.now() + '-' + Math.floor(Math.random() * 9000 + 1000);
}

/** Sum the ACTIVE incentives for one period into { 'period|employee': total }.
 *
 *  Read once per caller, never per row: handleSavePayrollRegister is already O(rows) deleteRow round
 *  trips and must not gain a second sheet read on top of each one. */
function _incentiveTotalsFor(period) {
  var map = {};
  try {
    var data = _payrollIncentivesSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[9] || '') === 'Voided') continue;
      if (period && String(r[1] || '') !== String(period)) continue;
      var k = String(r[1] || '') + '|' + String(r[3] || '');
      map[k] = (map[k] || 0) + (parseFloat(r[4]) || 0);
    }
  } catch (e) { /* a missing sheet means no incentives, which is a valid answer of zero */ }
  return map;
}

/* Record one incentive.
 *
 * DELIBERATELY NOT wrapped in the swallowing try/catch that _logPayrollRateChange uses. That comment
 * — "history is an audit, not a gate" — is right there, because the rate has already been written to
 * the employee row by the time it logs. HERE THE LEDGER *IS* THE WRITE: there is no other copy of the
 * money. Swallowing the error would drop a bonus and tell the director it saved. So this throws, and
 * the caller reports the failure. */
function handleSavePayrollIncentive(params) {
  try {
    var period = String((params && params.period) || '').trim();
    var employee = String((params && params.employee) || '').trim();
    var amount = parseFloat((params && params.amount) || 0) || 0;
    if (!period) return { success: false, message: 'Period required.' };
    if (!employee) return { success: false, message: 'Employee required.' };
    if (!(amount > 0)) return { success: false, message: 'Amount must be more than zero.' };
    if (!/^\d{4}-\d{2}-[AB]$/.test(period)) {
      return { success: false, message: 'Period must look like 2026-08-A.' };
    }
    /* Cutoff is DERIVED from the period, never taken from the client — two fields that can disagree
       will eventually disagree, and this one decides which payslip the money lands on. */
    var cutoff = period.slice(-1);
    // A325 — an approved cutoff is the page Management signed: an incentive added after would change it unseen
    if (_sdPeriodApproved(period)) return { success: false, message: 'Cutoff ' + period + ' is already approved — reopen it before adding an incentive.' };
    var category = String((params && params.category) || '').trim() || 'Other';
    if (_PAYROLL_INCENTIVE_CATEGORIES.indexOf(category) === -1) category = 'Other';

    var id = _newIncentiveId();
    _payrollIncentivesSheet().appendRow([
      id, period, cutoff, employee, amount, category,
      String((params && params.reason) || '').trim(),
      _resolveActor(params), new Date().toISOString(), 'Active', '', '',
      String((params && params.source) || ''), String((params && params.sourceRef) || '')
    ]);
    return { success: true, incentiveId: id, message: 'Incentive recorded.' };
  } catch (e) { return { success: false, message: e.message }; }
}

/** Void by ID. Never deletes the row — see the header note on why. */
function handleVoidPayrollIncentive(params) {
  try {
    var id = String((params && params.incentiveId) || '').trim();
    if (!id) return { success: false, message: 'incentiveId required.' };
    var sheet = _payrollIncentivesSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '') !== id) continue;
      if (String(data[i][9] || '') === 'Voided') {
        return { success: true, alreadyVoided: true, message: 'Already voided.' };
      }
      if (_sdPeriodApproved(String(data[i][1] || ''))) return { success: false, message: 'Cutoff ' + data[i][1] + ' is already approved — reopen it before voiding its incentive.' };   // A325
      sheet.getRange(i + 1, 10, 1, 3).setValues([['Voided', _resolveActor(params), new Date().toISOString()]]);
      return { success: true, message: 'Incentive voided — the record stays in the history.' };
    }
    return { success: false, message: 'Incentive not found: ' + id };
  } catch (e) { return { success: false, message: e.message }; }
}

/** Optional exact-match `employee` and/or `period`. Newest first, same shape as the rate history. */
function handleGetPayrollIncentives(params) {
  try {
    var data = _payrollIncentivesSheet().getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var wantEmp = params && params.employee ? String(params.employee).trim() : '';
    var wantPer = params && params.period ? String(params.period).trim() : '';
    var out = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!r[0]) continue;
      if (wantEmp && String(r[3] || '').trim() !== wantEmp) continue;
      if (wantPer && String(r[1] || '').trim() !== wantPer) continue;
      out.push({
        incentiveId: String(r[0] || ''), period: String(r[1] || ''), cutoff: String(r[2] || ''),
        employee: String(r[3] || ''), amount: parseFloat(r[4]) || 0,
        category: String(r[5] || ''), reason: String(r[6] || ''),
        givenBy: String(r[7] || ''), recordedAt: String(r[8] || ''),
        status: String(r[9] || 'Active'), voidedBy: String(r[10] || ''), voidedAt: String(r[11] || ''),
        source: String(r[12] || ''), sourceRef: String(r[13] || ''),
        // A417 — paid outside payroll from INCENTIVES_OUT_OF_PAYROLL_FROM: the expense that recorded it
        inPayroll: _incInPayroll(r[1]),
        expNo: String(r[14] || ''), expBy: String(r[15] || ''), expAt: String(r[16] || '')
      });
    }
    out.reverse();                       // newest first
    return { success: true, data: out, categories: _PAYROLL_INCENTIVE_CATEGORIES, outOfPayrollFrom: INCENTIVES_OUT_OF_PAYROLL_FROM };
  } catch (e) { return { success: false, message: e.message }; }
}

/* A417 — ACCOUNTING'S LIST: the incentives paid outside payroll, newest first, to be confirmed into
   Expenses. Only what the expense needs — person, type, amount, cutoff, reason, who gave it — and none of
   the rest of payroll. Voided ones are included so a void AFTER recording can be shown (accounting cannot
   delete the expense, A399: the card says who must). */
function handleGetIncentivesToRecord(params) {
  try {
    var data = _payrollIncentivesSheet().getDataRange().getValues(), out = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!r[0] || _incInPayroll(r[1])) continue;
      out.push({
        incentiveId: String(r[0] || ''), period: String(r[1] || ''), cutoff: String(r[2] || ''),
        employee: String(r[3] || ''), amount: parseFloat(r[4]) || 0, category: String(r[5] || ''),
        reason: String(r[6] || ''), givenBy: String(r[7] || ''), recordedAt: String(r[8] || ''),
        status: String(r[9] || 'Active'), voidedAt: String(r[11] || ''),
        expNo: String(r[14] || ''), expBy: String(r[15] || ''), expAt: String(r[16] || '')
      });
    }
    out.reverse();
    return { success: true, data: out, from: INCENTIVES_OUT_OF_PAYROLL_FROM };
  } catch (e) { return { success: false, message: e.message }; }
}

/* A417 — accounting confirmed it: the expense number goes on the incentive, so it leaves their list.
   Idempotent for the same expense; a DIFFERENT one is refused (it would be two expenses for one incentive).
   Refused for a voided incentive and for one paid through payroll (before the cutover). */
function handleMarkIncentiveRecorded(params) {
  return _withLock(function () {
    try {
      var id = String((params && params.incentiveId) || '').trim();
      var expNo = String((params && params.expNo) || '').trim();
      if (!id) return { success: false, message: 'incentiveId required.' };
      if (!expNo) return { success: false, message: 'expNo required.' };
      var sheet = _payrollIncentivesSheet(), data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0] || '') !== id) continue;
        if (_incInPayroll(data[i][1])) return { success: false, message: 'That incentive was paid through payroll (' + data[i][1] + ').' };
        if (String(data[i][9] || '') === 'Voided') return { success: false, voided: true, message: 'That incentive was voided — there is nothing to record.' };
        var had = String(data[i][14] || '');
        if (had && had !== expNo) return { success: false, already: had, message: 'Already recorded as ' + had + '.' };
        if (had === expNo) return { success: true, already: true, expNo: had, message: 'Already recorded as ' + had + '.' };
        sheet.getRange(i + 1, 15, 1, 3).setValues([[expNo, _resolveActor(params), new Date().toISOString()]]);
        return { success: true, expNo: expNo, message: 'Recorded as ' + expNo + '.' };
      }
      return { success: false, message: 'Incentive not found: ' + id };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/* ── A422 · the DTR counting rules: dashboard/js/dtr-model.js COPIED VERBATIM between these markers ──
   (tests/flow/dtr-store.js fails if the two ever differ; change dtr-model.js and re-copy) ── */
// >>> dtr-model.js
var DTR_TYPES = ['work', 'rest', 'leave', 'absent', 'holiday'];
var DTR_STD = { in1: '8:00', out1: '12:00', in2: '13:00', out2: '17:00' };
var DTR_DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var DTR_DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var DTR_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var DTR_AM = [480, 720], DTR_PM = [780, 1020], DTR_GRACE = 15;

function dtrPad(n) { return (n < 10 ? '0' : '') + n; }
function dtrYmd(y, m, d) { var t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() + '-' + dtrPad(t.getUTCMonth() + 1) + '-' + dtrPad(t.getUTCDate()); }
function dtrParts(ymd) { var p = String(ymd || '').split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
function dtrDow(ymd) { var p = dtrParts(ymd); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }

/** 'YYYY-MM-A' | 'YYYY-MM-B' → { from, to } (inclusive dates), or null. */
function dtrPeriodRange(period) {
  var m = /^(\d{4})-(\d{2})-([AB])$/.exec(String(period || '').trim());
  if (!m) return null;
  var y = +m[1], mo = +m[2];
  if (mo < 1 || mo > 12) return null;
  return m[3] === 'A' ? { from: dtrYmd(y, mo - 1, 26), to: dtrYmd(y, mo, 10) } : { from: dtrYmd(y, mo, 11), to: dtrYmd(y, mo, 25) };
}
/** Every date of a cutoff, in order. */
function dtrDays(period) {
  var r = dtrPeriodRange(period);
  if (!r) return [];
  var out = [], p = dtrParts(r.from), d = new Date(Date.UTC(p.y, p.m - 1, p.d)), end = r.to;
  for (var i = 0; i < 40; i++) {
    var s = d.getUTCFullYear() + '-' + dtrPad(d.getUTCMonth() + 1) + '-' + dtrPad(d.getUTCDate());
    out.push(s);
    if (s === end) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
/** The cutoff a date belongs to. */
function dtrPeriodOf(ymd) {
  var p = dtrParts(ymd);
  if (!p.y) return '';
  if (p.d >= 26) { var n = new Date(Date.UTC(p.y, p.m, 1)); return n.getUTCFullYear() + '-' + dtrPad(n.getUTCMonth() + 1) + '-A'; }
  return p.y + '-' + dtrPad(p.m) + '-' + (p.d <= 10 ? 'A' : 'B');
}

/** 'H:MM' / 'HH:MM' (24 h) → minutes, or null. */
function dtrMin(t) {
  var m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(t == null ? '' : t));
  if (!m) return null;
  var h = +m[1], mi = +m[2];
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
/** minutes → 'H:MM' (no leading zero on the hour, as on the printed record). */
function dtrFmt(min) { return min == null ? '' : Math.floor(min / 60) + ':' + dtrPad(min % 60); }
/** A typed time tidied to 'H:MM', or '' when it is not a time. */
function dtrTidy(t) { var m = dtrMin(t); return m == null ? '' : dtrFmt(m); }
function dtrR2(n) { return Math.round(n * 100) / 100; }

/** One half of the day, counted: [start, end] inside the window [w0, w1], with the grace rule on the start. */
function _dtrHalf(a, b, w) {
  if (a == null || b == null) return { mins: 0, late: false };
  var late = a > w[0] + DTR_GRACE && a < w[1];
  var s = a < w[1] ? w[0] : a;                // any time in before the half ends counts from its start (Neil, A415)
  var e = Math.min(b, w[1]);
  return { mins: Math.max(0, e - Math.max(s, w[0])), late: late };
}

/** One day's hours and what is wrong with it. day: { type, in1, out1, in2, out2, remark }. */
function dtrDayHours(day) {
  day = day || {};
  var type = DTR_TYPES.indexOf(day.type) >= 0 ? day.type : 'work';
  var problems = [];
  if (type === 'rest') return { hours: 0, counted: false, late: false, problems: problems };
  if (type === 'absent') return { hours: 0, counted: true, late: false, problems: problems };
  if (type === 'leave') {
    if (!String(day.remark || '').trim()) problems.push('Say which leave in the remarks.');
    return { hours: 8, counted: true, late: false, problems: problems };
  }
  var t = { in1: dtrMin(day.in1), out1: dtrMin(day.out1), in2: dtrMin(day.in2), out2: dtrMin(day.out2) };
  ['in1', 'out1', 'in2', 'out2'].forEach(function (k) {
    if (String(day[k] || '').trim() && t[k] == null) problems.push('"' + day[k] + '" is not a time (use 24-hour, e.g. 8:00 or 13:00).');
  });
  var segs = [];
  // straight through: a time in and a final time out with nothing between
  if (t.in1 != null && t.out1 == null && t.in2 == null && t.out2 != null) segs.push([t.in1, t.out2]);
  else {
    if ((t.in1 == null) !== (t.out1 == null)) problems.push('The morning needs both a time in and a time out.');
    else if (t.in1 != null) segs.push([t.in1, t.out1]);
    if ((t.in2 == null) !== (t.out2 == null)) problems.push('The afternoon needs both a time in and a time out.');
    else if (t.in2 != null) segs.push([t.in2, t.out2]);
  }
  var mins = 0, late = false;
  segs.forEach(function (s) {
    if (s[1] <= s[0]) { problems.push('Time out ' + dtrFmt(s[1]) + ' is not after time in ' + dtrFmt(s[0]) + '.'); return; }
    // a segment that starts in the morning window is counted against the morning, the rest against the afternoon
    var am = s[0] < DTR_AM[1] ? _dtrHalf(s[0], s[1], DTR_AM) : { mins: 0, late: false };
    var pmStart = s[0] < DTR_PM[0] ? (s[1] > DTR_PM[0] ? DTR_PM[0] : null) : s[0];
    var pm = pmStart != null && s[1] > DTR_PM[0] ? _dtrHalf(pmStart, s[1], DTR_PM) : { mins: 0, late: false };
    mins += am.mins + pm.mins;
    late = late || am.late || (s[0] >= DTR_AM[1] && pm.late);
  });
  if (type === 'holiday' && !segs.length) return { hours: 0, counted: false, late: false, problems: problems };
  if (type === 'work' && !segs.length && !problems.length) problems.push('Enter the times, or choose rest day, leave or absent.');
  return { hours: dtrR2(Math.min(8, mins / 60)), counted: true, late: late, problems: problems };
}

/** A day as it is stored: the type, tidy times (none for rest/leave/absent), the remark, and its hours. */
function dtrNormDay(day) {
  var d = day || {}, type = DTR_TYPES.indexOf(d.type) >= 0 ? d.type : 'work', timed = type === 'work' || type === 'holiday';
  var out = { date: String(d.date || ''), type: type, in1: timed ? dtrTidy(d.in1) : '', out1: timed ? dtrTidy(d.out1) : '',
              in2: timed ? dtrTidy(d.in2) : '', out2: timed ? dtrTidy(d.out2) : '', remark: String(d.remark || '').trim().slice(0, 80) };
  if (d.src === 'tap' || d.src === 'hr') out.src = d.src;                                       // A435 — where the day came from
  if (d.tap && (dtrTidy(d.tap['in']) || dtrTidy(d.tap.out))) out.tap = { 'in': dtrTidy(d.tap['in']), out: dtrTidy(d.tap.out) };
  var h = dtrDayHours(out);
  out.hours = h.hours; out.late = h.late;
  return out;
}

/** 'Mon,Tue,…' → [1,2,…] (Sunday = 0). Blank → Monday to Friday. */
function dtrWorkDays(s) {
  var list = String(s || '').split(/[\s,]+/).map(function (x) { return DTR_DOW3.indexOf(x.slice(0, 1).toUpperCase() + x.slice(1, 3).toLowerCase()); })
    .filter(function (i) { return i >= 0; });
  return list.length ? list : [1, 2, 3, 4, 5];
}
/** A435 — one day from the person's taps. tap: { in: 'H:MM', out: 'H:MM' } or null; work: a work day for them;
    holiday: the payroll holiday's name or ''; open: the day is today or later (not over yet: nothing is marked missing). */
function dtrTapDay(ymd, tap, work, holiday, open) {
  var tin = tap ? dtrMin(tap['in']) : null, tout = tap ? dtrMin(tap.out) : null, hol = String(holiday || '').toUpperCase();
  if (tin == null) {
    if (hol) return dtrNormDay({ date: ymd, type: 'holiday', remark: hol, src: 'tap' });
    if (!work) return dtrNormDay({ date: ymd, type: 'rest', src: 'tap' });
    return dtrNormDay({ date: ymd, type: 'work', remark: open ? '' : 'NO TIME IN', src: 'tap' });   // left for HR: absent, leave or the times
  }
  var noOut = tout == null, end = noOut ? (open ? null : DTR_PM[1]) : tout;
  var day = { date: ymd, type: hol ? 'holiday' : 'work', src: 'tap', tap: { 'in': dtrFmt(tin), out: noOut ? '' : dtrFmt(tout) },
              remark: [hol, noOut && !open ? 'NO TIME OUT' : ''].filter(Boolean).join(' · ') };
  if (tin < DTR_AM[1]) {                                    // a morning time in: straight through, or a morning only
    day.in1 = dtrFmt(tin);
    if (end != null) { if (end <= DTR_PM[0]) day.out1 = dtrFmt(end); else day.out2 = dtrFmt(end); }
  } else {                                                  // from noon: the afternoon
    day.in2 = dtrFmt(tin);
    if (end != null) day.out2 = dtrFmt(end);
  }
  return dtrNormDay(day);
}
/** A new DTR's days: standard times on work days, rest days off, payroll holidays named. holidays: { 'YYYY-MM-DD': name }.
    taps (A435, optional): { from: 'YYYY-MM-DD', today: 'YYYY-MM-DD', days: { 'YYYY-MM-DD': { in, out } } } — the person's
    taps; from the start date on, each day comes from them (dtrTapDay). Without taps, or before the start: as before. */
function dtrPrefill(period, workDays, holidays, taps) {
  var wd = dtrWorkDays(workDays), hol = holidays || {}, t = taps && taps.from ? taps : null;
  return dtrDays(period).map(function (ymd) {
    var work = wd.indexOf(dtrDow(ymd)) >= 0;
    if (t && ymd >= t.from) return dtrTapDay(ymd, (t.days || {})[ymd] || null, work, hol[ymd] || '', !!t.today && ymd >= t.today);
    if (hol[ymd]) return dtrNormDay({ date: ymd, type: 'holiday', remark: String(hol[ymd]).toUpperCase() });
    return work ? dtrNormDay({ date: ymd, type: 'work', in1: DTR_STD.in1, out1: DTR_STD.out1, in2: DTR_STD.in2, out2: DTR_STD.out2 })
                : dtrNormDay({ date: ymd, type: 'rest' });
  });
}
/** Totals: hours, days present (days with hours), late days, problems by date. */
function dtrTotals(days) {
  var hours = 0, present = 0, late = 0, problems = [];
  (days || []).forEach(function (d) {
    var h = dtrDayHours(d);
    hours += h.hours;
    if (h.hours > 0) present++;
    if (h.late) late++;
    h.problems.forEach(function (p) { problems.push({ date: d.date, problem: p }); });
  });
  return { hours: dtrR2(hours), present: present, late: late, problems: problems };
}
/** Hours as printed: whole numbers bare (8, 104), otherwise two decimals (6.33). */
function dtrHoursText(n) { var v = dtrR2(+n || 0); return v === Math.round(v) ? String(Math.round(v)) : v.toFixed(2); }

/** The words a cutoff prints as. */
function dtrLabels(period) {
  var r = dtrPeriodRange(period);
  if (!r) return { pill: '', covered: '', year: '', short: '' };
  var a = dtrParts(r.from), b = dtrParts(r.to), A = DTR_MONTHS[a.m - 1], B = DTR_MONTHS[b.m - 1];
  var cross = a.y !== b.y;
  return {
    pill: 'ATTENDANCE · ' + (A.slice(0, 3) + ' ' + a.d + (cross ? ', ' + a.y : '') + ' – ' + B.slice(0, 3) + ' ' + b.d + ', ' + b.y).toUpperCase(),
    covered: (A + ' ' + a.d + ' – ' + B + ' ' + b.d).toUpperCase(),
    year: cross ? a.y + '–' + b.y : String(b.y),
    short: A.slice(0, 3) + ' ' + a.d + ' – ' + B.slice(0, 3) + ' ' + b.d + (cross ? ', ' + b.y : '')
  };
}
/** 'DANDAN', 'CRYSTAL GAYLE' → 'Crystal Gayle Dandan'. */
function dtrPersonName(last, first) {
  var cap = function (s) { return String(s || '').toLowerCase().replace(/(^|[\s\-'])([a-zñ])/g, function (m0, p, c) { return p + c.toUpperCase(); }).trim(); };
  return (cap(first) + ' ' + cap(last)).trim();
}
/** A date as the record prints it: { weekday: 'Saturday', date: '26 September 2026' }. */
function dtrDateLabel(ymd) {
  var p = dtrParts(ymd);
  return { weekday: DTR_DOW[dtrDow(ymd)], date: p.d + ' ' + DTR_MONTHS[p.m - 1] + ' ' + p.y };
}

/** A437 — what a signature is tied to: one text of only what the record prints (a rest day prints nothing but the
    date). Where a day came from (src, tap) and the position are left out: they never break a signature. */
function dtrContentKey(period, employee, days) {
  return ['DTR', String(period || ''), String(employee || '')].concat((days || []).map(function (d) {
    if (d.type === 'rest') return [d.date, 'rest'].join('|');
    return [d.date, d.type, d.in1 || '', d.out1 || '', d.in2 || '', d.out2 || '', dtrHoursText(d.hours), d.late ? 'late' : '', String(d.remark || '').replace(/[|\n]/g, ' ')].join('|');
  })).join('\n');
}
// <<< dtr-model.js

/* ═══ A422 — DAILY TIME RECORDS (DTR) ════════════════════════════════════════════════════════════════
   Neil, 9 Dec 2026: HR enters each hourly employee's daily time record for a payroll cutoff; the employee
   confirms it (or asks HR to correct it); HR files it with the director; a filed DTR fills that employee's
   rows of Payroll Hours. From filing on only the director edits, until the cutoff's payroll is approved.

   Who is on it: every ACTIVE, HOURLY employee in Payroll Employees with a login (col 12) — read live, never a
   list in code. Fixed salaries have no DTR.

   Statuses: Draft → With employee → Confirmed | Correction asked → Filed. Locked once Payroll Approvals shows
   the cutoff Approved. Every write is under _withLock and leaves a DTR Log row (before → after).
   The counting rules are the dtr-model.js copy just above (tests/flow/dtr-store.js keeps it identical).
   Switch: Script Property dtr=off answers every DTR action with { off: true }. */
var DTR_HEADERS = ['DTR No', 'Period', 'Employee', 'Username', 'Position', 'Days JSON', 'Total Hours', 'Days Present', 'Status',
  'Prepared By', 'Prepared At', 'Sent At', 'Employee Answer', 'Employee Note', 'Answered At', 'Filed By', 'Filed At', 'Updated By', 'Updated At'];
var DTR_ST = { draft: 'Draft', sent: 'With employee', ok: 'Confirmed', fix: 'Correction asked', filed: 'Filed' };
var _DTR_VIEW = ['hr', 'director', 'admin', 'management'];
var _DTR_EDIT = ['hr', 'director'];

function _dtrSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'DTR', DTR_HEADERS); }
function _dtrLogSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'DTR Log', ['At', 'DTR No', 'Action', 'By', 'Note', 'Before', 'After']); }
function _dtrSettingsSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'DTR Settings', ['Employee', 'Username', 'Position', 'Work Days']); }
function _dtrOn() { return String(_prop('dtr') || '').trim().toLowerCase() !== 'off'; }
function _dtrIso(v) { return v instanceof Date ? v.toISOString() : String(v == null ? '' : v); }
function _dtrNow() { return new Date().toISOString(); }
/** The signed-in person, or null for a call that carries no user (the shared secret alone never acts as a person here). */
function _dtrUser() {
  if (!_SESSION || _SESSION.backend) return null;
  return { username: String(_SESSION.username || ''), role: String(_SESSION.role || '').toLowerCase(),
           name: String(_SESSION.fullName || _SESSION.username || '') };
}
function _dtrSame(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }

function _dtrRows() {
  var sh = _dtrSheet(), data = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    var o = { rowIndex: i + 1 };
    DTR_HEADERS.forEach(function (h, k) { o[h] = data[i][k]; });
    out.push(o);
  }
  return out;
}
function _dtrOut(r, locked) {
  var days = [];
  try { days = JSON.parse(String(r['Days JSON'] || '[]')) || []; } catch (e) { days = []; }
  return {
    dtrNo: String(r['DTR No']), period: String(r['Period']), employee: String(r['Employee'] || ''), username: String(r['Username'] || ''),
    position: String(r['Position'] || ''), days: days, totalHours: parseFloat(r['Total Hours']) || 0, daysPresent: parseInt(r['Days Present'], 10) || 0,
    status: String(r['Status'] || ''), preparedBy: String(r['Prepared By'] || ''), preparedAt: _dtrIso(r['Prepared At']), sentAt: _dtrIso(r['Sent At']),
    employeeAnswer: String(r['Employee Answer'] || ''), employeeNote: String(r['Employee Note'] || ''), answeredAt: _dtrIso(r['Answered At']),
    filedBy: String(r['Filed By'] || ''), filedAt: _dtrIso(r['Filed At']), updatedBy: String(r['Updated By'] || ''), updatedAt: _dtrIso(r['Updated At']),
    locked: !!locked
  };
}
function _dtrPut(rowIndex, obj) {
  var vals = DTR_HEADERS.map(function (h) { var v = obj[h]; return v === undefined || v === null ? '' : v; });
  var sh = _dtrSheet();
  if (rowIndex) sh.getRange(rowIndex, 1, 1, DTR_HEADERS.length).setValues([vals]);
  else sh.appendRow(vals);
}
function _dtrLog(no, action, by, note, before, after) {
  try { _dtrLogSheet().appendRow([_dtrNow(), no, action, by, String(note || '').slice(0, 500), String(before || '').slice(0, 2000), String(after || '').slice(0, 2000)]); } catch (e) {}
}
/** Is this cutoff's payroll approved? Then its DTRs are locked. */
function _dtrApproved(period) {
  try {
    var data = _payrollApprovalsSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(period) && String(data[i][4] || '').toLowerCase() === 'approved') return true;
    }
  } catch (e) {}
  return false;
}
/** Active hourly employees with a login: { employee: 'LAST, FIRST', username }. */
function _dtrEligible() {
  var data = _payrollEmployeesSheet().getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[0] && !r[1]) continue;
    if (String(r[5] || 'Active') !== 'Active') continue;
    if (String(r[6] || '') === 'Fixed') continue;
    var u = String(r[11] || '').trim();
    if (!u) continue;
    out.push({ employee: String(r[0] || '') + ', ' + String(r[1] || ''), username: u });
  }
  return out;
}
function _dtrSettings() {
  var data = _dtrSettingsSheet().getDataRange().getValues(), out = {};
  for (var i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    out[String(data[i][0])] = { rowIndex: i + 1, username: String(data[i][1] || ''), position: String(data[i][2] || ''), workDays: String(data[i][3] || '') };
  }
  return out;
}
function _dtrSaveSetting(employee, username, position, workDays) {
  var s = _dtrSettings()[employee], sh = _dtrSettingsSheet();
  var row = [employee, username || (s && s.username) || '', position != null ? position : (s ? s.position : ''), workDays != null ? workDays : (s ? s.workDays : '')];
  if (s) sh.getRange(s.rowIndex, 1, 1, 4).setValues([row]); else sh.appendRow(row);
}
function _dtrHolidays(period) {
  var data = _payrollHolidaysSheet().getDataRange().getValues(), out = {}, days = dtrDays(period);
  for (var i = 1; i < data.length; i++) {
    var dv = data[i][1], ds = dv instanceof Date ? formatDate(dv) : String(dv || '').slice(0, 10);
    if (days.indexOf(ds) >= 0) out[ds] = (String(data[i][2] || 'Regular') + ' holiday');
  }
  return out;
}
function _dtrSignOffs() {
  return { checkedBy: _prop('dtrCheckedBy') || 'Neil Estur', approvedBy: _prop('dtrApprovedBy') || 'Hilario Estur' };
}
/** The days a save may hold: exactly the cutoff's dates, each normalised and counted by the shared rules. */
function _dtrCleanDays(period, raw) {
  var want = dtrDays(period), got = {};
  (raw || []).forEach(function (d) { if (d && d.date) got[String(d.date)] = d; });
  var missing = want.filter(function (ds) { return !got[ds]; });
  if (missing.length) return { error: 'The record must cover every day of the cutoff (missing ' + missing.join(', ') + ').' };
  return { days: want.map(function (ds) { return dtrNormDay(Object.assign({}, got[ds], { date: ds })); }) };
}
/** A filed DTR's hours into Payroll Hours: only this employee's rows of this cutoff are replaced. */
function _dtrFillPayroll(period, employee, days) {
  var sh = _payrollHoursSheet(), data = sh.getDataRange().getValues();
  for (var i = data.length; i >= 2; i--) {
    if (String(data[i - 1][0]) === String(period) && String(data[i - 1][1]) === String(employee)) sh.deleteRow(i);
  }
  var rows = days.filter(function (d) { return (parseFloat(d.hours) || 0) > 0; })
    .map(function (d) { return [period, employee, d.date, 'Regular', parseFloat(d.hours) || 0]; });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  return rows.length;
}
function _dtrSummary(days) {
  return (days || []).map(function (d) { return d.date.slice(5) + ' ' + d.type + (d.type === 'work' || d.type === 'holiday' ? ' ' + [d.in1, d.out1, d.in2, d.out2].join('/') : '') + ' ' + d.hours + (d.remark ? ' ' + d.remark : ''); }).join('; ');
}
function _dtrFind(no) {
  var rows = _dtrRows();
  for (var i = 0; i < rows.length; i++) if (String(rows[i]['DTR No']) === String(no)) return rows[i];
  return null;
}
function _dtrRefuse(msg, extra) { var o = { success: false, message: msg }; if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; }); return o; }

/** getDtrs({period}) — hr, director, admin, management: the cutoff's records, who is eligible, settings. */
function handleGetDtrs(params) {
  try {
    if (!_dtrOn()) return { success: true, off: true, data: [] };
    var me = _dtrUser();
    if (!me || _DTR_VIEW.indexOf(me.role) < 0) return _dtrRefuse('Daily time records are for HR, admin, management and the director.');
    var period = String((params && params.period) || '').trim();
    if (!dtrPeriodRange(period)) return _dtrRefuse('Choose a cutoff (e.g. 2026-12-A).');
    var locked = _dtrApproved(period), settings = _dtrSettings(), sigs = _sigIndex();   // A437 — who signed, never a picture
    var data = _dtrRows().filter(function (r) { return String(r['Period']) === period; }).map(function (r) { var o = _dtrOut(r, locked); o.sig = _sigOut(r, sigs); return o; });
    var have = {}; data.forEach(function (d) { have[d.employee] = 1; });
    var eligible = _dtrEligible().map(function (e) {
      var s = settings[e.employee] || {};
      return { employee: e.employee, username: e.username, position: s.position || '', workDays: s.workDays || '', hasDtr: !!have[e.employee] };
    });
    return { success: true, period: period, locked: locked, data: data, eligible: eligible, holidays: _dtrHolidays(period),
             signOffs: _dtrSignOffs(), canEdit: _DTR_EDIT.indexOf(me.role) >= 0, role: me.role, signOn: _sigOn() };
  } catch (e) { return { success: false, message: e.message }; }
}

/** getMyDtrs — the signed-in person's own records (never a draft), newest first. Identity from the token only. */
function handleGetMyDtrs(params) {
  try {
    if (!_dtrOn()) return { success: true, off: true, data: [] };
    var me = _dtrUser();
    if (!me) return _dtrRefuse('Sign in again.');
    var rows = _dtrRows().filter(function (r) { return _dtrSame(r['Username'], me.username) && String(r['Status']) !== DTR_ST.draft; });
    var sigs = _sigIndex();                                                              // A437
    var out = rows.map(function (r) {
      var o = _dtrOut(r, _dtrApproved(String(r['Period']))), s = (o.sig = _sigOut(r, sigs)).employee;
      o.mustResign = !!s && s.state !== 'valid' && (o.status === DTR_ST.ok || o.status === DTR_ST.filed);
      if (s && o.status === DTR_ST.ok && s.state === 'valid') o.undoMs = Math.max(0, SIG_UNDO_MS - (new Date().getTime() - new Date(s.at).getTime()));
      return o;
    }).sort(function (a, b) { return b.period.localeCompare(a.period); }).slice(0, 6);
    return { success: true, data: out, signOn: _sigOn() };
  } catch (e) { return { success: false, message: e.message }; }
}

/** getDtrForPdf({dtrNo} | {period}) — one record (its owner, or the four roles), or a whole cutoff (the four roles). */
function handleGetDtrForPdf(params) {
  try {
    if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
    var me = _dtrUser();
    if (!me) return _dtrRefuse('Sign in again.');
    var viewer = _DTR_VIEW.indexOf(me.role) >= 0;
    var sigs = _sigIndex(), images = {};
    /* A437 — the pictures go to Flask, which draws them on the PDF, never to a browser that asks this script itself */
    var full = function (r) {
      var o = _dtrOut(r, false); o.sig = _sigOut(r, sigs);
      Object.keys(o.sig).forEach(function (k) { if (o.sig[k].state === 'valid') images[o.sig[k].imageId] = ''; });
      return o;
    };
    var answer = function (data) {
      if (_VIA_SERVER && Object.keys(images).length) _sigRead(_mySigSheet(), MYSIG_HEADERS).forEach(function (m) {
        var id = String(m['Image Id']);
        if (id in images && _ctEq(String(m['Seal']), _mySigSeal(m))) images[id] = String(m['Image']);
      });
      return { success: true, data: data, signOffs: _dtrSignOffs(), images: _VIA_SERVER ? images : {} };
    };
    if (params && params.period && !params.dtrNo) {
      if (!viewer) return _dtrRefuse('Only HR, admin, management and the director can print a whole cutoff.');
      var p = String(params.period);
      var list = _dtrRows().filter(function (r) { return String(r['Period']) === p; }).map(full)
        .sort(function (a, b) { return a.employee.localeCompare(b.employee); });
      return answer(list);
    }
    var r = _dtrFind(params && params.dtrNo);
    if (!r) return _dtrRefuse('That daily time record was not found.');
    var own = _dtrSame(r['Username'], me.username) && String(r['Status']) !== DTR_ST.draft;
    if (!viewer && !own) return _dtrRefuse('This is not your daily time record.');
    return answer([full(r)]);
  } catch (e) { return { success: false, message: e.message }; }
}

/** startDtrs({period}) — hr, director: a draft for every eligible employee who has none yet, prefilled. */
function handleStartDtrs(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can start daily time records.');
      var period = String((params && params.period) || '').trim();
      if (!dtrPeriodRange(period)) return _dtrRefuse('Choose a cutoff (e.g. 2026-12-A).');
      if (_dtrApproved(period)) return _dtrRefuse('This cutoff\'s payroll is already approved.');
      var have = {}; _dtrRows().forEach(function (r) { if (String(r['Period']) === period) have[String(r['Employee'])] = 1; });
      var settings = _dtrSettings(), hol = _dtrHolidays(period), made = [], now = _dtrNow(), taps = _attTapsFor(period);   // A435 — the taps, from the start date
      var seq = _dtrRows().length;
      _dtrEligible().forEach(function (e) {
        if (have[e.employee]) return;
        var s = settings[e.employee] || {};
        var days = dtrPrefill(period, s.workDays || '', hol, _attTapsOf(taps, e.username)), t = dtrTotals(days);
        seq++;
        var no = 'DTR-' + period + '-' + ('00' + seq).slice(-3);
        _dtrPut(null, { 'DTR No': no, 'Period': period, 'Employee': e.employee, 'Username': e.username, 'Position': s.position || '',
          'Days JSON': JSON.stringify(days), 'Total Hours': t.hours, 'Days Present': t.present, 'Status': DTR_ST.draft,
          'Prepared By': me.name, 'Prepared At': now, 'Updated By': me.name, 'Updated At': now });
        _dtrLog(no, 'started', me.name, '', '', _dtrSummary(days));
        made.push(no);
      });
      return { success: true, made: made, message: made.length ? made.length + ' record(s) started.' : 'Everyone already has a record for this cutoff.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** saveDtr({dtrNo, days, position}) — HR while Draft / Correction asked; the director at any stage until locked. */
function handleSaveDtr(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can change a daily time record.');
      var r = _dtrFind(params && params.dtrNo);
      if (!r) return _dtrRefuse('That daily time record was not found.');
      var period = String(r['Period']), st = String(r['Status']);
      if (_dtrApproved(period)) return _dtrRefuse('This cutoff\'s payroll is approved — the record is locked.', { locked: true });
      if (me.role !== 'director' && st !== DTR_ST.draft && st !== DTR_ST.fix) {
        return _dtrRefuse(st === DTR_ST.filed ? 'Filed with the director — only the director can change it now.' : 'It is ' + st.toLowerCase() + ' — HR can change it only before it is sent, or after a correction is asked.');
      }
      var raw; try { raw = typeof params.days === 'string' ? JSON.parse(params.days) : params.days; } catch (e) { return _dtrRefuse('Could not read the days.'); }
      var clean = _dtrCleanDays(period, raw);
      if (clean.error) return _dtrRefuse(clean.error);
      clean.days = _attKeepTaps(JSON.parse(String(r['Days JSON'] || '[]')), clean.days);   // A435 — the taps are the server's; a changed tapped day is HR's
      var t = dtrTotals(clean.days), before = _dtrSummary(JSON.parse(String(r['Days JSON'] || '[]')));
      var pos = params.position != null ? String(params.position).trim().slice(0, 60) : String(r['Position'] || '');
      var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
      obj['Days JSON'] = JSON.stringify(clean.days); obj['Total Hours'] = t.hours; obj['Days Present'] = t.present; obj['Position'] = pos;
      obj['Updated By'] = me.name; obj['Updated At'] = _dtrNow();
      _dtrPut(r.rowIndex, obj);
      if (pos !== String(r['Position'] || '')) _dtrSaveSetting(String(r['Employee']), String(r['Username']), pos, null);
      var again = _sigRecheck(obj, me.name);                                              // A437 — a changed record loses its signatures
      var filled = st === DTR_ST.filed ? _dtrFillPayroll(period, String(r['Employee']), clean.days) : null;
      _dtrLog(String(r['DTR No']), me.role === 'director' && st === DTR_ST.filed ? 'edited by the director' : 'saved', me.name, '', before, _dtrSummary(clean.days));
      return { success: true, totals: t, payrollRows: filled, signAgain: again, message: (filled !== null ? 'Saved — the payroll hours were updated too.' : 'Saved.') +
        (again.length && st !== DTR_ST.draft && st !== DTR_ST.fix ? ' It has to be signed again.' : '') };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** sendDtr({dtrNo}) — HR (or the director): to the employee for confirmation. Refused while the days have problems. */
function handleSendDtr(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can send a daily time record.');
      var r = _dtrFind(params && params.dtrNo);
      if (!r) return _dtrRefuse('That daily time record was not found.');
      var st = String(r['Status']);
      if (st !== DTR_ST.draft && st !== DTR_ST.fix) return _dtrRefuse('Only a draft, or one sent back for a correction, can be sent.');
      if (_dtrApproved(String(r['Period']))) return _dtrRefuse('This cutoff\'s payroll is already approved.');
      var t = dtrTotals(JSON.parse(String(r['Days JSON'] || '[]')));
      if (t.problems.length) return _dtrRefuse('Fix ' + t.problems.length + ' day(s) first: ' + t.problems.slice(0, 3).map(function (p) { return p.date + ' ' + p.problem; }).join(' '), { problems: t.problems });
      var mine = _sigOn() ? _mySigCurrent(me.username) : null;                            // A437 — the sender signs as Prepared by
      if (_sigOn() && !mine) return _sigNeed();
      var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
      if (mine) obj['Prepared By'] = me.name;                                             // the name under the signature is the signer's
      obj['Status'] = DTR_ST.sent; obj['Sent At'] = _dtrNow(); obj['Employee Answer'] = ''; obj['Answered At'] = '';
      obj['Updated By'] = me.name; obj['Updated At'] = obj['Sent At'];
      _dtrPut(r.rowIndex, obj);
      var made = mine ? _sigAdd(r, 'prepared', me, mine) : null;
      _dtrLog(String(r['DTR No']), 'sent to the employee', me.name, made ? 'signed ' + made.ref : '', st, DTR_ST.sent);
      return { success: true, status: DTR_ST.sent, signed: made, message: 'Sent to ' + String(r['Employee']) + (made ? ' with your signature.' : '.') };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** answerDtr({dtrNo, answer: 'confirm'|'correct', note}) — the employee, on their own record only. */
function handleAnswerDtr(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me) return _dtrRefuse('Sign in again.');
      var r = _dtrFind(params && params.dtrNo);
      if (!r || !_dtrSame(r['Username'], me.username)) return _dtrRefuse('This is not your daily time record.');
      if (String(r['Status']) !== DTR_ST.sent) return _dtrRefuse('This record is not waiting for you (it is ' + String(r['Status']).toLowerCase() + ').');
      var ans = String((params && params.answer) || ''), note = String((params && params.note) || '').trim().slice(0, 500);
      if (ans !== 'confirm' && ans !== 'correct') return _dtrRefuse('Confirm it, or ask HR to correct it.');
      if (ans === 'correct' && !note) return _dtrRefuse('Say what HR should correct.');
      var mine = ans === 'confirm' && _sigOn() ? _mySigCurrent(me.username) : null;       // A437 — approving it is signing it
      if (ans === 'confirm' && _sigOn() && !mine) return _sigNeed();
      var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
      obj['Status'] = ans === 'confirm' ? DTR_ST.ok : DTR_ST.fix; obj['Employee Answer'] = ans === 'confirm' ? 'confirmed' : 'correction';
      obj['Employee Note'] = note; obj['Answered At'] = _dtrNow(); obj['Updated By'] = me.name; obj['Updated At'] = obj['Answered At'];
      _dtrPut(r.rowIndex, obj);
      var made = mine ? _sigAdd(r, 'employee', me, mine) : null;
      _dtrLog(String(r['DTR No']), ans === 'confirm' ? (made ? 'signed by the employee' : 'confirmed by the employee') : 'correction asked', me.name, made ? made.ref : note, DTR_ST.sent, obj['Status']);
      return { success: true, status: obj['Status'], signed: made, undoMs: made ? SIG_UNDO_MS : 0,
               message: ans === 'confirm' ? (made ? 'Signed. HR files it with the director.' : 'Confirmed — HR files it with the director.') : 'Sent back to HR with your note.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** fileDtrs({dtrNos}) — HR (or the director): confirmed records go to the director and fill Payroll Hours. */
function handleFileDtrs(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can file daily time records.');
      var nos; try { nos = typeof params.dtrNos === 'string' ? JSON.parse(params.dtrNos) : (params.dtrNos || []); } catch (e) { nos = []; }
      if (!nos.length) return _dtrRefuse('Choose the records to file.');
      var rows = nos.map(_dtrFind), bad = [];
      rows.forEach(function (r, i) {
        if (!r) bad.push(nos[i] + ' was not found');
        else if (String(r['Status']) !== DTR_ST.ok) bad.push(r['Employee'] + ' is ' + String(r['Status']).toLowerCase() + ', not confirmed');
        else if (_dtrApproved(String(r['Period']))) bad.push(r['Employee'] + ': the cutoff is approved');
      });
      if (bad.length) return _dtrRefuse('Nothing was filed: ' + bad.join('; ') + '.');
      var now = _dtrNow(), filed = [];
      rows.forEach(function (r) {
        var days = JSON.parse(String(r['Days JSON'] || '[]'));
        var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
        obj['Status'] = DTR_ST.filed; obj['Filed By'] = me.name; obj['Filed At'] = now; obj['Updated By'] = me.name; obj['Updated At'] = now;
        _dtrPut(r.rowIndex, obj);
        var n = _dtrFillPayroll(String(r['Period']), String(r['Employee']), days);
        _dtrLog(String(r['DTR No']), 'filed with the director', me.name, n + ' payroll day(s) written', DTR_ST.ok, DTR_ST.filed);
        filed.push(String(r['DTR No']));
      });
      return { success: true, filed: filed, message: filed.length + ' record(s) filed with the director — their payroll hours are filled in.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** saveDtrSettings({rows: [{employee, position, workDays}], checkedBy?, approvedBy?}) — HR and the director; sign-off names: the director. */
function handleSaveDtrSettings(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can change these settings.');
      var rows; try { rows = typeof params.rows === 'string' ? JSON.parse(params.rows) : (params.rows || []); } catch (e) { rows = []; }
      var known = {}; _dtrEligible().forEach(function (e) { known[e.employee] = e.username; });
      var n = 0;
      rows.forEach(function (x) {
        var emp = String((x && x.employee) || '');
        if (!known[emp]) return;
        var wd = dtrWorkDays(x.workDays).map(function (i) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i]; }).join(',');
        _dtrSaveSetting(emp, known[emp], String(x.position || '').trim().slice(0, 60), wd);
        n++;
      });
      if (params.sign !== undefined) {                                                    // A437 — signatures on or off
        if (me.role !== 'director') return _dtrRefuse('Only the director turns signatures on or off.');
        PropertiesService.getScriptProperties().setProperty('dtrSign', String(params.sign) === 'on' ? 'on' : 'off');
      }
      if (params.checkedBy !== undefined || params.approvedBy !== undefined) {
        if (me.role !== 'director') return _dtrRefuse('Only the director changes the sign-off names.');
        var props = PropertiesService.getScriptProperties();
        if (params.checkedBy !== undefined) props.setProperty('dtrCheckedBy', String(params.checkedBy).trim().slice(0, 60));
        if (params.approvedBy !== undefined) props.setProperty('dtrApprovedBy', String(params.approvedBy).trim().slice(0, 60));
      }
      return { success: true, saved: n, signOffs: _dtrSignOffs(), signOn: _sigOn(), message: 'Saved.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/* ═══ end A422 ═══════════════════════════════════════════════════════════════════════════════════════ */

/* ═══ A435 — TIME IN AND TIME OUT ═══════════════════════════════════════════════════════════════════════
   Neil, 21 Dec 2026: each hourly person taps their own time in and time out; from the start date the taps fill
   their daily time record when HR starts the cutoff (dtrPrefill with the taps, the shared rules above), and HR
   checks the record instead of typing it. Everything after HR (send, confirm, file, payroll) is the A422 flow.

   • Who: the same people as the DTR (_dtrEligible: active, hourly, with a login). Identity from the token only.
   • Time: the SERVER's clock in Manila time (UTC+8, no daylight saving) — never the phone's or computer's.
   • One time in and one time out a day. Time in from 5:00 AM to before 5:00 PM. A time out can be undone for
     5 minutes. The place follows the tap (attachTapLocation, within 3 minutes, never over a saved place):
     the tap never waits for GPS, and a tap with no place is kept and marked "No location".
   • Who sees what: the person their own; HR and the director everyone with places; admin and management
     everyone's times without places.
   • Settings live in the sheet Attendance Settings (Key | Value): switch (on/off), start (YYYY-MM-DD, default
     2027-01-11), office ('lat,lng,radius'). switch=off hides the card and gives the DTR its standard prefill.
     A sheet, not Script Properties: past 50 properties that editor turns read-only. */
var ATT_HEADERS = ['Date', 'Employee', 'Username', 'Time In', 'Time In At', 'Time Out', 'Time Out At',
  'In Lat', 'In Lng', 'In Precision', 'In Device', 'Out Lat', 'Out Lng', 'Out Precision', 'Out Device', 'Flags', 'Updated At'];
var ATT_START = '2027-01-11', ATT_UNDO_MS = 5 * 60000, ATT_PLACE_MS = 3 * 60000, ATT_FIRST = 300, ATT_LAST = 1020;
var _ATT_SEE_ALL = ['hr', 'director', 'admin', 'management'], _ATT_PLACES = ['hr', 'director'];

function _attSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'Attendance', ATT_HEADERS); }
function _attSettingsSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'Attendance Settings', ['Key', 'Value', 'Updated By', 'Updated At']); }
/** The clock (tests replace it). */
function _attNow() { return new Date(); }
/** A moment in Manila: its date and the minutes since midnight. */
function _attManila(d) {
  var m = new Date(d.getTime() + 8 * 3600000);
  return { ymd: m.getUTCFullYear() + '-' + dtrPad(m.getUTCMonth() + 1) + '-' + dtrPad(m.getUTCDate()), min: m.getUTCHours() * 60 + m.getUTCMinutes() };
}
/** A cell back as 'YYYY-MM-DD' (Sheets may have turned the text into a date). */
function _attYmd(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v == null ? '' : v).slice(0, 10); }
function _attMs(v) { if (v instanceof Date) return v.getTime(); var t = Date.parse(String(v || '')); return isNaN(t) ? 0 : t; }
function _attNum(v) { var n = parseFloat(v); return isNaN(n) ? null : n; }

function _attSettings() {
  var out = { on: true, start: ATT_START, office: null };
  try {
    var data = _attSettingsSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var k = String(data[i][0] || '').trim().toLowerCase(), v = data[i][1];
      if (k === 'switch') out.on = String(v || '').trim().toLowerCase() !== 'off';
      else if (k === 'start' && /^\d{4}-\d{2}-\d{2}$/.test(_attYmd(v))) out.start = _attYmd(v);
      else if (k === 'office') {
        var p = String(v || '').split(',').map(function (x) { return parseFloat(x); });
        if (p.length >= 2 && isFinite(p[0]) && isFinite(p[1])) out.office = { lat: p[0], lng: p[1], radius: isFinite(p[2]) && p[2] > 0 ? p[2] : 150 };
      }
    }
  } catch (e) {}
  return out;
}
function _attSaveSetting(key, value, by) {
  var sh = _attSettingsSheet(), data = sh.getDataRange().getValues(), row = [key, value, by, _dtrNow()];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim().toLowerCase() === key) { sh.getRange(i + 1, 1, 1, 4).setValues([row]); return; }
  }
  sh.appendRow(row);
}
/** The signed-in person on the time record, or null (fixed salary, inactive, no login link). */
function _attWho(me) {
  if (!me) return null;
  var list = _dtrEligible();
  for (var i = 0; i < list.length; i++) if (_dtrSame(list[i].username, me.username)) return list[i];
  return null;
}
function _attRows() {
  var data = _attSheet().getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    if (!data[i][0] && !data[i][2]) continue;
    var o = { rowIndex: i + 1 };
    ATT_HEADERS.forEach(function (h, k) { o[h] = data[i][k]; });
    o.ymd = _attYmd(o['Date']);
    out.push(o);
  }
  return out;
}
function _attFind(username, ymd) {
  var rows = _attRows();
  for (var i = 0; i < rows.length; i++) if (rows[i].ymd === ymd && _dtrSame(rows[i]['Username'], username)) return rows[i];
  return null;
}
function _attPut(r) {
  var vals = ATT_HEADERS.map(function (h) { var v = r[h]; return v === undefined || v === null ? '' : v; });
  var sh = _attSheet();
  if (r.rowIndex) sh.getRange(r.rowIndex, 1, 1, ATT_HEADERS.length).setValues([vals]); else sh.appendRow(vals);
}
function _attHM(atMs) { return atMs ? dtrFmt(_attManila(new Date(atMs)).min) : ''; }
function _attPlace(r, side, withPlace) {
  var dev = String(r[side + ' Device'] || ''), lat = _attNum(r[side + ' Lat']), lng = _attNum(r[side + ' Lng']);
  if (!withPlace) return null;
  if (lat == null || lng == null) return dev ? { none: dev } : null;
  return { lat: lat, lng: lng, acc: _attNum(r[side + ' Precision']), device: dev };
}
/** One day out: the taps (Manila H:MM from the stamps), and the places only for those allowed to see them. */
function _attOut(r, withPlace) {
  var inMs = _attMs(r['Time In At']), outMs = _attMs(r['Time Out At']);
  return { date: r.ymd, employee: String(r['Employee'] || ''), username: String(r['Username'] || ''),
           tin: _attHM(inMs), tout: _attHM(outMs), inAt: inMs ? new Date(inMs).toISOString() : '', outAt: outMs ? new Date(outMs).toISOString() : '',
           inPlace: _attPlace(r, 'In', withPlace), outPlace: _attPlace(r, 'Out', withPlace), flags: String(r['Flags'] || '') };
}
/** What the person's card shows: today's taps, the server's clock, and whether today counts yet. */
function _attMine(who, now, settings) {
  var m = _attManila(now), r = _attFind(who.username, m.ymd), s = _dtrSettings()[who.employee] || {};
  var day = r ? _attOut(r, true) : { date: m.ymd, tin: '', tout: '', inAt: '', outAt: '', inPlace: null, outPlace: null, flags: '' };
  var outMs = r ? _attMs(r['Time Out At']) : 0;
  return { success: true, on: true, today: m.ymd, nowMs: now.getTime(), nowMin: m.min, counting: m.ymd >= settings.start, start: settings.start, office: settings.office,
           workDay: dtrWorkDays(s.workDays || '').indexOf(dtrDow(m.ymd)) >= 0, day: day,
           canUndo: !!outMs && now.getTime() - outMs <= ATT_UNDO_MS, undoUntil: outMs ? new Date(outMs + ATT_UNDO_MS).toISOString() : '' };
}
/** The taps of everyone in a cutoff, for dtrPrefill: username → { from, today, days: { ymd: { in, out } } }. */
function _attTapsFor(period) {
  var st = _attSettings();
  if (!st.on) return null;
  var r = dtrPeriodRange(period);
  if (!r || r.to < st.start) return null;
  var today = _attManila(_attNow()).ymd, by = {};
  _attRows().forEach(function (x) {
    if (x.ymd < r.from || x.ymd > r.to) return;
    var u = String(x['Username'] || '').trim().toLowerCase(), inMs = _attMs(x['Time In At']), outMs = _attMs(x['Time Out At']);
    if (!u || !inMs) return;
    (by[u] = by[u] || {})[x.ymd] = { 'in': _attHM(inMs), out: _attHM(outMs) };
  });
  return { from: st.start, today: today, by: by };
}
function _attTapsOf(taps, username) {
  if (!taps) return null;
  return { from: taps.from, today: taps.today, days: taps.by[String(username || '').trim().toLowerCase()] || {} };
}
/** A saved DTR keeps its taps: what the server holds wins over what the page sent; a tapped day HR changed becomes 'hr'. */
function _attKeepTaps(oldDays, days) {
  var old = {}; (oldDays || []).forEach(function (d) { if (d && d.date) old[d.date] = d; });
  var same = function (a, b) { return ['type', 'in1', 'out1', 'in2', 'out2', 'remark'].every(function (k) { return String(a[k] || '') === String(b[k] || ''); }); };
  return days.map(function (d) {
    var o = old[d.date], n = Object.assign({}, d);
    delete n.src; delete n.tap;
    if (!o) return n;
    if (o.tap) n.tap = o.tap;
    if (o.src === 'hr' || (o.src === 'tap' && !same(o, d))) n.src = 'hr';
    else if (o.src === 'tap') n.src = 'tap';
    return n;
  });
}
function _attRefuse(msg, extra) { return _dtrRefuse(msg, extra); }

/** getMyAttendance — the signed-in person's today. { on: false } for anyone not on the time record. */
function handleGetMyAttendance(params) {
  try {
    var me = _dtrUser();
    if (!me) return _attRefuse('Sign in again.');
    var st = _attSettings();
    if (!st.on || !_dtrOn()) return { success: true, off: true, on: false };
    var who = _attWho(me);
    if (!who) return { success: true, on: false };
    return _attMine(who, _attNow(), st);
  } catch (e) { return { success: false, message: e.message }; }
}

/** timeIn — one a day, from 5:00 AM to before 5:00 PM (Manila, the server's clock). */
function handleTimeIn(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me) return _attRefuse('Sign in again.');
      var st = _attSettings();
      if (!st.on || !_dtrOn()) return { success: false, off: true, message: 'Time in and out is switched off.' };
      var who = _attWho(me);
      if (!who) return _attRefuse('You are not on the time record (fixed salary, or no payroll link). Ask HR.');
      var now = _attNow(), m = _attManila(now), r = _attFind(who.username, m.ymd);
      if (r && _attMs(r['Time In At'])) { var x = _attMine(who, now, st); x.success = false; x.message = 'You already timed in at ' + _attHM(_attMs(r['Time In At'])) + ' today.'; return x; }
      if (m.min < ATT_FIRST) return _attRefuse('Time in opens at 5:00 AM.');
      if (m.min >= ATT_LAST) return _attRefuse('It is past 5:00 PM — a time in is not taken now. Ask HR to add the day.');
      var row = r || { 'Date': m.ymd, 'Employee': who.employee, 'Username': who.username };
      row['Time In'] = dtrFmt(m.min); row['Time In At'] = now.toISOString(); row['Updated At'] = now.toISOString();
      _attPut(row);
      var out = _attMine(who, now, st);
      out.message = 'Timed in at ' + dtrFmt(m.min) + '.';
      return out;
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** timeOut — after the day's time in; once (undo within 5 minutes to take it back). */
function handleTimeOut(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me) return _attRefuse('Sign in again.');
      var st = _attSettings();
      if (!st.on || !_dtrOn()) return { success: false, off: true, message: 'Time in and out is switched off.' };
      var who = _attWho(me);
      if (!who) return _attRefuse('You are not on the time record. Ask HR.');
      var now = _attNow(), m = _attManila(now), r = _attFind(who.username, m.ymd);
      if (!r || !_attMs(r['Time In At'])) return _attRefuse('Time in first — there is no time in for today.');
      if (_attMs(r['Time Out At'])) { var x = _attMine(who, now, st); x.success = false; x.message = 'You already timed out at ' + _attHM(_attMs(r['Time Out At'])) + '.'; return x; }
      r['Time Out'] = dtrFmt(m.min); r['Time Out At'] = now.toISOString(); r['Updated At'] = now.toISOString();
      _attPut(r);
      var out = _attMine(who, now, st);
      out.message = 'Timed out at ' + dtrFmt(m.min) + '.';
      return out;
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** undoTimeOut — within 5 minutes of the time out; the time out (and its place) are cleared, the undo noted. */
function handleUndoTimeOut(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me) return _attRefuse('Sign in again.');
      var who = _attWho(me);
      if (!who) return _attRefuse('You are not on the time record.');
      var now = _attNow(), m = _attManila(now), r = _attFind(who.username, m.ymd), outMs = r ? _attMs(r['Time Out At']) : 0;
      if (!outMs) return _attRefuse('There is no time out to undo today.');
      if (now.getTime() - outMs > ATT_UNDO_MS) return _attRefuse('The 5 minutes to undo have passed. Ask HR to correct it on your daily time record.');
      r['Flags'] = (String(r['Flags'] || '') + (r['Flags'] ? '; ' : '') + 'time out ' + _attHM(outMs) + ' undone').slice(0, 300);
      ['Time Out', 'Time Out At', 'Out Lat', 'Out Lng', 'Out Precision', 'Out Device'].forEach(function (h) { r[h] = ''; });
      r['Updated At'] = now.toISOString();
      _attPut(r);
      var out = _attMine(who, now, _attSettings());
      out.message = 'Time out undone.';
      return out;
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** attachTapLocation({which: 'in'|'out', lat, lng, acc, device} | {which, none: reason}) — the place of the
    person's own tap of today, within 3 minutes of it, only where none is saved yet. */
function handleAttachTapLocation(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me) return _attRefuse('Sign in again.');
      var who = _attWho(me);
      if (!who) return _attRefuse('You are not on the time record.');
      var p = params || {}, side = p.which === 'out' ? 'Out' : p.which === 'in' ? 'In' : '';
      if (!side) return _attRefuse('Which tap?');
      var now = _attNow(), r = _attFind(who.username, _attManila(now).ymd), at = r ? _attMs(r['Time ' + side + ' At']) : 0;
      if (!at) return _attRefuse('There is no time ' + side.toLowerCase() + ' today to attach a place to.');
      if (now.getTime() - at > ATT_PLACE_MS) return _attRefuse('Too late to add the place to this tap.');
      if (String(r[side + ' Lat']) !== '' || String(r[side + ' Device'] || '') !== '') return _attRefuse('This tap already has its place.');
      if (p.none) {
        r[side + ' Device'] = ('none: ' + String(p.none).replace(/[^\w .\-]/g, '')).slice(0, 40);
      } else {
        var lat = parseFloat(p.lat), lng = parseFloat(p.lng), acc = parseFloat(p.acc);
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return _attRefuse('That is not a place.');
        r[side + ' Lat'] = Math.round(lat * 1e6) / 1e6; r[side + ' Lng'] = Math.round(lng * 1e6) / 1e6;
        r[side + ' Precision'] = isFinite(acc) && acc >= 0 ? Math.round(acc) : '';
        r[side + ' Device'] = String(p.device || '').replace(/[^\w .\-]/g, '').slice(0, 20) || 'browser';
      }
      r['Updated At'] = now.toISOString();
      _attPut(r);
      return { success: true, place: _attPlace(r, side, true) };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** getAttendance({from, to}) — hr, director (with places); admin, management (times only). At most 62 days. */
function handleGetAttendance(params) {
  try {
    var me = _dtrUser();
    if (!me || _ATT_SEE_ALL.indexOf(me.role) < 0) return _attRefuse('Time in and out is for HR, admin, management and the director.');
    var st = _attSettings(), today = _attManila(_attNow()).ymd;
    var from = String((params && params.from) || today).slice(0, 10), to = String((params && params.to) || from).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return _attRefuse('Choose the days to show.');
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 62) return _attRefuse('Show at most two months at a time.');
    var places = _ATT_PLACES.indexOf(me.role) >= 0, settings = _dtrSettings();
    var rows = _attRows().filter(function (r) { return r.ymd >= from && r.ymd <= to; }).map(function (r) { return _attOut(r, places); });
    var people = _dtrEligible().map(function (e) { var s = settings[e.employee] || {}; return { employee: e.employee, username: e.username, position: s.position || '', workDays: s.workDays || '' }; });
    return { success: true, from: from, to: to, today: today, nowMs: _attNow().getTime(), on: st.on, start: st.start, places: places,
             office: places ? st.office : null, people: people, rows: rows, holidays: _attHolidays(from, to), canSet: _ATT_PLACES.indexOf(me.role) >= 0 };
  } catch (e) { return { success: false, message: e.message }; }
}
function _attHolidays(from, to) {
  var out = {};
  try {
    var data = _payrollHolidaysSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var dv = data[i][1], ds = dv instanceof Date ? formatDate(dv) : String(dv || '').slice(0, 10);
      if (ds >= from && ds <= to) out[ds] = String(data[i][2] || 'Regular') + ' holiday';
    }
  } catch (e) {}
  return out;
}

/** saveAttendanceSettings({office: {lat, lng, radius}} | {clearOffice: true}) — HR and the director. */
function handleSaveAttendanceSettings(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me || _ATT_PLACES.indexOf(me.role) < 0) return _attRefuse('Only HR or the director can set the office.');
      var p = params || {}, o = p.office;
      if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
      if (p.clearOffice === true || p.clearOffice === 'true') { _attSaveSetting('office', '', me.name); return { success: true, office: null, message: 'Office point cleared.' }; }
      var lat = o && parseFloat(o.lat), lng = o && parseFloat(o.lng), rad = o && parseFloat(o.radius);
      if (!o || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return _attRefuse('That is not a place.');
      rad = isFinite(rad) ? Math.max(50, Math.min(1000, Math.round(rad))) : 150;
      _attSaveSetting('office', (Math.round(lat * 1e6) / 1e6) + ',' + (Math.round(lng * 1e6) / 1e6) + ',' + rad, me.name);
      return { success: true, office: _attSettings().office, message: 'Office point saved.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** refreshDtrFromTaps({dtrNo}) — HR or the director, while the record is a draft or sent back for a correction:
    the tapped days are made again from the taps; a day HR changed, and the days before the start, stay. */
function handleRefreshDtrFromTaps(params) {
  return _withLock(function () {
    try {
      if (!_dtrOn()) return { success: false, off: true, message: 'Daily time records are switched off.' };
      var me = _dtrUser();
      if (!me || _DTR_EDIT.indexOf(me.role) < 0) return _dtrRefuse('Only HR or the director can update a daily time record.');
      var r = _dtrFind(params && params.dtrNo);
      if (!r) return _dtrRefuse('That daily time record was not found.');
      var period = String(r['Period']), stt = String(r['Status']);
      if (stt !== DTR_ST.draft && stt !== DTR_ST.fix) return _dtrRefuse('Only a draft, or one sent back for a correction, takes new taps.');
      if (_dtrApproved(period)) return _dtrRefuse('This cutoff\'s payroll is approved — the record is locked.', { locked: true });
      var taps = _attTapsFor(period);
      if (!taps) return _dtrRefuse('Time in and out does not cover this cutoff.');
      var s = _dtrSettings()[String(r['Employee'])] || {};
      var fresh = dtrPrefill(period, s.workDays || '', _dtrHolidays(period), _attTapsOf(taps, r['Username'])), byDate = {};
      fresh.forEach(function (d) { byDate[d.date] = d; });
      var old = JSON.parse(String(r['Days JSON'] || '[]')), changed = 0;
      var days = old.map(function (d) {
        if (d.src !== 'tap' || !byDate[d.date]) return d;
        if (JSON.stringify(byDate[d.date]) !== JSON.stringify(d)) changed++;
        return byDate[d.date];
      });
      if (!changed) return { success: true, changed: 0, message: 'Already up to date with the taps.' };
      var t = dtrTotals(days), obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
      obj['Days JSON'] = JSON.stringify(days); obj['Total Hours'] = t.hours; obj['Days Present'] = t.present;
      obj['Updated By'] = me.name; obj['Updated At'] = _dtrNow();
      _dtrPut(r.rowIndex, obj);
      _dtrLog(String(r['DTR No']), 'updated from time in and out', me.name, changed + ' day(s)', _dtrSummary(old), _dtrSummary(days));
      return { success: true, changed: changed, totals: t, message: changed + ' day(s) updated from time in and out.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/* ═══ end A435 ═══════════════════════════════════════════════════════════════════════════════════════ */

/* ═══ A437 — SIGNATURES ON THE DAILY TIME RECORD ════════════════════════════════════════════════════════
   Neil, 21–22 Dec 2026: the employee's signature picture on their DTR's PDF when they approve it, and HR's under
   Prepared by when it is sent. A change to the record after a signature asks that person to sign again.

   • My Signatures: each person's own picture, one row per version (a replaced one stays: older records show it).
     Only a picture Flask has cleaned is stored (saveMySignature refuses a call without the server's secret), and
     only its owner reads it back; anyone else sees it only drawn on the PDF.
   • DTR Signatures: who signed which record, as what (employee / prepared), when (this server's clock), and the
     SHA-256 of exactly what the record printed (dtrContentKey). A signature shows only while the record still
     matches it. Each row carries a seal (HMAC with SIGN_SEAL_KEY, which never leaves this script), its status
     included, so a row changed by hand in the sheet no longer counts.
   • Switch: Script Property dtrSign = on (the director's setting). Off, everything below is ignored and Confirm and
     Send work exactly as in A422. */
var SIG_HEADERS = ['Sig No', 'DTR No', 'Period', 'Employee', 'Signer Username', 'Signer Name', 'Role', 'Signed At', 'Content Hash',
  'Image Id', 'Statement', 'Ref', 'Status', 'Status Note', 'Status At', 'Seal'];
var MYSIG_HEADERS = ['Image Id', 'Username', 'Image', 'Saved At', 'Consent At', 'Status', 'Seal'];
var SIG_ST = { ok: 'Valid', changed: 'Changed', undone: 'Withdrawn', old: 'Replaced' };
var SIG_UNDO_MS = 5 * 60 * 1000;
var SIG_SAYS = { employee: 'I confirm this daily time record is true and correct.', prepared: 'Prepared by me and sent to the employee.',
  issued: 'Issued by me for the company and sent to the employee.', received: 'I acknowledge receipt of this Salary Adjustment Notice.' };   // A440

function _sigSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'DTR Signatures', SIG_HEADERS); }
function _mySigSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'My Signatures', MYSIG_HEADERS); }
function _sigOn() { return String(_prop('dtrSign') || '').trim().toLowerCase() === 'on'; }
/** Now, to the second: a sheet may drop the milliseconds and the seal must still match. */
function _sigNow() { return new Date(Math.floor(new Date().getTime() / 1000) * 1000).toISOString(); }
function _sigSec(v) { var t = v ? new Date(v).getTime() : NaN; return isNaN(t) ? '' : String(Math.floor(t / 1000)); }
function _sigHex(bytes) { return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join(''); }
function _sigHash(text) { return 'h:' + _sigHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)); }
function _sigKey() {
  var k = _prop('SIGN_SEAL_KEY');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); PropertiesService.getScriptProperties().setProperty('SIGN_SEAL_KEY', k); }
  return k;
}
function _sigMac(parts) { return 's:' + _sigHex(Utilities.computeHmacSha256Signature(parts.join('\n'), _sigKey(), Utilities.Charset.UTF_8)); }
function _sigSeal(o) {
  return _sigMac(['sig', o['Sig No'], o['DTR No'], o['Period'], o['Employee'], String(o['Signer Username']).toLowerCase(), o['Signer Name'], o['Role'],
    _sigSec(o['Signed At']), o['Content Hash'], o['Image Id'], o['Ref'], o['Status'], _sigSec(o['Status At'])].map(String));
}
function _mySigSeal(o) { return _sigMac(['img', o['Image Id'], String(o['Username']).toLowerCase(), _sigHash(o['Image']), _sigSec(o['Saved At']), o['Status']].map(String)); }
/** The code printed on the PDF: a letter then a digit first, so a sheet never reads it as a date or a number. */
function _sigRef() {
  var L = 'ABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789', hex = Utilities.getUuid().replace(/-/g, ''), out = '';
  for (var i = 0; i < 8; i++) { var set = i === 0 ? L : i === 1 ? D : L + D; out += set.charAt(parseInt(hex.substr(i * 3, 3), 16) % set.length); }
  return out.slice(0, 4) + '-' + out.slice(4);
}
function _sigRead(sheet, headers) {
  var data = sheet.getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    var o = { rowIndex: i + 1 };
    headers.forEach(function (h, k) { o[h] = data[i][k]; });
    out.push(o);
  }
  return out;
}
function _sigSet(o, status, note) {
  o['Status'] = status; o['Status Note'] = String(note || '').slice(0, 200); o['Status At'] = _sigNow(); o['Seal'] = _sigSeal(o);
  _sigSheet().getRange(o.rowIndex, 1, 1, SIG_HEADERS.length).setValues([SIG_HEADERS.map(function (h) { return o[h]; })]);
}
/** { dtrNo: { employee: row, prepared: row } } — the signature standing on each record, if any (the latest). */
function _sigIndex(always) {                               // A440 — always: salary notices are signed whether or not the DTR is
  var out = {};
  if (!always && !_sigOn()) return out;
  _sigRead(_sigSheet(), SIG_HEADERS).forEach(function (r) {
    if (r['Status'] === SIG_ST.undone || r['Status'] === SIG_ST.old) return;
    var k = String(r['DTR No']); (out[k] = out[k] || {})[String(r['Role'])] = r;
  });
  return out;
}
function _sigRecordHash(r) {
  if (r && r.contentHash) return r.contentHash;            // A440 — a salary notice brings its own
  var days = []; try { days = JSON.parse(String(r['Days JSON'] || '[]')) || []; } catch (e) {}
  return _sigHash(dtrContentKey(String(r['Period']), String(r['Employee'] || ''), days));
}
/** 'valid' | 'changed' (the record is no longer what was signed) | 'broken' (the row was altered by hand). */
function _sigState(sig, hash) {
  if (!_ctEq(String(sig['Seal']), _sigSeal(sig))) return 'broken';
  return String(sig['Content Hash']) === hash ? 'valid' : 'changed';
}
/** The signatures of one record for a reply: names, times, codes — never a picture. */
function _sigOut(r, idx) {
  var mine = idx[String(r['DTR No'])];
  if (!mine) return {};
  var hash = _sigRecordHash(r), out = {};
  Object.keys(mine).forEach(function (role) {
    var s = mine[role], st = _sigState(s, hash);
    out[role] = { by: String(s['Signer Name']), at: _dtrIso(s['Signed At']), ref: String(s['Ref']), state: st,
                  changedAt: st === 'changed' ? _dtrIso(s['Status'] === SIG_ST.changed ? s['Status At'] : r['Updated At']) : '', imageId: String(s['Image Id']) };
  });
  return out;
}
function _mySigCurrent(username) {
  var rows = _sigRead(_mySigSheet(), MYSIG_HEADERS);
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i]['Status'] === 'Current' && _dtrSame(rows[i]['Username'], username)) return _ctEq(String(rows[i]['Seal']), _mySigSeal(rows[i])) ? rows[i] : null;
  }
  return null;
}
function _sigNeed() { return _dtrRefuse('Add your signature picture first.', { needSignature: true }); }
/** Put me's signature on record r as role; the one before it (if any) is kept as Replaced. Call it under _withLock. */
function _sigAdd(r, role, me, mine) {
  var sh = _sigSheet(), no = String(r['DTR No']), all = _sigRead(sh, SIG_HEADERS);
  all.forEach(function (o) {
    if (String(o['DTR No']) === no && String(o['Role']) === role && (o['Status'] === SIG_ST.ok || o['Status'] === SIG_ST.changed)) _sigSet(o, SIG_ST.old, 'signed again');
  });
  var used = {}; all.forEach(function (o) { used[String(o['Ref'])] = 1; });
  var ref = _sigRef(); while (used[ref]) ref = _sigRef();
  var now = _sigNow();
  var o = { 'Sig No': 'SIG-' + ('0000' + (all.length + 1)).slice(-5), 'DTR No': no, 'Period': String(r['Period']), 'Employee': String(r['Employee'] || ''),
    'Signer Username': me.username, 'Signer Name': me.name, 'Role': role, 'Signed At': now, 'Content Hash': _sigRecordHash(r), 'Image Id': String(mine['Image Id']),
    'Statement': SIG_SAYS[role], 'Ref': ref, 'Status': SIG_ST.ok, 'Status Note': '', 'Status At': now };
  o['Seal'] = _sigSeal(o);
  sh.appendRow(SIG_HEADERS.map(function (h) { return o[h]; }));
  return { by: me.name, at: now, ref: ref, state: 'valid', changedAt: '', imageId: o['Image Id'] };
}
/** After a save: a signature the record no longer matches is marked Changed; put back exactly as signed, it stands again. */
function _sigRecheck(r, by) {
  var mine = _sigIndex()[String(r['DTR No'])], changed = [];
  if (!mine) return changed;
  var hash = _sigRecordHash(r);
  Object.keys(mine).forEach(function (role) {
    var s = mine[role], same = String(s['Content Hash']) === hash;
    if (!_ctEq(String(s['Seal']), _sigSeal(s))) return;                              // altered by hand: never re-sealed
    if (!same) { if (s['Status'] === SIG_ST.ok) _sigSet(s, SIG_ST.changed, 'record changed by ' + by); changed.push(role); }
    else if (s['Status'] === SIG_ST.changed) _sigSet(s, SIG_ST.ok, 'record put back as signed by ' + by);
  });
  return changed;
}

/** getMySignature — the signed-in person's own picture. Identity from the token only. */
function handleGetMySignature(params) {
  try {
    var me = _dtrUser();
    if (!me) return _dtrRefuse('Sign in again.');
    if (!_sigOn() && String((params && params.use) || '') !== 'notice') return { success: true, on: false, has: false };   // A440 — a notice is signed even while the DTR's switch is off
    var m = _mySigCurrent(me.username);
    return m ? { success: true, on: true, has: true, image: String(m['Image']), savedAt: _dtrIso(m['Saved At']) } : { success: true, on: true, has: false };
  } catch (e) { return { success: false, message: e.message }; }
}
/** saveMySignature({image, consent}) — only through Flask, which has cleaned the picture and re-made it as a small PNG. */
function handleSaveMySignature(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser();
      if (!me) return _dtrRefuse('Sign in again.');
      if (!_VIA_SERVER) return _dtrRefuse('Save the signature from the portal.');
      if (!_sigOn() && String((params && params.use) || '') !== 'notice') return _dtrRefuse('Signatures are switched off.', { off: true });
      var img = String((params && params.image) || '');
      if (!/^iVBORw0KGgo[A-Za-z0-9+\/]+=*$/.test(img) || img.length > 45000) return _dtrRefuse('That is not a signature picture.');
      if (!(params && params.consent)) return _dtrRefuse('Agree to the use of your signature first.');
      var sh = _mySigSheet(), now = _sigNow();
      _sigRead(sh, MYSIG_HEADERS).forEach(function (o) {
        if (o['Status'] !== 'Current' || !_dtrSame(o['Username'], me.username)) return;
        var good = _ctEq(String(o['Seal']), _mySigSeal(o));
        o['Status'] = 'Replaced'; if (good) o['Seal'] = _mySigSeal(o);
        sh.getRange(o.rowIndex, 1, 1, MYSIG_HEADERS.length).setValues([MYSIG_HEADERS.map(function (h) { return o[h]; })]);
      });
      var n = { 'Image Id': 'IMG-' + Utilities.getUuid(), 'Username': me.username, 'Image': img, 'Saved At': now, 'Consent At': now, 'Status': 'Current' };
      n['Seal'] = _mySigSeal(n);
      sh.appendRow(MYSIG_HEADERS.map(function (h) { return n[h]; }));
      return { success: true, savedAt: now, message: 'Your signature is saved.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/** undoDtrSign({dtrNo}) — the employee, within 5 minutes and before HR files it: the record waits for them again. */
function handleUndoDtrSign(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser(), r = me && _dtrFind(params && params.dtrNo);
      if (!r || !_dtrSame(r['Username'], me.username)) return _dtrRefuse('This is not your daily time record.');
      if (String(r['Status']) !== DTR_ST.ok) return _dtrRefuse(String(r['Status']) === DTR_ST.filed ? 'HR has already filed it with the director. Ask HR to correct it.' : 'There is nothing to undo.');
      var s = (_sigIndex()[String(r['DTR No'])] || {}).employee;
      if (!s || new Date().getTime() - new Date(s['Signed At']).getTime() > SIG_UNDO_MS) return _dtrRefuse('It can be undone for 5 minutes only. Ask HR to correct it.');
      _sigSet(s, SIG_ST.undone, 'undone by ' + me.name);
      var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
      obj['Status'] = DTR_ST.sent; obj['Employee Answer'] = ''; obj['Answered At'] = ''; obj['Updated By'] = me.name; obj['Updated At'] = _dtrNow();
      _dtrPut(r.rowIndex, obj);
      _dtrLog(String(r['DTR No']), 'signature undone by the employee', me.name, String(s['Ref']), DTR_ST.ok, DTR_ST.sent);
      return { success: true, status: DTR_ST.sent, message: 'Undone. The record is waiting for you again.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/** resignDtr({dtrNo, as: 'employee'|'prepared'}) — sign again a record that changed after the signature. The record's status stays. */
function handleResignDtr(params) {
  return _withLock(function () {
    try {
      if (!_sigOn()) return _dtrRefuse('Signatures are switched off.', { off: true });
      var me = _dtrUser(), as = String((params && params.as) || 'employee'), r = me && _dtrFind(params && params.dtrNo);
      if (!r) return _dtrRefuse(me ? 'That daily time record was not found.' : 'Sign in again.');
      if (as === 'prepared' ? _DTR_EDIT.indexOf(me.role) < 0 : !_dtrSame(r['Username'], me.username)) return _dtrRefuse(as === 'prepared' ? 'Only HR or the director signs as Prepared by.' : 'This is not your daily time record.');
      var st = String(r['Status']);
      if (st === DTR_ST.draft || st === DTR_ST.fix) return _dtrRefuse('It is signed when it is sent.');
      var s = (_sigIndex()[String(r['DTR No'])] || {})[as === 'prepared' ? 'prepared' : 'employee'];
      if (!s || _sigState(s, _sigRecordHash(r)) === 'valid') return _dtrRefuse('This record does not need a new signature.');
      var mine = _mySigCurrent(me.username);
      if (!mine) return _sigNeed();
      var made = _sigAdd(r, as === 'prepared' ? 'prepared' : 'employee', me, mine);
      if (as === 'prepared' && String(r['Prepared By']) !== me.name) {
        var obj = {}; DTR_HEADERS.forEach(function (h) { obj[h] = r[h]; });
        obj['Prepared By'] = me.name; obj['Updated By'] = me.name; obj['Updated At'] = _dtrNow();
        _dtrPut(r.rowIndex, obj);
      }
      _dtrLog(String(r['DTR No']), as === 'prepared' ? 'signed again as prepared by' : 'signed again by the employee', me.name, made.ref, st, st);
      return { success: true, signed: made, message: 'Signed again.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/** verifyDtrSign({ref}) — hr, director, admin, management: what the code printed on a PDF stands for. */
function handleVerifyDtrSign(params) {
  try {
    var me = _dtrUser();
    if (!me || _DTR_VIEW.indexOf(me.role) < 0) return _dtrRefuse('Only HR, admin, management and the director can check a signature.');
    var want = String((params && params.ref) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (want.length !== 8) return _dtrRefuse('Type the 8-character Ref printed under the signature.');
    var s = _sigRead(_sigSheet(), SIG_HEADERS).filter(function (o) { return String(o['Ref']).replace(/-/g, '') === want; })[0];
    var isNotice = !!s && /^SAN-/.test(String(s['DTR No']));             // A440 — salary notices: HR and the director only
    if (!s || (isNotice && me.role !== 'hr' && me.role !== 'director')) return { success: true, found: false, message: 'No signature has this Ref.' };
    var r = isNotice ? _snSigRec(_snFind(s['DTR No'])) : _dtrFind(s['DTR No']), st = r ? _sigState(s, _sigRecordHash(r)) : 'changed';
    if (st !== 'broken' && s['Status'] === SIG_ST.undone) st = 'withdrawn';
    else if (st !== 'broken' && s['Status'] === SIG_ST.old) st = 'replaced';
    return { success: true, found: true, state: st, ref: String(s['Ref']), dtrNo: String(s['DTR No']), notice: isNotice, period: String(s['Period']), employee: String(s['Employee']),
             by: String(s['Signer Name']), role: String(s['Role']), at: _dtrIso(s['Signed At']), statement: String(s['Statement']), statusAt: _dtrIso(s['Status At']) };
  } catch (e) { return { success: false, message: e.message }; }
}
/* ═══ end A437 ═══════════════════════════════════════════════════════════════════════════════════════ */

/* ═══ A440 — THE SALARY ADJUSTMENT NOTICE ══════════════════════════════════════════════════════════════
   Neil, 22 Dec 2026: after he changes a salary the notice fills itself; he checks it and sends it to HR; HR signs it
   and forwards it to the employee, who acknowledges it with their signature. HR's own notice is signed by the
   director. The salary starts with a cutoff ("this cutoff or next cutoff, not an exact date").

   • A change of pay carries its Effective Cutoff in Payroll Rate History. _rateSteps turns those rows into the rate of
     each cutoff, so the open cutoff keeps the old rate when the next one was chosen. No cutoff on a row = every cutoff,
     as before Code.gs 15.
   • Salary Notices: one row per notice, never deleted (Cancelled stays). Signatures are A437's: the picture from My
     Signatures, the row in DTR Signatures (roles issued / received) with the hash of exactly what the notice prints.
   • Who reads a notice: the director, HR (from the moment it is sent to them), and its employee once it is forwarded. */
var SN_HEADERS = ['Notice No', 'Employee', 'Username', 'Title', 'Position', 'Department', 'Previous Amount', 'Previous Unit', 'New Amount', 'New Unit',
  'Effective Cutoff', 'Type', 'Type Other', 'Letter Date', 'Signer Role', 'Signer Name', 'Status', 'Note', 'Question', 'Reply', 'Change Key', 'Created By',
  'Created At', 'Sent By', 'Sent At', 'Signed At', 'Answered At', 'Answered How', 'Updated By', 'Updated At'];
var SN_ST = { draft: 'Draft', hr: 'With HR', back: 'Returned to director', sent: 'With employee', ask: 'Question', done: 'Acknowledged', off: 'Cancelled' };
var SN_TYPES = { merit: 1, market: 1, promotion: 1, other: 1 };
var SN_TITLES = { 'Mr.': 1, 'Ms.': 1, 'Mrs.': 1, 'Mx.': 1 };

function _snSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'Salary Notices', SN_HEADERS); }
function _snLogSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'Salary Notice Log', ['At', 'Notice No', 'Action', 'By', 'Note', 'Before', 'After']); }
function _snLog(no, action, by, note, before, after) {
  try { _snLogSheet().appendRow([_dtrNow(), no, action, by, String(note || '').slice(0, 500), String(before || ''), String(after || '')]); } catch (e) {}
}
function _snCutoff(v) { var s = String(v || '').trim(); return dtrPeriodRange(s) ? s : ''; }
function _snToday() { return Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd'); }
function _snNextCutoff(p) { var r = dtrPeriodRange(p), t = dtrParts(r.to); return dtrPeriodOf(dtrYmd(t.y, t.m, t.d + 1)); }
function _snRows() { return _sigRead(_snSheet(), SN_HEADERS); }
function _snFind(no) { return no ? _snRows().filter(function (r) { return String(r['Notice No']) === String(no); })[0] || null : null; }
function _snPut(r) {
  var vals = SN_HEADERS.map(function (h) { var v = r[h]; return v === undefined || v === null ? '' : typeof v === 'string' && /^[=+@]/.test(v) ? "'" + v : v; });   // typed text is never a formula
  if (r.rowIndex) _snSheet().getRange(r.rowIndex, 1, 1, SN_HEADERS.length).setValues([vals]); else _snSheet().appendRow(vals);
}

/* ── the rate of each cutoff ─────────────────────────────────────────────────────────────────────── */
var _RATE_FIELDS = { 'Daily Rate': 'dailyRate', 'Other Income': 'otherIncome', 'HDMF Amount': 'hdmfAmount', 'Pay Type': 'payType', 'Fixed Amount': 'fixedAmount',
  'SSS Amount': 'sssAmount', 'PhilHealth Amount': 'philhealthAmount' };
/** { 'LAST, FIRST': { dailyRate: { base, steps: [{ from, value }] } } } from the history rows that carry a cutoff. */
function _rateSteps() {
  var out = {};
  try {
    var data = _payrollRateHistorySheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i], key = _RATE_FIELDS[String(r[2])], emp = String(r[1] || '');
      if (!emp || !key || r[3] === '') continue;                          // a first rate is no change
      var val = function (v) { return key === 'payType' ? String(v) : parseFloat(v) || 0; }, cut = _snCutoff(r[9]), who = out[emp] = out[emp] || {};
      if (!cut) { delete who[key]; continue; }                            // recorded without a cutoff: it counts for all of them
      var f = who[key] = who[key] || { base: val(r[3]), steps: [] };
      f.steps = f.steps.filter(function (s) { return s.from < cut; });    // a later decision replaces what it overtakes
      f.steps.push({ from: cut, value: val(r[4]) });
    }
  } catch (e) { return {}; }
  return out;
}
/** The steps of one employee for the page: only fields whose last step is the rate on their row (a hand edit wins). */
function _rateStepsFor(who, emp) {
  var out = null;
  Object.keys(who || {}).forEach(function (k) {
    var f = who[k], last = f.steps[f.steps.length - 1];
    if (!last || last.value !== emp[k]) return;
    (out = out || {})[k] = [{ from: '', value: f.base }].concat(f.steps);
  });
  return out;
}
/** The notice changed the cutoff: every history row of that same save follows, and so does the payroll. */
function _rateSetCutoff(employee, key, cutoff) {
  var sh = _payrollRateHistorySheet();
  _rateRowsOf(sh, employee, key).forEach(function (h) {
    if (_snCutoff(h.row[9]) !== cutoff) { sh.getRange(h.at, 10).setValue(cutoff); sh.getRange(h.at, 7).setValue(dtrPeriodRange(cutoff).from); }
  });
}
/** The history rows of one save. Since Code.gs 15 they carry one time; before it, each its own, milliseconds apart. */
function _rateRowsOf(sh, employee, key) {
  var t = new Date(_dtrIso(key)).getTime();
  if (isNaN(t)) return [];
  var all = sh.getDataRange().getValues().map(function (row, i) { return { at: i + 1, row: row, off: Math.abs(new Date(_dtrIso(row[0])).getTime() - t) }; })
    .filter(function (h) { return h.at > 1 && String(h.row[1]) === employee && h.row[3] !== ''; });
  var same = all.filter(function (h) { return h.off === 0; });
  return same.length && same.some(function (h) { return _snCutoff(h.row[9]); }) ? same : all.filter(function (h) { return h.off <= 5000; });
}
/** A corrected name: the salary history follows the person, and so do notices nobody has signed yet. A signed notice
    keeps the name it was signed with (its signature is tied to it). */
function _snRenameEmployee(oldName, newName) {
  try {
    var sh = _payrollRateHistorySheet(), data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) if (String(data[i][1]) === oldName) sh.getRange(i + 1, 2).setValue(newName);
    _snRows().forEach(function (r) {
      if (String(r['Employee']) !== oldName || [SN_ST.draft, SN_ST.hr, SN_ST.back].indexOf(String(r['Status'])) < 0) return;
      r['Employee'] = newName; _snPut(r);
    });
  } catch (e) { /* the rename itself must not fail over this */ }
}
/** Hourly or Fixed in one cutoff: a change of pay type that starts later does not count yet. */
function _payTypeAt(steps, name, type, period) {
  var f = steps[name] && steps[name].payType, out = f ? f.base : type;
  if (!f || f.steps[f.steps.length - 1].value !== type) return type;
  f.steps.forEach(function (s) { if (s.from <= period) out = s.value; });
  return out;
}

/* ── one notice ──────────────────────────────────────────────────────────────────────────────────── */
/** Exactly what the notice prints, as one text: a signature holds only while this stays the same. */
function _snContent(r) {
  return ['notice', r['Notice No'], r['Employee'], r['Title'], r['Position'], r['Department'], (parseFloat(r['Previous Amount']) || 0).toFixed(2), r['Previous Unit'],
    (parseFloat(r['New Amount']) || 0).toFixed(2), r['New Unit'], r['Effective Cutoff'], r['Type'], r['Type'] === 'other' ? r['Type Other'] : '',
    _payrollDateCell(r['Letter Date']), r['Signer Role'], r['Signer Name']].map(String).join('\n');
}
/** The notice as A437's signature functions read a record. */
function _snSigRec(r) {
  return r ? { 'DTR No': r['Notice No'], 'Period': r['Effective Cutoff'], 'Employee': r['Employee'], 'Updated At': r['Updated At'], contentHash: _sigHash(_snContent(r)) } : null;
}
/** The login of someone on the payroll list ('' = none linked, null = not on the list). */
function _snLogin(name) {
  var emps = _payrollEmployeesSheet().getDataRange().getValues();
  for (var i = 1; i < emps.length; i++) if (String(emps[i][0] || '') + ', ' + String(emps[i][1] || '') === name) return String(emps[i][11] || '').trim();
  return null;
}
function _snRoleOf(username) {
  if (!username) return '';
  var data = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0].getDataRange().getValues();
  for (var i = 1; i < data.length; i++) if (_dtrSame(data[i][0], username)) return String(data[i][2] || '').trim().toLowerCase();
  return '';
}
function _snAgo(v) { var t = new Date(_dtrIso(v)).getTime(); return isNaN(t) ? Infinity : new Date().getTime() - t; }
/** How long the last signature can still be taken back by the person who gave it (0 = not any more). */
function _snUndoMs(r, me) {
  var st = String(r['Status']), left = 0, own = !!r['Username'] && _dtrSame(r['Username'], me.username);
  if (st === SN_ST.done && own && r['Answered How'] === 'portal') left = SIG_UNDO_MS - _snAgo(r['Answered At']);
  else if (st === SN_ST.sent && !own && !r['Question'] && me.role === String(r['Signer Role']) && me.name === String(r['Signer Name'])) left = SIG_UNDO_MS - _snAgo(r['Signed At']);
  return Math.max(0, left);
}
/** For a reply. The employee never gets the note between HR and the director. */
function _snOut(r, idx, me) {
  var st = String(r['Status']), own = !!r['Username'] && _dtrSame(r['Username'], me.username), sig = {};
  if (st === SN_ST.sent || st === SN_ST.ask || st === SN_ST.done) sig = _sigOut(_snSigRec(r), idx);
  if (st !== SN_ST.done) delete sig.received;
  var o = { no: String(r['Notice No']), employee: String(r['Employee']), title: String(r['Title']), position: String(r['Position']), department: String(r['Department']),
    prevAmount: parseFloat(r['Previous Amount']) || 0, prevUnit: String(r['Previous Unit']), newAmount: parseFloat(r['New Amount']) || 0, newUnit: String(r['New Unit']),
    cutoff: String(r['Effective Cutoff']), type: String(r['Type']), typeOther: String(r['Type Other']), letterDate: _payrollDateCell(r['Letter Date']) || _snToday(),
    signerRole: String(r['Signer Role']), signerName: String(r['Signer Name']), status: st, question: String(r['Question']), reply: String(r['Reply']),
    sentAt: _dtrIso(r['Sent At']), signedAt: _dtrIso(r['Signed At']), answeredAt: _dtrIso(r['Answered At']), how: String(r['Answered How']),
    hasLogin: !!String(r['Username'] || '').trim(), mine: own, undoMs: _snUndoMs(r, me), sig: sig };
  if (me.role === 'director' || (me.role === 'hr' && !own)) { o.note = String(r['Note']); o.key = _dtrIso(r['Change Key']); o.sentBy = String(r['Sent By']); o.updatedAt = _dtrIso(r['Updated At']); }
  return o;
}
/** A441 — true: a signed notice is no longer shown to its employee (HR and the director keep it). false brings it back. */
var SN_HIDE_SIGNED = true;
function _snPutAway(r, me) { return SN_HIDE_SIGNED && String(r['Status']) === SN_ST.done && _snUndoMs(r, me) <= 0; }
/** Why someone may not open it, in words. */
function _snNo(r, me) {
  var own = r && r['Username'] && _dtrSame(r['Username'], me.username);
  return _dtrRefuse(own && String(r['Status']) === SN_ST.done ? 'HR keeps your signed salary notice. Ask HR for a copy.' : 'This is not your salary notice.');
}
function _snSees(r, me) {
  var st = String(r['Status']), own = !!r['Username'] && _dtrSame(r['Username'], me.username);
  if (me.role === 'director') return true;
  if (own) return st === SN_ST.sent || st === SN_ST.ask || (st === SN_ST.done && !_snPutAway(r, me));
  return me.role === 'hr' && String(r['Signer Role']) === 'hr' && st !== SN_ST.draft && st !== SN_ST.off && !!r['Sent At'];
}
/** What the notice still lacks, in words, or ''. */
function _snLacks(r) {
  if (!SN_TITLES[String(r['Title'])]) return 'Choose Mr. or Ms. for the greeting.';
  if (!String(r['Position']).trim()) return 'Type the position.';
  if (!String(r['Department']).trim()) return 'Type the department.';
  if (!_snCutoff(r['Effective Cutoff'])) return 'Choose the cutoff the new salary starts with.';
  if (!SN_TYPES[String(r['Type'])]) return 'Choose the type of adjustment.';
  if (r['Type'] === 'other' && !String(r['Type Other']).trim()) return 'Say what the other type is.';
  return '';
}
/** What the form can fill by itself: { 'LAST, FIRST': { title, position, department, hasLogin, signer } }. */
function _snPeople(rows) {
  var out = {}, roles = {}, last = {}, set = {}, list = [];
  var users = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0].getDataRange().getValues();
  for (var u = 1; u < users.length; u++) roles[String(users[u][0] || '').trim().toLowerCase()] = String(users[u][2] || '').trim().toLowerCase();
  rows.forEach(function (r) { if (String(r['Title'])) last[String(r['Employee'])] = r; });
  try { set = _dtrSettings(); } catch (e) {}
  try { list = _employeesSheet().getDataRange().getValues().slice(1); } catch (e) {}
  var words = function (s) { return String(s || '').toLowerCase().replace(/[^a-zñ\s]/g, ' ').split(/\s+/).filter(Boolean); };
  var emps = _payrollEmployeesSheet().getDataRange().getValues();
  for (var i = 1; i < emps.length; i++) {
    if (!emps[i][0] && !emps[i][1]) continue;
    var name = String(emps[i][0] || '') + ', ' + String(emps[i][1] || ''), need = words(emps[i][0]).concat(words(emps[i][1]).slice(0, 1)), un = String(emps[i][11] || '').trim();
    var hit = list.filter(function (m) { var w = words(m[0]); return need.length > 1 && need.every(function (x) { return w.indexOf(x) >= 0; }); });
    var m = hit.length === 1 ? hit[0] : [], l = last[name] || {};
    out[name] = { title: String(l['Title'] || ''), position: String(l['Position'] || (set[name] && set[name].position) || m[1] || '').trim(),
      department: String(l['Department'] || m[2] || '').trim(), hasLogin: !!un, signer: roles[un.toLowerCase()] === 'hr' ? 'director' : 'hr' };
  }
  return out;
}

/** getSalaryNotices — the director (all, with what the form can fill) and HR (those sent to them, never their own). */
function handleGetSalaryNotices(params) {
  try {
    var me = _dtrUser();
    if (!me || (me.role !== 'director' && me.role !== 'hr')) return _dtrRefuse('Only the director and HR read the salary notices.');
    var rows = _snRows(), idx = _sigIndex(true), cut = dtrPeriodOf(_snToday());
    var out = { success: true, today: _snToday(), thisCutoff: cut, nextCutoff: _snNextCutoff(cut),
      data: rows.filter(function (r) { return _snSees(r, me) && !(me.role === 'hr' && _dtrSame(r['Username'], me.username)); }).map(function (r) { return _snOut(r, idx, me); }).reverse() };
    if (me.role === 'director') out.people = _snPeople(rows);
    return out;
  } catch (e) { return { success: false, message: e.message }; }
}
/** getMySalaryNotices — the signed-in person's own, newest first. Identity from the token only. */
function handleGetMySalaryNotices(params) {
  try {
    var me = _dtrUser();
    if (!me) return _dtrRefuse('Sign in again.');
    var mine = _snRows().filter(function (r) { return r['Username'] && _dtrSame(r['Username'], me.username) && _snSees(r, { role: '', username: me.username }); });
    var idx = mine.length ? _sigIndex(true) : {}, as = { role: '', username: me.username, name: me.name };
    return { success: true, data: mine.map(function (r) { return _snOut(r, idx, as); }).reverse() };
  } catch (e) { return { success: false, message: e.message }; }
}
/** getSalaryNoticeForPdf({no}) — whoever may read it; the pictures go to Flask only. */
function handleGetSalaryNoticeForPdf(params) {
  try {
    var me = _dtrUser();
    if (!me) return _dtrRefuse('Sign in again.');
    var r = _snFind(params && params.no);
    if (!r || !_snSees(r, me)) return _snNo(r, me);
    var o = _snOut(r, _sigIndex(true), me), images = {};
    if (_VIA_SERVER) {
      Object.keys(o.sig).forEach(function (k) { if (o.sig[k].state === 'valid') images[o.sig[k].imageId] = ''; });
      if (Object.keys(images).length) _sigRead(_mySigSheet(), MYSIG_HEADERS).forEach(function (m) {
        var id = String(m['Image Id']);
        if (id in images && _ctEq(String(m['Seal']), _mySigSeal(m))) images[id] = String(m['Image']);
      });
    }
    return { success: true, data: o, images: images };
  } catch (e) { return { success: false, message: e.message }; }
}

/** saveSalaryNotice({no?, employee, key, prevAmount, prevUnit, newAmount, newUnit, cutoff, title, position, department, type, typeOther}) —
    the director: a new draft, or a draft / returned one corrected. The amounts of a saved notice never change. */
function handleSaveSalaryNotice(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser(), p = params || {};
      if (!me || me.role !== 'director') return _dtrRefuse('Only the director writes salary notices.');
      var rows = _snRows(), r = p.no ? rows.filter(function (x) { return String(x['Notice No']) === String(p.no); })[0] : null, before = r ? String(r['Status']) : '';
      if (p.no && !r) return _dtrRefuse('That notice was not found.');
      if (r && before !== SN_ST.draft && before !== SN_ST.back) return _dtrRefuse('This notice is ' + before.toLowerCase() + '. It can be changed only as a draft or when HR returned it.');
      var cut = _snCutoff(p.cutoff);
      if (!cut) return _dtrRefuse('Choose the cutoff the new salary starts with.');
      if (!r) {
        var name = String(p.employee || ''), un = _snLogin(name);
        if (un === null) return _dtrRefuse('That employee is not on the payroll list.');
        var a = parseFloat(p.prevAmount) || 0, b = parseFloat(p.newAmount) || 0, unit = function (v) { return v === 'cutoff' ? 'cutoff' : 'day'; };
        if (b <= 0 || (a === b && unit(p.prevUnit) === unit(p.newUnit))) return _dtrRefuse('The new salary is the same as the previous one.');
        var year = _snToday().slice(0, 4), top = 0;
        rows.forEach(function (x) { var m = /^SAN-(\d{4})-(\d+)$/.exec(String(x['Notice No'])); if (m && m[1] === year) top = Math.max(top, +m[2]); });
        r = { 'Notice No': 'SAN-' + year + '-' + ('00' + (top + 1)).slice(-3), 'Employee': name, 'Username': un, 'Previous Amount': a, 'Previous Unit': unit(p.prevUnit),
          'New Amount': b, 'New Unit': unit(p.newUnit), 'Status': SN_ST.draft, 'Change Key': _dtrIso(p.key || ''), 'Created By': me.name, 'Created At': _dtrNow(),
          'Signer Role': _snRoleOf(un) === 'hr' ? 'director' : 'hr' };
      }
      if (String(r['Effective Cutoff'] || '') !== cut && r['Change Key']) {
        var had = (_rateRowsOf(_payrollRateHistorySheet(), r['Employee'], r['Change Key'])[0] || {}).row;
        var was = had ? _snCutoff(had[9]) || dtrPeriodOf(_payrollDateCell(had[6]) || _dtrIso(had[0]).slice(0, 10)) : '';
        if (was !== cut && _dtrApproved(cut)) return _dtrRefuse('The payroll of the ' + dtrLabels(cut).short + ' cutoff is already approved. Choose the next cutoff.');
        _rateSetCutoff(r['Employee'], _dtrIso(r['Change Key']), cut);
      }
      r['Effective Cutoff'] = cut;
      r['Title'] = SN_TITLES[String(p.title)] ? String(p.title) : '';
      r['Position'] = String(p.position || '').trim().slice(0, 80); r['Department'] = String(p.department || '').trim().slice(0, 60);
      r['Type'] = SN_TYPES[String(p.type)] ? String(p.type) : ''; r['Type Other'] = r['Type'] === 'other' ? String(p.typeOther || '').trim().slice(0, 40) : '';
      r['Updated By'] = me.name; r['Updated At'] = _dtrNow();
      _snPut(r);
      _snLog(r['Notice No'], p.no ? 'changed' : 'made', me.name, '', before, r['Status']);
      return { success: true, no: String(r['Notice No']), notice: _snOut(r, {}, me), lacks: _snLacks(r), message: 'Kept as a draft.' };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/** moveSalaryNotice({no, act, note}) — one step of its way. Who may take it is checked here, from the token:
      send    director  Draft / Returned   → With HR (HR's own notice: the director signs → With employee)
      recall  director  With HR            → Draft
      cancel  director  anything unfinished → Cancelled (the salary stays)
      sign    HR        With HR            → With employee, signed
      return  HR        With HR / Question → Returned to director, with a note
      reply   who signed it  Question      → With employee, with the answer
      paper   who signed it  With employee → Acknowledged, signed on paper
      acknowledge  the employee  With employee → Acknowledged, signed
      ask     the employee  With employee  → Question, with a note
      undo    who signed last, 5 minutes */
function handleMoveSalaryNotice(params) {
  return _withLock(function () {
    try {
      var me = _dtrUser(), p = params || {}, act = String(p.act || ''), note = String(p.note || '').trim().slice(0, 500);
      if (!me) return _dtrRefuse('Sign in again.');
      var r = _snFind(p.no);
      if (!r || !_snSees(r, me)) return _snNo(r, me);
      var st = String(r['Status']), own = !!r['Username'] && _dtrSame(r['Username'], me.username), dir = me.role === 'director' && !own;
      var byDir = String(r['Signer Role']) === 'director', signer = byDir ? dir : me.role === 'hr' && !own, who = _snName(r), mine = null, made = null, msg = '', now = _dtrNow(), sigRole = '';
      var not = function (say) { return _dtrRefuse('This notice is ' + st.toLowerCase() + '. ' + say); };
      if (act === 'send') {
        if (!dir) return _dtrRefuse('Only the director sends a salary notice.');
        if (st !== SN_ST.draft && st !== SN_ST.back) return not('It is already on its way.');
        var lacks = _snLacks(r); if (lacks) return _dtrRefuse(lacks, { lacks: true });
        r['Username'] = _snLogin(r['Employee']) || r['Username'];            // a login linked after the draft was made
        byDir = _snRoleOf(r['Username']) === 'hr';
        if (byDir && !(mine = _mySigCurrent(me.username))) return _sigNeed();
        r['Signer Role'] = byDir ? 'director' : 'hr'; r['Signer Name'] = byDir ? me.name : ''; r['Letter Date'] = _snToday();
        r['Sent By'] = me.name; r['Sent At'] = now; r['Note'] = ''; r['Question'] = ''; r['Reply'] = '';
        r['Status'] = byDir ? SN_ST.sent : SN_ST.hr; if (byDir) { r['Signed At'] = now; sigRole = 'issued'; }
        msg = byDir ? 'Signed and sent to ' + who + '.' : 'Sent to HR.';
      } else if (act === 'recall') {
        if (!dir) return _dtrRefuse('Only the director takes it back.');
        if (st !== SN_ST.hr) return not('It can be taken back only while HR has not signed it.');
        r['Status'] = SN_ST.draft; msg = 'Taken back. It is a draft again.';
      } else if (act === 'cancel') {
        if (!dir) return _dtrRefuse('Only the director cancels a salary notice.');
        if (st === SN_ST.done || st === SN_ST.off) return not('It cannot be cancelled.');
        r['Status'] = SN_ST.off; r['Note'] = note; msg = 'Cancelled. The salary itself does not change.';
      } else if (act === 'sign') {
        if (me.role !== 'hr' || own || byDir) return _dtrRefuse('Only HR signs this notice.');
        if (st !== SN_ST.hr) return not('It is not waiting for HR.');
        if (!(mine = _mySigCurrent(me.username))) return _sigNeed();
        r['Signer Name'] = me.name; r['Signed At'] = now; r['Status'] = SN_ST.sent; r['Note'] = ''; r['Question'] = ''; r['Reply'] = ''; sigRole = 'issued';
        msg = r['Username'] ? 'Signed and forwarded to ' + who + '.' : 'Signed. ' + who + ' has no login: print it for their signature.';
      } else if (act === 'return') {
        if (me.role !== 'hr' || own || byDir) return _dtrRefuse('Only HR returns this notice.');
        if (st !== SN_ST.hr && st !== SN_ST.ask) return not('It cannot be returned now.');
        if (!note) return _dtrRefuse('Say what the director should change.');
        r['Status'] = SN_ST.back; r['Note'] = note; msg = 'Returned to the director with your note.';
      } else if (act === 'reply') {
        if (!signer) return _dtrRefuse('Only the person who signed it answers.');
        if (st !== SN_ST.ask) return not('There is no question to answer.');
        if (!note) return _dtrRefuse('Type your answer.');
        r['Reply'] = note; r['Status'] = SN_ST.sent; msg = 'Your answer is sent to ' + who + '.';
      } else if (act === 'paper') {
        if (!signer) return _dtrRefuse('Only the person who signed it records this.');
        if (st !== SN_ST.sent) return not('It is not waiting for the employee.');
        r['Status'] = SN_ST.done; r['Answered How'] = 'paper'; r['Answered At'] = now; msg = 'Recorded: ' + who + ' signed it on paper.';
      } else if (act === 'acknowledge') {
        if (!own) return _dtrRefuse('This is not your salary notice.');
        if (st !== SN_ST.sent) return not('It is not waiting for you.');
        if (!(mine = _mySigCurrent(me.username))) return _sigNeed();
        r['Status'] = SN_ST.done; r['Answered How'] = 'portal'; r['Answered At'] = now; sigRole = 'received'; msg = 'Signed. HR and the director can see it.';
      } else if (act === 'ask') {
        if (!own) return _dtrRefuse('This is not your salary notice.');
        if (st !== SN_ST.sent) return not('It is not waiting for you.');
        if (!note) return _dtrRefuse('Type your question.');
        r['Status'] = SN_ST.ask; r['Question'] = note; r['Reply'] = ''; msg = 'Your question is sent to ' + (byDir ? 'the director' : 'HR') + '.';
      } else if (act === 'undo') {
        var asMe = own ? { role: '', username: me.username, name: me.name } : me;
        if (!_snUndoMs(r, asMe)) return _dtrRefuse('It can be undone for 5 minutes only.');
        var s = (_sigIndex(true)[String(r['Notice No'])] || {})[own ? 'received' : 'issued'];
        if (s) _sigSet(s, SIG_ST.undone, 'undone by ' + me.name);
        if (own) { r['Status'] = SN_ST.sent; r['Answered At'] = ''; r['Answered How'] = ''; msg = 'Undone. The notice is waiting for you again.'; }
        else { r['Status'] = byDir ? SN_ST.draft : SN_ST.hr; r['Signed At'] = ''; r['Signer Name'] = ''; msg = 'Undone. ' + who + ' does not see it any more.'; }
      } else return _dtrRefuse('Unknown step.');
      r['Updated By'] = me.name; r['Updated At'] = now;
      _snPut(r);
      if (sigRole) made = _sigAdd(_snSigRec(r), sigRole, me, mine);
      _snLog(r['Notice No'], act, me.name, made ? made.ref : note, st, r['Status']);
      if (act === 'send') _snReplaceOthers(r, me);
      return { success: true, status: String(r['Status']), signed: made, undoMs: made ? SIG_UNDO_MS : 0, notice: _snOut(r, _sigIndex(true), own ? { role: '', username: me.username, name: me.name } : me), message: msg };
    } catch (e) { return { success: false, message: e.message }; }
  });
}
function _snName(r) { var p = String(r['Employee']).split(','); return dtrPersonName(p[0], (p[1] || '').trim()); }
/** One salary, one notice on its way: sending a new one cancels the person's older unfinished ones (they stay listed). */
function _snReplaceOthers(r, me) {
  _snRows().forEach(function (o) {
    var st = String(o['Status']);
    if (String(o['Employee']) !== String(r['Employee']) || String(o['Notice No']) === String(r['Notice No']) || st === SN_ST.done || st === SN_ST.off) return;
    o['Status'] = SN_ST.off; o['Note'] = 'Replaced by ' + r['Notice No']; o['Updated By'] = me.name; o['Updated At'] = _dtrNow();
    _snPut(o); _snLog(o['Notice No'], 'cancel', me.name, o['Note'], st, SN_ST.off);
  });
}
/* ═══ end A440 ═══════════════════════════════════════════════════════════════════════════════════════ */


function handleGetPayrollEmployees() {
  try {
    var sheet = _payrollEmployeesSheet();
    var data  = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var results = [], steps = _rateSteps();                            // A440
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0] && !row[1]) continue;
      var dr = parseFloat(row[2]) || 0;
      results.push({ id: i, lastName: String(row[0]||''), firstName: String(row[1]||''),
        name: String(row[0]||'') + ', ' + String(row[1]||''),
        dailyRate: dr, hourlyRate: dr > 0 ? dr/8 : 0,
        otherIncome: parseFloat(row[3])||0, hdmfAmount: parseFloat(row[4])||0,
        status: String(row[5]||'Active'),
        // A260 — blank is Hourly, which is what every row written before this existed carries.
        payType: (String(row[6]||'') === 'Fixed') ? 'Fixed' : 'Hourly',
        fixedAmount: parseFloat(row[7])||0,
        // A309 — blank/0 means the page's defaults (SSS 600, PhilHealth 200); no date = eligible now
        sssAmount: parseFloat(row[8])||0, philhealthAmount: parseFloat(row[9])||0,
        dateHired: _payrollDateCell(row[10]),
        username: String(row[11]||'').trim(),                         // A312
        tin: String(row[12]||'').trim() });                           // A321
      var st = _rateStepsFor(steps[String(row[0]||'') + ', ' + String(row[1]||'')], results[results.length - 1]);
      if (st) results[results.length - 1].rateSteps = st;             // A440 — the rate of the cutoffs before a change
    }
    return { success: true, data: results, cutoffRates: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function handleSavePayrollEmployee(params) {
  try {
    var sheet = _payrollEmployeesSheet();
    var data  = sheet.getDataRange().getValues();
    var id    = parseInt(params.id) || 0;
    var newRate  = parseFloat(params.dailyRate)||0,
        newOther = parseFloat(params.otherIncome)||0,
        newHdmf  = parseFloat(params.hdmfAmount)||0;
    // A260 — anything that is not exactly 'Fixed' is Hourly, so a missing field cannot flip someone
    // onto a fixed salary by accident.
    var newType  = (String(params.payType||'') === 'Fixed') ? 'Fixed' : 'Hourly',
        newFixed = parseFloat(params.fixedAmount)||0;
    // A309 — per-employee statutory amounts; Date Hired only in YYYY-MM-DD (anything else is dropped)
    var newSss   = parseFloat(params.sssAmount)||0,
        newPhic  = parseFloat(params.philhealthAmount)||0,
        newHired = /^\d{4}-\d{2}-\d{2}$/.test(String(params.dateHired||'')) ? String(params.dateHired) : '';
    // A321 — TIN is kept when the form does not send it (an older page), never blanked by omission
    var oldTin = (id > 0 && id < data.length) ? String(data[id][12] || '') : '';
    var newTin = params.tin === undefined ? oldTin : String(params.tin || '').trim();
    if (newTin && !/^\d{3}-\d{3}-\d{3}(-\d{3,5})?$/.test(newTin)) return { success: false, message: 'A TIN is written 123-456-789 or 123-456-789-00000.' };
    var row   = [params.lastName||'', params.firstName||'',
      newRate, newOther, newHdmf, params.status||'Active', newType, newFixed, newSss, newPhic, newHired,
      String(params.username||'').trim(), newTin];                     // A312 — not a pay change, no history
    var empName = String(params.lastName||'') + ', ' + String(params.firstName||'');
    var isEdit = (id > 0 && id < data.length);
    // A325 — the id is a row number: refuse when that row is no longer the person the page opened
    if (id > 0 && params.expectName && (!isEdit || String(data[id][0]||'') + ', ' + String(data[id][1]||'') !== String(params.expectName))) {
      return { success: false, message: 'The employee list has changed since it was loaded — reload it and try again.' };
    }

    // A198 — capture the change BEFORE the in-place overwrite loses the old value.
    if (isEdit) {
      var prev = data[id];                                // header is row 0, so employee id maps to data[id]
      var oldRate = parseFloat(prev[2])||0, oldOther = parseFloat(prev[3])||0, oldHdmf = parseFloat(prev[4])||0;
      /* A440 — the change starts with a cutoff the director chose (this one or the next). An older page sends none:
         the change then works as before, on every cutoff that is not approved yet. */
      var oldType = String(prev[6]||'') === 'Fixed' ? 'Fixed' : 'Hourly', cut = _snCutoff(params.effectiveCutoff);
      var paid = newRate !== oldRate || newOther !== oldOther || newHdmf !== oldHdmf || newType !== oldType || newFixed !== (parseFloat(prev[7])||0) ||
                 newSss !== (parseFloat(prev[8])||0) || newPhic !== (parseFloat(prev[9])||0);
      if (paid && cut && _dtrApproved(cut)) return { success: false, approvedCutoff: true, message: 'The payroll of the ' + dtrLabels(cut).short + ' cutoff is already approved. Choose the next cutoff.' };
      params = Object.assign({}, params, { _recordedAt: new Date().toISOString(), effectiveCutoff: cut });
      if (cut) params.effectiveDate = dtrPeriodRange(cut).from;
      if (newType !== oldType) _logPayrollRateChange(empName, 'Pay Type', oldType, newType, params, false);
      if (newRate  !== oldRate)  _logPayrollRateChange(empName, 'Daily Rate',   oldRate,  newRate,  params, false);
      if (newOther !== oldOther) _logPayrollRateChange(empName, 'Other Income', oldOther, newOther, params, false);
      if (newHdmf  !== oldHdmf)  _logPayrollRateChange(empName, 'HDMF Amount',  oldHdmf,  newHdmf,  params, false);
      /* A260 — a fixed-salary manager is still a candidate for a raise, so the fixed amount is
         diffed and logged exactly as the daily rate is. Without this their increases would be the
         only pay changes in the company with no audit trail. */
      var oldFixed = parseFloat(prev[7])||0;
      if (newFixed !== oldFixed) _logPayrollRateChange(empName, 'Fixed Amount', oldFixed, newFixed, params, false);
      // A309 — SSS / PhilHealth changes are logged like HDMF; Date Hired is not a pay change
      var oldSss = parseFloat(prev[8])||0, oldPhic = parseFloat(prev[9])||0;
      if (newSss  !== oldSss)  _logPayrollRateChange(empName, 'SSS Amount',        oldSss,  newSss,  params, false);
      if (newPhic !== oldPhic) _logPayrollRateChange(empName, 'PhilHealth Amount', oldPhic, newPhic, params, false);
      /* A275 — "Last, First" IS the payroll key: the register, the hours grid, the incentive ledger
         and now the salary-deduction ledger are all keyed on this string, and it is edited in place.
         A married name changed here used to orphan every one of them silently. Only the deduction
         ledger is re-keyed — it is the one that decides how much comes out of someone's pay, and a
         deduction pointing at a name nobody has any more simply stops collecting with a balance
         outstanding and no error. */
      var oldName = String(prev[0]||'') + ', ' + String(prev[1]||'');
      if (oldName !== empName) { _sdRenameEmployee(oldName, empName); _snRenameEmployee(oldName, empName); }   // A440 — the history follows the person
      sheet.getRange(id+1,1,1,row.length).setValues([row]);
      // A440 — what a Salary Adjustment Notice would say, when the salary itself changed
      var was = newType !== oldType || (newType === 'Fixed' ? newFixed !== oldFixed : newRate !== oldRate);
      if (was) return { success: true, salaryChange: { employee: empName, key: params._recordedAt, cutoff: cut,
        prevAmount: oldType === 'Fixed' ? oldFixed : oldRate, prevUnit: oldType === 'Fixed' ? 'cutoff' : 'day',
        newAmount: newType === 'Fixed' ? newFixed : newRate, newUnit: newType === 'Fixed' ? 'cutoff' : 'day' } };
    } else {
      sheet.appendRow(row);
      // A new hire's starting rate is an initial record, not a "change".
      if (newRate > 0) _logPayrollRateChange(empName, 'Daily Rate', 0, newRate, params, true);
      if (newFixed > 0) _logPayrollRateChange(empName, 'Fixed Amount', 0, newFixed, params, true);   // A260
    }
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function handleDeletePayrollEmployee(params) {
  try {
    var id = parseInt(params.id)||0;
    if (id < 1) return { success: false, message: 'Invalid ID.' };
    var sheet = _payrollEmployeesSheet();
    if (id + 1 > sheet.getLastRow()) return { success: false, message: 'That employee is no longer on the list — reload it.' };
    // A325 — the id is a row number: after another delete it names the next person down
    if (params.expectName) {
      var at = sheet.getRange(id + 1, 1, 1, 2).getValues()[0];
      if (String(at[0] || '') + ', ' + String(at[1] || '') !== String(params.expectName)) {
        return { success: false, message: 'The employee list has changed since it was loaded — reload it and try again.' };
      }
    }
    sheet.deleteRow(id+1);
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   A275 — SALARY DEDUCTIONS. An employee buys something from the company and repays it from payroll.

   THE POSTINGS SHEET IS THE ONLY TRUTH. The register's 'Salary Deduction' column is a MIRROR,
   recomputed on every save and never trusted from the client — the same arrangement A229 built for
   incentives, and for the same reason: handleSavePayrollRegister DELETES every row for the period
   and re-appends, so a balance that lived in the register would be destroyed by a routine save the
   moment the employee dropped off the active list. A history a save can delete is not a history.

   THERE IS NO SCHEDULE TABLE. A running balance instead:

       remaining    = Total − Σ(active postings)
       availableNet = max(0, gross − every other deduction)
       due(period)  = min(perCutoffAmount, remaining, availableNet)

   That is the whole engine, and three things fall out of it for free:
     • the FINAL payment is exact — min(..., remaining) lands on the remainder, so rounding never
       has to be reasoned about and there is no "last instalment absorbs the difference" special case;
     • CARRY-FORWARD is automatic — a short cutoff leaves a bigger balance, so the schedule simply
       runs into extra cutoffs and the per-cutoff figure never rises, which is what was agreed;
     • a VOID or a negative correction re-opens the balance correctly, which a fixed instalment
       table cannot do.
   The instalment count is therefore a PROJECTION for display. Remaining is always money, never
   `instalments − count(postings)`.

   WHY 'due' EXCLUDES THIS PERIOD'S OWN POSTING RATHER THAN COUNTING BACKWARDS. Once a period is
   approved it has a posting. If the projection counted it as "already paid" a re-save of that period
   would compute the NEXT instalment and quietly overwrite the figure on the page Management signed.
   So postings for the period being computed are excluded from the balance, and if one exists it is
   MIRRORED rather than re-projected. Postings first, projection second, in that order.

   POSTED ON APPROVAL, NOT ON SAVE. The register is a draft that can be re-saved any number of times;
   only Payroll Approvals says money was agreed. The write is an upsert on 'Deduction No | Period'
   under a script lock, so approving twice — a double click, a stale modal — banks once.

   DRAFT IS THE APPROVAL WORKFLOW. There is no approval chain by design: the paper form is signed
   before any of this is typed. What replaces it is that a Draft deducts NOTHING and cannot be
   activated until the signed authorization is attached. That one status is the only thing standing
   between "a signed agreement" and "money coming out of someone's pay", so it is enforced here on
   the record's own data rather than on a flag the browser passes in.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */

var _SD_CADENCES = ['Every Cutoff', 'First Cutoff Only'];

function _salaryDeductionsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Salary Deductions', [
    'Deduction No', 'Employee', 'Username', 'Item', 'Purpose', 'Total Amount',
    'Per-Cutoff Amount', 'Cadence', 'Start Period', 'Status',
    'Form Doc Link', 'Form Doc Id', 'Form File Name',
    'Created By', 'Created At', 'Closed By', 'Closed At', 'Notes',
    /* A284 — cutoffs this agreement sits out, comma separated ('2026-09-B'). Appended at the END,
       house convention: every writer below is positional. Blank on every existing row, which is
       what keeps ~all live deductions behaving exactly as they did. */
    'Skip Periods'
  ]);
}

function _salaryDeductionPostingsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Salary Deduction Postings', [
    'Posting ID', 'Deduction No', 'Period', 'Employee', 'Amount',
    'Posted At', 'Posted By', 'Status', 'Notes'
  ]);
}

/** 'YYYY-MM-A' / 'YYYY-MM-B'. A is the 1st cutoff, B the 2nd — the mirror of flowCutoffKey. */
function _sdValidPeriod(p) { return /^\d{4}-\d{2}-[AB]$/.test(String(p || '')); }

/* Period keys sort correctly as plain strings: 'A' < 'B' alphabetically and the year-month prefix is
   zero padded, so '2026-09-A' < '2026-09-B' < '2026-10-A'. No date parsing anywhere in this module. */
function _sdCutoffNext(period) {
  if (!_sdValidPeriod(period)) return '';
  var y = parseInt(period.slice(0, 4), 10), m = parseInt(period.slice(5, 7), 10), h = period.slice(-1);
  if (h === 'A') return period.slice(0, 8) + 'B';
  m += 1; if (m === 13) { m = 1; y += 1; }
  return y + '-' + (m < 10 ? '0' + m : String(m)) + '-A';
}

/** Money in whole centavos, so nothing accumulates a floating-point tail across twelve cutoffs. */
function _sdC(n) { return Math.round((parseFloat(n) || 0) * 100); }
function _sdP(c) { return (c || 0) / 100; }

/** DED-YYYYMM-nnn. Readable, because it also names the Drive folder people browse. */
function _newDeductionNo(sheet) {
  var stem = 'DED-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMM') + '-';
  var last = sheet.getLastRow(), max = 0;
  if (last >= 2) {
    var vals = sheet.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      var s = String(vals[i][0] || '');
      if (s.indexOf(stem) === 0) {
        var n = parseInt(s.substring(stem.length), 10);
        if (!isNaN(n) && n > max) max = n;
      }
    }
  }
  var next = max + 1;
  return stem + (next < 10 ? '00' : next < 100 ? '0' : '') + next;
}

function _sdRowToObj(r, rowIndex) {
  return {
    rowIndex: rowIndex,
    deductionNo: String(r[0] || ''), employee: String(r[1] || ''), username: String(r[2] || ''),
    item: String(r[3] || ''), purpose: String(r[4] || ''),
    totalAmount: parseFloat(r[5]) || 0, perCutoffAmount: parseFloat(r[6]) || 0,
    cadence: String(r[7] || ''), startPeriod: String(r[8] || ''), status: String(r[9] || ''),
    formDocLink: String(r[10] || ''), formDocId: String(r[11] || ''), formFileName: String(r[12] || ''),
    createdBy: String(r[13] || ''), createdAt: String(r[14] || ''),
    closedBy: String(r[15] || ''), closedAt: String(r[16] || ''), notes: String(r[17] || ''),
    skipPeriods: String(r[18] || '')                                   // A284
  };
}

/* ── A284 · SITTING OUT ONE CUTOFF ────────────────────────────────────────────────────────────
 *
 * A deduction is a rate ('Per-Cutoff Amount') times a cadence, and until now the only ways to stop
 * it taking money were to cancel it — which cannot be undone, handleActivateSalaryDeduction refuses
 * a Cancelled record — or to move 'Start Period' forward, which is worse than it looks: the
 * start-period test in _salaryDeductionDueFor runs BEFORE the posted-period mirror, so moving it
 * past a cutoff that has already been collected hides that posting from the register read, and the
 * payslip stops adding up to the money that actually left the payslip.
 *
 * The real need is smaller than either: miss ONE cutoff and carry on. It happens whenever an amount
 * was set per-month but collected per-cutoff, so a month's worth came out in one go and the second half
 * is already paid. DED-202609-002 is exactly that.
 */
function _sdSkipList(d) {
  return String((d && d.skipPeriods) || '').split(',')
    .map(function (x) { return String(x || '').trim().toUpperCase(); })
    .filter(function (x) { return _sdValidPeriod(x); });
}

/** Does this agreement sit out `period`? */
function _sdIsSkipped(d, period) {
  return _sdSkipList(d).indexOf(String(period || '').toUpperCase()) !== -1;
}

/* A286 — A SKIP MUST REACH A REGISTER THAT IS ALREADY SAVED.
 *
 * handleGetPayrollRegister hands the client a saved cutoff's STORED salary-deduction figure, and the
 * client shows it "full stop" (director-home.js _payDeductions) — the live projection only stands in
 * for a cutoff nobody has saved yet. So when a cutoff was saved BEFORE it was skipped, the grid kept
 * showing the old instalment after the skip, the director saw "he still has a deduction for the 2nd
 * cutoff", and nothing short of pressing Save Pay again would clear it. That is what happened to
 * DED-202609-002.
 *
 * This recomputes ONE saved row from the current due, with exactly the arithmetic
 * handleSavePayrollRegister uses (the affordability cap, the ledger-wins incentive already in the
 * stored gross), and rewrites only the three cells that follow from it: Salary Deduction (16),
 * Total Deductions (13) and Net Pay (14). Everything the director typed — advances, WTax, the
 * statutory three — is left exactly as saved. An APPROVED cutoff is never touched: its money has
 * moved, and handleSkipSalaryDeductionCutoff refuses before we get here.
 *
 * Returns true when a row was rewritten, so the caller can say so. */
/* A325 — a deduction cancelled or edited after Save Pay but before approval left the old figure in the
   saved register: net pay still reduced, and at approval nothing was posted against the agreement,
   so the employee's balance stayed too high. Recompute every saved, unapproved cutoff of that
   employee. Returns the periods rewritten, joined, or ''. */
function _sdRefreshOpenPeriods(employee) {
  if (!employee) return '';
  var data;
  try { data = _payrollRegisterSheet().getDataRange().getValues(); } catch (e) { return ''; }
  var periods = {};
  for (var i = 1; i < data.length; i++) if (String(data[i][1] || '') === String(employee)) periods[String(data[i][0] || '')] = 1;
  return Object.keys(periods).filter(function (p) { return _sdRefreshRegisterRow(p, employee); }).join(', ');
}
function _sdRefreshRegisterRow(period, employee) {
  if (!_sdValidPeriod(period) || !employee || _sdPeriodApproved(period)) return false;
  var sheet, data;
  try { sheet = _payrollRegisterSheet(); data = sheet.getDataRange().getValues(); }
  catch (e) { return false; }
  var due = _salaryDeductionDueFor(period);
  var changed = false;
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (String(row[0] || '') !== period || String(row[1] || '') !== String(employee)) continue;
    var gross = parseFloat(row[6]) || 0;
    var otherDed = (parseFloat(row[7]) || 0) + (parseFloat(row[8]) || 0) + (parseFloat(row[9]) || 0)
                 + (parseFloat(row[10]) || 0) + (parseFloat(row[11]) || 0);
    var availableNetC = Math.max(0, _sdC(gross) - _sdC(otherDed));
    var sd = _sdSum(_sdAllocate(due[String(employee)] || [], availableNetC));
    var totDed = otherDed + sd;
    var before = parseFloat(row[15]) || 0;
    if (Math.abs(before - sd) < 0.005 && Math.abs((parseFloat(row[12]) || 0) - totDed) < 0.005) continue;
    sheet.getRange(i + 1, 13, 1, 2).setValues([[totDed, gross - totDed]]);   // Total Deductions, Net Pay
    sheet.getRange(i + 1, 16).setValue(sd);                                  // Salary Deduction
    changed = true;
  }
  return changed;
}

/** Can this agreement collect on `period` at all — right cadence, and not sat out? */
function _sdCollectsOn(d, period) {
  if (!period) return false;
  if (d.cadence === 'First Cutoff Only' && period.slice(-1) !== 'A') return false;
  return !_sdIsSkipped(d, period);
}

/** Every active posting, grouped by deduction. One read; every caller here needs the whole set. */
function _sdPostingsByDeduction() {
  var map = {};
  try {
    var data = _salaryDeductionPostingsSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[7] || '') === 'Voided') continue;
      var no = String(r[1] || '');
      if (!no) continue;
      if (!map[no]) map[no] = [];
      map[no].push({ postingId: String(r[0] || ''), period: String(r[2] || ''),
        employee: String(r[3] || ''), amount: parseFloat(r[4]) || 0, postedAt: String(r[5] || '') });
    }
  } catch (e) { /* no sheet yet means no postings, which is a valid answer of zero */ }
  return map;
}

function _sdPaidTotal(list) {
  var c = 0; for (var i = 0; list && i < list.length; i++) c += _sdC(list[i].amount); return c;
}

/* What each employee owes THIS period, before any affordability cap, in agreement order.
 *
 * Returns { 'Last, First': [ {deductionNo, item, amount, remainingBefore, posted} ] }.
 * Read once per caller — handleSavePayrollRegister is already O(rows) deleteRow round trips and must
 * not gain two sheet reads per row on top of that. */
function _salaryDeductionDueFor(period) {
  var out = {};
  if (!_sdValidPeriod(period)) return out;
  var half = period.slice(-1);
  var rows, postings;
  try {
    rows = _salaryDeductionsSheet().getDataRange().getValues();
    postings = _sdPostingsByDeduction();
  } catch (e) { return out; }

  for (var i = 1; i < rows.length; i++) {
    var d = _sdRowToObj(rows[i], i + 1);
    if (!d.deductionNo || d.status !== 'Active') continue;              // Draft and Cancelled take nothing
    if (d.cadence === 'First Cutoff Only' && half !== 'A') continue;    // the cadence is what was signed
    if (d.startPeriod && period < d.startPeriod) continue;

    var mine = postings[d.deductionNo] || [];
    var postedHere = null, paidOtherC = 0;
    for (var j = 0; j < mine.length; j++) {
      if (mine[j].period === period) { postedHere = mine[j]; continue; }
      paidOtherC += _sdC(mine[j].amount);
    }
    var totalC = _sdC(d.totalAmount);
    var remainingC = Math.max(0, totalC - paidOtherC);
    if (remainingC <= 0 && !postedHere) continue;                       // fully repaid

    /* A284 — the agreement sits this cutoff out. Tested AFTER the posting lookup and only when
       nothing was posted, on the same principle as the mirror below: a skip suppresses a FUTURE
       projection, it never erases a cutoff whose money has already left a payslip. Marking a
       collected period as skipped is therefore a no-op here rather than a rewrite of history —
       and handleSkipSalaryDeductionCutoff refuses it outright, pointing at the void instead. */
    if (!postedHere && _sdIsSkipped(d, period)) continue;

    /* A posted period is MIRRORED, never re-projected — see the header note. */
    var dueC = postedHere ? _sdC(postedHere.amount)
                          : Math.min(_sdC(d.perCutoffAmount), remainingC);
    if (dueC <= 0) continue;

    if (!out[d.employee]) out[d.employee] = [];
    out[d.employee].push({
      deductionNo: d.deductionNo, item: d.item, amount: _sdP(dueC),
      remainingBefore: _sdP(remainingC), totalAmount: d.totalAmount,
      posted: !!postedHere
    });
  }
  return out;
}

/* Fit a period's deductions inside what the pay can actually bear, OLDEST AGREEMENT FIRST.
 *
 * One deterministic allocation used by both the register save (capping at available net) and the
 * register read (reproducing the stored total as per-item lines for the payslip). If the two used
 * different rules the payslip would not add up to the deduction it sits under. */
function _sdAllocate(list, capC) {
  var out = [], leftC = Math.max(0, capC);
  for (var i = 0; list && i < list.length; i++) {
    var wantC = _sdC(list[i].amount);
    var takeC = Math.min(wantC, leftC);
    leftC -= takeC;
    if (takeC <= 0) continue;
    out.push({ deductionNo: list[i].deductionNo, item: list[i].item, amount: _sdP(takeC),
      remainingBefore: list[i].remainingBefore, totalAmount: list[i].totalAmount });
  }
  return out;
}

function _sdSum(list) {
  var c = 0; for (var i = 0; list && i < list.length; i++) c += _sdC(list[i].amount); return _sdP(c);
}

/* Deductions that WOULD be running this cutoff if anyone had activated them. Scoped to the period,
   so a draft dated next year does not nag about a cutoff it has nothing to do with. */
function _sdDraftsFor(period) {
  var out = [];
  if (!_sdValidPeriod(period)) return out;
  var half = period.slice(-1);
  try {
    var rows = _salaryDeductionsSheet().getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var d = _sdRowToObj(rows[i], i + 1);
      if (!d.deductionNo || d.status !== 'Draft') continue;
      if (d.cadence === 'First Cutoff Only' && half !== 'A') continue;
      if (d.startPeriod && period < d.startPeriod) continue;
      if (_sdIsSkipped(d, period)) continue;                            // A284 — no nag for a cutoff it sits out
      out.push({ deductionNo: d.deductionNo, employee: d.employee, item: d.item,
                 hasForm: !!d.formDocLink });
    }
  } catch (e) { /* no sheet yet means no drafts */ }
  return out;
}

/** Is this cutoff already approved? Asked before a register save is allowed to rewrite it. */
function _sdPeriodApproved(period) {
  try {
    var data = _payrollApprovalsSheet().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '') === period && String(data[i][4] || '') === 'Approved') return true;
    }
  } catch (e) { /* no approvals sheet means nothing is approved */ }
  return false;
}

// ─── Reads ────────────────────────────────────────────────────

/* Everyone's balances. Salary data, so it is gated on a real session rather than on the shared
   doGet check, which validates the token only IF ONE IS PRESENT ("grace period for old clients")
   and would let an unauthenticated caller read every employee's debt by omitting it. */
function handleGetSalaryDeductions(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in to view salary deductions.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin', 'hr'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }
    var rows = _salaryDeductionsSheet().getDataRange().getValues();
    var postings = _sdPostingsByDeduction();
    var wantEmp = String((params && params.employee) || '').trim();
    var out = [];
    for (var i = 1; i < rows.length; i++) {
      var d = _sdRowToObj(rows[i], i + 1);
      if (!d.deductionNo) continue;
      if (wantEmp && d.employee !== wantEmp) continue;
      out.push(_sdDecorate(d, postings[d.deductionNo] || []));
    }
    return { success: true, data: out, cadences: _SD_CADENCES };
  } catch (e) { return { success: false, message: e.message }; }
}

/* The employee's own record. The username comes from the SESSION and any username the client sent is
   ignored — the whole point of the card is that it shows you your own debt and nobody else's. */
/* ─── A312 · RELEASED PAYSLIPS ─────────────────────────────────────────────────────────────────
 * The director's Release button sends the exact figures the payslip was drawn from (the browser's
 * _computePaySlip object plus the period labels). They are filed here under the employee's LOGIN
 * username so the employee's own home page can read them back through the session token and
 * draw the same receipt (js/payslip.js). The register sheet could not serve this: it stores money,
 * not hours, rates or the holiday split.
 *
 * Who the login is: the Username column on Payroll Employees when the director has set it, else
 * the ONE roster entry whose display name is the same set of words as "Last, First"; anything
 * else is reported back as unlinked rather than guessed — a silent mis-match shows somebody
 * else's pay. Fixed-salary managers are never released. */
function _payslipsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Payslips', ['Period', 'Employee', 'Username', 'Released At', 'Released By', 'Slip JSON']);
}
function _psNameKey(v) {
  return String(v || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
}
function _psRosterByKey_() {
  var data = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0].getDataRange().getValues();
  var map = {};
  for (var i = 1; i < data.length; i++) {
    var un = String(data[i][0] || '').trim(), k = _psNameKey(data[i][3]);
    if (!un || !k) continue;
    (map[k] = map[k] || []).push(un);
  }
  return map;
}
function _psStamp_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return String(v || '');
}
/** { "Last, First": "released at" } for one period — a READ, so a missing sheet is simply empty. */
function _payslipReleasedFor(period) {
  try {
    var sh = SpreadsheetApp.openById(USERS_SHEET_ID).getSheetByName('Payslips');
    if (!sh) return {};
    var data = sh.getDataRange().getValues(), out = {};
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '') === String(period || '')) out[String(data[i][1] || '')] = _psStamp_(data[i][3]);
    }
    return out;
  } catch (e) { return {}; }
}
function handleReleasePayslips(params) {
  var lock = LockService.getScriptLock();
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    if (String(session.role || '').toLowerCase() !== 'director') return { success: false, message: 'Not permitted.' };
    var period = String((params && params.period) || '');
    if (!_sdValidPeriod(period)) return { success: false, message: 'Period required (YYYY-MM-A or -B).' };
    var rows = null;
    try { rows = JSON.parse(String((params && params.rows) || '[]')); } catch (e) { rows = null; }
    if (!rows || !rows.length) return { success: false, message: 'Nothing to release.' };

    var emps = _payrollEmployeesSheet().getDataRange().getValues(), byName = {}, steps = _rateSteps();
    for (var i = 1; i < emps.length; i++) {
      if (!emps[i][0] && !emps[i][1]) continue;
      var nm = String(emps[i][0] || '') + ', ' + String(emps[i][1] || '');                     // A440 — fixed or hourly as of this cutoff
      byName[nm] =
        { fixed: _payTypeAt(steps, nm, String(emps[i][6] || '') === 'Fixed' ? 'Fixed' : 'Hourly', period) === 'Fixed', username: String(emps[i][11] || '').trim() };
    }
    var roster = null, sheet = _payslipsSheet();
    lock.waitLock(10000);
    var data = sheet.getDataRange().getValues(), rowAt = {};
    for (var j = 1; j < data.length; j++) rowAt[String(data[j][0]) + '|' + String(data[j][1])] = j + 1;
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    var by = String(session.fullName || session.username || '');
    var released = [], unlinked = [], skipped = [];
    rows.forEach(function (r) {
      var emp = String((r && r.employee) || '').trim();
      if (!emp) return;
      var rec = byName[emp];
      if (!rec) { unlinked.push(emp); return; }                       // not on the payroll roster
      if (rec.fixed) { skipped.push(emp); return; }                   // a fixed salary has no payslip
      var slip = (r && r.slip && typeof r.slip === 'object' && r.slip.s) ? r.slip : null;
      if (!slip) { skipped.push(emp); return; }
      var un = rec.username;
      if (!un) {
        if (!roster) roster = _psRosterByKey_();
        var hits = roster[_psNameKey(emp)] || [];
        if (hits.length === 1) un = hits[0];
      }
      if (!un) { unlinked.push(emp); return; }
      var json = JSON.stringify(slip);
      if (json.length > 45000) { skipped.push(emp); return; }         // a cell holds 50,000 characters
      var line = [period, emp, un, now, by, json];
      var ri = rowAt[period + '|' + emp];
      if (ri) sheet.getRange(ri, 1, 1, 6).setValues([line]);
      else { sheet.appendRow(line); rowAt[period + '|' + emp] = sheet.getLastRow(); }
      released.push({ employee: emp, username: un, releasedAt: now });
    });
    return { success: true, released: released, unlinked: unlinked, skipped: skipped };
  } catch (e) { return { success: false, message: e.message };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
/** The caller's own released payslips, newest cutoff first. Identity comes from the token only. */
function handleGetMyPayslips(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var me = String(session.username || '').trim().toLowerCase();
    if (!me) return { success: true, data: [] };
    var mine = _m13LinkedNames(me);                          // A425 — the payroll names this login is linked to
    var out = (params && String(params.with13th || '') === '1') ? _m13MySlips(me, mine) : [];
    var sh = SpreadsheetApp.openById(USERS_SHEET_ID).getSheetByName('Payslips');
    if (!sh) return { success: true, data: out };
    var data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      /* A425 — the login the row was filed under, or the employee the director linked this login to
         (Payroll Employees' Username): a payslip released before the link was set still arrives. */
      if (String(data[i][2] || '').trim().toLowerCase() !== me && !mine[String(data[i][1] || '')]) continue;
      var slip = null;
      try { slip = JSON.parse(String(data[i][5] || '')); } catch (e) { slip = null; }
      if (!slip || !slip.s) continue;
      out.push({ period: String(data[i][0] || ''), employee: String(data[i][1] || ''),
                 releasedAt: _psStamp_(data[i][3]), releasedBy: String(data[i][4] || ''), slip: slip });
    }
    out.sort(function (a, b) { return a.period < b.period ? 1 : (a.period > b.period ? -1 : 0); });
    return { success: true, data: out };
  } catch (e) { return { success: false, message: e.message }; }
}

/* ─── A425 · THE 13TH MONTH, IMPORTED AND RELEASED ──────────────────────────────────────────────
 * Neil, 12 Dec 2026: "import this to the 13th month pay section … same idea with the payslip pdf file
 * to be released on each of their own dashboard". The checked workbook (a row per employee, the 24 pay
 * dates Dec 15 … Nov 30, basic pay ÷ 12) is the year's truth: get13thMonthPay cannot see the cutoffs
 * paid from Excel and reads a register that was edited after approval. The director's page reads the
 * workbook (js/thirteenth-month.js) and sends one row per employee; the totals are worked out again
 * HERE from the cutoff lines, so a figure cannot be typed past the arithmetic.
 *
 * Releasing works like A312's payslips: the login is the Username on Payroll Employees, else the ONE
 * roster entry whose name is the same set of words; fixed-salary and inactive employees are not
 * released (the director downloads theirs). A released row is read back by getMyPayslips(with13th=1),
 * identity from the token alone. Importing the year again keeps a release only where that person's
 * figures did not change — a changed amount must be released again, so nobody keeps an old slip. */
var M13_HEADERS = ['Year', 'Employee', 'Name In File', 'Cutoffs', 'Total Basic', 'Thirteenth Month', 'Remarks',
  'Lines JSON', 'Coverage', 'Imported At', 'Imported By', 'Source', 'Released At', 'Released By', 'Username'];
function _m13Sheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), '13th Month Pay', M13_HEADERS); }
function _m13Round(n) { return Math.round((Number(n) || 0) * 100) / 100; }
/* Text that reaches a cell: no formula, no control characters, a sane length. */
function _m13Txt(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/^[=+@\-\s]+/, '').trim().slice(0, max || 120);
}
function _m13Rows() {
  var sh = SpreadsheetApp.openById(USERS_SHEET_ID).getSheetByName('13th Month Pay');
  if (!sh) return [];
  var data = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    if (!data[i][0] || !data[i][1]) continue;
    var o = { rowIndex: i + 1 };
    M13_HEADERS.forEach(function (h, k) { o[h] = data[i][k]; });
    out.push(o);
  }
  return out;
}
/* { 'LAST, FIRST': { fixed, inactive, username } } from Payroll Employees. */
function _m13Emps() {
  var emps = _payrollEmployeesSheet().getDataRange().getValues(), out = {};
  for (var i = 1; i < emps.length; i++) {
    if (!emps[i][0] && !emps[i][1]) continue;
    out[String(emps[i][0] || '') + ', ' + String(emps[i][1] || '')] = {
      fixed: String(emps[i][6] || '') === 'Fixed',
      inactive: String(emps[i][5] || 'Active').trim().toLowerCase() !== 'active',
      username: String(emps[i][11] || '').trim() };
  }
  return out;
}
/* The payroll names a login is linked to by the director (Payroll Employees' Username): { 'LAST, FIRST': 1 }. */
function _m13LinkedNames(me) {
  var out = {};
  try {
    var emps = _m13Emps();
    Object.keys(emps).forEach(function (k) { if (emps[k].username && emps[k].username.toLowerCase() === me) out[k] = 1; });
  } catch (e) { /* no roster: the stored login alone decides */ }
  return out;
}
function _m13Login(emp, emps, rosterBox) {
  var rec = emps[emp];
  if (!rec) return '';
  if (rec.username) return rec.username;
  if (!rosterBox.map) rosterBox.map = _psRosterByKey_();
  var hits = rosterBox.map[_psNameKey(emp)] || [];
  return hits.length === 1 ? hits[0] : '';
}
function _m13Lines(v) {
  var raw = v;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw || '[]'); } catch (e) { raw = []; } }
  return (raw || []).map(function (l) { return { label: String((l && l.label) || ''), basic: _m13Round(l && l.basic) }; });
}
function _m13Out(r, emps, rosterBox) {
  var emp = String(r['Employee']), rec = emps[emp] || null;
  return {
    employee: emp, nameInFile: String(r['Name In File'] || ''), cutoffs: Number(r['Cutoffs']) || 0,
    totalBasic: _m13Round(r['Total Basic']), thirteenth: _m13Round(r['Thirteenth Month']),
    remarks: String(r['Remarks'] || ''), lines: _m13Lines(r['Lines JSON']), coverage: String(r['Coverage'] || ''),
    releasedAt: _psStamp_(r['Released At']), releasedBy: String(r['Released By'] || ''),
    onPayroll: !!rec, fixed: !!(rec && rec.fixed), inactive: !!(rec && rec.inactive),
    username: rec ? _m13Login(emp, emps, rosterBox) : '' };
}
function _m13Year(v) { var y = parseInt(v, 10); return y >= 2000 && y <= 2100 ? y : 0; }

/** get13thMonthImport({year}) — director: the year's imported rows, who can be released, and the years on file. */
function handleGet13thMonthImport(params) {
  try {
    var year = _m13Year(params && params.year);
    if (!year) return { success: false, message: 'Choose a year.' };
    var all = _m13Rows(), emps = _m13Emps(), box = {}, years = {};
    all.forEach(function (r) { years[Number(r['Year'])] = 1; });
    var mine = all.filter(function (r) { return Number(r['Year']) === year; });
    var first = mine[0] || null;
    return { success: true, year: year, rows: mine.map(function (r) { return _m13Out(r, emps, box); }),
             importedAt: first ? _psStamp_(first['Imported At']) : '', importedBy: first ? String(first['Imported By'] || '') : '',
             source: first ? String(first['Source'] || '') : '', coverage: first ? String(first['Coverage'] || '') : '',
             years: Object.keys(years).map(Number).sort() };
  } catch (e) { return { success: false, message: e.message }; }
}

/** save13thMonthImport({year, rows, source, coverage}) — director, POST: replaces the year's rows. */
function handleSave13thMonthImport(params) {
  return _withLock(function () {
    try {
      var year = _m13Year(params && params.year);
      if (!year) return { success: false, message: 'The file does not say which year it is for.' };
      var rows; try { rows = typeof params.rows === 'string' ? JSON.parse(params.rows) : params.rows; } catch (e) { rows = null; }
      if (!rows || !rows.length) return { success: false, message: 'Nothing to import.' };
      if (rows.length > 200) return { success: false, message: 'Too many rows (200 at most).' };
      var seen = {}, clean = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i] || {}, emp = _m13Txt(r.employee, 80).toUpperCase();
        if (!emp) return { success: false, message: 'Row ' + (i + 1) + ' has no name.' };
        if (seen[emp]) return { success: false, message: emp + ' is in the file twice.' };
        seen[emp] = 1;
        var lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, 40).map(function (l) {
          return { label: _m13Txt(l && l.label, 40), basic: _m13Round(l && l.basic) };
        }).filter(function (l) { return l.label; });
        if (lines.some(function (l) { return !(l.basic >= 0) || l.basic > 10000000; })) return { success: false, message: emp + ': a basic pay figure is not a number.' };
        var total = _m13Round(lines.reduce(function (t, l) { return t + l.basic; }, 0));
        clean.push({ emp: emp, inFile: _m13Txt(r.nameInFile, 80), lines: lines, total: total, m13: _m13Round(total / 12),
                     cutoffs: lines.filter(function (l) { return l.basic > 0; }).length, remarks: _m13Txt(r.remarks, 200) });
      }
      return _m13WriteYear(year, clean, _m13Txt(params.source, 120), _m13Txt(params.coverage, 60));
    } catch (e) { return { success: false, message: e.message }; }
  });
}
/* The year's rows replaced by `clean` ([{emp, inFile, lines, total, m13, cutoffs, remarks}]); the caller holds
   the lock. The other years are kept and the sheet is rewritten in one go: no deleteRow (slow, and it fails
   on the last row under a frozen header). A slip already released stays released only where its figures
   did not change. */
function _m13WriteYear(year, clean, source, coverage) {
  var W = M13_HEADERS.length, sh = _m13Sheet(), data = sh.getDataRange().getValues(), old = {}, keep = [];
  for (var j = 1; j < data.length; j++) {
    var row = data[j].slice(0, W); while (row.length < W) row.push('');
    if (!row[0] && !row[1]) continue;
    if (Number(row[0]) !== year) { keep.push(row); continue; }
    old[String(row[1])] = { m13: _m13Round(row[5]), lines: String(row[7] || ''), at: row[12], by: row[13], un: row[14] };
  }
  var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  var by = String((_SESSION && (_SESSION.fullName || _SESSION.username)) || 'Director');
  var kept = 0, cleared = 0, out = [];
  clean.forEach(function (c) {
    var json = JSON.stringify(c.lines), o = old[c.emp], same = o && o.at && o.m13 === c.m13 && o.lines === json;
    if (same) kept++; else if (o && o.at) cleared++;
    out.push([year, c.emp, c.inFile, c.cutoffs, c.total, c.m13, c.remarks, json, coverage, now, by, source,
              same ? o.at : '', same ? o.by : '', same ? o.un : '']);
  });
  var all = keep.concat(out);
  if (data.length > 1) sh.getRange(2, 1, data.length - 1, Math.max(W, data[0].length)).clearContent();
  sh.getRange(2, 1, all.length, W).setValues(all);
  var sum = _m13Round(clean.reduce(function (t, c) { return t + c.m13; }, 0));
  return { success: true, year: year, count: clean.length, total: sum, keptReleases: kept, clearedReleases: cleared };
}

/** release13thMonth({year, employees}) — director, POST: each named employee's slip onto their dashboard. */
function handleRelease13thMonth(params) {
  return _withLock(function () {
    try {
      var year = _m13Year(params && params.year);
      if (!year) return { success: false, message: 'Choose a year.' };
      var want; try { want = typeof params.employees === 'string' ? JSON.parse(params.employees) : params.employees; } catch (e) { want = null; }
      if (!want || !want.length) return { success: false, message: 'Nothing to release.' };
      var ask = {}; want.forEach(function (e) { ask[String(e)] = 1; });
      var emps = _m13Emps(), box = {}, sh = _m13Sheet();
      var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
      var by = String((_SESSION && (_SESSION.fullName || _SESSION.username)) || 'Director');
      var released = [], unlinked = [], skipped = [], found = {};
      _m13Rows().forEach(function (r) {
        var emp = String(r['Employee']);
        if (Number(r['Year']) !== year || !ask[emp]) return;
        found[emp] = 1;
        var rec = emps[emp];
        if (!rec) { unlinked.push(emp); return; }                          // not on the payroll roster
        if (rec.fixed) { skipped.push({ employee: emp, why: 'fixed' }); return; }
        if (rec.inactive) { skipped.push({ employee: emp, why: 'inactive' }); return; }
        var un = _m13Login(emp, emps, box);
        if (!un) { unlinked.push(emp); return; }
        sh.getRange(r.rowIndex, 13, 1, 3).setValues([[now, by, un]]);
        released.push({ employee: emp, username: un, releasedAt: now });
      });
      Object.keys(ask).forEach(function (e) { if (!found[e]) skipped.push({ employee: e, why: 'not imported' }); });
      return { success: true, released: released, unlinked: unlinked, skipped: skipped };
    } catch (e) { return { success: false, message: e.message }; }
  });
}

/* The caller's released 13th month slips, shaped like a released payslip row so the card and the My
   payslips page carry them: period 'YYYY-13M' sorts above the year's cutoffs. */
function _m13MySlips(me, mine) {
  var out = [];
  try {
    _m13Rows().forEach(function (r) {
      if (!r['Released At']) return;
      var emp = String(r['Employee']), un = String(r['Username'] || '').trim().toLowerCase();
      if (un !== me && !mine[emp]) return;
      var year = Number(r['Year']), m = _m13Out(r, {}, {});
      out.push({ period: year + '-13M', kind: 'thirteenth', employee: emp, releasedAt: m.releasedAt, releasedBy: m.releasedBy,
                 slip: { kind: 'thirteenth', s: { empName: emp, isFixed: false },
                         pr: { label: '13th month pay ' + year, range: m.coverage },
                         m13: { year: year, coverage: m.coverage, lines: m.lines, cutoffs: m.cutoffs,
                                totalBasic: m.totalBasic, thirteenth: m.thirteenth } } });   // the office's remarks stay in the office
    });
  } catch (e) { /* no sheet yet: no 13th month slips */ }
  return out;
}

function handleGetMySalaryDeductions(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var me = String(session.username || '').trim().toLowerCase();
    if (!me) return { success: true, data: [] };
    var rows = _salaryDeductionsSheet().getDataRange().getValues();
    var postings = _sdPostingsByDeduction();
    var out = [];
    for (var i = 1; i < rows.length; i++) {
      var d = _sdRowToObj(rows[i], i + 1);
      if (!d.deductionNo || String(d.username || '').trim().toLowerCase() !== me) continue;
      if (d.status === 'Cancelled') continue;
      out.push(_sdDecorate(d, postings[d.deductionNo] || []));
    }
    return { success: true, data: out };
  } catch (e) { return { success: false, message: e.message }; }
}

/** The stored agreement plus everything derived from the postings. Nothing derived is ever stored. */
function _sdDecorate(d, mine) {
  var totalC = _sdC(d.totalAmount);
  var paidC  = _sdPaidTotal(mine);
  var remainC = Math.max(0, totalC - paidC);
  var perC = _sdC(d.perCutoffAmount);
  mine.sort(function (a, b) { return a.period < b.period ? -1 : a.period > b.period ? 1 : 0; });

  /* Projected, not promised: a short cutoff pushes the end out, so this is recomputed from what is
     actually left rather than read off a stored instalment count. */
  var left = perC > 0 ? Math.ceil(remainC / perC) : 0;
  var nextPeriod = '', endPeriod = '';
  if (d.status === 'Active' && remainC > 0 && perC > 0) {
    var cursor = mine.length ? _sdCutoffNext(mine[mine.length - 1].period)
                             : (d.startPeriod || '');
    /* A284 — walk past anything this agreement cannot collect on: the wrong half of the month for a
       1st-cutoff-only deal, and any cutoff it is sitting out. Without the skip here the card would
       announce a next collection on a cutoff that is going to take nothing. */
    var guard = 0;
    while (cursor && guard++ < 200 && !_sdCollectsOn(d, cursor)) {
      cursor = _sdCutoffNext(cursor);
    }
    nextPeriod = cursor;
    var walk = cursor, steps = left, g2 = 0;
    while (walk && steps > 1 && g2++ < 400) {
      walk = _sdCutoffNext(walk);
      if (!_sdCollectsOn(d, walk)) continue;      // a skipped cutoff is no instalment: the end moves out
      steps--;
    }
    endPeriod = walk;
  }
  return {
    rowIndex: d.rowIndex, deductionNo: d.deductionNo, employee: d.employee, username: d.username,
    item: d.item, purpose: d.purpose, totalAmount: d.totalAmount, perCutoffAmount: d.perCutoffAmount,
    cadence: d.cadence, startPeriod: d.startPeriod, status: d.status,
    formDocLink: d.formDocLink, formDocId: d.formDocId, formFileName: d.formFileName,
    createdBy: d.createdBy, createdAt: d.createdAt, closedBy: d.closedBy, closedAt: d.closedAt,
    notes: d.notes, skipPeriods: d.skipPeriods,                 // A284
    paid: _sdP(paidC), remaining: _sdP(remainC),
    settled: remainC <= 0,                       // derived, never stored — a void must re-open it
    postingCount: mine.length, instalmentsLeft: left,
    nextPeriod: nextPeriod, projectedEndPeriod: endPeriod,
    postings: mine
  };
}

// ─── Writes ───────────────────────────────────────────────────

/* Follow a payroll rename into the deduction ledger. Best-effort by design: the rename itself has
   already been decided by the caller and must not be blocked by a bookkeeping follow-up. */
function _sdRenameEmployee(oldName, newName) {
  try {
    if (!oldName || !newName || oldName === newName) return;
    var sheet = _salaryDeductionsSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][1] || '') === oldName) sheet.getRange(i + 1, 2).setValue(newName);
    }
    var ps = _salaryDeductionPostingsSheet();
    var pd = ps.getDataRange().getValues();
    for (var j = 1; j < pd.length; j++) {
      if (String(pd[j][3] || '') === oldName) ps.getRange(j + 1, 4).setValue(newName);
    }
  } catch (e) { /* a rename that cannot be followed is logged nowhere useful from here */ }
}

function _sdFindRow(sheet, dedNo) {
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '') === dedNo) return { rowIndex: i + 1, obj: _sdRowToObj(data[i], i + 1) };
  }
  return null;
}

/* Create or edit an agreement. New records are always Draft: activation is a separate, gated step.
 *
 * Total and per-cutoff are the only two money fields stored. The instalment count is NOT — it is
 * total ÷ per-cutoff, and storing all three means that after any edit two of them disagree and
 * nobody can say which one the employee signed. */
function handleSaveSalaryDeduction(params) {
  var lock = LockService.getScriptLock();
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin', 'hr'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }

    var dedNo    = String((params && params.deductionNo) || '').trim();
    var employee = String((params && params.employee) || '').trim();
    var username = String((params && params.username) || '').trim();
    var item     = String((params && params.item) || '').trim();
    var total    = parseFloat((params && params.totalAmount) || 0) || 0;
    var per      = parseFloat((params && params.perCutoffAmount) || 0) || 0;
    var cadence  = String((params && params.cadence) || '').trim();
    var start    = String((params && params.startPeriod) || '').trim();

    if (!employee) return { success: false, message: 'Employee is required.' };
    if (!username) return { success: false, message: 'Pick the login account this employee signs in with.' };
    if (!item)     return { success: false, message: 'What was bought is required.' };
    if (!(total > 0)) return { success: false, message: 'Total amount must be more than zero.' };
    if (!(per > 0))   return { success: false, message: 'Per-cutoff amount must be more than zero.' };
    if (per > total)  return { success: false, message: 'The per-cutoff amount cannot exceed the total.' };
    if (_SD_CADENCES.indexOf(cadence) === -1) {
      return { success: false, message: 'Cadence must be "Every Cutoff" or "First Cutoff Only".' };
    }
    if (!_sdValidPeriod(start)) return { success: false, message: 'First cutoff must look like 2026-09-A.' };
    /* A 1st-cutoff-only agreement that starts on a B is a contradiction the schedule cannot honour —
       it would silently begin one cutoff later than the date on the signed form. */
    if (cadence === 'First Cutoff Only' && start.slice(-1) !== 'A') {
      return { success: false, message: 'A 1st-cutoff-only deduction has to start on a 1st cutoff (…-A).' };
    }

    lock.waitLock(20000);
    var sheet = _salaryDeductionsSheet();
    var actor = String(session.fullName || session.username || '');
    var now = new Date().toISOString();

    if (dedNo) {
      var found = _sdFindRow(sheet, dedNo);
      if (!found) return { success: false, message: 'Deduction ' + dedNo + ' not found.' };
      if (found.obj.status === 'Cancelled') return { success: false, message: 'That deduction is cancelled.' };
      /* Money already taken pins the total: lowering it below what has been collected would make
         "remaining" negative, and the correction path for an over-collection is a NEGATIVE POSTING,
         which leaves a trace. Editing the total would not. */
      var paidC = _sdPaidTotal((_sdPostingsByDeduction()[dedNo] || []));
      if (_sdC(total) < paidC) {
        return { success: false, message: 'Already collected ' + _sdP(paidC).toFixed(2) +
          '. Lower the total below that with a negative correction, not an edit.' };
      }
      sheet.getRange(found.rowIndex, 2, 1, 8).setValues([[employee, username, item,
        String((params && params.purpose) || ''), total, per, cadence, start]]);
      if (params && params.notes !== undefined) sheet.getRange(found.rowIndex, 18).setValue(String(params.notes));
      // A325 — the saved, unapproved pay follows the new terms (the old employee too, if it moved)
      var redone = [_sdRefreshOpenPeriods(employee), found.obj.employee !== employee ? _sdRefreshOpenPeriods(found.obj.employee) : ''].filter(Boolean).join(', ');
      return { success: true, deductionNo: dedNo, message: 'Salary deduction updated.' + (redone ? ' The saved pay for ' + redone + ' was updated.' : '') };
    }

    var newNo = _newDeductionNo(sheet);
    sheet.appendRow([newNo, employee, username, item, String((params && params.purpose) || ''),
      total, per, cadence, start, 'Draft', '', '', '', actor, now, '', '',
      String((params && params.notes) || '')]);
    return { success: true, deductionNo: newNo,
      message: 'Draft created. Attach the signed form, then activate it.' };
  } catch (e) {
    return { success: false, message: e.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

/* Record the signed authorization against the deduction.
 *
 * The file itself lives in the FlowAPI spreadsheet's Documents registry — a different deployment
 * this script cannot read. So the link is copied onto the record here, and THAT is what activation
 * checks. Keeping the evidence on the record rather than trusting a flag from the browser is what
 * makes the Draft gate mean anything. */
function handleAttachSalaryDeductionForm(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var dedNo = String((params && params.deductionNo) || '').trim();
    var link  = String((params && params.link) || '').trim();
    if (!dedNo) return { success: false, message: 'deductionNo required.' };
    if (!link)  return { success: false, message: 'link required.' };
    var sheet = _salaryDeductionsSheet();
    var found = _sdFindRow(sheet, dedNo);
    if (!found) return { success: false, message: 'Deduction ' + dedNo + ' not found.' };
    sheet.getRange(found.rowIndex, 11, 1, 3).setValues([[link,
      String((params && params.docId) || ''), String((params && params.fileName) || '')]]);
    return { success: true, message: 'Signed form recorded.' };
  } catch (e) { return { success: false, message: e.message }; }
}

/* Draft -> Active. The only thing standing between a signed agreement and money leaving someone's
   pay, so the authorization has to actually be on the record. */
function handleActivateSalaryDeduction(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin', 'hr'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }
    var dedNo = String((params && params.deductionNo) || '').trim();
    if (!dedNo) return { success: false, message: 'deductionNo required.' };
    var sheet = _salaryDeductionsSheet();
    var found = _sdFindRow(sheet, dedNo);
    if (!found) return { success: false, message: 'Deduction ' + dedNo + ' not found.' };
    if (found.obj.status === 'Active') return { success: true, message: 'Already active.' };
    if (found.obj.status === 'Cancelled') return { success: false, message: 'That deduction is cancelled.' };
    if (!found.obj.formDocLink) {
      return { success: false, message: 'Attach the signed authorization form before activating — ' +
        'nothing may be deducted from someone’s pay without it on file.' };
    }
    sheet.getRange(found.rowIndex, 10).setValue('Active');
    return { success: true, message: 'Deduction is now active.' };
  } catch (e) { return { success: false, message: e.message }; }
}

/* Stop collecting. Postings are left ALONE — they were real money that really came out of a payslip.
   A leftover balance on a cancelled deduction is a receivable, which is exactly what the form's
   resignation clause is about, so it stays visible rather than being zeroed. */
function handleCancelSalaryDeduction(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin', 'hr'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }
    var dedNo = String((params && params.deductionNo) || '').trim();
    if (!dedNo) return { success: false, message: 'deductionNo required.' };
    var sheet = _salaryDeductionsSheet();
    var found = _sdFindRow(sheet, dedNo);
    if (!found) return { success: false, message: 'Deduction ' + dedNo + ' not found.' };
    sheet.getRange(found.rowIndex, 10).setValue('Cancelled');
    sheet.getRange(found.rowIndex, 16, 1, 2).setValues([[
      String(session.fullName || session.username || ''), new Date().toISOString()]]);
    if (params && params.reason) {
      var prior = String(sheet.getRange(found.rowIndex, 18).getValue() || '');
      sheet.getRange(found.rowIndex, 18).setValue(
        (prior ? prior + ' | ' : '') + 'Cancelled: ' + String(params.reason));
    }
    var redone = _sdRefreshOpenPeriods(found.obj && found.obj.employee);   // A325
    return { success: true, message: 'Deduction cancelled.' + (redone ? ' The saved pay for ' + redone + ' was updated.' : '') };
  } catch (e) { return { success: false, message: e.message }; }
}

/* A284 — sit ONE cutoff out, or put it back. The deduction stays Active and its rate is untouched;
   only this period is skipped, and collection resumes by itself on the next one.
 *
 * Two refusals, both of which exist so a skip can never be used to rewrite money:
 *   • ALREADY POSTED — the money is out of a payslip. Reversing that is a negative correction with
 *     a trace, which is handleVoidSalaryDeductionPosting, not a quiet flag on the agreement.
 *   • ALREADY APPROVED — the cutoff is closed. Skipping it now would change what a signed-off
 *     register is understood to have contained.
 * Unskipping is the same call with skip=false, and is allowed right up until the period is posted. */
function handleSkipSalaryDeductionCutoff(params) {
  var lock = LockService.getScriptLock();
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin', 'hr'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }
    var dedNo  = String((params && params.deductionNo) || '').trim();
    var period = String((params && params.period) || '').trim().toUpperCase();
    // Absent means "skip it" — the button people press. Only an explicit false puts it back.
    var skip   = !(params && (params.skip === false || String(params.skip) === 'false'));
    if (!dedNo) return { success: false, message: 'deductionNo required.' };
    if (!_sdValidPeriod(period)) return { success: false, message: 'Cutoff must look like 2026-09-B.' };

    lock.waitLock(20000);
    var sheet = _salaryDeductionsSheet();
    var found = _sdFindRow(sheet, dedNo);
    if (!found) return { success: false, message: 'Deduction ' + dedNo + ' not found.' };
    if (found.obj.status === 'Cancelled') return { success: false, message: 'That deduction is cancelled.' };

    var mine = _sdPostingsByDeduction()[dedNo] || [];
    for (var i = 0; i < mine.length; i++) {
      if (String(mine[i].period) === period) {
        return { success: false, message: 'Cutoff ' + period + ' has already been collected (' +
          _sdP(_sdC(mine[i].amount)).toFixed(2) + '). Void that posting instead — a skip does not ' +
          'return money that has already left a payslip.' };
      }
    }
    if (_sdPeriodApproved(period)) {
      return { success: false, message: 'Cutoff ' + period + ' is already approved. Reopen it before changing what it collects.' };
    }

    var list = _sdSkipList(found.obj);
    var at = list.indexOf(period);
    if (skip && at === -1) list.push(period);
    if (!skip && at !== -1) list.splice(at, 1);
    list.sort();
    sheet.getRange(found.rowIndex, 19).setValue(list.join(','));

    var prior = String(sheet.getRange(found.rowIndex, 18).getValue() || '');
    sheet.getRange(found.rowIndex, 18).setValue((prior ? prior + ' | ' : '') +
      (skip ? 'Skipped ' : 'Un-skipped ') + period + ' by ' +
      String(session.fullName || session.username || '') + ' on ' + new Date().toISOString().slice(0, 10));

    /* A286 — if that cutoff's register is already saved (and not approved — checked above), bring
       its stored figure into line NOW. Otherwise the grid keeps showing the old instalment until
       someone presses Save Pay, and the skip looks like it did nothing. Same on the way back. */
    var refreshed = _sdRefreshRegisterRow(period, found.obj.employee);

    return { success: true, deductionNo: dedNo, period: period, skipped: skip,
      skipPeriods: list.join(','), registerRefreshed: refreshed,
      message: (skip ? ('Cutoff ' + period + ' will be skipped. Collection resumes next cutoff.')
                     : ('Cutoff ' + period + ' will be collected again.')) +
               (refreshed ? ' The saved register for that cutoff has been updated.' : '') };
  } catch (e) {
    return { success: false, message: e.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

/* Void a posting, never delete it — the A229 rule. Voiding re-opens the balance, which is why
   `settled` is derived on every read instead of being stored as a status. */
function handleVoidSalaryDeductionPosting(params) {
  try {
    var session = validateSession(String((params && params.token) || ''));
    if (!session) return { success: false, message: 'Sign in first.', authError: true };
    var role = String(session.role || '').toLowerCase();
    if (['director', 'management', 'admin'].indexOf(role) === -1) {
      return { success: false, message: 'Not permitted.' };
    }
    var id = String((params && params.postingId) || '').trim();
    if (!id) return { success: false, message: 'postingId required.' };
    var sheet = _salaryDeductionPostingsSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '') !== id) continue;
      if (String(data[i][7] || '') === 'Voided') return { success: true, message: 'Already voided.' };
      sheet.getRange(i + 1, 8).setValue('Voided');
      var note = 'Voided by ' + String(session.fullName || session.username || '') +
        ' on ' + new Date().toISOString() + (params.reason ? ' — ' + String(params.reason) : '');
      var prior = String(data[i][8] || '');
      sheet.getRange(i + 1, 9).setValue(prior ? prior + ' | ' + note : note);
      return { success: true, message: 'Posting voided; the balance is re-opened.' };
    }
    return { success: false, message: 'Posting ' + id + ' not found.' };
  } catch (e) { return { success: false, message: e.message }; }
}

/* Bank the deductions for an approved cutoff, taking the figures from the REGISTER — what was
 * approved is what is banked, not a fresh projection that could have moved in between.
 *
 * Idempotent on 'Deduction No | Period' under a script lock. Two racing approvals (a double click, a
 * stale modal reopened) would otherwise both read "no posting" and both append. Payroll has never
 * taken a lock before; this is the first thing here that writes money twice if it loses the race. */
function _sdPostForPeriod(period, actor) {
  var lock = LockService.getScriptLock();
  try {
    if (!_sdValidPeriod(period)) return { posted: 0, skipped: 0 };
    lock.waitLock(30000);

    var regRows = _payrollRegisterSheet().getDataRange().getValues();
    var regTotalByEmp = {};
    for (var i = 1; i < regRows.length; i++) {
      if (String(regRows[i][0] || '') !== period) continue;
      var amt = parseFloat(regRows[i][15]) || 0;                 // column 16 — the approved figure
      if (amt > 0) regTotalByEmp[String(regRows[i][1] || '')] = amt;
    }

    var due = _salaryDeductionDueFor(period);
    var sheet = _salaryDeductionPostingsSheet();
    var existing = {};
    var pdata = sheet.getDataRange().getValues();
    for (var p = 1; p < pdata.length; p++) {
      if (String(pdata[p][7] || '') === 'Voided') continue;
      existing[String(pdata[p][1] || '') + '|' + String(pdata[p][2] || '')] = true;
    }

    var now = new Date().toISOString(), posted = 0, skipped = 0;
    for (var emp in regTotalByEmp) {
      if (!Object.prototype.hasOwnProperty.call(regTotalByEmp, emp)) continue;
      /* Split the approved total back across the agreements the same way the save built it up, so a
         capped cutoff lands on the oldest agreement first and the postings still add to the payslip. */
      var lines = _sdAllocate(due[emp] || [], _sdC(regTotalByEmp[emp]));
      for (var k = 0; k < lines.length; k++) {
        var key = lines[k].deductionNo + '|' + period;
        if (existing[key]) { skipped++; continue; }
        sheet.appendRow(['SDP-' + Date.now() + '-' + Math.floor(Math.random() * 9000 + 1000),
          lines[k].deductionNo, period, emp, lines[k].amount, now, actor || '', 'Active', '']);
        existing[key] = true;
        posted++;
      }
    }
    return { posted: posted, skipped: skipped };
  } catch (e) {
    return { posted: 0, skipped: 0, error: e.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function handleGetPayrollHours(params) {
  try {
    var period = String(params.period||'');
    var sheet  = _payrollHoursSheet();
    var data   = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      if (period && String(row[0]) !== period) continue;
      var dv = row[2];
      var dateStr = (dv instanceof Date) ? formatDate(dv) : String(dv||'');
      results.push({ period: String(row[0]), employee: String(row[1]||''),
        date: dateStr, dayType: String(row[3]||'Regular'), hours: parseFloat(row[4])||0 });
    }
    return { success: true, data: results };
  } catch(e) { return { success: false, message: e.message }; }
}

function handleSavePayrollHours(params) { return _withLock(function () { return _savePayrollHoursLocked(params); }); }   // A325
function _savePayrollHoursLocked(params) {
  try {
    var period = String(params.period||'');
    var rows   = JSON.parse(params.rows||'[]');
    if (!period) return { success: false, message: 'Period required.' };
    var sheet = _payrollHoursSheet();
    var data  = sheet.getDataRange().getValues();
    for (var i = data.length; i >= 2; i--) { if (String(data[i-1][0]) === period) sheet.deleteRow(i); }
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      var hrs = parseFloat(r.hours)||0;
      if (!hrs) continue;
      sheet.appendRow([period, r.employee, r.date, r.dayType||'Regular', hrs]);
    }
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

/* A259 — THE COMPANY HOLIDAY CALENDAR.
   Keyed by DATE, not by employee: a holiday is a property of the day, and one toggle marks it for
   everyone. It also has to be keyed this way to pay an UNWORKED regular holiday at all — the
   per-employee alternative would need a zero-hour Payroll Hours row per person per holiday, and
   handleSavePayrollHours deliberately drops those (`if (!hrs) continue`). Nothing about the hours
   sheet changes because of this. */
function _payrollHolidaysSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Payroll Holidays', [
    'Period', 'Date', 'Type'
  ]);
}

function handleGetPayrollHolidays(params) {
  try {
    var period = String(params.period || '');
    var sheet  = _payrollHolidaysSheet();
    var data   = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      if (period && String(row[0]) !== period) continue;
      var dv = row[1];
      var dateStr = (dv instanceof Date) ? formatDate(dv) : String(dv || '');
      if (!dateStr) continue;
      results.push({ period: String(row[0]), date: dateStr, type: String(row[2] || '') });
    }
    return { success: true, data: results };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleSavePayrollHolidays(params) { return _withLock(function () { return _savePayrollHolidaysLocked(params); }); }   // A325
function _savePayrollHolidaysLocked(params) {
  try {
    var period = String(params.period || '');
    var rows   = JSON.parse(params.rows || '[]');
    if (!period) return { success: false, message: 'Period required.' };
    var sheet = _payrollHolidaysSheet();
    var data  = sheet.getDataRange().getValues();
    // Replace this period wholesale, exactly as handleSavePayrollHours does — the client always
    // sends the complete calendar for the period, so a removed holiday must disappear.
    for (var i = data.length; i >= 2; i--) {
      if (String(data[i - 1][0]) === period) sheet.deleteRow(i);
    }
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      var d = String(r.date || '').trim();
      var t = String(r.type || '').trim();
      // Only the two recognised types are stored; anything else means "ordinary day", which is the
      // absence of a row rather than a row saying so.
      if (!d) continue;
      if (t !== 'Regular Holiday' && t !== 'Special Non-Working') continue;
      sheet.appendRow([period, d, t]);
    }
    return { success: true, saved: rows.length };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleGetPayrollRegister(params) {
  try {
    var period = String(params.period||'');
    var sheet  = _payrollRegisterSheet();
    var data   = sheet.getDataRange().getValues();
    /* A275 — NO EARLY RETURN ON AN EMPTY SHEET. It used to bail here with `data: []`, which is the
       one case that matters most: a brand-new register and a cutoff nobody has saved yet still has
       deductions due, and returning before computing them is what left the column blank. */
    /* A275 — the per-agreement breakdown behind column 16, so the payslip can NAME what the money
       went to instead of printing a bare figure the employee cannot check. Computed once for the
       whole period, and only when one was asked for. */
    var sdDue = _sdValidPeriod(period) ? _salaryDeductionDueFor(period) : null;
    var results = [];
    var sdSeen = {};
    for (var i = 1; i < data.length && data.length >= 2; i++) {
      var row = data[i];
      if (!row[0]) continue;
      if (period && String(row[0]) !== period) continue;
      results.push({ period: String(row[0]), employee: String(row[1]||''),
        basicPay: parseFloat(row[2])||0, holidayPay: parseFloat(row[3])||0,
        otPay: parseFloat(row[4])||0, otherIncome: parseFloat(row[5])||0,
        grossPay: parseFloat(row[6])||0, pagibig: parseFloat(row[7])||0,
        sss: parseFloat(row[8])||0, philhealth: parseFloat(row[9])||0,
        advances: parseFloat(row[10])||0, wtax: parseFloat(row[11])||0,
        totalDeductions: parseFloat(row[12])||0, netPay: parseFloat(row[13])||0,
        /* A229 — column 15. A legacy 14-wide row has no row[14], so this reads undefined -> 0.
           Safe by construction; no backfill needed. Column 16 (A275) is the same shape. */
        incentive: parseFloat(row[14])||0,
        salaryDeduction: parseFloat(row[15])||0,
        /* A275 — '' / undefined means this row was written before column 16 existed, or by a build
           that did not know about it. A real 0 means the save ran and this employee owed nothing.
           The grid has to tell them apart: the first should fall back to the projection, the second
           is the answer. `parseFloat(undefined)||0` collapses both, so the distinction is made here
           where the raw cell is still visible. */
        salaryDeductionStored: (row[15] === '' || row[15] === undefined || row[15] === null)
          ? null : (parseFloat(row[15]) || 0),
        /* Split the STORED total back into its agreements with the same allocation the save used, so
           the payslip lines always add up to the deduction they sit under. */
        salaryDeductionLines: sdDue
          ? _sdAllocate(sdDue[String(row[1]||'')] || [], _sdC(parseFloat(row[15])||0))
          : [] });
      sdSeen[String(row[1]||'')] = true;
    }
    /* A275 — WHAT WOULD BE DEDUCTED, for a cutoff nobody has saved yet.
     *
     * The register is written by handleSavePayrollRegister and nowhere else, so a period that has
     * never been saved has no rows at all — and the grid, which reads only those rows, showed a
     * blank deduction column. The first thing anyone does is load the cutoff and look, which is
     * exactly the moment there is nothing to read. The same hole swallows a period saved before
     * column 16 existed.
     *
     * So the projection ships alongside the stored rows and the grid falls back to it, marked as not
     * yet saved. Uncapped here on purpose: affordability depends on the other five deductions, which
     * live in the browser until the save posts them. The client caps the TOTAL, which is all Net Pay
     * needs and is exactly what _sdAllocate would arrive at server-side. */
    var due = {};
    if (sdDue) {
      for (var emp in sdDue) {
        if (!Object.prototype.hasOwnProperty.call(sdDue, emp)) continue;
        due[emp] = { amount: _sdSum(sdDue[emp]), lines: sdDue[emp], hasRow: !!sdSeen[emp] };
      }
    }
    /* A275 — DRAFTS ARE INVISIBLE FROM HERE, and that is the trap. A Draft deducts nothing by
       design, so someone who set one up and never attached the signed form sees an empty column and
       concludes the feature is broken. The pay grid cannot show what it is not told about, so the
       drafts ride along and it says so in one line. */
    return { success: true, data: results, salaryDeductionDue: due,
             salaryDeductionDrafts: _sdDraftsFor(period),
             released: _payslipReleasedFor(period) };                   // A312 — who already has this cutoff on their dashboard
  } catch(e) { return { success: false, message: e.message }; }
}

function handleSavePayrollRegister(params) { return _withLock(function () { return _savePayrollRegisterLocked(params); }); }   // A325
function _savePayrollRegisterLocked(params) {
  try {
    var period = String(params.period||'');
    var rows   = JSON.parse(params.rows||'[]');
    if (!period) return { success: false, message: 'Period required.' };
    /* A275 — an approved cutoff is signed and its deductions are banked. Re-saving it would rewrite
       the figures on the page Management put their name to, and re-project a deduction whose money
       has already been taken. Advances and WTax were rewritable after approval before this; posting
       money onto an unguarded period is what makes that no longer acceptable. */
    if (_sdPeriodApproved(period)) {
      return { success: false, message: 'That cutoff has been approved and can no longer be edited.' };
    }
    var sheet = _payrollRegisterSheet();
    var data  = sheet.getDataRange().getValues();
    /* A229 — read the ledger ONCE, before the loop. This handler is already O(rows) deleteRow round
       trips; a per-row sheet read on top of that would double an already slow save. A275 reads its
       own ledger the same way, for the same reason. */
    /* A417 — from INCENTIVES_OUT_OF_PAYROLL_FROM an incentive is paid outside payroll (recorded in Expenses),
       so it is not read at all and the register's Incentive column stays 0. */
    var incMap = _incInPayroll(period) ? _incentiveTotalsFor(period) : {};
    var sdDue  = _salaryDeductionDueFor(period);
    for (var i = data.length; i >= 2; i--) { if (String(data[i-1][0]) === period) sheet.deleteRow(i); }
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      /* A229 — THE LEDGER ALWAYS WINS. Any `incentive` the client sent is discarded and the figure is
         recomputed here, exactly as gross/totDed/net already are. No UI writes the register's
         incentive column directly, so there is no path by which the client could be the authority —
         and this is what makes the delete-and-reappend above harmless to the incentive. */
      var inc = incMap[period + '|' + String(r.employee || '')] || 0;
      var basic=parseFloat(r.basicPay)||0, hol=parseFloat(r.holidayPay)||0,
          ot=parseFloat(r.otPay)||0, other=parseFloat(r.otherIncome)||0,
          gross=basic+hol+ot+other+inc,
          pag=parseFloat(r.pagibig)||0, sss=parseFloat(r.sss)||0,
          phic=parseFloat(r.philhealth)||0, adv=parseFloat(r.advances)||0,
          wtax=parseFloat(r.wtax)||0, otherDed=pag+sss+phic+adv+wtax;
      /* A275 — computed LAST, because it is a function of the other five: a deduction may only take
         what the pay can still bear. Anything the client sent is discarded, exactly as the incentive
         is — the ledger is the authority and the browser has no way to know the balance.
         This is also the only deduction here with a floor. If the statutory five already exceed
         gross, availableNet is zero and this contributes nothing rather than deepening the hole. */
      var availableNetC = Math.max(0, _sdC(gross) - _sdC(otherDed));
      var sdLines = _sdAllocate(sdDue[String(r.employee || '')] || [], availableNetC);
      var sd = _sdSum(sdLines);
      var totDed = otherDed + sd;
      sheet.appendRow([period,r.employee,basic,hol,ot,other,gross,pag,sss,phic,adv,wtax,totDed,gross-totDed,inc,sd]);
    }
    /* A431 — this cutoff is with Management and its figures just changed: they can only approve what they
       were sent, so the page tells the director to submit it again. */
    return { success: true, resubmit: _payPendingChanged(period) };
  } catch(e) { return { success: false, message: e.message }; }
}

// ═══════════════════════════════════════════════════════════════
// BANK ACCOUNTS — three fixed accounts seeded on first use.
// AUB is the payables account (PR payments auto-debit it).
// Metrobank Zabarte + SJDM receive client payments and fund AUB.
// ═══════════════════════════════════════════════════════════════
function _bankAccountsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  var sheet = _getOrCreateSheet(ss, 'Bank Accounts', [
    'Code', 'Name', 'Bank', 'Branch', 'Account Number', 'Currency',
    'Opening Balance', 'Notes', 'Active', 'Created At'
  ]);
  // Seed the three accounts the business uses if the sheet is empty.
  if (sheet.getLastRow() < 2) {
    var now = new Date().toISOString();
    sheet.appendRow(['METRO_ZAB', 'Metrobank Zabarte', 'Metrobank', 'Zabarte', '', 'PHP', 0, 'Client deposits + AUB funding source', 'Yes', now]);
    sheet.appendRow(['METRO_SJDM', 'Metrobank SJDM',   'Metrobank', 'SJDM',    '', 'PHP', 0, 'Client deposits + AUB funding source', 'Yes', now]);
    sheet.appendRow(['AUB',        'AUB',              'AUB',       '',        '', 'PHP', 0, 'Payables, expenses, salaries — auto-debited by PR Paid', 'Yes', now]);
  }
  return sheet;
}

function _bankTransactionsSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Bank Transactions', [
    'ID', 'Date', 'Account Code', 'Type', 'Direction', 'Amount', 'Currency',
    'Description', 'Ref Type', 'Ref ID', 'Paired ID', 'Created By', 'Created At'
  ]);
  // Direction: 1 = credit (money in), -1 = debit (money out)
  // Paired ID links the two legs of a Transfer transaction.
}

// Internal — append a single transaction. Returns the new ID.
/* A325 — the Manila calendar day of a bank-page row. The cell is a Date (typed 'YYYY-MM-DD' becomes
   Manila midnight) or an ISO timestamp string; toISOString()/slice(0,10) gave the UTC day, so a
   1 October entry filed under September and the books got "Thu Oct 01" as a date. */
function _bankTxDay(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var str = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) { var d = new Date(str); if (!isNaN(d.getTime())) return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : '';
}
function _appendBankTransaction(t) {
  var sheet = _bankTransactionsSheet();
  var id = Utilities.getUuid();
  var date = t.date || new Date().toISOString();
  var direction = (t.direction === 1 || t.direction === -1) ? t.direction : -1;
  sheet.appendRow([
    id,
    date,
    String(t.accountCode || ''),
    String(t.type || 'Adjustment'),
    direction,
    Math.abs(parseFloat(t.amount) || 0),
    String(t.currency || 'PHP'),
    String(t.description || ''),
    String(t.refType || ''),
    String(t.refId || ''),
    String(t.pairedId || ''),
    String(t.createdBy || ''),
    new Date().toISOString()
  ]);
  return id;
}

function handleGetBankAccounts() {
  try {
    var accSheet = _bankAccountsSheet();
    var accData = accSheet.getDataRange().getValues();
    var txSheet = _bankTransactionsSheet();
    var txData = txSheet.getDataRange().getValues();

    // Sum signed transactions per account code
    var balances = {};
    var counts = {};
    for (var t = 1; t < txData.length; t++) {
      var code = String(txData[t][2] || '');
      if (!code) continue;
      var dir = parseFloat(txData[t][4]) || 0;
      var amt = parseFloat(txData[t][5]) || 0;
      balances[code] = (balances[code] || 0) + dir * amt;
      counts[code] = (counts[code] || 0) + 1;
    }

    var results = [];
    for (var i = 1; i < accData.length; i++) {
      var row = accData[i];
      if (!row[0]) continue;
      var code = String(row[0]);
      var opening = parseFloat(row[6]) || 0;
      results.push({
        rowIndex: i + 1,
        code: code,
        name: String(row[1] || ''),
        bank: String(row[2] || ''),
        branch: String(row[3] || ''),
        accountNumber: String(row[4] || ''),
        currency: String(row[5] || 'PHP'),
        openingBalance: opening,
        notes: String(row[7] || ''),
        active: String(row[8] || 'Yes') === 'Yes',
        currentBalance: opening + (balances[code] || 0),
        transactionCount: counts[code] || 0
      });
    }
    return { success: true, data: results };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleGetBankTransactions(params) {
  try {
    var accountCode = String((params && params.accountCode) || '');
    var month       = String((params && params.month) || ''); // YYYY-MM
    var limit       = parseInt((params && params.limit) || 0, 10);

    var sheet = _bankTransactionsSheet();
    var data = sheet.getDataRange().getValues();
    var out = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      var code = String(row[2] || '');
      if (accountCode && code !== accountCode) continue;
      var dateRaw = row[1];
      var dateStr = (dateRaw instanceof Date) ? dateRaw.toISOString() : String(dateRaw || '');
      if (month && _bankTxDay(dateRaw).indexOf(month) !== 0) continue;   // A325 — the Manila month, not UTC
      out.push({
        id: String(row[0] || ''),
        date: dateStr,
        accountCode: code,
        type: String(row[3] || ''),
        direction: parseFloat(row[4]) || 0,
        amount: parseFloat(row[5]) || 0,
        currency: String(row[6] || 'PHP'),
        description: String(row[7] || ''),
        refType: String(row[8] || ''),
        refId: String(row[9] || ''),
        pairedId: String(row[10] || ''),
        createdBy: String(row[11] || ''),
        createdAt: (row[12] instanceof Date) ? row[12].toISOString() : String(row[12] || '')
      });
    }
    // Newest first
    out.sort(function (a, b) { return (a.date < b.date) ? 1 : (a.date > b.date) ? -1 : 0; });
    if (limit > 0) out = out.slice(0, limit);
    return { success: true, data: out };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleSaveBankAccount(params) {
  try {
    var sheet = _bankAccountsSheet();
    var data = sheet.getDataRange().getValues();
    var code = String(params.code || '').trim();
    if (!code) return { success: false, message: 'Account code required.' };
    var found = -1;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === code) { found = i + 1; break; }
    }
    var row = [
      code,
      String(params.name || ''),
      String(params.bank || ''),
      String(params.branch || ''),
      String(params.accountNumber || ''),
      String(params.currency || 'PHP'),
      parseFloat(params.openingBalance) || 0,
      String(params.notes || ''),
      (String(params.active) === 'false' || params.active === false) ? 'No' : 'Yes',
      (found > 0 ? (data[found - 1][9] || new Date().toISOString()) : new Date().toISOString())
    ];
    if (found > 0) {
      sheet.getRange(found, 1, 1, row.length).setValues([row]);
    } else {
      sheet.appendRow(row);
    }
    return { success: true };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleAddBankTransaction(params) {
  try {
    var type   = String(params.type || 'Adjustment');
    var amount = Math.abs(parseFloat(params.amount) || 0);
    if (amount <= 0) return { success: false, message: 'Amount must be > 0.' };
    var createdBy   = String(params.createdBy || '');
    var description = String(params.description || '');
    var date        = String(params.date || new Date().toISOString());
    var currency    = String(params.currency || 'PHP');

    // Transfer: produce two paired rows (debit from, credit to)
    if (type === 'Transfer') {
      var from = String(params.fromAccountCode || '');
      var to   = String(params.toAccountCode || '');
      if (!from || !to) return { success: false, message: 'Transfer requires from + to.' };
      if (from === to) return { success: false, message: 'Cannot transfer to the same account.' };
      var pairId = Utilities.getUuid();
      _appendBankTransaction({
        accountCode: from, type: 'Transfer Out', direction: -1, amount: amount, currency: currency,
        description: description || ('Transfer to ' + to), date: date, pairedId: pairId, createdBy: createdBy,
        refType: 'TransferTo', refId: to
      });
      _appendBankTransaction({
        accountCode: to, type: 'Transfer In', direction: 1, amount: amount, currency: currency,
        description: description || ('Transfer from ' + from), date: date, pairedId: pairId, createdBy: createdBy,
        refType: 'TransferFrom', refId: from
      });
      return { success: true };
    }

    // Single-leg transaction
    var accountCode = String(params.accountCode || '');
    if (!accountCode) return { success: false, message: 'Account code required.' };

    // Direction defaults: Deposit/Adjustment-In = credit; Withdrawal/Fee = debit.
    var direction;
    if (params.direction === 1 || params.direction === -1 || params.direction === '1' || params.direction === '-1') {
      direction = parseInt(params.direction, 10);
    } else if (/deposit|funding|credit|in/i.test(type)) {
      direction = 1;
    } else {
      direction = -1;
    }

    _appendBankTransaction({
      accountCode: accountCode, type: type, direction: direction, amount: amount,
      currency: currency, description: description, date: date, createdBy: createdBy,
      refType: String(params.refType || ''), refId: String(params.refId || '')
    });
    return { success: true };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleDeleteBankTransaction(params) {
  try {
    var id = String(params.id || '').trim();
    if (!id) return { success: false, message: 'ID required.' };
    var sheet = _bankTransactionsSheet();
    var data = sheet.getDataRange().getValues();
    // Also delete paired leg of any Transfer
    var pairedId = '';
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === id) {
        // A325 — a bill's or payable's bank leg goes with its source: deleting it here left the source
        // Paid with a dangling Bank Tx ID (balance and books disagreed; re-marking it paid was refused)
        var rt = String(data[i][8] || '');
        if (rt === 'PaymentRequest') return { success: false, message: 'This is a paid bill\'s bank entry — it stays while the bill is marked Paid; record a correcting entry instead.' };
        if (rt === 'DirectorPayable') return { success: false, message: 'This is a Director Payable\'s bank entry — un-mark it paid on Director Payables instead.' };
        pairedId = String(data[i][10] || ''); break;
      }
    }
    // Delete bottom-up to keep indices valid
    for (var j = data.length; j >= 2; j--) {
      var rid = String(data[j - 1][0]);
      var rpaired = String(data[j - 1][10] || '');
      if (rid === id || (pairedId && (rid === pairedId || rpaired === pairedId))) {
        sheet.deleteRow(j);
      }
    }
    return { success: true };
  } catch (e) { return { success: false, message: e.message }; }
}

// ═══════════════════════════════════════════════════════════════
// DIRECTOR PAYABLES — personal payables/payments outside the
// formal Payment Request system. When marked Paid, the chosen
// bank account is auto-debited via _appendBankTransaction.
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// A321 · PAYROLL AND PAYMENTS FOR THE BOOKS
// ═══════════════════════════════════════════════════════════════
/* The general ledger lives in FlowAPI.gs. What it needs from this file reaches it through the Flask
   bridge (/books/sync → getBooksFeed here → ingestBookEvents there): approved payroll cutoffs with the
   employer shares, paid Billing requests, paid Director Payables and the bank-page movements.

   CONTRIBUTION TABLES. SSS, PhilHealth and Pag-IBIG are monthly contributions, so the employer share
   is computed per employee per CALENDAR MONTH from the month's total pay (both cutoffs), from tables
   HR or the CPA enter from the current circulars — nothing here is seeded from memory. One sheet,
   effective-dated; each agency uses the columns that fit it:
     SSS        one row per bracket: Range From / Range To (monthly pay), EE, ER, EC in pesos
     PhilHealth one row: Rate %, EE Share %, Floor, Ceiling (monthly pay)
     Pag-IBIG   one row per bracket: Range From / Range To, EE = employee rate %, ER = employer rate %,
                Ceiling = the maximum monthly pay the rates apply to
   An employee is charged an employer share for an agency only in a month their own share for it was
   deducted (the company's statutory eligibility rules already live in the payroll grid). */
var _CONTRIB_HEADERS = ['Agency', 'Effective From', 'Range From', 'Range To', 'EE', 'ER', 'EC', 'Rate %', 'EE Share %',
                        'Floor', 'Ceiling', 'Basis', 'Notes', 'Updated By', 'Updated At'];
var _CONTRIB_AGENCIES = ['SSS', 'PhilHealth', 'Pag-IBIG'];
/* Which pay the brackets are read against: 'gross' (everything earned in the month) or 'basic' (the Basic
   Pay column). A default only — the agency's circular decides, so HR or the CPA sets it with the table. */
var _CONTRIB_BASIS_DEFAULT = { 'SSS': 'gross', 'PhilHealth': 'basic', 'Pag-IBIG': 'basic' };
function _contribSheet() { return _getOrCreateSheet(SpreadsheetApp.openById(USERS_SHEET_ID), 'Payroll Contribution Tables', _CONTRIB_HEADERS); }
function _contribRows() {
  var data = _contribSheet().getDataRange().getValues(), out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!String(r[0] || '').trim()) continue;
    out.push({ agency: String(r[0]).trim(), effectiveFrom: _payrollDateCell(r[1]), from: parseFloat(r[2]) || 0, to: parseFloat(r[3]) || 0,
               ee: parseFloat(r[4]) || 0, er: parseFloat(r[5]) || 0, ec: parseFloat(r[6]) || 0, rate: parseFloat(r[7]) || 0,
               eeShare: parseFloat(r[8]) || 0, floor: parseFloat(r[9]) || 0, ceiling: parseFloat(r[10]) || 0,
               basis: String(r[11] || '') || _CONTRIB_BASIS_DEFAULT[String(r[0]).trim()] || 'gross', notes: String(r[12] || ''),
               updatedBy: String(r[13] || ''), updatedAt: r[14] ? String(r[14]) : '' });
  }
  return out;
}
/** The rows in force for an agency in month YYYY-MM: the latest Effective From on or before day 1. */
function _contribFor(rows, agency, month) {
  var day1 = month + '-01', best = '';
  rows.forEach(function (r) { if (r.agency === agency && r.effectiveFrom && r.effectiveFrom <= day1 && r.effectiveFrom > best) best = r.effectiveFrom; });
  return best ? rows.filter(function (r) { return r.agency === agency && r.effectiveFrom === best; }).sort(function (a, b) { return a.from - b.from; }) : [];
}
function _contribValidate(agency, rows) {
  if (_CONTRIB_AGENCIES.indexOf(agency) === -1) return 'Unknown agency ' + agency + '.';
  if (!rows.length) return 'Enter at least one row.';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    ['from', 'to', 'ee', 'er', 'ec', 'rate', 'eeShare', 'floor', 'ceiling'].forEach(function (k) { r[k] = parseFloat(r[k]) || 0; });
    if (['from', 'to', 'ee', 'er', 'ec', 'rate', 'eeShare', 'floor', 'ceiling'].some(function (k) { return r[k] < 0; })) return 'No figure may be negative (row ' + (i + 1) + ').';
    if (r.rate > 100 || r.eeShare > 100) return 'A rate is between 0 and 100% (row ' + (i + 1) + ').';
    r.basis = String(r.basis || '').toLowerCase() || _CONTRIB_BASIS_DEFAULT[agency];
    if (r.basis !== 'gross' && r.basis !== 'basic') return 'The basis is gross or basic pay (row ' + (i + 1) + ').';
    if (i && r.basis !== rows[0].basis) return 'One table reads one basis: every row says ' + rows[0].basis + ' or none does.';
  }
  if (agency === 'PhilHealth') {
    if (rows.length !== 1) return 'PhilHealth takes one row: rate, employee share, floor and ceiling.';
    if (!(rows[0].rate > 0)) return 'Enter the PhilHealth premium rate.';
    if (rows[0].ceiling && rows[0].floor > rows[0].ceiling) return 'The PhilHealth floor is above its ceiling.';
    return '';
  }
  var sorted = rows.slice().sort(function (a, b) { return a.from - b.from; });
  for (var j = 0; j < sorted.length; j++) {
    if (sorted[j].to && sorted[j].to < sorted[j].from) return 'A bracket ends before it starts (' + sorted[j].from + ').';
    if (j > 0) {
      var gap = Math.round((sorted[j].from - sorted[j - 1].to) * 100) / 100;
      if (gap <= 0) return 'Brackets overlap at ' + sorted[j].from + '.';
      if (gap > 1) return 'Brackets leave a gap between ' + sorted[j - 1].to + ' and ' + sorted[j].from + '.';
    }
    if (j < sorted.length - 1 && !sorted[j].to) return 'Only the last bracket may be open-ended.';
  }
  if (agency === 'Pag-IBIG' && rows.some(function (r) { return !(r.ee > 0) || !(r.er > 0); })) return 'Pag-IBIG brackets need the employee and employer rates (%).';
  if (agency === 'SSS' && rows.some(function (r) { return !(r.er > 0); })) return 'SSS brackets need the employer amount.';
  return '';
}
function handleGetPayrollContributionTables() {
  try { return { success: true, data: _contribRows(), agencies: _CONTRIB_AGENCIES }; }
  catch (e) { return { success: false, message: e.message }; }
}
/** Replace one agency's table for one effective date: { agency, effectiveFrom, rows: JSON } */
function handleSavePayrollContributionTables(params) {
  try {
    var agency = String(params.agency || '').trim(), eff = String(params.effectiveFrom || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eff)) return { success: false, message: 'Enter the date the table takes effect.' };
    var rows = [];
    try { rows = JSON.parse(params.rows || '[]'); } catch (e) { return { success: false, message: 'The table could not be read.' }; }
    var bad = _contribValidate(agency, rows);
    if (bad) return { success: false, message: bad };
    var sheet = _contribSheet(), data = sheet.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0]).trim() === agency && _payrollDateCell(data[i][1]) === eff) sheet.deleteRow(i + 1);
    }
    var by = (_SESSION && (_SESSION.fullName || _SESSION.username)) || '', now = new Date().toISOString();
    var out = rows.map(function (r) { return [agency, eff, r.from, r.to, r.ee, r.er, r.ec, r.rate, r.eeShare, r.floor, r.ceiling, r.basis, String(r.notes || '').slice(0, 200), by, now]; });
    sheet.getRange(sheet.getLastRow() + 1, 1, out.length, _CONTRIB_HEADERS.length).setValues(out);
    return { success: true, message: agency + ' table from ' + eff + ' saved (' + out.length + ' row' + (out.length === 1 ? '' : 's') + ').' };
  } catch (e) { return { success: false, message: e.message }; }
}
function _r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
/** Employer shares for calendar month YYYY-MM from the register (both cutoffs) and the tables. */
function _payrollEmployerShares(month, registerData, tables) {
  var per = {};
  for (var i = 1; i < registerData.length; i++) {
    var r = registerData[i], period = String(r[0] || '');
    if (period.slice(0, 7) !== month) continue;
    var emp = String(r[1] || ''), e = per[emp] = per[emp] || { employee: emp, gross: 0, basic: 0, sssEE: 0, phEE: 0, hdmfEE: 0 };
    e.gross += parseFloat(r[6]) || 0; e.basic += parseFloat(r[2]) || 0;
    e.hdmfEE += parseFloat(r[7]) || 0; e.sssEE += parseFloat(r[8]) || 0; e.phEE += parseFloat(r[9]) || 0;
  }
  var sss = _contribFor(tables, 'SSS', month), ph = _contribFor(tables, 'PhilHealth', month), hd = _contribFor(tables, 'Pag-IBIG', month);
  var missing = {}, list = [], tot = { sssER: 0, sssEC: 0, phER: 0, hdmfER: 0 };
  // the bracket is the last one whose lower bound the pay reaches (below the first: the first), so a pay
  // falling between one bracket's "to" and the next one's "from" (4,249.995) still lands where it belongs
  var bracket = function (rows, comp) {
    if (!rows.length) return null;
    var hit = rows[0];
    for (var k = 0; k < rows.length; k++) if (comp >= rows[k].from) hit = rows[k];
    return hit;
  };
  var pay = function (e, rows) { return rows.length && rows[0].basis === 'basic' ? e.basic : e.gross; };
  Object.keys(per).sort().forEach(function (k) {
    var e = per[k], o = { employee: e.employee, gross: _r2(e.gross), basic: _r2(e.basic), sssER: 0, sssEC: 0, phER: 0, hdmfER: 0 };
    // a share is owed only where the employee's own deduction was taken that month (a fixed-salary manager has none)
    if (e.sssEE > 0) { var b = bracket(sss, pay(e, sss)); if (b) { o.sssER = b.er; o.sssEC = b.ec; } else missing.SSS = 1; }
    if (e.phEE > 0) {
      if (ph.length) { var t = ph[0], base = Math.max(pay(e, ph), t.floor || 0); if (t.ceiling) base = Math.min(base, t.ceiling); o.phER = _r2(base * t.rate / 100 * (1 - t.eeShare / 100)); }
      else missing.PhilHealth = 1;
    }
    if (e.hdmfEE > 0) {
      var hc = pay(e, hd), h = bracket(hd, hc);
      if (h) { var hb = h.ceiling ? Math.min(hc, h.ceiling) : hc; o.hdmfER = _r2(hb * h.er / 100); } else missing['Pag-IBIG'] = 1;
    }
    ['sssER', 'sssEC', 'phER', 'hdmfER'].forEach(function (x) { tot[x] = _r2(tot[x] + o[x]); });
    list.push(o);
  });
  return { month: month, perEmployee: list, totals: tot, missing: Object.keys(missing) };
}
function handleGetPayrollEmployerShares(params) {
  try {
    var month = String(params.month || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) return { success: false, message: 'month is YYYY-MM.' };
    return { success: true, data: _payrollEmployerShares(month, _payrollRegisterSheet().getDataRange().getValues(), _contribRows()) };
  } catch (e) { return { success: false, message: e.message }; }
}

/* Payroll Approvals carry when and from which account the net pay left (columns 11-14, appended). */
function _payrollPaidCols(sheet) {
  [[11, 'Paid Date'], [12, 'Paid Bank'], [13, 'Paid By'], [14, 'Paid At']].forEach(function (c) {
    if (sheet.getLastColumn() < c[0] || !String(sheet.getRange(1, c[0]).getValue()).trim()) sheet.getRange(1, c[0]).setValue(c[1]);
  });
}
/** { period, paidDate, bankAccountCode } — or { period, undo: true } to clear a mistaken mark. */
function handleMarkPayrollPaid(params) {
  try {
    var period = String(params.period || '').trim();
    var sheet = _payrollApprovalsSheet(), data = sheet.getDataRange().getValues(), idx = -1;
    for (var i = data.length - 1; i >= 1; i--) if (String(data[i][0]) === period) { idx = i; break; }
    if (idx < 0) return { success: false, message: 'No approval found for ' + period + '.' };
    if (String(data[idx][4]) !== 'Approved') return { success: false, message: period + ' is not approved yet.' };
    _payrollPaidCols(sheet);
    var by = (_SESSION && (_SESSION.fullName || _SESSION.username)) || '';
    if (params.undo === true || String(params.undo) === 'true') {
      sheet.getRange(idx + 1, 11, 1, 4).setValues([['', '', '', '']]);
      return { success: true, message: 'The paid mark on ' + period + ' was cleared.' };
    }
    var d = String(params.paidDate || '').trim(), bank = String(params.bankAccountCode || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { success: false, message: "Enter the bank's date of the payroll transfer." };
    if (!bank) return { success: false, message: 'Choose the account the payroll was paid from.' };
    if (String(data[idx][10] || '').trim()) return { success: false, message: period + ' is already marked paid on ' + _payrollDateCell(data[idx][10]) + '.' };
    sheet.getRange(idx + 1, 11, 1, 4).setValues([[d, bank, by, new Date().toISOString()]]);
    return { success: true, message: period + ' marked paid from ' + bank + ' on ' + d + '.' };
  } catch (e) { return { success: false, message: e.message }; }
}

/** Everything the books need from this spreadsheet, as of now (a full snapshot each time, so the
 *  books can tell a new item from a changed or deleted one). Accounting, admin, director, or the
 *  server itself (the shared secret). */
function handleGetBooksFeed() {
  try {
    var reg = _payrollRegisterSheet().getDataRange().getValues();
    var tables = _contribRows();
    var appr = _payrollApprovalsSheet().getDataRange().getValues();
    var inc = _payrollIncentivesSheet().getDataRange().getValues();
    var commByPeriod = {};
    for (var n = 1; n < inc.length; n++) {
      if (String(inc[n][9] || '') === 'Voided' || String(inc[n][5] || '') !== 'Commission') continue;
      if (!_incInPayroll(inc[n][1])) continue;   // A417 — not paid through payroll: nothing for the payroll event to settle
      var pk = String(inc[n][1] || '');
      commByPeriod[pk] = _r2((commByPeriod[pk] || 0) + (parseFloat(inc[n][4]) || 0));
    }
    var payroll = [], latest = {};
    for (var i = 1; i < appr.length; i++) latest[String(appr[i][0])] = appr[i];      // the last decision per period
    Object.keys(latest).sort().forEach(function (period) {
      var a = latest[period];
      if (String(a[4]) !== 'Approved' || !/^\d{4}-\d{2}-[AB]$/.test(period)) return;
      var rows = [];
      for (var j = 1; j < reg.length; j++) {
        var r = reg[j];
        if (String(r[0]) !== period) continue;
        rows.push({ employee: String(r[1]), basic: _r2(r[2]), holiday: _r2(r[3]), ot: _r2(r[4]), otherIncome: _r2(r[5]), gross: _r2(r[6]),
                    pagibig: _r2(r[7]), sss: _r2(r[8]), philhealth: _r2(r[9]), advances: _r2(r[10]), wtax: _r2(r[11]),
                    totalDeductions: _r2(r[12]), net: _r2(r[13]), incentive: _r2(r[14]), salaryDeduction: _r2(r[15]) });
      }
      payroll.push({ period: period, label: String(a[1] || ''), approvedAt: a[6] ? String(a[6]) : '', approvedBy: String(a[5] || ''),
                     paidDate: _payrollDateCell(a[10]), paidBank: String(a[11] || ''), paidBy: String(a[12] || ''),
                     commissionIncentives: commByPeriod[period] || 0, rows: rows,
                     employerShares: period.slice(-1) === 'B' ? _payrollEmployerShares(period.slice(0, 7), reg, tables) : null });
    });
    var billing = [], prs = _paymentRequestsSheet().getDataRange().getValues();
    for (var b = 1; b < prs.length; b++) {
      var p = prs[b];
      if (String(p[24] || '') !== 'Paid') continue;
      billing.push({ prNumber: String(p[1] || ''), payee: String(p[6] || ''), department: String(p[3] || ''), purpose: String(p[4] || ''),
                     currency: String(p[13] || 'PHP'), amount: _r2(p[14]), paidAt: p[25] ? String(p[25]) : '', bankAccountCode: String(p[30] || ''),
                     bankTxId: String(p[31] || ''), valueDate: _payrollDateCell(p[32]), amountPHP: _r2(p[33]) });
    }
    var dps = [], dpData = _directorPayablesSheet().getDataRange().getValues();
    for (var d = 1; d < dpData.length; d++) {
      var q = dpData[d];
      if (String(q[8] || '') !== 'Paid') continue;
      dps.push({ id: String(q[0]), payee: String(q[3] || ''), category: String(q[4] || ''), description: String(q[5] || ''), amount: _r2(q[6]),
                 currency: String(q[7] || 'PHP'), paidAt: q[9] ? String(q[9]) : '', bankAccount: String(q[11] || ''), bankTxId: String(q[12] || ''),
                 valueDate: _payrollDateCell(q[14]), amountPHP: _r2(q[15]) });
    }
    var txs = [], tx = _bankTransactionsSheet().getDataRange().getValues();
    for (var t = 1; t < tx.length; t++) {
      var x = tx[t], refType = String(x[8] || '');
      if (refType === 'PaymentRequest' || refType === 'DirectorPayable') continue;   // their bank legs come in with Billing / Payables
      txs.push({ id: String(x[0]), date: _bankTxDay(x[1]), accountCode: String(x[2] || ''), type: String(x[3] || ''),   // A325
                 direction: parseInt(x[4], 10) || 0, amount: _r2(x[5]), currency: String(x[6] || 'PHP'), description: String(x[7] || ''),
                 refType: refType, refId: String(x[9] || ''), pairedId: String(x[10] || '') });
    }
    return { success: true, codeVersion: CODE_VERSION, complete: true, payroll: payroll, billing: billing, directorPayables: dps, bankTransactions: txs };
  } catch (e) { return { success: false, message: e.message }; }
}

function _directorPayablesSheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Director Payables', [
    'ID', 'Created At', 'Due Date', 'Payee', 'Category', 'Description',
    'Amount', 'Currency', 'Status', 'Paid At', 'Paid By', 'Bank Account', 'Bank Tx ID', 'Notes',
    'Value Date', 'Amount PHP'                                    // A321 — appended
  ]);
}
function _dpEnsureBooksCols(sheet) {
  [[15, 'Value Date'], [16, 'Amount PHP']].forEach(function (c) {
    if (sheet.getLastColumn() < c[0] || !String(sheet.getRange(1, c[0]).getValue()).trim()) sheet.getRange(1, c[0]).setValue(c[1]);
  });
}

function handleGetDirectorPayables(params) {
  try {
    var sheet = _directorPayablesSheet();
    var data = sheet.getDataRange().getValues();
    var status = String((params && params.status) || '');
    var out = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue;
      var rec = {
        id: String(row[0] || ''),
        createdAt: (row[1] instanceof Date) ? row[1].toISOString() : String(row[1] || ''),
        dueDate:   (row[2] instanceof Date) ? Utilities.formatDate(row[2], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(row[2] || ''),
        payee: String(row[3] || ''),
        category: String(row[4] || ''),
        description: String(row[5] || ''),
        amount: parseFloat(row[6]) || 0,
        currency: String(row[7] || 'PHP'),
        status: String(row[8] || 'Unpaid'),
        paidAt: (row[9] instanceof Date) ? row[9].toISOString() : String(row[9] || ''),
        paidBy: String(row[10] || ''),
        bankAccountCode: String(row[11] || ''),
        bankTxId: String(row[12] || ''),
        notes: String(row[13] || ''),
        rowIndex: i + 1
      };
      if (status && rec.status !== status) continue;
      out.push(rec);
    }
    out.sort(function (a, b) {
      var ad = a.dueDate || a.createdAt, bd = b.dueDate || b.createdAt;
      return (ad < bd) ? 1 : (ad > bd) ? -1 : 0;
    });
    return { success: true, data: out };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleSaveDirectorPayable(params) {
  try {
    var sheet = _directorPayablesSheet();
    var data = sheet.getDataRange().getValues();
    var id = String((params && params.id) || '').trim();
    var amount = parseFloat(params.amount) || 0;
    if (amount <= 0) return { success: false, message: 'Amount must be > 0.' };
    var payee = String(params.payee || '').trim();
    if (!payee) return { success: false, message: 'Payee is required.' };

    var foundRow = -1;
    if (id) {
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]) === id) { foundRow = i + 1; break; }
      }
    }

    if (foundRow > 0) {
      // Update — preserve status/paid fields
      var existing = data[foundRow - 1];
      sheet.getRange(foundRow, 3, 1, 6).setValues([[
        String(params.dueDate || ''),
        payee,
        String(params.category || ''),
        String(params.description || ''),
        amount,
        String(params.currency || existing[7] || 'PHP')
      ]]);
      if (params.notes !== undefined) sheet.getRange(foundRow, 14).setValue(String(params.notes || ''));
      return { success: true, id: id };
    }

    var newId = Utilities.getUuid();
    sheet.appendRow([
      newId,
      new Date().toISOString(),
      String(params.dueDate || ''),
      payee,
      String(params.category || ''),
      String(params.description || ''),
      amount,
      String(params.currency || 'PHP'),
      'Unpaid',
      '', '', '', '',
      String(params.notes || '')
    ]);
    return { success: true, id: newId };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleMarkDirectorPayablePaid(params) { return _withLock(function () { return _markDirectorPayablePaidLocked(params); }); }   // A325
function _markDirectorPayablePaidLocked(params) {
  try {
    var id = String((params && params.id) || '').trim();
    var bankAccountCode = String((params && params.bankAccountCode) || '').trim();
    if (!id) return { success: false, message: 'ID required.' };
    if (!bankAccountCode) return { success: false, message: 'Bank account required.' };
    var sheet = _directorPayablesSheet();
    var data = sheet.getDataRange().getValues();
    var rowIdx = -1;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === id) { rowIdx = i + 1; break; }
    }
    if (rowIdx < 0) return { success: false, message: 'Payable not found.' };
    var row = data[rowIdx - 1];
    if (String(row[8] || '') === 'Paid') return { success: false, message: 'Already marked Paid.' };

    var amount = parseFloat(row[6]) || 0;
    var currency = String(row[7] || 'PHP');
    var payee = String(row[3] || '');
    var description = String(row[5] || '');
    var paidBy = String((params && params.paidBy) || '');
    var paidAt = new Date().toISOString();
    // A321 — the bank's date and, for a foreign payable, the pesos the bank took
    var dpValueDate = /^\d{4}-\d{2}-\d{2}$/.test(String((params && params.valueDate) || '')) ? String(params.valueDate) : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');   // A325 — Manila, not UTC
    var dpPHP = parseFloat(params && params.amountPHP) || 0;
    if (String(currency).toUpperCase() !== 'PHP' && !(dpPHP > 0)) return { success: false, message: 'This payable is in ' + currency + ': enter the pesos the bank actually debited.' };
    if (!(dpPHP > 0)) dpPHP = amount;

    var bankTxId = _appendBankTransaction({
      accountCode: bankAccountCode,
      type: 'Payable Paid',
      direction: -1,
      amount: dpPHP,                           // A321 — the peso account is debited in pesos
      currency: 'PHP',
      description: 'Payable: ' + payee + (description ? ' — ' + description : ''),
      refType: 'DirectorPayable',
      refId: id,
      createdBy: paidBy,
      date: paidAt
    });

    sheet.getRange(rowIdx, 9, 1, 5).setValues([[
      'Paid', paidAt, paidBy, bankAccountCode, bankTxId
    ]]);
    _dpEnsureBooksCols(sheet);
    sheet.getRange(rowIdx, 15, 1, 2).setValues([[dpValueDate, dpPHP]]);   // A321
    return { success: true, bankTxId: bankTxId };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleUnmarkDirectorPayablePaid(params) {
  try {
    var id = String((params && params.id) || '').trim();
    if (!id) return { success: false, message: 'ID required.' };
    var sheet = _directorPayablesSheet();
    var data = sheet.getDataRange().getValues();
    var rowIdx = -1;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === id) { rowIdx = i + 1; break; }
    }
    if (rowIdx < 0) return { success: false, message: 'Payable not found.' };
    var bankTxId = String(data[rowIdx - 1][12] || '');
    // Reverse the bank debit
    if (bankTxId) {
      try {
        var txSheet = _bankTransactionsSheet();
        var txData = txSheet.getDataRange().getValues();
        for (var j = txData.length; j >= 2; j--) {
          if (String(txData[j - 1][0]) === bankTxId) { txSheet.deleteRow(j); break; }
        }
      } catch (e) {}
    }
    sheet.getRange(rowIdx, 9, 1, 5).setValues([[ 'Unpaid', '', '', '', '' ]]);
    return { success: true };
  } catch (e) { return { success: false, message: e.message }; }
}

function handleDeleteDirectorPayable(params) {
  try {
    var id = String((params && params.id) || '').trim();
    if (!id) return { success: false, message: 'ID required.' };
    var sheet = _directorPayablesSheet();
    var data = sheet.getDataRange().getValues();
    for (var i = data.length; i >= 2; i--) {
      if (String(data[i - 1][0]) === id) {
        var bankTxId = String(data[i - 1][12] || '');
        if (bankTxId) {
          try {
            var txSheet = _bankTransactionsSheet();
            var txData = txSheet.getDataRange().getValues();
            for (var j = txData.length; j >= 2; j--) {
              if (String(txData[j - 1][0]) === bankTxId) { txSheet.deleteRow(j); break; }
            }
          } catch (e) {}
        }
        sheet.deleteRow(i);
        return { success: true };
      }
    }
    return { success: false, message: 'Payable not found.' };
  } catch (e) { return { success: false, message: e.message }; }
}
/* ─── A431 · THE 13TH MONTH, WORKED OUT FROM APPROVED PAYROLL ───────────────────────────────
 * Neil, 20 Dec 2026: "make sure since start of dec 1st cutoff of 2026, till nov 2027 2nd cutoff, we are
 * automatically computing the 13th month right".
 *
 * WHAT WAS WRONG. The old aggregator added the register rows whose period began with the CALENDAR year
 * (2027-01-A … 2027-12-B). The company's 13th month year is the 24 pay dates 15 December … 30 November,
 * so 2027 is periods 2026-12-A (26 Nov – 10 Dec 2026) … 2027-11-B (11 – 25 Nov 2027): two cutoffs were
 * left out and two that belong to the next year were counted. It also read the register whatever its
 * state: a cutoff never approved counted, and so did a register changed after the paper was signed
 * (2026: Angelica ₱5,557 here against ₱8,057 paid).
 *
 * THE RULE NOW.
 *   - the year's 24 cutoffs, by pay date;
 *   - a cutoff counts only once Management has APPROVED it; the others are named with their state
 *     (sent, not sent, sent back, not recorded) and their basic pay is shown apart, never added;
 *   - the figures are the rows that went with the approved paper (Payroll Approvals column 15). A cutoff
 *     approved before Code.gs 11 has none, so its register rows are read (locked since A275);
 *   - basic pay only, ÷ 12: holiday pay, overtime, other income and incentives are not part of it. A fixed
 *     salary is its own basic pay. Someone who left is prorated by what they earned.
 * The Excel import (A425) stays for a year that payroll cannot see whole (2026: paid from Excel until April). */
var M13_PAY_SOURCE = 'Approved payroll in the portal';
var _M13_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function _m13Pad(n) { return (n < 10 ? '0' : '') + n; }
function _m13Day(iso) { var p = String(iso).split('-'); return Number(p[2]) + ' ' + _M13_MON[Number(p[1]) - 1] + ' ' + p[0]; }
/** The 24 cutoffs of a 13th month year, in pay-date order: [{period, label, from, to}]. */
function _m13Window(year) {
  var out = [];
  for (var k = 0; k < 12; k++) {
    var m = k === 0 ? 12 : k, y = k === 0 ? year - 1 : year;
    var pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
    out.push({ period: y + '-' + _m13Pad(m) + '-A', label: _M13_MON[m - 1] + ' ' + y + ' · 15th',
               from: py + '-' + _m13Pad(pm) + '-26', to: y + '-' + _m13Pad(m) + '-10' });
    out.push({ period: y + '-' + _m13Pad(m) + '-B', label: _M13_MON[m - 1] + ' ' + y + ' · 30th',
               from: y + '-' + _m13Pad(m) + '-11', to: y + '-' + _m13Pad(m) + '-25' });
  }
  return out;
}
function _m13Coverage(year) { var w = _m13Window(year); return _m13Day(w[0].from) + ' – ' + _m13Day(w[w.length - 1].to); }
/* The 13th month year a day falls in: 26 November opens the next one (its first cutoff, paid 15 December). */
function _m13YearOf(iso) { var y = Number(String(iso).slice(0, 4)); return String(iso).slice(5) >= '11-26' ? y + 1 : y; }

/* One cutoff's register rows as plain figures, in name order: what is kept with a submission and what an
   approval is checked against. `data` is the register's getValues() when the caller already has it. */
function _payRowsFor(period, data) {
  data = data || _payrollRegisterSheet().getDataRange().getValues();
  var out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (String(r[0] || '') !== period || !r[1]) continue;
    out.push({ employee: String(r[1]), basicPay: _m13Round(r[2]), holidayPay: _m13Round(r[3]), otPay: _m13Round(r[4]),
               otherIncome: _m13Round(r[5]), grossPay: _m13Round(r[6]), totalDeductions: _m13Round(r[12]),
               netPay: _m13Round(r[13]), incentive: _m13Round(r[14]) });
  }
  out.sort(function (x, y) { return x.employee < y.employee ? -1 : x.employee > y.employee ? 1 : 0; });
  return out;
}
function _payRowsKey(rows) {
  return (rows || []).map(function (r) {
    return [r.employee, r.basicPay, r.holidayPay, r.otPay, r.otherIncome, r.grossPay, r.totalDeductions, r.netPay, r.incentive]
      .map(function (v, k) { return k ? _m13Round(v).toFixed(2) : String(v || ''); }).join('|');
  }).sort().join('\n');
}
function _payRowsParse(cell) {
  if (!cell) return null;
  try { var v = JSON.parse(String(cell)); return Array.isArray(v) ? v : null; } catch (e) { return null; }
}
/* Payroll Approvals column 15, appended like the paid columns before it (every read here is positional). */
function _payrollRowsCol(sheet) {
  _payrollPaidCols(sheet);
  if (sheet.getLastColumn() < 15 || !String(sheet.getRange(1, 15).getValue()).trim()) sheet.getRange(1, 15).setValue('Pay Rows JSON');
}
/* The approvals without the paper itself (Snapshot HTML, column 10, is tens of kilobytes a row and nothing
   here reads it): [period, label, submitted by, submitted at, status, decided by, decided at, pay rows JSON]. */
function _payApprovalsLite() {
  var sh = _payrollApprovalsSheet(), n = sh.getLastRow();
  if (n < 2) return [];
  var head = sh.getRange(2, 1, n - 1, 7).getValues();
  var wide = typeof sh.getMaxColumns !== 'function' || sh.getMaxColumns() >= 15;
  var kept = wide ? sh.getRange(2, 15, n - 1, 1).getValues() : [];
  return head.map(function (r, i) { return r.concat([kept[i] ? kept[i][0] : '']); });
}
/* A cutoff waiting for approval whose register no longer matches what was sent: the director is told to
   submit it again, and Management's approval is refused until then. */
function _payPendingChanged(period, registerData) {
  try {
    var data = _payApprovalsLite();
    for (var i = data.length - 1; i >= 0; i--) {
      if (String(data[i][0] || '') !== period || String(data[i][4] || '') !== 'For Approval') continue;
      var sent = _payRowsParse(data[i][7]);
      return !!sent && _payRowsKey(sent) !== _payRowsKey(_payRowsFor(period, registerData));
    }
  } catch (e) { /* no approvals sheet: nothing is waiting */ }
  return false;
}

/** The year worked out: { year, coverage, periods: [24], data: [per employee], approvedCutoffs, complete }. */
function _m13FromPayroll(year) {
  var win = _m13Window(year), at = {}, today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  win.forEach(function (w, i) { at[w.period] = i; });

  /* the employee master, keyed 'LAST, FIRST' as the register writes it */
  var empData = _payrollEmployeesSheet().getDataRange().getValues(), emp = {}, order = [];
  for (var i = 1; i < empData.length; i++) {
    var er = empData[i];
    if (!er[0] && !er[1]) continue;
    var key = String(er[0] || '') + ', ' + String(er[1] || '');
    emp[key] = { lastName: String(er[0] || ''), firstName: String(er[1] || ''), name: key, dailyRate: parseFloat(er[2]) || 0,
                 status: String(er[5] || 'Active'), payType: String(er[6] || '') === 'Fixed' ? 'Fixed' : 'Hourly',
                 lines: [], waitingBasic: 0, waitingCutoffs: 0 };
    order.push(key);
  }
  function person(name) {
    if (!emp[name]) {                                  // paid, but no longer (or never) on the master list
      var parts = name.split(',');
      emp[name] = { lastName: (parts[0] || '').trim(), firstName: parts.slice(1).join(',').trim(), name: name, dailyRate: 0,
                    status: 'Unknown', payType: 'Hourly', lines: [], waitingBasic: 0, waitingCutoffs: 0 };
      order.push(name);
    }
    return emp[name];
  }

  var regData = _payrollRegisterSheet().getDataRange().getValues(), reg = {};
  for (var r = 1; r < regData.length; r++) {
    var p = String(regData[r][0] || '');
    if (!(p in at) || !regData[r][1]) continue;
    (reg[p] = reg[p] || []).push({ employee: String(regData[r][1]), basicPay: _m13Round(regData[r][2]) });
  }

  /* each cutoff's standing with Management: Approved is terminal (A275), a pending row beats an older one */
  var appr = {};
  try {
    var ad = _payApprovalsLite();
    for (var a = 0; a < ad.length; a++) {
      var ap = String(ad[a][0] || ''), st = String(ad[a][4] || '');
      if (!(ap in at)) continue;
      var rec = appr[ap] = appr[ap] || {};
      if (st === 'Approved') { rec.approved = true; rec.rows = _payRowsParse(ad[a][7]); rec.decidedAt = String(ad[a][6] || ''); rec.approvedBy = String(ad[a][5] || ''); }
      else if (st === 'For Approval') { rec.pending = true; rec.sentAt = String(ad[a][3] || ''); }
      else if (st === 'Rejected') rec.rejected = true;
    }
  } catch (e) { /* no approvals sheet: nothing is approved */ }

  var periods = win.map(function (w) {
    var rec = appr[w.period] || {}, rr = reg[w.period] || [];
    var out = { period: w.period, label: w.label, from: w.from, to: w.to, range: _m13Day(w.from) + ' – ' + _m13Day(w.to),
                state: '', people: 0, basic: 0 };
    var rows = rr;
    if (rec.approved) {
      out.state = 'approved'; out.decidedAt = rec.decidedAt; out.approvedBy = rec.approvedBy;
      if (rec.rows) {
        rows = rec.rows.map(function (x) { return { employee: String(x.employee || ''), basicPay: _m13Round(x.basicPay) }; });
        var k = function (list) { return list.map(function (x) { return x.employee + '|' + x.basicPay.toFixed(2); }).sort().join('\n'); };
        out.source = 'approved';
        if (k(rows) !== k(rr)) out.registerDiffers = true;        // the register was edited by hand after approval
      } else out.source = 'register';                              // approved before Code.gs 11
    } else if (rec.pending) { out.state = 'pending'; out.sentAt = rec.sentAt; }
    else if (rr.length) out.state = rec.rejected ? 'rejected' : 'saved';
    else out.state = w.to < today ? 'missing' : 'future';
    rows.forEach(function (x) {
      if (!x.employee) return;
      var e = person(x.employee);
      out.people++; out.basic = _m13Round(out.basic + x.basicPay);
      if (out.state === 'approved') e.lines.push({ period: w.period, label: w.label, basic: x.basicPay });
      else { e.waitingBasic = _m13Round(e.waitingBasic + x.basicPay); if (x.basicPay > 0) e.waitingCutoffs++; }
    });
    return out;
  });

  var results = [];
  order.forEach(function (name) {
    var e = emp[name], total = _m13Round(e.lines.reduce(function (t, l) { return t + l.basic; }, 0));
    var paid = e.lines.filter(function (l) { return l.basic > 0; }), months = {};
    paid.forEach(function (l) { months[l.period.slice(0, 7)] = 1; });
    var active = String(e.status).trim().toLowerCase() === 'active';
    if (!active && !e.lines.length && !e.waitingCutoffs) return;      // left before this 13th month year began
    results.push({ lastName: e.lastName, firstName: e.firstName, name: e.name, status: e.status, dailyRate: e.dailyRate,
                   payType: e.payType, totalBasicPay: total, monthsWorked: Object.keys(months).length, periodsCount: paid.length,
                   thirteenthMonth: _m13Round(total / 12), lines: e.lines, waitingBasic: e.waitingBasic, waitingCutoffs: e.waitingCutoffs });
  });
  results.sort(function (x, y) {
    var sx = String(x.status || '').toLowerCase() === 'active' ? 0 : 1, sy = String(y.status || '').toLowerCase() === 'active' ? 0 : 1;
    return sx !== sy ? sx - sy : String(x.lastName || '').localeCompare(String(y.lastName || ''));
  });
  var approved = periods.filter(function (p) { return p.state === 'approved'; }).length;
  return { success: true, year: year, currentYear: _m13YearOf(today), basis: 'approved', coverage: _m13Coverage(year), periods: periods, data: results,
           approvedCutoffs: approved, cutoffs: periods.length, complete: approved === periods.length,
           total: _m13Round(results.reduce(function (t, x) { return t + x.thirteenthMonth; }, 0)) };
}

/** get13thMonthPay({year}) — director: the 13th month year worked out from approved payroll. */
function handleGet13thMonthPay(params) {
  try {
    var year = _m13Year(params && params.year) ||
      _m13YearOf(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
    return _m13FromPayroll(year);
  } catch (e) { return { success: false, message: e.message }; }
}

/** save13thMonthFromPayroll({year}) — director, POST: the finished year's figures become the year's slips
 *  (the same rows an import writes, so releasing and the employee's dashboard work unchanged). Refused
 *  until every one of the 24 cutoffs is approved: a slip made early would be short. */
function handleSave13thMonthFromPayroll(params) {
  return _withLock(function () {
    try {
      var year = _m13Year(params && params.year);
      if (!year) return { success: false, message: 'Choose a year.' };
      var calc = _m13FromPayroll(year);
      if (!calc.complete) {
        var open = calc.periods.filter(function (p) { return p.state !== 'approved'; });
        return { success: false, code: 'incomplete', open: open.map(function (p) { return { period: p.period, label: p.label, state: p.state }; }),
                 message: open.length + ' of the ' + calc.cutoffs + ' cutoffs ' + (open.length === 1 ? 'is' : 'are') + ' not approved yet (' +
                   open.slice(0, 3).map(function (p) { return p.label; }).join(', ') + (open.length > 3 ? ', …' : '') +
                   '). The slips can be made once every cutoff of the year is approved.' };
      }
      var clean = calc.data.filter(function (x) { return x.totalBasicPay > 0; }).map(function (x) {
        var lines = x.lines.map(function (l) { return { label: l.label, basic: _m13Round(l.basic) }; });
        return { emp: x.name, inFile: '', lines: lines, total: x.totalBasicPay, m13: _m13Round(x.totalBasicPay / 12),
                 cutoffs: lines.filter(function (l) { return l.basic > 0; }).length,
                 remarks: x.payType === 'Fixed' ? 'Fixed salary' : '' };
      });
      if (!clean.length) return { success: false, message: 'Nobody was paid in ' + calc.coverage + '.' };
      return _m13WriteYear(year, clean, M13_PAY_SOURCE, calc.coverage);
    } catch (e) { return { success: false, message: e.message }; }
  });
}

// ── Payroll Approval workflow ──────────────────────────────────
function handleSubmitPayrollForApproval(params) {
  try {
    var period       = String(params.period || '').trim();
    var cutoffLabel  = String(params.cutoffLabel || '').trim();
    var submittedBy  = String(params.submittedBy || '').trim();
    var totalsJSON   = String(params.totalsJSON || '{}');
    var snapshotHtml = String(params.snapshotHtml || '');
    if (!period || !submittedBy) return { success: false, message: 'period and submittedBy required.' };
    var sheet = _payrollApprovalsSheet();
    var data = sheet.getDataRange().getValues();
    /* A275 — APPROVED IS TERMINAL PER PERIOD.
       Without this a cutoff could go Approved -> re-submitted -> Rejected and hold both rows at once,
       and "is this period approved?" would have two answers. It is asked by the salary-deduction
       posting, so it has to have exactly one. Re-submitting an approved cutoff is also almost always
       a mistake rather than an intention. */
    for (var a = 1; a < data.length; a++) {
      if (String(data[a][0]) === period && String(data[a][4]) === 'Approved') {
        return { success: false, message: 'That cutoff was already approved on ' +
          (String(data[a][6] || '') || 'an earlier date') + '. It cannot be submitted again.' };
      }
    }
    // Replace any prior pending submission for the same period
    for (var i = data.length; i >= 2; i--) {
      if (String(data[i-1][0]) === period && String(data[i-1][4]) === 'For Approval') {
        sheet.deleteRow(i);
      }
    }
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    /* A431 — the register rows go with the paper. The page saves the register and only then submits, so
       these are the figures on the document Management is about to read; approving checks them again. */
    _payrollRowsCol(sheet);
    sheet.appendRow([period, cutoffLabel, submittedBy, now, 'For Approval', '', '', '', totalsJSON, snapshotHtml,
                     '', '', '', '', JSON.stringify(_payRowsFor(period))]);
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function handleGetPayrollApprovals(params) {
  try {
    var status = String((params && params.status) || '').trim();
    var includeSnapshot = String((params && params.includeSnapshot) || '') === '1';
    var sheet = _payrollApprovalsSheet();
    var data  = sheet.getDataRange().getValues();
    if (data.length < 2) return { success: true, data: [] };
    var out = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (status && String(row[4]) !== status) continue;
      var totals = {};
      try { totals = JSON.parse(row[8] || '{}'); } catch(e) {}
      var rec = {
        rowIndex: i + 1,
        period: String(row[0] || ''),
        cutoffLabel: String(row[1] || ''),
        submittedBy: String(row[2] || ''),
        submittedAt: String(row[3] || ''),
        status: String(row[4] || ''),
        approvedBy: String(row[5] || ''),
        decidedAt: String(row[6] || ''),
        notes: String(row[7] || ''),
        totals: totals,
        // A321 — when and from which account the net pay left (blank until Mark paid)
        paidDate: _payrollDateCell(row[10]), paidBank: String(row[11] || ''), paidBy: String(row[12] || '')
      };
      if (includeSnapshot) rec.snapshotHtml = String(row[9] || '');
      out.push(rec);
    }
    return { success: true, data: out };
  } catch(e) { return { success: false, message: e.message }; }
}

function handleGetPayrollApprovalSnapshot(params) {
  try {
    var rowIndex = parseInt(params.rowIndex, 10);
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'rowIndex required.' };
    var sheet = _payrollApprovalsSheet();
    var row = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
    return {
      success: true,
      data: {
        rowIndex: rowIndex,
        period: String(row[0] || ''),
        cutoffLabel: String(row[1] || ''),
        submittedBy: String(row[2] || ''),
        submittedAt: String(row[3] || ''),
        status: String(row[4] || ''),
        snapshotHtml: String(row[9] || '')
      }
    };
  } catch(e) { return { success: false, message: e.message }; }
}

var PAYROLL_APPROVED_DRIVE_FOLDER_ID = '';

function _monthNameFromPeriod(period) {
  // period e.g. "2026-05" or "05/2026"
  var m = String(period).match(/(\d{4})-(\d{2})/);
  var monthIdx, year;
  if (m) { year = m[1]; monthIdx = parseInt(m[2], 10) - 1; }
  else {
    var m2 = String(period).match(/(\d{1,2})\D+(\d{4})/);
    if (!m2) return { name: String(period), year: '' };
    monthIdx = parseInt(m2[1], 10) - 1; year = m2[2];
  }
  var names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  return { name: names[monthIdx] || '', year: year };
}

function _getOrCreateMonthSubfolder(parent, monthName, year) {
  var name = monthName + ' ' + year;
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function _uploadPayrollPdfToDrive(period, cutoffLabel, snapshotHtml, pdfBase64) {
  try {
    var mp = _monthNameFromPeriod(period);
    if (!mp.name) return { success: false, message: 'cannot parse period' };
    var cutoff = /B|2nd/i.test(cutoffLabel) ? '2nd Cutoff' : '1st Cutoff';
    var parent = DriveApp.getFolderById(PAYROLL_APPROVED_DRIVE_FOLDER_ID);
    var subfolder = _getOrCreateMonthSubfolder(parent, mp.name, mp.year);
    var fileName = 'HI-ESCORP Payroll \u2014 ' + mp.name + ' ' + mp.year + ' ' + cutoff;

    // Preferred path: client supplied a fully rendered PDF — upload as-is so the
    // file in Drive matches what the portal renders (no Google Doc conversion).
    if (pdfBase64) {
      try {
        var bytes = Utilities.base64Decode(pdfBase64);
        var pdfBlob = Utilities.newBlob(bytes, 'application/pdf', fileName + '.pdf');
        var pdfFile = subfolder.createFile(pdfBlob);
        try { pdfFile.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(e) {}
        return { success: true, fileId: pdfFile.getId(), url: pdfFile.getUrl(), folderName: subfolder.getName(), fileName: fileName, source: 'client-pdf' };
      } catch (e) {
        Logger.log('uploadPayrollPdf client-pdf failed, falling back: ' + e.message);
        // fall through to HTML conversion fallback
      }
    }

    if (!snapshotHtml) return { success: false, message: 'no snapshot' };
    var htmlBlob = Utilities.newBlob(snapshotHtml, 'text/html', fileName + '.html');
    // Fallback: convert HTML → Google Doc → PDF using Drive Advanced Service v3.
    var tempDoc = Drive.Files.create(
      { name: fileName + ' (tmp)', mimeType: 'application/vnd.google-apps.document' },
      htmlBlob
    );
    var pdfBlob2 = DriveApp.getFileById(tempDoc.id).getAs('application/pdf').setName(fileName + '.pdf');
    var pdfFile2 = subfolder.createFile(pdfBlob2);
    DriveApp.getFileById(tempDoc.id).setTrashed(true);
    try { pdfFile2.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(e) {}
    return { success: true, fileId: pdfFile2.getId(), url: pdfFile2.getUrl(), folderName: subfolder.getName(), fileName: fileName, source: 'html-converted' };
  } catch (e) {
    Logger.log('uploadPayrollPdf: ' + e.message);
    return { success: false, message: e.message };
  }
}

// ─── Leave Request PDF upload ───────────────────────────────
var LEAVE_REQUESTS_DRIVE_FOLDER_ID = '';

function _sanitizeFolderName(name) {
  return String(name || 'Unknown').replace(/[\/\\:*?"<>|]/g, '_').trim() || 'Unknown';
}

function _getOrCreateUserSubfolder(parent, userName) {
  var safe = _sanitizeFolderName(userName);
  var it = parent.getFoldersByName(safe);
  if (it.hasNext()) return it.next();
  return parent.createFolder(safe);
}

function _buildLeaveRequestHtml(p) {
  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  };
  var submitted = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMMM d, yyyy h:mm a');
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:24px;}' +
    'h1{margin:0 0 4px 0;font-size:22px;}' +
    '.sub{color:#555;font-size:12px;margin-bottom:18px;}' +
    'table{border-collapse:collapse;width:100%;font-size:13px;}' +
    'th,td{border:1px solid #999;padding:8px 10px;text-align:left;vertical-align:top;}' +
    'th{background:#f1f5f9;width:30%;}' +
    '.reason{white-space:pre-wrap;}' +
    '.foot{margin-top:24px;font-size:11px;color:#666;}' +
    '</style></head><body>' +
    '<h1>HiEscorp — Leave Request</h1>' +
    '<div class="sub">Submitted: ' + esc(submitted) + '</div>' +
    '<table>' +
    '<tr><th>Employee</th><td>' + esc(p.employee) + '</td></tr>' +
    '<tr><th>Leave Type</th><td>' + esc(p.type) + '</td></tr>' +
    '<tr><th>Start Date</th><td>' + esc(p.startDate) + '</td></tr>' +
    '<tr><th>End Date</th><td>' + esc(p.endDate) + '</td></tr>' +
    '<tr><th>Number of Days</th><td>' + esc(p.days || 1) + '</td></tr>' +
    '<tr><th>Reason</th><td class="reason">' + esc(p.reason || '—') + '</td></tr>' +
    '<tr><th>Status</th><td>Pending Approval</td></tr>' +
    '</table>' +
    '<div class="foot">This document is auto-generated by the HiEscorp CRM upon leave-request submission.</div>' +
    '</body></html>';
}

function _uploadLeaveRequestPdfToDrive(params) {
  try {
    var employee = String(params.employee || '').trim();
    if (!employee) return { success: false, message: 'employee required' };
    var parent = DriveApp.getFolderById(LEAVE_REQUESTS_DRIVE_FOLDER_ID);
    var subfolder = _getOrCreateUserSubfolder(parent, employee);
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmmss');
    var typeSlug = _sanitizeFolderName(params.type || 'Leave');
    var fileName = 'LeaveRequest-' + _sanitizeFolderName(employee) + '-' + stamp + '-' + typeSlug;
    var html = _buildLeaveRequestHtml(params);
    var htmlBlob = Utilities.newBlob(html, 'text/html', fileName + '.html');
    var tempDoc = Drive.Files.create(
      { name: fileName + ' (tmp)', mimeType: 'application/vnd.google-apps.document' },
      htmlBlob
    );
    var pdfBlob = DriveApp.getFileById(tempDoc.id).getAs('application/pdf').setName(fileName + '.pdf');
    var pdfFile = subfolder.createFile(pdfBlob);
    DriveApp.getFileById(tempDoc.id).setTrashed(true);
    try { pdfFile.setAccess(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    return { success: true, fileId: pdfFile.getId(), url: pdfFile.getUrl(), folderName: subfolder.getName(), fileName: fileName };
  } catch (e) {
    Logger.log('uploadLeaveRequestPdf: ' + e.message);
    return { success: false, message: e.message };
  }
}

/* A275 — THE ROW INDEX IS NOT A KEY, AND THIS DECIDES MONEY.
 *
 * handleSubmitPayrollForApproval DELETES prior 'For Approval' rows before appending, so every
 * rowIndex below a deleted row moves up by one. management-home.js renders the Approve button from a
 * cache captured when the list was drawn; if the director re-submits anything in between, that index
 * now points at a DIFFERENT period's row. This handler used to write to it blind.
 *
 * Before A275 that produced a wrong status and a wrong PDF. Now that approval also banks a salary
 * deduction, it would deduct against the wrong cutoff, silently, from a real person's pay. So the
 * client must state which period it believes it is deciding, and a disagreement is refused rather
 * than resolved — there is no safe guess about which of the two the approver meant.
 *
 * `period` is optional ONLY so an older cached client cannot be locked out mid-session; when it is
 * absent the write proceeds as before. Every current caller sends it. */
function handleDecidePayrollApproval(params) {
  try {
    var rowIndex   = parseInt(params.rowIndex, 10);
    var decision   = String(params.decision || '').trim();   // 'Approved' or 'Rejected'
    var approvedBy = String(params.approvedBy || '').trim();
    var notes      = String(params.notes || '').trim();
    var expectPeriod = String(params.period || '').trim();
    if (!rowIndex || rowIndex < 2) return { success: false, message: 'rowIndex required.' };
    if (decision !== 'Approved' && decision !== 'Rejected') return { success: false, message: 'invalid decision.' };
    if (!approvedBy) return { success: false, message: 'approvedBy required.' };
    var sheet = _payrollApprovalsSheet();
    if (rowIndex > sheet.getLastRow()) {
      return { success: false, message: 'That approval request is no longer there. Refresh the list and try again.' };
    }
    var guardRow = sheet.getRange(rowIndex, 1, 1, 5).getValues()[0];
    var rowPeriod = String(guardRow[0] || '').trim();
    var rowStatus = String(guardRow[4] || '').trim();
    if (expectPeriod && rowPeriod !== expectPeriod) {
      return { success: false, message: 'This list is out of date — that row is now ' + (rowPeriod || 'blank') +
        ', not ' + expectPeriod + '. Refresh and try again.' };
    }
    if (rowStatus !== 'For Approval') {
      return { success: false, message: 'That cutoff is already ' + (rowStatus || 'not pending') + '.' };
    }
    /* A431 — WHAT IS APPROVED IS WHAT WAS SENT. The register can still be saved while a cutoff waits here,
       and in 2026 that left an approved paper and a register that disagreed (the 13th month then read the
       wrong one). So the rows kept with the submission are compared with the register as it stands: a
       difference refuses the approval and the director submits again. A submission from before Code.gs 11
       kept no rows, so the register is frozen as it stands at this moment instead. */
    if (decision === 'Approved') {
      _payrollRowsCol(sheet);
      var sentRows = _payRowsParse(sheet.getRange(rowIndex, 15).getValue()), nowRows = _payRowsFor(rowPeriod);
      if (sentRows && _payRowsKey(sentRows) !== _payRowsKey(nowRows)) {
        return { success: false, code: 'registerChanged', message: 'The pay register for ' + rowPeriod +
          ' was changed after it was sent for approval, so this paper no longer matches it. Ask the director to submit it again.' };
      }
      if (!sentRows && nowRows.length) sheet.getRange(rowIndex, 15).setValue(JSON.stringify(nowRows));
    }
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    sheet.getRange(rowIndex, 5).setValue(decision);
    sheet.getRange(rowIndex, 6).setValue(approvedBy);
    sheet.getRange(rowIndex, 7).setValue(now);
    if (notes) sheet.getRange(rowIndex, 8).setValue(notes);

    var uploadInfo = null;
    var sdPosted = null;
    if (decision === 'Approved') {
      var row = sheet.getRange(rowIndex, 1, 1, 10).getValues()[0];
      var period = String(row[0] || '');
      var cutoffLabel = String(row[1] || '');
      var snapshotHtml = String(row[9] || '');
      var pdfBase64 = String(params.pdfBase64 || '');
      /* A275 — bank the salary deductions for this cutoff BEFORE the PDF. The archive is best-effort
         (the folder id is not even set), and a Drive failure must never leave money unbanked while
         the cutoff reads Approved. Idempotent on 'Deduction No | Period', so a second approval of the
         same period — a double click, a modal reopened — records nothing further. */
      sdPosted = _sdPostForPeriod(period, approvedBy);
      uploadInfo = _uploadPayrollPdfToDrive(period, cutoffLabel, snapshotHtml, pdfBase64);
      if (uploadInfo && uploadInfo.success) {
        var existingNotes = String(sheet.getRange(rowIndex, 8).getValue() || '');
        var driveNote = 'PDF: ' + uploadInfo.url;
        sheet.getRange(rowIndex, 8).setValue(existingNotes ? (existingNotes + ' | ' + driveNote) : driveNote);
      }
    }
    return { success: true, upload: uploadInfo, salaryDeductions: sdPosted };
  } catch(e) { return { success: false, message: e.message }; }
}

// ═══════════════════════════════════════════════════════════════
//  PHASE 1 ADDITIONS — Leaves / Memos / Financial drill / Autofill
// ═══════════════════════════════════════════════════════════════

function _lookupUserRole(name) {
  if (!name) return '';
  try {
    var usersSheet = SpreadsheetApp.openById(USERS_SHEET_ID).getSheets()[0];
    var data = usersSheet.getDataRange().getValues();
    var key = String(name).trim().toLowerCase();
    for (var i = 1; i < data.length; i++) {
      var uname = String(data[i][0] || '').trim().toLowerCase();
      var fullName = String(data[i][3] || '').trim().toLowerCase();
      if (uname === key || fullName === key) {
        return String(data[i][2] || '').trim().toLowerCase();
      }
    }
  } catch (e) { Logger.log('lookupUserRole: ' + e.message); }
  return '';
}

function _todayManilaISO() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function _rowDateMatches(val, dateISO) {
  if (!val) return false;
  try {
    var d = (val instanceof Date) ? val : new Date(val);
    if (isNaN(d.getTime())) {
      // Try parse "MM/dd/yyyy" or "yyyy-MM-dd"
      var s = String(val);
      if (s.indexOf(dateISO) === 0) return true;
      return false;
    }
    return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd') === dateISO;
  } catch (e) { return false; }
}

// ─── getMyLeaves ─────────────────────────────────────────────
function handleGetMyLeaves(params) {
  try {
    var emp = String(params.employee || params.employeeName || '').trim();
    if (!emp) return { success: true, data: [] };
    var sheet = _leaveRequestsSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '').trim().toLowerCase() !== emp.toLowerCase()) continue;
      results.push({
        rowIndex: i + 1,
        employee: String(data[i][0] || ''),
        type: String(data[i][1] || ''),
        startDate: String(data[i][2] || ''),
        endDate: String(data[i][3] || ''),
        days: Number(data[i][4]) || 0,
        reason: String(data[i][5] || ''),
        status: String(data[i][6] || ''),
        approvedBy: String(data[i][7] || ''),
        notes: String(data[i][8] || ''),
        createdAt: String(data[i][9] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── getActiveMemosForUser ───────────────────────────────────
function handleGetActiveMemosForUser(params) {
  try {
    var role = _callerRole(params.role);   // A325
    var sheet = _memosSheet();
    var data = sheet.getDataRange().getValues();
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var status = String(data[i][6] || '').toLowerCase();
      if (status !== 'active') continue;
      var target = String(data[i][5] || 'All').toLowerCase();
      var matches = (target === 'all' || target === '' || target === role ||
        target.indexOf(role) !== -1);
      if (!matches) continue;
      results.push({
        rowIndex: i + 1,
        title: String(data[i][0] || ''),
        content: String(data[i][1] || ''),
        type: String(data[i][2] || ''),
        priority: String(data[i][3] || ''),
        createdBy: String(data[i][4] || ''),
        target: String(data[i][5] || ''),
        status: String(data[i][6] || ''),
        createdAt: String(data[i][7] || '')
      });
    }
    return { success: true, data: results };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── getFinancialBreakdown ───────────────────────────────────
function handleGetFinancialBreakdown(params) {
  try {
    var metric = String(params.metric || '').toLowerCase();
    var range  = String(params.range  || 'month');

    // Build date window (mirror handleGetAccountingDashboard)
    var now = new Date();
    var startDate = new Date(); startDate.setHours(0,0,0,0);
    var endStr = null;
    if (range === 'month')   { startDate.setDate(1); }
    else if (range === 'quarter') { startDate.setMonth(startDate.getMonth()-2); startDate.setDate(1); }
    else if (range === 'year') { startDate.setMonth(0); startDate.setDate(1); }
    else if (/^\d{4}-\d{2}$/.test(range)) {
      var p = range.split('-');
      startDate = new Date(parseInt(p[0]), parseInt(p[1])-1, 1);
      endStr = formatDate(new Date(parseInt(p[0]), parseInt(p[1]), 0));
    } else { startDate = new Date(2000,0,1); }
    var startStr = formatDate(startDate);
    function inRange(ds) { return ds >= startStr && (!endStr || ds <= endStr); }

    if (metric === 'revenue' || metric === 'cogs' || metric === 'grossprofit' ||
        metric === 'expenses' || metric === 'netprofit') {
      var oSheet = _ordersSheet();
      var oData = oSheet.getDataRange().getValues();
      var orders = [];
      for (var i = 1; i < oData.length; i++) {
        if (!oData[i][0]) continue;
        orders.push(_parseOrderRow(oData[i], i+1));
      }
      var filteredOrders = orders.filter(function(o){ return inRange(o.date); });

      var revRows = filteredOrders.map(function(o){
        return { date: o.date, ref: o.orderNumber || '', client: o.client || '', amount: o.sellingPrice || 0 };
      }).filter(function(r){ return r.amount > 0; });
      var revTotal = revRows.reduce(function(s,r){ return s + r.amount; }, 0);

      var cogsRows = filteredOrders.map(function(o){
        return { date: o.date, ref: o.orderNumber || '', supplier: o.supplier || '', amount: o.purchaseCostPHP || 0 };
      }).filter(function(r){ return r.amount > 0; });
      var cogsTotal = cogsRows.reduce(function(s,r){ return s + r.amount; }, 0);

      if (metric === 'revenue') return { success: true, metric: 'revenue', rows: revRows, total: revTotal };
      if (metric === 'cogs') return { success: true, metric: 'cogs', rows: cogsRows, total: cogsTotal };
      if (metric === 'grossprofit') {
        return { success: true, metric: 'grossProfit',
          revenue: { rows: revRows, total: revTotal },
          cogs: { rows: cogsRows, total: cogsTotal },
          total: revTotal - cogsTotal };
      }

      // Expenses (includes COGS-adjacent: shipping/duties/delivery from orders + Expenses sheet)
      var eSheet = _expensesSheet();
      var eData = eSheet.getDataRange().getValues();
      var expRows = [];
      var expTotal = 0;
      for (var j = 1; j < eData.length; j++) {
        if (!eData[j][0]) continue;
        var ed = formatDate(parseSheetDate(eData[j][0]) || new Date());
        if (!inRange(ed)) continue;
        var amt = parseFloat(eData[j][10]) || 0;
        expRows.push({ date: ed, category: String(eData[j][1] || ''), client: String(eData[j][3] || ''),
          description: String(eData[j][4] || ''), amount: amt });
        expTotal += amt;
      }
      filteredOrders.forEach(function(o){
        if (o.shippingCost > 0) { expRows.push({ date: o.date, category: 'Shipping', client: o.client, description: o.orderNumber, amount: o.shippingCost }); expTotal += o.shippingCost; }
        if (o.dutiesTaxes > 0) { expRows.push({ date: o.date, category: 'Duties & Taxes', client: o.client, description: o.orderNumber, amount: o.dutiesTaxes }); expTotal += o.dutiesTaxes; }
        if (o.deliveryCost > 0) { expRows.push({ date: o.date, category: 'Delivery', client: o.client, description: o.orderNumber, amount: o.deliveryCost }); expTotal += o.deliveryCost; }
      });
      var totalCOGSplusExp = cogsTotal + expTotal;
      if (metric === 'expenses') return { success: true, metric: 'expenses', rows: expRows, cogs: { rows: cogsRows, total: cogsTotal }, total: totalCOGSplusExp };

      // netProfit
      return { success: true, metric: 'netProfit',
        revenue: { rows: revRows, total: revTotal },
        cogs: { rows: cogsRows, total: cogsTotal },
        expenses: { rows: expRows, total: expTotal },
        total: revTotal - cogsTotal - expTotal };
    }

    if (metric === 'ar' || metric === 'receivables') {
      var oSheet2 = _ordersSheet();
      var oData2 = oSheet2.getDataRange().getValues();
      var arRows = [];
      var arTotal = 0;
      for (var k = 1; k < oData2.length; k++) {
        if (!oData2[k][0]) continue;
        var o2 = _parseOrderRow(oData2[k], k+1);
        var bal = (o2.sellingPrice || 0) - (o2.amountReceived || 0);
        if (bal > 0 && o2.clientPayStatus !== 'Paid') {
          arRows.push({ date: o2.date, orderNo: o2.orderNumber, client: o2.client,
            sellingPrice: o2.sellingPrice, amountReceived: o2.amountReceived, balance: bal,
            dueDate: o2.dueDate || '', status: o2.clientPayStatus || '' });
          arTotal += bal;
        }
      }
      return { success: true, metric: 'ar', rows: arRows, total: arTotal };
    }

    if (metric === 'payables') {
      var oSheet3 = _ordersSheet();
      var oData3 = oSheet3.getDataRange().getValues();
      var payRows = [];
      var payTotal = 0;
      for (var m = 1; m < oData3.length; m++) {
        if (!oData3[m][0]) continue;
        var o3 = _parseOrderRow(oData3[m], m+1);
        if (o3.supplierPayStatus !== 'Paid' && o3.purchaseCostPHP > 0) {
          payRows.push({ date: o3.date, orderNo: o3.orderNumber, supplier: o3.supplier || '',
            amount: o3.purchaseCostPHP, status: o3.supplierPayStatus || '' });
          payTotal += o3.purchaseCostPHP;
        }
      }
      return { success: true, metric: 'payables', rows: payRows, total: payTotal };
    }

    return { success: false, message: 'Unknown metric: ' + metric };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── getAdminDailyAutofill ───────────────────────────────────
function handleGetAdminDailyAutofill(params) {
  try {
    var userName = String(params.userName || '').trim();
    var dateISO  = String(params.date || _todayManilaISO());
    var userLC   = userName.toLowerCase();
    var out = { date: dateISO, purchaseOrders: [], salesOrders: [], paymentRequests: [],
      supplierQuotations: [], shipments: [], pricingSubmissions: [], quotationApprovals: [] };

    // PO Records (col 0:poNo, 1:date, 2:vendor, 4:amount, 11:createdBy)
    try {
      var po = _poRecordsSheet().getDataRange().getValues();
      for (var i = 1; i < po.length; i++) {
        if (!po[i][0]) continue;
        if (!_rowDateMatches(po[i][1], dateISO)) continue;
        if (userLC && String(po[i][11]||'').trim().toLowerCase() !== userLC) continue;
        out.purchaseOrders.push({ poNo: String(po[i][0]||''), vendor: String(po[i][2]||''),
          amount: parseFloat(po[i][4])||0, status: String(po[i][15]||po[i][8]||'') });
      }
    } catch(e) {}

    // Sales Orders (no createdBy → include all of today)
    try {
      var so = _salesOrdersSheet().getDataRange().getValues();
      var seenSO = {};
      for (var j = 1; j < so.length; j++) {
        var soNo = String(so[j][0]||'');
        if (!soNo || seenSO[soNo]) continue;
        if (!_rowDateMatches(so[j][1], dateISO)) continue;
        seenSO[soNo] = true;
        out.salesOrders.push({ soNo: soNo, customer: String(so[j][3]||''),
          amount: parseFloat(so[j][12]||so[j][9])||0, status: String(so[j][13]||'') });
      }
    } catch(e) {}

    // PaymentRequests (col 0:reqDate, 1:PR#, 2:requestedBy, 6:payee, 14:amount, 20:status)
    try {
      var pr = _paymentRequestsSheet().getDataRange().getValues();
      for (var k = 1; k < pr.length; k++) {
        if (!pr[k][1]) continue;
        if (!_rowDateMatches(pr[k][0], dateISO)) continue;
        if (userLC && String(pr[k][2]||'').trim().toLowerCase() !== userLC) continue;
        out.paymentRequests.push({ prNo: String(pr[k][1]||''), payee: String(pr[k][6]||''),
          amount: parseFloat(pr[k][14])||0, status: String(pr[k][20]||'Pending') });
      }
    } catch(e) {}

    // Supplier Quotations (col 0:date, 1:supplier, 9:totalAmount, 12:submittedBy)
    try {
      var sq = _supplierQuotationsSheet().getDataRange().getValues();
      for (var n = 1; n < sq.length; n++) {
        if (!sq[n][0]) continue;
        if (!_rowDateMatches(sq[n][0], dateISO)) continue;
        if (userLC && String(sq[n][12]||'').trim().toLowerCase() !== userLC) continue;
        out.supplierQuotations.push({ supplier: String(sq[n][1]||''),
          item: String(sq[n][6]||''), amount: parseFloat(sq[n][9])||0,
          prNumber: String(sq[n][13]||'') });
      }
    } catch(e) {}

    // Shipments — pull per-user activity from Daily Activity log first;
    // fall back to today's shipment rows when log is empty (e.g. legacy data).
    try {
      var actSheet = _dailyActivitySheet();
      var act = actSheet.getDataRange().getValues();
      var seenShipAct = false;
      for (var a = 1; a < act.length; a++) {
        if (!_rowDateMatches(act[a][1], dateISO)) continue;   // A325 — Sheets stores the 'YYYY-MM-DD' as a Date
        if (String(act[a][4] || '').toLowerCase() !== 'shipment') continue;
        if (userLC && String(act[a][2] || '').trim().toLowerCase() !== userLC) continue;
        seenShipAct = true;
        out.shipments.push({
          shipmentId: String(act[a][5] || ''),
          action:     String(act[a][3] || ''),
          summary:    String(act[a][6] || ''),
          amount:     parseFloat(act[a][7]) || 0,
          timestamp:  String(act[a][0] || '')
        });
      }

      // Fallback: include today's shipment rows when no activity-log entries
      // exist for this user (covers shipments created before logging existed
      // and any rows touched outside the UI flow).
      if (!seenShipAct) {
        var sh = _shipmentSheet().getDataRange().getValues();
        for (var s = 1; s < sh.length; s++) {
          if (!sh[s][0]) continue;
          var hitSh = _rowDateMatches(sh[s][29], dateISO) || _rowDateMatches(sh[s][8], dateISO) || _rowDateMatches(sh[s][18], dateISO);
          if (!hitSh) continue;
          out.shipments.push({
            shipmentId: String(sh[s][0]||''), poNo: String(sh[s][1]||''),
            client: String(sh[s][2]||''), item: String(sh[s][6]||''),
            mode: String(sh[s][7]||''), eta: _fmtDate(sh[s][10]),
            status: String(sh[s][27]||'')
          });
        }
      }
    } catch(e) {}

    // Pricing Submissions (col 1:Date, 2:Submitted By, 3:Principal, 4:Destination, 6:Status)
    // Show ALL pricing submissions for the day in admin daily report, not just the
    // logged-in user's — pricing is a team-visible activity.
    try {
      var ps = _pricingSubmissionsSheet().getDataRange().getValues();
      for (var p = 1; p < ps.length; p++) {
        if (!ps[p][0]) continue;
        var hitPs = _rowDateMatches(ps[p][1], dateISO) || _rowDateMatches(ps[p][9], dateISO);
        if (!hitPs) continue;
        out.pricingSubmissions.push({ id: String(ps[p][0]||''),
          submittedBy: String(ps[p][2]||''),
          principal: String(ps[p][3]||''), destination: String(ps[p][4]||''),
          status: String(ps[p][6]||'') });
      }
    } catch(e) {}

    return { success: true, data: out };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── getAccountingDailyAutofill ──────────────────────────────
function _ensureCreatedByCol(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol >= 1) {
    var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    for (var i = 0; i < headers.length; i++) {
      if (String(headers[i] || '').trim().toLowerCase() === 'created by') return i + 1;
    }
  }
  var newCol = lastCol + 1;
  sheet.getRange(1, newCol).setValue('Created By').setFontWeight('bold');
  return newCol;
}
function _writeCreatedBy(sheet, createdBy) {
  if (!createdBy) return;
  try {
    var col = _ensureCreatedByCol(sheet);
    var row = sheet.getLastRow();
    if (row >= 2) sheet.getRange(row, col).setValue(String(createdBy));
  } catch (e) {}
}
function _getCreatedByColIdx(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return -1;
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim().toLowerCase() === 'created by') return i;
  }
  return -1;
}
function _userMatches(rowVal, userLC) {
  if (!userLC) return true;
  return String(rowVal || '').trim().toLowerCase() === userLC;
}

// ─── DAILY ACTIVITY LOG ─────────────────────────────────────
// Per-user log of accounting actions (create/update/delete). Drives the
// per-user Accounting Daily Report so each user sees only what they did.
// Schema: Timestamp | Date | User | Action | EntityType | EntityId | Summary | Amount
function _dailyActivitySheet() {
  var ss = SpreadsheetApp.openById(USERS_SHEET_ID);
  return _getOrCreateSheet(ss, 'Daily Activity', [
    'Timestamp', 'Date', 'User', 'Action', 'Entity Type', 'Entity Id', 'Summary', 'Amount'
  ]);
}

// Log an activity. Silently swallows errors so logging never breaks the
// underlying handler. `user` may be empty (anonymous) — still logged.
function _logActivity(user, action, entityType, entityId, summary, amount) {
  try {
    var sheet = _dailyActivitySheet();
    var now = new Date();
    sheet.appendRow([
      now.toISOString(),
      _todayManilaISO(),
      String(user || '').trim(),
      String(action || ''),
      String(entityType || ''),
      String(entityId || ''),
      String(summary || ''),
      Number(amount || 0)
    ]);
  } catch (err) {
    try { Logger.log('_logActivity failed: ' + err.message); } catch (_) {}
  }
}

// Resolve the acting user's name from request params, falling back to other
// known user fields used by various handlers.
function _resolveActor(params) {
  // A325 — last, the signed-in caller: pages that call this script directly send no actor, so the
  // "By" columns came out blank (campaigns, bank movements, paid payables)
  var me = (_SESSION && !_SESSION.backend) ? String(_SESSION.fullName || _SESSION.username || '') : '';
  if (!params) return me.trim();
  return String(
    params.actorName || params.createdBy || params.paidBy || params.userName ||
    params.creatorName || params.user || me
  ).trim();
}

function handleGetAccountingDailyAutofill(params) {
  try {
    var userName = String(params.userName || params.actorName || '').trim();
    var dateISO  = String(params.date || _todayManilaISO());
    var userLC   = userName.toLowerCase();
    var out = {
      date: dateISO,
      orders: [], expenses: [], collections: [], paymentRequests: [], salesOrders: [],
      profitReports: [], inventory: [], mro: [], mi: [], arAging: []
    };

    // Primary source: Daily Activity log (per-user, per-date). Each entity type
    // gets its own bucket so the frontend can render sections.
    try {
      var actSheet = _dailyActivitySheet();
      var act = actSheet.getDataRange().getValues();
      for (var a = 1; a < act.length; a++) {
        var rDate  = String(act[a][1] || '');
        var rUser  = String(act[a][2] || '').trim().toLowerCase();
        var rAct   = String(act[a][3] || '');
        var rType  = String(act[a][4] || '');
        var rId    = String(act[a][5] || '');
        var rSum   = String(act[a][6] || '');
        var rAmt   = parseFloat(act[a][7]) || 0;
        if (!_rowDateMatches(act[a][1], dateISO)) continue;   // A325 — a Date cell never equalled the ISO string
        if (userLC && rUser !== userLC) continue;
        var entry = { action: rAct, id: rId, summary: rSum, amount: rAmt };
        switch (rType) {
          case 'order':          out.orders.push(entry); break;
          case 'expense':        out.expenses.push(entry); break;
          case 'collection':     out.collections.push(entry); break;
          case 'sales_order':    out.salesOrders.push(entry); break;
          case 'profit_report':  out.profitReports.push(entry); break;
          case 'inventory':      out.inventory.push(entry); break;
          case 'mro':            out.mro.push(entry); break;
          case 'mi':             out.mi.push(entry); break;
          case 'ar_aging':       out.arAging.push(entry); break;
          case 'payment_request':out.paymentRequests.push(entry); break;
        }
      }
    } catch(e) {}

    // Payment Requests are not (yet) emitted to the activity log; fall back to
    // direct sheet filtering by requestedBy / paidBy so accounting still sees
    // PR work they did today.
    if (out.paymentRequests.length === 0) {
      try {
        var pr = _paymentRequestsSheet().getDataRange().getValues();
        for (var m = 1; m < pr.length; m++) {
          if (!pr[m][1]) continue;
          var paidAt = pr[m][25];
          var submitted = pr[m][18];
          var submittedToday = _rowDateMatches(submitted, dateISO);
          var paidToday = _rowDateMatches(paidAt, dateISO);
          if (!submittedToday && !paidToday) continue;
          if (userLC) {
            var requestedBy = String(pr[m][2] || '').trim().toLowerCase();
            var paidBy      = String(pr[m][26] || '').trim().toLowerCase();
            var mine = (submittedToday && requestedBy === userLC) ||
                       (paidToday && paidBy === userLC);
            if (!mine) continue;
          }
          out.paymentRequests.push({
            action: paidToday ? 'marked_paid' : 'submitted',
            id: String(pr[m][1]||''),
            summary: 'PR ' + String(pr[m][1]||'') + ' — ' + String(pr[m][6]||''),
            amount: parseFloat(pr[m][14])||0
          });
        }
      } catch(e) {}
    }

    return { success: true, data: out };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ─── getHrDailyAutofill ──────────────────────────────────────
function handleGetHrDailyAutofill(params) {
  try {
    var userName = String(params.userName || '').trim();
    var dateISO  = String(params.date || _todayManilaISO());
    var userLC   = userName.toLowerCase();
    var out = { date: dateISO, recruitment: [], hrTasks: [], onboarding: [],
      memos: [], campaigns: [], content: [] };

    // Recruitment Pipeline (col 3:dateApplied, 4:assignedHR, 7:updatedAt)
    try {
      var rec = _recruitmentSheet().getDataRange().getValues();
      for (var i = 1; i < rec.length; i++) {
        if (!rec[i][0]) continue;
        var hit = _rowDateMatches(rec[i][3], dateISO) || _rowDateMatches(rec[i][7], dateISO) || _rowDateMatches(rec[i][6], dateISO);
        if (!hit) continue;
        // A186 — match on who DID the work as well as who the candidate is assigned to. Keying on
        // 'Assigned HR' alone (a free-text box with no default and no validation) meant a blank or
        // misspelt name hid the row from everyone forever, and 'Next' — the most common update —
        // never sets it at all. This mirrors HR Tasks below, which has always had the fallback.
        if (userLC && String(rec[i][4]||'').trim().toLowerCase() !== userLC &&
            String(rec[i][8]||'').trim().toLowerCase() !== userLC) continue;
        out.recruitment.push({ name: String(rec[i][0]||''), position: String(rec[i][1]||''),
          stage: String(rec[i][2]||''), notes: String(rec[i][5]||'') });
      }
    } catch(e) {}

    // HR Tasks (col 2:assignedTo, 4:dueDate, 6:completedDate, 7:createdAt, 8:createdBy)
    try {
      var tk = _hrTasksSheet().getDataRange().getValues();
      for (var j = 1; j < tk.length; j++) {
        if (!tk[j][0]) continue;
        var hit2 = _rowDateMatches(tk[j][4], dateISO) || _rowDateMatches(tk[j][6], dateISO) || _rowDateMatches(tk[j][7], dateISO);
        if (!hit2) continue;
        if (userLC && String(tk[j][2]||'').trim().toLowerCase() !== userLC &&
            String(tk[j][8]||'').trim().toLowerCase() !== userLC) continue;
        out.hrTasks.push({ title: String(tk[j][0]||''), type: String(tk[j][1]||''),
          status: String(tk[j][3]||''), notes: String(tk[j][5]||'') });
      }
    } catch(e) {}

    // Employees onboarding (col 8:updatedAt)
    try {
      var em = _employeesSheet().getDataRange().getValues();
      for (var k = 1; k < em.length; k++) {
        if (!em[k][0]) continue;
        if (!_rowDateMatches(em[k][8], dateISO) && !_rowDateMatches(em[k][3], dateISO)) continue;
        out.onboarding.push({ name: String(em[k][0]||''), position: String(em[k][1]||''),
          status: String(em[k][4]||''), notes: String(em[k][6]||'') });
      }
    } catch(e) {}

    // Memos (col 4:createdBy, 7:createdAt)
    try {
      var mm = _memosSheet().getDataRange().getValues();
      for (var m = 1; m < mm.length; m++) {
        if (!mm[m][0]) continue;
        if (!_rowDateMatches(mm[m][7], dateISO)) continue;
        if (userLC && String(mm[m][4]||'').trim().toLowerCase() !== userLC) continue;
        out.memos.push({ title: String(mm[m][0]||''), type: String(mm[m][2]||''),
          target: String(mm[m][5]||''), priority: String(mm[m][3]||'') });
      }
    } catch(e) {}

    // Marketing Campaigns (col 9:createdBy, 10:createdAt, 11:updatedAt)
    try {
      var cp = _campaignsSheet().getDataRange().getValues();
      for (var n = 1; n < cp.length; n++) {
        if (!cp[n][0]) continue;
        var hit3 = _rowDateMatches(cp[n][10], dateISO) || _rowDateMatches(cp[n][11], dateISO) || _rowDateMatches(cp[n][2], dateISO);
        if (!hit3) continue;
        if (userLC && String(cp[n][9]||'').trim().toLowerCase() !== userLC) continue;
        out.campaigns.push({ name: String(cp[n][0]||''), channel: String(cp[n][1]||''),
          status: String(cp[n][7]||''), notes: String(cp[n][8]||'') });
      }
    } catch(e) {}

    // Content Calendar (col 7:createdBy, 8:createdAt, 3:scheduledDate)
    try {
      var cc = _contentCalendarSheet().getDataRange().getValues();
      for (var p = 1; p < cc.length; p++) {
        if (!cc[p][0]) continue;
        var hit4 = _rowDateMatches(cc[p][8], dateISO) || _rowDateMatches(cc[p][3], dateISO);
        if (!hit4) continue;
        if (userLC && String(cc[p][7]||'').trim().toLowerCase() !== userLC) continue;
        out.content.push({ title: String(cc[p][0]||''), platform: String(cc[p][2]||''),
          status: String(cc[p][4]||''), notes: String(cc[p][6]||'') });
      }
    } catch(e) {}

    return { success: true, data: out };
  } catch (err) {
    return { success: false, message: err.message };
  }
}
