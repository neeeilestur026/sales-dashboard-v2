/* ═══════════════════════════════════════════════
   flow-api.js — client for the Accounting Process Flow backend (FlowAPI.gs)
   Separate from api.js so the new modules use their OWN Apps Script + Sheet,
   while login/existing pages keep using APPS_SCRIPT_URL.
   ═══════════════════════════════════════════════ */

// ─── Configuration ───────────────────────────────
/* A432 — the browser no longer holds the backend's /exec address. Every read goes to the portal's own /flow/read,
   which checks the login session and asks FlowAPI with the server's secret; every write goes to /flow/secure. The
   address used to sit here, in every page, and the backend answered any read made with it. */
const FLOW_API_URL = '/flow/read';

function _flowConfigured() {
  return FLOW_API_URL && FLOW_API_URL.indexOf('REPLACE_WITH') !== 0;
}

// Apps Script intermittently bounces a request to a one-time googleusercontent URL that can
// momentarily return 404/429/5xx (or the network blips) under load. These are transient — retry them.
function _flowTransient(status) { return status === 404 || status === 408 || status === 429 || status >= 500; }
function _flowSleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Read cache ─────────────────────────────────
// Apps Script GETs take 1–3s each and every page re-fetched everything on load. Reads are cached in
// sessionStorage for a short TTL (so navigating between pages reuses fresh data) and concurrent
// identical GETs share one in-flight promise (navbar notifications + page body often overlap).
// Any successful postFlow MUTATION clears the whole cache — "save → refresh list" always sees fresh data.
const _FLOW_CACHE_TTL = 60000;                 // 60s
const _FLOW_CACHE_PREFIX = 'flowCache:';
const _flowInflight = {};                      // key -> Promise (page-lifetime)

function _flowCacheGet(key) {
  try {
    const raw = sessionStorage.getItem(_FLOW_CACHE_PREFIX + key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || (Date.now() - obj.t) > _FLOW_CACHE_TTL) { sessionStorage.removeItem(_FLOW_CACHE_PREFIX + key); return null; }   // A304: expired → gone
    return obj.data;
  } catch (e) { return null; }
}
function _flowCacheSet(key, data) {
  try { sessionStorage.setItem(_FLOW_CACHE_PREFIX + key, JSON.stringify({ t: Date.now(), data })); }
  catch (e) { /* quota/private mode — run uncached */ }
}
/* A428 — the last figures read, kept for the tab's session (a save does not clear them, the 60 s cache does not expire
   them) for the lists that are slow to read: shown greyed and labelled "as of …, updating" while the fresh read runs,
   never used to fill a form or to save anything. */
const _FLOW_LAST_PREFIX = 'flowLast:';
const _FLOW_LAST_ACTIONS = { getARAging: 1, getShipments: 1,
  getPaymentRequests: 1, getInvoices: 1, getCollections: 1, getAPAging: 1, getPurchaseOrders: 1, getReceiving: 1, getSalesOrders: 1 };   // A432 — 4.4
function flowLastKnown(action, params) {
  try {
    const raw = sessionStorage.getItem(_FLOW_LAST_PREFIX + new URLSearchParams(Object.assign({ action }, params || {})).toString());
    const obj = raw ? JSON.parse(raw) : null;
    return obj && obj.data && obj.data.success ? obj : null;
  } catch (e) { return null; }
}
/** Grey a list while it is the last-known copy, with "as of 10:42 · updating…" above it; stale=false puts it back. */
function flowStale(containerId, t) {
  const c = document.getElementById(containerId);
  if (!c) return;
  let note = document.getElementById(containerId + 'Stale');
  if (!t) { if (!note) return; c.classList.remove('flow-is-stale'); c.removeAttribute('aria-busy'); note.remove(); return; }
  if (!note) { note = document.createElement('div'); note.id = containerId + 'Stale'; note.className = 'flow-stale'; note.setAttribute('role', 'status'); c.parentNode.insertBefore(note, c); }
  note.textContent = 'Last known, as of ' + new Date(t).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) + ' · updating…';
  c.classList.add('flow-is-stale'); c.setAttribute('aria-busy', 'true');
}
/** A428 — a list's Refresh: past the 60 s cache, so it shows what is on the sheet now (it showed the cached copy). */
function flowRefreshList(load) { _flowCacheClear(); return load(); }
/** A428 — a list read again when its tab comes back after a minute or more away (the cache has expired by then). */
function flowKeepFresh(load) {
  let away = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { away = Date.now(); return; }
    if (away && Date.now() - away >= 60000) { try { load(); } catch (e) { /* the list says its own error */ } }
    away = 0;
  });
}

let _flowGen = 0;   // A452 — counts the saves: a read that started before a save must not be remembered, or handed out, after it
function _flowCacheClear() {
  _flowGen++; Object.keys(_flowInflight).forEach(k => { delete _flowInflight[k]; });
  if (typeof _flowDay !== 'undefined') Object.keys(_flowDay).forEach(k => { delete _flowDay[k]; });   // A447 — the director's shared reads too
  try {
    const names = [];   // A452 — collected first: the browser may reorder them after each removal, and one old list was then left behind
    for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k && k.indexOf(_FLOW_CACHE_PREFIX) === 0) names.push(k); }
    names.forEach(k => sessionStorage.removeItem(k));
  } catch (e) { /* ignore */ }
}

/** GET read-only action. Cached (60s, sessionStorage) + in-flight dedupe; retries transient failures.
 *  Pass { fresh: true } as opts to bypass the cache (manual Refresh buttons). */
/* A430 P4 — how long each call took, total and on the server (_ms, FlowAPI 208+): window.flowTimings holds the last
   30, and each is said in the browser console. Nothing is sent anywhere. */
var flowTimings = [];
function _flowTime(action, t0, data, tries) {
  try {
    const ms = Date.now() - t0, server = data && typeof data === 'object' && data._ms != null ? +data._ms : null;
    flowTimings.push({ action, ms, server, tries: tries || 1, at: new Date().toTimeString().slice(0, 8) });
    if (flowTimings.length > 30) flowTimings.shift();
    if (typeof console !== 'undefined' && console.info) {
      console.info('[flow] ' + action + ' ' + (ms / 1000).toFixed(1) + ' s' + (server != null ? ' (server ' + server + ' ms)' : '') + ((tries || 1) > 1 ? ' · ' + tries + ' tries' : ''));
    }
  } catch (e) { /* timing is never in the way */ }
}

/* A430 S4 — a save that is slow says so. The button names the stage; a trip to the server that passes 8 s says
   "Still recording…", and past 20 s a line says it is still recording and cannot save twice (every o2c save carries
   a clientRef). Only the trips are timed, never a question the person is answering. done() puts the button back. */
const FLOW_SLOW_LINE = 'Still recording. Keep this window open. It cannot save twice.';
function flowSaving(btn, opts) {   // pages guard with typeof, so a page and an older flow-api.js still save
  const o = opts || {}, words = o.words || ['Recording…', 'Still recording…'];
  const orig = btn ? btn.textContent : '';
  let shown = false;
  if (btn) { btn.disabled = true; btn.textContent = words[0]; if (btn.setAttribute) btn.setAttribute('aria-busy', 'true'); }
  const unsay = () => {
    if (!shown || !o.msg) return;
    shown = false;
    const el = document.getElementById(o.msg);
    if (el && el.textContent === FLOW_SLOW_LINE) el.style.display = 'none';
  };
  return {
    /** Name what is happening while no trip runs ("Waiting for your answers…"). */
    stage(text) { if (btn && text) btn.textContent = text; },
    /** One server trip: timed while it runs. */
    trip(promise) {
      const t1 = setTimeout(() => { if (btn) btn.textContent = words[1] || words[0]; }, 8000);
      const t2 = setTimeout(() => {
        shown = true;
        if (o.msg && typeof flowMsg === 'function') flowMsg(o.msg, FLOW_SLOW_LINE, true);
        else if (typeof window !== 'undefined' && typeof window.hxToast === 'function') window.hxToast(FLOW_SLOW_LINE, { tone: 'ok' });
      }, o.slowAfter || 20000);
      return Promise.resolve(promise).finally(() => { clearTimeout(t1); clearTimeout(t2); unsay(); if (btn) btn.textContent = words[0]; });
    },
    done(label) {
      unsay();
      if (btn) { btn.disabled = false; btn.textContent = label || orig; if (btn.removeAttribute) btn.removeAttribute('aria-busy'); }
    }
  };
}

async function fetchFlow(action, params = {}, opts = {}) {
  if (!_flowConfigured()) throw new Error('Flow backend not configured. Set FLOW_API_URL in js/flow-api.js.');
  const q = new URLSearchParams(Object.assign({ action }, params)).toString();
  if (!opts.fresh) {
    const hit = _flowCacheGet(q);
    if (hit !== null) return hit;
    if (_flowInflight[q]) return _flowInflight[q];
  }
  const gen = _flowGen;
  const run = (async () => {
    const attempts = 2, t0 = Date.now();   // A432 — the portal already asks Google twice; a third and fourth only queue
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      const ctrl = new AbortController();
      /* A270 — was 30s while postFlow already allowed 60s, and this path retries FOUR times: a read
         that takes 36s (getShipments did, before the server-side fix) was aborted and retried for two
         minutes before the page gave up, instead of simply succeeding once. Matched to postFlow. */
      const timer = setTimeout(() => ctrl.abort(), 62000);
      try {
        /* A432 — through the portal, as the signed-in person (Flask already asks Google once more on an error page).
           POST, so a long list of parameters never meets a URL length limit; the cache key is still the query string. */
        const res = await fetch(FLOW_API_URL, { method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', 'X-Session-Token': _flowSessionToken() },
          body: JSON.stringify({ action, params: Object.fromEntries(new URLSearchParams(Object.assign({}, params))) }) });   // the same strings a query string carried
        clearTimeout(timer);
        if (!res.ok) {
          let said = null;
          try { said = await res.json(); } catch (e) { /* not JSON: an outage page */ }
          if (res.status === 401 || (said && said.authError)) {
            if (typeof _handleAuthError === 'function') _handleAuthError();
            throw Object.assign(new Error((said && said.message) || 'Your session has expired — sign in again.'), { noRetry: true });
          }
          if (res.status === 400 || res.status === 403 || res.status === 504) throw Object.assign(new Error((said && said.message) || `Server responded with status ${res.status}`), { noRetry: true });
          if (_flowTransient(res.status) && i < attempts - 1) { lastErr = new Error((said && said.message) || `Server responded with status ${res.status}`); await _flowSleep(600 * (i + 1)); continue; }
          throw new Error((said && said.message) || `Server responded with status ${res.status}`);
        }
        const data = await res.json();
        /* A191: opts.noStore skips the sessionStorage write. Used where a caller needs a payload
           that carries fields the viewer may not see — admin reads getPricingRequests for six
           harmless columns, and without this the commission and margin would sit in their browser
           storage for 60s and survive navigation. It stays in memory for the call's lifetime;
           sealing that needs a role-aware projection on the server. */
        _flowTime(action, t0, data, i + 1);   // A430 P4
        if (!opts.noStore && gen === _flowGen) _flowCacheSet(q, data);
        if (!opts.noStore && _FLOW_LAST_ACTIONS[action] && data && data.success) {   // A428
          try { sessionStorage.setItem(_FLOW_LAST_PREFIX + q, JSON.stringify({ t: Date.now(), data })); } catch (e) { /* too big: no last-known copy */ }
        }
        return data;
      } catch (e) {
        clearTimeout(timer);
        if (e && e.noRetry) throw e;
        lastErr = (e.name === 'AbortError') ? new Error('Request timed out.') : new Error(e.message || 'Unable to reach the flow backend.');
        if (i < attempts - 1 && e.name !== 'AbortError') { await _flowSleep(600 * (i + 1)); continue; }
        throw lastErr;
      }
    }
    throw lastErr || new Error('Unable to reach the flow backend.');
  })();
  _flowInflight[q] = run;
  try { return await run; }
  finally { if (_flowInflight[q] === run) delete _flowInflight[q]; }
}

/** POST mutation. Items/objects are JSON-stringified by the caller as needed. */
function _flowActor() {
  try { const s = JSON.parse(localStorage.getItem('session') || '{}'); return s && s.name || ''; }
  catch (e) { return ''; }
}
function _flowActorRole() {
  try { const s = JSON.parse(localStorage.getItem('session') || '{}'); return s && s.role || ''; }
  catch (e) { return ''; }
}

/** One-shot idempotency token for a form submission — send as `clientRef` on create-mutations so a
 *  transport retry can never double-write (the backend dedupes on it). */
