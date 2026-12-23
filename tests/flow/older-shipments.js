/* A449 — OLDER SHIPMENTS (older-shipments.html, js/older-shipments.js): the Shipments tab of admin's old home, moved to a page
 * of its own as it was. The same table, edit window, payment, documents, timeline and history, on the same Code.gs actions.
 * This was the shipment half of admin-home-contract.js (A291).
 *
 * Run:  node tests/flow/older-shipments.js
 *
 * 1 the shell, 2 every id the script reaches with its tag, 3 the sheets, 4 the page run: admin only, the rows, 25 a page, the
 * status filter, a failed read that says so, the edit window's three tabs and its save. */
const fs = require('fs');
const path = require('path');
const { page, D } = require('./pageload');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 300))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = (t) => console.log('\n== ' + t + ' ==');

const HTML = fs.readFileSync(D + 'older-shipments.html', 'utf8');
const CSS  = fs.readFileSync(D + 'css/older-shipments.css', 'utf8');
const SHIP = fs.readFileSync(D + 'css/shipments.css', 'utf8');
const JS   = fs.readFileSync(D + 'js/older-shipments.js', 'utf8');

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const EMOJI_JS = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{269F}\u{26A1}-\u{2708}\u{270A}-\u{2712}\u{2714}\u{2716}-\u{27BF}]/u;   // ✓ ✎ ⚠ stay
const HEX = /#(?:[0-9a-fA-F]{3}){1,2}\b/;
const tagOf = (id) => { const m = HTML.match(new RegExp('<(\\w+)[^>]*\\sid="' + id + '"')); return m ? m[1].toLowerCase() : null; };
const tagAttrs = (id) => { const m = HTML.match(new RegExp('<\\w+[^>]*\\sid="' + id + '"[^>]*>')); return m ? m[0] : ''; };

sec('1 · the shell');
ok('no <style> block, no inline script, theme.js first in <body>', !/<style[\s>]/i.test(HTML) && !/<script>/.test(HTML) && /<body class="flow-screen os">\s*<script src="js\/theme\.js"><\/script>/.test(HTML));
eq('script order', (HTML.match(/<script src="js\/([^"]+)"/g) || []).map(s => s.match(/js\/([^"]+)/)[1]).join(','), 'theme.js,api.js,auth.js,hx-tabs.js,ledger-nav.js,flow-api.js,stage-meta.js,hx-list.js,older-shipments.js');
ok('it says what it is, and the way to the Shipments page', /<h1>Older shipments<\/h1>/.test(HTML) && /href="flow-shipments\.html">Open Shipments</.test(HTML));
{
  const FS = fs.readFileSync(D + 'flow-shipments.html', 'utf8'), FJ = fs.readFileSync(D + 'js/flow-shipments.js', 'utf8');
  ok('Shipments links it, for admin only', /id="shOlder" href="older-shipments\.html" hidden>Older shipments</.test(FS) && /shSession\.role === 'admin'\) \{ const o = document\.getElementById\('shOlder'\)/.test(FJ));
  ok('  and ?q= opens Shipments on one shipment (admin\'s Home links it)', /hxUrlFlag\('q'\)/.test(FJ));
}

