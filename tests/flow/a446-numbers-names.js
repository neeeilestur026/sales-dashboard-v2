/* A446 — numbers the director can trust, and names left out of the lists.
 *
 * Run:  node tests/flow/a446-numbers-names.js
 *
 * Neil, 23 Dec 2026. Pinned here:
 *   1 · the names: the four he gave, before anything is saved; a saved list replaces them (an empty one shows everybody);
 *       "Jay Ralph" also hides "Jay Ralph Jepollo", "User" hides only "User"; the last list read stands when a read fails;
 *       saving goes through setFlowSettings and nothing else; every staff and rep list uses the one helper
 *   2 · "Names not shown" on Daily reports: the director and management only; closed at first; add, bring back, Undo; a
 *       refused save says why and changes nothing
 *   3 · Team performance: an old report or a submitted new one counts, a saved draft does not; Monday to Friday; nobody is
 *       late for a report their role does not have
 *   4 · Payment register: the problems first, what agrees last. Balance sheet: a note while the opening balances are
 *       missing. Month check: the checks that found nothing are one line. Quotations: the dates of the totals in words.
 *       No "Trial" wording left on the Client Book and the daily reports; the time-in trial keeps its own
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 400))); } };
const eq = (l, a, b) => ok(l + ' = ' + JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sec = (t) => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '..', '..', 'dashboard'), read = (f) => fs.readFileSync(path.join(D, f), 'utf8');
const API = read('js/flow-api.js'), BLOCK = API.slice(API.indexOf('const FLOW_HIDDEN_DEFAULT'), API.indexOf('/* A424 — a version read that failed'));

function names(o) {
  o = o || {};
  const store = Object.assign({}, o.store), posts = [];
  const c = { console, localStorage: { getItem: k => (k in store ? store[k] : null), setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; } },
    fetchFlow: async () => { if (o.down) throw new Error('down'); return { success: true, data: o.data || {} }; },
    postFlow: async (a, p) => { posts.push([a, p]); return o.refuse ? { success: false, message: o.refuse } : { success: true }; } };
  vm.createContext(c); vm.runInContext(BLOCK, c);
  return { c, store, posts, run: s => vm.runInContext(s, c) };
}
const J = (x) => JSON.parse(JSON.stringify(x));

(async () => {
sec('1 · the names');
{
  const a = names();
  eq('the four Neil gave, before anything is saved', J(a.run('flowHiddenNames()')), ['test', 'User', 'Rojan Leo Francisco', 'Jay Ralph']);
  eq('who that hides', ['test', 'TEST ', 'User', 'user', 'Rojan Leo Francisco', 'ROJAN  LEO FRANCISCO JR', 'Jay Ralph Jepollo'].map(n => a.run('flowIsHidden(' + JSON.stringify(n) + ')')), [true, true, true, true, true, true, true]);
  eq('  and not: a longer single word, part of a name, another Jay, nobody', ['Tester', 'User Two', 'Ralph', 'Jay Ralphson', 'Kimberlyn Blones', '', null].map(n => a.run('flowIsHidden(' + JSON.stringify(n) + ')')), [false, false, false, false, false, false, false]);
  eq('a list without them: names, logins, or rows with a name of their own', J(a.run(`[flowShown(['Ana', 'User']), flowShown([{ fullName: 'Jay Ralph' }, { name: 'Ben' }, { username: 'test' }]).map(u => u.name), flowShown([{ user: 'User' }, { user: 'Ana' }], r => r.user).length, flowShown(null)]`)), [['Ana'], ['Ben'], 1, []]);
  await a.run('flowHiddenLoad()');
  eq('nothing saved on live: the four still stand', J(a.run('flowHiddenNames()')).length, 4);
  const b = names({ data: { hiddenPeople: '["Ana Reyes"]' } });
  await b.run('flowHiddenLoad()');
  eq('a saved list replaces them', [b.run('flowIsHidden("Ana Reyes")'), b.run('flowIsHidden("User")'), b.store.flow_hidden_people], [true, false, '["Ana Reyes"]']);
  const e = names({ data: { hiddenPeople: '[]' } });
  await e.run('flowHiddenLoad()');
  eq('  an empty one shows everybody', [J(e.run('flowHiddenNames()')), e.run('flowIsHidden("test")')], [[], false]);
  const d = names({ down: true, store: { flow_hidden_people: '["Ben Cruz"]' } });
  await d.run('flowHiddenLoad()');
  eq('a failed read keeps the last list this computer read', J(d.run('flowHiddenNames()')), ['Ben Cruz']);
  const w = names({ data: { hiddenPeople: 'not a list' } });
  await w.run('flowHiddenLoad()');
  eq('  a value that is not a list is ignored', J(w.run('flowHiddenNames()')).length, 4);
  await a.run('flowHiddenSave(["User", " user ", "", "Ana Reyes"])');
  eq('saving writes one setting, each name once', a.posts, [['setFlowSettings', { settings: JSON.stringify({ hiddenPeople: '["User","Ana Reyes"]' }) }]]);
  const uses = { 'js/team-daily-reports.js': 1, 'js/team-daily-reports-card.js': 1, 'js/all-daily-reports.js': 1, 'js/team-performance.js': 3, 'js/quotation-board.js': 1, 'js/client-hub.js': 1, 'js/client-book.js': 2, 'js/clients-today.js': 1,
    'js/calendar.js': 1, 'js/client-visits.js': 1, 'js/bulletin-page.js': 1, 'js/sales-plan.js': 2, 'js/sales-report.js': 1, 'js/flow-pricing-request.js': 1, 'js/flow-quote-configurator.js': 1, 'js/shutdown-sheets.js': 1,
    'js/leadgen-home.js': 1, 'js/itinerary-week-panel.js': 1, 'js/management-itinerary.js': 1, 'js/management-flow.js': 1 };
  ok('every staff and rep list goes through the one helper', Object.keys(uses).every(f => (read(f).match(/flowShown\(/g) || []).length >= uses[f]), Object.keys(uses).filter(f => (read(f).match(/flowShown\(/g) || []).length < uses[f]));
  ok('  Home and Quotation status ask it by name', /hide: typeof flowHiddenNames === 'function' \? flowIsHidden : null/.test(read('js/director-day.js')) && /!flowIsHidden\(r\.name\)/.test(read('js/quotation-status.js')));
  ok('  payroll does not (a person is still paid what they are owed)', !/flowShown|flowIsHidden/.test(read('js/director-home.js') + read('js/thirteenth-month.js') + read('js/hr-dtr.js')));
  const pages = fs.readdirSync(D).filter(f => /\.html$/.test(f)).filter(f => Object.keys(uses).some(j => read(f).indexOf('src="' + j + '"') >= 0));
  ok('  and every page with one of them loads flow-api.js', pages.length > 15 && pages.every(f => read(f).indexOf('src="js/flow-api.js"') >= 0), pages.filter(f => read(f).indexOf('src="js/flow-api.js"') < 0));
}

sec('2 · Names not shown');
{
  const page = (role, o) => {
    const n = names(o), el = { hidden: true, innerHTML: '', on: {}, addEventListener(t, f) { this.on[t] = f; }, querySelector: () => ({ focus() {} }) }, said = [];
    Object.assign(n.c, { document: { getElementById: id => (id === 'hiddenPeople' ? el : null) }, getSession: () => ({ role }), hxSnackbar: (t, x) => said.push([t, x]), hxToast: (t, x) => said.push([t, x]) });
    vm.runInContext(read('js/hidden-people.js'), n.c);
    const drawn = [];
    n.c.__on = () => drawn.push(1);
    n.run(`hpMount({ logins: [{ fullName: 'Ana Reyes', role: 'sales' }, { fullName: 'User' }, { fullName: 'Ben Cruz' }], onChange: __on })`);
    const btn = (attr, v) => ({ target: { closest: () => ({ hasAttribute: a => a === attr, getAttribute: () => v }) } });
    return Object.assign(n, { el, said, drawn, click: async (attr, v) => { el.on.click(btn(attr, v)); await new Promise(r => setTimeout(r, 5)); }, pick: async v => { el.on.change({ target: { id: 'hpAdd', value: v } }); await new Promise(r => setTimeout(r, 5)); } });
  };
  ok('HR reads the daily reports too, but cannot change the list', page('hr').el.hidden === true && page('hr').el.innerHTML === '');
  const p = page('director');
  ok('one closed line with the count', p.el.hidden === false && /aria-expanded="false"[^>]*><span>Names not shown<\/span><span class="hp-n">4<\/span>/.test(p.el.innerHTML) && /id="hpBody" hidden/.test(p.el.innerHTML));
  await p.click('data-hp-toggle');
  ok('  opens to the names, each with Show again, and a list of who can be added', /aria-expanded="true"/.test(p.el.innerHTML) && (p.el.innerHTML.match(/data-hp-back=/g) || []).length === 4 && /<option>Ana Reyes<\/option><option>Ben Cruz<\/option><\/select>/.test(p.el.innerHTML));
  await p.pick('Ana Reyes');
  eq('adding a name saves the whole list and redraws the page', [JSON.parse(JSON.parse(p.posts[0][1].settings).hiddenPeople), p.drawn.length, p.said[0][0]], [['test', 'User', 'Rojan Leo Francisco', 'Jay Ralph', 'Ana Reyes'], 1, 'Ana Reyes is off the lists.']);
  await p.said[0][1].onAction();
  eq('  Undo puts the list back as it was', J(p.run('flowHiddenNames()')), ['test', 'User', 'Rojan Leo Francisco', 'Jay Ralph']);
  await p.click('data-hp-back', 'Jay Ralph');
  eq('bringing one back', [J(p.run('flowHiddenNames()')), p.said[p.said.length - 1][0]], [['test', 'User', 'Rojan Leo Francisco'], 'Jay Ralph shows in the lists again.']);
  const q = page('management', { refuse: 'Not now.' });
  await q.pick('Ben Cruz');
  eq('a refused save says why and changes nothing', [q.said[0][0], q.said[0][1].tone, J(q.run('flowHiddenNames()')).length, q.drawn.length], ['Not now.', 'error', 4, 0]);
}

sec('3 · Team performance');
{
  const c = { console, document: { addEventListener() {}, getElementById: () => null }, window: {} };
  vm.createContext(c); require('./hxutil').load(c); vm.runInContext(read('js/team-performance.js'), c);
  c.__o = [{ user: 'Ana Reyes', date: '2026-12-14', highlights: 'x' }];
  c.__n = [{ user: 'Ana Reyes', date: '2026-12-14', submittedAt: '2026-12-14T08:35:00Z' }, { user: 'Ana Reyes', date: '2026-12-15', kind: 'sales', submittedAt: '2026-12-15T08:35:00Z', report: { pm: { blocker: 'no blocker' } } },
    { user: 'Ana Reyes', date: '2026-12-16', submittedAt: '' }, { user: 'Ana Reyes', date: '2026-12-19', submittedAt: '2026-12-19T01:00:00Z' }, { user: 'Neil', role: 'director', date: '2026-12-15', submittedAt: 'x' }];
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  c.__d = days;
  const r = J(vm.runInContext('tpReportDays(__o, __n)', c));
  eq('the old report or a submitted new one; a draft and the director\'s own do not count', Object.keys(r).map(k => [k, Object.keys(r[k])]), [['Ana Reyes', ['2026-12-14', '2026-12-15', '2026-12-19']]]);
  eq('  the old one keeps its notes; the new one says its time in Manila and its blocker', [r['Ana Reyes']['2026-12-14'].highlights, r['Ana Reyes']['2026-12-15'].submittedAt, r['Ana Reyes']['2026-12-15'].blockers], ['x', '2026-12-15 16:35', 'no blocker']);
  c.__r = r['Ana Reyes'];
  const due = (rec, today, role, min) => { c.__a = [rec, days, today, role, min === undefined ? 17 * 60 : min]; return J(vm.runInContext('tpDue(...__a)', c)); };
  eq('working days only: two of five by Sunday, two of three on Wednesday', [due(r['Ana Reyes'], '2026-12-20', 'sales'), due(r['Ana Reyes'], '2026-12-16', 'sales')], [{ done: 2, of: 5 }, { done: 2, of: 3 }]);
  eq('  today is due from 4:30 in the afternoon, or once it is sent', [due(r['Ana Reyes'], '2026-12-16', 'sales', 989), due(r['Ana Reyes'], '2026-12-15', 'sales', 600), due(r['Ana Reyes'], '2026-12-16', 'sales', 990)], [{ done: 2, of: 2 }, { done: 2, of: 2 }, { done: 2, of: 3 }]);
  eq('nobody is late for a report their role does not have', [due({}, '2026-12-20', 'hr'), due({}, '2026-12-20', 'management'), due({}, '2026-12-20', 'admin'), due({}, '2026-12-20', '')].map(x => x.of), [0, 0, 5, 5]);
  const S = read('js/team-performance.js');
  ok('this week and last week are read the same way', (S.match(/_tpReadReports\(/g) || []).length === 3 && /postFlow\('getProofReports', \{ kind: 'all', from, to \}\)/.test(S));
  ok('a new report opens on its own page, on its day', /team-daily-reports\.html\?person=\$\{encodeURIComponent\(r\.kind \+ '\|' \+ name\)\}&amp;day=/.test(S) && /get\('day'\)/.test(read('js/team-daily-reports.js')));
}

sec('4 · the finance pages and the wording');
{
  const els = {}, el = id => els[id] || (els[id] = { innerHTML: '', textContent: '', value: '', addEventListener() {} });
  const base = () => { const c = { console, document: { addEventListener() {}, getElementById: el }, window: {}, flowMoney: v => 'P' + Number(v || 0), flowNum: v => Number(v) || 0, flowEsc: v => String(v == null ? '' : v), flowDate: v => v, flowToday: () => '2026-12-23' }; vm.createContext(c); return c; };
  const R = base(); vm.runInContext(read('js/flow-payments.js'), R);
  const draw = (o) => { R.__d = Object.assign({ ledgerTotal: 0, reconciled: [{ apNo: 'A', cashOut: 1 }], apOnly: [], orphanJournal: [], noLedger: [], totals: {}, ledgerAgreesWithPayables: true }, o); vm.runInContext('pgData = __d; render()', R); return (els.container.innerHTML.match(/<h3>([^<]+)/g) || []).map(s => s.slice(4)); };
  eq('Payment register: the problems first, an empty check under them, what agrees last', draw({ apOnly: [{ apNo: 'B', cashOut: 2 }], noLedger: [{ prNo: 'C', amount: 3 }] }), ['Paid, but in no ledger at all', 'Paid, but no paid request explains it', 'Unmatched cash postings', 'Reconciled']);
  draw({ ledgerAgreesWithPayables: false }); ok('  the ledger and the payables disagreeing comes before everything', /^<div class="pg-ident bad"/.test(els.container.innerHTML.trim()));
  const B = base(); vm.runInContext(read('js/balance-sheet.js'), B);
  const bs = (o) => { B.__o = o; vm.runInContext("bsSession = { name: 'Ana' }; bsData = { opening: __o, cols: [], ars: [], aps: [], recs: [], invs: [], exps: [] }; renderBS()", B); return els.bsBody.innerHTML; };
  ok('Balance sheet: with no opening balances it says Cash is not the bank balance', /not entered/.test(bs({ cash: 0, inventory: 0 })) && /It is not your bank balance\./.test(bs({ cash: 0, inventory: 0 })));
  ok('  only the inventory missing: it says that, and nothing about the bank', /opening inventory is not entered/.test(bs({ cash: 5, inventory: 0 })) && !/bank balance/.test(bs({ cash: 5, inventory: 0 })));
  ok('  both entered: no note', !/role="note"/.test(bs({ cash: 5, inventory: 5 })));
  const M = base(); vm.runInContext(read('js/month-check.js'), M);
  M.__c = [{ key: 'overBilled', title: 'Billed above the order', why: 'w', items: [] }, { key: 'no2307', title: 'EWT without its 2307', why: 'w2', items: [{ ref: 'C-1', amount: 5 }] }];
  const ix = vm.runInContext("indexHtml(__c, 'Checks')", M);
  ok('Month check: what found something is listed; the rest is one line that opens to their names', /<li class="hit"><a href="#mc-no2307">/.test(ix) && !/href="#mc-overBilled"/.test(ix) && /<summary>1 check found nothing<\/summary>[\s\S]*id="mc-overBilled"><b>Billed above the order/.test(ix), ix);
  M.__c = [M.__c[0], Object.assign({}, M.__c[0], { key: 'x' })];
  ok('  nothing at all: it says so', /All 2 checks found nothing/.test(vm.runInContext("indexHtml(__c, 'Checks')", M)));
  const Q = read('js/flow-quotations.js');
  ok('All quotations: the totals say their dates in words', /These totals cover \$\{period\}/.test(Q) && /quotations dated \$\{qDayWord\(qDaysAgo\(90\)\)\} to today \(90 days\)/.test(Q) && /quotations of every date/.test(Q));
  const shown = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ .*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  ok('no "Trial" wording left on the Client Book and the daily reports', ['js/sales-report.js', 'js/team-report.js', 'director-client-book.html'].every(f => !/\b[Tt]rial\b/.test(shown(f).replace(/cb-trial|sr-trial/g, ''))), ['js/sales-report.js', 'js/team-report.js', 'director-client-book.html'].map(f => (shown(f).replace(/cb-trial|sr-trial/g, '').match(/.{20}\b[Tt]rial\b.{20}/) || [''])[0]));
  ok('  the time in and out keeps its own (a real trial until 11 Jan 2027)', /[Tt]rial/.test(read('js/attendance.js')));
}

console.log(FAIL ? '\nFAIL — ' + FAIL + ' of ' + N : '\nall ' + N + ' ok');
process.exit(FAIL ? 1 : 0);
})();