function flowClientRef() {
  return 'CR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

// Updates/deletes/status-sets rewrite the same row and the bulk importers dedupe server-side, so
// repeating them is harmless. Creates/appends (create*/add*/log*/record*) are NOT safe to repeat
// unless they carry a clientRef the backend dedupes on.
function _flowIdempotentAction(action) {
  return /^(update|delete|set|save|approve|reject|submit|verify|advance|reclassify|match|reset|backfill|fill|import|send)/.test(action);
}

/* A158 — actions that decide or move money go through the Flask server, which validates the login
   session and stamps the caller's REAL role before forwarding. Sending actorRole from here was only
   ever advisory: the browser could claim any role it liked. Keep this list in step with SECURED_ACTIONS
   in blueprints/flow.py and _SECURED in FlowAPI.gs. */
const FLOW_SECURED_ACTIONS = [
  // AS-2 — every FlowAPI mutation plus the identity-scoped reads; mirrors _SECURED in FlowAPI.gs
  // and SECURED_ACTIONS in blueprints/flow.py (tests/audit/registration.js pins all three).
  'addDocument', 'addExpense', 'addInventoryItem', 'adjustCommissionRequest', 'advanceShipmentStage',
  'applyInvoiceVatRepair', 'approveCommissionRequest', 'approvePO', 'approvePaymentRequest', 'approveQuotation',
  'approveTravelReplenishment', 'approveWeeklyItinerary', 'attachOrphanToSO', 'backfillItemIds', 'backfillMigratedRecords',
  'backfillMissingAR', 'backfillPdfDocuments', 'backfillShipments', 'buildDriveSkeleton', 'buildDriveSkeletonAll',
  'classifyInventory', 'cleanupLegacyFolders', 'cleanupLegacyFoldersApply', 'clearCommissionDemo', 'closeHire',
  'closeQuotation', 'correctCollection', 'createCommissionRequest', 'createHire', 'createInvoice',
  'createPaymentRequest', 'createPricingRequest', 'createPurchaseOrder', 'createQuotation', 'createQuotationFromPR',
  'createReceiving', 'createSalesOrder', 'deleteAPEntry', 'deleteClient', 'deleteClientVisit',
  'deleteCommissionRate', 'deleteCommissionRequest', 'deleteDocument', 'deleteExpense', 'deleteInventoryItem',
  'deleteLeadgenRecord', 'deleteMarketingRecord', 'deleteMigratedRecords', 'deletePaymentRequest', 'deletePurchaseOrder',
  'deleteQuotation', 'deleteSalesCall', 'deleteSalesOrder', 'deleteSupplier', 'deleteTravelReplenishment',
  'deleteWeeklyItinerary', 'dismissQuotationEmail', 'dispatchHireUnit', 'getCommissionClaimable', 'getCommissionRequests',
  'getTravelFloats', 'getTravelReceipts', 'getTravelReplenishments', 'importCollections', 'importExpenses',
  'importInventory', 'importPricingSubmissions', 'importSOCostDetails', 'importSalesOrders', 'linkQuotationEmail',
  'logClientVisit', 'logSalesCall', 'markCommissionReleased', 'markPaymentRequestPaid', 'matchSupplierTypes',
  'reclassifyExpenses', 'recordCollection', 'rejectCommissionRequest', 'rejectMgmtPricing', 'rejectPO',
  'rejectPaymentRequest', 'rejectQuotation', 'rejectTravelReplenishment', 'rejectWeeklyItinerary', 'renameInvoice',
  'renameSalesOrder', 'reopenQuotation', 'reorderQuotationItems', 'requestTravelFloatCash', 'resetSequenceCounters',
  'returnHireUnit', 'reverseReceiving', 'reviewDailyReport', 'reviseCommissionRequest', 'revisePaymentRequest',
  'reviseQuotation', 'reviseTravelReplenishment', 'reviseWeeklyItinerary', 'runDriveMigration', 'runDriveMigrationAll',
  'runPricingRequestOwnerBackfill', 'runQuotationOwnerBackfill', 'runQuotationSentAtBackfill', 'saveClient', 'saveDailyNote',
  'getProofReports', 'saveProofReport', 'submitProofReport',   // A347 / A348 — the private sales daily report (a trial)
  'archiveClientBookClient', 'getClientBook', 'saveClientBookClient', 'setClientBookStatus',   // A350 — the Client Book trial
  'linkClientBookRecords', 'unlinkClientBookRecord',   // A360 — connecting old PRs and quotations to a client
  'saveClientBookNames', 'getOrderQuotationLinks', 'linkOrderQuotations',   // A407 — other spellings; orders to their quotations
  'cancelVisitPlan', 'decideVisitPlans', 'getVisitPlans', 'markVisitPlanDone', 'saveVisitPlan', 'submitVisitPlans',   // A369 — client visits
  'saveLeadgenRecord', 'saveMarketingRecord', 'savePOPDF', 'savePRPDF', 'savePaymentRequestPDF',
  'savePfInquiry', 'saveQuotationPDF', 'saveSOCostDetails', 'saveSONotes', 'saveSupplier',
  'saveTravelPDF', 'saveTravelReplenishment', 'saveWeeklyItinerary', 'seedClientAliases', 'seedCommissionDemo',
  'sendQuotation', 'setCollectionMeta', 'setCommissionRate', 'setFlowDriveFolder', 'setFlowSettings',
  'setMgmtPricing', 'setOpeningBalance', 'setPricingRequestSalesperson', 'restorePricingRequest', 'setQuotationEmailReply', 'setQuotationFollowUp',
  'setQuotationSalesperson', 'setSOSupplierType', 'setTravelFloat', 'setupFlowDrive', 'snoozeQuotation',
  'setQuotationResult',   // A382 — quotation status
  'getCollectionBook', 'saveCollectionDetails',   // A384 — collection details
  'getItemBook', 'getItemCard', 'getItemHistory', 'getItemPhotos', 'saveItemDetails',   // A387 — the Item Book
  'getBulletin', 'getBulletinFile', 'saveBulletin', 'archiveBulletin', 'ackBulletin', 'previewBulletinMemos', 'importBulletinMemos',   // A390
  'getShutdowns', 'saveShutdown', 'archiveShutdown',   // A391 — the shutdown calendar
  'getDirectorDay',   // A447 — the director's home in small reads
  'getQuotationVersions', 'getQuoteForm', 'saveQuotationChange', 'takeBackQuotation', 'saveBrandWarranty',   // A452 — the quotation page
  'getAdminDay',   // A451 — admin's home in small reads
  'getClientDay', 'checkClientDay', 'saveClientDay', 'logClientDay', 'undoClientDay',   // A438 — clients for today
  'getCalendar',   // A434 — the calendar
  'getFollowUpGuide', 'setFollowUpPlan',   // A393 — the follow-up guide
  'getSalesPlan', 'getSalesActivity', 'saveSalesPlanTarget', 'saveSalesPlanAccount', 'saveSalesOpp', 'archiveSalesOpp',   // A403 — the Sales plan
  'getClientHubSales', 'saveClientHubTier',   // A404 — the client hub's sales view
  'getClientHub', 'getClientHubFile', 'saveClientAccred', 'saveClientAccredFile', 'archiveClientAccredFile',   // A396 — the client information hub
  'getCandidateEvals', 'getCandidateEvalFile', 'saveCandidateEval', 'archiveCandidateEval',   // A400 — recruitment evaluation forms
  'submitCommissionRequest', 'submitDailyReport', 'submitForPricing', 'submitPOApproval', 'submitPaymentRequest',
  'submitQuotationApproval', 'submitTravelReplenishment', 'submitWeeklyItinerary', 'unlinkQuotationEmail', 'updateAPAging',
  'updateARAging', 'updateCommissionRequest', 'updateExpense', 'updateInventoryItem', 'updatePRSourcing',
  'updatePaymentRequest', 'updatePurchaseOrder', 'updateQuotation', 'updateSalesOrder', 'updateShipment',
  'verifyReturnToSales', 'voidCollection', 'voidInvoice', 'retireDuplicateReceivables',
  'removeReceivable',   // A342
  'restateAPPaid',   // A372 — a director correction
  'setOrderMode', 'setPeriodLock',   // A426 — the director: an order's way, the month lock
  'createShipment', 'voidShipment', 'deleteShipment', 'createDelivery', 'voidDelivery',   // A426 B
  'setInvoiceReceived', 'previewDueDates',   // A426 D4
  'getBankDetails',   // A432 — whole account numbers, paying roles only
  'getClientReview', 'previewClientMerge', 'getReviewLists',   // A432 — secured reads
  'mergeClientNames', 'undoClientMerge',   // A432 — the client master
  'previewInvoiceCost',   // A427 F2 — a read, secured
  'recordCashPurchase',   // A426 F3
  'recordCollectionBatch', 'recordCustomerAdvance', 'applyCustomerAdvance', 'voidCustomerAdvance',   // A426 G
  'previewCleanup', 'applyCleanup', 'undoCleanup', 'getCleanups',   // A426 section 6
  'archiveSupplierBookSupplier', 'getSupplierBook', 'importSupplierBookHistory', 'importSupplierBookList', 'mergeSupplierBookSupplier', 'saveSupplierBookSupplier',   // A374 — the supplier list
  // A316 — the warehouse scanner (scan.html)
  'dispatchByScan', 'linkBarcode', 'receiveByScan', 'saveScanCount', 'uploadScanPhoto', 'setItemTracking', 'registerAssets', 'returnByScan', 'ensureItemLabels', 'logLabelPrint', 'getScanContext', 'getScanLookup', 'getLabels', 'getStockInOptions', 'getScanPhotos', 'createItemByScan', 'saveAccount', 'saveAccountRule', 'resolveBooksInboxItem', 'getBooksCoverage', 'syncBooks', 'ingestBookEvents', 'getBooksStatus', 'getAccounts', 'getAccountRules', 'getTaxCodes', 'getGLEntries', 'getGLTrialBalance', 'getBooksInbox', 'recordFieldCollection', 'recordNotCollected', 'acknowledgeFieldCollection', 'undoFieldCollection', 'uploadCollectionPhoto', 'getCollectorQueue', 'getFieldCollectionNotices',
  // A325 — the commission reads that carried every rep's pay to an unsigned GET
  'getCommissionPayoutReport', 'getCommissionPreview', 'auditCommissionIntegrity', 'getCommissionRates', 'previewCommissionAttribution',
  // A331 — the Month check (orders, invoices, receivables, payments and the overrides used)
  'getMonthCheck', 'getPaymentGuide',
  // A338 — website requests: visitors' personal data, admin / director only
  'getWebRequests', 'collectWebsiteRequestsNow', 'convertWebRequest', 'setWebRequestStatus', 'eraseWebRequest',
  // A340 — the director's pricing engine
  'peGetTables', 'peSaveTables', 'peSetApprovalCode', 'peSaveRecord', 'peListRecords', 'peGetRecord',
];
function _flowIsSecured(action) { return FLOW_SECURED_ACTIONS.indexOf(action) !== -1; }

/* A224 — who releases the money for a given payment method.
 *
 *     telegraphic transfer  →  accounting or admin
 *     everything else       →  the director
 *
 * The exact mirror of _PR_ACCOUNTING_PAY_METHODS / _prPayOwner in FlowAPI.gs, and it has to stay
 * exact: this decides whether the Mark Paid button is drawn, while the server decides whether the
 * payment is accepted. Disagreement shows a button that is refused, or hides one from the person
 * whose job it is. tests/flow/pay-ownership.js lifts BOTH copies and compares them method by method.
 *
 * A158's version returned a single role and had the rule inverted (director = bank/online). It lived
 * in three copies; this is the one, read by prPayActions, the Action Center and the pay dialog. */
const FLOW_ACCOUNTING_PAY_METHODS = ['telegraphic transfer'];
function flowPayOwner(method) {
  return FLOW_ACCOUNTING_PAY_METHODS.indexOf(String(method || '').trim().toLowerCase()) !== -1
    ? ['accounting', 'admin'] : ['director'];
}
/** Does `role` release this payment method? The question every call site actually asks. */
function flowPayOwns(method, role) { return flowPayOwner(method).indexOf(String(role || '')) !== -1; }
/** "accounting or admin" / "the director" — for telling someone why a button is not theirs. */
function flowPayOwnerLabel(method) {
  const o = flowPayOwner(method);
  return o.length > 1 ? o.slice(0, -1).join(', ') + ' or ' + o[o.length - 1] : 'the ' + o[0];
}

/* A225 — ONE PAYMENT REQUEST PER PURCHASE ORDER, the browser's copy.
 *
 * Mirrors FLOW_PR_PER_PO / _PR_DEAD_STATUSES / _prPerPOProblem in FlowAPI.gs. The server decides
 * whether the request is ACCEPTED; this decides whether the form is drawn as usable. A divergence
 * either shows a Save button the server refuses, or disables one for work that would have been fine.
 * tests/flow/pr-per-po.js lifts BOTH copies and compares their ANSWERS case by case — two lists can
 * agree with each other and both be wrong.
 *
 * 'live' — Draft / any Pending* / Approved stand against the PO. Paid and Rejected do not, which is
 *          what keeps 50% DP → Balance working. */
const FLOW_PR_PER_PO = 'live';                     // 'live' | 'ever'
const FLOW_PR_DEAD_STATUSES = ['Rejected', 'Paid'];
const FLOW_PR_DEAD_EVER = ['Rejected'];

/** rows: [{prNo, status}] already scoped to one PO and excluding the record being edited.
 *  Returns '' when a new request may be raised, else the reason, naming the request in the way. */
function flowPRPerPOProblem(poNo, rows) {
  const dead = FLOW_PR_PER_PO === 'ever' ? FLOW_PR_DEAD_EVER : FLOW_PR_DEAD_STATUSES;
  const live = (rows || []).filter(r => dead.indexOf(String(r.status || 'Draft') || 'Draft') === -1);
  if (!live.length) return '';
  const names = live.map(r => `${r.prNo} (${r.status})`).join(', ');
  return FLOW_PR_PER_PO === 'ever'
    ? `${poNo} already has a payment request — ${names}. One purchase order carries one payment request.`
    : `${poNo} already has a payment request in progress — ${names}. Finish ${live[0].prNo} `
      + `(approve and pay it, or reject it), Revise it, or delete it if it was raised by mistake.`;
}

function _flowSessionToken() {
  try { const s = JSON.parse(localStorage.getItem('session') || '{}'); return (s && s.token) || ''; }
  catch (e) { return ''; }
}

/** Route a secured mutation through Flask. Identity is resolved server-side, so actorName/actorRole
 *  are not sent — anything this function passed would be discarded anyway. */
/* A430 S4 — saves the server can never record twice: a repeat with the same clientRef answers the first record
   (FlowAPI _refSeen). When Google takes longer than Flask waits (60 s), the page asks once more with the same
   clientRef instead of leaving the person with "check before trying again". */
const FLOW_REF_DEDUPED = ['createReceiving', 'createInvoice', 'createDelivery', 'createShipment', 'recordCollection', 'recordCollectionBatch',
  'recordCustomerAdvance', 'recordCashPurchase', 'createSalesOrder', 'createPurchaseOrder', 'createPaymentRequest'];
async function _postFlowSecured(action, params) {
  const token = _flowSessionToken(), t0 = Date.now();
  const again = !!(params && params.clientRef) && FLOW_REF_DEDUPED.indexOf(action) !== -1;
  let res, data, tries = 0;
  for (;;) {
    tries++;
    res = await fetch('/flow/secure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
      body: JSON.stringify({ sessionToken: token, action: action, params: params })
    });
    try { data = await res.json(); }
    catch (e) { throw new Error('The server returned an unreadable response — refresh and check the record.'); }
    const slow = res.status === 504 || res.status === 502 || !!(data && data.timedOut);
    if (slow && again && tries < 3) { await _flowSleep(1500 * tries); continue; }
    break;
  }
  _flowTime(action, t0, data, tries);
  if (tries > 1 && data && data.success) { data._slow = true; data.message = (data.message ? String(data.message).replace(/\s*$/, '') + ' ' : 'Recorded. ') + 'The first answer was slow.'; }
  if (!res.ok && data && data.message) throw new Error(data.message);
  /* A211 — a secured READ changes nothing, so it must not wipe everyone else's cache. The Action
     Center fires three commission reads while a dozen other jobs are filling that cache; clearing it
     on each one made the page refetch itself. Writes still clear, as they always did. */
  if (!/^get/.test(action)) _flowCacheClear();
  return data;
}

/* A231 — THE READ-ONLY DOOR.
 *
 * Management was given the operational Process Flow pages (Expenses, Suppliers, Receiving, Invoices,
 * Shipments, Collections, Clients, Sales Orders) as a VIEWER. Hiding the buttons is not the control:
 * most of those writes — addExpense, updateExpense, saveSupplier, saveClient, the receiving and
 * shipment writes — are NOT in _SECURED, so the server takes the browser's word for the caller's role.
 * For those pages the page guard was the only thing standing between management and a write, and a
 * guard that admits you is no longer a guard. So the refusal lives here, at the one door all 28 of
 * those call sites go through, where a button somebody forgot to hide cannot get past it.
 *
 * WHY A PER-PAGE FLAG AND NOT `role === 'management'`: management writes through postFlow constantly
 * on the pages they already had — approveQuotation, approvePO, approvePaymentRequest, setMgmtPricing,
 * approveWeeklyItinerary. A blanket role check would refuse their actual job. Because no pre-existing
 * page sets this flag, every surface management had before is unchanged BY CONSTRUCTION rather than
 * by audit — the flag can only affect a page that opted in.
 *
 * Set through the function, not by assigning a bare name: if flow-api.js has not loaded, a call fails
 * loudly here instead of quietly creating a global that nothing reads. `var` (not `let`) so it is a
 * window property and stays inspectable from the console during verification.
 */
/* A432 — lists carry only the last 4 digits of a bank account ('•••• 1234'). When accounting, admin or the director
   open ONE record to edit it, this swaps the box's masked value for the whole number (getBankDetails, secured, never
   cached). Anyone else keeps the last 4, and saving it back unchanged leaves the number on file as it was. */
const FLOW_BANK_FULL_ROLES = ['accounting', 'admin', 'director'];
async function flowFillFullAccount(inputId, query) {
  const el = document.getElementById(inputId);
  if (!el || String(el.value).indexOf('\u2022') === -1) return;
  let role = '';
  try { role = (JSON.parse(localStorage.getItem('session') || '{}') || {}).role || ''; } catch (e) { role = ''; }
  if (FLOW_BANK_FULL_ROLES.indexOf(role) === -1) { el.title = 'Only the last 4 digits are shown. Leave it as it is to keep the number on file.'; return; }
  const masked = el.value;
  try {
    const r = await postFlow('getBankDetails', query);
    if (r && r.success && r.accountNumber && el.value === masked) el.value = r.accountNumber;   // not if they started typing
  } catch (e) { /* keep the last 4: saving it unchanged keeps the number on file */ }
}

