/* clients-today-page.js — A438 · clients for today in the browser half, run in Node over the REAL FlowAPI.gs (gasload), so the
 * page and the store cannot drift apart. It took the place of follow-up-guide-page.js (the A393 guide's card and page).
 *
 * What it proves:
 *   1. the five roles open the page and the rest are sent home; a rep reads and checks their own, a reading role only reads;
 *   2. the rep's day, the week, Fill my week, Add and Undo, through the real store;
 *   3. a reading role sees every rep, with no button that writes, and HR no amounts;
 *   4. before FlowAPI 213 the page says so and stops asking; before the start day nothing is late;
 *   5. the card on the five homes, the menus, the forward from the old guide, the daily report's Message line, the styles.
 * Made-up names only.
 *
 * Run:  node tests/flow/clients-today-page.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { page } = require('./pageload');
const { load, call } = require('./gasload');

let N = 0, FAIL = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = (f) => fs.readFileSync(D + f, 'utf8');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const ROLES = ['sales', 'admin', 'hr', 'management', 'director'];
const who = (role, name) => ({ role, name: name || (role === 'sales' ? 'Ana Reyes' : role + ' person'), username: role + '1', token: 't' });
const actor = (s) => ({ actorRole: s.role, actorName: s.name, actorUsername: s.username });
const T = (y, m, d, h) => new Date(y, m - 1, d, h === undefined ? 10 : h);

/** Ana has 24 clients (two with an open quotation) and Ben 3; the clock is moved with at(). */
function world(extra) {
  const cb = [];
  for (let i = 1; i <= 24; i++) cb.push({ 'Client No': 'CB-' + i, 'Company': 'Client ' + String(i).padStart(2, '0') + (i === 1 ? ' <b>&' : ' Corp.'), 'Owner': 'Ana Reyes', 'Archived At': '', 'Tier': i <= 5 ? 'Major' : 'Minor',
    'Contacts JSON': JSON.stringify([{ name: 'Buyer ' + i, position: 'Buyer', primary: true, phones: ['+63 900 000 0' + (100 + i)], emails: ['b' + i + '@example.com'] }]) });
  for (let i = 1; i <= 3; i++) cb.push({ 'Client No': 'CB-9' + i, 'Company': 'Ben Client ' + i, 'Owner': 'Ben Cruz', 'Archived At': '', 'Tier': 'Major' });
  const Q = (no, co, sent, total) => ({ 'Quotation No': no, 'Customer': co, 'Status': 'Sent', 'Total': total, 'Salesperson': 'Ana Reyes', 'Created By': 'Ana Reyes', 'Created At': sent, 'Date': sent, 'Sent At': sent, 'Result': '', 'Last Follow Up': '' });
  const store = { ClientBook: cb, Quotations: [Q('Q-1', 'Client 07 Corp.', T(2026, 12, 21), 245000), Q('Q-2', 'Outside Plant Inc.', T(2026, 12, 28), 90000)], SalesOrders: [], PricingRequests: [], ClientBookLog: [], VisitPlans: [], ProofReports: [],
    QuotationEmails: [], ClientBookLinks: [], SalesCalls: [], ClientVisits: [], ClientDay: [], ClientDayLog: [], FlowSettings: [{ 'Key': 'clientsTodayStart', 'Value': '2027-01-04' }] };
  const c = load(GS, Object.assign(store, extra || {}));
  c.at = (y, m, d, h) => { const t = T(y, m, d, h); c._now = () => new Date(t.getTime()); vm.runInContext('Date', c).now = () => t.getTime(); c.day = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); };
  return c;
}
const PRELUDE = 'document.body.setAttribute = function () {}; document.body.classList = { contains: function () { return false; }, add: function () {}, remove: function () {} }; document.activeElement = null; ' +
  'window.addEventListener = function () {}; window.matchMedia = function () { return { matches: false }; }; __snacks = []; __toasts = [];';
