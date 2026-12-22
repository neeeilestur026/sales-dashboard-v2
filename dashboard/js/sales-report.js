/* sales-report.js — A348 · the Sales Daily Report (redesigned), first on the director's dashboard, a private trial.
 *
 * The report is the count: the portal fills what it already logs (work email, PRs, quotations), the person logs a
 * call, visit or result as one line with a link, and the 4:30 report is the numbers on this page plus one line of
 * blocker (A349: the 8:00 huddle card is gone, Neil 21 Oct). A desk day is the normal day; the visit form only shows on a visit day.
 *
 * Numbers: js/sales-report-model.js (pure, tested). Saving: saveProofReport / submitProofReport / getProofReports
 * (FlowAPI 177), secured and director-only while it is a trial — nothing here touches the real call log, the client
 * visits or the quotations. Every change is saved as it is made; if a save fails it is kept on this computer.
 *
 * A363 (Neil, 22 Oct 2026: the new daily report on each person's own dashboard; the old one is not touched). Two places:
 *   · salesReport(id) — the director's dashboard: his own trial day, or ("Whose report") a rep's own report, READ ONLY —
 *     what they logged and whether they submitted, their records and sent mail; their received mail stays theirs.
 *   · salesReport(id, { own: true }) — a rep's own page (my-daily-report.html): their day, saved under their name
 *     (FlowAPI 184 lets each person save and read only their own report).
 * A366 · salesReport(id, { view: { name, username, day } }) — the team daily reports page (management, the director): one
 *     person's own report, read only, fixed to them and to the page's date; salesReportShow(person, day) moves it to
 *     another person or day. No roster read, no person kept on this computer, no picker. */

const SR_UI = { me: null, self: null, selfRole: '', own: false, view: false, seq: 0, ro: false, people: [], ix: null, day: '', saved: {}, failed: [], backend: true, backendMsg: '', state: null, unsaved: false,
                sent: null, sentState: '', sentWhy: '', sentTry: 0, mailSeq: 0, received: null, receivedState: '', weekEmails: {}, weekOffset: 0, feed: 'all',
                showVisitForm: false, chain: Promise.resolve(), timer: 0, back: null, nums: null };

function _srE(s) { return typeof flowEsc === 'function' ? flowEsc(s) : String(s == null ? '' : s); }
function _srNowMin() { const d = new Date(); return ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes(); }   // Manila, UTC+8
function _srNowIso() { return new Date().toISOString(); }
function _srId(id) { return document.getElementById(id); }

/* ── the draft on this computer (only when a save has not gone through) ───────────────────────── */
function _srDraftKey(day) { return 'hx_sr_draft:' + ((SR_UI.me && SR_UI.me.username) || 'me') + ':' + day; }
function _srDraftGet(day) { try { const v = JSON.parse(localStorage.getItem(_srDraftKey(day)) || 'null'); return v && v.report ? v : null; } catch (e) { return null; } }
function _srDraftPut(day, report) { try { localStorage.setItem(_srDraftKey(day), JSON.stringify({ t: Date.now(), report })); } catch (e) {} }
function _srDraftDrop(day) { try { localStorage.removeItem(_srDraftKey(day)); } catch (e) {} }

/* ── load ─────────────────────────────────────────────────────────────────────────────────────── */

async function salesReport(id, opts) {
  const el = _srId(id);
  if (!el) return;
  const s = (typeof getSession === 'function' && getSession()) || {};
  const name = String(s.name || s.username || '').trim();
  SR_UI.self = { name, username: String(s.username || ''), first: name.split(/\s+/)[0] || 'You' };
  SR_UI.selfRole = String(s.role || '').toLowerCase();
  SR_UI.own = !!(opts && opts.own);
  SR_UI.me = SR_UI.self;
  SR_UI.day = SR_UI.day || flowToday();
  if (opts && opts.view) {                                 // A366 — one person's own report, read only
    SR_UI.view = true; SR_UI.people = [];
    _srViewPerson(opts.view);
    SR_UI.day = opts.view.day || flowToday();
    await _srLoad(false);
    return;
  }
  if (!SR_UI.own && typeof apiGetUsers === 'function') {   // A363 — the reps whose own report the director can read
    const users = await apiGetUsers().then(r => (r && (r.data || r.users)) || []).catch(() => []);
    SR_UI.people = users.filter(u => String(u.role || '').toLowerCase() === 'sales')
      .map(u => ({ name: String(u.fullName || u.name || u.username || '').trim(), username: String(u.username || '') })).filter(u => u.name)
      .sort((a, b) => a.name.localeCompare(b.name));
    const kept = _srPickGet(), hit = SR_UI.people.find(u => u.name === kept);
    if (hit) _srPick(hit.name, true);
  }
  await _srLoad(false);
}
/* A366 — the team daily reports page moves the one report to another person or day. */
function _srViewPerson(v) {
  const n = String(v.name || '').trim();
  SR_UI.me = { name: n, username: String(v.username || ''), first: n.split(/\s+/)[0] || n };
  SR_UI.ro = true;
  SR_UI.weekEmails = {}; SR_UI.weekOffset = 0; SR_UI.feed = 'all';
}
async function salesReportShow(person, day) {
  if (!SR_UI.view || !person) return;
  if (SR_UI.ix && _srSame(SR_UI.me.name, person.name)) { if (day && day !== SR_UI.day) _srOpenDay(day); return; }
  _srViewPerson(person);
  if (day) SR_UI.day = day;
  await _srLoad(false);
}
/* A363 — whose report the director is reading: his own trial day ('') or a rep's own report, read only. */
function _srPickGet() { try { return localStorage.getItem('hx_sr_person') || ''; } catch (e) { return ''; } }
function _srPickPut(v) { try { localStorage.setItem('hx_sr_person', v); } catch (e) {} }
function _srPick(name, quiet) {
  const u = SR_UI.people.find(x => x.name === name);
  SR_UI.me = u ? { name: u.name, username: u.username, first: u.name.split(/\s+/)[0] || u.name } : SR_UI.self;
  SR_UI.ro = !!u && !_srSame(u.name, SR_UI.self.name);
  SR_UI.weekEmails = {};
  if (!quiet) { _srPickPut(u ? u.name : ''); _srLoad(false); }
}

async function _srLoad(fresh) {
  const seq = ++SR_UI.seq;                                 // A366 — a slower load for an earlier person is dropped
  const body = _srId('srBody');
  if (body) body.innerHTML = '<div class="dh-empty">Reading your day…</div>';
  const today = flowToday(), from = srAddDays(today, -42), opt = fresh ? { fresh: true } : {};
  const failed = [];
  const get = (label, action, params) => fetchFlow(action, params || {}, opt)
    .then(r => { if (!r || r.success === false) throw new Error('no'); return r.data; })
    .catch(() => { failed.push(label); return null; });
  const saved = (typeof postFlow === 'function' ? postFlow('getProofReports', Object.assign({ from: srAddDays(today, -42), to: today }, SR_UI.view ? { user: SR_UI.me.name } : {})) : Promise.reject(new Error('no')))
    .then(r => (r && r.success ? { ok: true, data: r.data || [] } : { ok: false, message: (r && r.message) || '' }))
    .catch(e => ({ ok: false, message: String(e && e.message || '') }));
  /* A350 — the Client Book trial: its clients to link to and the day's changes. Quiet without FlowAPI 178. */
  const book = SR_UI.view && SR_UI.selfRole !== 'director' ? Promise.resolve(null)   // A366 — the Client Book stays its owner's and the director's
    : (typeof postFlow === 'function' ? postFlow('getClientBook', {}) : Promise.reject(new Error('no'))).then(r => (r && r.success ? r : null)).catch(() => null);
  /* A369 — client visits, the new itinerary: the day's planned stops beside the weekly plan's. Quiet before FlowAPI 186. */
  const plans = (typeof postFlow === 'function' ? postFlow('getVisitPlans', { from, to: today }) : Promise.reject(new Error('no')))
    .then(r => (r && r.success ? r.data || [] : [])).catch(() => []);
  /* A407 — the person's follow-up guide (FlowAPI 204): the report's "Follow-ups due" is the guide's own list. Quiet before 204. */
  const guideP = (typeof postFlow === 'function' ? postFlow('getFollowUpGuide', SR_UI.view ? { user: SR_UI.me.name } : {}) : Promise.reject(new Error('no')))
    .then(r => (r && r.success && r.planFrom && _srSame(r.user, SR_UI.me.name) ? r : null)).catch(() => null);
  const [quotations, salesOrders, quotationEmails, settings, prs, activity, calls, visits, itineraries, mine, clientBook, visitPlans, guide] = await Promise.all([
    get('quotations', 'getQuotations'), get('sales orders', 'getSalesOrders'), get('quotation emails', 'getQuotationEmails'),
    get('settings', 'getFlowSettings'), get('purchase requests', 'getPricingRequests'),
    get('activity log', 'getActivityLog', { from, to: today }), get('call log', 'getSalesCalls', { from, to: today }),
    get('client visits', 'getClientVisits', { from, to: today }), get('weekly plans', 'getWeeklyItineraries'), saved, book, plans, guideP
  ]);
  if (seq !== SR_UI.seq) return;
  SR_UI.failed = failed;
  SR_UI.ix = srIndex({ today, quotations, salesOrders, quotationEmails, settings, prs, activity, calls, visits, itineraries, book: clientBook, visitPlans, guide });
  SR_UI.saved = {};
  SR_UI.backend = mine.ok;
  SR_UI.backendMsg = mine.ok ? '' : mine.message;
  (mine.data || []).forEach(r => { if (r && r.date && String(r.user || '').toLowerCase() === SR_UI.me.name.toLowerCase()) SR_UI.saved[r.date] = r; });   // the person's own
  SR_UI.weekEmails = {};
  _srOpenDay(SR_UI.day);
  _srClientsRead();
}

/* A439 — Clients for today inside the report (js/clients-today-report.js): one read of the same 42 days, after the report
   is drawn. Nothing is shown where the list is off, not deployed yet, or this person has none. */
function _srClientsRead() {
  if (typeof ctrRead !== 'function') return Promise.resolve();
  if (!SR_UI.clientsWired) { SR_UI.clientsWired = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && SR_UI.clients && Date.now() - SR_UI.clientsAt > 60 * 1000) _srClientsRead(); }); }   // back from Clients for today
  const who = SR_UI.me.name;
  return ctrRead({ user: who, from: srAddDays(SR_UI.ix.today, -42) }).then(r => { if (r && who === SR_UI.me.name) { SR_UI.clients = r; SR_UI.clientsOf = who; SR_UI.clientsAt = Date.now(); _srClients(); } });
}
function _srClientDay() { return SR_UI.clients && SR_UI.clientsOf === SR_UI.me.name ? ctmReport(SR_UI.clients, SR_UI.me.name, SR_UI.day) : null; }
function _srClients() {
  const el = _srId('srClients'); if (!el) return;
  const saved = SR_UI.saved[SR_UI.day], own = SR_UI.own && !SR_UI.ro, rep = SR_UI.clients && (SR_UI.clients.people || []).some(n => _srSame(n, SR_UI.me.name));
  const html = typeof ctrHtml === 'function' ? ctrHtml(_srClientDay(), { own, rep, name: SR_UI.me.name, day: SR_UI.day, today: SR_UI.ix.today, sent: saved && saved.submittedAt && saved.snapshot ? saved.snapshot.clients : null }) : '';
  el.hidden = !html; if (el._html !== html) { el._html = html; el.innerHTML = html; }
}
/** The day's numbers with the clients list's, for a save and for the 4:30 report. */
function _srWithClients(snap) { const c = typeof ctmReportSnap === 'function' ? ctmReportSnap(_srClientDay()) : null; if (c) snap.clients = c; return snap; }