var _flowViewerOnly = false;
function flowSetViewerOnly(on) { _flowViewerOnly = !!on; }
function flowIsViewerOnly() { return _flowViewerOnly; }

const _flowSaving = {};   // A432 — the saves on their way, by action and values
async function postFlow(action, params = {}) {
  if (!_flowConfigured()) throw new Error('Flow backend not configured. Set FLOW_API_URL in js/flow-api.js.');
  /* Reads pass. A viewer page exists to SHOW the data, so refusing its reads would break the very
     thing the access was granted for — and a read changes nothing. Same `^get` test _postFlowSecured
     already uses at the cache-clear below, kept identical so the two cannot drift into disagreeing
     about what counts as a read. */
  if (_flowViewerOnly && !/^get/.test(action)) {
    throw new Error('Read-only view — your role (' + (_flowActorRole() || 'unknown') +
                    ') can view this page but not change it. Refused: ' + action + '.');
  }
  /* A399 — accounting may not delete any record. The rule lives in api.js (loaded on every page that
     loads this file); Flask's /flow/secure refuses the same deletes on the server. */
  const refusedDel = (typeof hxDeleteRefusal === 'function') ? hxDeleteRefusal(action) : null;
  if (refusedDel) return refusedDel;
  if (_flowIsSecured(action)) {
    /* A432 — 4.4: no save is sent twice. The same change (same action, same values) pressed again while the first is
       still on its way gets the first one's answer instead of a second write. Reads are not held. */
    if (/^get[A-Z]/.test(action)) return _postFlowSecured(action, params);
    let key = '';
    try { key = action + '|' + JSON.stringify(params || {}); } catch (e) { key = ''; }
    if (key && _flowSaving[key]) return _flowSaving[key];
    const p = _postFlowSecured(action, params);
    if (key) { _flowSaving[key] = p; const done = () => { delete _flowSaving[key]; }; p.then(done, done); }
    return p;
  }
  /* A432 — every FlowAPI write is secured, so what is left here is a plain read sent as a POST: it goes through the
     portal's read door like any other read (never cached, as before). Nothing reaches /exec from the browser. */
  if (/^(get|preview|find|suggest|verify)[A-Z]/.test(action)) {
    const flat = {};
    Object.keys(params || {}).forEach(k => { const v = params[k]; flat[k] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : v; });
    return fetchFlow(action, flat, { fresh: true, noStore: true });
  }
  throw new Error(action + ' is not a known action. Refresh the page; if it keeps happening, tell the admin.');
}

// ─── Shared UI helpers ───────────────────────────
function flowEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function flowNum(v) { const n = parseFloat(v); return isNaN(n) ? 0 : n; }

/** The REAL inventory view: Stock items only (migrated old-system stocks, received goods, anything
 *  processed into a PO). Falls back to all items while the backend hasn't classified types yet
 *  (pre-v79), so no view ever goes blank. Quotation Catalog items live on the Inventory page. */
function flowStockItems(items) {
  const a = items || [];
  const typed = a.some(i => i && (i.type === 'Stock' || i.type === 'Catalog'));
  return typed ? a.filter(i => i && i.type === 'Stock') : a;
}
/** A449 — what is short: low is 1 to 9 left, out is none left. Real stock only (flowStockItems), one rule for the bell,
 *  admin's Home and the Inventory page. */
function flowStockShort(items) {
  const s = flowStockItems(items), of = (f) => s.filter(i => f(flowNum(i && i.balance)));
  return { low: of(b => b > 0 && b < 10), out: of(b => b <= 0) };
}

/* ── A449 — who has to do what next, one rule each. The bell (auth.js flowComputeActions) counts these lists and admin's
   Home (js/admin-day-model.js) shows them, so the two never say different numbers. Pure: the rows come in, rows go out. */

/** Can someone still act on a record with this status? A delivered, closed or cancelled one has nothing left to do (A171). */
function flowActionable(status) { return !/deliver|closed|complete|cancel|void|paid|quoted|rejected/i.test(String(status || '')); }
/** More than `days` old. A record nobody touched for months is history, not a task (A171). */
function flowStale(d, days, today) {
  if (!d) return false;
  const then = new Date(flowDate(d)), now = new Date(today || flowToday());
  return !isNaN(then) && !isNaN(now) && (now - then) / 86400000 > days;
}
/** Past due only when a due date is set and is before today. */
function flowPastDue(d, today) { const s = d ? flowDate(d) : ''; return !!s && s < (today || flowToday()); }
/** Receivables or payables that are open and past due. */
function flowLateRows(rows, today) { return (rows || []).filter(a => String((a && a.status) || '').toLowerCase() !== 'paid' && flowPastDue(a.dueDate, today)); }

/** Where the orders wait: no purchase order yet (up to 60 days old), bought but not received (120), received but not invoiced
 *  (120). o.admin, who raises them: an order already received or invoiced was filled from stock and needs none, and one whose
 *  only purchase order was rejected still does. */
function flowOrderSteps(sos, pos, recs, invs, today, o) {
  const admin = !!(o && o.admin);
  const hasPO = {}, received = {}, rcSO = {}, invSO = {};
  (pos || []).forEach(p => { if (p.soNo && !(admin && p.status === 'Rejected')) hasPO[String(p.soNo)] = true; });
  (recs || []).forEach(m => { if (m.poNo) received[String(m.poNo)] = true; if (m.soNo) rcSO[String(m.soNo)] = true; });
  (invs || []).forEach(v => { if (v.soNo) invSO[String(v.soNo)] = true; });
  return {
    noPO: (sos || []).filter(s => !hasPO[String(s.soNo)] && flowActionable(s.status) && !flowStale(s.date, 60, today) && !(admin && (rcSO[String(s.soNo)] || invSO[String(s.soNo)]))),
    notReceived: (pos || []).filter(p => (p.status === 'Approved' || p.status === 'Sent') && !received[String(p.poNo)] && !flowStale(p.date, 120, today)),
    notInvoiced: (sos || []).filter(s => rcSO[String(s.soNo)] && !invSO[String(s.soNo)] && !flowStale(s.date, 120, today)),
    received
  };
}

/** Admin's part of the pricing requests: to source, priced and to check, checked and to quote. An archived one is nobody's work. */
function flowPriceQueue(prs) {
  const live = (prs || []).filter(p => p && !p.archived), of = (...st) => live.filter(p => st.indexOf(p.status) >= 0);
  return { source: of('Requested', 'Sourcing'), check: of('Mgmt Priced'), quote: of('Returned to Sales', 'Partly Quoted') };
}

/** The payment requests waiting on a role: to approve at its step, and approved ones it releases itself (flowPayOwns). */
function flowPaymentQueue(prs, role) {
  const mine = {
    admin: p => p.status === 'Pending Admin' || p.status === 'Pending Accounting',
    management: p => p.status === 'Pending Management' || (p.status === 'Pending Final' && !p.mgmtApprovedBy),
    director: p => p.status === 'Pending Director' || (p.status === 'Pending Final' && !p.dirApprovedBy)
  }[role] || (() => false);
  return { approve: (prs || []).filter(mine), pay: (prs || []).filter(p => p.status === 'Approved' && flowPayOwns(p.paymentMethod, role)) };
}

/** A421 — the currency a payment request's Amount is really in. A222 raises a foreign request in the supplier's
 *  currency, but older ones (live: PRF-2026-93 EUR, -94 USD, -113 AED) hold the PESO figure under the foreign code:
 *  their peso estimate equals the amount exactly, which no real exchange rate gives. Those read as pesos. */
function flowPrAmountCur(r) {
  const cur = String((r && r.currency) || 'PHP').toUpperCase();
  if (cur === 'PHP') return 'PHP';
  const amt = flowNum(r.amount), est = flowNum(r.amountPHPEst);
  return est > 0 && Math.abs(amt - est) < 0.01 ? 'PHP' : cur;
}
function flowMoney(v, cur) {
  const sym = { PHP: '₱', USD: '$', EUR: '€', SGD: 'S$', AUD: 'A$', JPY: '¥', GBP: '£', AED: 'AED ' };
  return (sym[cur] || (cur ? cur + ' ' : '')) + flowNum(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** True when the DEPLOYED FlowAPI is at least version n. The Apps Script backend is redeployed by
 *  hand, so a feature can be live in the front-end before its actions exist — an unknown action
 *  answers HTTP 200 with {success:false}, never a throw. Memoized; false on any error. */
/* ── A209/A211: WHO is the commission feature open to yet? ──────────────────
   NOT a version gate, deliberately. The commission pages gate on flowVersionAtLeast(112) and the
   email tracker needs 113 — the same paste — so deploying the tracker would have switched
   commissions on with it, and every "not switched on yet" message in those files would have become
   unreachable at exactly the moment it was needed. "Is this feature finished" and "which backend is
   deployed" stopped being the same question, so they get different mechanisms.

   A211 turns A209's boolean into a ROLE LIST. Launching a feature that decides what people are paid
   should not be all-or-nothing: the two people validating it use it for real while sales keep the
   coming-soon panel. An EMPTY array is A209's full hold, one edit away; adding 'sales' is the launch.

   Synchronous and local on purpose: no fetch, no promise, no window where half the page has decided
   one way and half the other.

   A212 — back to EMPTY. Director and management walked the whole chain on demo data and the feature
   is fine; it goes back behind the hold until launch, because a half-open feature that decides pay
   is worse than a closed one. Nothing else from A211 was rolled back — every access-control fix
   stays, and re-opening is one word in this array plus one in _COMM_ROLES.

   A233 — LAUNCHED. All three roles, on the director's instruction. Sales reps can now file
   commission requests that decide what they are paid.

   THIS HALF DOES NOTHING ON ITS OWN. _COMM_ROLES in apps-script/FlowAPI.gs is the half that lets an
   action through, and it only takes effect once FlowAPI.gs is pasted AND redeployed as a new version.
   Until that happens the pages open and every commission action is refused server-side — the same
   safe failure direction the hold always had, but a broken-looking one, so the paste is not optional.

   TO CLOSE AGAIN: empty this array and _COMM_ROLES. Note that closing after launch is NOT free the
   way it was before — reps will have in-flight requests, and a closed feature strands them where
   they stand rather than losing them. */
const FLOW_COMMISSIONS_ROLES = ['director', 'management', 'sales'];

/** Is the commission feature open to this role? Mirrors _COMM_ROLES in FlowAPI.gs. */
function flowCommissionsLiveFor(role) {
  return FLOW_COMMISSIONS_ROLES.indexOf(String(role || '').trim().toLowerCase()) !== -1;
}

/** The same question where no session object is to hand — renderFlowNav is injected on 20 pages and
 *  knows nothing about who is looking at it. Reads the stored session directly. */
function flowCommissionsLive() {
  try { return flowCommissionsLiveFor(JSON.parse(localStorage.getItem('session') || '{}').role); }
  catch (e) { return false; }
}

/* A210 — the commission ladder, in the Statement of Account's own order and wording.
   Printed identically on the rep's claim, both approval panels and the payout report, so the screen
   and a printed SOA can be read side by side without translating between them. Plain text, because
   three of the four callers are alert() panels. */
function flowCommissionLadder(x, indent) {
  const p = (v) => flowMoney(v, 'PHP');
  const i = indent || '';
  const L = [];
  L.push(i + 'Collected Amount        ' + p(x.base));
  if (flowNum(x.poAmount)) {
    L.push(i + 'Less 12% VAT            −' + p(x.vatDeduction));
    L.push(i + 'Less local tax 3%       −' + p(x.localTax));
  }
  L.push(i + 'Net of Taxes            ' + p(x.netOfTaxes));
  L.push(i + 'Commission @ ' + flowNum(x.rate) + '%'.padEnd(4) + '     ' + p(x.amount));
  if (flowNum(x.commissionEwt)) L.push(i + 'Less 1% withholding     −' + p(x.commissionEwt));
  if (flowNum(x.adjustment)) {
    const a = flowNum(x.adjustment);
    L.push(i + 'Adjustment              ' + (a < 0 ? '\u2212' + p(-a) : p(a)));
  }
  L.push(i + 'NET PAYABLE             ' + p(x.netPayable));
  if (x.ladderEstimated) {
    L.push(i + '(the tax deductions were estimated — this sales order carries no value)');
  }
  return L.join('\n');
}

/** The muted "Soon" tag on a menu entry for a feature that is visible but not open yet. */
function flowSoonTag() {
  return ' <span class="soon-tag">SOON</span>';
}

/** One panel, used by all three commission screens, so the promise is worded once. */
function flowComingSoonHtml(title, body) {
  return `<div class="flow-soon">
      <div class="flow-soon-t">${title} — coming soon</div>
      <p class="flow-soon-p">${body}</p>
      <p class="flow-soon-dim">We are still building this. Nothing you do elsewhere is affected.</p>
    </div>`;
}

let _flowVerPromise = null;
/** A387 — is the Item Book switched on? The FlowSettings key exists only from FlowAPI 194, so an older backend answers no
 *  and the pages show no link to a page that would only say "paste 194". */
function flowItemBookOn() {
  return fetchFlow('getFlowSettings').then(r => String(((r && r.data) || {}).itemBook || '').trim().toLowerCase() === 'on').catch(() => false);
}
/** A387 — the link to an item's card: by its id, else by the line's code and name (the card resolves it the same way). */
function flowItemCardHref(itemId, itemNo, itemName) {
  return 'item-book.html?' + (itemId ? 'id=' + encodeURIComponent(itemId) : 'no=' + encodeURIComponent(itemNo || 'N/A') + '&name=' + encodeURIComponent(itemName || ''));
}

/* ── A446 · names left out of the lists ────────────────────────────────────────────────────────────────
 * Neil, 23 Dec 2026: stop showing test, User, Rojan Leo Francisco and Jay Ralph in the daily report, team and rep lists;
 * their old records stay. FlowSettings hiddenPeople (a JSON list) replaces the four once somebody saves it, on Daily reports.
 * A name of one word ("User") hides only that exact name. A longer one also hides the same name written longer
 * ("Jay Ralph" hides "Jay Ralph Jepollo"). The last list read is kept, so a page can ask at once. */
const FLOW_HIDDEN_DEFAULT = ['test', 'User', 'Rojan Leo Francisco', 'Jay Ralph'];
let _flowHiddenNow = null;
function _flowNameKey(v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' '); }
/** A saved value ('["a","b"]') as a list; null when nothing was ever saved, so the four above stand. */
function flowHiddenParse(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.map(x => String(x == null ? '' : x).trim()).filter(Boolean) : null; } catch (e) { return null; }
}
function flowHiddenNames() {
  if (_flowHiddenNow) return _flowHiddenNow;
  let kept = null;
  try { kept = flowHiddenParse(localStorage.getItem('flow_hidden_people')); } catch (e) { /* storage off */ }
  return kept || FLOW_HIDDEN_DEFAULT;
}
function _flowHiddenKeep(list) {
  _flowHiddenNow = list || FLOW_HIDDEN_DEFAULT;
  try { if (list) localStorage.setItem('flow_hidden_people', JSON.stringify(list)); else localStorage.removeItem('flow_hidden_people'); } catch (e) { /* storage off */ }
  return _flowHiddenNow;
}
/** Read the setting (once a page unless fresh); when it cannot be read, the last known list stands. */
function flowHiddenLoad(fresh) {
  if (_flowHiddenNow && !fresh) return Promise.resolve(_flowHiddenNow);
  return fetchFlow('getFlowSettings', {}, fresh ? { fresh: true } : {}).then(r => (r && r.success !== false && r.data ? _flowHiddenKeep(flowHiddenParse(r.data.hiddenPeople)) : flowHiddenNames())).catch(() => flowHiddenNames());
}
function flowIsHidden(name, list) {
  const n = _flowNameKey(name);
  return !!n && (list || flowHiddenNames()).some(h => { const k = _flowNameKey(h); return !!k && (n === k || (k.indexOf(' ') > 0 && n.indexOf(k + ' ') === 0)); });
}
/** A list without them. of(row) gives the row's name; without it the row is the name, or a login ({fullName, name, username}). */
function flowShown(rows, of) {
  const at = of || (u => (u && typeof u === 'object' ? u.fullName || u.name || u.username : u));
  return (rows || []).filter(u => !flowIsHidden(at(u)));
}
/** Save the whole list (the director or management; the backend checks). */
async function flowHiddenSave(names) {
  const list = (names || []).map(x => String(x || '').trim()).filter((x, i, a) => x && a.findIndex(y => _flowNameKey(y) === _flowNameKey(x)) === i);
  const r = await postFlow('setFlowSettings', { settings: JSON.stringify({ hiddenPeople: JSON.stringify(list) }) });
  if (!r || !r.success) throw new Error((r && r.message) || 'The names could not be saved.');
  return _flowHiddenKeep(list);
}

