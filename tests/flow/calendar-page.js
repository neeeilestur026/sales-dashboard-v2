/* calendar-page.js — A434 · the calendar page (dashboard/calendar.html + js/calendar.js) run in Node with the real auth.js.
 *
 * What it proves:
 *   1. the five roles open it and read getCalendar once per year shown (the 1st of January to the 31st of December, a week
 *      either side); accounting and the rest are sent home and ask for nothing;
 *   2. the buttons follow what the server says this person may do ("may"), never the role on the page;
 *   3. an older backend: the page says to paste FlowAPI 212 and stops asking;
 *   4. the deep links: ?new=1 plans a visit (a rep only), ?new=shutdown adds a shutdown (only where allowed), ?id= opens an
 *      entry, ?shd= a shutdown, ?view= picks the view; the bell and the + button point at these;
 *   5. the page is drawn from the answer: every rep's entries, a shutdown bar, the count line, no travel estimate.
 * Made-up names only.
 *
 * Run:  node tests/flow/calendar-page.js
 */
const fs = require('fs');
const path = require('path');
const { page } = require('./pageload');

let N = 0, FAIL = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = (f) => fs.readFileSync(D + f, 'utf8');

const T = '2027-03-03';   // a Wednesday
const JS = ['js/shutdown-calendar-model.js', 'js/calendar-model.js', 'js/shutdown-sheets.js', 'js/calendar.js'];
const PRELUDE = 'document.body.setAttribute = function () {}; document.body.removeAttribute = function () {}; document.activeElement = null; ' +
                'window.matchMedia = function () { return { matches: false }; }; window.print = function () {}; flowToday = function () { return "' + T + '"; };';
const who = (role, name) => ({ name: name || 'Ana Reyes', username: role + '1', role, token: 't' });
const V = (no, o) => Object.assign({ no, date: '2027-03-04', time: '09:30', user: 'Ana Reyes', clientNo: 'CB-1', company: 'Northpoint Cement', kind: 'Plant visit', location: 'Plant',
  address: 'Km 4, Teresa, Rizal', people: [], someoneElse: '', purpose: '', status: 'Draft', state: 'planned', mine: true }, o || {});
const ANSWER = (may, more) => Object.assign({
  success: true, today: T, lastDay: '2028-12-31', from: '2026-12-25', to: '2028-01-07', may,
  reps: ['Ana Reyes', 'Ben Cruz'], kinds: ['Plant visit', 'Office visit', 'Online presentation'],
  shutdownLists: { statuses: ['Confirmed', 'Tentative', 'Postponed', 'Done'], offers: [], siteKinds: [] },
  visits: [V('VP-1'), V('VP-2', { user: 'Ben Cruz', company: 'Lakeside Mining', kind: 'Online presentation', location: 'Online', address: 'Teams', status: 'Confirmed', state: 'actual', mine: false, date: '2027-03-05' })],
  shutdowns: [{ shutdownNo: 'SH-1', company: 'Northpoint Cement', site: 'Teresa plant', start: '2027-03-08', end: '2027-03-12', status: 'Confirmed', offer: [], canEdit: false }]
}, more || {});
const MAY = {
  sales: { plan: true, decide: false, shutdowns: true, editAllShutdowns: false },
  director: { plan: false, decide: true, shutdowns: true, editAllShutdowns: true },
  management: { plan: false, decide: false, shutdowns: true, editAllShutdowns: true },
  admin: { plan: false, decide: false, shutdowns: false, editAllShutdowns: false },
  hr: { plan: false, decide: false, shutdowns: false, editAllShutdowns: false }
};

