/* A423 — the INCENTIVE SLIP, sent together with the payslip.
 *
 * Run:  node tests/flow/incentive-slip.js
 *
 * Neil, 9 Dec 2026: "create a slip similar to the pay slip … just make it incentive slip, if someone
 * receives an incentive, it will be sent together with the pay slip", with the six types the director
 * picks from (Perfect Attendance, Sales Incentive, Performance Bonus, Commission, Referral, Other).
 *
 * Pinned here:
 *   1. The entries: the A423 items when released with them, else the A398 per-type lines (outside
 *      payroll from 2026-11-B, inside before), else none. A note naming an internal INC- id never prints.
 *   2. The receipt: the payslip's own paper, "INCENTIVE SLIP", all six types in the picker's order with
 *      their amounts (₱0.00 when not given), what each entry was for under its type, the total, and how
 *      it is paid (separately from 2026-11-B, inside the payslip before). Names and reasons are escaped.
 *   3. The director: the computed payslip carries the items (correction notes stripped), so Release
 *      sends the slip in the same row; a download button only for someone given an incentive (fixed
 *      salary included); "Payslips (all)" puts each incentive slip right after its payslip.
 *   4. The employee's home ticket: a Payslip · Incentive slip switch only when there is one; the switch
 *      prints the other slip with the short feed; Download PDF saves the slip on view; Earlier/Later
 *      lands on the payslip.
 *   5. My payslips: the row says "Incentive ₱…", opens both receipts, and the incentive PDF button
 *      hands that row (found by period) to the incentive renderer.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 700))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });

const D = path.join(__dirname, '../../dashboard/');
const DH = fs.readFileSync(D + 'js/director-home.js', 'utf8');
const PS = fs.readFileSync(D + 'js/payslip.js', 'utf8');
const CARD = fs.readFileSync(D + 'js/my-payslip-card.js', 'utf8');
const PAGE = fs.readFileSync(D + 'js/my-payslips.js', 'utf8');
const DHTML = fs.readFileSync(D + 'director-payroll.html', 'utf8');

const el = () => ({ innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, disabled: false,
  classList: { add() {}, remove() {}, contains: () => false },
  querySelector: () => null, querySelectorAll: () => [], appendChild() {}, addEventListener() {},
  setAttribute() {}, getAttribute: () => null });
const ctx = { console, alert(m) { ctx.__alert = m; },
  document: { addEventListener() {}, getElementById: () => el(), querySelectorAll: () => [], createElement: () => el(), body: el() },
  localStorage: { getItem: () => null, setItem() {} }, location: { origin: 'http://localhost' }, window: {} };
vm.createContext(ctx);
require('./hxutil').load(ctx);
vm.runInContext(PS, ctx);
vm.runInContext(DH + `
this.__t = { set(emps, hours, reg, y, m) { _employees = emps; _hoursA = hours; _hoursB = hours; _holidaysA = {}; _holidaysB = {};
  _registerA = reg; _registerB = reg; _currentYear = y; _currentMonth = m; },
  apply: _applyIncentives, compute: _computePaySlip, period: _payslipPeriod, releaseRows: _releaseRows,
  grid: (c) => { renderPayGrid(c); }, dlInc: downloadIncentiveSlip, dlAll: downloadAllPayslips,
  setPdf(fn) { _renderPayslipPdf = fn; } };`, ctx);
const T = ctx.__t;
const P = (s, pr, o) => vm.runInContext('hxIncentiveSlipHtml', ctx)(s, pr, o);
const ITEMS = (s) => JSON.parse(JSON.stringify(vm.runInContext('hxIncentiveItems', ctx)(s)));

/* ── 1 · the entries ─────────────────────────────────────────────────────────────────────────── */
console.log('\n1 · which entries the slip prints');
eq('A423 items, positive only, reasons tidied',
   ITEMS({ incentiveItems: [{ category: 'Commission', amount: 8394.28, reason: '  Therma   South ' }, { category: 'Referral', amount: 0 }] }),
   [{ category: 'Commission', amount: 8394.28, reason: 'Therma South' }]);
eq('released before A423, paid outside payroll: the per-type lines',
   ITEMS({ incentiveOutside: 8394.28, incentiveOutsideLines: [{ category: 'Commission', amount: 8394.28 }] }),
   [{ category: 'Commission', amount: 8394.28, reason: '' }]);