/* A447 — the director's day in small reads (getDirectorDay, FlowAPI 215); A451 — and admin's (getAdminDay, 216). Home and the
   bell of every page they open share them: a part asked for twice within 45 seconds is read once, and any save drops them all
   (_flowCacheClear). A part is null when it could not be read or an older FlowAPI does not have it; the callers then read the
   whole lists as before, and the next pages do not ask that FlowAPI again for ten minutes. */
const _flowDay = {};
const _flowDayOld = {};
function _flowDayIsOld(action) {
  if (_flowDayOld[action]) return true;
  try { return Date.now() - Number(sessionStorage.getItem('hx_dayold:' + action) || 0) < 600000; } catch (e) { return false; }
}
function _flowDayRead(action, parts, o) {
  const list = String(parts).split(','), fresh = !!(o && o.fresh), now = Date.now(), none = {}, id = (k) => action + ':' + k;
  list.forEach(k => { none[k] = null; });
  if (_flowDayIsOld(action)) return Promise.resolve(none);
  const ask = list.filter(k => fresh || !_flowDay[id(k)] || now - _flowDay[id(k)].at > 45000);
  if (ask.length) {
    const p = postFlow(action, Object.assign({ parts: ask.join(',') }, fresh ? { fresh: true } : {})).then(r => {
      if (r && /unknown action|not a secured action/i.test(String(r.message || ''))) {
        _flowDayOld[action] = true;
        try { sessionStorage.setItem('hx_dayold:' + action, String(Date.now())); } catch (e) {}
      }
      return (r && r.success && r.parts) || null;
    }).catch(() => null);
    ask.forEach(k => {
      const one = { at: now, p: p.then(x => (x && x[k] && x[k].success ? x[k] : null)) };
      _flowDay[id(k)] = one;
      one.p.then(v => { if (!v && _flowDay[id(k)] === one) delete _flowDay[id(k)]; });   // a read that failed is asked again
    });
  }
  return Promise.all(list.map(k => _flowDay[id(k)].p)).then(v => { const out = {}; list.forEach((k, i) => { out[k] = v[i]; }); return out; });
}
function flowDirectorDay(parts, o) { return _flowDayRead('getDirectorDay', parts, o); }
function flowAdminDay(parts, o) { return _flowDayRead('getAdminDay', parts, o); }

/* A424 — a version read that failed is not remembered: the next ask reads again. It was kept for the page's life, so one
   dropped read hid every version-gated feature (the quotation builder's Client Book picker) until a reload. */
function flowVersionAtLeast(n) {
  if (!_flowVerPromise) {
    const p = fetchFlow('getVersion')
      .then(r => (r && r.success) ? flowNum(r.version) : 0)
      .catch(() => 0);
    _flowVerPromise = p;
    p.then(v => { if (!v && _flowVerPromise === p) _flowVerPromise = null; });
  }
  return _flowVerPromise.then(v => v >= n);
}
// Timezone-safe date → 'yyyy-MM-dd'. A plain date string passes through unchanged; a Date/ISO datetime
// is formatted in PH time (Asia/Manila) so a Manila-midnight value serialized to UTC (…T16:00Z) does NOT
// truncate to the previous day.
function flowDate(d) {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) return d.trim();
  const dt = new Date(d);
  if (isNaN(dt)) return String(d);
  try { return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); } catch (e) { return dt.toISOString().slice(0, 10); }
}

/* A326 — one person's activity (or logged calls) for a day or a run of days, in ONE read. The server
   reads its whole log for every call, so the week view's seven per-day reads plus today's queued past
   the page's minute and the day's tasks never showed. FlowAPI 167 narrows by from/to itself; an older
   one ignores them and returns the person's whole history (still cheaper there than a dated read), so
   the days are always narrowed here too. */
async function _flowUserDays(action, user, from, to, opts) {
  const hi = to || from;
  const r = await fetchFlow(action, { user, from, to: hi }, opts || {});
  const rows = ((r && r.data) || []).filter(e => { const d = flowDate(e.date); return d >= from && d <= hi; });
  return Object.assign({}, r, { data: rows });
}
function flowUserActivity(user, from, to, opts) { return _flowUserDays('getActivityLog', user, from, to, opts); }
function flowUserCalls(user, from, to, opts) { return _flowUserDays('getSalesCalls', user, from, to, opts); }

// Today's date in PH local time as 'yyyy-MM-dd' (use for date-input defaults instead of the UTC toISOString).
function flowToday() {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}
/* ── A207 salary cutoffs ────────────────────────────────────────────────────
   THE definition, hoisted here from director-home.js so there is one copy rather than two that can
   drift. _buildDateRange and _payslipPeriod there now derive from these.

     Cutoff A (1st) = 26th of the PREVIOUS month → 10th of the month
     Cutoff B (2nd) = 11th → 25th of the month

   Period keys are 'YYYY-MM-A' / 'YYYY-MM-B'. Note the authoritative bucket for a commission is
   stamped SERVER-side at approval (FlowAPI.gs _commPayoutPeriod) — these are for display and for
   the payroll grid, and the two must agree to the day. */
function flowCutoffKeyFor(d) {
  const ymd = flowDate(d || new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  let y = parseInt(ymd.slice(0, 4), 10), m = parseInt(ymd.slice(5, 7), 10);
  const day = parseInt(ymd.slice(8, 10), 10);
  if (day >= 26) { m += 1; if (m === 13) { m = 1; y += 1; } return flowCutoffKey(y, m, 'A'); }
  if (day <= 10) return flowCutoffKey(y, m, 'A');
  return flowCutoffKey(y, m, 'B');
}
function flowCutoffKey(year, month, half) {
  return year + '-' + String(month).padStart(2, '0') + '-' + half;
}
/** 'YYYY-MM-A|B' → {year, month, half, from, to, label}; nulls out on anything malformed. */
function flowCutoffRange(key) {
  const m = /^(\d{4})-(\d{2})-([AB])$/.exec(String(key || ''));
  if (!m) return { year: 0, month: 0, half: '', from: '', to: '', label: String(key || '') };
  const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), half = m[3];
  const name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'][mo - 1];
  const pad = (n) => String(n).padStart(2, '0');
  if (half === 'B') {
    return { year: y, month: mo, half: half, from: y + '-' + pad(mo) + '-11', to: y + '-' + pad(mo) + '-25',
      label: '2nd Cutoff — ' + name + ' ' + y };
  }
  let py = y, pm = mo - 1;
  if (pm === 0) { pm = 12; py -= 1; }
  return { year: y, month: mo, half: half, from: py + '-' + pad(pm) + '-26', to: y + '-' + pad(mo) + '-10',
    label: '1st Cutoff — ' + name + ' ' + y };
}
/** The cutoff after this one. '2026-08-A' → '2026-08-B' → '2026-09-A'. */
function flowCutoffNext(key) {
  const r = flowCutoffRange(key);
  if (!r.half) return '';
  if (r.half === 'A') return flowCutoffKey(r.year, r.month, 'B');
  let y = r.year, m = r.month + 1;
  if (m === 13) { m = 1; y += 1; }
  return flowCutoffKey(y, m, 'A');
}

const FLOW_CURRENCIES = ['PHP', 'USD', 'EUR', 'SGD', 'AUD', 'JPY', 'GBP', 'AED'];

/* A224 — which of those a purchase order may use, given who the supplier is.
 *
 *     'intl'   →  the foreign currencies. PHP is not offered: an international purchase is stated in
 *                 the supplier's own currency, and the peso figure is an estimate until the bank acts.
 *     'local'  →  PHP only.
 *     ''       →  everything, because the order has no supplier type and guessing is worse than
 *                 offering the full list (13 live orders are unclassified — see _soSupplierKind).
 *
 * The mirror of _poCurrencyProblem in FlowAPI.gs. This one shapes the dropdown; that one decides
 * whether the save is accepted, and it is the one that matters. */
function flowCurrenciesFor(kind) {
  if (kind === 'local') return ['PHP'];
  if (kind === 'intl') return FLOW_CURRENCIES.filter(c => c !== 'PHP');
  return FLOW_CURRENCIES.slice();
}
/** 'International' | 'Local' | anything else → the 'intl' | 'local' | '' the rules speak in. */
function flowSupplierKind(supplierType) {
  const t = String(supplierType || '').trim().toLowerCase();
  return t === 'international' ? 'intl' : (t === 'local' ? 'local' : '');
}

/** Map an approval/workflow status to a .flow-badge class + label. */
function flowStatusBadge(status) {
  const s = String(status || 'Draft');
  const k = s.toLowerCase();
  let cls = 'b-draft';
  if (k.indexOf('pending') === 0 || k === 'open') cls = 'b-pending';
  else if (k === 'approved') cls = 'b-approved';
  else if (k === 'paid') cls = 'b-paid';                                              // A156: payment settled, proof on file
  else if (k === 'rejected') cls = 'b-rejected';
  else if (k === 'not pursued' || k === 'lost' || k === 'cancelled') cls = 'b-lost';   // A152 soft-close outcomes
  else if (k === 'sent' || k === 'closed' || k === 'quoted') cls = 'b-sent';
  return `<span class="flow-badge ${cls}">${flowEsc(s)}</span>`;
}

/** Inject the flow sub-navigation into #flowNav, highlighting `active`. */
function renderFlowNav(active) {
  const links = [
    ['flow-home.html', 'Home'],
    ['flow-lifecycle.html', 'Lifecycle'],
    ['flow-accounting.html', 'Accounting'],
    ['flow-inventory.html', 'Inventory'],
    ['flow-quotations.html', 'Quotations'],
    ['flow-sales-orders.html', 'Sales Orders'],
    ['flow-purchase-orders.html', 'Purchase Orders'],
    ['flow-payment-requests.html', 'Payment Requests'],
    ['flow-commissions.html', 'Commissions'],
    ['flow-travel.html', 'Travel'],
    ['flow-ap-aging.html', 'AP Aging'],
    ['flow-payments.html', 'Payment Register'],   // A223
    ['flow-other-payables.html', 'Other Payables'],
    ['flow-receiving.html', 'Receiving'],
    ['flow-invoices.html', 'Invoices'],
    ['flow-ar-aging.html', 'AR Aging'],
    ['flow-collections.html', 'Collections'],
    ['flow-expenses.html', 'Expenses'],
    ['flow-shipments.html', 'Shipments'],
    ['flow-suppliers.html', 'Suppliers'],
    ['flow-clients.html', 'Clients'],
    ['flow-ledger.html', 'Ledger'],
    ['flow-guide.html', 'Guide'],
  ];
  const el = document.getElementById('flowNav');
  if (!el) return;
  /* A443 — the director's Apple look has no strip: his menu lists the work, and the search finds the rest (ledger-nav.js
     LEDGER_MORE). A450 — admin's too. The Classic look has no search, so it keeps the strip. */
  try {
    if (document.documentElement.getAttribute('data-look') === 'apple' && typeof ledgerMore === 'function' && ['director', 'admin'].indexOf(JSON.parse(localStorage.getItem('session') || '{}').role) >= 0) { el.innerHTML = ''; el.hidden = true; return; }
  } catch (e) { /* no session: the strip below */ }
  /* A209 — this strip is ROLE-BLIND and injected on 20 other flow pages, so an unmarked Commissions
     pill here would look live to every role no matter what the role navbars say. Easiest leak to
     miss in the whole feature. */
  /* A427 E3 — under the Apple look the sidebar is on screen from 900 px wide and already lists these pages, so the strip
     said everything twice (two rows of 23 tabs above every form). A link the person's own menu holds is marked in-rail,
     a held one is-soon, and css/apple.css hides both there: only what the menu lacks stays, under "More pages", and a
     strip with nothing left goes. Phones and the Classic look keep the whole strip. */
  let rail = null;
  try {
    const role = JSON.parse(localStorage.getItem('session') || '{}').role;
    if (role && typeof ledgerPages === 'function') rail = new Set(ledgerPages(role).map(p => p.href));
  } catch (e) { rail = null; }
  el.innerHTML = links.map(([href, label]) => {
    const soon = (href === 'flow-commissions.html' && !flowCommissionsLive()) ? flowSoonTag() : '';
    return `<a href="${href}" class="flow-tab${href === active ? ' active' : ''}${rail && rail.has(href) ? ' in-rail' : ''}${soon ? ' is-soon' : ''}">${label}${soon}</a>`;
  }).join('');
}

/** Standard toast/message into an element. */
/* A427 E4 — opts.stay: the message carries a next step ("attach the signed receipt…"), so it also comes as a toast that
   stays until it is closed, whether or not the box is in view: forms clear their box when they reset after a save. */
/* A432 — review 4.3: a message about a money record (an amount, or a PRF / INV / AR / AP / COL / EXP / PO / SO / MR / DR
   number) stays until it is dismissed: the box gets a close button, and the toast that stands in for a box out of
   sight does not fade. Other messages behave as before. */
const FLOW_MONEY_MSG = /₱|\bPHP\s?[\d,]|\b(?:PRF|INV|AR|AP|COL|EXP|PO|SO|MR|DR|SHM|JV|CV)-[0-9A-Z]/;
function flowMsg(elId, text, ok, opts) {
  const el = document.getElementById(elId);
  if (text && FLOW_MONEY_MSG.test(String(text))) opts = Object.assign({}, opts || {}, { money: true });
  if (opts && opts.stay && text) {
    try { if (typeof window !== 'undefined' && typeof window.hxToast === 'function') window.hxToast(text, { tone: ok ? 'ok' : 'warn', sticky: true }); } catch (e) {}
  }
  if (!el) return;
  // A289 — classes, not colours: .flow-msg.ok / .flow-msg.bad are painted by flow.css in both themes.
  if (el.classList) { el.classList.add('flow-msg'); el.classList.remove('ok', 'bad'); el.classList.add(ok ? 'ok' : 'bad'); }
  el.style.display = 'block';
  el.textContent = text;
  if (opts && opts.money && text && typeof document.createElement === 'function' && typeof el.appendChild === 'function') {   // A432 — stays until dismissed
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'flow-msg-x'; x.setAttribute('aria-label', 'Dismiss this message');
    x.addEventListener('click', () => { el.style.display = 'none'; el.textContent = ''; });
    el.appendChild(x);
  }
  /* A375 — the box can be out of sight (a long form scrolled away, a banner at the top of the page): then the same
     words also come as a toast (js/hx-feedback.js), so a save or a refusal is never silent. */
  try {
    if (typeof window !== 'undefined' && typeof window.hxToast === 'function' && text && !(opts && opts.stay) && !_flowInView(el)) {
      const t = window.hxFeedback && window.hxFeedback.tone ? window.hxFeedback.tone(text) : '';
      window.hxToast(text, { tone: ok ? 'ok' : (t === 'error' ? 'error' : 'warn'), sticky: !!(opts && opts.money) || undefined });
    }
  } catch (e) {}
}
/** Is an element on the screen now (laid out, and inside the window)? */
function _flowInView(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return true;
  const r = el.getBoundingClientRect(), hgt = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
  return r.height > 0 && r.bottom > 0 && r.top < hgt;
}