/** Show one day: the saved report, or this computer's copy when a save of it did not go through. */
function _srOpenDay(day) {
  clearTimeout(SR_UI.timer);
  SR_UI.day = day;
  SR_UI.weekOffset = 0;
  SR_UI.showVisitForm = false;
  const saved = SR_UI.saved[day], draft = SR_UI.ro ? null : _srDraftGet(day);   // another person's day is never this computer's draft
  const savedAt = saved && saved.updatedAt ? Date.parse(saved.updatedAt) || 0 : 0;
  SR_UI.state = srFill(draft && draft.t > savedAt ? draft.report : saved ? saved.report : null);
  SR_UI.unsaved = !!(draft && draft.t > savedAt);
  SR_UI.sent = null; SR_UI.sentState = 'loading'; SR_UI.sentWhy = ''; SR_UI.sentTry = 0; SR_UI.received = null; SR_UI.receivedState = 'loading';
  _srRenderDay();
  _srMail(day);
}

/* ── the mail: the day's sent list, and the inbox for received mail ───────────────────────────── */

/* A405 — a read that fails for any reason but "not connected" is tried again after 2 s and 6 s before the tile says it
   could not read, with the server's reason and a Try again button. One chain of tries at a time (mailSeq). */
const SR_MAIL_WAITS = [2000, 6000];
async function _srMail(day, attempt, tok) {
  attempt = attempt || 0;
  if (!attempt) tok = ++SR_UI.mailSeq;
  let sent = null, sentState = 'error', received = null, receivedState = 'error', why = '';
  const who = SR_UI.me.name, same = () => SR_UI.day === day && SR_UI.me.name === who && SR_UI.mailSeq === tok;   // A366 — the same day AND person
  try {
    const r = typeof apiFetchEmailLogToday === 'function' ? await apiFetchEmailLogToday(SR_UI.ro ? SR_UI.me.username : undefined, day) : null;
    if (r && r.success !== false && !r.needsSetup) { sent = r.emails || []; sentState = 'ok'; }
    else if (r && r.needsSetup) { sentState = 'setup'; why = String(r.message || ''); }
    else why = String((r && r.message) || (r ? '' : 'the page could not ask the server'));
  } catch (e) { sentState = 'error'; why = 'no answer from the server'; }
  if (!same()) return;
  if (sentState === 'error' && attempt < SR_MAIL_WAITS.length) {
    SR_UI.sentTry = attempt + 1; SR_UI.sentWhy = why;
    _srRefresh();
    await new Promise(res => setTimeout(res, SR_MAIL_WAITS[attempt]));
    if (!same()) return;
    return _srMail(day, attempt + 1, tok);
  }
  SR_UI.sent = sent; SR_UI.sentState = sentState; SR_UI.sentWhy = why; SR_UI.sentTry = 0;
  SR_UI.weekEmails[day] = sent;                            // null: the week table shows "—" for it, and does not read it again
  _srRefresh();
  /* Received mail: the inbox feed (the person's own mailbox, newest first, up to 250 messages and 60 days back),
     narrowed to the day here. TODO: a date-windowed inbox read on the server, so a busy mailbox loses nothing. */
  const back = Math.round((Date.parse(SR_UI.ix.today) - Date.parse(day)) / 86400000) + 1;
  if (SR_UI.ro) receivedState = 'private';                 // A363 — a person's inbox is theirs; the director reads their sent mail only
  else if (back <= 60 && typeof apiFetchEmailFeed === 'function' && sentState !== 'setup') {
    try {
      const r = await apiFetchEmailFeed('inbox', Math.max(1, back));
      if (r && r.success !== false && Array.isArray(r.emails || r.items || r.messages)) { received = r.emails || r.items || r.messages; receivedState = 'ok'; }
    } catch (e) { receivedState = 'error'; }
  } else if (back > 60) receivedState = 'old';
  else if (sentState === 'setup') receivedState = 'setup';
  if (!same()) return;
  SR_UI.received = received; SR_UI.receivedState = receivedState;
  _srRefresh();
}

/* ── saving ───────────────────────────────────────────────────────────────────────────────────── */

/** Save the day as it stands now. Saves run one after another, so two quick changes never cross. */
function _srSave(opts) {
  if (SR_UI.ro) return SR_UI.chain;                        // A363 — another person's report is read, never written
  const day = SR_UI.day, o = opts || {};
  const report = JSON.parse(JSON.stringify(SR_UI.state));
  _srDraftPut(day, report);
  SR_UI.unsaved = true;
  _srStatus('Saving…', '');
  SR_UI.chain = SR_UI.chain.then(async () => {
    let r;
    const params = { date: day, reportJson: JSON.stringify(report), portalJson: JSON.stringify(_srLiveNumbers()) };
    try {
      if (o.submit) r = await postFlow('submitProofReport', Object.assign(params, { snapshotJson: JSON.stringify(o.snapshot) }));
      else r = await postFlow('saveProofReport', params);
    } catch (e) { r = { success: false, message: String(e && e.message || e) }; }
    if (r && r.success) {
      const prev = SR_UI.saved[day] || {};
      SR_UI.saved[day] = Object.assign({}, prev, { date: day, user: SR_UI.me.name, report, updatedAt: r.updatedAt || _srNowIso(), reportNo: r.reportNo,
        submittedAt: r.submittedAt || prev.submittedAt || '', snapshot: o.submit ? o.snapshot : prev.snapshot || null });
      if (r.givenAt !== undefined && r.givenAt !== '') SR_UI.saved[day].report.am.givenAt = r.givenAt;
      srMergeKept(SR_UI.saved[day].report, r.kept);   // A438 — lines from Clients for today
      SR_UI.backend = true;
      if (day === SR_UI.day) {
        if (r.givenAt) SR_UI.state.am.givenAt = r.givenAt;
        srMergeKept(SR_UI.state, r.kept);
        SR_UI.unsaved = false;
        _srDraftDrop(day);
        _srRefresh();
      }
      return r;
    }
    const msg = r && r.message ? r.message : 'The save did not go through.';
    if (r && r.alreadySubmitted && day === SR_UI.day) {
      SR_UI.saved[day] = Object.assign({}, SR_UI.saved[day] || {}, { submittedAt: r.submittedAt });
      _srRefresh();
    }
    if (day === SR_UI.day) _srStatus(/Unknown action|not a secured action/i.test(msg)
      ? 'Not saved — the FlowAPI update (' + (SR_UI.own ? '184' : '177') + ') is not pasted yet. Kept on this computer.' : 'Not saved — ' + msg + ' Kept on this computer.', 'bad');
    return r;
  });
  return SR_UI.chain;
}

function _srStatus(text, tone) {
  const el = _srId('srState');
  if (!el) return;
  el.textContent = text;
  el.className = 'sr-state' + (tone ? ' ' + tone : '');
}
function _srSetState() {
  const saved = SR_UI.saved[SR_UI.day];
  if (SR_UI.ro) { _srStatus(saved && saved.updatedAt ? 'Last saved ' + srClock(saved.updatedAt) : 'Nothing saved for this day', ''); return; }
  if (SR_UI.unsaved) _srStatus('Not saved yet — kept on this computer', 'warn');
  else if (saved && saved.updatedAt) _srStatus('Saved ' + srClock(saved.updatedAt), 'ok');
  else _srStatus('Nothing saved for this day yet', '');
}

/* ── the numbers right now ────────────────────────────────────────────────────────────────────── */

function _srNums() {
  const ix = SR_UI.ix, me = SR_UI.me, day = SR_UI.day, now = _srNowMin(), st = SR_UI.state;
  const dt = srDayType(ix, me, day, st);
  const saved = SR_UI.saved[day], subMail = saved && saved.submittedAt && saved.snapshot ? saved.snapshot.emailsSent : null;   // A402
  const mail = { state: SR_UI.sentState, attempt: SR_UI.sentTry, why: SR_UI.sentWhy };   // A405
  return { dt, portal: srPortalTiles(ix, me, day, SR_UI.sent, now, subMail, mail), mine: srMineTiles(ix, me, day, st, now, dt),
           fu: srFollowUps(ix, me, day, st), other: srOtherFollowUps(ix, me, day, st), linked: srLinked(st, day) };
}
function _srLiveNumbers() { const n = SR_UI.nums || _srNums(); return _srWithClients(srSnapshot(n.portal, n.mine, SR_UI.day, SR_UI.state)); }

/* ── the page ─────────────────────────────────────────────────────────────────────────────────── */

