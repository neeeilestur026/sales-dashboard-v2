/* A292 — the accounting home's CONTRACT: what the rebuilt accounting-home.html must keep, and what
 * it must never carry again.
 *
 * A432 (20 Dec 2026, review 4.2): the home is "Needs you" (count, amount, one button a line; the incentives and the
 * daily report are lines in it), four key numbers under it, and the one profit report with its month table folded.
 * The slab, the ten module cards, the revenue table and both shipment blocks are gone; nothing on it appears twice.
 *
 * Run:  node tests/flow/accounting-home-contract.js
 *
 * accounting-home.js reaches into the page by id (the greeting, the summary line, the recent list,
 * the monitoring list, the timeline dialog's five hosts) and calls acctOpenDocViewer by name from
 * the timeline it renders; accounting-profit.js renders the revenue table and the profit report
 * into six ids; the markup calls acctSmFilter, acctSmClose, acctSmToggleSection and
 * acctCloseDocViewer inline. Section 1 pins the shell, 2 every id with its tag and the hidden
 * ones, 3 what the redesign removed on purpose, 4 the sheet's scope and motion, 5 the page script
 * under a DOM with no observers (the KPI snapshot, the viewer, the collapse), 6 boots
 * accounting-home.js against the real markup and renders the list, and 7 the shared shipment
 * sheet's monitoring classes. */
const fs = require('fs');
const path = require('path');
const { page, D } = require('./pageload');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 300))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), got === want, { got, want });
const sec = (t) => console.log('\n== ' + t + ' ==');

const HTML = fs.readFileSync(D + 'accounting-home.html', 'utf8');
const CSS  = fs.readFileSync(D + 'css/accounting-home.css', 'utf8');
const SHIP = fs.readFileSync(D + 'css/shipments.css', 'utf8');
const JS   = fs.readFileSync(D + 'js/accounting-home.js', 'utf8');
const PJS  = fs.readFileSync(D + 'js/accounting-home-page.js', 'utf8');
const META = fs.readFileSync(D + 'js/stage-meta.js', 'utf8');

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2712}\u{2716}-\u{27BF}]/u;
const EMOJI_JS = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{269F}\u{26A1}-\u{2708}\u{270A}-\u{2712}\u{2714}\u{2716}-\u{27BF}]/u;   // ✓ ⚠ stay
const HEX = /#(?:[0-9a-fA-F]{3}){1,2}\b/;
const tagOf = (id) => { const m = HTML.match(new RegExp('<(\\w+)[^>]*\\sid="' + id + '"')); return m ? m[1].toLowerCase() : null; };
const tagAttrs = (id) => { const m = HTML.match(new RegExp('<\\w+[^>]*\\sid="' + id + '"[^>]*>')); return m ? m[0] : ''; };

/* ── 1 · the shell ────────────────────────────────────────────────────────────────────────────── */
sec('1 · the shell');
eq('head links, in order', (HTML.match(/<link rel="stylesheet" href="css\/([^"]+)"/g) || []).map(s => s.match(/css\/([^"]+)/)[1]).join(','),
   'styles.css,flow.css,pnl-report.css,shipments.css,payslip-card.css,new-daily-report-card.css,incentive-record-card.css,accounting-home.css,ledger.css,apple.css');
ok('the page carries NO <style> block', !/<style[\s>]/i.test(HTML));
ok('<body class="ac"> — the scope every rule hangs off; no flow-screen', /<body class="ac">/.test(HTML) && !/flow-screen/.test(HTML));
ok('js/theme.js is the first child of <body>', /<body class="ac">\s*<script src="js\/theme\.js"><\/script>/.test(HTML));
eq('script order', (HTML.match(/<script src="js\/([^"]+)"/g) || []).map(s => s.match(/js\/([^"]+)/)[1]).join(','),
   'theme.js,api.js,salary-deduction-card.js,payslip.js,my-payslip-card.js,new-daily-report-card.js,incentive-record-card.js,auth.js,ledger-nav.js,flow-api.js,stage-meta.js,accounting-home.js,so-cost-editor.js,so-note-editor.js,accounting-profit.js,accounting-home-page.js,collect-alert.js');   // A323: the live alert, last