sec('2 · the id contract');
const TAGS = {
  span: ['smTlSubtitle', 'smTlStatusBadge', 'smHistPageInfo'],
  div: ['olderShipments', 'smTableWrap', 'smEditOverlay', 'smEditSubtitle', 'smEditTabs', 'smEditTabDetails', 'smShipmentBlock', 'smSoPickerWrap', 'smSoCheckList', 'smSoChips',
        'smPaymentBlock', 'smEditMsg', 'smEditTabHistory', 'smHistoryFilters', 'smHistoryList', 'smHistoryPager', 'smPdfOverlay', 'smPdfTitle', 'smTlOverlay', 'smTlHeader', 'smTlRibbon', 'smTlContent'],
  button: ['smEditTabBtnDetails', 'smEditTabBtnPayment', 'smEditTabBtnHistory', 'smHistPrevBtn', 'smHistNextBtn'],
  select: ['smStatusFilter', 'smEditStatus', 'smEditMode', 'smEditPaymentStatus', 'smHistEventType'],
  input: ['smEditId', 'smEditPoNo', 'smEditClient', 'smEditForStocking', 'smSoSearch', 'smEditClientsPO', 'smEditHiPO', 'smEditPrincipal', 'smEditItem',
          'smEditShipmentDate', 'smEditETD', 'smEditETA', 'smEditAWB', 'smEditLogistics', 'smEditDateArrived', 'smEditTotalAmount', 'smEditAmountPaid',
          'smEditDatePayment', 'smEditPaymentMethod', 'smEditSalesInvoice', 'smEditDeliveryReceipt', 'smHistDateFrom', 'smHistDateTo', 'smHistActor', 'smHistHideSystem'],
  textarea: ['smEditRemarks'], a: ['smPdfOpenLink'], iframe: ['smPdfFrame'], header: ['navbar'],
};
Object.keys(TAGS).forEach(tag => { const bad = TAGS[tag].filter(id => tagOf(id) !== tag); ok(TAGS[tag].length + ' ' + tag + ' elements are there', !bad.length, bad); });
const reached = (src) => Array.from(new Set((src.match(/getElementById\('([^']+)'\)/g) || []).map(s => s.match(/'([^']+)'/)[1])));
{ const gone = reached(JS).filter(id => !tagOf(id)); ok('every id the script reaches is in the page', !gone.length, gone); }
ok('the three overlays, the payment block, the history tab and the pager start hidden',
   ['smEditOverlay', 'smPdfOverlay', 'smTlOverlay', 'smPaymentBlock', 'smEditTabHistory', 'smHistoryPager'].every(id => /style="display:none;"/.test(tagAttrs(id))));
ok('  the overlays carry the shared shell classes', /class="sm-overlay" style="display:none;"/.test(tagAttrs('smEditOverlay')) && /class="sm-overlay sm-pdf"/.test(tagAttrs('smPdfOverlay')) && /class="sm-overlay sm-tl"/.test(tagAttrs('smTlOverlay')));
ok('the dialog keeps its inline handlers', ['closeSmModal()', "_smModalSwitchTab('details')", "_smModalSwitchTab('payment')", "_smModalSwitchTab('history')", 'smToggleStocking(this)', 'smFilterSOs()', 'openSmTimeline(_smTlShipmentIdx)', 'saveSmEdit()', 'smClosePdf()', 'closeSmTimeline()', '_smHistoryLoad(1)', '_smHistoryClearFilters()', '_smHistoryLoad(_smHistoryPage - 1)', '_smHistoryLoad(_smHistoryPage + 1)'].every(h => HTML.includes(h)));
ok('#smHistHideSystem starts checked (the loader reads it)', /checked/.test(tagAttrs('smHistHideSystem')));
ok('every inline style is display:none;, no literal colour, emoji or arrow in the page', (HTML.match(/style="[^"]*"/g) || []).every(s => s === 'style="display:none;"') && !HEX.test(HTML) && !EMOJI.test(HTML) && !/→/.test(HTML));
ok('the script writes no hex colour and no chrome emoji (✓ and ⚠ stay)', !/#[0-9a-fA-F]{6}\b/.test(JS) && !EMOJI_JS.test(JS), (JS.match(EMOJI_JS) || [])[0]);

sec('3 · the sheets');
{
  const scoped = (css, prefix) => {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const bad = []; let depth = 0, buf = '';
    for (const ch of stripped) {
      if (ch === '{') { const sel = buf.trim(); if (sel && !/^@/.test(sel) && !(depth > 0 && /^(from|to|\d+%)/.test(sel)) && !prefix.test(sel)) bad.push(sel.slice(0, 60)); depth++; buf = ''; }
      else if (ch === '}') { depth--; buf = ''; } else if (ch === ';' && depth > 0) buf = ''; else buf += ch;
    }
    return bad;
  };
  eq('every older-shipments.css selector is scoped body.os', scoped(CSS, /^body\.os/), []);
  eq('every shipments.css selector is a shipment, queue or theme class', scoped(SHIP, /^(\.task-tbl|\.sbadge|\.sm-|\.auto-badge|\.doc-badge|\.blocked-icon|html\[data-theme)/), []);
  const lits = (css) => (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#(?:[0-9a-fA-F]{3}){1,2}\b/g) || []).filter(h => !/^#fff$/i.test(h));
  ok('no literal colour in either sheet (white on the PDF frame allowed)', lits(CSS).length === 0 && lits(SHIP).length === 0, lits(CSS).concat(lits(SHIP)));
  ok('shipments.css has no keyframes at all (the old pulse ring is a static ring now)', !/@keyframes/.test(SHIP) && /\.sm-tl-card\.next \{[^}]*box-shadow: 0 0 0 3px var\(--hx-cyan-ring\)/.test(SHIP));
  ok('  no hover-lift, reduced motion answered', !/:hover[^{]*\{[^}]*translateY\(-/.test(SHIP) && /prefers-reduced-motion: reduce/.test(SHIP));
  ok('shipments.css styles every status class the pages can emit', ['pending', 'awaiting', 'payment', 'goodsready', 'booked', 'intransit', 'customs', 'arrived', 'delivered', 'default', 'approved', 'sent', 'paid', 'rejected'].every(c => new RegExp('\\.sbadge-' + c + '\\b').test(SHIP)));
  ok('  and the timeline, history and owner classes', ['.sm-tl-ribbon-seg', '.sm-tl-next-up', '.sm-tl-phase-hdr', '.sm-tl-card', '.sm-dep-chip', '.sm-tl-fields', '.sm-tl-btn', '.sm-hist-event', '.sm-hist-icon', '.sm-owner-badge', '.sm-edit-tab', '.sm-history', '.sm-overlay', '.sm-dialog', '.sm-pdf-box'].every(c => SHIP.includes(c + ' {') || SHIP.includes(c + ',')));
}

(async () => {
  sec('4 · the page run');
  const row = (i, o) => Object.assign({ shipmentId: 'SH-' + i, poNo: 'PO-' + i, client: 'Client <b>' + i, mode: 'SEA', etd: '2026-10-01', eta: '2026-10-20', status: i % 3 ? 'In Transit' : 'Delivered', stages: '{}', documents: '{}', amountPaid: 5 }, o);
  const start = async (answer, session) => {
    const p = page(['js/stage-meta.js', 'js/hx-list.js', 'js/older-shipments.js'], 'older-shipments.html', session || { role: 'admin', name: 'Neil Estur', username: 'neil' });
    p.ctx.__answer = answer;
    p.run(`var __saved = [], __guard = 0, __reads = 0; requireAdmin = function () { __guard++; return __session && __session.role === 'admin' ? __session : null; }; clearApiCache = function () {}; renderNavbar = function () {}; renderFlowNav = function () {};
           apiGetShipments = async () => (__reads++, 0) || typeof __answer === 'function' ? __answer() : __answer; apiSaveShipment = async (x) => { __saved.push(x); return { success: true }; }; apiUpdateShipment = async (x) => { __saved.push(x); return { success: true }; };`);
    await p.boot(); for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r));
    return p;
  };
  let p = await start({ success: true, data: Array.from({ length: 30 }, (_, i) => row(i + 1)) }), h = p.els.smTableWrap.innerHTML;
  ok('admin only (the guard is asked first)', p.run('__guard') === 1);
  ok('the rows are drawn, escaped, with their buttons and stage dots', /<table class="task-tbl hx-wide">/.test(h) && /class="sm-act"/.test(h) && /class="sm-dots"/.test(h) && /sbadge-intransit/.test(h) && !/<b>1/.test(h.replace(/<b>SH/g, '')), h.slice(0, 300));
  eq('  25 a page, the rest one tap away', [(h.match(/<tr\b[^>]*>\s*<td/g) || []).length, /30/.test(h)], [25, true]);
  p.els.smStatusFilter.value = 'Delivered'; p.run('applySmFilter()'); h = p.els.smTableWrap.innerHTML;
  ok('the status filter leaves only that status', !/sbadge-intransit/.test(h) && (h.match(/sbadge-delivered/g) || []).length === 10, h.slice(0, 200));
  p = await start({ success: false, message: 'Sheet busy' }); h = p.els.smTableWrap.innerHTML;
  ok('a failed read says so, with Try again, never "There are no older shipments"', /Try again/.test(h) && !/no older shipments/.test(h), h);
  p = await start(() => { throw new Error('down'); });
  ok('  no answer at all: the same', /Try again/.test(p.els.smTableWrap.innerHTML));
  p = await start({ success: true, data: [] });
  ok('really none: it says there are none', /There are no older shipments\./.test(p.els.smTableWrap.innerHTML), p.els.smTableWrap.innerHTML);

  p = await start({ success: true, data: [row(7, { remarks: 'Keep dry', totalAmount: 900 })] });
  await p.run('openSmModal(0)');
  ok('Edit opens the window filled with that shipment', p.els.smEditOverlay.style.display !== 'none' && p.els.smEditId.value === 'SH-7' && p.els.smEditPoNo.value === 'PO-7' && p.els.smEditRemarks.value === 'Keep dry', [p.els.smEditId.value, p.els.smEditPoNo.value]);
  p.run("_smModalSwitchTab('payment')");
  ok('  Payment shows the payment fields and hides the shipment ones', p.els.smPaymentBlock.style.display === '' && p.els.smShipmentBlock.style.display === 'none');
  p.run("_smModalSwitchTab('details')");
  ok('  Details brings them back', p.els.smPaymentBlock.style.display === 'none' && p.els.smShipmentBlock.style.display === '');
  p.els.smEditRemarks.value = 'Kept dry'; await p.run('saveSmEdit()');
  const sent = p.run('__saved');
  ok('  Save sends one record with its own number and what was changed', sent.length === 1 && sent[0].shipmentId === 'SH-7' && sent[0].remarks === 'Kept dry', sent);
  for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r));
  ok('  then it says so, closes, and the list is read again', p.els.smEditMsg.textContent === 'Saved!' && p.els.smEditOverlay.style.display === 'none' && p.run('__reads') === 2, [p.els.smEditMsg.textContent, p.run('__reads')]);

  console.log('\n' + N + ' checks, ' + (FAIL ? FAIL + ' FAILURE(S)' : 'all ok'));
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