// ─── PDF generation helpers (Flask renders; FlowAPI stores to Drive) ─────────
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

/** Read a File as a data URL (for item images / brochures). */
/* A428 — one file onto one record, from a form that is not the Documents window (the signed receipt picked on the
   delivery form). → { ok: true } or { ok: false, message }. Never throws: the record it follows is already saved, so a
   failed upload only says "attach it again" rather than undoing anything. */
async function flowAttachFile(module, refNo, docType, file) {
  if (!file) return { ok: false, message: 'no file' };
  if (file.size > FLOW_DOC_MAX_MB * 1024 * 1024) return { ok: false, message: `"${file.name}" is larger than ${FLOW_DOC_MAX_MB} MB` };
  try {
    const base64 = String(await fileToDataURL(file)).split(',')[1] || '';
    const res = await postFlow('addDocument', { module, refNo, docType, fileName: file.name, fileBase64: base64, mimeType: file.type || 'application/octet-stream' });
    return res && res.success ? { ok: true } : { ok: false, message: (res && res.message) || 'the upload was refused' };
  } catch (e) { return { ok: false, message: e.message || 'the upload failed' }; }
}
/** A428 — a delivery's saved message once its signed receipt went up with it (or did not). */
function flowReceiptSaid(message, up) {
  const m = String(message || '');
  if (up && up.ok) return m.replace(/[:.]?\s*attach the signed receipt to it before invoicing\.?/i, ', with its signed receipt.');
  return m + ' The signed receipt did not upload (' + ((up && up.message) || 'unknown') + '): attach it again on the order sheet.';
}

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/**
 * Generate a flow PDF (route on the same Flask origin), open it, then store it to
 * Drive via FlowAPI. Returns the Drive link (or '' if Drive save was skipped/failed).
 * route: '/flow/quotation-pdf' | '/flow/po-pdf'; saveAction: 'saveQuotationPDF' | 'savePOPDF'.
 */
async function generateFlowPdf(route, payload, saveAction, idKey, idValue, fileName, opts) {
  opts = opts || {};
  // A311 — every Flask route is session-gated (A299); this helper was the one PDF path still
  // posting without the token, so Generate & Save on a purchase request answered 401 on Render.
  const res = await fetch(route, {
    method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(payload)
  });
  if (!res.ok) {
    let msg = `PDF generation failed (HTTP ${res.status})`;
    try { msg = (await res.json()).message || msg; } catch (e) {}
    throw new Error(msg);
  }
  const blob = await res.blob();
  // opts.background: save to Drive silently (no tab) — used for auto-save on record creation.
  if (!opts.background) { try { window.open(URL.createObjectURL(blob), '_blank'); } catch (e) {} }
  // A147: distinguish "backend not configured" (configured=false) from a REAL Drive-save failure
  // (saveError set). Callers previously read an empty link as "not configured" and showed a green
  // success toast while the record was stranded with no PDF Link.
  let link = '', saveError = '';
  const configured = _flowConfigured();
  if (configured) {
    try {
      const b64 = await blobToBase64(blob);
      const params = Object.assign({ pdfBase64: b64, fileName: fileName || 'document.pdf' }, opts.extra || {});
      params[idKey] = idValue;
      const save = await postFlow(saveAction, params);
      if (save && save.success) link = save.link || '';
      else saveError = (save && save.message) || 'The Drive save did not complete.';
    } catch (e) { saveError = (e && e.message) || 'The Drive save failed.'; }
  }
  return { link, saveError, configured };
}

/* A241 — the quantity-label vocabulary, in ONE place so every surface offers the same list.
   `uom` is threaded through PR -> quotation -> PDF -> sales order but was editable NOWHERE, so a
   cable priced per metre printed "PC" and commissioning days printed "PC" until someone corrected
   them through the API by hand. Grouped for the picker; the renderer prints whatever is chosen,
   verbatim and uppercase.

   NOT exhaustive and NOT enforced. A147's rule stands — a real unit that arrived from the pricing
   request is never overwritten with a guess — so the selector always keeps an off-list value and
   offers a free-text escape. This list is what makes the COMMON case one click. */
const FLOW_UOM_GROUPS = [
  ['Count',        ['PC', 'PCS', 'SET', 'SETS', 'UNIT', 'UNITS', 'LOT', 'PAIR', 'BOX', 'PACK', 'ROLL']],
  ['Length',       ['M', 'METERS', 'FT', 'KM']],
  ['Time',         ['DAY', 'DAYS', 'WEEK', 'WEEKS', 'MONTH', 'MONTHS', 'HOUR', 'HOURS']],
  ['People',       ['PERSON', 'PERSONS', 'MANDAY', 'MANDAYS']],
  ['Mass / volume',['KG', 'TON', 'LITER', 'LITERS']],
  ['Service',      ['TRIP', 'VISIT', 'JOB', 'LUMP SUM']],
];

/** Flat list of every standard label, for membership tests. */
function flowUomAll() {
  return FLOW_UOM_GROUPS.reduce((a, g) => a.concat(g[1]), []);
}

/** <optgroup> markup for a unit picker, with `current` preselected — and ADDED to the list when it
 *  is not one of ours, so opening the modal on an old line never silently rewrites its unit. */
function flowUomOptions(current) {
  const cur = String(current || '').trim();
  const esc = (typeof flowEsc === 'function') ? flowEsc : (s => String(s == null ? '' : s));
  const known = flowUomAll().some(u => u.toUpperCase() === cur.toUpperCase());
  let html = '<option value=""' + (cur ? '' : ' selected') + '>— none —</option>';
  if (cur && !known) {
    html += '<optgroup label="On this line"><option value="' + esc(cur) + '" selected>'
          + esc(cur) + '</option></optgroup>';
  }
  FLOW_UOM_GROUPS.forEach(([label, list]) => {
    html += '<optgroup label="' + esc(label) + '">'
          + list.map(u => '<option value="' + esc(u) + '"'
              + (u.toUpperCase() === cur.toUpperCase() ? ' selected' : '') + '>' + esc(u) + '</option>').join('')
          + '</optgroup>';
  });
  return html + '<option value="__custom__">Custom…</option>';
}

/** Remember / restore PDF document-field defaults in localStorage. */
function flowLoadDefaults(key) {
  try { return JSON.parse(localStorage.getItem('flowpdf_' + key) || '{}'); } catch (e) { return {}; }
}
function flowSaveDefaults(key, obj) {
  try { localStorage.setItem('flowpdf_' + key, JSON.stringify(obj)); } catch (e) {}
}

/* ════════════════════════════════════════════════════════════════════════════
   A181 — a pricing request's per-item breakdown, for display.

   Two pages rendered the pricing history detail (flow-pricing-request.js phDetailHtml and
   management-flow.js mfPricingDetail) and BOTH did the same thing: if a saved engine breakdown
   existed they rendered only its rows and never looked at the request's items. So a request whose
   breakdown covers fewer lines than it has items showed only those lines — PR-202607-210 displayed
   1 of its 5 items, because a later re-price saved the engine with a single row and
   setMgmtPricing replaced the whole breakdown column.

   This returns ONE ROW PER ITEM, each carrying its saved breakdown when there is one. The join is
   by line where the breakdown records one (A159 onwards) and by exact name otherwise; measured
   against all 269 live requests that resolves every stored row (25 by line, 110 by name, 0 left
   over). A breakdown row that matches no item is still returned, so nothing is ever dropped.
   ════════════════════════════════════════════════════════════════════════════ */
function _flowNormName(s) { return String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim(); }

function flowPricingRows(rec) {
  rec = rec || {};
  let bd = [];
  try { bd = JSON.parse(rec.pricedItemsJson || rec.legacyItemsJson || '[]') || []; } catch (e) { bd = []; }
  if (!Array.isArray(bd)) bd = [];
  const items = Array.isArray(rec.items) ? rec.items : [];

  const used = new Array(bd.length).fill(false);
  // Claim a breakdown row at most once, so two identically-named lines cannot share one row.
  const pick = (test) => {
    for (let i = 0; i < bd.length; i++) {
      if (used[i] || !bd[i]) continue;
      if (test(bd[i])) { used[i] = true; return bd[i]; }
    }
    return null;
  };

  const rows = items.map(it => {
    const line = (it.line != null && it.line !== '') ? String(it.line) : '';
    // 1) by line — only breakdowns written since A159 carry one
    let b = line ? pick(x => x.line != null && x.line !== '' && String(x.line) === line) : null;
    // 2) by exact name — the engine stores the name it was priced under, which is the item's
    //    original (customer-supplied) description, or failing that its mapped name
    if (!b) {
      const cand = [_flowNormName(it.origItemName), _flowNormName(it.itemName)].filter(Boolean);
      if (cand.length) b = pick(x => cand.indexOf(_flowNormName(x.name)) !== -1);
    }
    return { item: it, bd: b, hasBd: !!b, orphan: false };
  });

  // Any breakdown row that belongs to no item still gets shown — it is real recorded pricing.
  bd.forEach((b, i) => { if (b && !used[i]) rows.push({ item: null, bd: b, hasBd: true, orphan: true }); });
  return rows;
}

/** True when at least one item has no recorded breakdown — the caller should say so. */
function flowPricingRowsIncomplete(rows) {
  return (rows || []).some(r => !r.hasBd && r.item);
}

/* ── A242 — PARTIAL QUOTATIONS, the client half ───────────────────────────────────────────────────
 *
 * The mirror of _prLineQuotable / _prPricedLines / _prRemainingLines in FlowAPI.gs. Two copies of a
 * rule is how a screen and a server come to disagree about what a rep is allowed to do, so these
 * exist to be the ONE definition every page reads — the configurator ticking boxes, the worklist
 * counting what is outstanding, and the tracker saying how much of a request is still in play.
 *
 * The server is still the authority: it recomputes all of this on the way in and refuses a line the
 * browser should not have offered. This half only decides what to SHOW.
 *
 * NOTE the asymmetry: the browser is given `quotable` already answered on each item by
 * getPricingRequests, because deciding it needs the quotations' statuses and qcLoadFromPR fetches
 * only the requests. flowPrLineQuotable is used where a page does hold both. */

/** @param it a getPricingRequests item DTO; @param quoByNo {quotationNo: quotation DTO} */
function flowPrLineQuotable(it, quoByNo) {
  const on = String((it || {}).quotedOn || '').trim();
  if (!on) return true;
  const q = (quoByNo || {})[on];
  if (!q) return true;                                   // renamed or deleted — the line is free again
  return String(q.status || '') === 'Cancelled';         // withdrawn by us, not decided by the client
}

/** Lines management has actually priced. A ₱0 freebie IS priced; a deferred line is not, and must
 *  never be mistaken for one — it would print on the client's quotation at ₱0.00. */
function flowPrPricedLines(rec) {
  const out = { has: false, lines: {} };
  let rows = [];
  try { rows = JSON.parse((rec || {}).pricedItemsJson || '[]') || []; } catch (e) { rows = []; }
  rows.forEach(r => {
    if (r && r.line != null && r.line !== '') { out.has = true; out.lines[String(flowNum(r.line))] = 1; }
  });
  return out;
}

function flowPrLinePriced(it, priced) {
  if (priced && priced.has) return !!priced.lines[String(flowNum((it || {}).line))];
  return flowNum((it || {}).finalPrice) > 0;             // pre-breakdown rows: the old signal
}

/** A420 — the client's own PR / RFQ number on a request (the form's "Client PR no."), or ''. It lives in docJson, which
 *  no list searched: Neil looked for GNPK's PR-26-902655 and found nothing, though PR-202611-046/047 carry it. */
function flowPrClientRef(r) {
  let d = (r || {}).docJson;
  if (typeof d === 'string') { try { d = JSON.parse(d || '{}'); } catch (e) { d = null; } }
  return String((d && (d.prNumberClient || d.rfqNo)) || '').trim();
}

/** What is left on a request: included lines split into ready-to-quote, not-yet-priced, and gone.
 *  `quotable` is preferred when the server answered it; falls back to the local rule otherwise. */
function flowPrRemaining(rec, quoByNo) {
  const priced = flowPrPricedLines(rec);
  const included = ((rec || {}).items || []).filter(i => i && i.included);
  const open = [], ready = [], unpriced = [], quoted = [];
  included.forEach(i => {
    const free = (i.quotable === undefined) ? flowPrLineQuotable(i, quoByNo) : !!i.quotable;
    if (!free) { quoted.push(i); return; }
    open.push(i);
    (flowPrLinePriced(i, priced) ? ready : unpriced).push(i);
  });
  const val = list => Math.round(list.reduce(
    (t, i) => t + (flowNum(i.qty) * flowNum(i.finalPrice)), 0) * 100) / 100;
  return { included, open, ready, unpriced, quoted,
           openValue: val(open), readyValue: val(ready), quotedValue: val(quoted) };
}

/** The wide per-item breakdown table, shared by the pricing-history and management-home details.
 *  Engine-derived figures are shown ONLY where they were recorded. They are never recomputed: on
 *  PR-202607-210 the four unrecorded lines do not reconcile with their own buy prices at the
 *  request's commission and margin, so anything computed here would be an invented number on a
 *  pricing document. An unrecorded cell says so, in the cell and in a note under the table. */
