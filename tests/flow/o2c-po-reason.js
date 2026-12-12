/* A426 — the Purchase Orders page answers the server's needsReason (a new-way order's second PO, a quantity
 * above the order, a cost above the selling price) with the shared reason window, fetched only when needed.
 *
 * Run:  node tests/flow/o2c-po-reason.js */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'dashboard', 'js', 'flow-purchase-orders.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'dashboard', 'flow-purchase-orders.html'), 'utf8');
let fails = 0;
const ok = (name, cond) => { console.log((cond ? '  ok   ' : '  FAIL ') + name); if (!cond) fails++; };
const save = src.slice(src.indexOf('async function savePO'), src.indexOf('\n}\n', src.indexOf('async function savePO')));
ok('savePO handles needsReason', /res\.needsReason/.test(save));
ok('  through flowWithReason, resending the same payload with the reason', /flowWithReason\(res, extra => postFlow\(action, Object\.assign\(\{\}, payload, extra\)\)\)/.test(save));
ok('  fetching js/flow-reason.js only when it is missing', /typeof flowWithReason !== 'function' && typeof loadLib === 'function'[\s\S]*loadLib\('js\/flow-reason\.js'\)/.test(save));
ok('  after the needsConfirm questions, before the error', save.indexOf('needsConfirm') < save.indexOf('needsReason') && save.indexOf('needsReason') < save.indexOf('throw new Error(res.message)'));
ok('the page does not load flow-reason.js up front (switch off = page as before)', !/flow-reason\.js/.test(html));
const gs = fs.readFileSync(path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs'), 'utf8');
ok('the server asks only on a new-way order', /if \(_o2cOn\(\) && p\.soNo && _o2cIsNew\(p\.soNo\)\) \{[^\n]*\n\s*var o2cPoBlock = _o2cResolve\(_o2cPOProblems/.test(gs));
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