function _srRenderDay() {
  const head = _srId('srHead'), body = _srId('srBody'), ix = SR_UI.ix;
  if (!head || !body || !ix) return;
  const day = SR_UI.day, me = SR_UI.me;
  const ro = SR_UI.ro, dis = ro ? ' disabled' : '';
  const pick = SR_UI.own || !SR_UI.people.length ? '' : '<label class="tr-pick"><span>Whose report</span><select class="sr-in" id="srWho" aria-label="Whose report to read">' +
    '<option value="">Me (my trial)</option>' + SR_UI.people.filter(u => !_srSame(u.name, SR_UI.self.name)).map(u => '<option' + (u.name === me.name && ro ? ' selected' : '') + '>' + _srE(u.name) + '</option>').join('') + '</select></label>';
  head.innerHTML =
    '<div class="sr-title"><h2>' + (SR_UI.own ? 'My daily report' : 'Sales Daily Report') + '</h2><span class="sr-who">' + _srE(me.name) + '</span>' + (ro ? '<span class="sr-chip">Read only</span>' : '') + '</div>' +
    '<div class="dh-actions sr-tools">' + pick +
      (SR_UI.view ? '<span class="sr-who">' + _srE(srDayLong(day)) + '</span>'   // A366 — the page's date stepper owns the day
        : '<div class="sr-daypick"><button type="button" class="sr-step" data-step="-1" aria-label="Previous day">‹</button>' +
        '<input type="date" class="sr-date" id="srDate" value="' + day + '" min="' + srAddDays(ix.today, -28) + '" max="' + ix.today + '" aria-label="Report date">' +
        '<button type="button" class="sr-step" data-step="1" aria-label="Next day">›</button></div>') +
      '<div class="sr-seg" role="group" aria-label="Day type"><button type="button" data-daytype="desk"' + dis + '>Desk day</button><button type="button" data-daytype="visit"' + dis + '>Visit day</button></div>' +
      '<span class="sr-state" id="srState" role="status"></span>' +
      '<button type="button" class="dh-btn" data-print>Print / PDF</button></div>' +
    '<div class="sr-chips" id="srChips"></div>';
  const notes = [];
  if (!SR_UI.backend) notes.push('<div class="dh-banner warn">' + (ro ? 'Saved reports need the FlowAPI update (version ' + (SR_UI.view ? '185' : '184') + ') before they can be read here.' : 'Saving needs the FlowAPI update (version ' + (SR_UI.own ? '184' : '177') + '). Until it is pasted, what you log is kept on this computer only.') +
    (SR_UI.backendMsg && !/Unknown action|not a secured action/i.test(SR_UI.backendMsg) ? ' (' + _srE(SR_UI.backendMsg) + ')' : '') + '</div>');
  if (SR_UI.failed.length) notes.push('<div class="dh-banner warn">Could not read: ' + _srE(SR_UI.failed.join(', ')) + '. The numbers that need them may be short — reload the page.</div>');
  if (SR_UI.state.legacy) notes.push('<p class="dh-meta">This day was first filled in with the earlier trial form; what you typed there is kept with the report.</p>');
  body.innerHTML = notes.join('') +
    '<p class="sr-trial">' + (ro ? 'Read only — ' + _srE(me.name) + '\'s own report: the lines they logged, their 4:30 report, and the portal\'s count of their records and sent mail. Their received mail' +
        (SR_UI.view && SR_UI.selfRole !== 'director' ? ' and Client Book stay' : ' stays') + ' private to them.'
      : SR_UI.own ? 'Your daily report. Nothing here changes the real call log, visits or quotations.'
      : 'Trial — only you can see this report. Nothing here changes the real call log, visits or quotations.') + '</p>' +

    '<section class="sr-block" aria-labelledby="srNumsH"><h3 id="srNumsH">Today\'s numbers</h3>' +
      '<p class="sr-rowlab ok">The portal fills these</p><div class="sr-tiles" id="srTilesA"></div>' +
      '<p class="sr-rowlab mine">From my log lines</p><div class="sr-tiles" id="srTilesB"></div></section>' +

    '<section class="sr-block sr-ctsec" id="srClients" hidden></section>' +   // A439

    (ro ? '<section class="sr-block"><h3>Follow-ups due today <span class="sr-count" id="srFuCount"></span></h3><div id="srFu"></div></section>'
        : '<section class="sr-block sr-two"><div class="sr-col"><h3>Follow-ups due today <span class="sr-count" id="srFuCount"></span></h3><div id="srFu"></div>' +
          '<label class="sr-fupick">Follow up another quotation<select class="sr-in" id="srFuPick"></select></label></div>' +   // A367
      '<div class="sr-col"><h3>Log a call — one line, right after</h3>' + _srCallForm() + '</div></section>') +

    '<section class="sr-block"><div class="sr-bar"><h3>' + (ro ? _srE(me.first) + '\'s log today' : 'My log today') + '</h3>' + (ro ? '' : '<div class="sr-quick">' +
      '<button type="button" class="dh-btn" data-new="Quote result">+ Quote result</button>' +
      '<button type="button" class="dh-btn" data-new="Performance call">+ Performance call</button>' +
      '<button type="button" class="dh-btn" data-new="Sales order">+ Sales order</button>' +
      '<button type="button" class="dh-btn" data-new="Other task">+ Other task</button>' +   // A371
      '<button type="button" class="dh-btn" data-new="Meeting">+ Meeting or survey</button></div>') + '</div>' +   // A403
      '<div class="sr-scroll"><table class="sr-table sr-log"><thead><tr><th scope="col">Time</th><th scope="col">Type</th><th scope="col">Company, person, what happened</th>' +
        '<th scope="col">Result</th><th scope="col">Link</th><th scope="col"><span class="sr-sr">Change</span></th></tr></thead><tbody id="srLog"></tbody></table></div></section>' +

    '<section class="sr-block" id="srVisits"></section>' +

    '<section class="sr-block"><div class="sr-bar"><h3>Logged by the portal — you typed none of this</h3><div class="sr-pills" role="group" aria-label="Show">' +
      ['all', 'Emails', 'PRs', 'Quotations', 'Clients'].map(k => '<button type="button" data-feed="' + (k === 'all' ? 'all' : k === 'Emails' ? 'email' : k === 'PRs' ? 'pr' : k === 'Clients' ? 'client' : 'quotation') + '">' + (k === 'all' ? 'All' : k) + '</button>').join('') +
      '</div></div><div id="srFeed"></div><p class="sr-other" id="srOther"></p></section>' +

    '<section class="sr-block sr-reports"><div class="sr-card" id="srPm"></div></section>' +

    '<section class="sr-block"><div class="sr-bar"><h3>This week</h3><div class="sr-weeknav">' +
      '<button type="button" class="sr-step" data-week="-1" aria-label="Previous week">‹</button><span id="srWeekLab"></span>' +
      '<button type="button" class="sr-step" data-week="1" aria-label="Next week">›</button></div></div>' +
      '<div class="sr-scroll"><table class="sr-table sr-week"><thead><tr><th scope="col">Day</th><th scope="col">Emails</th><th scope="col">Calls</th>' +
        '<th scope="col">Follow-ups</th><th scope="col">Quotes sent</th><th scope="col">Booked</th><th scope="col">Report</th></tr></thead><tbody id="srWeek"></tbody></table></div></section>';
  _srWire();
  _srRefresh();
}

/** Redraw everything that follows from the numbers, without touching what the person is typing in. */
function _srRefresh() {
  if (!SR_UI.ix || !_srId('srTilesA')) return;
  const n = _srNums();
  SR_UI.nums = n;
  const day = SR_UI.day, saved = SR_UI.saved[day] || {}, st = SR_UI.state;
  _srClients();
  const dateIn = _srId('srDate');
  if (dateIn && dateIn.value !== day) dateIn.value = day;
  document.querySelectorAll('#srHead [data-daytype]').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-daytype') === n.dt.type)));
  const back = document.querySelector('#srHead [data-step="-1"]'), fwd = document.querySelector('#srHead [data-step="1"]');
  if (fwd) fwd.disabled = day >= SR_UI.ix.today;
  if (back) back.disabled = day <= srAddDays(SR_UI.ix.today, -28);
  _srSetState();

  const chip = (t, tone) => '<span class="sr-chip' + (tone ? ' ' + tone : '') + '">' + _srE(t) + '</span>';
  const isToday = day === SR_UI.ix.today, now = _srNowMin();
  _srId('srChips').innerHTML =
    (n.dt.type === 'desk' ? chip('Desk day — no visit booked (normal)', '')
      : chip(n.dt.planned.length ? 'Visit day — ' + n.dt.planned.length + ' visit' + (n.dt.planned.length === 1 ? '' : 's') + ' booked' : 'Visit day — set by you, none in the plan', 'mine')) +
    (saved.submittedAt ? chip('4:30 report submitted ' + srClock(saved.submittedAt), 'ok') : chip('4:30 report due', !isToday || now >= 16 * 60 + 30 ? 'red' : '')) +
    chip('Log lines with a link: ' + n.linked.linked + ' of ' + n.linked.total, n.linked.total && n.linked.linked < n.linked.total ? 'watch' : '');

  _srId('srTilesA').innerHTML = n.portal.map(_srTileHtml).join('');
  _srId('srTilesB').innerHTML = n.mine.map(_srTileHtml).join('');
  document.querySelectorAll('#srBody .sr-bar-track > i[data-w]').forEach(i => { if (i.style && i.style.setProperty) i.style.setProperty('--sr-w', i.getAttribute('data-w')); });
  const fuDone = n.fu.filter(x => x.done).length;
  _srId('srFuCount').textContent = fuDone + ' of ' + n.fu.length + ' done' + (n.other.length ? ' · +' + n.other.length + ' more' : '');
  _srId('srFu').innerHTML = (n.fu.length ? '<ul class="sr-fu">' + n.fu.map(_srFuHtml).join('') + '</ul>'
    : '<p class="dh-empty">No follow-ups fall due today. A quotation is due on day 3, 7 and 14 after it was sent.</p>') +
    (n.other.length ? '<p class="sr-fuh">Also followed up today</p><ul class="sr-fu">' + n.other.map(_srFuHtml).join('') + '</ul>' : '');   // A367
  _srRefreshFuPick();
  _srRefreshLinkSelect();
  _srId('srLog').innerHTML = _srLogRows();
  /* What holds a form is redrawn only when its shape changes, and never under the person's cursor. */
  /* A351 — only a FIELD being typed in holds a redraw back; the Submit button just clicked kept the 4:30 card on "Due". */
  const typingIn = (el) => { const a = document.activeElement; return !!(el && a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '')); };
  const vKey = [n.dt.type, SR_UI.showVisitForm, (st.visits || []).length, n.dt.planned.length, (SR_UI.sent || []).length].join('|');
  const vBox = _srId('srVisits');
  if (vBox.dataset.key !== vKey && !typingIn(vBox)) { vBox.dataset.key = vKey; vBox.innerHTML = _srVisitsHtml(n.dt); }
  _srRenderFeed();
  if (!typingIn(_srId('srPm'))) _srId('srPm').innerHTML = _srPmHtml(n, saved);
  _srRenderWeek();
}

function _srTileHtml(t) {
  const st = t.stText !== undefined ? t.stText : { ok: 'on pace', watch: 'watch', red: 'red', none: '', nr: 'not counted' }[t.status] || '';   // A405
  return '<button type="button" class="sr-tile s-' + t.status + (t.wait ? ' wait' : '') + '" data-rec="' + t.key + '"' + (t.wait ? ' aria-busy="true"' : '') + '>' +
    '<span class="l">' + _srE(t.label) + '</span><span class="v">' + _srE(t.text) + '</span>' +
    (t.bar !== null && t.bar !== undefined ? '<span class="sr-bar-track" aria-hidden="true"><i data-w="' + Math.max(0, Math.min(1, t.bar)).toFixed(3) + '"></i></span>' : '<span class="sr-bar-none" aria-hidden="true"></span>') +
    '<span class="t">' + _srE(t.target) + '</span>' + (st ? '<span class="st">' + st + '</span>' : '') + '</button>';
}

function _srFuHtml(x) {
  return '<li class="' + (x.done ? 'done' : '') + '"><span class="who"><b>' + _srE(x.client) + '</b><span class="sr-sub">' + _srRef(x.ref) + ' · ' + _srE(srMoney(x.value)) + '</span></span>' +
    (x.extra ? '<span class="sr-daytag other">' + (x.age === null ? 'Older' : 'Day ' + x.age) + '</span>'   // A367 — an older or not-yet-due quotation
             : '<span class="sr-daytag">Day ' + x.step + (x.since ? ' · since ' + _srE(srDow(x.since)) : '') + '</span>') +   // A407 — carried from an earlier day
    (x.done ? '<span class="sr-called">' + (x.by.kind === 'Call' ? 'Called ✓' : 'Emailed ✓') + (x.by.result ? ' — ' + _srE(x.by.result) : '') + '</span>'
            : SR_UI.ro ? '<span class="sr-dim">Not yet</span>' : '<button type="button" class="btn-sm primary" data-logcall="' + _srE(x.ref) + '">Log call</button>') + '</li>';
}

/* A367 — any other open quotation can be followed up: picking one fills the call form, as "Log call" does. Redrawn only
   when its list changes, and never while it is open under the person's cursor. */
function _srRefreshFuPick() {
  const sel = _srId('srFuPick');
  if (!sel || document.activeElement === sel) return;
  const list = srFollowUpChoices(SR_UI.ix, SR_UI.me, SR_UI.day, SR_UI.state), key = list.map(x => x.ref).join('|');
  if (sel.dataset.key === key) return;
  sel.dataset.key = key;
  sel.innerHTML = '<option value="">' + (list.length ? 'Choose one of your ' + list.length + ' other open quotations' : 'No other open quotations') + '</option>' +
    list.map(x => '<option value="' + _srE(x.ref) + '">' + _srE(x.label) + '</option>').join('');
  sel.disabled = !list.length;
}