function flowPricingBreakdownTable(rows) {
  const M = v => flowMoney(flowNum(v), 'PHP');
  const GAP = '<span style="color:var(--text-muted,#94a3b8);" title="Not recorded — the saved pricing breakdown does not cover this line.">—</span>';
  const cols = [
    ['modelNo', 'Model'], ['name', 'Name'], ['qty', 'Qty'], ['buyPrice', 'Buy'],
    ['landedCost', 'Landed'], ['totalCOGS', 'COGS'], ['commission', 'Comm'],
    ['profitMargin', 'Margin'], ['vat', 'VAT'], ['unitPriceVatEx', 'Unit (VAT-ex)'], ['finalPrice', 'Final'],
  ];
  /* Which columns an item can still fill without its breakdown. item.finalPrice is the VAT-EXCLUSIVE
     UNIT price (verified against every joined row), NOT the breakdown's VAT-inclusive line total, so
     it maps to 'unitPriceVatEx' and must never be dropped into 'Final'. */
  const fromItem = {
    modelNo: it => it.itemNo || it.origItemNo || '',
    name: it => it.itemName || it.origItemName || '',
    qty: it => flowNum(it.qty),
    buyPrice: it => it.supplierPrice,
    unitPriceVatEx: it => it.finalPrice,
  };

  const body = (rows || []).map(r => {
    const b = r.bd || {}, it = r.item || {};
    const tds = cols.map(([k]) => {
      let v, known;
      if (r.hasBd) { v = b[k]; known = v !== undefined && v !== null && v !== ''; }
      else if (fromItem[k]) { v = fromItem[k](it); known = v !== undefined && v !== null && v !== ''; }
      else { known = false; }
      if (k === 'modelNo' || k === 'name') return `<td>${known ? flowEsc(v) : GAP}</td>`;
      if (k === 'qty') return `<td class="num">${known ? flowNum(v) : GAP}</td>`;
      return `<td class="num">${known ? M(v) : GAP}</td>`;
    }).join('');
    const excluded = r.item && r.item.included === false;
    const tag = r.orphan
      ? ' title="This priced line no longer matches any item on the request."'
      : (excluded ? ' title="Excluded from the quotation."' : '');
    return `<tr${tag}${excluded ? ' style="opacity:0.55;"' : ''}>${tds}</tr>`;
  }).join('');

  const missing = (rows || []).filter(r => !r.hasBd && r.item).length;
  const note = missing
    ? `<div style="font-size:0.72rem;color:#b45309;margin-top:0.35rem;">⚠ ${missing} of ${(rows || []).filter(r => r.item).length} item(s)
        have no saved cost breakdown — the pricing engine was last saved covering fewer lines than the
        request has. Their buy and unit prices below are the recorded ones; the cost columns were never
        stored and are not recomputed here.</div>`
    : '';

  return `<div style="overflow-x:auto;"><table class="flow-table" style="font-size:0.76rem;">
    <thead><tr>${cols.map(([, l]) => `<th${l === 'Model' || l === 'Name' ? '' : ' class="num"'}>${l}</th>`).join('')}</tr></thead>
    <tbody>${body}</tbody></table></div>${note}`;
}

/* ════════════════════════════════════════════════════════════════════════════
   A183 — the pricing review shown to management before they approve a quotation.

   A quotation carries the customer-facing prices; the pricing request it was built from carries the
   cost/margin breakdown management set. This joins the two so an approver sees the breakdown again AND
   is told, loudly, when a line's quoted price no longer matches the price management priced it at —
   the exact situation that let PR-202607-210's re-price drift go unnoticed.
   ════════════════════════════════════════════════════════════════════════════ */