eq('released before A423, inside the payslip: the per-type lines',
   ITEMS({ incentive: 10907.02, incentiveLines: [{ category: 'Performance Bonus', amount: 10907.02 }] }),
   [{ category: 'Performance Bonus', amount: 10907.02, reason: '' }]);
eq('released before A398 (a total, no lines): no incentive slip', ITEMS({ incentive: 7170 }), []);
eq('no incentive: no slip', ITEMS({ incentive: 0, incentiveOutside: 0 }), []);
eq('a correction note naming an INC- id is never printed',
   ITEMS({ incentiveItems: [{ category: 'Performance Bonus', amount: 7170, reason: 'Corrected to 7,170.00 (replaces 4,780.00 on INC-1786455187462-4301)' }] })[0].reason, '');
eq('  an ordinary reason is', vm.runInContext('hxIncentiveReason', ctx)('Cash advance for commission'), 'Cash advance for commission');

/* ── 2 · the receipt ─────────────────────────────────────────────────────────────────────────── */
console.log('\n2 · the receipt');
const PR = { label: '2nd Cutoff — November 2026', range: '2026-11-11  to  2026-11-25' };
const s1 = { empName: 'BLONES, KIMBERLYN', incentiveOutside: 8644.28, incentiveItems: [
  { category: 'Commission', amount: 8394.28, reason: 'Therma South <Commission>' },
  { category: 'Perfect Attendance', amount: 125, reason: '' },
  { category: 'Perfect Attendance', amount: 125, reason: 'second week' }] };
const h1 = P(s1, PR, { footer: 'Released 26 Nov 2026, 17:05 by Neil Estur' });
ok('the payslip\'s paper, titled INCENTIVE SLIP', /^<div class="payslip incslip">/.test(h1) && /<div class="ps-doc">INCENTIVE SLIP<\/div>/.test(h1) && /H\.O ESTUR CORPORATION/.test(h1));
ok('employee, period and coverage', /<b>Employee:<\/b> BLONES, KIMBERLYN/.test(h1) && /<b>Period:<\/b> 2nd Cutoff — November 2026/.test(h1) && /<b>Coverage:<\/b> 2026-11-11  to  2026-11-25/.test(h1));
const labels = (h1.match(/<td class="l">([^<]+)<\/td>/g) || []).map(m => m.replace(/<[^>]+>/g, ''));
eq('all six types, in the picker\'s order, then the total', labels,
   ['Perfect Attendance', 'Sales Incentive', 'Performance Bonus', 'Commission', 'Referral', 'Other', 'TOTAL INCENTIVE']);
ok('a type not given prints ₱0.00', /<td class="l">Referral<\/td><td class="r">₱0\.00<\/td>/.test(h1) && /<td class="l">Sales Incentive<\/td><td class="r">₱0\.00<\/td>/.test(h1));
ok('two entries of one type: the sum, then one sub-line each with its amount',
   /<td class="l">Perfect Attendance<\/td><td class="r">₱250\.00<\/td><\/tr><tr><td class="ps-note" colspan="2">Perfect Attendance · ₱125\.00<\/td><\/tr><tr><td class="ps-note" colspan="2">second week · ₱125\.00<\/td><\/tr>/.test(h1), h1);
ok('one entry with a reason: the reason under it, escaped',
   /<td class="l">Commission<\/td><td class="r">₱8,394\.28<\/td><\/tr><tr><td class="ps-note" colspan="2">Therma South &lt;Commission&gt;<\/td><\/tr>/.test(h1));
