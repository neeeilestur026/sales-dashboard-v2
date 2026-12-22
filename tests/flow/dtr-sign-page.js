/* A437 — signatures on the pages: the window (js/dtr-sign.js) run on a small stand-in for the browser's dialog, the HR
   page's words and buttons, and what the source must never do (keep the picture, name a signer). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { page } = require('./pageload');
const M = require('../../dashboard/js/dtr-model.js');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(typeof e === 'string' ? e : JSON.stringify(e)).slice(0, 700))); } };
const sec = t => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '../../dashboard/');
const read = f => fs.readFileSync(D + f, 'utf8');
const tick = async (n) => { for (let i = 0; i < (n || 12); i++) await new Promise(r => setImmediate(r)); };
const IMG = Buffer.from('a made-up picture').toString('base64');

/** The window in a stand-in DOM: the text it shows, its buttons by data-s, and a press on one. */
function win(api, o) {
  o = o || {};
  const calls = [], toasts = [], stored = [];
  const mkEl = () => { const el = { attrs: {}, hidden: true, textContent: '', disabled: false, value: '', isConnected: true, on: {}, classList: { add() {} }, focus() {}, click() { el.clicked = true; },
    setAttribute(k, v) { el.attrs[k] = v; }, getAttribute: k => (k in el.attrs ? el.attrs[k] : null), addEventListener(e, f) { el.on[e] = f; }, querySelector: () => null, querySelectorAll: () => [], remove() { el.gone = true; } }; return el; };
  const state = { dialogs: [] };
  const ctx = { console, setTimeout: f => { f(); return 1; }, clearTimeout() {}, Promise, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    matchMedia: q => ({ matches: /coarse/.test(q) ? !!o.phone : /reduced/.test(q) }), getSession: () => ({ name: 'Mae Cruz', role: 'accounting' }),
    localStorage: { setItem: (k, v) => stored.push([k, v]), getItem: () => null }, sessionStorage: { setItem: (k, v) => stored.push([k, v]), getItem: () => null },
    hxToast: (m) => toasts.push(m), dtrLabels: M.dtrLabels, dtrPersonName: M.dtrPersonName,
    Image: function () { const im = this; Object.defineProperty(im, 'src', { set() { setImmediate(() => im.onerror()); } }); },
    document: { activeElement: null, body: { appendChild(d) { state.dialogs.push(d); } },
      createElement: () => {
        const d = mkEl(), body = mkEl(); let html = '', els = {};
        Object.defineProperty(body, 'innerHTML', { get: () => html, set: v => { html = v; els = {}; } });
        body.querySelector = s => { if (s === '.dsg-found' || /class="[^"]*hx-ask-e/.test(html) || s) { els[s] = els[s] || mkEl(); if (s === '.hx-ask-ok') els[s].textContent = els[s].textContent || (html.match(/hx-ask-ok"[^>]*>([^<]*)</) || [])[1]; return els[s]; } };
        body.querySelectorAll = s => (s === 'input[type=file]' ? ['[data-f="cam"]', '[data-f="pick"]'].map(k => body.querySelector(k)) : []);
        d.firstChild = body; d.showModal = () => { d.open = true; }; d.close = () => { d.open = false; };
        return d;
      } } };
  Object.keys(api).forEach(k => { ctx[k] = (...a) => { calls.push([k].concat(a.filter(x => typeof x === 'string'))); return Promise.resolve(typeof api[k] === 'function' ? api[k](...a) : api[k]); }; });
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('js/dtr-sign.js'), ctx);
  const cur = () => state.dialogs[state.dialogs.length - 1], body = () => cur().firstChild;
  return { ctx, calls, toasts, stored, dialogs: state.dialogs, dlg: cur, body, html: () => body().innerHTML,
    title: () => (body().innerHTML.match(/id="dsgT"[^>]*>([^<]*)</) || [])[1], err: () => { const e = body().querySelector('.hx-ask-e'); return e.hidden ? '' : e.textContent; },
    has: s => new RegExp('data-s="' + s + '"').test(body().innerHTML), primary: () => (body().innerHTML.match(/hx-ask-ok"[^>]*>([^<]*)</) || [])[1],
    press: async s => { body().on.click({ target: { closest: () => ({ disabled: false, getAttribute: () => s }) } }); await tick(); },
    pick: async k => { const i = body().querySelector('[data-f="' + k + '"]'); i.files = [{ size: 10 }]; i.on.change(); await tick(); } };
}

(async () => {
  sec('1 · the first time: add the picture, see it, agree, sign');
  let signed = 0;
  const act = () => { signed++; return { success: true, status: 'Confirmed', signed: { at: '2027-01-26T06:14:00.000Z', ref: 'K7AB-C2D3' }, undoMs: 300000 }; };
  let w = win({ apiGetMySignature: { success: true, on: true, has: false }, apiCleanSignature: { success: true, image: IMG }, apiSaveMySignature: { success: true } }, { phone: true });
  let got; w.ctx.dtrSignOpen({ title: 'Sign your daily time record', sum: 'Jan 11 – Jan 25 · 11 days · 88 hours', ok: 'Sign and confirm', act }).then(r => { got = r; });
  await tick();
  ok('it asks for the picture first', w.title() === 'Add your signature' && /plain white paper/.test(w.html()));
  ok('on a phone: Take a photo is the main button, Choose a picture beside it', w.primary() === 'Take a photo' && w.has('pick') && /capture="environment"/.test(w.html()));
  await w.pick('cam');
  ok('the cleaned picture is shown on a line with their name', w.title() === 'This is how it will look' && w.html().indexOf('data:image/png;base64,' + IMG) > 0 && /<span>Mae Cruz<\/span>/.test(w.html()));
  ok('using it says what they agree to', /counts as your handwritten signature/.test(w.html()) && w.primary() === 'Use this signature');
  ok('nothing is saved or signed yet', signed === 0 && !w.calls.some(c => c[0] === 'apiSaveMySignature'));
  await w.press('use');
  ok('saved, then the record itself: cutoff, days, hours, the statement', w.title() === 'Sign your daily time record' && /11 days · 88 hours/.test(w.html()) && /I confirm this daily time record is true and correct\./.test(w.html()));
  ok('still not signed', signed === 0);
  await w.press('sign');
  ok('Sign and confirm signs once and closes', signed === 1 && got && got.signed.ref === 'K7AB-C2D3' && got.image === IMG && w.dlg().gone === true);
  ok('the picture is never kept in the browser\'s storage', w.stored.length === 0);

  sec('2 · after that: one tap');
  w = win({ apiGetMySignature: { success: true, on: true, has: true, image: IMG } }); signed = 0; got = undefined;
  w.ctx.dtrSignOpen({ ok: 'Sign and confirm', act }).then(r => { got = r; });
  await tick();
  ok('the saved signature is there with one main button', w.primary() === 'Sign and confirm' && w.html().indexOf(IMG) > 0 && w.has('add'));
  await w.press('no');
  ok('Not now signs nothing', got === null && signed === 0);
  got = undefined; w.ctx.dtrSignOpen({ act }).then(r => { got = r; }); await tick();
  w.dlg().on.cancel({ target: {}, preventDefault() {} }); await tick();
  ok('closing the photo picker does not close the window (its "cancel" bubbles)', got === undefined);
  w.dlg().on.cancel({ target: w.dlg(), preventDefault() {} }); await tick();
  ok('Esc does', got === null);

  sec('3 · when something goes wrong');
  w = win({ apiGetMySignature: { success: true, on: true, has: false }, apiCleanSignature: { success: false, message: 'I could not find a signature in that picture.' } });
  w.ctx.dtrSignOpen({ act }); await tick();
  ok('on a computer the main button is Choose a picture', w.primary() === 'Choose a picture' && !w.has('cam'));
  await w.pick('pick');
  ok('a picture with no signature: back to adding one, with the reason', w.title() === 'Add your signature' && /could not find/.test(w.err()));
  w = win({ apiGetMySignature: { success: true, on: true, has: true, image: IMG } }); got = undefined;
  w.ctx.dtrSignOpen({ act: () => ({ success: false, message: 'This record is not waiting for you (it is filed).' }) }).then(r => { got = r; }); await tick(); await w.press('sign');
  ok('a refusal stays in the window, in words', got === undefined && /not waiting for you/.test(w.err()));
  w = win({ apiGetMySignature: { success: true, on: true, has: true, image: '"><script>x</script>' } });
  w.ctx.dtrSignOpen({ act }); await tick();
  ok('a picture that is not base64 is never put on the page', w.html().indexOf('script') < 0 && w.title() === 'Add your signature');

  sec('4 · checking a Ref');
  w = win({ apiVerifyDtrSign: { success: true, found: true, state: 'changed', by: 'Mae Cruz', role: 'employee', at: '2027-01-26T06:14:00.000Z', employee: 'CRUZ, MAE', period: '2027-01-B', ref: 'K7AB-C2D3' } });
  w.ctx.dtrSignCheck(); await tick();
  w.body().querySelector('#dsgRef').value = 'k7ab'; await w.press('check');
  ok('a short one is refused here', /8 letters and numbers/.test(w.err()) && !w.calls.length);
  w.body().querySelector('#dsgRef').value = 'k7ab c2d3'; await w.press('check');
  const found = w.body().querySelector('.dsg-found').innerHTML;
  ok('it says the state in words, who, when and which record', /Not valid any more/.test(found) && /Mae Cruz/.test(found) && /26 Jan, 2:14 PM/.test(found) && /Jan 11 – Jan 25/.test(found), found);

  sec('5 · HR\'s page');
  const P = '2026-12-A';
  const sig = (state, by) => ({ by, at: '2026-12-11T06:14:00.000Z', ref: 'K7AB-C2D3', state, changedAt: '', imageId: 'x' });
  const rec = (emp, user, status, s) => ({ dtrNo: 'DTR-' + user, period: P, employee: emp, username: user, position: 'Staff', days: M.dtrPrefill(P, '', {}), totalHours: 88, daysPresent: 11, status,
    preparedBy: 'Ana Lim', preparedAt: '', sentAt: '', employeeAnswer: '', employeeNote: '', answeredAt: '2026-12-11T06:14:00.000Z', filedBy: '', filedAt: '', updatedBy: '', updatedAt: '', locked: false, sig: s || {} });
  const open = async (role, extra) => {
    const data = Object.assign({ success: true, period: P, locked: false, canEdit: role !== 'admin', role, signOn: true, holidays: {}, signOffs: { checkedBy: 'A', approvedBy: 'B' }, eligible: [],
      data: [rec('CRUZ, MAE', 'mae', 'Confirmed', { employee: sig('valid', 'Mae Cruz'), prepared: sig('valid', 'Ana Lim') }), rec('REYES, TINO', 'tino', 'Confirmed', { employee: sig('changed', 'Tino Reyes'), prepared: sig('changed', 'Ana Lim') }),
             rec('SY, JO', 'jo', 'Draft', { prepared: sig('changed', 'Ana Lim') }), rec('UY, KAI', 'kai', 'Confirmed')] }, extra || {});
    const p = page(['js/dtr-model.js', 'js/dtr-sign.js', 'js/hr-dtr.js'], 'hr-dtr.html', { username: 'u', name: 'Someone', role }, {});
    p.run('matchMedia = function(){ return { matches: false }; }; requireDtrAccess = function(){ return __session; }; __api = []; __yes = true; __need = false; __fx = ' + JSON.stringify(data) + ';' +
      'apiGetDtrs = function(){ return Promise.resolve(__fx); };' +
      'apiSaveDtr = function(no){ __api.push("save:"+no); return Promise.resolve({ success: true, message: "Saved." }); };' +
      'apiSendDtr = function(no){ __api.push("send:"+no); return Promise.resolve(__need ? { success: false, needSignature: true } : { success: true, message: "Sent." }); };' +
      'apiSaveDtrSettings = function(q){ __api.push("settings:"+q.sign); return Promise.resolve({ success: true }); };' +
      'dtrSignOpen = function(o){ __api.push("window:"+o.title+"|"+o.ok); __need = false; return Promise.resolve(o.act()).then(function(r){ return r; }); };' +
      'hxConfirm = function(m){ __api.push("ask:"+m); return Promise.resolve(__yes); }; hxToast = function(m){ __api.push("toast:"+m); };');
    p.els.dtrPeriod.value = P; await p.boot(); await tick();
    return p;
  };
  const hr = await open('hr'), list = hr.els.dtrList.innerHTML, row = n => list.split('<tr>').find(x => x.indexOf(n) >= 0) || '';
  ok('signed: "Mae signed 11 Dec"', /Mae signed 11 Dec/.test(row('Mae Cruz')) && !/Sign again/.test(row('Mae Cruz')));
  ok('changed after signing: who it waits for, and HR\'s own Sign again', /Changed after signing\. Waiting for Tino and Ana to sign again\./.test(row('Tino')) && /data-a="resign" data-no="DTR-tino">Sign again</.test(row('Tino')), row('Tino'));
  ok('a draft says nothing about signatures', !/sign/i.test(row('Jo Sy').replace(/Position/g, '')), row('Jo Sy'));
  ok('one confirmed before signatures reads as before', /Kai confirmed 11 Dec/.test(row('Kai')));
  ok('the bar: Your signature and Check a signature', /data-a="mysig"/.test(hr.els.dtrActs.innerHTML) && /data-a="sigcheck"/.test(hr.els.dtrActs.innerHTML));
  const ad = await open('admin');
  ok('admin can check, not sign', /data-a="sigcheck"/.test(ad.els.dtrActs.innerHTML) && !/data-a="mysig"/.test(ad.els.dtrActs.innerHTML) && !/data-a="resign"/.test(ad.els.dtrList.innerHTML));
  hr.run('dtrSendOne(dtrRes.data[2])'); await tick();
  ok('Send with a saved signature: straight away, no window', JSON.stringify(hr.run('__api')) === '["send:DTR-jo"]', hr.run('__api'));
  hr.run('__api = []; __need = true; dtrSendOne(dtrRes.data[2])'); await tick();
  ok('the first time: the window, then it is sent', JSON.stringify(hr.run('__api')) === '["send:DTR-jo","window:Send to Jo|Sign and send","send:DTR-jo"]', hr.run('__api'));
  const di = await open('director');
  di.run('dtrEditor(dtrRes.data[0])');
  ok('the editor lists who signed, when, and the Ref', /Signatures[\s\S]*Employee<\/span><b>Mae Cruz<\/b> signed 11 Dec, 2:14 PM · Ref K7AB-C2D3/.test(di.els.dtrEditor.innerHTML));
  di.run('__api = []; dtrSave(false)'); await tick();
  ok('saving it unchanged asks nothing', JSON.stringify(di.run('__api').slice(0, 1)) === '["save:DTR-mae"]', di.run('__api'));
  di.run('dtrEditor(dtrRes.data[0]); dtrOpen.days.find(function(d){ return d.type === "work"; }).out2 = "15:00"; __api = []; __yes = false; dtrSave(false)'); await tick();
  ok('a change to a signed record warns first; Go back saves nothing', /^ask:Saving this change takes the signatures of Mae and Ana off the record\. Mae and Ana are asked to sign again\./.test(di.run('__api')[0]) && di.run('__api').length === 1, di.run('__api'));
  di.run('__api = []; __yes = true; dtrSave(false)'); await tick();
  ok('  Save the change saves it', di.run('__api')[1] === 'save:DTR-mae', di.run('__api'));
  di.run('dtrSettings()');
  ok('the director has the switch', /data-a="sigset" data-v="on" aria-pressed="true">On</.test(di.els.dtrSettings.innerHTML));
  hr.run('dtrSettings()');
  ok('  HR does not', !/sigset/.test(hr.els.dtrSettings.innerHTML));
  const off = await open('hr', { signOn: false });
  ok('switched off: no signature words anywhere, even on signed records', !/[Ss]ign/.test(off.els.dtrActs.innerHTML + off.els.dtrList.innerHTML), off.els.dtrActs.innerHTML);
  const before = await open('hr', { signOn: undefined });
  ok('with the older Code.gs: the same', !/[Ss]ign/.test(before.els.dtrActs.innerHTML + before.els.dtrList.innerHTML));

  sec('6 · by the source');
  const S = read('js/dtr-sign.js'), C = read('js/dtr-card.js'), API = read('js/api.js'), HTML = read('hr-dtr.html'), CSS = read('css/dtr-sign.css');
  ok('neither file writes to the browser\'s storage', !/(local|session)Storage/.test(S + C));
  ok('signing sends the record\'s number only: no picture, no name', /act: function \(\) \{ return apiAnswerDtr\(rec\.dtrNo, 'confirm'\); \}/.test(C) && /apiResignDtr\(no\)/.test(C));
  ok('the picture goes to Flask, not to the script', /_signPost\('\/payroll\/signature-clean'/.test(API) && /_signPost\('\/payroll\/signature-save'/.test(API) && !/action: 'saveMySignature'/.test(API));
  ok('undo and sign again are POSTs; the reads are never cached', /'undoDtrSign', 'resignDtr',/.test(API) && /NO_CACHE_READS = \['getSalaryNotices', 'getMySalaryNotices', 'getMySignature', 'verifyDtrSign'/.test(API));
  ok('with signatures off, Confirm still waits 6 s with an Undo', /pending = setTimeout\(send, 6000\)/.test(C));
  ok('hr-dtr.html loads the window before the page', /css\/dtr-sign\.css/.test(HTML) && /js\/dtr-model\.js[\s\S]*js\/dtr-sign\.js[\s\S]*js\/hr-dtr\.js/.test(HTML));
  ok('reduced motion: no movement; no emoji, no new colour names', /prefers-reduced-motion/.test(CSS) && !/[\u{1F300}-\u{1FAFF}]/u.test(S + CSS));

  console.log('\n' + (FAIL ? `${FAIL} of ${N} FAILED` : `all ${N} passed`));
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