/* the call form: one line, right after the call. A356 — the company and the person can be picked from the Client Book. */
function _srCallForm() {
  return '<form class="sr-form" id="srCallForm" autocomplete="off">' +
    '<div class="sr-grid2"><label>Company<input type="text" class="sr-in" name="company" list="srBookCos" required placeholder="Type, or pick from the Client Book"></label>' +
      '<label>Person and position<input type="text" class="sr-in" name="person" list="srBookPeople" placeholder="R. Cruz, maintenance planner"></label></div>' +
    '<datalist id="srBookCos">' + _srBookCosHtml() + '</datalist><datalist id="srBookPeople"></datalist>' +
    '<p class="sr-help sr-callhint" id="srCallHint" aria-live="polite"></p>' +
    '<fieldset class="sr-results"><legend>Result</legend>' +
      SR_CALL_RESULTS.map(r => '<label class="sr-pill' + (r === 'Booked' ? ' goal' : '') + '"><input type="radio" name="result" value="' + r + '"' + (r === 'Reached' ? ' checked' : '') + '>' +
        '<span>' + (r === 'Call back' ? 'Call back on…' : r) + '</span></label>').join('') + '</fieldset>' +
    '<div class="sr-grid2"><label>Next action<input type="text" class="sr-in" name="nextAction" maxlength="120" placeholder="Send the revised quotation"></label>' +   // A403
      '<label>Next step date<input type="date" class="sr-in" name="nextDate"></label></div>' +
    _srPickerHtml('none|') +   // A373 — the Link to picker
    '<label>What happened (one line)<input type="text" class="sr-in" name="note" maxlength="200" placeholder="Decision on 3 Nov"></label>' +
    '<div class="sr-formfoot"><span class="sr-help">Log within 15 minutes of the call. The time is set when you save.</span>' +
      '<button type="submit" class="btn-sm primary">Log call</button></div></form>';
}
/** A356 — the Client Book's companies to pick from, the person's own first; each shows its labels. */
function _srBookCosHtml() {
  if (!SR_UI.ix || !SR_UI.ix.book) return '';
  return srBookClients(SR_UI.ix, SR_UI.me).map(c => '<option value="' + _srE(c.company) + '">' +
    _srE([c.tier, c.sector, c.accreditation, c.status, c.owner && !_srSame(c.owner, SR_UI.me.name) ? c.owner + '\'s client' : ''].filter(Boolean).join(' · ')) + '</option>').join('');
}
/** What the Client Book says about the company and person typed: the client's labels, and the contact's numbers. */
function _srCallHintHtml(r, company) {
  if (!r.client) return _srS(company).length >= 3 && SR_UI.ix.book.clients.length ? 'Not in the Client Book.' : '';
  const c = r.client, p = r.contact;
  return '<span class="sr-chip mine">Client Book</span> ' + _srE([c.tier, c.sector, c.accreditation, c.status].filter(Boolean).join(' · ')) +
    (r.people.length && !p ? ' — ' + r.people.length + ' contact' + (r.people.length === 1 ? '' : 's') + ' to pick from' : '') +
    (p ? '<span class="sr-sub">' + _srE(srContactLabel(p)) + ': ' + _srE((p.phones || []).concat(p.emails || []).join(' · ') || 'no number on file') + '</span>' : '');
}
/** Typing or picking the company or the person: fill the person list, link the call to the client, show what is on file. */
function _srCallLookup(f, changed) {
  if (!f || !SR_UI.ix) return;
  const r = srCallLookup(SR_UI.ix, SR_UI.me, f.elements.company.value, f.elements.person.value);
  if (changed === 'company') {
    const dl = _srId('srBookPeople');
    if (dl) dl.innerHTML = r.people.map(p => '<option value="' + _srE(srContactLabel(p) || (p.emails || [])[0] || (p.phones || [])[0]) + '">' +
      _srE((p.primary ? 'Main contact · ' : '') + ((p.phones || [])[0] || (p.emails || [])[0] || '')) + '</option>').join('');
    const pk = f.querySelector('[data-picker]'), cur = f.elements.link ? f.elements.link.value : '';
    if (r.link && pk && (!cur || cur === 'none|' || f.dataset.autolink)) { _srPickSet(pk, 'client|' + r.link.linkId); f.dataset.autolink = '1'; }
    else if (!r.link && pk && f.dataset.autolink) { _srPickSet(pk, 'none|'); delete f.dataset.autolink; }
  }
  const hint = _srId('srCallHint');
  if (hint) hint.innerHTML = _srCallHintHtml(r, f.elements.company.value);
}
/* ── A373 · the Link to picker: a button that opens a panel — search, the four kinds as tabs with their counts, and each
   record on two lines; for a call, the company's own records first. The value stays in a hidden "link" field, so every
   form reads it as before. ─────────────────────────────────────────────────────────────────────────────────────── */
function _srLinkItemsNow() { return srLinkItems(SR_UI.ix, SR_UI.me, SR_UI.day, SR_UI.sent, SR_UI.received); }
function _srLinkTags() { const t = {}; SR_LINK_KINDS.forEach(([k, , tag]) => { t[k] = tag; }); return t; }
/** The chosen record as the button shows it: { title, sub, tag } ("Keep: …" for a link not in today's lists). */
function _srPickCurrent(value, keepLabel) {
  const v = String(value || 'none|');
  if (v.indexOf('none|') === 0 || v === 'none') return { title: 'No link (new contact)', sub: '', tag: '' };
  const hit = srLinkFind(_srLinkItemsNow(), v);
  if (hit) return { title: hit.title, sub: hit.sub, tag: _srLinkTags()[hit.type] };
  return { title: 'Keep: ' + (keepLabel || v.split('|')[1] || v), sub: 'not in today\'s lists', tag: '', keep: true };
}
function _srPickBtnInner(cur) {
  return '<span class="sr-pickval">' + (cur.tag ? '<span class="sr-pickkind">' + _srE(cur.tag) + '</span>' : '') + '<span class="sr-pickt">' + _srE(cur.title) + '</span></span>' +
    '<svg class="sr-pickchev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
/** The picker for a form: the hidden "link" field, the button, and its (closed) panel. `keepLabel` names a line's own
 *  link that is not in today's lists, so editing a line never drops it without the person choosing to. */
function _srPickerHtml(value, keepLabel) {
  const v = String(value || 'none|');
  return '<div class="sr-pickfield"><span class="sr-pickcap">Link to</span><div class="sr-pick" data-picker data-keep="' + _srE(v.indexOf('none|') === 0 ? '' : v) + '" data-keeplabel="' + _srE(keepLabel || '') + '">' +
    '<input type="hidden" name="link" value="' + _srE(v) + '">' +
    '<button type="button" class="sr-in sr-pickbtn" data-pickopen aria-haspopup="dialog" aria-expanded="false">' + _srPickBtnInner(_srPickCurrent(v, keepLabel)) + '</button>' +
    '<div class="sr-pickpanel" role="dialog" aria-label="Link to" hidden></div></div></div>';
}
function _srPickInput(root) { return root && root.querySelector ? root.querySelector('input[name="link"]') : null; }
/** Set a picker's value (and its button) from code: the call form's Client Book match, a prefilled follow-up, a reset. */
function _srPickSet(root, value) {
  const inp = _srPickInput(root);
  if (!inp) return;
  inp.value = String(value || 'none|');
  const b = root.querySelector('[data-pickopen]');
  if (b) b.innerHTML = _srPickBtnInner(_srPickCurrent(inp.value, root.getAttribute('data-keeplabel')));
}
/** The panel's list for what is typed and the tab chosen. */
function _srPickListHtml(root) {
  const items = _srLinkItemsNow(), form = root.closest ? root.closest('form') : null, tags = _srLinkTags();
  const q = root.getAttribute('data-q') || '', tab = root.getAttribute('data-tab') || 'all', cur = (_srPickInput(root) || {}).value || 'none|';
  const company = form && form.elements && form.elements.company ? form.elements.company.value : '';
  const r = srLinkPick(items, { q, tab, company });
  const opt = (x, tag) => '<button type="button" class="sr-pickopt' + (x.value === cur ? ' on' : '') + '" role="option" aria-selected="' + (x.value === cur) + '" data-pickval="' + _srE(x.value) + '">' +
    '<span class="t">' + _srE(x.title) + '</span>' + (tag ? '<span class="k">' + _srE(tag) + '</span>' : '') + (x.sub ? '<span class="s">' + _srE(x.sub) + '</span>' : '') + '</button>';
  const keep = root.getAttribute('data-keep'), isNone = cur.indexOf('none|') === 0;
  const top = q ? '' : '<button type="button" class="sr-pickopt none' + (isNone ? ' on' : '') + '" role="option" aria-selected="' + isNone + '" data-pickval="none|"><span class="t">No link (new contact)</span></button>' +
    (keep && !srLinkFind(items, keep) ? opt({ value: keep, title: 'Keep: ' + (root.getAttribute('data-keeplabel') || keep.split('|')[1]), sub: 'this line\'s own link, not in today\'s lists' }, '') : '');
  const body = r.sections.map(sec => '<div class="sr-picksec" role="group" aria-label="' + _srE(sec.label) + '"><p class="sr-pickhead">' + _srE(sec.label) + ' <span>' + sec.items.length + '</span></p>' +
    sec.items.map(x => opt(x, sec.key === 'for' ? tags[x.type] : '')).join('') + '</div>').join('');
  const none = r.sections.length ? '' : '<p class="sr-pickempty">' + (q ? 'Nothing matches "' + _srE(q) + '".' : tab === 'all' ? 'Nothing to link to yet today.' : 'None of these today.') + '</p>';
  return top + body + none;
}
const SR_PICK_TABS = { quotation: 'Quotations', pr: 'PRs', client: 'Clients', email: 'Emails' };
function _srPickTabsHtml(root) {
  const counts = srLinkPick(_srLinkItemsNow(), { q: root.getAttribute('data-q') || '' }).counts, tab = root.getAttribute('data-tab') || 'all';
  const total = Object.keys(counts).reduce((t, k) => t + counts[k], 0);
  return [['all', 'All', total]].concat(SR_LINK_KINDS.map(([k]) => [k, SR_PICK_TABS[k], counts[k]])).map(([k, l, n]) =>
    '<button type="button" role="tab" aria-selected="' + (tab === k) + '" data-picktab="' + k + '"' + (n || k === 'all' ? '' : ' disabled') + '>' + _srE(l) + ' <span>' + n + '</span></button>').join('');
}
function _srPickPanelHtml(root) {
  return '<input type="search" class="sr-in sr-pickq" placeholder="Search quotations, PRs, clients and emails" aria-label="Search what to link to" value="' + _srE(root.getAttribute('data-q') || '') + '" autocomplete="off">' +
    '<div class="sr-picktabs" role="tablist" aria-label="Show">' + _srPickTabsHtml(root) + '</div>' +
    '<div class="sr-picklist" role="listbox" aria-label="Records">' + _srPickListHtml(root) + '</div>';
}
function _srPickOpen(root) {
  document.querySelectorAll('[data-picker] .sr-pickpanel:not([hidden])').forEach(p => { const r = p.closest('[data-picker]'); if (r !== root) _srPickClose(r, false); });
  const panel = root.querySelector('.sr-pickpanel'), btn = root.querySelector('[data-pickopen]');
  root.setAttribute('data-q', ''); root.setAttribute('data-tab', 'all');
  panel.innerHTML = _srPickPanelHtml(root);
  panel.hidden = false;
  if (btn) btn.setAttribute('aria-expanded', 'true');
  const q = panel.querySelector('.sr-pickq');
  if (q && q.focus) q.focus();
}
function _srPickClose(root, focusBtn) {
  if (!root) return;
  const panel = root.querySelector('.sr-pickpanel'), btn = root.querySelector('[data-pickopen]');
  if (panel) { panel.hidden = true; panel.innerHTML = ''; }
  if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusBtn && btn.focus) btn.focus(); }
}
function _srPickChoose(root, value) {
  _srPickSet(root, value);
  const form = root.closest ? root.closest('form') : null;
  if (form && form.id === 'srCallForm') delete form.dataset.autolink;   // A356 — a link chosen by hand stays
  _srPickClose(root, true);
}
/** Once per page: the pickers live in the call form and in the dialogs, so they listen on the document. */
function _srPickWire() {
  if (SR_UI.pickWired) return;
  SR_UI.pickWired = true;
  document.addEventListener('click', ev => {
    const t = ev.target, root = t && t.closest ? t.closest('[data-picker]') : null;
    document.querySelectorAll('[data-picker] .sr-pickpanel:not([hidden])').forEach(p => { const r = p.closest('[data-picker]'); if (r !== root) _srPickClose(r, false); });
    if (!root) return;
    const b = t.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-pickopen')) { if (root.querySelector('.sr-pickpanel').hidden) _srPickOpen(root); else _srPickClose(root, false); }
    else if (b.hasAttribute('data-picktab')) {
      const k = b.getAttribute('data-picktab');
      root.setAttribute('data-tab', k);
      root.querySelector('.sr-picktabs').innerHTML = _srPickTabsHtml(root);
      root.querySelector('.sr-picklist').innerHTML = _srPickListHtml(root);
      const tb = root.querySelector('[data-picktab="' + k + '"]');
      if (tb && tb.focus) tb.focus();
    } else if (b.hasAttribute('data-pickval')) _srPickChoose(root, b.getAttribute('data-pickval'));
  });
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (!t || !t.classList || !t.classList.contains('sr-pickq')) return;
    const root = t.closest('[data-picker]');
    root.setAttribute('data-q', t.value);
    root.querySelector('.sr-picktabs').innerHTML = _srPickTabsHtml(root);
    root.querySelector('.sr-picklist').innerHTML = _srPickListHtml(root);
  });
  /* the keys: arrows move through the records, Enter takes one (it is a button), Escape closes the panel only */
  document.addEventListener('keydown', ev => {
    const t = ev.target, root = t && t.closest ? t.closest('[data-picker]') : null;
    if (!root || root.querySelector('.sr-pickpanel').hidden) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); _srPickClose(root, true); return; }
    if (ev.key === 'Enter' && t.classList && t.classList.contains('sr-pickq')) { ev.preventDefault(); const first = root.querySelector('.sr-picksec .sr-pickopt'); if (first) _srPickChoose(root, first.getAttribute('data-pickval')); return; }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const opts = Array.prototype.slice.call(root.querySelectorAll('.sr-pickopt'));
    if (!opts.length) return;
    ev.preventDefault();
    const i = opts.indexOf(document.activeElement), n = ev.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(opts.length - 1, i + 1)) : (i <= 0 ? -1 : i - 1);
    if (n < 0) { const q = root.querySelector('.sr-pickq'); if (q) q.focus(); } else opts[n].focus();
  }, true);
}
function _srRefreshLinkSelect() {
  const cos = _srId('srBookCos');
  if (cos) cos.innerHTML = _srBookCosHtml();
  const f = _srId('srCallForm'), pk = f && f.querySelector ? f.querySelector('[data-picker]') : null;   // A373 — the picker reads the lists as it opens
  if (pk && pk.querySelector('.sr-pickpanel').hidden) _srPickSet(pk, (_srPickInput(pk) || {}).value);
}
function _srLinkLabel(value) {
  const [type, id] = String(value || 'none|').split('|');
  if (!id) return { linkType: 'none', linkId: '', linkLabel: '' };
  const o = srLinkOptions(SR_UI.ix, SR_UI.me, SR_UI.day, SR_UI.sent, SR_UI.received);
  const hit = (o[type] || []).find(x => x.id === id);
  return { linkType: type, linkId: id, linkLabel: hit ? hit.label : id };
}