/* Normalised name for matching — upper, punctuation stripped, whitespace collapsed. */
function _flowNormItem(s) {
  return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
// Item numbers reps leave as a placeholder — never a reliable join key.
function _flowPlaceholderNo(s) {
  const v = String(s == null ? '' : s).trim().toLowerCase();
  return v === '' || v === 'n/a' || v === 'na' || v === '-' || v === '--';
}

/* Best-effort match of a quotation line back to its pricing line. The reliable keys are tried first
   (item identity, then a NON-placeholder item number); only then an exact normalised name against the
   PR's mapped OR original description. Claim-once via the `used` set, so two lines can't share a row.
   Returns the PR item or null. When a quotation has been rewritten by the rep (item numbers blanked to
   'N/A', descriptions replaced — the PR-202607-210 case) most lines correctly return null: the join is
   simply not recoverable, and the caller falls back to the total-level check. */
function _flowMatchPrItem(prItems, qi, used) {
  const id = String(qi.itemId == null ? '' : qi.itemId).trim();
  const no = String(qi.itemNo == null ? '' : qi.itemNo).trim().toLowerCase();
  const nm = _flowNormItem(qi.itemName);
  const free = (i) => !used.has(i);
  let idx = -1;
  if (id) idx = prItems.findIndex((p, i) => free(i) && String(p.itemId || '').trim() === id);
  if (idx < 0 && !_flowPlaceholderNo(no)) {
    idx = prItems.findIndex((p, i) => free(i) && !_flowPlaceholderNo(p.itemNo) &&
      String(p.itemNo).trim().toLowerCase() === no);
  }
  if (idx < 0 && nm) {
    idx = prItems.findIndex((p, i) => free(i) &&
      (_flowNormItem(p.itemName) === nm || _flowNormItem(p.origItemName) === nm));
  }
  if (idx < 0) return null;
  used.add(idx);
  return prItems[idx];
}

/* Given a quotation and the pricing-request record it came from, build the approval review.

   The load-bearing signal is the TOTAL, not the per-line join: reps routinely rewrite item numbers and
   descriptions (blanking the codes to 'N/A'), which destroys any reliable line-to-line link — and the
   server's own per-line gate collapses on exactly that data. So the auto-flag compares the PRICED total
   (Σ included finalPrice×qty) to the QUOTED gross (Σ quoted price×qty). That reliably answers "did the
   quotation's money move from what management priced" (the ₱14,290 of manual adds on PR-202607-210),
   whatever the reps did to the descriptions. A quotation-level discount is reported SEPARATELY — it is a
   legitimate deal decision (A158), not a pricing mismatch. Per-line diffs are shown only where a line
   confidently matches, with an honest "N of M matched" count. */
function flowQuotationPricingReview(quotation, prRecord) {
  quotation = quotation || {};
  const hasPr = !!(prRecord && Array.isArray(prRecord.items) && prRecord.items.length);
  if (!hasPr) {
    return { hasPr: false, breakdownHtml: '', incomplete: false, flagged: false,
             pricedTotal: 0, quotedGross: 0, totalDelta: 0, discountPct: 0,
             perLine: [], matched: 0, total: (quotation.items || []).length };
  }
  const rows = flowPricingRows(prRecord);
  const breakdownHtml = flowPricingBreakdownTable(rows);
  const incomplete = flowPricingRowsIncomplete(rows);

  const prItems = prRecord.items || [];
  const included = prItems.filter(p => p.included === undefined || p.included === true || String(p.included) === 'true');
  const quotedGross = flowQuotationGross(quotation);
  const discountPct = flowQuotationDiscountPct(quotation);

  /* A205 — with alternatives the quotation's value is base + ONE option, but the pricing request was
     sourced for every line including the options the client will not take. Comparing the two whole
     totals would flag a large deviation on every alternative-offers quotation and train approvers to
     ignore the warning, which is worse than not having it. So the comparison is restricted to the
     lines the quotation's total is actually built from, and each option is reported separately —
     each alternative is a different deal and deserves its own margin. */
  const optGroups = flowQuotationOptions(quotation);
  const qItems = optGroups.hasOptions
    ? (quotation.items || []).filter(it => {
        const k = flowQuotationOptionKey(it);
        return !k || k === optGroups.recommended;
      })
    : (quotation.items || []);

  const _pricedFor = (lines) => {
    const seen = new Set();
    let sum = 0;
    lines.forEach(qi => {
      const src = _flowMatchPrItem(prItems, qi, seen);
      if (src) sum += flowNum(src.finalPrice) * flowNum(src.qty);
    });
    return sum;
  };

  /* A242 — WHICH PR LINES IS THIS QUOTATION ACTUALLY BUILT FROM?
   *
   * Until partial quotations existed the answer was "all of the included ones", and comparing that
   * to the quotation's gross is what this whole check is. Once a request can send 3 of its 5 lines
   * today and the other 2 next week, that comparison is guaranteed to disagree — by the value of the
   * lines that are not on this document — so EVERY partial quotation would flag itself as a pricing
   * deviation. And this is not a cosmetic warning: flowDeviationBanner drives the tick that gates
   * the Approve button, so each one would block its own approval with a red banner saying the money
   * had moved when nothing had.
   *
   * 'Quoted On' answers it exactly, with no name-matching, because the server recorded it at the
   * moment the quotation was created. When NO line carries it — every quotation that existed before
   * this — the old formula is used unchanged, so not one existing record's verdict moves. */
  const mine = prItems.filter(p => p && String(p.quotedOn || '').trim() &&
                                   String(p.quotedOn).trim() === String(quotation.quotationNo || '').trim());
  const anyStamped = prItems.some(p => p && String(p.quotedOn || '').trim());

  const pricedTotal = optGroups.hasOptions
    ? _pricedFor(qItems)
    : (anyStamped && mine.length
        ? mine.reduce((s, p) => s + flowNum(p.finalPrice) * flowNum(p.qty), 0)
        : included.reduce((s, p) => s + flowNum(p.finalPrice) * flowNum(p.qty), 0));
  const totalDelta = quotedGross - pricedTotal;

  const optionReview = optGroups.order.map(k => {
    const lines = optGroups.base.concat(optGroups.options[k]);
    const quoted = lines.reduce((s, it) => s + flowLineAmount(it), 0);
    const priced = _pricedFor(lines);
    return { key: k, recommended: k === optGroups.recommended, quoted, priced, delta: quoted - priced };
  });

  const used = new Set();
  const perLine = [];
  qItems.forEach(qi => {
    const src = _flowMatchPrItem(prItems, qi, used);
    if (!src) return;
    const priced = flowNum(src.finalPrice), quoted = flowNum(qi.price);
    if (Math.abs(priced - quoted) > 0.005) {
      perLine.push({ item: String(qi.itemName || qi.itemNo || ''), priced, quoted, diff: quoted - priced });
    }
  });
  const matched = used.size;

  return {
    hasPr: true, breakdownHtml, incomplete,
    pricedTotal, quotedGross, totalDelta, discountPct,
    flagged: Math.abs(totalDelta) > 0.5,
    perLine, matched, total: qItems.length,
    hasOptions: optGroups.hasOptions, recommendedOption: optGroups.recommended,
    optionReview,                                    // A205: one entry per alternative
  };
}

/* A205 — the alternatives, each priced on its own. An approver looking at a blended margin across
   mutually exclusive offers is looking at a number that describes no deal that can actually happen,
   so each option gets its own quoted / priced / margin line and the recommended one is named. Shared
   by both approval surfaces so their wording cannot drift. */
function flowOptionReviewHtml(review) {
  review = review || {};
  if (!review.hasOptions || !(review.optionReview || []).length) return '';
  const money = v => flowMoney(v, 'PHP');
  const rows = review.optionReview.map(o => {
    const pct = o.quoted ? (o.delta / o.quoted) * 100 : 0;
    return `<tr>
        <td><strong>Option ${flowEsc(o.key)}</strong>${o.recommended ? ' <span class="flow-opt-rec">recommended</span>' : ''}</td>
        <td class="num">${money(o.quoted)}</td>
        <td class="num">${money(o.priced)}</td>
        <td class="num${o.delta < 0 ? ' hx-neg' : ''}">${money(o.delta)}${o.quoted ? ` (${pct.toFixed(1)}%)` : ''}</td>
      </tr>`;
  }).join('');
  return `<div class="flow-banner bad">
      <div class="flow-banner-title">Alternative offers, priced separately</div>
      <table class="flow-opt">
        <thead><tr><th>Option</th><th class="num">Quoted</th><th class="num">Sourced</th><th class="num">Margin</th></tr></thead>
        <tbody>${rows}</tbody></table>
      <div class="flow-banner-dim">The client picks one. The quotation total below is built from the recommended option.</div>
    </div>`;
}

/** The loud banner for a review, or '' when there is nothing to flag. Shared by both approval surfaces
 *  so their wording can't drift. Red when the money moved from what management priced; amber-only when
 *  the totals agree but the breakdown is incomplete. */
function flowDeviationBanner(review) {
  review = review || {};
  if (!review.hasPr) return '';
  const money = v => flowMoney(v, 'PHP');
  const flagged = review.flagged;
  if (!flagged && !review.incomplete) return '';

  const parts = [];
  if (flagged) {
    const up = review.totalDelta > 0;
    const warnIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    parts.push(`<div><strong>${warnIco}The quoted total does not match what management priced</strong></div>`);
    parts.push(`<div>Priced <strong>${money(review.pricedTotal)}</strong>, quoted <strong>${money(review.quotedGross)}</strong> ` +
      `<span class="${up ? 'hx-neg' : 'flow-banner-warn'}">(${up ? '+' : ''}${money(review.totalDelta)})</span>` +
      (review.discountPct ? ` before a ${review.discountPct}% discount` : '') + `</div>`);
    if (review.perLine.length) {
      parts.push(`<div class="mt-1">` + review.perLine.map(d =>
        `${flowEsc(String(d.item).slice(0, 44))}: ${money(d.priced)} to ${money(d.quoted)} ` +
        `<span class="${d.diff < 0 ? 'flow-banner-warn' : 'hx-neg'}">(${d.diff < 0 ? '' : '+'}${money(d.diff)})</span>`
      ).join('<br>') + `</div>`);
    }
    if (review.matched < review.total) {
      parts.push(`<div class="mt-1 flow-banner-warn">Only ${review.matched} of ${review.total} line(s) ` +
        `could be matched to the pricing (the rest were re-described on the quotation). Review the breakdown below.</div>`);
    }
  } else {
    const warnIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    parts.push(`<div><strong>${warnIco}Review the pricing before approving</strong></div>`);
  }
  if (review.incomplete) {
    parts.push(`<div class="mt-1 flow-banner-warn">Some lines have no saved cost breakdown.</div>`);
  }
  return `<div class="flow-banner bad">${parts.join('')}</div>`;
}

/* ════════════════════════════════════════════════════════════════════════════
   A182 — what a quotation is actually worth.

   Quotations['Total'] stores the PRE-discount line sum. The quotations page has always applied the
   discount for display (qtnGross/qtnTotal), but those were private to that page — so four other
   screens read q.total raw and overstated every discounted quotation. The sales-order dropdown was
   one of them: 2026-393-KIM-THPAL-CEJN HOSES showed ₱370,982.88 for a quotation worth ₱352,433.74,
   which is why it could not be recognised there. Promoted here, where every page can reach it.
   ════════════════════════════════════════════════════════════════════════════ */

/* ── A205: alternative offers ──
   A line with a blank optionNo is a BASE line and is always charged. Lines sharing a non-blank
   optionNo form one mutually exclusive group — the client picks a single option, so those lines are
   never summed together. Every money figure below therefore means "base + the recommended option",
   and a quotation with no tagged lines behaves exactly as it did before this existed.

   Mirrors _quotationTotal / _quotationRecommended in FlowAPI.gs. The two must agree: the server
   writes the stored Total, the client renders it, and a divergence would show one number in a list
   and a different one on the document the client is holding. */
function flowQuotationOptionKey(it) { return String((it && it.optionNo) || '').trim(); }

/* ── A282 · a hire line is qty x rate x DURATION ─────────────────────────────────────────────
 *
 * A276 modelled a rental as a rate over a duration and put the duration in the QUANTITY column, so
 * "two wrenches for a week" had no spelling. Qty is now how many tools and Duration is for how
 * long. Only a rate per unit of TIME is spanned — the same rule that decides whether "/ DAY" prints
 * beside the rate on the document — so a mobilization per LOT stays one flat fee and a refundable
 * deposit stays per tool however long the hire runs.
 *
 * This is the FOURTH engine that has to agree (FlowAPI's _lineSpan, the PDF's rate_span, the quote
 * configurator's qcLineSpan, and here) and the one every read-only screen goes through. A supply
 * line has no rate basis, so the span is 1 and this is `qty * price` exactly as it has always been.
 */
const FLOW_TIME_BASES = ['DAY', 'DAYS', 'WEEK', 'WEEKS', 'MONTH', 'MONTHS', 'HOUR', 'HOURS',
                         'MANDAY', 'MANDAYS', 'SHIFT', 'SHIFTS'];

/** True when this line's rate is per unit of TIME, and so is multiplied by a duration. */
function flowIsTimeBasis(basis) {
  return FLOW_TIME_BASES.indexOf(String(basis || '').trim().toUpperCase().replace(/\.$/, '')) >= 0;
}

/** How many rate-units this line is charged for: its duration on a time rate, otherwise 1. */
function flowLineSpan(it) {
  if (!it || !flowIsTimeBasis(it.rateBasis)) return 1;
  const n = flowNum(it.duration);
  return n > 0 ? n : 1;          // a time rate with no duration is one unit, never zero
}

/** THE line amount, recomputed from the line. Where a record carries a line total the SERVER
 *  wrote (an invoice's 'Line Sales'), prefer that: it is what the client was billed. */
function flowLineAmount(it) {
  if (!it) return 0;
  return flowNum(it.qty) * flowNum(it.price) * flowLineSpan(it);
}

/** { base:[], options:{ '1':[…] }, order:['1','2'], recommended:'1', hasOptions:bool } */
function flowQuotationOptions(q) {
  q = q || {};
  const base = [], options = {}, order = [];
  (q.items || []).forEach(it => {
    const k = flowQuotationOptionKey(it);
    if (!k) { base.push(it); return; }
    if (!options[k]) { options[k] = []; order.push(k); }
    options[k].push(it);
  });
  order.sort((a, b) => (flowNum(a) - flowNum(b)) || a.localeCompare(b));
  const sum = k => options[k].reduce((s, it) => s + flowLineAmount(it), 0);
  let recommended = String(q.recommendedOption || '').trim();
  // Same fallback as the server: cheapest, never the sum. Under-promising is the safe failure.
  if (order.length && !options[recommended]) {
    recommended = order.slice().sort((a, b) => sum(a) - sum(b))[0];
  }
  if (!order.length) recommended = '';
  return { base, options, order, recommended, hasOptions: order.length > 0,
           optionGross: k => (options[k] ? sum(k) : 0) };
}

/** Gross ex-VAT subtotal, preferring the stored total but self-healing from the line items when it
 *  is 0/blank (legacy rows, or a create path that did not persist it). With alternative offers the
 *  self-heal counts base lines + the recommended option ONLY — summing every option would report a
 *  quotation offering either ₱7.2M or ₱5.1M as ₱12.3M in every list, in accounting and in approval. */
function flowQuotationGross(q) {
  q = q || {};
  const stored = flowNum(q.total);
  if (stored) return stored;
  const g = flowQuotationOptions(q);
  return g.base.concat(g.hasOptions ? g.options[g.recommended] : [])
          .reduce((s, it) => s + flowLineAmount(it), 0);
}

/** The discount percentage, clamped — a stored 120, -5 or 'abc' must never produce a negative
 *  or NaN amount on a money screen. */
function flowQuotationDiscountPct(q) {
  return Math.max(0, Math.min(100, flowNum((q || {}).discountPct) || 0));
}

/** Net after the discount, before VAT — what the client actually pays ex-VAT, and the figure the
 *  quotation PDF prints (pdf_generators/flow_quotation_pdf.py build_summary_table). */
/* A218 — WHOSE DEAL IS IT. `createdBy` is who TYPED the quotation; on the live book one person typed
   46 of 85 while owning 27, because creating quotations is her job. The server resolves the owner
   (SCHEMA 'Salesperson' → the initials in the number → the creator) and ships it as `salesperson`.
   Read it through here so a page never re-derives ownership from a number: the browser would be
   guessing where the sheet already knows, and the two would drift.

   Falls back to `createdBy` so a page still renders against a backend older than FLOW_VERSION 123 —
   the deploy trails this repo by design, and the fallback is exactly the old behaviour. */
function flowQuotationOwner(q) {
  const o = q || {};
  return String(o.salesperson || o.createdBy || '').trim();
}

/** A452 — is this quotation waiting for management: a new one, or a change to one already approved (FlowAPI 217)? */
function flowQuoteForMgmt(q) { return q.status === 'Pending Management' || q.status === 'Pending Director' || q.revState === 'Waiting'; }
function flowQuotationNet(q) {
  return flowQuotationGross(q) * (1 - flowQuotationDiscountPct(q) / 100);
}

/** " −5% disc" for a label, '' when there is no discount. */
function flowQuotationDiscountTag(q) {
  const d = flowQuotationDiscountPct(q);
  return d > 0 ? ` · −${d}% disc` : '';
}

/* ── A208 quotation buckets ─────────────────────────────────────────────────
   ONE definition of what a pile of quotations is worth, because there were three and they disagreed:
   the KPI tile said PHP 10.7M while the counter directly below it said PHP 18.4M for the same rep on
   the same screen. The tile summed every status except Sent and Rejected — including Not Pursued,
   Lost and Cancelled — under a subtitle reading "draft + in-approval", off the raw `total` column so
   it also lost the discount clamp and A205 option-awareness. Everything now comes from
   flowQuotationRollup, so the tile, the counter and the per-rep headers are three renderings of one
   number and cannot drift apart again.

   On the status vocabulary — 'Rejected' here does NOT mean the client said no. rejectQuotation
   (FlowAPI.gs) is only reachable from Pending Admin / Pending Management, the row becomes editable
   again, and the button says "Re-submit". It is internal rework, so it belongs with the other
   not-yet-with-the-client work, never in a "lost" figure. */
const FLOW_Q_CLOSED_STATUSES = ['Not Pursued', 'Lost', 'Cancelled'];
const FLOW_Q_SENT_STATUSES = ['Sent'];
const FLOW_Q_APPROVED_STATUSES = ['Approved'];

/** q -> 'won' | 'closed' | 'sent' | 'approved' | 'internal'.
 *  `hasSO` is a { quotationNo: true } map built from getSalesOrders — "won" is not a status and
 *  never has been; it is only knowable from the sales orders. Precedence matters: an order beats
 *  whatever the quotation's own status still says.
 *  An UNRECOGNISED or blank status falls through to 'internal' on purpose — a status this code has
 *  never seen must never be counted as live pipeline. */
function flowQuotationBucket(q, hasSO) {
  const no = String((q || {}).quotationNo || '');
  if (hasSO && hasSO[no]) return 'won';
  const st = String((q || {}).status || '');
  if (FLOW_Q_CLOSED_STATUSES.indexOf(st) !== -1) return 'closed';
  /* A382 — or its rep marked it won (Quotation status), on a quotation that went out: after an order, after a close,
     never on internal work. Status stays Sent / Approved, so pages that read Status are unchanged. */
  if (String((q || {}).result || '') === 'Won' && (FLOW_Q_SENT_STATUSES.indexOf(st) !== -1 || FLOW_Q_APPROVED_STATUSES.indexOf(st) !== -1)) return 'won';
  if (FLOW_Q_SENT_STATUSES.indexOf(st) !== -1) return 'sent';
  if (FLOW_Q_APPROVED_STATUSES.indexOf(st) !== -1) return 'approved';
  return 'internal';
}

const FLOW_Q_BUCKETS = ['internal', 'approved', 'sent', 'won', 'closed'];

/** The single source for every quotation money figure on screen.
 *  Returns { internal, approved, sent, won, closed, all } as { n, value }, plus `top` — the largest
 *  single quotation in the `sent` bucket and its share of it, because one deal is currently 62% of
 *  the company total and a headline that hides that invites a wrong conclusion. */
function flowQuotationRollup(list, hasSO) {
  const out = { all: { n: 0, value: 0 }, top: null };
  FLOW_Q_BUCKETS.forEach(b => { out[b] = { n: 0, value: 0 }; });
  let biggest = null;
  (list || []).forEach(q => {
    const v = flowQuotationNet(q);
    const b = flowQuotationBucket(q, hasSO);
    out[b].n++; out[b].value += v;
    out.all.n++; out.all.value += v;
    if (b === 'sent' && (!biggest || v > biggest.value)) {
      biggest = { quotationNo: String(q.quotationNo || ''), customer: String(q.customer || ''), value: v };
    }
  });
  if (biggest && out.sent.value > 0) {
    biggest.share = biggest.value / out.sent.value;
    out.top = biggest;
  }
  return out;
}

/* ── A208 follow-up ─────────────────────────────────────────────────────────
   How long a quotation has been sitting with a client, and whether that is a problem yet.

   THE CLOCK RUNS ON LAST CONTACT, NOT ON FIRST SEND. A rep who sent a chase this morning must not
   still be told the quotation is nine days overdue — a tracker that nags about work you have just
   done is one people stop reading within a week.

   Three of the four things this drives need no mailbox at all: "approved but never sent",
   "sent with no sales order", and "days since sent" all come from Quotations['Sent At'], which
   sendQuotation stamps. Only reply detection needs IMAP, and when that is unavailable the state
   degrades to 'unknown' — which SUPPRESSES the nudge rather than asserting "no reply". */
const FLOW_FOLLOWUP_DEFAULTS = {
  quotationFollowUpDays: 7,
  quotationNoSODays: 14,
  approvedNotSentDays: 2
};

/** Whole days between two 'yyyy-MM-dd' dates, Manila. Negative when `from` is in the future. */
function flowDaysBetween(from, to) {
  const a = flowDate(from), b = flowDate(to || flowToday());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

/** q + its email links -> { state, days, sentAt, lastContactAt, threshold, label, reason }
 *  `asOf` ('yyyy-MM-dd', optional, A347) judges it as of that day instead of today.
 *
 *  state:  'not-applicable' — draft/in-approval/closed/won: nothing to chase
 *          'not-sent'       — approved and sitting unsent
 *          'ok'             — sent recently enough
 *          'due'            — past the threshold
 *          'overdue'        — well past it
 *          'replied'        — the client came back; it is the rep's move, not a chase
 *          'unknown'        — we cannot see the mailbox, so we will not claim there was no reply
 */
function flowFollowUp(q, links, cfg, hasSO, asOf) {
  const c = Object.assign({}, FLOW_FOLLOWUP_DEFAULTS, cfg || {});
  const today = flowDate(asOf) || flowToday();   // A347 — the Proof of Work judges a morning or a past day as of that date
  const bucket = flowQuotationBucket(q, hasSO);
  const out = { state: 'not-applicable', days: null, sentAt: '', lastContactAt: '',
                threshold: flowNum((q || {}).followUpDays) || c.quotationFollowUpDays,
                label: '', reason: '' };

  if (bucket === 'closed' || bucket === 'won') return out;

  if (bucket === 'approved') {
    const age = flowDaysBetween(q.approvedAt || q.date, today);
    if (age !== null && age >= c.approvedNotSentDays) {
      out.state = 'not-sent'; out.days = age;
      out.label = `approved ${age}d ago, not sent`;
      out.reason = 'Approved and ready, but it has not gone to the client yet.';
    }
    return out;
  }
  if (bucket !== 'sent') return out;                      // internal work is not chased

  const live = (links || []).filter(l => String(l.status || 'Active') === 'Active');
  out.sentAt = flowDate(q.sentAt) || (live.length ? flowDate(live[0].sentAt) : '');

  /* Last contact = the most recent thing that happened either way. A chase we sent counts, and so
     does a reply they sent — both mean the relationship is not stale right now. */
  let last = out.sentAt, replied = null;
  live.forEach(l => {
    const s = flowDate(l.sentAt);
    if (s && (!last || s > last)) last = s;
    const r = flowDate(l.replyAt);
    if (r && (!replied || r > replied)) replied = r;
    if (r && (!last || r > last)) last = r;
  });
  /* A382 — the rep's own record of the last follow-up (Quotation status: a call, a Viber message, a visit, or a picked
     email) is contact too. Not a reply: the rep chased them, so the clock restarts from then. */
  const own = flowDate((q || {}).lastFollowUp);
  if (own && (!last || own > last)) last = own;
  if (own && replied && own >= replied) replied = null;   // they answered, and the rep has followed up since
  out.lastContactAt = last || '';

  if (!out.sentAt && own) out.sentAt = own;               // marked sent with no date, but a follow-up is on record
  if (!out.sentAt) {
    // Marked Sent but with no date — an older record from before the stamp existed.
    out.state = 'unknown';
    out.label = 'sent date unknown';
    out.reason = 'This was marked sent before the system recorded when — link its email to fix that.';
    return out;
  }

  if (replied) {
    out.state = 'replied';
    out.days = flowDaysBetween(replied, today);
    out.label = `client replied ${out.days}d ago`;
    out.reason = 'The client has come back — this needs your answer, not a chase.';
    return out;
  }

  /* If the rep HAS linked an email but the reply check is stale — mailbox disconnected, password
     rotated, key changed — say so instead of asserting silence. Claiming "no reply" when we simply
     cannot see is how a tracker loses trust. */
  const checked = live.map(l => flowDate(l.replyCheckedAt)).filter(Boolean).sort();
  if (live.length && checked.length) {
    const since = flowDaysBetween(checked[checked.length - 1], today);
    if (since !== null && since > 3) {
      out.state = 'unknown'; out.days = flowDaysBetween(out.lastContactAt, today);
      out.label = 'reply state unknown';
      out.reason = 'We have not been able to read the mailbox recently, so we cannot tell whether the client replied.';
      return out;
    }
  }

  out.days = flowDaysBetween(out.lastContactAt, today);
  if (out.days === null) { out.state = 'unknown'; return out; }
  if (out.days < out.threshold) {
    out.state = 'ok';
    out.label = `${out.days}d, no reply`;
  } else if (out.days < out.threshold * 2) {
    out.state = 'due';
    out.label = `${out.days}d, follow up`;
    out.reason = `No contact for ${out.days} days — due a follow-up.`;
  } else {
    out.state = 'overdue';
    out.label = `${out.days}d, no reply`;
    out.reason = `No contact for ${out.days} days — well past the ${out.threshold}-day mark.`;
  }
  return out;
}

/** Sent long enough ago with still no sales order — chase it or close it as lost. */
function flowNoOrderYet(q, cfg, hasSO) {
  const c = Object.assign({}, FLOW_FOLLOWUP_DEFAULTS, cfg || {});
  if (flowQuotationBucket(q, hasSO) !== 'sent') return null;
  const days = flowDaysBetween(q.sentAt, flowToday());
  if (days === null || days < c.quotationNoSODays) return null;
  return { days: days, threshold: c.quotationNoSODays };
}

/* Two rows that look like the same deal recorded twice. The house numbering is
   YYYY-NNN-<initials>-<client>-<subject>, so the deal is the YYYY-NNN prefix — but two reps do
   sometimes take the same sequence number for genuinely different clients (six such pairs live
   today), so the customer must match as well. On live data this returns exactly one pair:
   2026-273 Aboitiz hydraulic pump, once under -ADM- and once under -GL-.
   Reported only, never merged and never removed from a total — the two rows differ in amount and
   status and may be a legitimate re-quote. A person decides. */
function flowQuotationDupPairs(list) {
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/[.,\-]/g, ' ')
    .replace(/\b(inc|corp|corporation|co|ltd|company|philippines|phils?)\b/g, '')
    .replace(/\s+/g, ' ').trim();
  const groups = {};
  (list || []).forEach(q => {
    const m = /^(\d{4})-(\d{1,4})\b/.exec(String(q.quotationNo || '').trim());
    if (!m) return;
    const key = m[1] + '-' + m[2];
    (groups[key] = groups[key] || []).push(q);
  });
  const pairs = [];
  Object.keys(groups).forEach(key => {
    const byCustomer = {};
    groups[key].forEach(q => {
      const c = norm(q.customer);
      if (!c) return;
      (byCustomer[c] = byCustomer[c] || []).push(q);
    });
    Object.keys(byCustomer).forEach(c => {
      if (byCustomer[c].length > 1) pairs.push({ prefix: key, customer: byCustomer[c][0].customer, rows: byCustomer[c] });
    });
  });
  return pairs;
}

/* Unit prices with the quotation's discount folded in, for handing to a sales order.
   A182: the sales order carries no discount field — by decision, since a percentage stored alongside
   already-discounted prices invites double-application — so the prices themselves must be net.

   The net prices are deliberately NOT rounded to 2 decimals. Rounding each one breaks the total: on
   2026-393, 47768.54×0.95=45380.11 and 75892.42×0.95=72097.80 sum to 352,433.73 — a centavo under the
   352,433.74 the client was quoted — and the shortfall cannot be repaired by nudging a unit price,
   because with qty 3 a one-centavo line adjustment needs 0.0033 per unit, which rounding erases again.
   Left unrounded the identity (Σ qty·price)·(1−d) === Σ qty·(price·(1−d)) holds exactly, so the sales
   order total always equals the quotation to the centavo. A sales order that agrees with the document
   the client holds matters more than a tidy-looking unit price. */
/* A205 — `optionNo` selects which alternative the client accepted. Omit it and the recommended one
   is used, so every existing caller keeps working unchanged. Losing options are dropped here rather
   than filtered by the caller: a sales order must never carry a line the client did not buy. */
function flowQuotationNetItems(q, optionNo) {
  q = q || {};
  const pct = flowQuotationDiscountPct(q);
  const factor = 1 - pct / 100;
  const g = flowQuotationOptions(q);
  const want = g.hasOptions
    ? (g.options[String(optionNo || '').trim()] ? String(optionNo).trim() : g.recommended)
    : '';
  const chosen = (q.items || []).filter(it => {
    const k = flowQuotationOptionKey(it);
    return !k || k === want;
  });
  return chosen.map(it => {
    const out = { itemNo: it.itemNo, itemName: it.itemName, itemId: it.itemId,
      qty: flowNum(it.qty),
      price: pct ? flowNum(it.price) * factor : flowNum(it.price) };
    /* A452 — a hire line keeps what makes it a hire. Without these a 14-day hire became an order for one day's price, and
       its refundable deposit came through as an ordinary sale. A supply line reads none of the three and is as it was. */
    ['chargeKind', 'rateBasis', 'duration'].forEach(k => { if (it[k]) out[k] = it[k]; });
    return out;
  });
}

/** Net ex-VAT for one specific option (base + that option), for the SO picker and the approval
 *  view, where each alternative has to be priced on its own rather than blended. */
function flowQuotationNetForOption(q, optionNo) {
  return flowQuotationNetItems(q, optionNo)
    .reduce((s, it) => s + flowLineAmount(it), 0);
}

/** Upload ceiling for anything filed through addDocument. Lives here rather than in flow-docs.js
 *  so pages that upload without the docs modal (the client-visit photo) can honour the same limit. */
const FLOW_DOC_MAX_MB = 10;

/* ── A190: shared week + image helpers ────────────────────────────────────────────────────────
   Both were about to be written a third time — once for the Weekly Itinerary's week navigation and
   once for the client-visit photo. The Mon–Sun helper already existed twice (report-week.js and
   team-performance.js) with byte-identical logic, which is exactly the drift team-performance.js's
   own header warns about. One definition, several callers. */

/** The Mon→Sun dates of the week containing `baseDate`, shifted by `offset` weeks.
 *  Returns [] for an unparseable date rather than today's week — a silent fallback to "this week"
 *  would quietly show the wrong seven days. */
function flowWeekDates(baseDate, offset) {
  const d = new Date(String(baseDate || '') + 'T00:00:00');
  if (isNaN(d)) return [];
  const mon = new Date(d);
  mon.setDate(d.getDate() - ((d.getDay() + 6) % 7) + (offset || 0) * 7);   // Mon=0 … Sun=6
  const out = [];
  for (let i = 0; i < 7; i++) {
    const x = new Date(mon);
    x.setDate(mon.getDate() + i);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`);
  }
  return out;
}

/** A picked image file → a downscaled JPEG data URL. Longest edge capped at `maxPx`; never upscales.
 *  Always re-encodes to JPEG regardless of the input type, which is what keeps a 6 MB phone PNG from
 *  becoming a 6 MB base64 payload on every read-back. */
function flowDownscaleImage(file, maxPx, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxPx || h > maxPx) { const s = Math.min(maxPx / w, maxPx / h); w = Math.round(w * s); h = Math.round(h * s); }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ═══════════════════════════════════════════════════════════════════════════════
   A268 — locked-scroll lists.

   Size one or more `.flow-scroll` containers so the block they form ends at the
   bottom of the window: the list scrolls inside its card and the PAGE does not.
   Promoted out of flow-sales-orders.js, where it started life, because four pages
   now want it and a fixed `calc(100vh - Npx)` cannot do the job — a container's
   top moves as forms open and close, and a guessed offset left the page scrolling.

   Pass one id, or several (collections has two lists in one column). Measured, not
   guessed: max-heights are zeroed first so the surrounding chrome — headings, card
   padding, the gap between cards — is measured rather than estimated, then the
   remaining height is shared out.

   Below 1000px the caps are released and the page scrolls normally, matching the
   media-query idiom already used by .prt-rail and .mi-rail.
   ═══════════════════════════════════════════════════════════════════════════════ */
function flowFitScroll(ids, opts) {
  const o = opts || {};
  const els = (Array.isArray(ids) ? ids : [ids])
    .map(id => (typeof id === 'string' ? document.getElementById(id) : id))
    .filter(Boolean);
  if (!els.length) return;

  if (window.innerWidth <= (o.minWidth || 1000)) {
    els.forEach(e => { e.style.maxHeight = ''; });
    return;
  }
  // Collapse to nothing so what remains between first-top and last-bottom is pure chrome.
  els.forEach(e => { e.style.maxHeight = '0px'; });
  const top = els[0].getBoundingClientRect().top + window.scrollY;
  const chrome = (els[els.length - 1].getBoundingClientRect().bottom + window.scrollY) - top;

  const avail = window.innerHeight - top - (o.gap === undefined ? 40 : o.gap) - chrome;
  const floor = o.min || 160;
  if (avail < floor * els.length) {           // too short to be worth locking — let the page scroll
    els.forEach(e => { e.style.maxHeight = ''; });
    return;
  }
  if (els.length === 1) {
    els[0].style.maxHeight = Math.round(avail) + 'px';
    return;
  }
  /* Several lists: give each its natural height where it fits, and hand what is left to the
     last one, so a short first list does not strand empty space above a long second one. */
  let left = avail;
  els.forEach((e, i) => {
    if (i === els.length - 1) { e.style.maxHeight = Math.round(Math.max(floor, left)) + 'px'; return; }
    const want = Math.min(e.scrollHeight, Math.max(floor, avail * (o.share || 0.4)));
    const give = Math.max(floor, Math.min(want, left - floor));
    e.style.maxHeight = Math.round(give) + 'px';
    left -= give;
  });
}

/** Re-fit on resize for every page that asked for it. Registered once. */
/* A268 — the collapsible "New …" form that makes a locked list possible. Without it the list starts
   below the fold (receiving measured a top of 931px in a 900px window) and there is simply no height
   to give it. Generalised from flow-sales-orders.js, which did this first.

   Call flowFormToggleInit(label) once on load; it wraps everything after the card's <h3> in a
   collapsed #formBody and adds the toggle. Pages keep calling flowFormToggle(true) when they load a
   record for editing. */
function flowFormToggleInit(label, onChange, cardId) {
  // A273 — the card id is a parameter because flow-inventory names its card invFormCard, not
  // formCard. flowFormToggle finds the body by id, so only the lookup here has to vary.
  const card = document.getElementById(cardId || 'formCard');
  if (!card || document.getElementById('formBody')) return;
  const h3 = card.querySelector('h3');
  if (!h3) return;
  const body = document.createElement('div');
  body.id = 'formBody';
  body.hidden = true;
  body.style.marginTop = '0.75rem';
  while (h3.nextSibling) body.appendChild(h3.nextSibling);   // everything after the heading
  card.appendChild(body);

  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;align-items:center;gap:0.75rem;';
  h3.style.margin = '0';
  card.insertBefore(bar, card.firstChild);
  bar.appendChild(h3);
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'formToggle'; btn.className = 'btn btn-sm btn-primary';
  btn.style.marginLeft = 'auto';
  btn.dataset.openLabel = '+ ' + (label || 'New');
  btn.textContent = btn.dataset.openLabel;
  btn.onclick = () => flowFormToggle(undefined, onChange);
  bar.appendChild(btn);
  card.classList.add('so-form-collapsed');
  if (onChange) onChange();
}

/* A378 — an empty list, said in one designed box (.flow-empty; the Apple look draws its tray) and, where the person can
   add the first one, the way to: act = [label, the form's first field] opens this page's form (flowOpenNew). The
   button shows only while that form is on the page for this person. text is the page's own literal words. */
function flowEmpty(text, act) {
  let btn = '';
  if (act) {
    const f = document.getElementById(act[1]), card = (f && f.closest('.chart-card')) || document.getElementById('formCard');
    if (card && card.offsetParent !== null) btn = '<button type="button" class="btn btn-sm btn-primary primary flow-empty-act" onclick="flowOpenNew(\'' + flowEsc(act[1]) + '\')">' + flowEsc(act[0]) + '</button>';
  }
  return '<div class="flow-empty"><p>' + text + '</p>' + btn + '</div>';
}

/* A378 — ?new=1 (the phone app's + button): this page's entry form, open, in view, the cursor in its first field.
   Nothing happens where the person's role cannot see the form (its card is hidden). */
/* A428 — ?so=… from the order sheet's next steps (Receive, Invoice, Collect): the page picks that order itself.
   pick(soNo) does it and returns '' or the reason it could not, said in the page's form message. The parameter is
   taken off the address, so a reload does not pick it again. */
/* A432 — review 4.7: the order sheet is the one place that tells an order's whole story, so every list links its sales
   order number there. The Sales Orders page opens that order's window (its sheet) from ?so=; the director, who has no
   Sales Orders page, reads the same sheet on Order recording. The link never opens the row it sits in. */
function flowSoHref(soNo) {
  let role = '';
  try { role = String((JSON.parse(localStorage.getItem('session') || '{}') || {}).role || ''); } catch (e) { role = ''; }
  return (role === 'director' ? 'order-recording.html?so=' : 'flow-sales-orders.html?so=') + encodeURIComponent(String(soNo || '').trim());
}
function flowSoLink(soNo) {
  const v = String(soNo == null ? '' : soNo).trim();
  if (!v || v === '—' || v === 'N/A') return flowEsc(v || '—');
  return '<a class="so-link" href="' + flowSoHref(v) + '" onclick="event.stopPropagation()" title="Open the order sheet of ' + flowEsc(v) + '">' + flowEsc(v) + '</a>';
}

function flowOrderLink(pick, msgId) {
  let so = '';
  try { so = new URLSearchParams(location.search).get('so') || ''; } catch (e) { so = ''; }
  if (!so) return;
  try { const u = new URL(location.href); u.searchParams.delete('so'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) {}
  let said = '';
  try { said = pick(so.slice(0, 60)) || ''; } catch (e) { said = e.message; }
  if (said && document.getElementById(msgId || 'formMsg')) flowMsg(msgId || 'formMsg', said, false);
}

/* A428 — the portal's own question window (hxConfirm / hxPrompt in hx-feedback.js), with the browser's box when that
   script is not on the page. Always a promise: await it. */
/* A432 — 5.5: where every payment request stands, in one line, for the director and management homes. A link to the
   list; nothing to decide here. `list` is getPaymentRequests' data. Empty string when nothing is open. */
function flowPrWaitingLine(list) {
  const n = { admin: 0, mgmt: 0, dir: 0, unpaid: 0 };
  (list || []).forEach(x => {
    const s = String((x && x.status) || '');
    if (s === 'Pending Admin' || s === 'Pending Accounting') n.admin++;
    else if (s === 'Pending Management' || (s === 'Pending Final' && !x.mgmtApprovedBy)) n.mgmt++;
    else if (s === 'Pending Director' || s === 'Pending Final') n.dir++;
    else if (s === 'Approved') n.unpaid++;
  });
  const parts = [n.admin && n.admin + ' with admin', n.mgmt && n.mgmt + ' with management', n.dir && n.dir + ' with the director',
    n.unpaid && n.unpaid + ' approved, not paid yet'].filter(Boolean);
  if (!parts.length) return '';
  return `<p class="flow-pr-line"><a href="flow-payment-requests.html">Payment requests</a>: ${parts.join(' \u00b7 ')}</p>`;
}
function flowConfirm(text, o) { return typeof hxConfirm === 'function' ? hxConfirm(text, o) : Promise.resolve(confirm(text)); }
function flowPrompt(text, o) { return typeof hxPrompt === 'function' ? hxPrompt(text, o) : Promise.resolve(prompt(text, (o && o.value) || '')); }

function flowOpenNew(focusId) {
  const f = focusId ? document.getElementById(focusId) : null;
  const card = (f && f.closest('.chart-card')) || document.getElementById('formCard');
  if (card && card._flowFold && card.classList.contains('flow-folded')) card._flowFold(true);   // A432 — a folded form opens first
  if (!card || card.offsetParent === null) return;
  if (document.getElementById('formBody')) flowFormToggle(true);
  card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (f && typeof f.focus === 'function') setTimeout(() => { try { f.focus({ preventScroll: true }); } catch (e) {} }, 350);
}

/* A432 — review 4.3: the list first, and one New button. The form card folds to a single "+ New …" button above the
   list (the title and every field hidden), so the list is what the page opens on. It opens:
     · on its button (which then reads Close);
     · on flowOpenNew — the phone's + button, ?new=, and the order sheet's Receive / Invoice links all go through it;
     · whenever the page puts a record in it: #formTitle changes from its "New …" text (Edit PO-…, Edit PRF-…).
   It folds again when the title goes back to "New …" after an edit (saved or cancelled). A card the page hid for a
   viewer is left alone. Returns the setter (true = open), or null when there is nothing to fold. */
function flowFormFold(o) {
  o = o || {};
  const card = document.getElementById(o.card || 'formCard');
  if (!card || card.dataset.fold || card.hidden || card.style.display === 'none') return null;
  const title = card.querySelector('#formTitle') || card.querySelector('h3');
  if (!title || !title.parentNode) return null;
  card.dataset.fold = '1';
  const newText = String(title.textContent || '').trim(), label = o.label || newText;
  const bar = document.createElement('div'); bar.className = 'flow-fold-bar';
  title.parentNode.insertBefore(bar, title); bar.appendChild(title);
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-primary flow-fold-btn';
  if (card.id) btn.setAttribute('aria-controls', card.id);
  bar.appendChild(btn);
  const set = (open) => {
    card.classList.toggle('flow-folded', !open);
    btn.textContent = open ? 'Close' : '+ ' + label;
    btn.className = 'btn ' + (open ? 'btn-secondary' : 'btn-primary') + ' flow-fold-btn';
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  card._flowFold = set;
  btn.addEventListener('click', () => {
    const opening = card.classList.contains('flow-folded');
    set(opening);
    if (!opening) return;
    const first = card.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
    if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) {} }, 30);
  });
  let last = newText;
  if (typeof MutationObserver === 'function') new MutationObserver(() => {
    const t = String(title.textContent || '').trim();
    if (t !== newText) set(true); else if (last !== newText) set(false);
    last = t;
  }).observe(title, { childList: true, characterData: true, subtree: true });
  set(!!o.open);
  return set;
}

function flowFormToggle(force, onChange) {
  const body = document.getElementById('formBody');
  const btn = document.getElementById('formToggle');
  const card = body ? body.closest('.chart-card') : null;
  if (!body) return;
  const show = (force === undefined) ? body.hidden : !!force;
  body.hidden = !show;
  if (btn) btn.textContent = show ? '× Close form' : (btn.dataset.openLabel || '+ New');
  if (card) card.classList.toggle('so-form-collapsed', !show);
  if (onChange) onChange();
}
