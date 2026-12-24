/* A243 — THE REGISTRATION AUDIT, over the WHOLE action surface.
 *
 * Run:  node tests/audit/registration.js
 *
 * WHY THIS FILE EXISTS. An action in this system has to be registered in up to five separate places,
 * and each one buys it something different:
 *
 *   HANDLERS      — reachability. _dispatch refuses anything not here. The only MANDATORY list.
 *   MUTATIONS     — the script lock, AND the only branch from which _logActivity is ever called.
 *   _MODULE_MAP   — the audit row in ActivityLog, which the Accounting Daily Report reads.
 *   _SECURED      — the write must arrive through Flask, which stamps the caller's REAL role.
 *   _COMM_ACTIONS — the commission rollout hold.
 *
 * Every registration assertion that existed before this file was scoped to the two or three actions
 * its own A-number happened to touch. Nothing walked the surface, so an action could be added to
 * four lists and missed off the fifth and no test anywhere would notice — which is exactly what had
 * happened by the time this was written:
 *
 *   • reverseReceiving — in HANDLERS, _SECURED and _MODULE_MAP, but NOT in MUTATIONS. It unwinds
 *     COGS and inventory with no script lock, and because _logActivity is only reached from inside
 *     the MUTATIONS branch, the audit row it declares can never be written. Both consequences were
 *     invisible: nothing fails, the money just moves unserialised and unlogged.
 *   • eight more writers that take the lock but leave no audit trail, two of them on money.
 *
 * The point of this file is that the NEXT such omission fails here instead of shipping. Anything
 * deliberately absent from a list must say so in EXCEPTIONS below, with its reason — an undocumented
 * gap is a failure, and "documented" means a human wrote down why.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const GAS = fs.readFileSync(path.join(ROOT, 'apps-script/FlowAPI.gs'), 'utf8');

let FAIL = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log('  ok   ' + label);
  else { FAIL++; console.log('  FAIL ' + label + (extra === undefined ? '' : '\n         ' + extra)); }
};

/* ── lifting the five lists ────────────────────────────────────────────────────────────────────
   Brace-balanced, the same technique tests/flow/pr-owner.js:280-289 uses. Comments are interleaved
   through every one of these declarations, so strip them before extracting names — otherwise a
   commented-out entry reads as a live registration. */