/* my log today: the lines, then the calls and visits already in the portal (grey) */
function _srLogRows() {
  const day = SR_UI.day, lines = (SR_UI.state.lines || []).filter(l => flowDate(l.loggedAt) === day).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  const rows = lines.map(l => {
    const link = l.linkType && l.linkType !== 'none' && l.linkId
      ? '<span class="sr-link">' + (l.linkType === 'quotation' || l.linkType === 'pr' ? _srRef(l.linkId)
          : l.linkType === 'client' ? '<a href="director-client-book.html?client=' + encodeURIComponent(l.linkId) + '">' + _srE(l.linkLabel || l.linkId) + '</a>' : _srE(l.linkLabel || l.linkId)) + '</span>'
      : (l.voidedAt || l.type === 'Other task' ? '—' : SR_UI.ro ? '<span class="sr-dim">No link</span>' : '<button type="button" class="sr-nolink" data-addlink="' + l.id + '">No link — add one</button>');
    return '<tr class="' + (l.voidedAt ? 'void' : '') + '"><td class="tm">' + _srE(srClock(l.loggedAt)) + '</td><td>' + _srE(l.type) + '</td>' +
      (l.type === 'Other task' ? '<td><b>' + _srE(l.note || '—') + '</b>' + (l.company ? '<span class="sr-sub">' + _srE(l.company) + '</span>' : '')   // A371 — what was done comes first
        : '<td><b>' + _srE(l.company || '—') + '</b>' + (l.person ? ' · ' + _srE(l.person) : '') + (l.note ? '<span class="sr-sub">' + _srE(l.note) + '</span>' : '')) +
        (l.voidedAt ? '<span class="sr-sub">Voided ' + _srE(srClock(l.voidedAt)) + ': ' + _srE(l.voidReason) + '</span>' : '') +
        (l.editedAt && !l.voidedAt ? '<span class="sr-sub">Edited ' + _srE(srClock(l.editedAt)) + ': ' + _srE(l.editReason) + '</span>' : '') + '</td>' +
      '<td>' + _srE(l.result || '—') + (l.reason ? '<span class="sr-sub">' + _srE(l.reason) + '</span>' : '') + (l.nextAction || l.nextDate ? '<span class="sr-sub">next: ' + _srE([l.nextAction, l.nextDate].filter(Boolean).join(' · ')) + '</span>' : '') + '</td>' +   // A403
      '<td>' + link + '</td><td class="act">' + (l.voidedAt || SR_UI.ro ? '' : '<button type="button" class="sr-mini" data-edit="' + l.id + '">Edit</button><button type="button" class="sr-mini" data-void="' + l.id + '">Void</button>') + '</td></tr>';
  });
  const grey = srCallLog(SR_UI.ix, SR_UI.me, day).map(c => ({ c, type: 'Call' })).concat(srVisitLog(SR_UI.ix, SR_UI.me, day).map(c => ({ c, type: 'Visit' })))
    .map(({ c, type }) => '<tr class="grey"><td class="tm">' + _srE(c.time || '—') + '</td><td>' + type + '</td><td><b>' + _srE(c.company || '—') + '</b>' + (c.person ? ' · ' + _srE(c.person) : '') +
      (c.note ? '<span class="sr-sub">' + _srE(c.note) + '</span>' : '') + '</td><td>' + _srE(c.result || '—') + '</td><td><span class="sr-tag">' + _srE(c.ref) + ' · in the portal\'s log</span></td><td></td></tr>');
  return rows.concat(grey).join('') || '<tr><td colspan="6" class="dh-empty">' + (SR_UI.ro ? 'No lines logged on this day.' : 'No lines yet today. Log each call, result or visit as one line, right after.') + '</td></tr>';
}

/* client visits: a slim card on a desk day, the visit form on a visit day */
function _srVisitsHtml(dt) {
  const visits = (SR_UI.state.visits || []).filter(v => flowDate(v.loggedAt) === SR_UI.day);
  const list = visits.length ? '<ul class="sr-visits">' + visits.map(v => '<li><b>' + _srE(v.time || srClock(v.loggedAt)) + ' ' + _srE(v.company) + '</b>' + (v.person ? ' · ' + _srE(v.person) : '') +
    '<span class="sr-sub">' + _srE([v.asked && 'Asked: ' + v.asked, v.result, v.recapSubject && 'Recap: ' + v.recapSubject].filter(Boolean).join(' · ')) + '</span></li>').join('') + '</ul>' : '';
  if (SR_UI.ro) return '<h3>Client visits</h3>' + (list || '<p class="dh-empty">' + (dt.type === 'desk' ? 'A desk day — no visit booked or logged.' : 'No visit logged yet.') + '</p>');   // A363
  if (dt.type === 'desk' && !SR_UI.showVisitForm) {
    return '<div class="sr-desk"><p><b>Client visits</b> — none booked today. A normal desk day. Nothing to fill here.</p>' +
      '<button type="button" class="dh-btn" data-unplanned>Log an unplanned visit</button></div>' + list;
  }
  const plan = dt.planned.map(p => '<option value="' + _srE(p.ref) + '">' + _srE([p.time, p.company, p.person].filter(Boolean).join(' · ')) + '</option>').join('');
  const recaps = (SR_UI.sent || []).map(e => '<option value="' + _srE(e.messageId) + '">' + _srE(srClock(e.sentAt) + ' — ' + (e.subject || '(no subject)')) + '</option>').join('');
  return '<h3>Client visits' + (dt.planned.length ? ' <span class="sr-count">' + dt.planned.length + ' booked</span>' : '') + '</h3>' + list +
    '<form class="sr-form" id="srVisitForm" autocomplete="off"><div class="sr-grid3">' +
      '<label>Time of visit<input type="time" class="sr-in" name="time"></label>' +
      '<label>Person visited<input type="text" class="sr-in" name="person"></label>' +
      '<label>Company<input type="text" class="sr-in" name="company" required></label>' +
      '<label>City / address<input type="text" class="sr-in" name="city"></label>' +
      '<label>Against the plan<select class="sr-in" name="planItem"><option value="">Unplanned visit</option>' + plan + '</select></label>' +
      '<label>Result<select class="sr-in" name="result">' + SR_VISIT_RESULTS.map(r => '<option>' + r + '</option>').join('') + '</select></label></div>' +
    '<label>What they asked<input type="text" class="sr-in" name="asked" placeholder="1&quot; torque wrench, sockets, nut splitter"></label>' +
    '<label>Summary<input type="text" class="sr-in" name="summary"></label>' +
    '<div class="sr-grid2"><label>Next action<input type="text" class="sr-in" name="nextAction" maxlength="120" placeholder="Send the RFQ form"></label>' +   // A403
      '<label>Next step date<input type="date" class="sr-in" name="nextDate"></label></div>' +
    '<label>Recap email<select class="sr-in" name="recap"><option value="">No recap email yet</option>' + recaps + '</select></label>' +
    '<div class="sr-formfoot"><span class="sr-help">The visit photo is attached when this goes live; the trial does not store photos.</span>' +
      '<button type="submit" class="btn-sm primary">Save visit</button></div></form>';
}

/* the portal's own feed */
function _srRenderFeed() {
  const box = _srId('srFeed');
  if (!box) return;
  document.querySelectorAll('#srBody [data-feed]').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-feed') === SR_UI.feed)));
  const items = srPortalFeed(SR_UI.ix, SR_UI.me, SR_UI.day, SR_UI.sent, SR_UI.received).filter(x => SR_UI.feed === 'all' || x.kind === SR_UI.feed);
  const booked = SR_UI.state.bookings || [];
  const whose = SR_UI.ro ? SR_UI.me.first + '\'s' : 'your', Whose = SR_UI.ro ? whose : 'Your';
  const why = SR_UI.sentWhy ? ' (' + SR_UI.sentWhy.replace(/\s+/g, ' ').slice(0, 160) + ')' : '';   // A405 — the server's reason
  const mailNote = SR_UI.sentState === 'loading' ? (SR_UI.sentTry ? 'The mailbox did not answer the first time' + why + '; trying again…' : 'Reading ' + whose + ' mailbox…')
    : SR_UI.sentState === 'setup' ? Whose + ' mailbox is not connected to the portal, so emails cannot be listed' + why + '.'
    : SR_UI.sentState === 'error' ? 'Could not read ' + whose + ' sent mail just now' + why + '.'
    : SR_UI.receivedState === 'private' ? 'Only sent mail is shown; received mail stays private to ' + SR_UI.me.first + '.'
    : SR_UI.receivedState === 'ok' ? '' : SR_UI.receivedState === 'loading' ? 'Reading received mail…'
    : SR_UI.receivedState === 'old' ? 'Received mail is only read for the last 60 days.' : 'Received mail could not be read; only sent mail is shown.';
  box.innerHTML = (items.length ? '<ul class="sr-feed">' + items.map(x => '<li><span class="tm">' + _srE(x.time || '—') + '</span><span class="sr-type t-' + x.kind + '">' +
      (x.kind === 'email' ? 'Email' : x.kind === 'pr' ? 'PR' : x.kind === 'client' ? 'Client' : 'Quotation') + '</span><span class="x">' + (x.ref ? _srRef(x.ref) + ' ' : '') + _srE(x.text) +
      (x.client ? ' · <a href="director-client-book.html?client=' + encodeURIComponent(x.client.no) + '">' + _srE(x.client.company) + '</a>' : '') + '</span>' +   // A358
      (x.kind === 'email' && x.sent && x.id ? (SR_UI.ro ? (booked.indexOf(x.id) >= 0 ? '<span class="sr-chip ok">Booking</span>' : '<span></span>')
        : '<button type="button" class="sr-mini' + (booked.indexOf(x.id) >= 0 ? ' on' : '') + '" data-book="' + _srE(x.id) + '">' + (booked.indexOf(x.id) >= 0 ? 'Booking ✓' : 'Mark as a booking') + '</button>') : '<span></span>') +
      '</li>').join('') + '</ul>' : '<p class="dh-empty">Nothing for this filter on this day.</p>') + (mailNote ? '<p class="dh-meta">' + _srE(mailNote) +
      (SR_UI.sentState === 'error' ? ' <button type="button" class="sr-mini" data-mailretry>Try again</button>' : '') + '</p>' : '');   // A405
  const o = srOtherActivity(SR_UI.ix, SR_UI.me, SR_UI.day);
  _srId('srOther').textContent = 'Other portal activity today: Inventory ' + o.inventory + ' · PDFs ' + o.pdfs + ' · Tasks ' + o.tasks + ' (not part of the sales report)';
}

