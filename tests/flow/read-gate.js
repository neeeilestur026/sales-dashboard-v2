/* A432 — FlowAPI refuses a plain read that does not carry the server's secret (FlowAPI 210).
 *
 * Run:  node tests/flow/read-gate.js
 *
 * Before 210 the /exec address (hard-coded in every page, and in the public repo) answered any read: the journal, the
 * trial balance, payment requests with bank details, every list. Now only Flask's /flow/read (which signs the person in
 * first) and /flow/secure carry the secret. getVersion stays open so a paste can be confirmed. The director can open the
 * door again with FlowSettings flowReadsSecured = off (the way back if something breaks).
 */
const { load, call } = require('./gasload');
const path = require('path');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 400))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const raw = (c, p) => JSON.parse(c._dispatch(p).getContent());
const NEIL = { actorRole: 'director', actorName: 'Neil Estur', actorUsername: 'neil' };

sec('1 · no secret, no read');
{
  const c = load(GS, {});
  ['getJournal', 'getTrialBalance', 'getPaymentRequests', 'getSuppliers', 'getClients', 'getInvoices'].forEach(a => {
    const r = raw(c, { action: a });
    ok(a + ' without the secret is refused', r.success === false && r.signIn === true, r);
  });
  const g = raw(c, { action: 'getJournal', flowSecret: 'wrong' });
  ok('a wrong secret is refused too', g.success === false && g.signIn === true, g);
  ok('getVersion stays open (to confirm a paste)', raw(c, { action: 'getVersion' }).version === 211);
}

sec('2 · with the secret, reads work as before');
{
  const c = load(GS, {});
  ['getJournal', 'getClients', 'getInvoices', 'getFlowSettings'].forEach(a => {
    const r = call(c, a, {});
    ok(a + ' with the secret answers', r.success !== false && !r.signIn, r);
  });
}

sec('3 · writes are still refused without the secret (unchanged)');
{
  const c = load(GS, {});
  const r = raw(c, Object.assign({ action: 'saveClient', customer: 'X' }, NEIL));
  ok('saveClient without the secret is refused', r.success === false, r);
}

sec('4 · the way back: flowReadsSecured = off (director only)');
{
  const store = {}, c = load(GS, store);
  const mg = call(c, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ flowReadsSecured: 'off' }) }, { actorRole: 'management', actorName: 'Larry', actorUsername: 'mgmt' }));
  ok('management cannot open the door', !(mg.success && store.FlowSettings && JSON.stringify(store.FlowSettings).includes('flowReadsSecured')), mg);
  const d = call(c, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ flowReadsSecured: 'off' }) }, NEIL));
  ok('the director can', d.success === true, d);
  const r = raw(c, { action: 'getClients' });
  ok('with it off, a read without the secret answers again', r.success !== false && !r.signIn, r);
  const w = raw(c, Object.assign({ action: 'saveClient', customer: 'X' }, NEIL));
  ok('  but writes stay secured', w.success === false, w);
  call(c, 'setFlowSettings', Object.assign({ settings: JSON.stringify({ flowReadsSecured: 'on' }) }, NEIL));
  const r2 = raw(c, { action: 'getClients' });
  ok('set back to on: refused again', r2.success === false && r2.signIn === true, r2);
}

sec('5 · the default is on');
{
  const c = load(GS, {});
  const s = call(c, 'getFlowSettings', {});
  const v = (s.settings || s.data || {}).flowReadsSecured;
  ok('getFlowSettings reports flowReadsSecured = on by default', v === 'on', s);
}

console.log('\n' + (FAIL ? FAIL + ' of ' + N + ' FAILED' : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