const JS = ['js/shutdown-calendar-model.js', 'js/shutdown-sheets.js', 'js/clients-today-model.js', 'js/clients-today.js'];
/** The page (or a home's card) over the store `c` as `s`; c null = a backend before FlowAPI 213. */
function pg(c, s, opts) {
  const o = opts || {}, p = page(o.js || JS, o.html || 'clients-today.html', s, { withAuth: true, prelude: PRELUDE });
  p.ctx.__call = (a, q) => c ? JSON.parse(JSON.stringify(call(c, a, Object.assign({}, q, actor(s))))) : { success: false, message: 'Unknown action: ' + a };
  p.ctx.URLSearchParams = URLSearchParams;
  p.ctx.history = { replaceState() {} };
  p.ctx.location = { search: o.search || '', href: 'http://localhost/clients-today.html' + (o.search || ''), pathname: '/clients-today.html', hash: '' };
  p.ctx.__store = {}; p.ctx.__day = c ? c.day : '2027-01-04';
  p.run('postFlow = function (a, q) { __calls.push("POST:" + a); __params.push({ action: a, params: q || {} }); return Promise.resolve(__call(a, q || {})); }; getSession = function () { return __session; }; flowToday = function () { return __day; };' +
    'hxSnackbar = function (t, o) { __snacks.push({ t: t, undo: o.onAction }); }; hxToast = function (t) { __toasts.push(t); };' +
    'localStorage = { getItem: function (k) { return /^hx_ctd1:/.test(k) ? (__store[k] || null) : JSON.stringify(__session); }, setItem: function (k, v) { __store[k] = v; }, removeItem: function () {} };');
  p.settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  p.go = async () => { await p.boot(); await p.settle(); };
  p.body = () => p.els.ctBody.innerHTML;
  return p;
}
const count = (h, re) => (h.match(re) || []).length;