/* the two reports */
function _srPmHtml(n, saved) {
  const st = SR_UI.state, live = {};
  n.portal.concat(n.mine).forEach(t => { live[t.key] = t.text; });
  const sub = saved.submittedAt, snap = sub && saved.snapshot ? saved.snapshot : null;
  const val = (k) => (snap && snap[k] ? snap[k].text : live[k] || '—');
  const nums = [['Emails', 'emailsSent'], ['Calls', 'calls'], ['Follow-ups', 'followUps'], ['RFQs', 'rfqs'], ['Quotes', 'quotesSent'], ['Booked', 'booked']];
  return '<div class="sr-cardhead"><h3>4:30 report</h3><span class="sr-chip ' + (sub ? 'ok' : '') + '">' + (sub ? 'Submitted ' + _srE(srClock(sub)) : 'Due') + '</span></div>' +
    '<dl class="sr-nums">' + nums.map(([l, k]) => '<div><dt>' + l + '</dt><dd>' + _srE(val(k)) + '</dd></div>').join('') + '</dl>' +
    (sub ? '<p class="sr-help">These are the numbers as submitted; editing a line now does not change them.' + (saved.report && saved.report.pm && saved.report.pm.blocker ? ' Blocker: ' + _srE(saved.report.pm.blocker) : '') + '</p>'
         : SR_UI.ro ? '<p class="sr-help">Not submitted yet — these are the numbers right now.' + (st.pm && st.pm.blocker ? ' Blocker so far: ' + _srE(st.pm.blocker) : '') + '</p>'
         : '<label class="sr-line">Blocker or help needed (one line — or "no blocker")<input type="text" class="sr-in" id="srBlocker" maxlength="200" value="' + _srE(st.pm.blocker) + '" placeholder="no blocker"></label>' +
           '<div class="sr-formfoot"><span class="sr-help">Submitting fixes every number on this page for the day.</span><button type="button" class="btn-sm primary" data-submitpm>Submit 4:30 report</button></div>');
}

/* the week */
function _srRenderWeek() {
  const tb = _srId('srWeek');
  if (!tb) return;
  const base = srAddDays(SR_UI.day, SR_UI.weekOffset * 7);
  const w = srWeek(SR_UI.ix, SR_UI.me, base, Object.assign({}, SR_UI.saved, { [SR_UI.day]: Object.assign({}, SR_UI.saved[SR_UI.day] || {}, { report: SR_UI.state }) }), SR_UI.weekEmails);
  _srId('srWeekLab').textContent = 'Week of ' + srDayLong(w.days[0]).replace(/^\w+ /, '');
  const prev = document.querySelector('#srBody [data-week="-1"]'), next = document.querySelector('#srBody [data-week="1"]');
  if (prev) prev.disabled = w.days[0] <= srAddDays(SR_UI.ix.today, -35);
  if (next) next.disabled = w.days[6] >= SR_UI.ix.today;
  const td = (v, tone) => '<td class="' + (tone || '') + '">' + v + '</td>';
  const noMail = SR_UI.sentState === 'setup';   // "…" only while a day's mail is being read; "—" when it cannot be
  const mailCell = (r) => (r.emails !== null ? r.emails : noMail || SR_UI.weekEmails[r.day] === null ? '—' : '<span class="sr-dim">…</span>');
  /* A402 — a submitted day keeps the mail its 4:30 report counted; say plainly when the Sent folder holds fewer now */
  const mailTd = (r) => !r.emailsGone ? td(mailCell(r), r.emailTone)
    : '<td class="' + (r.emailTone || '') + '" title="' + _srE(r.emails + ' counted when the 4:30 report was submitted. ' + r.emailsNow + ' of them ' + (r.emailsNow === 1 ? 'is' : 'are') +
        ' still in the Sent folder; the others were moved to another folder or deleted.') + '">' + r.emails + '<span class="sr-sub">' + r.emailsNow + ' in Sent now</span></td>';
  tb.innerHTML = w.rows.map(r => {
    const lab = '<th scope="row"' + (r.day === SR_UI.day ? ' class="cur"' : '') + '>' + srDow(r.day) + ' ' + Number(r.day.slice(8)) + '</th>';
    if (r.future) return '<tr class="future">' + lab + '<td colspan="6">—</td></tr>';
    return '<tr>' + lab + mailTd(r) + td(r.calls, r.callTone) +
      td((r.fuDue ? r.fuDone + ' of ' + r.fuDue : r.fuOther ? '' : '—') + (r.fuOther ? (r.fuDue ? ' ' : '') + '+' + r.fuOther : ''), r.fuDue ? (r.fuDone === r.fuDue ? 'ok' : 'red') : '') + td(r.quotes) + td(r.booked) +
      td(r.report.state === 'done' ? '✓ ' + _srE(r.report.time) : r.report.state === 'due' ? 'due' : '—', r.report.state === 'done' ? 'ok' : r.report.state === 'due' ? 'watch' : '') + '</tr>';
  }).join('') + '<tr class="total"><th scope="row">Week</th>' +
    td(w.totals.emails === null ? (noMail ? '—' : '…') : w.totals.emails + ' / ' + w.totals.emailsTarget) + td(w.totals.calls + ' / ' + w.totals.callsTarget) +
    td((w.totals.fuDue ? w.totals.fuDone + ' of ' + w.totals.fuDue : w.totals.fuOther ? '' : '—') + (w.totals.fuOther ? (w.totals.fuDue ? ' ' : '') + '+' + w.totals.fuOther : '')) + td(w.totals.quotes + ' / ' + w.totals.quotesTarget) + td(w.totals.booked) +
    td(w.totals.reports + ' of ' + w.totals.reportDays) + '</tr>';
  /* A405 — the open day is _srMail's to read: the week asked for it too, a second GoDaddy login for the same day */
  _srWeekMail(w.days.filter(d => d <= SR_UI.ix.today && SR_UI.weekEmails[d] === undefined && d !== SR_UI.day));
}
/** One sent-mail read per past day of the shown week, two at a time; a day that fails is read once more after 3 s,
 *  then shows "—" (A405 — it was three at a time with no second try). */
let _srWeekBusy = false;
async function _srWeekMail(days) {
  if (_srWeekBusy || !days.length || typeof apiFetchEmailLogToday !== 'function' || SR_UI.sentState === 'setup') return;
  _srWeekBusy = true;
  const who = SR_UI.me.name, box = SR_UI.weekEmails;      // A366 — a week read for an earlier person lands nowhere
  const read = (d) => apiFetchEmailLogToday(SR_UI.ro ? SR_UI.me.username : undefined, d)
    .then(r => (r && r.success !== false && !r.needsSetup ? (r.emails || []) : null)).catch(() => null);
  const failed = [];
  for (let i = 0; i < days.length; i += 2) {
    await Promise.all(days.slice(i, i + 2).map(d => read(d).then(v => { if (v) box[d] = v; else failed.push(d); })));
    if (SR_UI.me.name !== who) break;
  }
  if (failed.length && SR_UI.me.name === who) {
    await new Promise(res => setTimeout(res, 3000));
    for (const d of failed) { if (SR_UI.me.name !== who) break; box[d] = await read(d); }
  }
  _srWeekBusy = false;
  if (SR_UI.ix && _srId('srWeek')) _srRenderWeek();       // the current person's week (an earlier person's reads went to their own box)
}

/* ── what the person does ─────────────────────────────────────────────────────────────────────── */

function _srWire() {
  const head = _srId('srHead'), body = _srId('srBody');
  _srPickWire();   // A373
  if (!head.dataset.wired) {
    head.dataset.wired = '1';
    head.addEventListener('click', ev => {
      const b = ev.target.closest ? ev.target.closest('button') : null;
      if (!b) return;
      if (b.hasAttribute('data-step')) _srStep(Number(b.getAttribute('data-step')));
      else if (b.hasAttribute('data-daytype')) { if (!SR_UI.ro) _srSetDayType(b.getAttribute('data-daytype')); }
      else if (b.hasAttribute('data-print')) _srPrint();
    });
    head.addEventListener('change', ev => {
      if (ev.target && ev.target.id === 'srWho') { _srPick(ev.target.value); return; }   // A363
      if (ev.target && ev.target.id === 'srDate') {
        const d = ev.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= SR_UI.ix.today && d >= srAddDays(SR_UI.ix.today, -28)) _srOpenDay(d);
        else ev.target.value = SR_UI.day;
      }
    });
  }
  if (body.dataset.wired) return;
  body.dataset.wired = '1';
  body.addEventListener('click', ev => {
    const b = ev.target.closest ? ev.target.closest('button') : null;
    if (!b) return;
    if (SR_UI.ro && !b.hasAttribute('data-rec') && !b.hasAttribute('data-feed') && !b.hasAttribute('data-week') && !b.hasAttribute('data-mailretry')) return;   // A363 — reading, not writing
    if (b.hasAttribute('data-rec')) _srRecordsOpen(b.getAttribute('data-rec'), b);
    else if (b.hasAttribute('data-mailretry')) _srMailRetry();   // A405
    else if (b.hasAttribute('data-logcall')) _srPrefillCall(b.getAttribute('data-logcall'));
    else if (b.hasAttribute('data-new')) _srLineDialog(b.getAttribute('data-new'), null, b);
    else if (b.hasAttribute('data-edit')) _srLineDialog(null, b.getAttribute('data-edit'), b);
    else if (b.hasAttribute('data-void')) _srVoidDialog(b.getAttribute('data-void'), b);
    else if (b.hasAttribute('data-addlink')) _srLinkDialog(b.getAttribute('data-addlink'), b);
    else if (b.hasAttribute('data-unplanned')) { SR_UI.showVisitForm = true; _srRefresh(); const f = _srId('srVisitForm'); if (f && f.elements.time.focus) f.elements.time.focus(); }
    else if (b.hasAttribute('data-feed')) { SR_UI.feed = b.getAttribute('data-feed'); _srRenderFeed(); }
    else if (b.hasAttribute('data-book')) _srToggleBooking(b.getAttribute('data-book'));
    else if (b.hasAttribute('data-submitpm')) _srSubmitPm();
    else if (b.hasAttribute('data-week')) { SR_UI.weekOffset += Number(b.getAttribute('data-week')); _srRenderWeek(); }
  });
  body.addEventListener('submit', ev => {
    ev.preventDefault();
    if (SR_UI.ro) return;
    if (ev.target.id === 'srCallForm') _srLogCall(ev.target);
    else if (ev.target.id === 'srVisitForm') _srSaveVisit(ev.target);
  });
  body.addEventListener('change', ev => {
    const t = ev.target;
    if (t && t.id === 'srBlocker') _srOneLine(t);
    if (t && t.id === 'srFuPick' && t.value && !SR_UI.ro) { const no = t.value; t.value = ''; t.blur(); _srPrefillCall(no); }   // A367
  });
  body.addEventListener('input', ev => {           // the one-line answers live in the report as they are typed; saved on change
    const t = ev.target;
    if (t && t.form && t.form.id === 'srCallForm' && (t.name === 'company' || t.name === 'person')) _srCallLookup(t.form, t.name);   // A356
    if (t && t.id === 'srBlocker') { SR_UI.state.pm.blocker = t.value.trim(); t.removeAttribute('aria-invalid'); }
  });
}

