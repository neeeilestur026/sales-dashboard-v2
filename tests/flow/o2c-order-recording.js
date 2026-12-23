/* A426 — the director's Order recording page (dashboard/order-recording.html) and the switch it flips.
 *
 * Run:  node tests/flow/o2c-order-recording.js
 *
 * Pinned:
 *   • only the director flips the o2c switches (setFlowSettings refuses management for any o2c* key, and
 *     still lets management save the other settings it always could);
 *   • switching the new way off switches the month lock and the due-date rule off with it (they need it);
 *   • the page reads the switch exactly as the server does: on only when the value is 'on';
 *   • a duplicated receivable keeps, by default, the copy with the most collected (then the older one);
 *   • secured reads go through postFlow (Flask says who asks), never fetchFlow;
 *   • the page is reachable: the director's menus and the month check link to it, and the month check shows that
 *     link only to the director or once the new way is on.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { load, call } = require(path.join(__dirname, 'gasload.js'));
const ROOT = path.resolve(__dirname, '../..');
const D = (f) => fs.readFileSync(path.join(ROOT, 'dashboard', f), 'utf8');
let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const sec = (t) => console.log('\n' + t);

sec('setFlowSettings: the o2c switches are the director\'s');
{
  const ctx = load(undefined, { FlowSettings: [] });
  const MGT = { actorRole: 'management', actorName: 'Mgmt' }, DIR = { actorRole: 'director', actorName: 'Neil Estur' };
  let r = call(ctx, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ o2c: 'on' }) }, MGT));
  ok('management cannot switch o2c on', r && r.success === false && /director/.test(r.message), r);
  r = call(ctx, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ o2cMonthLock: 'on', quoteValidityDays: 30 }) }, MGT));
  ok('nor slip an o2c key in with another setting', r && r.success === false, r);
  r = call(ctx, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ quoteValidityDays: 30 }) }, MGT));
  ok('management still saves the settings it always could', r && r.success === true, r);
  r = call(ctx, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ o2c: 'on', o2cStart: '2027-01-01' }) }, DIR));
  ok('the director switches it on', r && r.success === true, r);
  const s = call(ctx, 'getFlowSettings', {}).data;
  ok('and it reads back on', String(s.o2c) === 'on' && String(s.o2cStart).slice(0, 10) === '2027-01-01', s);
}

sec('the page');
const JS = D('js/order-recording.js');
const box = { console, window: {}, document: { addEventListener() {} }, location: { hash: '' }, history: {} };
vm.createContext(box);
vm.runInContext(JS + '\n;this.__or = { orOn, orStart, orLockFrom, orCloseDay, orDupKeep, OR_SWITCHES, setS: (s) => { orSettings = s; } };', box);
const P = box.__or;
P.setS({ o2c: 'On ', o2cMonthLock: 'yes', o2cStart: '', o2cLockFrom: 'x', o2cCloseDay: 40 });
ok('"On " counts as on (trimmed, any case), like the server', P.orOn('o2c') === true);
ok('anything but on is off', P.orOn('o2cMonthLock') === false && P.orOn('o2cDueDate') === false);
ok('defaults: 1 Jan 2027, lock from 2027-01, day 10', P.orStart() === '2027-01-01' && P.orLockFrom() === '2027-01' && P.orCloseDay() === 10);
P.setS({ o2cStart: '2027-02-01', o2cLockFrom: '2027-03', o2cCloseDay: 5 });
ok('a set start, month and day are read', P.orStart() === '2027-02-01' && P.orLockFrom() === '2027-03' && P.orCloseDay() === 5);
ok('the lock and the due rule say they need the new way', P.OR_SWITCHES.filter(s => s.needs === 'o2c').map(s => s.key).join(',') === 'o2cMonthLock,o2cDueDate');
ok('switching the new way off switches both off with it',
  /if \(key === 'o2c' && !turnOn\) \{ patch\.o2cMonthLock = 'off'; patch\.o2cDueDate = 'off'; \}/.test(JS));

const ars = { A: { collected: 0, createdAt: '2026-06-14' }, B: { collected: 38607.93, createdAt: '2026-06-20' }, C: { collected: 0, createdAt: '2026-06-01' } };
ok('a duplicate keeps the paid copy by default', P.orDupKeep(['A', 'B'], ars) === 'B');
ok('with nothing paid, the older copy', P.orDupKeep(['A', 'C'], ars) === 'C');

ok('moving one order is the director\'s, and only while the new way is on', /\$\{orIsDir && orOn\('o2c'\) \? `<h2 class="or-h2">One order<\/h2>/.test(JS));   // A428: "One order" — its sheet, or its move
ok('A428: the director reads an order\'s sheet here, read only, refreshed after a move', /O2C\.readOnly = true;/.test(JS) && /O2C\.onMoved = async/.test(JS) && /loadLib\('js\/flow-o2c-orders\.js'\)/.test(JS) && /get\('so'\)/.test(JS));
ok('it asks a reason and sends it as the note', /postFlow\('setOrderMode', \{ soNo, mode, note: reason \}\)/.test(JS));
for (const a of ['previewDueDates', 'previewCleanup', 'getCleanups', 'applyCleanup', 'undoCleanup', 'setPeriodLock', 'retireDuplicateReceivables', 'getMonthCheck', 'setOrderMode']) {
  ok(a + ' goes through postFlow', new RegExp("postFlow\\('" + a + "'").test(JS) && !new RegExp("fetchFlow\\('" + a + "'").test(JS));
}
ok('the retire tool runs its dry run before the real one',
  JS.indexOf("Object.assign({ dryRun: true }, base)") > 0 && JS.indexOf("Object.assign({ dryRun: true }, base)") < JS.indexOf("postFlow('retireDuplicateReceivables', base)"));
ok('a clean-up apply carries a clientRef (a retried click is not applied twice)', /applyCleanup', \{[^}]*clientRef/.test(JS));
ok('no native confirm or prompt', !/\b(confirm|prompt|alert)\(/.test(JS.replace(/orAsk\(|\/\/.*$/gm, '')));

sec('reachable');
ok('the director\'s Ledger menu', /\['order-recording\.html', 'Order recording'\]/.test(D('js/ledger-nav.js')));
ok('the director\'s classic menu', /\['order-recording', 'Order recording', 'flow-order-recording'\]/.test(D('js/auth.js')));
ok('the month check links to it, hidden until the director or the new way', /id="mcOrderRec"[^>]*hidden/.test(D('month-check.html')) &&
  /orLink\.hidden = !\(mcSession\.role === 'director' \|\| mcData\.o2c\)/.test(D('js/month-check.js')));
ok('the page loads its own script and styles', /js\/order-recording\.js/.test(D('order-recording.html')) && /css\/order-recording\.css/.test(D('order-recording.html')));

console.log(FAIL ? `\n${FAIL} FAILED` : '\nall ok');
process.exit(FAIL ? 1 : 0);
