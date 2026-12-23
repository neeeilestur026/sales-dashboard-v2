/* ═══════════════════════════════════════════════
   auth.js — Login, logout, session management
   ═══════════════════════════════════════════════ */

const SESSION_KEY = 'session';

/**
 * Get current session from localStorage
 * @returns {Object|null} Parsed session object or null
 */
function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.name || !session.role) return null;

    // Check session expiry (10 hours since A435: one sign-in covers 8:00 to 5:00 and the time out; Code.gs matches)
    if (session.loginTime) {
      const elapsed = Date.now() - session.loginTime;
      const TEN_HOURS = 10 * 60 * 60 * 1000;
      if (elapsed > TEN_HOURS) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
    }

    return session;
  } catch {
    return null;
  }
}

/**
 * Save session data to localStorage
 * @param {Object} data - Agent/manager session data from login
 */
function saveSession(data) {
  data.loginTime = Date.now();
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
}

/**
 * Require authentication — redirect to login if no session
 * Call on every protected page load.
 */
function requireAuth() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  return session;
}

/* A316 — the warehouse scanner. One list per permission, mirrored by FlowAPI.gs (_SCAN_COUNT_ROLES /
   _SCAN_POST_ROLES), which is what actually enforces it; tests/flow/scan-contract.js keeps them equal.
   A future 'warehouse' login counts and dispatches; accounting, admin and the director also post. */
const FLOW_SCAN_ROLES = ['accounting', 'admin', 'director', 'warehouse'];
const FLOW_SCAN_POST_ROLES = ['accounting', 'admin', 'director'];
/* A323 — Collect (collect.html), the director's phone. Mirrors FlowAPI.gs _FIELD_COLLECT_ROLES, which
   is what enforces it; tests/flow/collect-contract.js keeps them equal. */
const FLOW_COLLECT_ROLES = ['director'];
/* The phone pages a sign-in may return to, each with the roles that may land there (A323: per page;
   it was one list tied to the scanner's roles). */
const _NEXT_PAGE_ROLES = { 'scan.html': FLOW_SCAN_ROLES, 'labels.html': FLOW_SCAN_ROLES, 'collect.html': FLOW_COLLECT_ROLES };
const _NEXT_PAGES = Object.keys(_NEXT_PAGE_ROLES);
function _requirePhonePage(roles) {
  const session = getSession();
  if (!session) {
    try { sessionStorage.setItem('hx_next', (location.pathname.split('/').pop() || '') + (location.search || '')); } catch (e) {}
    window.location.href = 'index.html';
    return null;
  }
  if (roles.indexOf(String(session.role || '').toLowerCase()) === -1) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}
function requireScanAccess() { return _requirePhonePage(FLOW_SCAN_ROLES); }
function requireCollectAccess() { return _requirePhonePage(FLOW_COLLECT_ROLES); }   // A323
/** Where to go after signing in: back to the phone page that sent you here, else your home. */
function flowAfterLogin(role) {
  let next = '';
  try { next = sessionStorage.getItem('hx_next') || ''; sessionStorage.removeItem('hx_next'); } catch (e) {}
  const page = next.split('?')[0];
  const roles = Object.prototype.hasOwnProperty.call(_NEXT_PAGE_ROLES, page) ? _NEXT_PAGE_ROLES[page] : null;
  if (roles && roles.indexOf(String(role || '').toLowerCase()) !== -1 &&
      /^[a-z-]+\.html(\?[A-Za-z0-9=&%:._,-]*)?$/.test(next)) return next;
  return _homeForRole(role);
}

function _homeForRole(role) {
  if (role === 'admin') return 'admin.html';
  if (role === 'accounting') return 'accounting-home.html';
  if (role === 'management') return 'management-home.html';
  if (role === 'director') return 'director-home.html';
  if (role === 'hr') return 'hr-home.html';
  if (role === 'marketing') return 'marketing-home.html';
  if (role === 'leadgen') return 'leadgen-home.html';      // A277 — see requireLeadgenAccess
  if (role === 'warehouse') return 'scan.html';            // A316 — the scanner is the warehouse's home
  return 'dashboard.html';
}

/**
 * Require admin role — redirect others to their home page
 */
function requireAdmin() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'admin') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require sales role — redirect others to their home page
 */
function requireSales() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'sales') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require accounting role — redirect others to their home page
 */
function requireAccounting() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'accounting') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require accounting or admin role — shared pages
 */
function requireAccountingOrAdmin() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'admin' && session.role !== 'accounting') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * A231 — the operational Process Flow pages: Expenses, Suppliers, Clients, Shipments, Invoices,
 * Collections, Receiving, Sales Orders, plus the three read-only views (Overview, Accounting,
 * General Ledger).
 *
 * Admin and accounting get what they always had. Management is admitted as a VIEWER: they run the
 * company and could not see where its money went without opening the accounting login, which is a
 * worse answer than a read-only page.
 *
 * This is a NEW guard rather than a widening of requireAccountingOrAdmin, which stays exactly as it
 * was. Widening that one would have moved every page still using it at the same time, including any
 * added later by someone who never read this comment; a separate guard can only affect the pages
 * that opt into it by name.
 *
 * ADMITTING IS NOT AUTHORISING. The read-only half is enforced by flowSetViewerOnly() in
 * flow-api.js, which each admitted page calls for management — not by this function and not by the
 * hidden buttons. Most writes on these pages are unsecured server-side, so a page that forgets that
 * call hands management a live write. The precedent is flow-inventory.js:12, where the guard admits
 * and the page decides.
 *
 * A443 — the director too (Neil, 23 Dec 2026): these pages open for him view only, exactly as they do for management.
 */
function requireFlowOperations() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['admin', 'accounting', 'management', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/** True when this session may only look. Kept beside the guard so the two are read together. */
function isFlowViewerRole(session) {
  return !!session && (session.role === 'management' || session.role === 'director');   // A443
}

/* ── A280 · WHO SEES EVERYONE'S RECORDS, AND WHO SEES ONLY THEIR OWN ─────────────────────────
 *
 * ONE answer, stated once, for quotations, purchase requests, the board, the tracker, the client
 * tracker and the quote configurator. Every one of those files used to carry its own copy spelled
 * `role !== 'sales'`, and three of them already carried a comment warning that the copies would
 * eventually disagree and the most permissive one would quietly become the policy.
 *
 * IT IS THE SPELLING THAT WAS DANGEROUS, NOT THE DUPLICATION. `!== 'sales'` has a default: a role
 * nobody considered is treated as OVERSIGHT and handed every rep's book. Adding 'leadgen' to the
 * two guards below would have done exactly that — silently, with no error anywhere, on six pages.
 *
 * So the list here is the OVERSIGHT list, enumerated POSITIVELY, and own-scope is its negation.
 * The default is now the safe one: an unrecognised role sees only records carrying its own name,
 * which is at worst an empty page and never somebody else's prices. Widening oversight has to be a
 * deliberate edit to THIS array; it can no longer happen by omission.
 *
 * FLOW_OWN_SCOPE_ROLES is documentation, not the decision — nothing branches on it. It names the
 * roles we EXPECT on the other side so tests/flow/role-scope.js can assert the two lists are
 * disjoint and together cover every role _homeForRole knows.
 *
 * ADVISORY CLIENT SCOPE, NOT A SECURITY BOUNDARY. getQuotations and getPricingRequests are not in
 * _SECURED, so the server takes the browser's word for the name it filters on. That is the same
 * limitation the quotation list has always had (quotation-board.js says so too) and the fix belongs
 * in the backend, not in a seventh copy of the test out here.
 */
const FLOW_OVERSIGHT_ROLES = ['admin', 'accounting', 'management', 'director'];
const FLOW_OWN_SCOPE_ROLES = ['sales', 'leadgen', 'warehouse'];

/** Accepts a role string OR a session object — half the call sites have one, half the other. */
function _flowRoleOf(x) {
  const r = (x && typeof x === 'object') ? x.role : x;
  return String(r == null ? '' : r).trim().toLowerCase();
}
/** True when this person may see every rep's records. */
function flowIsOversightRole(x) { return FLOW_OVERSIGHT_ROLES.indexOf(_flowRoleOf(x)) !== -1; }
/** True when this person owns their records and sees only their own — sales, lead-gen, and by
 *  design any role we have not classified yet. */
function flowOwnsRecordsOnly(x) { return !flowIsOversightRole(x); }

/**
 * Require quotation access — sales and lead-gen (own only) plus all oversight roles
 * (admin, accounting, management, director) who see/edit every rep's quotations.
 */
function requireQuotationAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!FLOW_OVERSIGHT_ROLES.concat(FLOW_OWN_SCOPE_ROLES).includes(_flowRoleOf(session))) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require access to the Pricing/Purchase Request flow — sales and lead-gen (own only) plus all
 * oversight roles (admin, accounting, management, director).
 *
 * A280 — this guard also fronts purchase-request-tracker.html. Widening it was not enough on its
 * own: the pages behind it decided capability with `role !== 'sales'`, so see flowIsOversightRole.
 */
function requirePricingFlowAccess() { return requireQuotationAccess(); }   // A302: the two guards were identical

/**
 * Require Product Finder access — sales and admin are the people who take the customer call and
 * can start a Purchase Request; director keeps access for oversight. Management/accounting are
 * deliberately OUT: they have no navbar link to it and cannot use the Purchase Request form the
 * finder hands off to, so admitting them would only strand them on a dead-end page.
 */