function _srStep(dir) {
  const today = SR_UI.ix.today, d = srAddDays(SR_UI.day, dir);
  if (d > today || d < srAddDays(today, -28)) return;
  _srOpenDay(d);
}
function _srSetDayType(type) {
  const dt = srDayType(SR_UI.ix, SR_UI.me, SR_UI.day, Object.assign({}, SR_UI.state, { dayTypeOverridden: false }));
  SR_UI.state.dayType = type;
  SR_UI.state.dayTypeOverridden = type !== dt.auto;
  if (type === 'desk') SR_UI.showVisitForm = false;
  _srRefresh();
  _srSave();
}
function _srOneLine(input) {
  SR_UI.state.pm.blocker = input.value.trim();
  _srSave();
}
/** A405 — Try again: read the open day's Sent folder from the start (the server keeps no failed read). */
function _srMailRetry() {
  if (SR_UI.sentState === 'loading') return;
  SR_UI.sent = null; SR_UI.sentState = 'loading'; SR_UI.sentWhy = ''; SR_UI.sentTry = 0;
  delete SR_UI.weekEmails[SR_UI.day];
  _srRefresh();
  _srMail(SR_UI.day);
}
function _srSubmitPm() {
  /* A405 — the 4:30 report fixes the email count: never while the Sent folder is still being read */
  if (SR_UI.sentState === 'loading') { _srStatus('Still reading the Sent folder — submit in a few seconds, once Emails sent shows a number.', 'bad'); return; }
  const bl = _srId('srBlocker');
  if (bl) SR_UI.state.pm.blocker = bl.value.trim();
  if (!SR_UI.state.pm.blocker) { if (bl) { bl.focus(); bl.setAttribute('aria-invalid', 'true'); } _srStatus('Type one line of blocker — or "no blocker" — first.', 'bad'); return; }
  /* A438 — an ordinary save first: it brings back what Clients for today added while this page was open (perhaps on the
     phone), so the numbers fixed at 4:30 count those calls and visits. A refused save says why and nothing is submitted. */
  const day = SR_UI.day;
  const late = SR_UI.clients && Date.now() - SR_UI.clientsAt > 60 * 1000 ? Promise.race([_srClientsRead(), new Promise(go => setTimeout(go, 8000))]) : null;   // A439 — the list as it is now
  Promise.all([_srSave(), late]).then(([r]) => {
    if (!r || !r.success || day !== SR_UI.day) return;
    const n = _srNums(), snap = _srWithClients(srSnapshot(n.portal, n.mine, day, SR_UI.state));
    snap.at = _srNowIso();
    return _srSave({ submit: true, snapshot: snap });
  });
}
function _srToggleBooking(id) {
  const list = SR_UI.state.bookings, i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else list.push(id);
  _srRefresh();
  _srSave();
}