function pg(role, answers, search) {
  const p = page(JS, 'calendar.html', who(role), { withAuth: true, prelude: PRELUDE });
  p.ctx.__answers = answers || {};
  p.ctx.__opened = [];
  p.ctx.URLSearchParams = URLSearchParams;
  p.ctx.URL = URL;
  p.ctx.history = { state: null, replaceState() {} };
  p.ctx.location = { search: search || '', href: 'http://localhost/calendar.html' + (search || ''), pathname: '/calendar.html', hash: '' };
  p.run('postFlow = function (a, q) { __calls.push("POST:" + a); __params.push({ action: a, params: q || {} }); var x = __answers[a]; ' +
        'return Promise.resolve(typeof x === "function" ? x(q || {}) : (x || { success: false, message: "Unknown action: " + a })); };' +
        'calPlanSheet = function (d) { __opened.push("plan:" + d); }; shdEdit = function (it) { __opened.push("shutdown:" + (it ? it.shutdownNo : "new")); };' +
        'calEntrySheet = function (v) { __opened.push("entry:" + v.no); }; shdDetail = function (it) { __opened.push("shd:" + it.shutdownNo); };' +
        'shdSuggestions = function () {};');
  return p;
}
const settle = () => new Promise(r => setImmediate(r));

(async () => {
  sec('1 · who opens it, and what it reads');
  for (const role of ['sales', 'admin', 'hr', 'management', 'director']) {
    const p = pg(role, { getCalendar: ANSWER(MAY[role]), getClientBook: { success: true, clients: [] } });
    await p.boot();
    const reads = p.params.filter(x => x.action === 'getCalendar');
    ok(role + ' opens it: one getCalendar for the year shown (a week either side), no other read but its own Client Book',
       reads.length === 1 && JSON.stringify(reads[0].params) === '{"from":"2026-12-25","to":"2028-01-07"}' &&
       p.calls.filter(c => !/getCalendar|getClientBook/.test(c)).length === 0, p.params);
    ok('  its month is drawn: every rep\'s entries and the shutdown bar', /Northpoint Cement/.test(p.els.calBody.innerHTML) && /Lakeside Mining/.test(p.els.calBody.innerHTML) &&
       /cal-bar k-shutdown/.test(p.els.calBody.innerHTML) && p.els.calTitle.textContent === 'March 2027', p.els.calTitle.textContent);
    ok('  only a rep reads a Client Book (to plan from)', (p.calls.indexOf('POST:getClientBook') >= 0) === (role === 'sales'), p.calls);
  }
  for (const role of ['accounting', 'leadgen', 'marketing', 'warehouse']) {
    const p = pg(role, { getCalendar: ANSWER(MAY.admin) });
    await p.boot();
    ok(role + ' is sent home and asks for nothing', p.calls.length === 0 && /\.html$/.test(p.ctx.location.href) && !/calendar\.html/.test(p.ctx.location.href), p.ctx.location.href);
  }

  sec('2 · the buttons follow "may", not the role');
  {
    const s = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }); await s.boot();
    ok('a rep: Plan a visit and Add a shutdown', s.els.calAdd.hidden === false && s.els.calAddShd.hidden === false);
    const d = pg('director', { getCalendar: ANSWER(MAY.director) }); await d.boot();
    ok('the director: Add a shutdown, no Plan a visit', d.els.calAdd.hidden === true && d.els.calAddShd.hidden === false);
    const a = pg('admin', { getCalendar: ANSWER(MAY.admin) }); await a.boot();
    ok('admin and HR read only: neither button', a.els.calAdd.hidden === true && a.els.calAddShd.hidden === true);
    const off = pg('sales', { getCalendar: ANSWER(MAY.admin) }); await off.boot();
    ok('a rep the server does not let plan (the calendar switched to read only) gets no Plan a visit', off.els.calAdd.hidden === true);
  }

  sec('3 · an older backend, and a refusal');
  {
    const o = pg('sales', {}); await o.boot();
    ok('FlowAPI 211: the page says to paste 212 and does not ask again on a view change', /needs FlowAPI 212/.test(o.els.calNotice.innerHTML) && o.run('CAL.old') === true);
    const before = o.calls.length; o.run('calSetView("week")'); await settle();
    ok('  (no second read)', o.calls.length === before, o.calls);
    const r = pg('admin', { getCalendar: { success: false, message: 'The calendar is open to sales, the director and management.' } }); await r.boot();
    ok('a refusal is shown in the server\'s words', /The calendar is open to sales/.test(r.els.calNotice.innerHTML) && /cal-notice bad/.test(r.els.calNotice.innerHTML));
  }

  sec('4 · deep links');
  {
    const n1 = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }, '?new=1'); await n1.boot(); await settle();
    ok('?new=1 opens Plan a visit for a rep, on today', JSON.stringify(n1.ctx.__opened) === '["plan:' + T + '"]', n1.ctx.__opened);
    const n2 = pg('admin', { getCalendar: ANSWER(MAY.admin) }, '?new=1'); await n2.boot(); await settle();
    ok('  and nothing for admin (may not plan)', n2.ctx.__opened.length === 0, n2.ctx.__opened);
    const n3 = pg('management', { getCalendar: ANSWER(MAY.management) }, '?new=shutdown'); await n3.boot(); await settle();
    ok('?new=shutdown opens Add a shutdown where allowed', JSON.stringify(n3.ctx.__opened) === '["shutdown:new"]', n3.ctx.__opened);
    const n4 = pg('hr', { getCalendar: ANSWER(MAY.hr) }, '?new=shutdown'); await n4.boot(); await settle();
    ok('  and nothing for HR', n4.ctx.__opened.length === 0);
    const n5 = pg('director', { getCalendar: ANSWER(MAY.director) }, '?id=VP-2&shd=SH-1'); await n5.boot();
    ok('?id= opens that entry, ?shd= that shutdown', JSON.stringify(n5.ctx.__opened) === '["entry:VP-2","shd:SH-1"]', n5.ctx.__opened);
    const w = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }, '?view=week&date=2027-03-04'); await w.boot();
    ok('?view=week&date= opens that week', w.run('CAL.view') === 'week' && w.run('CAL.anchor') === '2027-03-04' && /cal-wcols/.test(w.els.calBody.innerHTML) && /1 – 7 Mar|1–7 Mar/.test(w.els.calTitle.textContent), w.els.calTitle.textContent);
    const l = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }, '?view=list'); await l.boot();
    ok('?view=list opens the list (the bell\'s link)', l.run('CAL.view') === 'list' && /cal-group/.test(l.els.calBody.innerHTML));
    const j = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }, '?view=<script>'); await j.boot();
    ok('an unknown view is ignored (the month)', j.run('CAL.view') === 'month');
  }

  sec('5 · what the page shows, and what it never shows');
  {
    const p = pg('sales', { getCalendar: ANSWER(MAY.sales), getClientBook: { success: true, clients: [] } }); await p.boot();
    const body = p.els.calBody.innerHTML;
    ok('a planned entry is outlined, a confirmed one filled, each by its kind', /cal-chip k-plant st-planned/.test(body) && /cal-chip k-online st-actual/.test(body), body.slice(0, 400));
    ok('  another rep\'s entry carries their first name', /Ben/.test(body));
    ok('the count line for March', /1 planned · 1 actual · 1 shutdown/.test(p.els.calCount.textContent), p.els.calCount.textContent);
    ok('the filters are the legend: the four kinds, Planned / Actual, and the rep list', /data-type="plant"/.test(p.els.calFilters.innerHTML) && /data-type="online"/.test(p.els.calFilters.innerHTML) &&
       /data-type="shutdown"/.test(p.els.calFilters.innerHTML) && /data-show="planned"/.test(p.els.calFilters.innerHTML) && /<option value="Ben Cruz">/.test(p.els.calFilters.innerHTML));
    const wait = { visits: [V('VP-9', { status: 'Pending Director', state: 'actual', mine: false, user: 'Ben Cruz' })] };
    const dw = pg('director', { getCalendar: ANSWER(MAY.director, wait) }, '?view=week&date=2027-03-04'); await dw.boot();
    const sw = pg('sales', { getCalendar: ANSWER(MAY.sales, wait), getClientBook: { success: true, clients: [] } }, '?view=week&date=2027-03-04'); await sw.boot();
    ok('the director sees "To approve" on a confirmed visit waiting for them; a rep sees its usual words', /cal-pill st-wait">To approve/.test(dw.els.calBody.innerHTML) && !/To approve/.test(sw.els.calBody.innerHTML), dw.els.calBody.innerHTML.slice(0, 300));
    p.run('CAL.f.rep = "Ben Cruz"; calRender();');
    ok('one rep: only their entries (the shutdowns stay)', !/Northpoint Cement<\/span>/.test(p.els.calBody.innerHTML.replace(/cal-bar[^>]*>[\s\S]*?<\/button>/g, '')) && /Lakeside Mining/.test(p.els.calBody.innerHTML));
    const js = read('js/calendar.js');
    const code = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/_calPhone/g, '');   // a phone-sized screen is not a phone number
    ok('no travel estimate, email or phone number anywhere on the page', !/estimate|travel ?allowance|email|phone/i.test(code), (code.match(/estimate|travel ?allowance|email|phone/ig) || []).slice(0, 5));
    ok('filters are not remembered (A408): only the view is kept', (js.match(/localStorage\.setItem\(/g) || []).length === (js.match(/localStorage\.setItem\(CAL_VIEW_KEY, /g) || []).length);
    ok('this tab\'s copy is sessionStorage, per person (never localStorage)', /sessionStorage\.setItem\(_calCacheKey/.test(js) && /'hx_cal_y_' \+ y \+ '_' \+ String\(CAL\.s && CAL\.s\.username/.test(js));
  }

  sec('6 · the way in: menus, the + button, the bell, the forward');
  {
    const auth = read('js/auth.js'), nav = read('js/ledger-nav.js'), phone = read('js/apple-phone.js');
    ok('the guard admits sales, admin, HR, management and the director', /const FLOW_CALENDAR_ROLES = \['sales', 'admin', 'hr', 'management', 'director'\];/.test(auth));
    ok('the + button: Plan a visit for a rep', /\['calendar\.html\?new=1', 'Plan a visit', 'pin'\]/.test(phone) && !/client-visits\.html\?new=1/.test(phone));
    ok('the bell: a rep\'s visits sent back and the coming shutdowns open the list; this week\'s planned ones the week', /' sent back', 'calendar\.html\?view=list'\)/.test(auth) &&
       /'calendar\.html\?view=list'\);   \/\/ A434/.test(auth) && /not confirmed yet', 'calendar\.html\?view=week'\)/.test(auth));
    ok('the sales home card links the calendar', /calendar\.html\?shd=/.test(read('js/shutdowns-card.js')) && /calendar\.html\?view=list/.test(read('js/shutdowns-card.js')));
    ok('the old shutdown address forwards to the calendar', /data-to="calendar\.html"/.test(read('shutdown-calendar.html')));
    ok('the page loads its scripts in order, the model before the page', /calendar-model\.js"><\/script>\s*<script src="js\/shutdown-sheets\.js"><\/script>\s*<script src="js\/calendar\.js">/.test(read('calendar.html')));
    const css = read('css/calendar.css');
    const lits = (css.match(/#[0-9a-fA-F]{3,6}\b/g) || []);
    ok('the stylesheet: every rule under body.cal; the only colours are the two new kinds, light and dark', css.split('\n').filter(l => /^[^ @/}\s].*\{/.test(l) && !/^(body\.cal|html\[data-theme="dark"\] body\.cal|html\[data-motion="off"\] body\.cal)/.test(l) && !/^@/.test(l) && !/^(from|to) \{/.test(l)).length === 0 &&
       lits.length === 12, lits);
    ok('  reduced motion, reduced transparency, more contrast, print and the phone are handled', /prefers-reduced-motion: reduce/.test(css) && /prefers-reduced-transparency: reduce/.test(css) &&
       /prefers-contrast: more/.test(css) && /@media print/.test(css) && /max-width: 640px/.test(css));
  }

  console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok') + '\n');
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