eq('zero inline <script>', (HTML.match(/<script>/g) || []).length, 0);
ok('the deck: a sticky rail with the date and the nav (no slab since A432), then the column', /<aside class="hx-rail" id="rail">/.test(HTML) && !/hx-slab|id="spot"/.test(HTML) && /<nav class="hx-rail-nav"/.test(HTML) && /<div class="hx-col">/.test(HTML));
ok('the theme toggle is the shared class', /class="theme-toggle" id="themeToggle" aria-pressed="false"/.test(HTML));
ok('the mast: Reports, Shipments and the general ledger as plain buttons (A432: the removed blocks are a tap away)', /href="flow-accounting\.html" class="btn btn-primary">Reports</.test(HTML) && /href="flow-shipments\.html" class="btn">Shipments</.test(HTML) && /href="flow-ledger\.html" class="btn"/.test(HTML));

/* ── 2 · every id the scripts reach for, with the tag it expects ──────────────────────────────── */
sec('2 · the id contract');
const TAGS = {
  h1: ['greeting'],
  p: ['todayLabel'],
  b: ['hbDay', 'kAr', 'kAp', 'kPr', 'kCol'],
  span: ['hbMon', 'inboxCount', 'kArSub', 'kApSub', 'kPrSub', 'kColSub', 'acctDocViewerTitle'],
  div: ['flowActionCenter', 'incRecordCard', 'newDailyReport', 'pnlState', 'pnlTotals', 'pnlBody', 'acctDocViewerOverlay', 'acctDocViewerBody'],
  section: ['inbox', 'keyNums', 'myDeductionCard', 'myPayslipCard', 'profit'],
  button: ['themeToggle'],
  select: ['pnlYear'],
  a: ['acctDocViewerOpenBtn'],
  header: ['navbar'],
  aside: ['rail'],
};
Object.keys(TAGS).forEach(tag => TAGS[tag].forEach(id => eq('#' + id, tagOf(id), tag)));
const reached = (src) => Array.from(new Set((src.match(/getElementById\('([^']+)'\)/g) || []).map(s => s.match(/'([^']+)'/)[1])));
ok('accounting-home.js: the greeting exists; with no shipment block it reads no shipments (A432)', !!tagOf('greeting') && /if \(!document\.getElementById\('acctSmContainer'\)\) return;/.test(JS));
reached(PJS).forEach(id => ok('accounting-home-page.js reaches #' + id + ' and it exists', !!tagOf(id)));
['pnlBody', 'pnlState', 'pnlTotals', 'pnlYear'].forEach(id => ok('accounting-profit.js reaches #' + id + ' and it exists', !!tagOf(id)));
ok('gone, so nothing appears twice: the slab, the module cards, the revenue table, the recent and monitoring shipments', !/class="acard"|id="modules"|id="revenue"|id="recent"|id="shipments"|id="acctSmOverlay"|id="kpiGp"/.test(HTML));
ok('"Needs you" holds the incentives and the daily report as lines', /<section class="hx-glass" id="inbox">[\s\S]*?id="flowActionCenter"[\s\S]*?id="incRecordCard" data-line="1"[\s\S]*?id="newDailyReport" data-line="1"[\s\S]*?<\/section>/.test(HTML));
ok('the document viewer keeps its inline handlers', ['acctCloseDocViewer()', 'if(event.target===this)acctCloseDocViewer()'].every(h => HTML.includes(h)));
ok('the viewer, the personal cards and the two line hosts start hidden', ['acctDocViewerOverlay', 'myDeductionCard', 'myPayslipCard', 'incRecordCard', 'newDailyReport'].every(id => /style="display:none;"/.test(tagAttrs(id))));
ok('  the viewer carries the shared shell class', /class="sm-overlay sm-pdf"/.test(tagAttrs('acctDocViewerOverlay')));
ok('four key numbers under "Needs you", each a link to its list', /id="inbox">[\s\S]*?<\/section>\s*<!--[^>]*-->\s*<section class="ac-keys" id="keyNums"/.test(HTML) && ['flow-ar-aging', 'flow-ap-aging', 'flow-payment-requests', 'flow-collections'].every(h => new RegExp('<a class="ac-key" href="' + h + '\\.html">').test(HTML)));
ok('the profit report: totals in view, the month table folded, a link to all reports', /<details class="ac-more"><summary>By month and sales order<\/summary>\s*<div id="pnlBody">/.test(HTML) && /<a href="flow-accounting\.html">All reports<\/a>/.test(HTML));
ok('the rail links only to what is on the page', /<a href="#inbox">Needs you/.test(HTML) && /<a href="#keyNums">Key numbers<\/a>/.test(HTML) && /<a href="#profit">Profit<\/a>/.test(HTML) && !/href="#(modules|revenue|shipments)"/.test(HTML));

/* ── 3 · what the redesign removed on purpose ─────────────────────────────────────────────────── */
sec('3 · no regressions');
const STYLES = (HTML.match(/style="[^"]*"/g) || []);
ok('every inline style is display:none;', STYLES.length > 0 && STYLES.every(s => s === 'style="display:none;"'), STYLES.filter(s => s !== 'style="display:none;"'));
ok('no literal colour in the page', !HEX.test(HTML));
ok('no emoji in the page', !EMOJI.test(HTML));
ok('no "→" in the page', !/→/.test(HTML));
ok('the old kit is gone: hero, hband, kpi-row, acct-kpis, acct-2col, sect-head, app-grid-v2, sm-section', !/class="(hero|hband|acct-kpis|acct-2col|sect-head|app-grid-v2 stagger|sm-section|sm-section-hdr|ctitle)"/.test(HTML) && !/hero-pill|ptable/.test(HTML));
ok('accounting-home.js writes no hex colour', !/#[0-9a-fA-F]{6}\b/.test(JS));
ok('  the list, the recent rows and the badges are classed', /class="sm-row"/.test(JS) && /class="sm-mini"/.test(JS) && /class="po"/.test(JS) && /function _acctSmBadge\(status\) \{ return hxSmBadge\(status\); \}/.test(JS) && !/statusColor/.test(JS));
ok('  no chrome emoji left in accounting-home.js (✓ and ⚠ stay)', !EMOJI_JS.test(JS), (JS.match(EMOJI_JS) || [])[0]);
ok('stage-meta.js: the six phase icons are inline SVG', /const _SM_PHASE_ICONS = \(function/.test(META) && !EMOJI.test(META) && (META.match(/<svg width="14" height="14"/g) || []).length >= 1);
ok('accounting-home-page.js writes no hex colour and defines only the three named globals', !/#[0-9a-fA-F]{6}\b/.test(PJS) && ['acctOpenDocViewer', 'acctCloseDocViewer', 'acctSmToggleSection'].every(n => new RegExp('window\\.' + n + ' = function').test(PJS)) && (PJS.match(/window\.\w+\s*=/g) || []).length === 3);
ok('the page script reads the four lists the key numbers need (A432)', ["fetchFlow('getARAging')", "fetchFlow('getAPAging')", "fetchFlow('getPaymentRequests')", "fetchFlow('getCollections')"].every(c => PJS.includes(c)) && !/getInventory|getExpenses/.test(PJS));

/* ── 4 · the sheet ────────────────────────────────────────────────────────────────────────────── */
sec('4 · accounting-home.css');
{
  const stripped = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = []; let depth = 0, buf = '';
  for (const ch of stripped) {
    if (ch === '{') { const sel = buf.trim(); if (sel && !/^@/.test(sel) && !(depth > 0 && /^(from|to|\d+%)/.test(sel)) && !/^body\.ac/.test(sel)) bad.push(sel.slice(0, 60)); depth++; buf = ''; }
    else if (ch === '}') { depth--; buf = ''; } else if (ch === ';' && depth > 0) buf = ''; else buf += ch;
  }
  ok('every selector is scoped body.ac', bad.length === 0, bad.slice(0, 5));
  ok('no literal colour and no dark-era fallback', !HEX.test(stripped) && !/var\(--[\w-]+,\s*#/.test(stripped), stripped.match(HEX));
  ['acIn', 'acPop'].forEach(k => ok('@keyframes ' + k + ' exists', new RegExp('@keyframes ' + k + ' ').test(CSS)));
  const kf = (CSS.match(/@keyframes[^{]*\{[\s\S]*?\}\s*\}/g) || []).join('\n');
  ok('keyframes animate transform and opacity only', !/(^|[^-])(width|height|top|left|margin|padding|background|box-shadow)\s*:/.test(kf), kf);
  ok('no hover-lift', !/:hover[^{]*\{[^}]*translateY\(-/.test(CSS));
  ok('the load moment is gated by body.ac.ac-load', /body\.ac\.ac-load \.ac-key b \{ animation: acIn/.test(CSS));
  ok('a reduced-motion block', /prefers-reduced-motion: reduce[\s\S]*body\.ac \*[\s\S]*animation: none !important/.test(CSS));
  ok('the key numbers, the lines\' amount and button, the report fold and the viewer body are styled', /body\.ac \.ac-key \{/.test(CSS) && /body\.ac \.fa-rich \.fa-verb \{/.test(CSS) && /body\.ac \.fa-rich \.fa-amt \{/.test(CSS) && /body\.ac \.ac-more \{/.test(CSS) && /body\.ac \.ac-docbody \{/.test(CSS));
  ok('shipments.css carries the monitoring list classes the script emits', ['.sm-row', '.sm-row-po', '.sm-row-sub', '.sm-mini', '.sm-filter-btn', '.sm-mgmt-doc-thumb', '.sm-mgmt-doc-btn'].every(c => SHIP.includes(c + ' {')));
}

/* ── 5 · the page script degrades under a DOM with no observers ──────────────────────────────── */
sec('5 · accounting-home-page.js');
{
  const T = new Date().toISOString().slice(0, 10), M = T.slice(0, 7), past = '2026-01-05', far = '2099-12-31';
  const p = page([], 'accounting-home.html', { role: 'accounting', name: 'Neil Estur', username: 'neil' }, {
    data: { getARAging: [{ status: 'Open', outstanding: 1000, dueDate: past }, { status: 'Partially Paid', outstanding: 250, dueDate: far }, { status: 'Paid', outstanding: 0 }],
            getAPAging: [{ status: 'Open', amountPHP: 500, paidPHP: 100, dueDate: past }, { status: 'Open', amountPHP: 900, paidPHP: 0, dueDate: far }, { status: 'Paid', amountPHP: 70, paidPHP: 70, dueDate: past }],
            getPaymentRequests: [{ status: 'Pending Management', amount: 300, currency: 'PHP' }, { status: 'Approved', amount: 200, currency: 'PHP' }, { status: 'Paid', amount: 999 }, { status: 'Draft', amount: 5 }],
            getCollections: [{ date: M + '-02', amount: 1120, ewt: 10, netCash: 1110 }, { date: '2025-01-02', amount: 50, netCash: 50 }] }
  });
  p.run('flowNum = v => Number(v) || 0; flowMoney = (v) => "PHP " + v; flowDate = v => String(v || "").slice(0, 10); flowToday = () => "' + T + '"; flowActionsStrip = function (id, o) { __strip = id; __rich = !!(o && o.rich); };');
  let threw = null;
  try { p.run(PJS); } catch (e) { threw = e.message; }
  ok('the script registers without matchMedia / MutationObserver / IntersectionObserver', threw === null, threw);
  ok('  the date landed in the rail', /^\d{2}$/.test(p.els.hbDay.textContent) && /\w{3} \w+/.test(p.els.hbMon.textContent), [p.els.hbDay.textContent, p.els.hbMon.textContent]);
  ok('  the day line is the long date', /\w+day, \w+ \d{1,2}, \d{4}/.test(p.els.todayLabel.textContent), p.els.todayLabel.textContent);
  eq('  the three named globals exist', ['acctOpenDocViewer', 'acctCloseDocViewer', 'acctSmToggleSection'].map(n => p.run('typeof ' + n)).join(','), 'function,function,function');
  p.run("acctOpenDocViewer('Packing list', 'https://drive.google.com/file/d/ABC123/view')");
  ok('  the viewer shows a preview iframe for a Drive file', p.els.acctDocViewerOverlay.style.display === 'flex' && /class="ac-docframe" src="https:\/\/drive\.google\.com\/file\/d\/ABC123\/preview"/.test(p.els.acctDocViewerBody.innerHTML) && p.els.acctDocViewerOpenBtn.href === 'https://drive.google.com/file/d/ABC123/view', p.els.acctDocViewerBody.innerHTML);
  p.run("acctOpenDocViewer('Folder', 'https://drive.google.com/drive/folders/XYZ')");
  ok('  and a fallback link for a folder', /class="ac-docfallback"/.test(p.els.acctDocViewerBody.innerHTML));
  p.run('acctCloseDocViewer()');
  ok('  close hides it and empties the body', p.els.acctDocViewerOverlay.style.display === 'none' && p.els.acctDocViewerBody.innerHTML === '');
  (async () => {
    try { await p.boot(); await new Promise(r => setImmediate(r)); } catch (e) { threw = e.message; }
    ok('  its DOMContentLoaded body runs on the stub DOM', threw === null, threw);
    eq('  the strip is mounted on #flowActionCenter', p.run('typeof __strip === "string" ? __strip : null'), 'flowActionCenter');
    ok('  in the rich form: count, amount and one button a line', p.run('__rich') === true);
    eq('  receivables outstanding: every open one', p.els.kAr.textContent, 'PHP 1250');
    eq('    and how many, how many late', p.els.kArSub.textContent, '2 receivables, 1 past due');
    eq('  payables due this week: unpaid, due within 7 days or past due', p.els.kAp.textContent, 'PHP 400');
    eq('    and how many already late', p.els.kApSub.textContent, '1 payable, 1 already past due');
    eq('  payment requests waiting: submitted, not yet paid', p.els.kPr.textContent, 'PHP 500');
    eq('    and how many approved to pay', p.els.kPrSub.textContent, '2 requests, 1 approved to pay');
    eq('  cash collected this month, net of tax withheld', p.els.kCol.textContent, 'PHP 1110');
    eq('    how many', p.els.kColSub.textContent, '1 payment, net of tax withheld');
    await boot6();
  })();
}

/* ── 6 · boot accounting-home.js against the real markup ─────────────────────────────────────── */
async function boot6() {
  sec('6 · accounting-home.js on the new markup');
  const p = page(['js/stage-meta.js', 'js/accounting-home.js'], 'accounting-home.html', { role: 'accounting', name: 'Neil Estur', username: 'neil' });
  p.run(`requireAccounting = function(){ return __session; }; requireAcctOrAdmin = function(){ return __session; }; clearApiCache = function(){}; getGreeting = n => 'Hi ' + n;
         fetchFromAPI = async (q) => { if (q && q.action === 'getShipments') __shipRead = true; return { success: true, data: [] }; }; var __unused = async (q) => q && q.action === 'getShipments' ? { success: true, data: [
           { shipmentId: 'SH-1', poNo: 'PO-1', client: 'Holcim', principal: 'Enerpac', mode: 'SEA', eta: '2026-10-20', status: 'In Transit', documents: '{"po_issued":[{"name":"PO.pdf"}]}' },
           { shipmentId: 'SH-2', poNo: 'PO-2', client: 'Eagle', principal: 'Hilti', mode: 'AIR', eta: '2026-10-02', status: 'Arrived', documents: '{}' } ] } : { success: true, data: [] };`);
  let threw = null;
  try { await p.boot(); await new Promise(r => setImmediate(r)); } catch (e) { threw = e.stack; }
  ok('boot does not throw', threw === null, threw);
  ok('  the greeting is set', /Hi Neil Estur/.test(p.els.greeting.innerHTML), p.els.greeting.innerHTML);
  ok('  and no shipment read is made (the home links to the shipment page)', !p.run('typeof __shipRead !== "undefined" && __shipRead'));
  console.log('\n' + N + ' checks, ' + (FAIL ? FAIL + ' FAILURE(S)' : 'all ok'));
  process.exit(FAIL ? 1 : 0);
}