(async () => {
  sec('1 · who opens it, and what it asks for');
  for (const role of ROLES) {
    const c = world(); c.at(2027, 1, 4);
    const p = pg(c, who(role)); await p.go();
    ok(role + ' opens it: getClientDay, then ' + (role === 'sales' ? 'the check that fills an unplanned day' : 'a check that fills nothing'), p.calls[0] === 'POST:getClientDay' && p.calls[1] === 'POST:checkClientDay' &&
       (p.paramsFor('checkClientDay').fill === true) === (role === 'sales') && p.calls.length <= 3, p.params);
  }
  for (const role of ['accounting', 'marketing', 'leadgen']) {
    const c = world(); c.at(2027, 1, 4);
    const p = pg(c, who(role)); await p.go();
    ok(role + ' is sent home and asks for nothing', p.calls.length === 0 && p.ctx.location.href !== 'http://localhost/clients-today.html', [p.calls, p.ctx.location.href]);
  }

  sec('2 · the rep: the day, updating, the next day');
  const c = world(); c.at(2027, 1, 4);
  let p = pg(c, who('sales')); await p.go();
  let h = p.body();
  ok('an unplanned Monday is filled with 10, and says so', /<b>0<\/b> of 10 updated/.test(h) && count(h, /data-up /g) === 10 && /10 clients were added from the suggestions/.test(p.ctx.__toasts.join()), [h.slice(0, 200), p.ctx.__toasts]);
  ok('  the client with an open quotation is there with its reason and amount', /Client 07 Corp\.[\s\S]{0,300}Follow up quotation[\s\S]{0,120}₱245,000/.test(h));
  ok('  a quotation outside the Client Book is one of them, marked', /Outside Plant Inc\.<\/b><span class="ct-tag out">Not in your Client Book/.test(h), h.match(/Outside Plant[^\n]{0,150}/));
  ok('  what a client is called is escaped', !/<b>&/.test(h.replace(/<b>Client 01 &lt;b&gt;&amp;/g, '')) && /Client 01 &lt;b&gt;&amp;/.test(h));
  ok('  the phone and the email are one tap away, in full', /href="tel:\+639000000107"/.test(h) && /href="mailto:b7@example\.com"/.test(h));
  const rows = JSON.parse(p.run('JSON.stringify(CTD.rows)'));
  let r = null;
  for (let i = 0; i < 8; i++) { r = call(c, 'logClientDay', Object.assign({ no: rows[i].no, via: 'Call', outcome: 'Reached', clientRef: 'x' + i }, actor(who('sales')))); if (!r.success) ok('log ' + i, false, r); }
  call(c, 'logClientDay', Object.assign({ no: rows[8].no, via: 'Call', outcome: 'No answer', clientRef: 'x8' }, actor(who('sales'))));
  await p.run('ctRead()'); h = p.body();
  ok('8 updated: they sit under Updated with an Undo each; the one with no answer stays, and says so', /<b[^>]*>8<\/b> of 10 updated/.test(h) && count(h, /data-undo/g) === 8 && count(h, /data-up /g) === 2 && /No answer once/.test(h), h.slice(0, 200));
  c.at(2027, 1, 5);
  p = pg(c, who('sales')); await p.go(); h = p.body();
  ok('Tuesday: 12, two of them moved from Monday, on top', /<b>0<\/b> of 12 updated/.test(h) && /2 moved from earlier days/.test(h) && /Moved from earlier <span>2<\/span>/.test(h) && count(h, /Moved from Mon/g) === 2 && /Today's clients <span>10</.test(h) && h.indexOf('Moved from earlier <') < h.indexOf("Today's clients"), h.slice(0, 300));
  p.run('ctStep("prev")'); await p.settle(); h = p.body();
  ok('  yesterday reads as it was: 8 of 10, the two that got nothing, and no button that changes it', /<b>8<\/b> of 10 updated/.test(h) && count(h, /data-up /g) === 0 && /No answer<\/span>/.test(h) && /No update<\/span>/.test(h), h.slice(0, 300));

  sec('3 · the week: suggestions, Fill my week, Add, Undo');
  const w = world(); w.at(2026, 12, 28);
  p = pg(w, who('sales')); await p.go(); h = p.body();
  ok('before the start day it opens on the start week to plan, and nothing is late', /Counting starts on Monday 4 Jan/.test(h) && p.run('CTD.view') === 'week' && p.els.ctTitle.textContent === '4 Jan to 8 Jan' && count(h, /<section class="ct-col/g) === 5 && count(h, /0 of 10/g) >= 5 && !/data-up /.test(h), [p.els.ctTitle.textContent, h.slice(0, 200)]);
  ok('  the suggestions are beside it, quotations first, one Add each', /<h3>Suggestions<\/h3>/.test(h) && count(h, /data-addsug/g) === 25 && /data-fill/.test(h) && h.indexOf('Client 07') < h.indexOf('Client 02'), count(h, /data-addsug/g));
  p.run('ctFillWeek()'); await p.settle(); h = p.body();
  ok('Fill my week places all 25, 10 a day', JSON.parse(p.run('JSON.stringify(["2027-01-04","2027-01-05","2027-01-06"].map(function (d) { return ctmCount(CTD.rows, d); }))')).join() === '10,10,5', p.run('JSON.stringify(CTD.rows.length)'));
  ok('  saved, none left as "saving", the suggestions used up', call(w, 'getClientDay', actor(who('sales'))).rows.length === 25 && !/ saving"/.test(h) && count(h, /data-addsug/g) === 0);
  await p.ctx.__snacks[p.ctx.__snacks.length - 1].undo(); await p.settle(); h = p.body();
  ok('  Undo takes all of it back, on the page and in the store, and the suggestions return', p.run('CTD.rows.length') === 0 && call(w, 'getClientDay', actor(who('sales'))).rows.filter(x => x.status === 'Open').length === 0 && count(h, /data-addsug/g) === 25, count(h, /data-addsug/g));
  p.run('CTD.pick = "2027-01-06"; ctAddSug(CTD.sug.filter(function (x) { return x.company === "Outside Plant Inc."; })[0], "")'); await p.settle();
  let open = call(w, 'getClientDay', actor(who('sales'))).rows.filter(x => x.status === 'Open');
  ok('Add puts one on the chosen day, also one outside the Client Book, with its quotation', open.length === 1 && open[0].planned === '2027-01-06' && open[0].company === 'Outside Plant Inc.' && open[0].quotes.join() === 'Q-2', open);
  await p.run('ctMove(ctRow("' + open[0].no + '"), "2027-01-08", "")'); await p.settle();
  open = call(w, 'getClientDay', actor(who('sales'))).rows.filter(x => x.status === 'Open');
  ok('  moved to Friday by dragging (or its Move to)', open.length === 1 && open[0].planned === '2027-01-08', open);

  sec('4 · the reading roles');
  c.at(2027, 1, 5);
  for (const role of ['hr', 'director']) {
    p = pg(c, who(role)); await p.go(); h = p.body();
    ok(role + ' opens on Everyone: a panel per rep, "Not planned yet" for the one with nothing', count(h, /class="ct-panel"/g) === 2 && /Ana Reyes<\/b><span class="ct-pn"><strong>0<\/strong> of \d+ updated/.test(h) && /Ben Cruz<\/b><span class="ct-pn none">Not planned yet/.test(h), h.slice(0, 500));
    p.run('ctRep("Ana Reyes")'); h = p.body();
    ok('  a rep\'s list, with nothing on it that writes', /<span>Ana Reyes<\/span>/.test(h) && !/data-up |data-more|data-undo|data-fill|data-addsug/.test(h) && p.els.ctAdd.hidden === true);
    ok(role === 'hr' ? '  HR sees no amount' : '  the director sees the amount', /₱/.test(h + (p.run('ctView("week")'), p.body()) + JSON.stringify(p.run('CTD.rows'))) === (role !== 'hr'));
  }
  c.at(2027, 1, 8); p = pg(c, who('management')); await p.go(); p.run('CTD.long = true; ctRender()'); h = p.body();
  ok('Waiting 3 days or more lists the clients that nobody updated, by rep', /Waiting 3 days or more <span>\d+/.test(h) && /<h3>Ana Reyes <span>/.test(h) && /Moved from Mon/.test(h), h.slice(0, 300));
  p = pg(c, who('director'), { search: '?user=Ana%20Reyes' }); await p.go();
  ok('?user= opens that rep', /<span>Ana Reyes<\/span>/.test(p.body()));

  sec('5 · before FlowAPI 213');
  p = pg(null, who('sales')); await p.go();
  ok('the page says what to paste, and stops asking', /needs FlowAPI 213/.test(p.els.ctNotice.innerHTML) && p.calls.length === 1, p.calls);
  p = pg(null, who('sales'), { js: ['js/clients-today-model.js', 'js/clients-today-card.js'], html: 'dashboard.html' }); await p.go();
  ok('the home\'s card stays hidden', p.els.clientsToday.style.display === 'none' && p.calls.length === 1);

  sec('6 · the card on the homes');
  const HOMES = { sales: 'dashboard.html', hr: 'hr-home.html', management: 'management-home.html' };   // A444, A449 — the director's home and admin's have it in their Team today table
  for (const role of ROLES.filter(r => HOMES[r])) {
    const k = world(); k.at(2027, 1, 4); call(k, 'checkClientDay', Object.assign({ fill: true }, actor(who('sales')))); k.at(2027, 1, 5);
    p = pg(k, who(role), { js: ['js/clients-today-model.js', 'js/clients-today-card.js'], html: HOMES[role] }); await p.go();
    const e = p.els.clientsToday; h = e.innerHTML;
    ok(HOMES[role] + ': shown, ' + (role === 'sales' ? 'the rep\'s count and first five waiting, each opening its Update' : 'one row per rep, opening their list'), e.style.display === '' && /<h2>Clients for today<\/h2>/.test(h) &&
       (role === 'sales' ? /0 of 20 updated, 10 moved from earlier/.test(h) && count(h, /clients-today\.html\?no=/g) === 5 && p.calls.join() === 'POST:getClientDay,POST:checkClientDay'
                         : count(h, /clients-today\.html\?user=/g) === 2 && /Not planned yet/.test(h) && p.calls.join() === 'POST:getClientDay'), [p.calls, h.slice(0, 400)]);
    if (role === 'sales') ok('  its copy of today is kept for the first paint and "Needs you", without the suggestions', Object.keys(p.ctx.__store).join() === 'hx_ctd1:sales1' && !/"suggestions"|"quotesBy"/.test(p.ctx.__store['hx_ctd1:sales1']));
  }

  sec('7 · the menus, the guard, the forward');
  const auth = read('js/auth.js'), nav = read('js/ledger-nav.js');
  ok('the guard admits the five roles', /const FLOW_CLIENTS_TODAY_ROLES = \['sales', 'hr', 'admin', 'management', 'director'\];/.test(auth));
  ok('both menus link it under the Calendar for the same five', count(auth, /href="clients-today\.html"|one\(\['clients-today', 'Clients for today'\]/g) === 5 && count(nav, /\['Calendar', 'cal', 'calendar\.html'\],[^\n]*\n\s*\['Clients for today', 'clip', 'clients-today\.html'\]/g) === 5, [count(auth, /href="clients-today\.html"/g), count(nav, /clients-today\.html/g)]);
  ok('the old guide\'s page only sends people on, and nothing links it', /js\/page-moved\.js" data-to="clients-today\.html"/.test(read('follow-up-guide.html')) && !/follow-up-guide\.html/.test(auth + nav));

  sec('8 · the daily report');
  const m = require('../../dashboard/js/sales-report-model.js');
  const rep = m.srFill({ v: 2, lines: [{ id: 'a', type: 'Call', loggedAt: '2027-01-05T02:00:00.000Z' }] });
  ok('lines the server kept are put in, in time order, once', m.srMergeKept(rep, [{ id: 'b', cd: 'CD-1', type: 'Message', company: 'X', loggedAt: '2027-01-05T01:00:00.000Z' }]) === 1 && rep.lines.map(l => l.id).join() === 'b,a' && m.srMergeKept(rep, [{ id: 'b', cd: 'CD-1' }]) === 0 && rep.lines.length === 2);
  ok('  an Undo there voids the page\'s copy too', m.srMergeKept(rep, [{ id: 'b', voidedAt: '2027-01-05T03:00:00.000Z', voidReason: 'Undone' }]) === 1 && rep.lines[0].voidReason === 'Undone');
  ok('  an older FlowAPI sends none: nothing changes', m.srMergeKept(rep, undefined) === 0);
  ok('a Message is a kind of line', m.srNewLine({ type: 'Message' }, 'Ana Reyes', '2027-01-05T01:00:00.000Z').type === 'Message');
  const sr = read('js/sales-report.js');
  ok('the 4:30 report saves first, so it counts what was added elsewhere', /Promise\.all\(\[_srSave\(\), late\]\)\.then\(\(\[r\]\) => \{[\s\S]{0,120}\|\| day !== SR_UI\.day\) return;[\s\S]{0,280}_srSave\(\{ submit: true, snapshot: snap \}\)/.test(sr));
  ok('my-daily-report.html?call= / ?client= still opens the call form, filled in', /function srOpenCallFor\(o\)/.test(sr) && /srOpenCallFor\(\{ quotationNo: qno, clientNo: cno \}\)/.test(read('js/my-daily-report.js')));

  sec('9 · the styles');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ''), css = strip(read('css/clients-today.css')), card = strip(read('css/clients-today-card.css'));
  const scoped = (s, re) => s.split('}').map(x => x.split('{').slice(-2)[0].trim()).filter(x => x && !/^@|^from|^to\b/.test(x)).every(sel => sel.split(',').every(x => re.test(x.trim())));
  ok('every page rule hangs off body.ctd, every card rule off #clientsToday', scoped(css, /^(html\[data-motion="off"\] )?body\.ctd|^body\.ct-dragging/) && scoped(card, /^#clientsToday/));
  ok('tokens only: no colour of their own', !/#[0-9a-f]{3,8}\b/i.test((css + card).replace(/#clientsToday/g, '')));
  ok('press feedback, reduced motion and transparency, more contrast, print, and a phone width of 640', /transform: scale\(\.97\)/.test(css) && ['prefers-reduced-motion: reduce', 'prefers-reduced-transparency: reduce', 'prefers-contrast: more', '@media print', 'max-width: 640px'].every(x => css.indexOf(x) >= 0));
  ok('a drag stops with Escape and never starts from a finger', /e\.key === 'Escape'\) ctDragCancel\(\)/.test(read('js/clients-today.js')) && /e\.pointerType === 'touch'/.test(read('js/clients-today.js')));
  ok('no filter is remembered between visits (A408): only the copy of today is stored', count(read('js/clients-today.js'), /localStorage\.setItem/g) === 1);

  console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' passed'));
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