/** A338 — the website requests inbox: the admin and the director answer what comes in from hiescorp.com. */
/** A422 — daily time records (hr-dtr.html): HR enters them, the director edits, admin and management read. */
function requireDtrAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['hr', 'director', 'admin', 'management'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/** A440 — salary notices (salary-notices.html): the director makes them, HR signs them. Nobody else reads the list. */
function requireSalaryNoticeAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['hr', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

function requireWebRequestsAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['admin', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/** A358 — the Client Book: the director (every client) and the sales reps (their own; the server scopes the rows). */
/* A363 — the new daily report (my-daily-report.html): each person's own, for the roles that have one. The director has
   none of his own; he reads everyone's on team-daily-reports.html (A366; A392 took the copies off his dashboard). */
function requireNewDailyReportAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['sales', 'accounting', 'leadgen', 'admin'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A366 — every person's new daily report, read only (team-daily-reports.html): management and the director; A397 HR too. */
function requireTeamReportsAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['management', 'director', 'hr'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

function requireClientBookAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['sales', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A382 — Quotation status: each rep's own quotations, and every rep's for those who oversee them (admin, management,
   the director). Accounting and lead gen go home: they set no quotation's result. */
function requireQuotationStatusAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['sales', 'admin', 'management', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A374 — the supplier list (supplier-list.html): admin keeps it, the director too. FlowSettings supplierBookRoles widens
   who the server lets in; the page follows the default. */
function requireSupplierListAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['admin', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A390 — the bulletin board (bulletin.html): everyone reads it; the server decides who may post (FlowSettings bulletinWriteRoles). */
const FLOW_BULLETIN_ROLES = ['sales', 'admin', 'accounting', 'management', 'director', 'hr', 'marketing', 'leadgen', 'warehouse'];
function requireBulletinAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_BULLETIN_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}
/* A434 — the calendar (calendar.html): visits, online presentations and shutdowns, for sales, admin, HR, management and
   the director (FlowSettings calendarRoles). It took over the A391 shutdown calendar, whose page now forwards to it. */
const FLOW_CALENDAR_ROLES = ['sales', 'admin', 'hr', 'management', 'director'];
function requireCalendarAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_CALENDAR_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}
/* A391 — the shutdown calendar (shutdown-calendar.html): sales, the director and management (FlowSettings shutdownRoles).
   A434: the page forwards to calendar.html; the guard stays for anything that still asks it. */
const FLOW_SHUTDOWN_ROLES = ['sales', 'director', 'management'];
function requireShutdownAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_SHUTDOWN_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/* A396 — the client information hub (client-hub.html): management, admin, the director and HR read every client's details
   and keep the accreditation dates and files (FlowSettings clientHubRoles / clientHubEditRoles); the server decides who sees
   the Collection details (management, admin, the director), not this list. */
const FLOW_CLIENT_HUB_ROLES = ['management', 'admin', 'director', 'hr'];
function requireClientHubAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_CLIENT_HUB_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/* A438 — clients for today (clients-today.html): a rep's own list; HR, admin, management and the director read every rep's
   (FlowSettings clientsTodayRoles). It took the place of the A393 follow-up guide, whose page forwards to it. */
const FLOW_CLIENTS_TODAY_ROLES = ['sales', 'hr', 'admin', 'management', 'director'];
function requireClientsTodayAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_CLIENTS_TODAY_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/* A403 — the Sales plan (sales-plan.html): a rep's own plan; the director and management read any rep's and set the targets
   (FlowSettings salesPlanRoles / salesPlanTargetRoles). */
const FLOW_SALES_PLAN_ROLES = ['sales', 'director', 'management'];
function requireSalesPlanAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!FLOW_SALES_PLAN_ROLES.includes(session.role)) { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/* A387 — the Item Book (item-book.html): every role that works with items. Mirrors FlowAPI.gs FlowSettings itemBookRoles'
   default; the server decides, from its own list, who may read (getItemBook) and who may change a card (saveItemDetails). */
const FLOW_ITEM_BOOK_ROLES = ['sales', 'admin', 'accounting', 'management', 'director', 'warehouse'];
function requireItemBookAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!FLOW_ITEM_BOOK_ROLES.includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A384 — collection details (collection-details.html): accounting and admin keep them, the director reads them. Mirrors
   FlowAPI.gs _CD_VIEW (who reads) — the server decides who may change them (_CD_EDIT: accounting and admin). */
const FLOW_COLLECTION_DETAILS_ROLES = ['accounting', 'admin', 'director'];
function requireCollectionDetailsAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!FLOW_COLLECTION_DETAILS_ROLES.includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/* A369 — client visits, the new itinerary (client-visits.html): a rep plans their own, the director approves, accounting
   sees the approved visits by day, management reads. */
function requireClientVisitsAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['sales', 'director', 'accounting', 'management'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

function requireProductFinderAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['sales', 'admin', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require inventory access — sales can add/edit (delete is hidden for sales in the UI);
 * admin & accounting retain full access including delete.
 */
function requireInventoryAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['admin', 'accounting', 'sales', 'management', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;   // management/director are read-only viewers (handled in flow-inventory.js)
}

/**
 * Require management role — redirect others to their home page
 */
function requireManagement() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'management') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require an oversight role (admin, accounting, management, director) — used by the
 * all-users daily-reports view and the accounting summary. Sales is redirected home.
 */
function requireOversight() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['admin', 'accounting', 'management', 'director'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require access to the team performance view (HR, management, director, admin).
 * Deliberately NOT requireOversight: that guard also gates the accounting summary and the balance
 * sheet, so widening it would hand HR the company's P&L. HR sees people performance, not financials
 * (the page passes hideAmounts for the hr role).
 */
function requirePerformanceAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['hr', 'management', 'director', 'admin'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require marketing-dashboard access — the marketing user (full edit) plus
 * director / management / admin (read-only oversight). Others go to their home.
 */
function requireMarketingAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!['marketing', 'director', 'management', 'admin'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/** Require the marketing role exactly (own daily report). Oversight roles use all-daily-reports. */
function requireMarketing() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (session.role !== 'marketing') { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/* A277 — the lead-generation dashboard: the leadgen user (full edit) plus director / management /
   admin (read-only oversight). Modelled on the marketing pair above, with one difference that
   matters: a role missing from _homeForRole is not "denied", it is bounced between dashboard.html's
   requireSales() and _homeForRole() forever — so 'leadgen' went into _homeForRole BEFORE this page
   existed, and any new role must do the same. */
function requireLeadgenAccess() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (!['leadgen', 'director', 'management', 'admin'].includes(session.role)) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/** Require the leadgen role exactly (own daily report). Oversight roles use all-daily-reports. */
function requireLeadgen() {
  const session = getSession();
  if (!session) { window.location.href = 'index.html'; return null; }
  if (session.role !== 'leadgen') { window.location.href = _homeForRole(session.role); return null; }
  return session;
}

/**
 * Require director role — redirect others to their home page
 */
function requireDirector() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'director') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require admin or management role — shared approval pages
 */
function requireAdminOrManagement() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'admin' && session.role !== 'management') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * A191 — pages that expose COST figures: buy price, landed cost, COGS, commission % and margin %.
 *
 * Deliberately excludes admin. Admin sources supplier prices and approves quotations on commercial
 * terms, but must only ever see the FINAL price — never the margin the company makes on it. Sales is
 * excluded for the same reason, one level further out.
 *
 * Named for the thing it protects rather than the roles it lists, so the next page that renders a
 * margin has an obvious guard to reach for instead of inventing another role tuple.
 */
function requirePricingCostAccess() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (['accounting', 'management', 'director'].indexOf(session.role) < 0) {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require HR role
 */
function requireHR() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'hr') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Require HR or admin role
 */
function requireHROrAdmin() {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (session.role !== 'hr' && session.role !== 'admin' && session.role !== 'management') {
    window.location.href = _homeForRole(session.role);
    return null;
  }
  return session;
}

/**
 * Logout — clear session and redirect to login
 */
function logout() {
  // Invalidate server-side session (fire-and-forget)
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.token) {
        try { fetch('/api/session/logout', { method: 'POST', headers: { 'X-Session-Token': s.token }, keepalive: true }).catch(() => {}); } catch (e) {}
        apiLogout(s.token);
      }
    }
  } catch {}
  if (typeof hxClearCaches === 'function') hxClearCaches();   // A304: the next sign-in on this tab starts clean
  localStorage.removeItem(SESSION_KEY);
  window.location.href = 'index.html';
}

/**
 * Build the navigation bar HTML and inject it
 * @param {string} activePage - Current page identifier
 */
/* A209 — a menu entry for something that is visible but not open yet. Kept visible rather than
   hidden so people can see the feature is being built; the page behind it explains what it will do
   and does nothing else. flow-api.js owns the flag, and defends against load order.
   A211 — asked per role: the tag disappears for the roles the feature is actually open to, and the
   three navbars below each pass their own session's role rather than sharing one global answer. */
function _soon(role) {
  return (typeof flowCommissionsLiveFor === 'function' && !flowCommissionsLiveFor(role)
    && typeof flowSoonTag === 'function') ? flowSoonTag() : '';
}

function renderNavbar(activePage) {
  const session = getSession();
  if (!session) return;

  const initials = session.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  const brandText = session.role === 'admin' ? 'Admin Dashboard' : session.role === 'accounting' ? 'Accounting Dashboard' : session.role === 'management' ? 'Management Dashboard' : session.role === 'director' ? 'Director Dashboard' : session.role === 'hr' ? 'HR-Marketing Dashboard' : session.role === 'marketing' ? 'Marketing Dashboard' : session.role === 'leadgen' ? 'Lead Generation' : session.role === 'warehouse' ? 'Warehouse' : 'Sales Dashboard';

  let navLinks = '';
  if (session.role === 'admin') {
    const salesPages = ['admin-clients', 'admin-targets', 'admin-daily-report', 'my-daily-report'];   // A272; A363 the new daily report
    const sysPages = ['admin-users', 'admin-login-log', 'change-password'];
    const salesActive = salesPages.includes(activePage);
    const sysActive = sysPages.includes(activePage);

    navLinks = `
      <a href="admin.html" class="${activePage === 'admin-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <a href="calendar.html" class="${activePage === 'calendar' ? 'active' : ''}">   <!-- A434 — the calendar -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Calendar
      </a>
      <a href="clients-today.html" class="${activePage === 'clients-today' ? 'active' : ''}">   <!-- A438 — clients for today -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        Clients for Today
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${salesActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          Sales
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <!-- A272 — admin-team.html (Team Analytics) and admin-reports.html (Daily Reports) removed
               from the nav. Team Performance and All Daily Reports under Process Flow cover both. -->
          <a href="admin-daily-report.html" class="${activePage === 'admin-daily-report' ? 'active' : ''}">Admin Daily Report</a>
          <a href="my-daily-report.html" class="${activePage === 'my-daily-report' ? 'active' : ''}">New Daily Report</a>
          <a href="admin-targets.html" class="${activePage === 'admin-targets' ? 'active' : ''}">Sales Targets</a>
        </div>
      </div>
      <a href="payment-requests.html" class="${activePage === 'payment-requests' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>
        Payment Requests
      </a>
      <!-- A272 — accounting.html archived: off the nav, file kept. Process Flow → Accounting
           (flow-accounting.html) is the live one. -->
      <a href="marketing-home.html" class="${activePage === 'marketing-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        Marketing
      </a>
      <a href="leadgen-home.html" class="${activePage === 'leadgen-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
        Lead Gen
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${((activePage || '').indexOf('flow') === 0 || activePage === 'product-finder' || activePage === 'website-requests' || activePage === 'supplier-list' || activePage === 'quotation-status' || activePage === 'collection-details' || activePage === 'bulletin' || activePage === 'client-hub') ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>
          Process Flow
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu mega from-right">
          <div class="dd-group">
            <div class="dd-title">Start here</div>
            <a href="flow-home.html" class="${activePage === 'flow-home' ? 'active' : ''}">Overview</a>
            <a href="product-finder.html" class="${activePage === 'product-finder' ? 'active' : ''}">Product Finder</a>
            <a href="flow-guide.html" class="${activePage === 'flow-guide' ? 'active' : ''}">Process Guide</a>
            <a href="flow-lifecycle.html" class="${activePage === 'flow-lifecycle' ? 'active' : ''}">SO Lifecycle Tracker</a>
          </div>
          <div class="dd-group">
            <div class="dd-title">Quote & sell</div>
            <a href="website-requests.html" class="${activePage === 'website-requests' ? 'active' : ''}">Website Requests</a>
            <a href="flow-pricing-request.html" class="${activePage === 'flow-pricing-request' ? 'active' : ''}">Purchase Requests</a>
            <a href="purchase-request-tracker.html" class="${activePage === 'purchase-request-tracker' ? 'active' : ''}">PR Tracker</a>
            <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">Quotations</a>
            <a href="quotation-board.html" class="${activePage === 'quotation-board' ? 'active' : ''}">Quotation Board</a>
            <a href="quotation-status.html" class="${activePage === 'quotation-status' ? 'active' : ''}">Quotation Status</a>   <!-- A382 -->
            <a href="admin-import-quotation.html" class="${activePage === 'admin-import-quotation' ? 'active' : ''}">Import Quotation</a>
            <a href="flow-sales-orders.html" class="${activePage === 'flow-sales-orders' ? 'active' : ''}">Sales Orders</a>
            <a href="flow-clients.html" class="${activePage === 'flow-clients' ? 'active' : ''}">Clients</a>
            <a href="client-hub.html" class="${activePage === 'client-hub' ? 'active' : ''}">Client Hub</a>   <!-- A396 -->
            <a href="client-tracker.html" class="${activePage === 'client-tracker' ? 'active' : ''}">Client Tracker</a>
          </div>
          <div class="dd-group">
            <div class="dd-title">Buy & pay</div>
            <a href="supplier-list.html" class="${activePage === 'supplier-list' ? 'active' : ''}">Supplier List</a>   <!-- A374 -->
            <a href="flow-purchase-orders.html" class="${activePage === 'flow-purchase-orders' ? 'active' : ''}">Purchase Orders</a>
            <a href="flow-payment-requests.html" class="${activePage === 'flow-payment-requests' ? 'active' : ''}">Payment Requests</a>
            <a href="flow-ap-aging.html" class="${activePage === 'flow-ap-aging' ? 'active' : ''}">AP Aging</a>
            <a href="ap-aging-monthly.html" class="${activePage === 'ap-aging-monthly' ? 'active' : ''}">Monthly AP Aging</a>
            <a href="flow-payments.html" class="${activePage === 'flow-payments' ? 'active' : ''}">Payment Register</a>
            <a href="flow-other-payables.html" class="${activePage === 'flow-other-payables' ? 'active' : ''}">Other Payables</a>
            <a href="flow-suppliers.html" class="${activePage === 'flow-suppliers' ? 'active' : ''}">Suppliers</a>
          </div>
          <div class="dd-group">
            <div class="dd-title">Receive & ship</div>
            <a href="flow-receiving.html" class="${activePage === 'flow-receiving' ? 'active' : ''}">Materials Receiving</a>
            <a href="scan.html" class="${activePage === 'scan' ? 'active' : ''}">Scanner</a>
            <a href="flow-inventory.html" class="${activePage === 'flow-inventory' ? 'active' : ''}">Inventory</a>
            <a href="item-book.html" class="${activePage === 'item-book' ? 'active' : ''}">Items</a>   <!-- A387 — the Item Book -->
            <a href="flow-shipments.html" class="${activePage === 'flow-shipments' ? 'active' : ''}">Shipments</a>
          </div>
          <div class="dd-group">
            <div class="dd-title">Bill & collect</div>
            <a href="flow-invoices.html" class="${activePage === 'flow-invoices' ? 'active' : ''}">Invoices</a>
            <a href="flow-ar-aging.html" class="${activePage === 'flow-ar-aging' ? 'active' : ''}">AR Aging</a>
            <a href="month-check.html" class="${activePage === 'flow-month-check' ? 'active' : ''}">Month check</a>   <!-- A331 -->
            <a href="flow-collections.html" class="${activePage === 'flow-collections' ? 'active' : ''}">Collections</a>
            <a href="collection-details.html" class="${activePage === 'collection-details' ? 'active' : ''}">Collection details</a>   <!-- A384 -->
          </div>
          <div class="dd-group">
            <div class="dd-title">Books</div>
            <a href="flow-accounting.html" class="${activePage === 'flow-accounting' ? 'active' : ''}">Accounting</a>
            <a href="flow-expenses.html" class="${activePage === 'flow-expenses' ? 'active' : ''}">Expenses</a>
            <a href="flow-ledger.html" class="${activePage === 'flow-ledger' ? 'active' : ''}">General Ledger</a>
            <a href="payroll-books.html" class="${activePage === 'payroll-books' ? 'active' : ''}">Payroll in the Books</a>
            <a href="accounting-summary.html" class="${activePage === 'accounting-summary' ? 'active' : ''}">Accounting Summary</a>
            <a href="balance-sheet.html" class="${activePage === 'balance-sheet' ? 'active' : ''}">Balance Sheet</a>
          </div>
          <div class="dd-group">
            <div class="dd-title">Team</div>
            <a href="all-daily-reports.html" class="${activePage === 'all-daily-reports' ? 'active' : ''}">All Daily Reports</a>
            <a href="team-performance.html" class="${activePage === 'team-performance' ? 'active' : ''}">Team Performance</a>
            <a href="bulletin.html" class="${activePage === 'bulletin' ? 'active' : ''}">Bulletin Board</a>   <!-- A390 -->
          </div>
        </div>
      </div>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave Request
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${sysActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.05 1.39 1.14H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09c-.62.09-1.13.54-1.39 1.14z"/></svg>
          System
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Email Setup</a>
          <a href="admin-users.html" class="${activePage === 'admin-users' ? 'active' : ''}">User Management</a>
          <a href="admin-login-log.html" class="${activePage === 'admin-login-log' ? 'active' : ''}">Login Log</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'accounting') {
    const flowActive = (activePage || '').indexOf('flow') === 0 || activePage === 'management-sales-orders' || activePage === 'client-visits' || activePage === 'collection-details';   // A369, A384
    const reportsActive = ['accounting-daily-report', 'my-daily-report', 'payment-requests', 'financial-reports'].includes(activePage);
    const acctMenuActive = ['email-setup', 'change-password'].includes(activePage);
    navLinks = `
      <a href="accounting-home.html" class="${activePage === 'accounting-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${flowActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>
          Process Flow
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-lifecycle.html" class="${activePage === 'flow-lifecycle' ? 'active' : ''}">SO Lifecycle Tracker</a>
          <a href="flow-accounting.html" class="${activePage === 'flow-accounting' ? 'active' : ''}">Accounting</a>
          <a href="flow-inventory.html" class="${activePage === 'flow-inventory' ? 'active' : ''}">Inventory</a>
          <a href="item-book.html" class="${activePage === 'item-book' ? 'active' : ''}">Items</a>   <!-- A387 — the Item Book -->
          <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">Quotations</a>
          <a href="quotation-board.html" class="${activePage === 'quotation-board' ? 'active' : ''}">Quotation Board</a>
          <a href="client-tracker.html" class="${activePage === 'client-tracker' ? 'active' : ''}">Client Tracker</a>
          <a href="flow-sales-orders.html" class="${activePage === 'flow-sales-orders' ? 'active' : ''}">Sales Orders</a>
          <a href="management-sales-orders.html" class="${activePage === 'management-sales-orders' ? 'active' : ''}">Sales Orders — All</a>
          <a href="flow-purchase-orders.html" class="${activePage === 'flow-purchase-orders' ? 'active' : ''}">Purchase Orders</a>
          <a href="flow-payment-requests.html" class="${activePage === 'flow-payment-requests' ? 'active' : ''}">Payment Requests</a>
          <a href="flow-ap-aging.html" class="${activePage === 'flow-ap-aging' ? 'active' : ''}">AP Aging</a>
          <a href="flow-payments.html" class="${activePage === 'flow-payments' ? 'active' : ''}">Payment Register</a>
          <a href="flow-other-payables.html" class="${activePage === 'flow-other-payables' ? 'active' : ''}">Other Payables</a>
          <a href="flow-travel.html" class="${activePage === 'flow-travel' ? 'active' : ''}">Travel Allowance</a>
          <a href="client-visits.html" class="${activePage === 'client-visits' ? 'active' : ''}">Client Visits</a>   <!-- A369 -->
          <a href="flow-receiving.html" class="${activePage === 'flow-receiving' ? 'active' : ''}">Receiving</a>
          <a href="scan.html" class="${activePage === 'scan' ? 'active' : ''}">Scanner</a>
          <a href="flow-invoices.html" class="${activePage === 'flow-invoices' ? 'active' : ''}">Invoices</a>
          <a href="flow-ar-aging.html" class="${activePage === 'flow-ar-aging' ? 'active' : ''}">AR Aging</a>
          <a href="month-check.html" class="${activePage === 'flow-month-check' ? 'active' : ''}">Month check</a>   <!-- A331 -->
          <a href="flow-collections.html" class="${activePage === 'flow-collections' ? 'active' : ''}">Collections</a>
          <a href="collection-details.html" class="${activePage === 'collection-details' ? 'active' : ''}">Collection details</a>   <!-- A384 -->
          <a href="flow-expenses.html" class="${activePage === 'flow-expenses' ? 'active' : ''}">Expenses</a>
          <a href="flow-suppliers.html" class="${activePage === 'flow-suppliers' ? 'active' : ''}">Suppliers</a>
          <a href="flow-clients.html" class="${activePage === 'flow-clients' ? 'active' : ''}">Clients</a>
          <a href="flow-shipments.html" class="${activePage === 'flow-shipments' ? 'active' : ''}">Shipments</a>
          <a href="flow-ledger.html" class="${activePage === 'flow-ledger' ? 'active' : ''}">General Ledger</a>
          <a href="payroll-books.html" class="${activePage === 'payroll-books' ? 'active' : ''}">Payroll in the Books</a>
          <a href="flow-guide.html" class="${activePage === 'flow-guide' ? 'active' : ''}">Process Guide</a>
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${reportsActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          Reports
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="accounting-daily-report.html" class="${activePage === 'accounting-daily-report' ? 'active' : ''}">My Daily Report</a>
          <a href="my-daily-report.html" class="${activePage === 'my-daily-report' ? 'active' : ''}">New Daily Report</a>
          <a href="all-daily-reports.html" class="${activePage === 'all-daily-reports' ? 'active' : ''}">All Daily Reports</a>
          <a href="accounting-summary.html" class="${activePage === 'accounting-summary' ? 'active' : ''}">Accounting Summary</a>
          <a href="financial-reports.html" class="${activePage === 'financial-reports' ? 'active' : ''}">Financial Reports</a>
          <a href="balance-sheet.html" class="${activePage === 'balance-sheet' ? 'active' : ''}">Balance Sheet</a>
          <a href="ap-aging-monthly.html" class="${activePage === 'ap-aging-monthly' ? 'active' : ''}">Monthly AP Aging</a>
          <a href="payment-requests.html" class="${activePage === 'payment-requests' ? 'active' : ''}">Payment Requests</a>
        </div>
      </div>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave Request
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${acctMenuActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.05 1.39 1.14H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09c-.62.09-1.13.54-1.39 1.14z"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Email Setup</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'management') {
    const mApprPages = ['flow-quotations', 'flow-purchase-orders', 'flow-payment-requests', 'flow-other-payables', 'flow-pricing-request', 'management-leave', 'flow-commissions', 'commission-payout-report', 'management-itinerary', 'client-visits', 'quotation-board', 'client-tracker', 'purchase-request-tracker', 'quotation-status', 'calendar', 'sales-plan', 'clients-today'];   // A207 · A216 · A217 · A226 · A369 · A391 · A393 · A403
    const mFinPages = ['accounting-summary', 'balance-sheet', 'ap-aging-monthly', 'flow-month-check', 'flow-inventory', 'flow-ap-aging', 'flow-ar-aging', 'flow-lifecycle', 'flow-payments'];   // A223 · A271 dropped management-sales-orders
    const mAcctPages = ['leave-request', 'change-password'];
    /* A231 — the operational Process Flow. Only the pages management could NOT already reach: every
       entry here is absent from Approvals and Financials above, so nothing appears in two menus.
       Product Finder and Import Quotation are deliberately out — see requireProductFinderAccess and
       requireAdmin for why. All of these open read-only for management. */
    const mFlowPages = ['flow-home', 'flow-accounting', 'flow-sales-orders', 'flow-receiving',
                        'flow-invoices', 'flow-collections', 'flow-expenses', 'flow-ledger',
                        'flow-suppliers', 'flow-clients', 'flow-shipments', 'flow-travel', 'flow-guide', 'client-hub'];   // A396
    const mApprActive = mApprPages.includes(activePage) ? 'active' : '';
    const mFinActive = mFinPages.includes(activePage) ? 'active' : '';
    const mFlowActive = mFlowPages.includes(activePage) ? 'active' : '';
    const mAcctActive = mAcctPages.includes(activePage) ? 'active' : '';
    navLinks = `
      <a href="management-home.html" class="${activePage === 'management-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${mApprActive}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          Approvals
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">Quotation Approvals</a>
          <a href="quotation-board.html" class="${activePage === 'quotation-board' ? 'active' : ''}">Quotation Board</a>
          <a href="quotation-status.html" class="${activePage === 'quotation-status' ? 'active' : ''}">Quotation Status</a>   <!-- A382 -->
          <a href="client-tracker.html" class="${activePage === 'client-tracker' ? 'active' : ''}">Client Tracker</a>
          <a href="flow-purchase-orders.html" class="${activePage === 'flow-purchase-orders' ? 'active' : ''}">PO Approvals</a>
          <a href="flow-payment-requests.html" class="${activePage === 'flow-payment-requests' ? 'active' : ''}">Payment Requests</a>
          <a href="flow-other-payables.html" class="${activePage === 'flow-other-payables' ? 'active' : ''}">Other Payables</a>
          <a href="flow-pricing-request.html" class="${activePage === 'flow-pricing-request' ? 'active' : ''}">Pricing Requests</a>
          <a href="purchase-request-tracker.html" class="${activePage === 'purchase-request-tracker' ? 'active' : ''}">PR Tracker</a>
          <a href="management-leave.html" class="${activePage === 'management-leave' ? 'active' : ''}">Leave Approvals</a>
          <a href="client-visits.html" class="${activePage === 'client-visits' ? 'active' : ''}">Client Visits</a>   <!-- A369 -->
          <a href="management-itinerary.html" class="${activePage === 'management-itinerary' ? 'active' : ''}">Older Itineraries</a>   <!-- A407 — the weekly itineraries, before client visits -->
          <a href="calendar.html" class="${activePage === 'calendar' ? 'active' : ''}">Calendar</a>   <!-- A434 — the calendar (it took over the A391 shutdown calendar) -->
          <a href="clients-today.html" class="${activePage === 'clients-today' ? 'active' : ''}">Clients for Today</a>   <!-- A438 -->
          <a href="sales-plan.html" class="${activePage === 'sales-plan' ? 'active' : ''}">Sales Plan</a>   <!-- A403 -->
          <a href="commission-payout-report.html" class="${activePage === 'commission-payout-report' ? 'active' : ''}">Sales Commissions${_soon(session.role)}</a>
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${mFinActive}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          Financials
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-lifecycle.html" class="${activePage === 'flow-lifecycle' ? 'active' : ''}">SO Lifecycle Tracker</a>
          <a href="accounting-summary.html" class="${activePage === 'accounting-summary' ? 'active' : ''}">Accounting Summary</a>
          <a href="balance-sheet.html" class="${activePage === 'balance-sheet' ? 'active' : ''}">Balance Sheet</a>
          <a href="ap-aging-monthly.html" class="${activePage === 'ap-aging-monthly' ? 'active' : ''}">Monthly AP Aging</a>
          <a href="flow-ap-aging.html" class="${activePage === 'flow-ap-aging' ? 'active' : ''}">AP Aging</a>
          <a href="flow-payments.html" class="${activePage === 'flow-payments' ? 'active' : ''}">Payment Register</a>
          <a href="flow-ar-aging.html" class="${activePage === 'flow-ar-aging' ? 'active' : ''}">AR Aging</a>
          <a href="month-check.html" class="${activePage === 'flow-month-check' ? 'active' : ''}">Month check</a>   <!-- A331 -->
          <a href="flow-inventory.html" class="${activePage === 'flow-inventory' ? 'active' : ''}">Inventory</a>
          <a href="item-book.html" class="${activePage === 'item-book' ? 'active' : ''}">Items</a>   <!-- A387 — the Item Book -->
          <!-- A271 — management-sales-orders.html removed from management's nav. Sales Orders —
               Operations below is the one page, and it now shows the lines and prices on click. -->
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${mFlowActive}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>
          Process Flow
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-home.html" class="${activePage === 'flow-home' ? 'active' : ''}">Overview</a>
          <a href="flow-accounting.html" class="${activePage === 'flow-accounting' ? 'active' : ''}">Accounting</a>
          <a href="flow-sales-orders.html" class="${activePage === 'flow-sales-orders' ? 'active' : ''}">Sales Orders — Operations</a>
          <a href="flow-receiving.html" class="${activePage === 'flow-receiving' ? 'active' : ''}">Materials Receiving</a>
          <a href="flow-invoices.html" class="${activePage === 'flow-invoices' ? 'active' : ''}">Invoices</a>
          <a href="flow-collections.html" class="${activePage === 'flow-collections' ? 'active' : ''}">Collections</a>
          <a href="flow-expenses.html" class="${activePage === 'flow-expenses' ? 'active' : ''}">Expenses</a>
          <a href="flow-ledger.html" class="${activePage === 'flow-ledger' ? 'active' : ''}">General Ledger</a>
          <a href="payroll-books.html" class="${activePage === 'payroll-books' ? 'active' : ''}">Payroll in the Books</a>
          <a href="flow-suppliers.html" class="${activePage === 'flow-suppliers' ? 'active' : ''}">Suppliers</a>
          <a href="flow-clients.html" class="${activePage === 'flow-clients' ? 'active' : ''}">Clients</a>
          <a href="client-hub.html" class="${activePage === 'client-hub' ? 'active' : ''}">Client Hub</a>   <!-- A396 -->
          <a href="flow-shipments.html" class="${activePage === 'flow-shipments' ? 'active' : ''}">Shipments</a>
          <a href="flow-travel.html" class="${activePage === 'flow-travel' ? 'active' : ''}">Travel Allowance</a>
          <a href="flow-guide.html" class="${activePage === 'flow-guide' ? 'active' : ''}">Process Guide</a>
        </div>
      </div>
      <a href="all-daily-reports.html" class="${activePage === 'all-daily-reports' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        Daily Reports
      </a>
      <a href="team-daily-reports.html" class="${activePage === 'team-daily-reports' ? 'active' : ''}">   <!-- A366 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="9 15 11 17 15 13"/></svg>
        New Daily Reports
      </a>
      <a href="team-performance.html" class="${activePage === 'team-performance' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        Team Performance
      </a>
      <a href="bulletin.html" class="${activePage === 'bulletin' ? 'active' : ''}">   <!-- A390 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        Bulletin Board
      </a>
      <a href="marketing-home.html" class="${activePage === 'marketing-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        Marketing
      </a>
      <a href="leadgen-home.html" class="${activePage === 'leadgen-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
        Lead Gen
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${mAcctActive}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">Request Leave</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'director') {
    const dirPayablesActive = ['supplier-list', 'flow-payment-requests', 'flow-other-payables', 'director-expenses', 'flow-commissions', 'commission-payout-report', 'commission-rates', 'flow-travel', 'flow-payments'].includes(activePage);   // A207 · A212 · A223
    const dirReportsActive = ['director-sales-orders', 'accounting-summary', 'balance-sheet', 'ap-aging-monthly', 'flow-month-check', 'flow-order-recording'].includes(activePage);   // A426
    const dirTeamActive = ['all-daily-reports', 'team-daily-reports', 'team-performance', 'management-itinerary', 'client-visits', 'calendar', 'bulletin', 'sales-plan', 'clients-today'].includes(activePage);   // A216, A366, A369, A390, A391, A393, A403
    const dirAcctActive = ['director-emails', 'email-setup', 'change-password', 'pf-admin', 'collection-details'].includes(activePage);
    // A175: one quotation page — the builder and the history live together on flow-quotations.html.
    const dirQuoteActive = ['flow-quotations', 'quotation-board', 'client-tracker', 'website-requests', 'quotation-status'].includes(activePage);   // A217 · A338
    navLinks = `
      <a href="director-home.html" class="${activePage === 'director-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <a href="director-payroll.html" class="${activePage === 'director-payroll' ? 'active' : ''}">   <!-- A444 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
        Payroll
      </a>
      <a href="product-finder.html" class="${activePage === 'product-finder' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        Product Finder
      </a>
      <a href="director-pricing-engine.html" class="${activePage === 'director-pricing-engine' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
        Pricing Engine
      </a>
      <a href="director-client-book.html" class="${activePage === 'director-client-book' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
        Client Book
      </a>
      <a href="client-hub.html" class="${activePage === 'client-hub' ? 'active' : ''}">   <!-- A396 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1"/></svg>
        Client Hub
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${dirQuoteActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          Quotations
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="website-requests.html" class="${activePage === 'website-requests' ? 'active' : ''}">Website Requests</a>
          <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">All Quotations</a>
          <a href="quotation-board.html" class="${activePage === 'quotation-board' ? 'active' : ''}">Quotation Board</a>
          <a href="quotation-status.html" class="${activePage === 'quotation-status' ? 'active' : ''}">Quotation Status</a>   <!-- A382 -->
          <a href="client-tracker.html" class="${activePage === 'client-tracker' ? 'active' : ''}">Client Tracker</a>
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${dirPayablesActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
          Payables
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="supplier-list.html" class="${activePage === 'supplier-list' ? 'active' : ''}">Supplier List</a>   <!-- A374 -->
          <a href="flow-payment-requests.html" class="${activePage === 'flow-payment-requests' ? 'active' : ''}">Payment Requests</a>
          <a href="flow-other-payables.html" class="${activePage === 'flow-other-payables' ? 'active' : ''}">Other Payables</a>
          <a href="flow-payments.html" class="${activePage === 'flow-payments' ? 'active' : ''}">Payment Register</a>
          <a href="director-expenses.html" class="${activePage === 'director-expenses' ? 'active' : ''}">Expenses</a>
          <a href="flow-travel.html" class="${activePage === 'flow-travel' ? 'active' : ''}">Travel Allowance</a>
          <a href="commission-payout-report.html" class="${activePage === 'commission-payout-report' ? 'active' : ''}">Commissions for Payroll${_soon(session.role)}</a>
          <a href="commission-rates.html" class="${activePage === 'commission-rates' ? 'active' : ''}">Commission Rates${_soon(session.role)}</a>
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${dirReportsActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          Reports
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="director-sales-orders.html" class="${activePage === 'director-sales-orders' ? 'active' : ''}">Sales Orders</a>
          <a href="accounting-summary.html" class="${activePage === 'accounting-summary' ? 'active' : ''}">Accounting Summary</a>
          <a href="balance-sheet.html" class="${activePage === 'balance-sheet' ? 'active' : ''}">Balance Sheet</a>
          <a href="payroll-books.html" class="${activePage === 'payroll-books' ? 'active' : ''}">Payroll in the Books</a>
          <a href="ap-aging-monthly.html" class="${activePage === 'ap-aging-monthly' ? 'active' : ''}">Monthly AP Aging</a>
          <a href="month-check.html" class="${activePage === 'flow-month-check' ? 'active' : ''}">Month check</a>   <!-- A331 -->
          <a href="order-recording.html" class="${activePage === 'flow-order-recording' ? 'active' : ''}">Order recording</a>   <!-- A426 -->
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${dirTeamActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          Team
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="all-daily-reports.html" class="${activePage === 'all-daily-reports' ? 'active' : ''}">Daily Reports</a>
          <a href="team-daily-reports.html" class="${activePage === 'team-daily-reports' ? 'active' : ''}">New Daily Reports</a>   <!-- A366 -->
          <a href="client-visits.html" class="${activePage === 'client-visits' ? 'active' : ''}">Client Visits</a>   <!-- A369 -->
          <a href="management-itinerary.html" class="${activePage === 'management-itinerary' ? 'active' : ''}">Older Itineraries</a>   <!-- A407 — the weekly itineraries, before client visits -->
          <a href="team-performance.html" class="${activePage === 'team-performance' ? 'active' : ''}">Team Performance</a>
          <a href="calendar.html" class="${activePage === 'calendar' ? 'active' : ''}">Calendar</a>   <!-- A434 — the calendar (it took over the A391 shutdown calendar) -->
          <a href="clients-today.html" class="${activePage === 'clients-today' ? 'active' : ''}">Clients for Today</a>   <!-- A438 -->
          <a href="sales-plan.html" class="${activePage === 'sales-plan' ? 'active' : ''}">Sales Plan</a>   <!-- A403 -->
          <a href="bulletin.html" class="${activePage === 'bulletin' ? 'active' : ''}">Bulletin Board</a>   <!-- A390 -->
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${dirAcctActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 7l-10 6L2 7"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="director-emails.html" class="${activePage === 'director-emails' ? 'active' : ''}">Email</a>
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Connect Email</a>
          <a href="pf-admin.html" class="${activePage === 'pf-admin' ? 'active' : ''}">PF Data Admin</a>
          <a href="scan.html" class="${activePage === 'scan' ? 'active' : ''}">Scanner</a>
          <a href="item-book.html" class="${activePage === 'item-book' ? 'active' : ''}">Items</a>   <!-- A387 — the Item Book -->
          <a href="collect.html" class="${activePage === 'collect' ? 'active' : ''}">Collect</a>
          <a href="collection-details.html" class="${activePage === 'collection-details' ? 'active' : ''}">Collection details</a>   <!-- A384 -->
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'leadgen') {
    // A277 — three links and an account menu. Deliberately no Process Flow dropdown: the role's
    // whole surface is its own page, and the sales nav below is what an unlisted role would get.
    /* A280 — plus Work. A lead-gen user raises purchase requests and builds the quotations that come
       out of them exactly as a rep does, scoped to their own name. They get the rep's four pages and
       ONLY those: Product Finder, Inventory, Weekly Itinerary, Travel, Commissions and My Emails are
       rep surfaces this role has no claim on, and a link to a page the guard bounces is worse than
       no link at all. */
    const acctActive = ['email-setup', 'change-password'].includes(activePage);
    const workActive = ['flow-pricing-request', 'purchase-request-tracker', 'flow-quotations', 'quotation-board'].includes(activePage);
    navLinks = `
      <a href="leadgen-home.html" class="${activePage === 'leadgen-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Dashboard
      </a>
      <a href="leadgen-daily-report.html" class="${activePage === 'leadgen-daily-report' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        Daily Report
      </a>
      <a href="my-daily-report.html" class="${activePage === 'my-daily-report' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        New Daily Report
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${workActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>
          Work
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-pricing-request.html" class="${activePage === 'flow-pricing-request' ? 'active' : ''}">Purchase Requests</a>
          <a href="purchase-request-tracker.html" class="${activePage === 'purchase-request-tracker' ? 'active' : ''}">PR Tracker</a>
          <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">Quotations</a>
          <a href="quotation-board.html" class="${activePage === 'quotation-board' ? 'active' : ''}">Quotation Board</a>
        </div>
      </div>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave Request
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${acctActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Email Setup</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'marketing') {
    const acctActive = ['email-setup', 'change-password'].includes(activePage);
    navLinks = `
      <a href="marketing-home.html" class="${activePage === 'marketing-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Dashboard
      </a>
      <a href="marketing-daily-report.html" class="${activePage === 'marketing-daily-report' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        Daily Report
      </a>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave Request
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${acctActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Email Setup</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  } else if (session.role === 'hr') {
    navLinks = `
      <a href="hr-home.html" class="${activePage === 'hr-home' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <a href="calendar.html" class="${activePage === 'calendar' ? 'active' : ''}">   <!-- A434 — the calendar -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Calendar
      </a>
      <a href="clients-today.html" class="${activePage === 'clients-today' ? 'active' : ''}">   <!-- A438 — clients for today -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        Clients for Today
      </a>
      <a href="hr-employees.html" class="${activePage === 'hr-employees' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        Employees
      </a>
      <a href="payroll-books.html" class="${activePage === 'payroll-books' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="12" y1="9" x2="12" y2="21"/></svg>
        Contribution Tables
      </a>
      <a href="hr-recruitment.html" class="${activePage === 'hr-recruitment' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
        Recruitment
      </a>
      <a href="hr-leave.html" class="${activePage === 'hr-leave' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave
      </a>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Request Leave
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <a href="hr-tasks.html" class="${activePage === 'hr-tasks' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        Tasks
      </a>
      <a href="hr-daily-report.html" class="${activePage === 'hr-daily-report' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        Daily Report
      </a>
      <a href="team-daily-reports.html" class="${activePage === 'team-daily-reports' ? 'active' : ''}">   <!-- A397 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        New Daily Reports
      </a>
      <a href="bulletin.html" class="${activePage === 'bulletin' ? 'active' : ''}">   <!-- A390 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        Bulletin Board
      </a>
      <a href="client-hub.html" class="${activePage === 'client-hub' ? 'active' : ''}">   <!-- A396 -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1"/></svg>
        Client Hub
      </a>
      <a href="team-performance.html" class="${activePage === 'team-performance' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        Team Performance
      </a>
      <a href="hr-analytics.html" class="${activePage === 'hr-analytics' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        Analytics
      </a>
      <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        Change Password
      </a>`;
  } else if (session.role === 'warehouse') {
    // A316 — a warehouse login sees the scanner and its password, nothing else.
    navLinks = `
      <a href="scan.html" class="${activePage === 'scan' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>
        Scanner
      </a>
      <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        Change Password
      </a>`;
  } else {
    /* A407 — one of everything (Neil, 25 Nov 2026): the same links as LEDGER_NAV.sales in js/ledger-nav.js, in the same
       order — Home, the Calendar (A434: it took over Client visits and the shutdown calendar), Quote, Clients, Field, the daily report, the guide. The old daily report, My reports, both client
       trackers, Pending items, Quotation summary and the weekly itinerary are gone (their pages send a saved link on). */
    const quoteActive = ['product-finder', 'flow-pricing-request', 'flow-quotations', 'quotation-status', 'item-book', 'flow-inventory', 'quotation-board', 'client-tracker', 'purchase-request-tracker'].includes(activePage);   // A190 · A207 · A217 · A382 · A387
    const clientsActive = ['clients', 'director-client-book', 'sales-plan'].includes(activePage);   // A393 · A403 (A434: the shutdown calendar is the Calendar)
    const fieldActive = ['client-visits', 'flow-travel', 'flow-commissions', 'sales-emails'].includes(activePage);   // A208 · A214 · A369
    const accountActive = ['email-setup', 'change-password'].includes(activePage);
    navLinks = `
      <a href="dashboard.html" class="${activePage === 'dashboard' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Home
      </a>
      <a href="calendar.html" class="${activePage === 'calendar' ? 'active' : ''}">   <!-- A434 — the calendar -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Calendar
      </a>
      <a href="clients-today.html" class="${activePage === 'clients-today' ? 'active' : ''}">   <!-- A438 — clients for today -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        Clients for Today
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${quoteActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          Quote
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="product-finder.html" class="${activePage === 'product-finder' ? 'active' : ''}">Product Finder</a>
          <a href="flow-pricing-request.html" class="${activePage === 'flow-pricing-request' ? 'active' : ''}">Purchase Requests</a>
          <a href="flow-quotations.html" class="${activePage === 'flow-quotations' ? 'active' : ''}">Quotations</a>
          <a href="quotation-status.html" class="${activePage === 'quotation-status' ? 'active' : ''}">My Quotations</a>   <!-- A382 -->
          <a href="item-book.html" class="${activePage === 'item-book' ? 'active' : ''}">Items</a>   <!-- A387 — the Item Book -->
          <a href="flow-inventory.html" class="${activePage === 'flow-inventory' ? 'active' : ''}">Inventory</a>
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${clientsActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          Clients
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="director-client-book.html" class="${activePage === 'director-client-book' ? 'active' : ''}">Client Book</a>
          <a href="sales-plan.html" class="${activePage === 'sales-plan' ? 'active' : ''}">Sales Plan</a>   <!-- A403 -->
        </div>
      </div>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${fieldActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          Field
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="flow-travel.html" class="${activePage === 'flow-travel' ? 'active' : ''}">Travel Allowance</a>
          <a href="flow-commissions.html" class="${activePage === 'flow-commissions' ? 'active' : ''}">Commission Requests${_soon(session.role)}</a>
          <a href="sales-emails.html" class="${activePage === 'sales-emails' ? 'active' : ''}">My Emails</a>
        </div>
      </div>
      <a href="my-daily-report.html" class="${activePage === 'my-daily-report' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>
        Daily Report
      </a>
      <a href="flow-guide.html" class="${activePage === 'flow-guide' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>
        Guide
      </a>
      <a href="leave-request.html" class="${activePage === 'leave-request' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Leave Request
      </a>
      <a href="my-payslips.html" class="${activePage === 'my-payslips' ? 'active' : ''}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        My payslips
      </a>
      <div class="nav-dropdown">
        <button class="nav-dropdown-btn ${accountActive ? 'active' : ''}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/></svg>
          Account
          <svg class="dd-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="nav-dropdown-menu">
          <a href="email-setup.html" class="${activePage === 'email-setup' ? 'active' : ''}">Connect Email</a>
          <a href="change-password.html" class="${activePage === 'change-password' ? 'active' : ''}">Change Password</a>
        </div>
      </div>`;
  }

  const nav = document.getElementById('navbar');
  if (!nav) return;
  if (window.hxSkinOn && typeof ledgerNavbar === 'function' && ledgerNavbar(nav, session, initials)) return;   // A336, the Ledger look

  nav.innerHTML = `
    <div class="navbar-brand">
      <img src="images/logo-nav-2x.png" alt="Hi-Escorp" width="224" height="56">
    </div>
    <button class="mobile-menu-toggle" onclick="document.getElementById('navLinks').classList.toggle('open')" aria-label="Menu">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
    </button>
    <nav class="navbar-nav" id="navLinks">
      ${navLinks}
    </nav>
    <div class="navbar-user">${typeof hxSkinNavItem === 'function' ? hxSkinNavItem() : ''}
      <button type="button" class="theme-toggle nav-theme" id="navThemeToggle" aria-pressed="false" aria-label="Dark theme"><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><span>Dark</span></button>
      <div class="notif-bell" id="notifBell" onclick="toggleNotifDropdown()" title="Notifications">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
        <span class="notif-badge" id="notifBadge" style="display:none;"></span>
      </div>
      <div class="notif-dropdown" id="notifDropdown" style="display:none;">
        <div class="notif-head">Notifications</div>
        <div class="notif-list" id="notifList"><div class="notif-empty">Loading...</div></div>
      </div>
      <span class="navbar-user-name">${session.name}</span>
      <div class="navbar-user-avatar">${initials}</div>
      <button class="btn btn-ghost btn-sm" onclick="logout()" title="Logout">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      </button>
    </div>
  `;

  // Prefetch pages on nav link hover
  const _prefetched = {};
  nav.querySelectorAll('.navbar-nav a[href]').forEach(link => {
    link.addEventListener('mouseenter', () => {
      const href = link.getAttribute('href');
      if (!href || _prefetched[href]) return;
      _prefetched[href] = true;
      const prefetchLink = document.createElement('link');
      prefetchLink.rel = 'prefetch';
      prefetchLink.href = href;
      document.head.appendChild(prefetchLink);
    }, { once: true });
  });

  // Dropdown toggle for mobile (touch devices)
  nav.querySelectorAll('.nav-dropdown-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const dd = btn.closest('.nav-dropdown');
      // Close other dropdowns
      nav.querySelectorAll('.nav-dropdown.open').forEach(d => {
        if (d !== dd) d.classList.remove('open');
      });
      dd.classList.toggle('open');
    });
  });
}

/**
 * Get time-based greeting
 * @param {string} name - User's first name or full name
 * @returns {string} Greeting string
 */
function getGreeting(name) {
  return `Welcome to Hi-Escorp, <span>${name}</span>!`;
}

// ─── Notification System ──────────────────────────
let _notifOpen = false;

function toggleNotifDropdown() {
  const dd = document.getElementById('notifDropdown');
  if (!dd) return;
  _notifOpen = !_notifOpen;
  dd.style.display = _notifOpen ? 'block' : 'none';
  if (_notifOpen) loadNotifications();
}

// Close dropdown on outside click
document.addEventListener('click', (e) => {
  const dd = document.getElementById('notifDropdown');
  const bell = document.getElementById('notifBell');
  if (!dd || !bell) return;
  if (!bell.contains(e.target) && !dd.contains(e.target)) {
    _notifOpen = false;
    dd.style.display = 'none';
  }
});

// ── A146: Unified per-role Action Center ────────────────────────────────────
// One live-computed worklist ("what needs YOU right now"), derived from the same FlowAPI getters the
// homes already call. Feeds BOTH the navbar bell (loadNotifications) and the home strip (flowActionsStrip).
// Items are NAVIGATIONAL (link to the page where you act) — no approve wiring duplicated here. Nothing
// persists: an item disappears the moment its underlying status changes. Returns [{icon,tone,text,link}].
async function flowComputeActions(session) {
  const items = [];
  if (!session || typeof fetchFlow !== 'function') return items;
  const role = String(session.role || '').toLowerCase();
  if (role === 'warehouse') return items;   // A316 — the scanner has no quotation or pricing nudges
  // A289 — tone, not colour: urgent | warn | info | ok. The stylesheet paints [data-tone].
  const add = (icon, tone, text, link, amt, act) => items.push({ icon, tone, text, link, amt, act });   // A336: amt (PHP); A432: act, the one button on a home's "Needs you" line
  const isMgmt = role === 'management', isDir = role === 'director';
  const isAdmin = role === 'admin', isAcct = role === 'accounting', isSales = role === 'sales';
  /* A280 — the quotation/PR nudges belong to whoever RAISES them, which is now sales and lead-gen.
     Used only for that block; the itinerary, travel, commission and leads-handed-to-you nudges stay
     `isSales`, because those are rep surfaces a lead-gen user has no page for. */
  const isRep = flowOwnsRecordsOnly(role);
  // "Past due" only when a due date is set and is before today (precise, low-noise).
  const _pastDue = (d) => {
    if (!d) return false;
    try { const s = (typeof flowDate === 'function') ? flowDate(d) : String(d).slice(0, 10);
      const t = (typeof flowToday === 'function') ? flowToday() : hxToday();
      return s && s < t; } catch (e) { return false; }
  };
  /* A171 — a nudge is only a nudge if someone can still act on it. A delivered or closed record has
     nothing left to do, and one untouched for months is history. Without these the strip filled with
     long-finished work and buried the things that genuinely needed her. */
  const _actionable = (status) => !/deliver|closed|complete|cancel|void|paid|quoted|rejected/i.test(String(status || ''));
  const _stale = (d, days) => {
    if (!d) return false;
    try {
      const then = new Date((typeof flowDate === 'function') ? flowDate(d) : String(d).slice(0, 10));
      const now = new Date((typeof flowToday === 'function') ? flowToday() : hxToday());
      return !isNaN(then) && (now - then) / 86400000 > days;
    } catch (e) { return false; }
  };
  const jobs = [];

  // Low stock — oversight roles (existing behaviour). Real stocks only; "low" = 0 < balance < 10.
  // A444 — not the director's: nobody waits on him for it (it is on Items).
  if (isAdmin || isAcct || isMgmt) {
    jobs.push(fetchFlow('getInventory').then(r => {
      const stockOnly = (typeof flowStockItems === 'function') ? flowStockItems((r && r.data) || []) : ((r && r.data) || []);
      const low = stockOnly.filter(i => { const b = parseFloat(i.balance) || 0; return b > 0 && b < 10; });
      if (low.length) add('inventory', 'urgent', low.length + ' item(s) running low on stock', 'flow-inventory.html');
    }).catch(() => {}));
  }

  // Quotations awaiting MY approval.
  // A271 — admin → management only; the director no longer approves quotations, so no badge for
  // them here. Management also picks up any legacy 'Pending Director' row.
  if (isAdmin || isMgmt) {
    const stages = isAdmin ? ['Pending Admin'] : ['Pending Management', 'Pending Director'];
    jobs.push(fetchFlow('getQuotations').then(r => {
      const n = ((r && r.data) || []).filter(q => stages.indexOf(q.status) !== -1).length;
      if (n) add('report', 'warn', n + ' quotation(s) awaiting your approval', 'flow-quotations.html');
    }).catch(() => {}));
  }
  /* A190 — weekly itineraries. The director is the FIRST approver and management the second, so
     each role is shown only its own stage; surfacing the other tier's queue trains people to
     ignore the list. A407 — a rep no longer files them (client visits replaced them), so a rep is not
     told about one sent back: the client-visit nudge below is theirs. */
  if (isDir || isMgmt) {
    const stage = isDir ? 'Pending Director' : 'Pending Management';
    jobs.push(fetchFlow('getWeeklyItineraries').then(r => {
      /* A444 — the director is asked only while the week is not over; a past week needs no decision */
      const day = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10);
      const n = ((r && r.data) || []).filter(x => x.status === stage && (!isDir || String(x.weekEnd || '').slice(0, 10) >= day)).length;
      if (n) add('report', 'warn', n + ' weekly itinerar' + (n === 1 ? 'y' : 'ies') + ' awaiting your approval',
                 isDir ? 'director-home.html#inbox' : 'management-home.html');
    }).catch(() => {}));
  }
  /* A369 — client visits, the new itinerary: the director sees the visits waiting for them, a rep their own sent back.
     A secured read (the server scopes a rep to their own); quiet before FlowAPI 186. */
  if ((isDir || isSales) && typeof postFlow === 'function' && typeof flowVersionAtLeast === 'function') {
    jobs.push(flowVersionAtLeast(186).then(ready => (ready ? postFlow('getVisitPlans', {}) : null)).then(r => {
      if (!r || !r.success) return;
      const n = (r.data || []).filter(v => v.status === (isDir ? 'Pending Director' : 'Rejected')).length;
      if (n && isDir) add('report', 'warn', n + ' client visit' + (n === 1 ? '' : 's') + ' awaiting your approval', 'client-visits.html');
      if (n && isSales) add('report', 'urgent', n + ' client visit' + (n === 1 ? ' was' : 's were') + ' sent back', 'calendar.html?view=list');
      /* A434 — a rep's planned entries for the rest of this week that the client has not confirmed yet */
      if (isSales) {
        const today = typeof flowToday === 'function' ? flowToday() : new Date().toISOString().slice(0, 10), t = new Date(today + 'T00:00:00Z');
        const sunday = new Date(t.getTime() + ((7 - t.getUTCDay()) % 7) * 86400000).toISOString().slice(0, 10);
        const p = (r.data || []).filter(v => v.status === 'Draft' && v.date >= today && v.date <= sunday).length;
        if (p) add('report', 'info', p + ' planned visit' + (p === 1 ? '' : 's') + ' this week ' + (p === 1 ? 'is' : 'are') + ' not confirmed yet', 'calendar.html?view=week');
      }
    }).catch(() => {}));
  }

  /* A209 — for a role commissions are not open to yet, no nudge and no bell count. Deliberately
     SILENT rather than marked "Soon": a nudge saying "3 requests awaiting your approval" is about
     real pending work, and there cannot be any. It would also still increment the bell.
     A211 — now asked per role, so the director and management nudges below come alive while sales
     stay silent. The three reads are POSTs from here on: getCommissionRequests is secured, and the
     rep's `salesperson` filter is applied server-side from the session, not from this name. */
  const _commLive = (typeof flowCommissionsLiveFor !== 'function') || flowCommissionsLiveFor(session.role);

  /* A208 — the same picture across the team, for the two tiers who chase it. One fetch, no mailbox. */
  if (isMgmt || isDir) {
    jobs.push(Promise.all([
      fetchFlow('getQuotations').catch(() => ({ data: [] })),
      fetchFlow('getSalesOrders').catch(() => ({ data: [] })),
      fetchFlow('getQuotationEmails').catch(() => ({ data: [] })),
      fetchFlow('getFlowSettings').catch(() => ({ data: null })),
    ]).then(([q, so, le, cf]) => {
      if (typeof flowFollowUp !== 'function') return;
      const rows = (q && q.data) || [];
      const hasSO = {}; ((so && so.data) || []).forEach(s => { if (s.quotationNo) hasSO[String(s.quotationNo)] = true; });
      const cfg = (cf && cf.data) || null;
      const links = {};
      ((le && le.data) || []).forEach(l => { const k = String(l.quotationNo || ''); if (k) (links[k] = links[k] || []).push(l); });
      let chase = 0, value = 0;
      rows.forEach(x => {
        const fu = flowFollowUp(x, links[String(x.quotationNo)] || [], cfg, hasSO);
        if (fu.state === 'due' || fu.state === 'overdue') { chase++; value += (typeof flowQuotationNet === 'function' ? flowQuotationNet(x) : 0); }
      });
      if (chase) add('report', 'warn', chase + ' quotation(s) across the team past follow-up' +
        (value ? ' (\u20b1' + Math.round(value).toLocaleString() + ')' : ''), 'flow-quotations.html');
    }).catch(() => {}));
  }

  // Purchase orders awaiting management/director approval.
  if (isMgmt || isDir) {
    jobs.push(fetchFlow('getPurchaseOrders').then(r => {
      const n = ((r && r.data) || []).filter(p => p.status === 'Pending Management').length;
      if (n) add('report', 'warn', n + ' purchase order(s) awaiting your approval', 'flow-purchase-orders.html?status=Pending%20Management', null, 'Approve');
    }).catch(() => {}));
  }
  // Management: pricing requests waiting for final prices (previously unsurfaced on any home).
  if (isMgmt || isDir) {
    jobs.push(fetchFlow('getPricingRequests').then(r => {
      const n = ((r && r.data) || []).filter(p => !p.archived && p.status === 'For Mgmt Pricing').length;   // A385 — archived requests are nobody's work
      if (n) add('report', 'info', n + ' pricing request(s) waiting for your final pricing', 'flow-pricing-request.html');
    }).catch(() => {}));
  }
  /* Admin: the whole pricing queue admin actually owns. A192 added the second and third counts —
     admin previously got nudged only about sourcing, so a request it had verified and returned sat
     unquoted with nothing anywhere pointing at it. One fetch covers all three. */
  if (isAdmin) {
    jobs.push(fetchFlow('getPricingRequests').then(r => {
      const rows = ((r && r.data) || []).filter(p => !p.archived);   // A385 — archived requests are nobody's work
      const src = rows.filter(p => p.status === 'Requested' || p.status === 'Sourcing').length;
      if (src) add('report', 'info', src + ' pricing request(s) waiting to be sourced', 'flow-pricing-request.html');
      const ver = rows.filter(p => p.status === 'Mgmt Priced').length;
      if (ver) add('report', 'warn', ver + ' priced request(s) awaiting your verification', 'flow-pricing-request.html');
      /* Deliberately unscoped: a returned request nobody has quoted is admin's problem whoever
         raised it, and that oversight is exactly what was missing. Sales keeps its own scoped
         nudge for the ones raised in their name. */
      /* A242 — 'Partly Quoted' counts too. Its remaining items are priced and unquoted, which is
         exactly what this nudge is for; leaving it out would make the leftover half of every split
         request invisible from the moment the first quotation went out. */
      const rts = rows.filter(p => p.status === 'Returned to Sales' || p.status === 'Partly Quoted').length;
      if (rts) add('report', 'ok', rts + ' priced request(s) still waiting to be quoted', 'flow-pricing-request.html');
    }).catch(() => {}));
  }
  /* A207 commissions. Three separate nudges because three different people have three different
     jobs here, and each is shown only the one they can actually act on — surfacing the other tier's
     queue is what trains people to ignore the list. */
  if (_commLive && (isDir || isMgmt)) {
    const mine = isDir ? 'Pending Director' : 'Pending Management';
    jobs.push(postFlow('getCommissionRequests', { status: mine }).then(r => {
      const rows = (r && r.data) || [];
      if (rows.length) {
        const value = rows.reduce((t, x) => t + (parseFloat(x.netPayable) || 0), 0);
        add('report', 'warn', rows.length + ' commission request(s) awaiting your approval'
            + (value ? ' (\u20b1' + Math.round(value).toLocaleString() + ')' : ''),
            isDir ? 'director-home.html#inbox' : 'management-home.html');
      }
    }).catch(() => {}));
  }
  /* The director again, wearing the payroll hat: approved commissions still to be keyed into a
     cutoff. Without this an approved claim can sit unpaid indefinitely — nothing else chases it. */
  if (_commLive && isDir) {
    jobs.push(postFlow('getCommissionRequests', { status: 'Approved' }).then(r => {
      const rows = ((r && r.data) || []).filter(x => !x.releasedAt);
      if (rows.length) {
        const value = rows.reduce((t, x) => t + (parseFloat(x.netPayable) || 0), 0);
        add('urgent', 'urgent', rows.length + ' approved commission(s) to include in the next cutoff'
            + (value ? ' (\u20b1' + Math.round(value).toLocaleString() + ')' : ''),
            'commission-payout-report.html');
      }
    }).catch(() => {}));
  }
  /* A212 — travel allowance. The approver sees only what is at THEIR stage: a week sitting with the
     other signatory is not theirs to chase, and counting it would make the badge permanently wrong.
     getTravelReplenishments is session-scoped server-side, so a rep asking gets only their own. */
  if (isAcct || isDir) {
    const myStage = isAcct ? 'Pending Accounting' : 'Pending Director';
    jobs.push(postFlow('getTravelReplenishments', { status: myStage }).then(r => {
      const rows = (r && r.data) || [];
      if (rows.length) {
        const value = rows.reduce((t, x) => t + (parseFloat(x.totalSpent) || 0), 0);
        add('urgent', 'urgent', rows.length + ' travel report(s) waiting for your signature'
            + (value ? ' (₱' + Math.round(value).toLocaleString() + ')' : ''),
            'flow-travel.html');
      }
    }).catch(() => {}));
  }
  /* The rep: a week sent back is a dead end unless somebody says so. */
  if (isSales) {
    jobs.push(postFlow('getTravelReplenishments', { status: 'Rejected' }).then(r => {
      const rows = (r && r.data) || [];
      if (rows.length) add('report', 'warn', rows.length + ' travel report(s) sent back to you',
                           'flow-travel.html');
    }).catch(() => {}));
  }
  /* The rep: a rejected claim is a dead end unless someone tells them. Scoped to their own name. */
  if (_commLive && isSales) {
    jobs.push(postFlow('getCommissionRequests', { status: 'Rejected' }).then(r => {
      const rows = (r && r.data) || [];
      if (rows.length) add('report', 'warn', rows.length + ' commission request(s) sent back to you',
                           'flow-commissions.html');
    }).catch(() => {}));
  }
  // A156: one chain for both types — Admin → Management → Director → Approved → Paid.
  // The two legacy statuses are still matched so requests submitted before v92 keep surfacing.
  if (isMgmt || isDir || isAcct || isAdmin) {
    jobs.push(fetchFlow('getPaymentRequests').then(r => {
      const prs = (r && r.data) || [];
      // A158: counted per TYPE, because the two types live on different pages — a director sent to
      // flow-payment-requests.html for an Other-type request lands on a page that filters it out.
      const waiting = { PO: 0, Other: 0 }, toPay = { PO: 0, Other: 0 }, wAmt = { PO: 0, Other: 0 }, pAmt = { PO: 0, Other: 0 };
      /* A432 — the pesos on each line: a foreign request counts its peso estimate (as the list's totals do) */
      const php = p => (typeof flowPrAmountCur === 'function' && flowPrAmountCur(p) !== 'PHP') ? (+p.amountPHPEst || 0) : (+p.amount || 0);
      prs.forEach(p => {
        const s = p.status, t = (String(p.type) === 'Other') ? 'Other' : 'PO';
        const w0 = waiting[t];
        if (isAdmin && (s === 'Pending Admin' || s === 'Pending Accounting')) waiting[t]++;
        else if (isMgmt && (s === 'Pending Management' || (s === 'Pending Final' && !p.mgmtApprovedBy))) waiting[t]++;
        else if (isDir && (s === 'Pending Director' || (s === 'Pending Final' && !p.dirApprovedBy))) waiting[t]++;
        if (waiting[t] > w0) wAmt[t] += php(p);
        // Approved but not yet paid — owned by whoever executes that payment method.
        if (s === 'Approved') {
          // A224: one shared owner rule (flow-api.js) instead of a fourth copy of the method list.
          // Telegraphic transfers belong to accounting OR admin, everything else to the director —
          // so admin now sees the wires it is expected to execute, which it never did before.
          const owns = (typeof flowPayOwns === 'function')
            ? flowPayOwns(p.paymentMethod, role)
            : (String(p.paymentMethod || '').trim().toLowerCase() === 'telegraphic transfer'
                ? (isAcct || isAdmin) : isDir);
          if (owns) { toPay[t]++; pAmt[t] += php(p); }
        }
      });
      const page = t => t === 'Other' ? 'flow-other-payables.html' : 'flow-payment-requests.html';
      const label = t => t === 'Other' ? 'other payable' : 'payment request';
      ['PO', 'Other'].forEach(t => {
        const stage = isAdmin ? 'admin' : isMgmt ? 'mgmt' : isDir ? 'dir' : '';
        if (waiting[t]) add('report', 'warn', waiting[t] + ' ' + label(t) + '(s) awaiting your approval', page(t) + (t === 'PO' && stage ? '?stage=' + stage : ''), wAmt[t], 'Approve');
        if (toPay[t]) add('urgent', 'urgent', toPay[t] + ' approved ' + label(t) + '(s) to pay + attach proof', page(t) + (t === 'PO' ? '?stage=pay' : ''), pAmt[t], 'Pay');
      });
    }).catch(() => {}));
  }
  // Accounting: payables past due + receivables past due.
  if (isAcct || isAdmin) {
    jobs.push(fetchFlow('getAPAging').then(r => {
      const due = ((r && r.data) || []).filter(a => String(a.status || '').toLowerCase() !== 'paid' && _pastDue(a.dueDate)), n = due.length;
      if (n) add('urgent', 'urgent', n + ' payable(s) past due', 'flow-ap-aging.html?late=1', due.reduce((t, a) => t + Math.max(0, (+a.amountPHP || 0) - (+a.paidPHP || 0)), 0), 'Pay');
    }).catch(() => {}));
    jobs.push(fetchFlow('getARAging').then(r => {
      const due = ((r && r.data) || []).filter(a => String(a.status || '').toLowerCase() !== 'paid' && _pastDue(a.dueDate)), n = due.length;
      if (n) add('urgent', 'urgent', n + ' receivable(s) past due — collect', 'flow-ar-aging.html?late=1', due.reduce((t, a) => t + Math.max(0, +a.outstanding || 0), 0), 'Collect');
    }).catch(() => {}));
    /* A323 — money the director collected on his phone, waiting for accounting or admin to say they
       have it. A secured read; it simply fails (and adds nothing) until FlowAPI 164 is pasted. */
    if (typeof postFlow === 'function') jobs.push(postFlow('getFieldCollectionNotices', {}).then(r => {
      const it = (r && r.success && r.items) || [];
      if (!it.length) return;
      const who = Array.from(new Set(it.map(x => String(x.by || '').split(' ')[0]).filter(Boolean)));
      const by = who.length === 1 ? (typeof hxEsc === 'function' ? hxEsc(who[0]) : '') : 'the field';
      add('report', 'ok', it.length + ' collection' + (it.length === 1 ? '' : 's') + ' recorded by ' + by + ' — acknowledge', 'flow-collections.html#field',
        it.reduce((t, x) => t + (+x.amount || 0), 0), 'Acknowledge');
    }).catch(() => {}));
  }
  /* A338 — requests from hiescorp.com waiting in the inbox. COUNTS ONLY: a visitor's name or company
     never reaches this innerHTML. A secured read; it adds nothing until FlowAPI 172 is pasted. */
  if ((isAdmin || isDir) && typeof postFlow === 'function') jobs.push(postFlow('getWebRequests', { countOnly: true }).then(r => {
    if (!r || !r.success) return;
    const n = +r.count || 0;
    if (n && isAdmin) add('report', 'warn', n + ' website request' + (n === 1 ? '' : 's') + ' to answer', 'website-requests.html');
    if (r.health && r.health.stale) add('urgent', 'urgent', 'Website requests are not reaching the portal — check the connection', 'website-requests.html');
  }).catch(() => {}));
  // Admin/Accounting procurement follow-ups: sales orders with no PO, POs not yet received.
  if (isAdmin || isAcct) {
    jobs.push(Promise.all([
      fetchFlow('getSalesOrders').catch(() => ({ data: [] })),
      fetchFlow('getPurchaseOrders').catch(() => ({ data: [] })),
      fetchFlow('getReceiving').catch(() => ({ data: [] })),
      fetchFlow('getInvoices').catch(() => ({ data: [] })),
    ]).then(([so, po, rc, iv]) => {
      const hasPO = {}; ((po && po.data) || []).forEach(p => { if (p.soNo) hasPO[String(p.soNo)] = true; });
      const received = {}; ((rc && rc.data) || []).forEach(m => { if (m.poNo) received[String(m.poNo)] = true; });
      const rcSO = {}; ((rc && rc.data) || []).forEach(m => { if (m.soNo) rcSO[String(m.soNo)] = true; });
      const invSO = {}; ((iv && iv.data) || []).forEach(v => { if (v.soNo) invSO[String(v.soNo)] = true; });
      /* A171 — this nudge filtered by nothing at all, so it counted every sales order ever closed.
         On live data it read "96 sales orders with no purchase order yet" of which 93 were already
         Delivered, 92% were over 60 days old and NONE were actionable — the single largest entry in
         her Action Center, and pure noise. An order that is delivered or closed will never need a
         PO, and one nobody has touched in two months is history, not a task. */
      const noPOs = ((so && so.data) || []).filter(s =>
        !hasPO[String(s.soNo)] && _actionable(s.status) && !_stale(s.date, 60)), noPO = noPOs.length;
      if (noPO) add('report', 'warn', noPO + ' sales order(s) with no purchase order yet', 'flow-purchase-orders.html', noPOs.reduce((t, s) => t + (+s.total || 0), 0), 'Raise PO');
      // A171: same treatment — a PO raised a year ago and never received is not this week's work.
      const notRc = ((po && po.data) || []).filter(p =>
        (p.status === 'Approved' || p.status === 'Sent') && !received[String(p.poNo)] && !_stale(p.date, 120)).length;
      if (notRc) add('report', 'warn', notRc + ' purchase order(s) not received yet', 'flow-receiving.html', null, 'Receive');
      // A151: received but not yet invoiced — the SO is sitting between delivery and billing.
      const delNotInvs = ((so && so.data) || []).filter(s =>
        rcSO[String(s.soNo)] && !invSO[String(s.soNo)] && !_stale(s.date, 120)), delNotInv = delNotInvs.length;
      if (delNotInv) add('report', 'warn', delNotInv + ' received order(s) not yet invoiced', 'flow-lifecycle.html', delNotInvs.reduce((t, s) => t + (+s.total || 0), 0), 'Invoice');
    }).catch(() => {}));
  }
  // Sales: my returned pricing requests, my approved/rejected quotations, my sent quotes with no SO.
  if (isRep) {          // A280 — sales and lead-gen both raise these
    jobs.push(fetchFlow('getPricingRequests', { requestedBy: session.name }).then(r => {
      // A242 — same on the rep's own home: a partly-quoted request still has items to quote.
      /* A385 — only what really has priced lines left (flowPrRemaining), and never an archived one */
      const n = ((r && r.data) || []).filter(p => !p.archived && (p.status === 'Returned to Sales' || p.status === 'Partly Quoted') &&
        (typeof flowPrRemaining !== 'function' || flowPrRemaining(p).ready.length)).length;
      if (n) add('report', 'ok', n + ' pricing request(s) ready to quote (final prices set)', 'flow-pricing-request.html');
    }).catch(() => {}));
    jobs.push(Promise.all([
      fetchFlow('getQuotations', { createdBy: session.name }).catch(() => ({ data: [] })),
      fetchFlow('getSalesOrders').catch(() => ({ data: [] })),
      fetchFlow('getQuotationEmails').catch(() => ({ data: [] })),   // A208
      fetchFlow('getFlowSettings').catch(() => ({ data: null })),    // A208
    ]).then(([q, so, le, cf]) => {
      const mine = (q && q.data) || [];
      const rejected = mine.filter(x => x.status === 'Rejected');
      // A325 — the approver's note is typed text, and item text is rendered as innerHTML: escape it.
      if (rejected.length) add('urgent', 'urgent', rejected.length + ' quotation(s) rejected — fix & resubmit' + (rejected[0].approvalNote ? ' (' + hxEsc(rejected[0].approvalNote) + ')' : ''), 'flow-quotations.html');
      const hasSO = {}; ((so && so.data) || []).forEach(s => { if (s.quotationNo) hasSO[String(s.quotationNo)] = true; });
      const cfg = (cf && cf.data) || null;
      const links = {};
      ((le && le.data) || []).forEach(l => { const k = String(l.quotationNo || ''); if (k) (links[k] = links[k] || []).push(l); });

      /* A208 — these two nudges used to fire the INSTANT a quotation was approved or sent, which
         made them noise: "12 sent quotations with no sales order" on the day you sent them tells
         nobody anything. They now wait for the configured age, so when one appears it is genuinely
         something that has been left. Same two nudges, given a threshold — not four nudges. */
      let notSent = 0, chase = 0, replied = 0, noOrder = 0;
      if (typeof flowFollowUp === 'function') {
        mine.forEach(x => {
          const fu = flowFollowUp(x, links[String(x.quotationNo)] || [], cfg, hasSO);
          if (fu.state === 'not-sent') notSent++;
          else if (fu.state === 'due' || fu.state === 'overdue') chase++;
          else if (fu.state === 'replied') replied++;
          if (typeof flowNoOrderYet === 'function' && flowNoOrderYet(x, cfg, hasSO)) noOrder++;
        });
      } else {
        notSent = mine.filter(x => x.status === 'Approved').length;
        noOrder = mine.filter(x => x.status === 'Sent' && !hasSO[String(x.quotationNo)]).length;
      }
      if (notSent) add('report', 'ok', notSent + ' approved quotation(s) still not sent to the client', 'flow-quotations.html');
      if (replied) add('report', 'info', replied + ' client repl' + (replied === 1 ? 'y' : 'ies') + ' waiting on you', 'flow-quotations.html');
      /* A438 — the follow-ups due are in Clients for today, the one list: the count comes from this browser's copy of it
         (the home's card and the page keep it). Without one, nothing here (A407: the old 7-day count named others). */
      let ctd = null;
      try {
        const c = JSON.parse(localStorage.getItem('hx_ctd1:' + (session.username || session.name)) || 'null');
        if (c && c.success && c.today === (typeof flowToday === 'function' ? flowToday() : hxToday()) && !(c.start && c.today < c.start)) ctd = c;
      } catch (e) { ctd = null; }
      const waiting = ctd ? (ctd.rows || []).filter(x => x.status === 'Open' && x.planned <= ctd.today && !x.left).length : 0;
      if (waiting) add('report', 'warn', waiting + ' client' + (waiting === 1 ? '' : 's') + ' for today still to update', 'clients-today.html');
      else if (chase && !ctd && !(typeof flowVersionAtLeast === 'function')) add('report', 'warn', chase + ' quotation(s) with no client reply — due a follow-up', 'flow-quotations.html');
      if (noOrder) add('report', 'warn', noOrder + ' sent quotation(s) still with no sales order', 'flow-sales-orders.html');
    }).catch(() => {}));
  }

  /* A277 — the lead-gen role's strip: what the follow-up reader says is due, accreditations
     inside 30 days of expiry, leads the rep has not moved in a week, and — from 2pm — any of the
     eight quotas still behind. Three reads, all server-derived; the page draws the same numbers. */
  if (role === 'leadgen') {
    jobs.push(fetchFlow('getLeadgenFollowups').then(r => {
      const n = ((r && r.data) || []).length;
      if (n) add('report', 'info', n + ' follow-up' + (n === 1 ? '' : 's') + ' due today', 'leadgen-home.html#followups');
    }).catch(() => {}));
    jobs.push(fetchFlow('getLeadgen').then(r => {
      const d = (r && r.data) || {};
      const today = (typeof flowToday === 'function') ? flowToday() : hxToday();
      const soon = (d.accred || []).filter(a => a.expiry && a.status === 'Approved' && !_stale(a.expiry, 0) && (new Date(a.expiry) - new Date(today)) / 86400000 <= 30).length;
      if (soon) add('urgent', 'warn', soon + ' accreditation' + (soon === 1 ? '' : 's') + ' expiring within 30 days', 'leadgen-home.html#accred');
      const stuck = (d.leads || []).filter(l => l.status === 'Handed Off' && _stale(l.handedOffOn, 7)).length;
      if (stuck) add('report', 'warn', stuck + ' handed-off lead' + (stuck === 1 ? '' : 's') + ' with no rep movement after a week', 'leadgen-home.html#leads');
      const back = (d.leads || []).filter(l => l.status === 'Returned').length;
      if (back) add('urgent', 'urgent', back + ' lead' + (back === 1 ? '' : 's') + ' returned by the rep — re-qualify or close', 'leadgen-home.html#leads');
    }).catch(() => {}));
    jobs.push(fetchFlow('getLeadgenCounts', {}, { fresh: true }).then(k => {
      if (!k || !k.success || !k.day || !k.day.working) return;
      const hour = parseInt(String(k.hour || '00:00').slice(0, 2), 10);
      if (hour < 14) return;                       // the morning is for doing, not for being nagged
      const labels = { plants: 'plants', contacts: 'contacts', introEmails: 'intro emails', followupEmails: 'follow-up emails',
                       coldCalls: 'cold calls', followupCalls: 'follow-up calls', leads: 'leads', meetings: 'meetings' };
      const behind = Object.keys(labels).filter(x => (k.quotas[x] || 0) > 0 && (k.day[x] || 0) < k.quotas[x]);
      if (behind.length) add('report', 'warn', 'Behind on ' + behind.map(x => (k.quotas[x] - k.day[x]) + ' ' + labels[x]).join(', '), 'leadgen-home.html#tiles');
    }).catch(() => {}));
  }
  // A277 — the rep's side of the hand-off: leads the lead-gen user has put in their name.
  if (isSales && session.username) {
    jobs.push(fetchFlow('getLeadgen', { entity: 'leads', handedTo: session.username, status: 'Handed Off' }).then(r => {
      const n = ((r && r.data && r.data.leads) || []).length;
      if (n) add('report', 'info', n + ' qualified lead' + (n === 1 ? '' : 's') + ' handed to you — book the presentation', 'dashboard.html#leadsForYou');
    }).catch(() => {}));
  }

  /* A390 — new announcements, and A391 — clients' plant shutdowns starting within a week. Counts only (the item text is
     HTML), kept for three minutes in this tab so a page view does not ask twice; quiet before FlowAPI 195. */
  const _cnt = (key, read) => {
    try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 180000) return Promise.resolve(c.r); } catch (e) {}
    return read().then(r => { if (r && r.success) { try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), r })); } catch (e) {} } return r; });
  };
  if (typeof postFlow === 'function') {
    jobs.push(_cnt('hx_bb_n', () => postFlow('getBulletin', { countOnly: true })).then(r => {
      const n = r && r.success ? (+r.count || 0) : 0;
      if (n) add('report', 'info', n + ' new announcement' + (n === 1 ? '' : 's') + ' on the bulletin board', 'bulletin.html');
    }).catch(() => {}));
  }
  if ((isSales || isDir || isMgmt) && typeof postFlow === 'function') {
    jobs.push(_cnt('hx_shd_n', () => postFlow('getShutdowns', { countOnly: true })).then(r => {
      if (!r || !r.success) return;
      const n = isSales ? (+r.mine || 0) : (+r.count || 0);
      if (n) add('report', 'info', n + ' client plant shutdown' + (n === 1 ? ' starts' : 's start') + ' within ' + (+r.days || 7) + ' days', 'calendar.html?view=list');   // A434 — the calendar
    }).catch(() => {}));
  }

  await Promise.all(jobs);
  return items;
}

function _flowActionIconSvg(icon) {
  return icon === 'urgent'
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    : icon === 'inventory'
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
}

// A146: the home-page "What needs you" strip. Include auth.js (already global) + call this after load.
/* A304 — the bell and the home strip both need the action list, and on every home page both asked
   within a second of each other: the cached reads deduplicated, the secured POSTs did not. One
   promise per page load; a later caller with a different session (never, in practice) recomputes. */
let _faOnce = null, _faOnceKey = '';
/* A432 — 4.4: the list is also kept for 60 seconds across pages (sessionStorage, under the flow cache's own prefix, so
   any save clears it with the rest). Moving from page to page no longer re-asks the backend for up to nine lists just
   to draw the bell; a page opened a minute later, or after a save, computes it fresh. */
const _FA_TTL = 60000;
function _faCacheKey(key) { return 'flowCache:actions:' + key; }
function flowComputeActionsOnce(session) {
  const key = String((session && (session.username || session.name)) || '');
  if (!_faOnce || _faOnceKey !== key) {
    _faOnceKey = key;
    let hit = null;
    try { hit = JSON.parse(sessionStorage.getItem(_faCacheKey(key)) || 'null'); } catch (e) { hit = null; }
    if (hit && Array.isArray(hit.items) && Date.now() - Number(hit.at || 0) < _FA_TTL) _faOnce = Promise.resolve(hit.items);
    else _faOnce = flowComputeActions(session).then(items => {
      try { sessionStorage.setItem(_faCacheKey(key), JSON.stringify({ at: Date.now(), items: items })); } catch (e) {}
      return items;
    }).catch(() => []);
  }
  return _faOnce;
}
/** A323 — something changed (a collection arrived): recompute the list, then the bell and any strip. */
function flowRefreshActions(stripId) {
  _faOnce = null;
  try { sessionStorage.removeItem(_faCacheKey(_faOnceKey)); } catch (e) {}   // A432 — the minute's copy goes too
  loadNotifications();
  if (stripId && document.getElementById(stripId)) flowActionsStrip(stripId);
}

async function flowActionsStrip(containerId, opts) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const session = getSession();
  if (!session) { el.style.display = 'none'; return; }
  el.innerHTML = '<div class="fa-loading">Loading your action items…</div>';
  let items = [];
  try { items = await flowComputeActionsOnce(session); } catch (e) { items = []; }
  if (document.getElementById('hxBoard')) items = items.filter(n => n.link !== 'bulletin.html');   // A390 — the board above already says so
  if (!items.length) {
    el.innerHTML = '<div class="fa-empty">You\'re all caught up — nothing needs your action right now.</div>';
    return;
  }
  /* A432 — 4.2: on a home that asks for it (accounting first), each line is a count, an amount and one button that opens
     the list already filtered: "10 receivables past due · ₱1,734,452.48 · Collect". The row stays one link. */
  if (opts && opts.rich) {
    const peso = v => '₱' + (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const tail = n => (window.hxSkinOn && typeof ledgerTaskTail === 'function') ? ledgerTaskTail(n)
      : (Number(n.amt) > 0 ? `<span class="fa-amt">${peso(n.amt)}</span>` : '') + `<span class="fa-verb">${hxEsc(n.act || 'Open')}</span>`;
    el.innerHTML = `<div class="fa-list fa-rich">${items.map(n => `
    <a href="${n.link}" class="fa-row" data-tone="${n.tone || 'neutral'}"><span class="fa-ico" data-tone="${n.tone || 'neutral'}">${_flowActionIconSvg(n.icon)}</span><span class="fa-text">${n.text}</span>${tail(n)}</a>`).join('')}</div>`;
    return;
  }
  // A289 — classed rows on a tone; the stylesheet paints them, so every page and both themes agree.
  el.innerHTML = `<div class="fa-list">${items.map(n => `
    <a href="${n.link}" class="fa-row" data-tone="${n.tone || 'neutral'}"><span class="fa-ico" data-tone="${n.tone || 'neutral'}">${_flowActionIconSvg(n.icon)}</span><span class="fa-text">${n.text}</span>${window.hxSkinOn && typeof ledgerTaskTail === 'function' ? ledgerTaskTail(n) : ''}</a>`).join('')}</div>`;
}

async function loadNotifications() {
  const list = document.getElementById('notifList');
  if (!list) return;
  list.innerHTML = '<div class="notif-empty">Loading...</div>';

  const session = getSession();
  if (!session) return;
  // Rebuilt on FlowAPI (the old production Code.gs GET bell 404'd for every role). Pages without
  // flow-api.js show "No notifications" — no failing network calls. Shared with the home strip.
  let notifications = [];
  try { notifications = await flowComputeActionsOnce(session); } catch (e) { notifications = []; }

  // Update badge
  const badge = document.getElementById('notifBadge');
  if (badge) {
    if (notifications.length > 0) {
      badge.style.display = 'flex';
      badge.textContent = notifications.length;
    } else {
      badge.style.display = 'none';
    }
  }

  // Render
  if (notifications.length === 0) {
    list.innerHTML = '<div class="notif-empty">No notifications</div>';
    return;
  }
  list.innerHTML = notifications.map(n =>
    `<a href="${n.link}" class="notif-row" data-tone="${n.tone || 'neutral'}"><span class="notif-ico" data-tone="${n.tone || 'neutral'}">${_flowActionIconSvg(n.icon)}</span><span class="notif-text">${n.text}</span></a>`
  ).join('');
}

// Auto-load notification badge count on page load
setTimeout(() => { loadNotifications(); }, 2000);

/* A390 — the A258 memo popup (switched off since then, its "Mark as read" kept only in this browser) is gone with HR Memos:
   announcements now live on the bulletin board (bulletin.html, the card on each home), where "Got it" is recorded. */