function _srPrefillCall(qno) {
  const f = _srId('srCallForm'), q = SR_UI.ix.qByNo[qno];
  if (!f || !q) return;
  f.elements.company.value = q.customer || '';
  _srRefreshLinkSelect();
  _srCallLookup(f, 'company');
  _srPickSet(f.querySelector('[data-picker]'), 'quotation|' + qno);
  delete f.dataset.autolink;
  f.dataset.followup = qno;
  if (f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
  if (f.elements.person.focus) f.elements.person.focus();
}
/* A393 — the follow-up guide's "Log call": the call form filled in for a quotation (linked to it, as the follow-ups list
   does) or for a Client Book client (its company, which links the client). Returns whether it opened. */
function srOpenCallFor(o) {
  const f = _srId('srCallForm');
  if (!f || SR_UI.ro || !SR_UI.ix || !o) return false;
  const qno = String(o.quotationNo || '').trim(), cno = String(o.clientNo || '').trim();
  if (qno && SR_UI.ix.qByNo[qno]) { _srPrefillCall(qno); return true; }
  const c = cno ? (SR_UI.ix.book.clients || []).find(x => String(x.clientNo) === cno) : null;
  if (!c) return false;
  f.elements.company.value = c.company || '';
  _srRefreshLinkSelect();
  _srCallLookup(f, 'company');
  if (f.scrollIntoView) f.scrollIntoView({ block: 'center' });
  if (f.elements.person.focus) f.elements.person.focus();
  return true;
}
function _srLogCall(f) {
  const company = f.elements.company.value.trim();
  if (!company) { f.elements.company.focus(); return; }
  const result = (Array.prototype.find.call(f.elements.result, r => r.checked) || {}).value || 'Reached';
  const link = _srLinkLabel(f.elements.link.value);
  const book = srCallLookup(SR_UI.ix, SR_UI.me, company, '');   // A356 — a Client Book company is saved as the book spells it
  const line = srNewLine(Object.assign({ type: 'Call', company: book.client ? book.client.company : company, person: f.elements.person.value.trim(), note: f.elements.note.value.trim(),
                                         result, nextDate: f.elements.nextDate.value, nextAction: f.elements.nextAction.value.trim() }, link), SR_UI.me.name, _srNowIso());
  SR_UI.state.lines.push(line);
  f.reset();
  _srPickSet(f.querySelector('[data-picker]'), 'none|');   // A373
  delete f.dataset.followup;
  delete f.dataset.autolink;
  if (_srId('srBookPeople')) _srId('srBookPeople').innerHTML = '';
  if (_srId('srCallHint')) _srId('srCallHint').innerHTML = '';
  _srRefresh();
  _srSave();
}
function _srSaveVisit(f) {
  const el = f.elements, company = el.company.value.trim();
  if (!company) { el.company.focus(); return; }
  const now = _srNowIso(), recap = el.recap.value, mail = (SR_UI.sent || []).find(e => e.messageId === recap);
  const visit = { id: 'V' + Date.now().toString(36), time: el.time.value, person: el.person.value.trim(), company, city: el.city.value.trim(),
                  asked: el.asked.value.trim(), summary: el.summary.value.trim(), planItem: el.planItem.value, recapEmailId: recap,
                  recapSubject: mail ? mail.subject || '' : '', result: el.result.value, loggedAt: now };
  SR_UI.state.visits.push(visit);
  SR_UI.state.lines.push(srNewLine({ type: 'Visit', company, person: visit.person, note: visit.asked || visit.summary, result: visit.result,
    nextAction: el.nextAction ? el.nextAction.value.trim() : '', nextDate: el.nextDate ? el.nextDate.value : '',   // A403
    linkType: recap ? 'email' : 'none', linkId: recap, linkLabel: mail ? 'Recap: ' + (mail.subject || '') : '' }, SR_UI.me.name, now));
  SR_UI.showVisitForm = false;
  _srRefresh();
  _srSave();
}

/* ── dialogs: a new or edited line, a void, a link ────────────────────────────────────────────── */

function _srOverlay() {
  let ov = _srId('srOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.className = 'flow-modal-overlay sr-overlay';
  ov.id = 'srOverlay';
  ov.innerHTML = '<div class="flow-modal sr-modal" role="dialog" aria-modal="true" aria-labelledby="srDlgTitle"></div>';
  document.body.appendChild(ov);
  ov.addEventListener('click', ev => {
    if (ev.target === ov) { _srClose(); return; }
    const b = ev.target.closest ? ev.target.closest('button') : null;
    if (b && b.hasAttribute('data-close')) _srClose();
  });
  ov.addEventListener('submit', ev => { ev.preventDefault(); if (typeof SR_UI.onSubmit === 'function') SR_UI.onSubmit(ev.target); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && ov.classList.contains('open')) _srClose(); });
  return ov;
}
function _srDialog(title, sub, inner, back, onSubmit) {
  const ov = _srOverlay(), box = ov.querySelector('.sr-modal');
  SR_UI.back = back || null;
  SR_UI.onSubmit = onSubmit || null;
  box.innerHTML = '<header class="sr-mhead"><div><h3 id="srDlgTitle">' + _srE(title) + '</h3>' + (sub ? '<p class="dh-meta">' + _srE(sub) + '</p>' : '') + '</div>' +
    '<button type="button" class="dh-btn" data-close>Close</button></header>' + inner;
  ov.classList.add('open');
  document.body.classList.add('sr-open');
  box.scrollTop = 0;
  const first = box.querySelector('input, select, textarea') || box.querySelector('[data-close]');
  if (first && first.focus) first.focus();
}
function _srClose() {
  const ov = _srId('srOverlay');
  if (!ov) return;
  ov.classList.remove('open');
  document.body.classList.remove('sr-open');
  SR_UI.onSubmit = null;
  if (SR_UI.back && SR_UI.back.focus) SR_UI.back.focus();
}

/** + Quote result / + Performance call / + Sales order / + Other task, and Edit on any line. */
function _srLineDialog(type, editId, back) {
  const line = editId ? SR_UI.state.lines.find(l => l.id === editId) : null;
  const t = line ? line.type : type, v = line || {};
  const linkVal = v.linkType && v.linkType !== 'none' ? v.linkType + '|' + v.linkId : '';
  const own = srLinkOptions(SR_UI.ix, SR_UI.me, SR_UI.day, SR_UI.sent, SR_UI.received);
  const quoteSel = '<label>Quotation<select class="sr-in" name="link" required><option value="">Choose…</option>' +
    own.quotation.map(x => '<option value="quotation|' + _srE(x.id) + '"' + (linkVal === 'quotation|' + x.id ? ' selected' : '') + '>' + _srE(x.label) + '</option>').join('') + '</select></label>';
  const pills = (name, list, cur) => '<fieldset class="sr-results"><legend>Result</legend>' + list.map(r => '<label class="sr-pill"><input type="radio" name="' + name + '" value="' + r + '"' +
    ((cur || list[0]) === r ? ' checked' : '') + '><span>' + r + '</span></label>').join('') + '</fieldset>';
  let fields;
  if (t === 'Quote result') {
    fields = quoteSel + pills('result', ['Won', 'Lost'], v.result) +
      '<label>If lost, why<select class="sr-in" name="reason"><option value="">—</option>' + SR_LOST_REASONS.map(r => '<option' + (v.reason === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label>' +
      '<label>What happened (one line)<input type="text" class="sr-in" name="note" value="' + _srE(v.note) + '"></label>' +
      '<p class="sr-help">In the trial this line does not change the quotation. When it goes live, Lost closes the quotation and Won waits for its sales order.</p>';
  } else if (t === 'Performance call') {
    fields = '<div class="sr-grid2"><label>Company<input type="text" class="sr-in" name="company" list="srBookCos" required value="' + _srE(v.company) + '"></label>' +
      '<label>Person and position<input type="text" class="sr-in" name="person" value="' + _srE(v.person) + '"></label></div>' +
      pills('result', ['OK', 'Problem'], v.result) +
      '<div class="sr-grid2"><label>DR no.<input type="text" class="sr-in" name="dr" value="' + _srE(v.linkType === 'dr' ? v.linkId : '') + '" placeholder="DR-0207"></label>' +
      '<label>If a problem, owner<input type="text" class="sr-in" name="reason" value="' + _srE(v.reason) + '" placeholder="Who fixes it"></label></div>' +
      '<label>What happened (one line)<input type="text" class="sr-in" name="note" value="' + _srE(v.note) + '" placeholder="Pump working, next shutdown in Feb"></label>' +
      '<p class="sr-help">A performance call is made 7 days after a delivery.</p>';
  } else if (t === 'Other task') {   // A371 — anything else done today: what, and for whom when it was for a client
    fields = '<label>What you did (one line)<input type="text" class="sr-in" name="note" required maxlength="200" value="' + _srE(v.note) + '" placeholder="Prepared the accreditation forms for Philcement"></label>' +
      '<div class="sr-grid2"><label>Company (if any)<input type="text" class="sr-in" name="company" list="srBookCos" value="' + _srE(v.company) + '"></label>' +
      '<label>Result (if any)<input type="text" class="sr-in" name="result" value="' + _srE(v.result) + '" placeholder="Done"></label></div>';
  } else if (t === 'Sales order') {
    fields = '<div class="sr-grid2"><label>Company<input type="text" class="sr-in" name="company" list="srBookCos" required value="' + _srE(v.company) + '"></label>' +
      '<label>Client PO no.<input type="text" class="sr-in" name="result" required value="' + _srE(v.result) + '" placeholder="4500-0000"></label></div>' +
      '<div class="sr-grid2"><label>Amount (₱)<input type="text" class="sr-in" inputmode="decimal" name="reason" value="' + _srE(v.reason) + '" placeholder="186400"></label>' +
      '<label>Client PO email<select class="sr-in" name="link"><option value="none|">No email linked</option>' +
        own.email.map(x => '<option value="client_po|' + _srE(x.id) + '"' + (linkVal === 'client_po|' + x.id ? ' selected' : '') + '>' + _srE(x.label) + '</option>').join('') + '</select></label></div>' +
      '<label>What happened (one line)<input type="text" class="sr-in" name="note" value="' + _srE(v.note) + '"></label>';
  } else {
    /* A403 — a meeting, site survey or collection follow-up: its kind first, then the generic line */
    const meet = t === 'Meeting' || SR_MEETING_TYPES.indexOf(t) >= 0;
    fields = (meet ? '<fieldset class="sr-results"><legend>What it was</legend>' + SR_MEETING_TYPES.map(k => '<label class="sr-pill"><input type="radio" name="mtype" value="' + k + '"' +
        ((SR_MEETING_TYPES.indexOf(t) >= 0 ? t : SR_MEETING_TYPES[0]) === k ? ' checked' : '') + '><span>' + k + '</span></label>').join('') + '</fieldset>' : '') +
      '<div class="sr-grid2"><label>Company<input type="text" class="sr-in" name="company" list="srBookCos" required value="' + _srE(v.company) + '"></label>' +
      '<label>Person and position<input type="text" class="sr-in" name="person" value="' + _srE(v.person) + '"></label></div>' +
      '<label>Result<input type="text" class="sr-in" name="result" value="' + _srE(v.result) + '"' + (meet ? ' placeholder="Agreed the specs"' : '') + '></label>' +
      '<div class="sr-grid2"><label>Next action<input type="text" class="sr-in" name="nextAction" maxlength="120" value="' + _srE(v.nextAction) + '"></label>' +   // A403
      '<label>Next step date<input type="date" class="sr-in" name="nextDate" value="' + _srE(v.nextDate) + '"></label></div>' +
      _srPickerHtml(linkVal || 'none|', v.linkLabel) +   // A373
      '<label>What happened (one line)<input type="text" class="sr-in" name="note" value="' + _srE(v.note) + '"></label>';
  }
  if (line) fields += '<label>Why are you changing it?<input type="text" class="sr-in" name="why" required placeholder="Wrong company"></label>';
  _srDialog(line ? 'Edit the line' : t === 'Meeting' ? 'Meeting or survey' : t, line ? 'The line keeps what it said before, and why it changed.' : 'One line, right after.',
    '<form class="sr-form">' + fields + '<div class="sr-formfoot"><span></span><button type="submit" class="btn-sm primary">' + (line ? 'Save the change' : 'Log it') + '</button></div></form>', back,
    (form) => {
      const el = form.elements, val = (k) => (el[k] ? String(el[k].value || '').trim() : '');
      const radio = el.result && el.result.length !== undefined && el.result[0] && el.result[0].type === 'radio' ? ((Array.prototype.find.call(el.result, r => r.checked) || {}).value || '') : val('result');
      let link = { linkType: 'none', linkId: '', linkLabel: '' };
      if (el.link) link = el.link.value === linkVal && line ? { linkType: line.linkType, linkId: line.linkId, linkLabel: line.linkLabel } : _srLinkLabel(el.link.value);
      if (t === 'Performance call' && val('dr')) link = { linkType: 'dr', linkId: val('dr'), linkLabel: val('dr') };
      if (t === 'Sales order' && el.link && el.link.value.indexOf('client_po|') === 0) {
        const id = el.link.value.slice(10), hit = own.email.find(x => x.id === id);
        link = { linkType: 'client_po', linkId: id, linkLabel: hit ? hit.label : id };
      }
      const q = t === 'Quote result' && link.linkId ? SR_UI.ix.qByNo[link.linkId] : null;
      const mtype = el.mtype && el.mtype.length !== undefined ? ((Array.prototype.find.call(el.mtype, r => r.checked) || {}).value || '') : '';   // A403
      const fields2 = { type: mtype || t, company: q ? q.customer : val('company'), person: val('person'), note: val('note'), result: radio, reason: val('reason'), nextDate: val('nextDate'),
                        nextAction: val('nextAction') };
      Object.assign(fields2, link);
      if (line) {
        const r = srEditLine(line, fields2, val('why'), _srNowIso());
        if (r.error) { if (el.why) el.why.focus(); return; }
      } else SR_UI.state.lines.push(srNewLine(fields2, SR_UI.me.name, _srNowIso()));
      _srClose();
      _srRefresh();
      _srSave();
    });
}
function _srVoidDialog(id, back) {
  const line = SR_UI.state.lines.find(l => l.id === id);
  if (!line) return;
  _srDialog('Void this line', 'The line stays on the report, struck through, with your reason. Nothing is deleted.',
    '<form class="sr-form"><p class="sr-help">' + _srE(srClock(line.loggedAt) + ' · ' + line.type + ' · ' + (line.company || '')) + '</p>' +
    '<label>Why is it void?<input type="text" class="sr-in" name="why" required placeholder="Logged twice"></label>' +
    '<div class="sr-formfoot"><span></span><button type="submit" class="btn-sm primary">Void the line</button></div></form>', back,
    (form) => {
      const r = srVoidLine(line, String(form.elements.why.value || '').trim(), _srNowIso());
      if (r.error) return;
      _srClose(); _srRefresh(); _srSave();
    });
}
function _srLinkDialog(id, back) {
  const line = SR_UI.state.lines.find(l => l.id === id);
  if (!line) return;
  _srDialog('Add a link', 'A link is what makes a line easy to check: the quotation, PR or email it is about.',
    '<form class="sr-form">' + _srPickerHtml('none|') +   // A373
    '<label>Or a DR number<input type="text" class="sr-in" name="dr" placeholder="DR-0207"></label>' +
    '<div class="sr-formfoot"><span></span><button type="submit" class="btn-sm primary">Add the link</button></div></form>', back,
    (form) => {
      const dr = String(form.elements.dr.value || '').trim();
      const link = dr ? { linkType: 'dr', linkId: dr, linkLabel: dr } : _srLinkLabel(form.elements.link.value);
      if (!link.linkId) return;
      srAddLink(line, link.linkType, link.linkId, link.linkLabel, _srNowIso());
      _srClose(); _srRefresh(); _srSave();
    });
}

/* ── the records behind a tile ────────────────────────────────────────────────────────────────── */

function _srRecordsOpen(key, back) {
  const n = SR_UI.nums, t = n.portal.concat(n.mine).find(x => x.key === key);
  if (!t) return;
  const rows = (t.items || []).map(it => {
    const when = [it.day && it.day !== SR_UI.day ? srDow(it.day) : '', it.date && !it.day ? it.date : '', it.time].filter(Boolean).join(' ');
    const tail = it.done === true ? '<span class="sr-chip ok">' + _srE(it.by && it.by.kind === 'Call' ? 'Called' : 'Emailed') + '</span>'
      : it.done === false ? '<span class="sr-chip red">not done</span>' : it.ok !== undefined ? '<span class="sr-chip ' + (it.ok ? 'ok' : 'watch') + '">' + (it.ok ? 'within 48 h' : 'over 48 h') + '</span>'
      : it.grey ? '<span class="sr-tag">in the portal\'s log</span>' : '';
    return '<li><span class="tm">' + _srE(when) + '</span><span class="x">' + (it.ref ? _srRef(it.ref) + ' ' : '') + _srE([it.client, it.person].filter(Boolean).join(', ')) +
      (it.what ? '<span class="sr-sub">' + _srE(it.what) + '</span>' : '') + (it.result ? '<span class="sr-sub">' + _srE(it.result) + '</span>' : '') +
      (it.step ? '<span class="sr-sub">Day ' + it.step + ' after ' + _srE(it.sent) + '</span>' : '') +
      (it.extra ? '<span class="sr-sub">' + (it.age === null ? 'Another open quotation' : 'Day ' + it.age + ' after ' + _srE(it.sent) + ', not due today') + '</span>' : '') + '</span>' +
      '<span class="amt">' + (it.value ? _srE(srMoney(it.value)) : '') + '</span>' + (tail || '<span></span>') + '</li>';
  }).join('');
  _srDialog(t.label, srDayLong(SR_UI.day) + ' — ' + SR_UI.me.name,
    '<div class="sr-rec"><p><span class="sr-chip ' + _srE(t.status) + '">' + _srE(t.text) + '</span> <span class="dh-meta">' + _srE(t.target) + '</span></p>' +
    (t.note ? '<p class="dh-meta">' + _srE(t.note) + '</p>' : '') + (rows ? '<ul class="sr-items">' + rows + '</ul>' : t.retry || t.wait ? '' : '<p class="dh-empty">No records.</p>') +   // A405
    (t.retry ? '<div class="sr-formfoot"><span></span><button type="button" class="btn-sm primary" id="srMailRetryDlg">Try again</button></div>' : '') + '</div>', back, null);
  const rb = _srId('srMailRetryDlg');   // A405
  if (rb) rb.addEventListener('click', () => { _srClose(); _srMailRetry(); });
}

/** A record number as a link to its page, when it has one. */
function _srRef(ref) {
  const r = String(ref || ''), ix = SR_UI.ix;
  if (/^PR-\d/.test(r)) return '<a href="flow-pricing-request.html?pr=' + encodeURIComponent(r) + '">' + _srE(r) + '</a>';
  if (ix && ix.qByNo[r]) return '<a href="flow-quotations.html?review=' + encodeURIComponent(r) + '">' + _srE(r) + '</a>';
  return '<b>' + _srE(r) + '</b>';
}

/** Print only this report (the browser's print, which also saves a PDF). */
function _srPrint() {
  if (!document.body || !document.body.classList) return;
  document.body.classList.add('sr-print');
  const done = () => { document.body.classList.remove('sr-print'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}