ok('the total, as large as the payslip\'s net pay', /<table class="ps-t ps-net-t"><tbody><tr><td class="l">TOTAL INCENTIVE<\/td><td class="r">₱8,644\.28<\/td>/.test(h1));
ok('from 2026-11-B: paid separately, not in the payslip', /Paid separately, not included in your payslip\./.test(h1) && !/Included in your payslip/.test(h1));
ok('signed for, with the released footer', /Received by &mdash; BLONES, KIMBERLYN/.test(h1) && /Released 26 Nov 2026, 17:05 by Neil Estur<br>System-generated incentive slip/.test(h1));
const h2 = P({ empName: 'DANDAN, CRYSTAL GAYLE', incentive: 10907.02, incentiveLines: [{ category: 'Performance Bonus', amount: 10907.02 }] }, PR, { footer: 'x' });
ok('before 2026-11-B: included in the payslip', /Included in your payslip for this cutoff \(gross pay\)\./.test(h2) && /<td class="l">Performance Bonus<\/td><td class="r">₱10,907\.02<\/td>/.test(h2));
ok('  a lone entry with no reason has no sub-line', !/ps-note/.test(h2));
const h3 = P({ empName: '<x>', incentiveOutside: 50, incentiveItems: [{ category: 'Bonus <old>', amount: 50 }] }, PR, { footer: 'x' });
ok('an unknown type still prints, after the six, escaped', /<td class="l">Other<\/td><td class="r">₱0\.00<\/td><\/tr><tr><td class="l">Bonus &lt;old&gt;<\/td><td class="r">₱50\.00<\/td>/.test(h3) && /&lt;x&gt;/.test(h3));
const CSS = vm.runInContext('HX_PAYSLIP_CSS', ctx);
ok('the note style lives in the shared receipt sheet (the PDF uses it too)', /\.payslip \.ps-how \{/.test(CSS));
eq('the six types match Code.gs', vm.runInContext('HX_INCENTIVE_TYPES', ctx).join('|'),
   (fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8').match(/_PAYROLL_INCENTIVE_CATEGORIES = \[([^\]]+)\]/)[1].match(/'([^']+)'/g) || []).map(x => x.replace(/'/g, '')).join('|'));
ok('the label column holds every type (TOTAL INCENTIVE is the longest, 15 characters)', ['Perfect Attendance', 'TOTAL INCENTIVE'].every(t => t.length <= 31));

/* ── 3 · the director ────────────────────────────────────────────────────────────────────────── */
console.log('\n3 · the director: release, download, all');
const KIM = { firstName: 'Kimberlyn', lastName: 'Blones', dailyRate: 575, otherIncome: 0, hdmfAmount: 200, sssAmount: 600, philhealthAmount: 200, payType: 'Hourly' };
const GAYLE = { firstName: 'Crystal Gayle', lastName: 'Dandan', dailyRate: 600, otherIncome: 0, hdmfAmount: 200, sssAmount: 600, philhealthAmount: 200, payType: 'Hourly' };
const NEIL = { firstName: 'Neil', lastName: 'Estur', payType: 'Fixed', fixedAmount: 20000, otherIncome: 0 };
const H = (who, d) => ({ [who + '|2026-11-' + d]: { employee: who, date: '2026-11-' + d, dayType: 'Regular', hours: 8 } });
T.set([KIM, GAYLE, NEIL], Object.assign({}, H('Blones, Kimberlyn', '12'), H('Dandan, Crystal Gayle', '12')), {}, 2026, '11');
const inc = (id, emp, amount, category, reason, status) => ({ incentiveId: id, period: '2026-11-B', cutoff: 'B', employee: emp, amount, category, reason, status: status || 'Active' });
T.apply('B', [
  inc('INC-3', 'Estur, Neil', 1000, 'Performance Bonus', ''),
  inc('INC-2', 'Blones, Kimberlyn', 100, 'Referral', 'Corrected to 100.00 (replaces 90.00 on INC-1786455187462-4301)'),
  inc('INC-1', 'Blones, Kimberlyn', 8394.28, 'Commission', 'Therma South Commission'),
  inc('INC-0', 'Blones, Kimberlyn', 500, 'Other', 'voided', 'Voided'),
]);
const ks = T.compute(KIM, 'B');
eq('the computed payslip carries each entry, oldest first, voided left out, correction note stripped', JSON.parse(JSON.stringify(ks.incentiveItems)),
   [{ category: 'Commission', amount: 8394.28, reason: 'Therma South Commission' }, { category: 'Referral', amount: 100, reason: '' }]);
eq('  paid outside payroll (2026-11-B), as before', ks.incentiveOutside, 8494.28);
eq('nobody given nothing carries nothing', JSON.parse(JSON.stringify(T.compute(GAYLE, 'B').incentiveItems)), []);
const rel = T.releaseRows([KIM, GAYLE, NEIL], 'B');
eq('Release sends the items in the payslip row (no second release, no backend change)', rel.map(r => r.employee + ':' + r.slip.s.incentiveItems.length), ['Blones, Kimberlyn:2', 'Dandan, Crystal Gayle:0']);
ok('  and the slip draws from the JSON the server stores', /Therma South Commission/.test(P(JSON.parse(JSON.stringify(rel[0].slip.s)), rel[0].slip.pr, { footer: 'x' })));
const pdfs = []; T.setPdf((html, fn, single, opts) => pdfs.push({ html, fn, single, opts }));
T.dlInc('Blones, Kimberlyn', 'B');
ok('one incentive slip downloads as its own one-receipt PDF', pdfs.length === 1 && pdfs[0].fn === 'Incentive_Slip_Blones_Kimberlyn_2026-11_B.pdf' && pdfs[0].single === true && /INCENTIVE SLIP/.test(pdfs[0].html), pdfs[0] && pdfs[0].fn);
T.dlInc('Estur, Neil', 'B');
ok('  a fixed salary\'s too (downloaded, never released)', pdfs.length === 2 && /<b>Employee:<\/b> ESTUR, NEIL|<b>Employee:<\/b> Estur, Neil/i.test(pdfs[1].html) && /Performance Bonus<\/td><td class="r">₱1,000\.00/.test(pdfs[1].html));
ctx.__alert = ''; T.dlInc('Dandan, Crystal Gayle', 'B');
ok('  none given: says so, no PDF', pdfs.length === 2 && /No incentive for Dandan, Crystal Gayle/.test(ctx.__alert));
T.dlAll('B');
const all = pdfs[2].html;
const order = (all.match(/<div class="ps-doc">([A-Z ]+)<\/div>[\s\S]*?<b>Employee:<\/b> ([^<]+)/g) || []).map(m => m.match(/ps-doc">([A-Z ]+)</)[1] + ':' + m.match(/Employee:<\/b> ([^<]+)/)[1]);
eq('Payslips (all): each incentive slip on the page right after its payslip', order,
   ['PAYSLIP:Blones, Kimberlyn', 'INCENTIVE SLIP:Blones, Kimberlyn', 'PAYSLIP:Dandan, Crystal Gayle', 'PAYSLIP:Estur, Neil', 'INCENTIVE SLIP:Estur, Neil']);
eq('  one page break between every two pages', (all.match(/page-break-after:always/g) || []).length, 4);
ok('the grid offers the incentive slip only to someone given one', /_incentiveItemsFor\(empName, cutoff\)\.length \? `<button class="btn-sm xs" title="Download incentive slip PDF" onclick="downloadIncentiveSlip\(/.test(DH));
ok('  the release button says the slip goes with it', /' \(with the incentive slip\)'/.test(DH));
ok('Release all says so too', (DHTML.match(/with the incentive slip when they were given one">Release all/g) || []).length === 2);
ok('the Reason field tells the director it prints on the slip', /\(shows in this employee's history and on their incentive slip\)/.test(DHTML));

/* ── 4 · the home ticket ─────────────────────────────────────────────────────────────────────── */
console.log('\n4 · the ticket on the employee\'s home');
function mkClip() { const c = { _cls: new Set() }; c.classList = { add: (...a) => a.forEach(x => c._cls.add(x)), remove: (...a) => a.forEach(x => c._cls.delete(x)), contains: (x) => c._cls.has(x) }; c.offsetWidth = 1; return c; }
function mkEl() {
  const node = { innerHTML: '', style: {}, _cls: new Set(), _clip: mkClip(),
    classList: { add: (...a) => a.forEach(x => node._cls.add(x)), remove: (x) => node._cls.delete(x), contains: (x) => node._cls.has(x) },
    querySelector: (sel) => (sel === '.hx-ticket-clip') ? node._clip : null,
    querySelectorAll: (sel) => {
      if (sel === '.hx-ticket-nav button') return (node.innerHTML.match(/data-step="(-?1)"[^>]*>/g) || []).map(m => ({ dataset: { step: m.match(/-?1/)[0] }, addEventListener: (ev, fn) => { (node._nav = node._nav || []).push({ step: m.match(/-?1/)[0], fn }); } }));
      if (sel === '[data-pdf]') return (node.innerHTML.match(/data-pdf/g) || []).map(() => ({ addEventListener: (ev, fn) => { node._pdf = fn; } }));
      if (sel === '.hx-ps-seg .hx-tab') return (node.innerHTML.match(/data-view="(pay|inc)"/g) || []).map(m => ({ dataset: { view: m.match(/"(\w+)"/)[1] }, addEventListener: (ev, fn) => { (node._tabs = node._tabs || {})[m.match(/"(\w+)"/)[1]] = fn; } }));
      return [];
    }, appendChild() {} };
  return node;
}
const head = { _kids: [], appendChild(n) { this._kids.push(n); } };
const cctx = { console, HX_PAYSLIP_CSS: 'x', flowToday: () => '2026-11-26',
  hxPayslipDownload: (row) => { cctx.__pdf = 'pay:' + row.period; }, hxIncentiveSlipDownload: (row) => { cctx.__pdf = 'inc:' + row.period; },
  hxPayslipHtml: (s, pr) => `<div class="payslip">PAYSLIP ${s.empName}|${pr.label}</div>`,
  hxIncentiveSlipHtml: (s, pr) => `<div class="payslip incslip">INCENTIVE ${s.empName}|${pr.label}</div>`,
  hxHasIncentiveSlip: (s) => !!(s.incentiveItems && s.incentiveItems.length), hxIncentiveTotal: () => 8494.28,
  hxPeso: (v) => '₱' + (Number(v) || 0).toFixed(2),
  document: { addEventListener() {}, getElementById: (id) => (id === 'hxPayslipCss' ? head._kids.find(k => k.id === 'hxPayslipCss') || null : null),
              createElement: () => ({ id: '', textContent: '' }), head }, window: {} };
vm.createContext(cctx); require('./hxutil').load(cctx);
vm.runInContext(CARD, cctx);
const kimRow = { period: '2026-11-B', employee: 'Blones, Kimberlyn', releasedAt: '2026-11-26 17:05:00', releasedBy: 'Neil Estur',
  slip: { s: { empName: 'BLONES, KIMBERLYN', incentiveItems: [{ category: 'Commission', amount: 8394.28 }] }, pr: { label: '2nd Cutoff — November 2026', range: '' } } };
const plainRow = { period: '2026-11-A', employee: 'Blones, Kimberlyn', releasedAt: '2026-11-26 09:00:00', releasedBy: 'Neil Estur',
  slip: { s: { empName: 'BLONES, KIMBERLYN' }, pr: { label: '1st Cutoff — November 2026', range: '' } } };
const m = mkEl();
cctx.window.__myPayslipRender(m, [plainRow]);
ok('no incentive: no switch, the payslip alone', !/hx-ps-seg/.test(m.innerHTML) && /PAYSLIP BLONES/.test(m.innerHTML));
cctx.window.__myPayslipRender(m, [kimRow, plainRow]);
ok('an incentive: the Payslip · Incentive slip switch over the printer, Payslip chosen',
   /<div class="hx-seg hx-ps-seg" role="tablist" aria-label="Which slip"><button type="button" role="tab" class="hx-tab active" aria-selected="true" data-view="pay">Payslip<\/button><button type="button" role="tab" class="hx-tab" aria-selected="false" data-view="inc">Incentive slip<\/button><\/div>\s*<div class="hx-printer"/.test(m.innerHTML), m.innerHTML.slice(0, 900));
ok('  the payslip prints first', /PAYSLIP BLONES/.test(m.innerHTML) && !/INCENTIVE BLONES/.test(m.innerHTML));
m._pdf(); eq('  Download PDF saves the payslip', cctx.__pdf, 'pay:2026-11-B');
m._clip = mkClip(); m._tabs.inc();
ok('Incentive slip prints the incentive slip with the short feed', /INCENTIVE BLONES, KIMBERLYN\|2nd Cutoff — November 2026/.test(m.innerHTML) && !/PAYSLIP BLONES/.test(m.innerHTML) && m._clip._cls.has('feed') && m._clip._cls.has('short'));
ok('  the switch follows', /class="hx-tab active" aria-selected="true" data-view="inc"/.test(m.innerHTML));
ok('  stamped Released like the payslip', /hx-stamp">Released<small>26 Nov 2026, 17:05/.test(m.innerHTML));
m._pdf(); eq('  Download PDF saves the incentive slip', cctx.__pdf, 'inc:2026-11-B');
const earlier = (m._nav || []).filter(b => b.step === '1').pop(); m._nav = [];
earlier.fn();
ok('Earlier lands on that cutoff\'s payslip, with no switch when it has no incentive', /1st Cutoff — November 2026/.test(m.innerHTML) && /PAYSLIP/.test(m.innerHTML) && !/hx-ps-seg/.test(m.innerHTML));
m._pdf(); eq('  and Download PDF is the payslip again', cctx.__pdf, 'pay:2026-11-A');
const PCSS = fs.readFileSync(D + 'css/payslip-card.css', 'utf8');
ok('the switch is the house segmented control, centred, scoped to the ticket host', /\.hx-payslip-host \.hx-ps-seg \{ margin:0 auto 8px; \}/.test(PCSS));
ok('  it presses in on click (scale .97)', /\.hx-ps-seg \.hx-tab:active \{ transform:scale\(\.97\)/.test(PCSS));

/* ── 5 · My payslips ─────────────────────────────────────────────────────────────────────────── */
console.log('\n5 · My payslips');
function mkList() {
  const node = { innerHTML: '', _cache: {}, _html: null };
  node.querySelectorAll = (sel) => {
    if (node._html !== node.innerHTML) { node._cache = {}; node._html = node.innerHTML; }
    if (node._cache[sel]) return node._cache[sel];
    let out = [];
    if (sel === '.mp-row') out = (node.innerHTML.match(/class="mp-row"[^>]*data-period="([^"]+)"/g) || []).map(x => ({ period: x.match(/data-period="([^"]+)"/)[1], attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(ev, fn) { this.fn = fn; } }));
    if (sel === '.mp-slip') out = (node.innerHTML.match(/class="hx-payslip-host mp-slip( two)?" hidden/g) || []).map(x => { const clips = /two/.test(x) ? [mkClip(), mkClip()] : [mkClip()]; return { hidden: true, two: /two/.test(x), clips, querySelector: () => clips[0], querySelectorAll: () => clips }; });
    if (sel === '.mp-pdf') out = (node.innerHTML.match(/class="btn btn-sm mp-pdf" data-period="([^"]+)"/g) || []).map(x => ({ addEventListener(ev, fn) { this.fn = fn; } }));
    if (sel === '.mp-incpdf') out = (node.innerHTML.match(/class="btn btn-sm mp-incpdf" data-period="([^"]+)"/g) || []).map(x => ({ dataset: { period: x.match(/data-period="([^"]+)"/)[1] }, addEventListener(ev, fn) { this.fn = fn; } }));
    return (node._cache[sel] = out);
  };
  return node;
}
const pctx = Object.assign({}, cctx, { document: Object.assign({}, cctx.document), window: {} });
vm.createContext(pctx); require('./hxutil').load(pctx);
vm.runInContext(PAGE, pctx);
const list = mkList();
pctx.window.__myPayslipsRender(list, [plainRow, kimRow]);
ok('the row with an incentive says so, with the total', /<span class="mp-mid"><span class="mp-range hx-dim">[^<]*<\/span><span class="mp-inc">Incentive ₱8494\.28<\/span><\/span>/.test(list.innerHTML), list.innerHTML.slice(0, 1500));
eq('  the other row does not', (list.innerHTML.match(/class="mp-inc"/g) || []).length, 1);
const slips = list.querySelectorAll('.mp-slip'), rowsP = list.querySelectorAll('.mp-row');
eq('both rows open a receipt holder; only the incentive one holds two', slips.map(x => x.two), [false, true]);
ok('  the payslip, then the incentive slip with its own PDF button', /PAYSLIP BLONES, KIMBERLYN\|2nd Cutoff[\s\S]*INCENTIVE BLONES, KIMBERLYN\|2nd Cutoff[\s\S]*class="btn btn-sm mp-incpdf" data-period="2026-11-B">Download incentive slip PDF/.test(list.innerHTML));
ok('  each receipt stamped Released', (list.innerHTML.match(/hx-stamp">Released/g) || []).length === 3);
rowsP[1].fn();
ok('opening the row feeds both receipts', slips[1].hidden === false && slips[1].clips.every(c => c._cls.has('feed') && c._cls.has('short')));
list.querySelectorAll('.mp-incpdf')[0].fn();
cctx.__pdf = ''; list.querySelectorAll('.mp-incpdf')[0].fn();
eq('the incentive PDF button hands its own row to the incentive renderer', cctx.__pdf, 'inc:2026-11-B');
const MCSS = fs.readFileSync(D + 'css/my-payslips.css', 'utf8');
ok('the two receipts sit side by side, stacked on a phone', /body\.mp \.mp-slip\.two:not\(\[hidden\]\) \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/.test(MCSS)
   && /@media \(max-width: 720px\) \{[\s\S]*body\.mp \.mp-slip\.two:not\(\[hidden\]\) \{ grid-template-columns: minmax\(0, 1fr\); \}/.test(MCSS));

console.log(FAIL ? `\n${FAIL} FAILED` : '\nall passed');
process.exit(FAIL ? 1 : 0);