function listOf(name) {
  const s = GAS.indexOf('var ' + name + ' = {');
  if (s < 0) throw new Error('no ' + name + ' in FlowAPI.gs');
  let d = 0;
  for (let k = s; k < GAS.length; k++) {
    if (GAS[k] === '{') d++;
    else if (GAS[k] === '}') { d--; if (!d) return GAS.slice(s, k + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
const keysOf = name => {
  const body = strip(listOf(name));
  const out = new Set();
  const re = /(^|[\s{,])([A-Za-z_$][\w$]*)\s*:/g;
  let m;
  while ((m = re.exec(body))) out.add(m[2]);
  return out;
};

const HANDLERS = keysOf('HANDLERS');
const MUTATIONS = keysOf('MUTATIONS');
const MODULE_MAP = keysOf('_MODULE_MAP');
const SECURED = keysOf('_SECURED');
const COMM = keysOf('_COMM_ACTIONS');

console.log('== the five lists were lifted ==');
[['HANDLERS', HANDLERS, 150], ['MUTATIONS', MUTATIONS, 100], ['_MODULE_MAP', MODULE_MAP, 100],
 ['_SECURED', SECURED, 40], ['_COMM_ACTIONS', COMM, 10]]
  .forEach(([n, s, floor]) => ok(n + ' parsed (' + s.size + ' entries)', s.size >= floor,
                                'only ' + s.size + ' — the parser probably broke, not the code'));

/* ── DELIBERATE EXCEPTIONS ─────────────────────────────────────────────────────────────────────
   Every entry needs a reason a person wrote. This is the whole mechanism by which an intentional
   gap stays distinguishable from an oversight. */
const EXCEPTIONS = {
  noAuditRow: {                       // in MUTATIONS, deliberately absent from _MODULE_MAP
    saveDailyNote:      '_dispatch excludes it by name — the note IS the daily report, not an event in it',
    submitDailyReport:  'documented at FlowAPI.gs — the report is the log, logging it would be circular',
    savePfInquiry:      'documented at FlowAPI.gs — a Product Finder inquiry is not a daily-report task',
    saveProofReport:    'A347 — the sales daily report is a private trial; an ActivityLog row would show it in everyone\'s daily report',
    submitProofReport:  'A348 — the same private trial: the 4:30 report of the sales daily report',
    saveClientBookClient:    'A350 — the Client Book is a private trial; each change is its own ClientBookLog row',
    saveClientBookNames:     'A407 — a client\'s other spellings; each change is its own ClientBookLog row',
    setClientBookStatus:     'A350 — the Client Book trial; each change is its own ClientBookLog row',
    archiveClientBookClient: 'A350 — the Client Book trial; each change is its own ClientBookLog row',
    linkClientBookRecords:   'A360 — connecting a record to a client is its own ClientBookLog row',
    unlinkClientBookRecord:  'A360 — the same: each change is its own ClientBookLog row',
    saveVisitPlan:           'A369 — client visits: each change is its own VisitPlanLog row',
    submitVisitPlans:        'A369 — client visits: each change is its own VisitPlanLog row',
    decideVisitPlans:        'A369 — client visits: each decision is its own VisitPlanLog row',
    cancelVisitPlan:         'A369 — client visits: each change is its own VisitPlanLog row',
    markVisitPlanDone:       'A369 — client visits: each change is its own VisitPlanLog row',
    saveSupplierBookSupplier:    'A374 — the supplier list: each change is its own SupplierBookLog row',
    mergeSupplierBookSupplier:   'A374 — the supplier list: a merge is a SupplierBookLog row on both suppliers',
    archiveSupplierBookSupplier: 'A374 — the supplier list: each change is its own SupplierBookLog row',
    importSupplierBookHistory:   'A374 — a run-once fill from past requests; each supplier gets its own SupplierBookLog row',
    importSupplierBookList:      'A374 — the director loads the company\'s supplier file; each supplier gets its own SupplierBookLog row',
    saveCollectionDetails:       'A384 — collection details: each change is its own CollectionBookLog row',
    saveItemDetails:             'A387 — the Item Book: each change is its own ItemBookLog row',
    ackBulletin:                 'A390 — a "Got it" is not a task; one BulletinAcks row per person per post',
    saveShutdown:                'A391 — each change is its own ShutdownLog row (the A369 visits precedent)',
    archiveShutdown:             'A391 — its own ShutdownLog row',
    saveClientDay:               'A438 — clients for today: each change is its own ClientDayLog row',
    logClientDay:                'A438 — its own ClientDayLog row, and the line it adds to the daily report is the record of the work',
    undoClientDay:               'A438 — its own ClientDayLog row',
    uploadScanPhoto:    'A318 — one row per photo would drown the report; the post that cites it is logged',
    ensureItemLabels:   'A318 — making a label code is bookkeeping, not a task',
    logLabelPrint:      'A318 — printing a label is not a task'
  },
  noLock: {                           // in _MODULE_MAP or _SECURED, deliberately absent from MUTATIONS
    getQuotationVersions: 'A452 — a read (secured: one rep\'s prices)', getQuoteForm: 'A452 — a read (secured: clients\' tax types)',
    previewReceivingReversal:      'a preview: reads and reports, writes nothing, so it takes no lock',
    previewOtherPaymentExpenses:   'a preview: reads and reports, writes nothing, so it takes no lock',
    previewDriveMigration:         'a preview',
    previewDriveMigrationReport:   'a preview',
    verifyDriveIntegrity:          'a read-only integrity report',
    previewAPAgingAnomalies:       'a read-only sweep',
    previewQuotationSentAt:        'a preview — pinned as writing nothing by quotation-backfill.js',
    previewCommissionAttribution:  'A239 — a read-only diagnostic',
    previewCommissionOwnerShift:   'a preview',
    previewQuotationOwners:        'a preview',
    previewPricingRequestOwners:   'a preview — pinned by pr-owner.js',
    previewReceivingReversalReport:'a preview',
    previewDueDates:               'A426 D4 — a preview: how every open receivable\'s due date would move; writes nothing',
    previewInvoiceCost:            'A427 F2 — the cost an invoice of a new order will be saved at; writes nothing',
    previewCleanup:                'A426 section 6 — a preview of a clean-up of old records; writes nothing',
    getCleanups:                   'A426 section 6 — the list of clean-ups applied, for Undo; writes nothing',
    getCommissionRequests:         'A207 — a secured READ, deliberately; reads take no lock',
    getCommissionClaimable:        'A207 — a secured READ, deliberately',
    getCommissionPreview:          'a secured READ',
    getTravelReplenishments:       'A212 — a secured READ, deliberately',
    getTravelReceipts:             'A214 — a secured READ, deliberately',
    getTravelFloats:               'A212 — a secured READ; travel-money.js pins it out of MUTATIONS',
    getCommissionPayoutReport:     'a secured READ',
    getCommissionRates:            'A325 — a secured READ (the rate table)',
    auditCommissionIntegrity:      'a read-only audit',
    getSODocCompliance:            'a read',
    getDocComplianceReport:        'a read',
    getScanContext:                'A318 — a secured READ: a code only becomes details for a signed-in scanner role',
    getScanLookup:                 'A318 — a secured READ',
    getLabels:                     'A318 — a secured READ (the label library)',
    getStockInOptions:             'A318 — a secured READ',
    getScanPhotos:                 'A318 — a secured READ',
    getBooksStatus:                'A320 — a secured READ of the books',
    getMonthCheck:                 'A331 — a secured READ (the Month check: the books\' viewers only)',
    getPaymentGuide:               'A331 — a secured READ (the expected EWT, for whoever records payments)',
    getCollectorQueue:             'A323 — a secured READ (director only)',
    getFieldCollectionNotices:     'A323 — a secured READ (accounting / admin / management / director)',
    getAccounts:                   'A320 — a secured READ of the books',
    getAccountRules:               'A320 — a secured READ of the books',
    getTaxCodes:                   'A320 — a secured READ of the books',
    getGLEntries:                  'A320 — a secured READ of the books',
    getGLTrialBalance:             'A320 — a secured READ of the books',
    getBooksInbox:                 'A320 — a secured READ of the books',
    getBooksCoverage:              'A320 — a secured READ of the books',
    getWebRequests:                'A338 — a secured READ (website visitors\' personal data, admin / director)',
    getProofReports:               'A347 — a secured READ (the private trial of the sales daily report, director only)',
    getClientBook:                 'A350 — a secured READ (the Client Book trial: contact emails and phones, director only)',
    getVisitPlans:                 'A369 — a secured READ (client visits: each role its own scope)',
    getSupplierBook:               'A374 — a secured READ (the supplier list: contact people and buy prices)',
    getCollectionBook:             'A384 — a secured READ (collection details: client contacts and banks)',
    getItemBook:                   'A387 — a secured READ (the Item Book list: costs only for the cost roles)',
    getItemCard:                   'A387 — a secured READ (one item card)',
    getItemHistory:                'A387 — a secured READ (an item\'s lines: supplier prices only for the cost roles)',
    getItemPhotos:                 'A387 — a secured READ (an item\'s own photos)',
    getBulletin:                   'A390 — a secured READ (posts by audience; who has seen them for writers)',
    getBulletinFile:               'A390 — a secured READ (an attachment, after an audience check)',
    previewBulletinMemos:          'A390 — a secured READ (what the HR memo import would do; nothing is written)',
    getShutdowns:                  'A391 — a secured READ (the shutdown calendar)',
    getClientDay:                  'A438 — a secured READ (clients for today: a rep\'s own, or everyone\'s for the four reading roles)',
    checkClientDay:                'A438 — reads what the rep recorded elsewhere (seconds long) without the lock, and takes the script lock itself (_ctdApply) only to write',
    getCalendar:                   'A434 — a secured READ (the calendar: every rep\'s visits and the shutdowns)',
    getFollowUpGuide:              'A393 — a secured READ (the follow-up guide)',
    getClientHub:                  'A396 — a secured READ (the client information hub)',
    getClientHubFile:              'A396 — a secured READ (an accreditation file)',
    getCandidateEvals:             'A400 — a secured READ (candidates\' evaluation forms)',
    getCandidateEvalFile:          'A400 — a secured READ (an evaluation form file)',
    getSalesPlan:                  'A403 — a secured READ (a rep\'s sales plan: sales, costs, pipeline)',
    getSalesActivity:              'A403 — a secured READ (a rep\'s daily activity)',
    getClientHubSales:             'A404 — a secured READ (every client\'s sales activity, director and management)',
    getOrderQuotationLinks:        'A407 — a secured READ (the year\'s orders and their quotations, director only)',
    collectWebsiteRequestsNow:     'A338 — fetches from the website first, then takes its own short tryLock to file; holding the 20 s mutation lock across a network call would stall every user action',
    peGetTables:                   'A340 — a secured READ (the director\'s pricing tables)',
    peListRecords:                 'A340 — a secured READ (the director\'s priced quotations)',
    peGetRecord:                   'A340 — a secured READ (one priced quotation)',
    getBankDetails:                'A432 — a secured READ (one whole bank account number, paying roles only)',
    getClientReview:               'A432 — a secured READ (the client master review)',
    previewClientMerge:            'A432 — a secured READ (what a merge would do; nothing is written)',
    getReviewLists:                'A432 — a secured READ (the Month check review lists)',
    getDirectorDay:                'A447 — a secured READ (the director\'s home in small reads; the carry-over getClientDay may write takes its own lock)',
    getAdminDay:                   'A451 — a secured READ (admin\'s home in small reads; the same carry-over)'
  }
};

/* ── 1 · HANDLERS is the universe ──────────────────────────────────────────────────────────── */
console.log('\n== every other list is a subset of HANDLERS ==');
[['MUTATIONS', MUTATIONS], ['_MODULE_MAP', MODULE_MAP], ['_SECURED', SECURED], ['_COMM_ACTIONS', COMM]]
  .forEach(([n, s]) => {
    const orphans = [...s].filter(a => !HANDLERS.has(a));
    ok(n + ' ⊆ HANDLERS', orphans.length === 0,
       'unreachable — registered but _dispatch has no handler: ' + orphans.join(', '));
  });

/* ── 2 · THE DEFECT THIS FILE WAS WRITTEN FOR ──────────────────────────────────────────────────
   _logActivity is called ONLY from inside the MUTATIONS branch of _dispatch. An action carrying a
   _MODULE_MAP row but no MUTATIONS membership has declared an audit row that can never be written —
   and, far worse, is a writer running with no script lock. */
console.log('\n== an audit row is only reachable from inside the MUTATIONS branch ==');
{
  const dead = [...MODULE_MAP].filter(a => !MUTATIONS.has(a) && !EXCEPTIONS.noLock[a]);
  ok('_MODULE_MAP ⊆ MUTATIONS (or documented)', dead.length === 0,
     'declares an audit row that can NEVER be written, and takes no lock: ' + dead.join(', '));
}

/* ── 3 · every secured writer takes the lock ───────────────────────────────────────────────────
   _SECURED means "this decides or moves money". Anything in it that is not a documented read must
   be serialised, or two approvals can interleave on the same row. */
console.log('\n== every _SECURED action either takes the lock or is a documented read ==');
{
  const unlocked = [...SECURED].filter(a => !MUTATIONS.has(a) && !EXCEPTIONS.noLock[a]);
  ok('_SECURED writers ⊆ MUTATIONS (or documented)', unlocked.length === 0,
     'moves money with NO script lock: ' + unlocked.join(', '));
}

/* ── 4 · every writer leaves a trail ───────────────────────────────────────────────────────────
   The Accounting Daily Report is built from ActivityLog. A writer with no row is a change nobody
   can see afterwards. */
console.log('\n== every writer leaves an audit row, or says why not ==');
{
  const silent = [...MUTATIONS].filter(a => !MODULE_MAP.has(a) && !EXCEPTIONS.noAuditRow[a]);
  ok('MUTATIONS ⊆ _MODULE_MAP (or documented)', silent.length === 0,
     'writes with no audit row and no stated reason: ' + silent.join(', '));
}

/* ── 5 · the three _SECURED mirrors ────────────────────────────────────────────────────────────
   FlowAPI.gs decides, blueprints/flow.py enforces, flow-api.js routes. If the client's copy omits
   an action the other two secure, the POST goes direct and the server rejects it — the feature
   simply stops working, with no clue why. travel-receipts.js already compares these, but with a
   [A-Za-z]+ name pattern that silently drops any action containing a digit or underscore. Widened. */
console.log('\n== the three _SECURED copies agree ==');
{
  const py = fs.readFileSync(path.join(ROOT, 'blueprints/flow.py'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'dashboard/js/flow-api.js'), 'utf8');
  const pyBlock = (py.match(/SECURED_ACTIONS\s*=\s*\[([\s\S]*?)\n\]/) || [])[1];
  const jsBlock = (js.match(/FLOW_SECURED_ACTIONS\s*=\s*\[([\s\S]*?)\n\]/) || [])[1];
  ok('both mirrors were found', !!pyBlock && !!jsBlock);
  const names = (block, com) => new Set(
    (block || '').split('\n').map(l => l.replace(com, '')).join(' ')
      .match(/['"]([A-Za-z_$][\w$]*)['"]/g)?.map(s => s.slice(1, -1)) || []);
  const P = names(pyBlock, /#.*$/), J = names(jsBlock, /\/\/.*$/);
  const diff = (a, b) => [...a].filter(x => !b.has(x));
  ok('FlowAPI.gs vs blueprints/flow.py', diff(SECURED, P).length === 0 && diff(P, SECURED).length === 0,
     'only in .gs: [' + diff(SECURED, P) + ']  only in .py: [' + diff(P, SECURED) + ']');
  ok('FlowAPI.gs vs dashboard/js/flow-api.js', diff(SECURED, J).length === 0 && diff(J, SECURED).length === 0,
     'only in .gs: [' + diff(SECURED, J) + ']  only in .js: [' + diff(J, SECURED) + ']');
}

/* ── A432 · the read door ────────────────────────────────────────────────────────────────
   FlowAPI 210 refuses a plain read that does not carry the secret, and Flask's /flow/read is the only thing that adds
   it for a read. So its READ_ACTIONS must be exactly FlowAPI's plain reads: one missing and that page's list stops
   loading; a mutation on it would be a write through a door that never asks the role-based questions /flow/secure does. */
console.log('\n== the read door (/flow/read) ==');
{
  const py = fs.readFileSync(path.join(ROOT, 'blueprints/flow.py'), 'utf8');
  const block = (py.match(/READ_ACTIONS\s*=\s*frozenset\(\[([\s\S]*?)\n\]\)/) || [])[1];
  ok('READ_ACTIONS was found in blueprints/flow.py', !!block);
  const R = new Set(((block || '').replace(/#.*$/mg, '').match(/"([A-Za-z_$][\w$]*)"/g) || []).map(x => x.slice(1, -1)));
  const plain = new Set([...HANDLERS].filter(a => !MUTATIONS.has(a) && !SECURED.has(a)));
  const diff = (a, b) => [...a].filter(x => !b.has(x));
  ok('READ_ACTIONS is exactly FlowAPI\'s plain reads (HANDLERS − MUTATIONS − _SECURED)', diff(plain, R).length === 0 && diff(R, plain).length === 0,
     'missing from flow.py: [' + diff(plain, R) + ']  not a plain read: [' + diff(R, plain) + ']');
  ok('no mutation can pass the read door', [...R].every(a => !MUTATIONS.has(a)));
  const pub = keysOf('_PUBLIC_READS');
  ok('_PUBLIC_READS is only getVersion', pub.size === 1 && pub.has('getVersion'), '[' + [...pub] + ']');
  ok('FlowAPI asks _readBlocked in _dispatch', /_securedBlocked\(action, params\) \|\| _readBlocked\(action, params\)/.test(GAS));
  const js = fs.readFileSync(path.join(ROOT, 'dashboard/js/flow-api.js'), 'utf8');
  ok('the browser holds no /exec address', !/script\.google\.com\/macros/.test(js) && /const FLOW_API_URL = '\/flow\/read'/.test(js));
}

/* ── AS-2 · no mutation goes over GET ─────────────────────────────────────────────────────────
   FlowAPI's doGet refuses every MUTATIONS action, so a fetchFlow('<mutation>') literal anywhere in
   the dashboard would be a write that silently stopped working. postFlow is the only way to write. */
console.log('\n== no fetchFlow() of a mutation ==');
{
  const dir = path.join(ROOT, 'dashboard');
  const files = [...fs.readdirSync(path.join(dir, 'js')).filter(f => f.endsWith('.js')).map(f => path.join(dir, 'js', f)),
                 ...fs.readdirSync(dir).filter(f => f.endsWith('.html')).map(f => path.join(dir, f))];
  const bad = [];
  files.forEach(f => {
    const src = fs.readFileSync(f, 'utf8');
    (src.match(/fetchFlow\(\s*['"]([A-Za-z_$][\w$]*)['"]/g) || []).forEach(m => {
      const a = m.match(/['"]([^'"]+)['"]/)[1];
      if (MUTATIONS.has(a)) bad.push(path.basename(f) + ':' + a);
    });
  });
  ok('every mutation the browser sends goes through postFlow', bad.length === 0, bad);
}

/* ── 6 · every action the browser calls actually exists ────────────────────────────────────────
   Three call shapes, and missing any one of them makes this check lie. The plain literal is the
   easy 134; the ternary form hides 7 more (a naive scan reports those as unused handlers); and 15
   sites pass `action` as a PARAMETER, so their literals live at the caller of a small local helper
   and only a second pass over the helper name finds them. */
console.log('\n== every action the browser can call resolves in HANDLERS ==');
{
  const dir = path.join(ROOT, 'dashboard');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name === 'js') walk(p); }
      else if (e.name.endsWith('.js') || e.name.endsWith('.html')) files.push(p);
    }
  })(dir);
  const src = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');

  const called = new Set();
  const add = re => { let m; while ((m = re.exec(src))) { for (let i = 1; i < m.length; i++) if (m[i]) called.add(m[i]); } };
  add(/\b(?:postFlow|fetchFlow)\(\s*['"]([A-Za-z_$][\w$]*)['"]/g);                       // literal
  add(/\b(?:postFlow|fetchFlow)\(\s*[\w$.]+\s*\?\s*['"]([A-Za-z_$][\w$]*)['"]\s*:\s*['"]([A-Za-z_$][\w$]*)['"]/g); // ternary
  // the dynamic-dispatch helpers: their first argument is the action name
  ['_qAction', '_poAction', '_prAct', 'tvAct', 'daApprove', 'daReject', 'mfApprove', 'mfReject',
   'miDecide', 'llBackfill', 'grab'].forEach(h =>
    add(new RegExp('\\b' + h + '\\(\\s*[\'"]([A-Za-z_$][\\w$]*)[\'"]', 'g')));
  add(/generateFlowPdf\([^,]+,[^,]+,\s*['"]([A-Za-z_$][\w$]*)['"]/g);
  /* quotation-board-model.js drives its moves from a table of `action: 'X'` literals. That key shape
     is ALSO the legacy Code.gs call form used all over api.js, and Code.gs has its own switch-based
     registry that this audit deliberately does not cover — so read it from that one file only,
     rather than sweeping `action:` everywhere and reporting 170 legacy actions as broken. */
  {
    const board = fs.readFileSync(path.join(dir, 'js/quotation-board-model.js'), 'utf8');
    let m; const re = /action:\s*['"]([A-Za-z_$][\w$]*)['"]/g;
    while ((m = re.exec(board))) called.add(m[1]);
  }

  const unknown = [...called].filter(a => !HANDLERS.has(a));
  console.log('     Flow action names seen: ' + called.size +
              ' · resolved in HANDLERS: ' + (called.size - unknown.length));
  ok('every action the browser sends to the Flow backend resolves in HANDLERS', unknown.length === 0,
     '_dispatch would answer "Unknown action" for: ' + unknown.join(', '));
}

console.log('\n' + (FAIL ? FAIL + ' FAILURE(S)' : 'all ok'));
process.exit(FAIL ? 1 : 0);
