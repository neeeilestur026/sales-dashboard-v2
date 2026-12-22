/* A435 — the Today card (js/attendance.js) on a small stub DOM, HR's board (js/hr-attendance.js) on the page harness,
   and the wiring by source. The card's clock is the server's: each fixture's nowMs sets it. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { page } = require('./pageload');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(typeof e === 'string' ? e : JSON.stringify(e)).slice(0, 700))); } };
const sec = t => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '../../dashboard/');
const read = f => fs.readFileSync(D + f, 'utf8');
const tick = async (n) => { for (let i = 0; i < (n || 4); i++) await new Promise(r => setImmediate(r)); };
const T = '2027-01-12';
const msAt = (hm, ymd) => { const [h, m] = hm.split(':').map(Number); return Date.parse((ymd || T) + 'T00:00:00Z') + ((h - 8) * 60 + m) * 60000; };
const OFFICE = { lat: 14.5547, lng: 121.0244, radius: 150 };
function mine(hm, day, extra) {
  return Object.assign({ success: true, on: true, today: T, nowMs: msAt(hm), counting: true, start: '2027-01-11', office: OFFICE, workDay: true,
    day: Object.assign({ date: T, tin: '', tout: '', inPlace: null, outPlace: null, flags: '' }, day || {}), canUndo: false, undoUntil: '' }, extra || {});
}

/* ── a small DOM, enough for the card: one column with its heading, and the section the card makes ── */
function card(role, first, o) {
  o = o || {};
  const log = [], stored = {}, local = [];
  let clickFn = null, geoOk = null, geoErr = null, confirmAnswer = o.confirm !== undefined ? o.confirm : true;
  const mast = { parentNode: null };
  const col = { children: [mast], insertBefore(el, ref) { const was = this.children.indexOf(el); if (was >= 0) this.children.splice(was, 1); const i = ref ? this.children.indexOf(ref) : -1; this.children.splice(i < 0 ? this.children.length : i, 0, el); el.parentNode = col; }, querySelector: s => (s === '.hx-mast' || s === '.dh-mast' || s === '.lg-top' ? mast : null) };
  mast.parentNode = col; mast.nextSibling = null;
  let secEl = null;
  const ctx = {
    console, Promise, JSON, Math, Date, String, Number, Object, Array, parseFloat, isFinite,
    location: { pathname: '/' + (o.page || ({ sales: 'dashboard.html', hr: 'hr-home.html', director: 'director-home.html', accounting: 'accounting-home.html' }[role] || 'dashboard.html')) },
    document: {
      readyState: 'complete',
      querySelector: s => (s === '.hx-col' || s === '.dh-col' || s === '.lg-main' ? col : null),
      getElementById: id => (id === 'hxAtt' ? secEl : null),
      createElement: () => (secEl = { id: '', className: '', hidden: false, innerHTML: '', attrs: {}, cls: {},
        setAttribute(k, v) { this.attrs[k] = v; }, classList: { toggle: (c, on) => { secEl.cls[c] = !!on; } },
        querySelector: () => null, addEventListener: (e, f) => { if (e === 'click') clickFn = f; } }),
      addEventListener: () => {}, visibilityState: 'visible'
    },
    navigator: { geolocation: o.noGeo ? undefined : { getCurrentPosition: (ok_, err, opt) => { log.push('geo:' + JSON.stringify(opt)); geoOk = ok_; geoErr = err; } } },
    matchMedia: q => ({ matches: /pointer: coarse/.test(q) ? !!o.phone : false }),
    sessionStorage: { getItem: k => (k in stored ? stored[k] : null), setItem: (k, v) => { stored[k] = v; }, removeItem: k => { delete stored[k]; } },
    localStorage: { getItem: () => null, setItem: (k) => { local.push(k); }, removeItem: () => {} },
    setTimeout: (f, ms) => { log.push('timer:' + ms); return 1; }, clearTimeout: () => {}, setInterval: () => 1,
    getSession: () => ({ username: o.username || 'sales1', name: 'Test Person', role }),
    hxToast: (m, x) => log.push('toast:' + (x && x.tone) + ':' + m),
    hxSnackbar: (m, x) => log.push('snack:' + m + ':' + (x && x.action)),
    hxConfirm: (m, x) => { log.push('confirm:' + x.title + ':' + m); return Promise.resolve(confirmAnswer); },
    apiGetMyAttendance: () => { log.push('api:getMyAttendance'); return Promise.resolve(first); },
    apiTimeIn: () => { log.push('api:timeIn'); return Promise.resolve(o.inReply || mine('8:40', { tin: '8:40' })); },
    apiTimeOut: () => { log.push('api:timeOut'); return Promise.resolve(o.outReply || mine('15:20', { tin: '8:00', tout: '15:20' }, { canUndo: true, undoUntil: new Date(msAt('15:25')).toISOString() })); },
    apiUndoTimeOut: () => { log.push('api:undoTimeOut'); return Promise.resolve(mine('15:22', { tin: '8:00', flags: 'time out 15:20 undone' })); },
    apiAttachTapLocation: (w, p) => { log.push('api:attach:' + w + ':' + JSON.stringify(p)); return Promise.resolve({ success: true, place: p.none ? { none: 'none: ' + p.none } : { lat: p.lat, lng: p.lng, acc: Math.round(p.acc), device: p.device } }); }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['js/dtr-model.js', 'js/attendance-model.js', 'js/attendance.js']) vm.runInContext(read(f), ctx, { filename: f });
  return {
    log, stored, local, get sec() { return secEl; }, col,
    click: async (kind) => { clickFn({ target: { closest: () => ({ disabled: false, getAttribute: () => kind }) } }); await tick(); },
    geoGive: async (lat, lng, acc) => { geoOk({ coords: { latitude: lat, longitude: lng, accuracy: acc } }); await tick(); },
    geoRefuse: async () => { geoErr({ code: 1 }); await tick(); },
    calls: () => log.filter(x => /^api:/.test(x))
  };
}

(async () => {
  sec('1 · who gets the card');
  let c = card('sales', mine('7:50'));
  await tick();
  ok('Kim (on the record) gets it, first under the heading', c.sec && !c.sec.hidden && c.col.children.indexOf(c.sec) === 1, c.sec && c.sec.innerHTML);
  ok('  one read of today', c.calls().join() === 'api:getMyAttendance');
  c = card('director', { success: true, on: false }, {});
  await tick();
  ok('the director (fixed salary: on: false) gets no card', c.sec.hidden === true);
  c = card('accounting', mine('7:50'), { username: 'acct3' });
  await tick();
  ok('A436: an hourly person with an accounting login gets it on the accounting home', c.sec && !c.sec.hidden && c.col.children.indexOf(c.sec) === 1, c.sec && c.sec.innerHTML);
  c = card('accounting', { success: true, on: false }, { username: 'steve' });
  await tick();
  ok('  a fixed-salary accounting login gets none', c.sec.hidden === true);
  c = card('sales', { success: false, message: "Unknown GET action: 'getMyAttendance'" });
  await tick();
  ok('before Code.gs 13: no card, no error', c.sec.hidden === true && !c.log.some(x => /^toast/.test(x)));
  c = card('sales', mine('7:50'), { page: 'flow-quotations.html' });
  await tick();
  ok('not on the person\'s own home: nothing mounts', !c.sec && c.calls().length === 0);

  sec('2 · time in');
  c = card('sales', mine('7:50', null, { counting: false }), { phone: true });
  await tick();
  let h = c.sec.innerHTML;
  ok('not in yet: one button, "Time in", and why the location is asked for', /data-at="in">Time in</.test(h) && !/data-at="out"/.test(h) && /location is saved with each tap/.test(h), h);
  ok('  before the start date it says Trial', /class="att-trial"[^>]*>Trial</.test(h));
  await c.click('in');
  ok('the tap goes to the server at once; the location is asked for alongside it (high accuracy, fresh)', c.log.indexOf('api:timeIn') >= 0 && c.log.some(x => /^geo:.*"enableHighAccuracy":true.*"maximumAge":0/.test(x)), c.log);
  ok('  the page sends no time with the tap', !/apiTimeIn\([^)]/.test(read('js/attendance.js')));
  h = c.sec.innerHTML;
  ok('the server\'s time shows: In 8:40 AM, Late, and "Finding where you are…"', /8:40 AM/.test(h) && /att-late">Late</.test(h) && /Finding where you are/.test(h), h);
  ok('  then the next thing to do: Time out', /data-at="out">Time out</.test(h));
  await c.geoGive(14.5550, 121.0244, 12);
  ok('the place follows the tap (from a phone)', c.calls().some(x => x === 'api:attach:in:{"lat":14.555,"lng":121.0244,"acc":12,"device":"phone"}'), c.calls());
  ok('  and reads "Office" (33 m from the office point)', /att-where office"[^>]*>Office</.test(c.sec.innerHTML), c.sec.innerHTML);
  ok('  the spoken line says it all', /Timed in at 8:40 AM, late, at the office\./.test(c.sec.innerHTML));
  ok('today is kept in sessionStorage, nothing in localStorage', Object.keys(c.stored).join() === 'hx.att.sales1' && c.local.length === 0, [c.stored, c.local]);

  c = card('sales', mine('8:00'));
  await tick(); await c.click('in'); await c.geoRefuse();
  ok('location refused: the tap stands, marked, with a hint', c.calls().some(x => x === 'api:attach:in:{"none":"refused"}') && c.log.some(x => /^toast:warn:Your time is saved without a location/.test(x)) && /title="No location \(not allowed\)">No location</.test(c.sec.innerHTML), c.log);
  c = card('sales', mine('8:00'), { noGeo: true });
  await tick(); await c.click('in');
  ok('no location in this browser: still timed in, marked "unsupported"', c.calls().some(x => x === 'api:attach:in:{"none":"unsupported"}'));
  c = card('sales', mine('8:41', { tin: '8:40' }), { inReply: Object.assign(mine('8:41', { tin: '8:40' }), { success: false, message: 'You already timed in at 8:40 today.' }) });
  await tick(); await c.click('out'); // (in state: the button is Time out — a refused time in is shown below)
  c = card('sales', mine('8:00'), { inReply: Object.assign(mine('8:41', { tin: '8:40' }), { success: false, message: 'You already timed in at 8:40 today.' }) });
  await tick(); await c.click('in');
  ok('a refused tap shows the day as the server has it, and why', /8:40 AM/.test(c.sec.innerHTML) && c.log.some(x => x === 'toast:error:You already timed in at 8:40 today.'));
  ok('before 5:00 AM: no button, "opens at 5:00 AM"', await (async () => { const k = card('sales', mine('4:40')); await tick(); return !/data-at=/.test(k.sec.innerHTML) && /opens at 5:00 AM/.test(k.sec.innerHTML); })());
  ok('from 5:00 PM with no time in: no button, ask HR', await (async () => { const k = card('sales', mine('17:10')); await tick(); return !/data-at=/.test(k.sec.innerHTML) && /ask HR to add the day/.test(k.sec.innerHTML); })());
  ok('a rest day says so before the tap', await (async () => { const k = card('sales', mine('8:00', null, { workDay: false })); await tick(); return /A rest day for you/.test(k.sec.innerHTML); })());

  sec('3 · time out');
  c = card('sales', mine('15:20', { tin: '8:00' }), { confirm: false });
  await tick(); await c.click('out');
  ok('before 5:00 PM it asks first, with the hours it will count', c.log.some(x => x === 'confirm:Time out before 5:00 PM?:It is 3:20 PM. Today will count 6.33 hours. A time out from 5:00 PM counts the full day.'), c.log);
  ok('  "Not yet": nothing is sent', !c.calls().includes('api:timeOut'));
  c = card('sales', mine('15:20', { tin: '8:00' }), { confirm: true });
  await tick(); await c.click('out');
  ok('  "Time out": sent, with an Undo on the snackbar', c.calls().includes('api:timeOut') && c.log.some(x => x === 'snack:Timed out at 3:20 PM.:Undo'), c.log);
  h = c.sec.innerHTML;
  ok('  the card: Out 3:20 PM, 6.33 h, Undo time out', /3:20 PM/.test(h) && /att-hrs">6\.33 h</.test(h) && /data-at="undo">Undo time out</.test(h), h);
  await c.click('undo');
  ok('Undo takes the time out back', c.calls().includes('api:undoTimeOut') && /data-at="out">Time out</.test(c.sec.innerHTML));
  c = card('sales', mine('17:05', { tin: '8:00' }), { outReply: mine('17:05', { tin: '8:00', tout: '17:05' }) });
  await tick(); await c.click('out');
  ok('from 5:00 PM: no question', c.calls().includes('api:timeOut') && !c.log.some(x => /^confirm/.test(x)));
  ok('  done: 8 h, "Done for today", no button left', /att-hrs">8 h</.test(c.sec.innerHTML) && /Done for today/.test(c.sec.innerHTML) && !/att-go/.test(c.sec.innerHTML), c.sec.innerHTML);

  sec('4 · the 4:55 reminder');
  c = card('sales', mine('16:54', { tin: '8:00' }));
  await tick();
  ok('4:54 PM: no reminder', !/Time out before you leave/.test(c.sec.innerHTML) && !c.sec.cls['att-remind']);
  c = card('sales', mine('16:56', { tin: '8:00' }));
  await tick();
  ok('4:56 PM, still in: "Time out before you leave." and the card is outlined', /Time out before you leave\./.test(c.sec.innerHTML) && c.sec.cls['att-remind'] === true);
  c = card('sales', mine('16:56'));
  await tick();
  ok('  not for someone who never timed in', !/before you leave/.test(c.sec.innerHTML));

  sec('5 · HR\'s board (hr-attendance.js on hr-dtr.html)');
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const people = [{ employee: 'BLONES, KIMBERLYN', username: 'sales1', position: 'Sales', workDays: '' }, { employee: 'DANDAN, CRYSTAL GAYLE', username: 'admin', position: 'Admin', workDays: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' },
    { employee: 'SIMEON, <ANGELICA>', username: 'hrmarketing', position: 'HR', workDays: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' }];
  const rows = [{ date: today, username: 'sales1', employee: 'BLONES, KIMBERLYN', tin: '8:40', tout: '', inPlace: { lat: 14.5550, lng: 121.0244, acc: 12 }, outPlace: null, flags: '' },
    { date: today, username: 'admin', employee: 'DANDAN, CRYSTAL GAYLE', tin: '7:55', tout: '17:02', inPlace: { lat: 14.6, lng: 121.0244, acc: 15 }, outPlace: { none: 'none: refused' }, flags: 'time out 16:10 undone' }];
  const board = async (role, fx) => {
    const p = page(['js/dtr-model.js', 'js/attendance-model.js', 'js/hr-attendance.js'], 'hr-dtr.html', { username: 'u', name: 'Someone', role }, {
      prelude: 'getSession = function(){ return __session; }; URLSearchParams = function(){ return { get: function(k){ return k === "view" ? "taps" : null; } }; };' +
               '__fx = ' + JSON.stringify(fx) + '; __att = []; apiGetAttendance = function(f, t){ __att.push(f + ".." + t); return Promise.resolve(__fx); };' });
    await p.boot(); await tick();
    return p;
  };
  const fx = (o) => Object.assign({ success: true, from: today, to: today, today, nowMs: Date.now(), on: true, start: '2027-01-11', places: true, office: OFFICE, people, rows, holidays: {}, canSet: true }, o || {});
  let b = await board('hr', fx());
  let list = b.els.attList.innerHTML;
  ok('?view=taps opens the board on today', b.run('__att').join() === today + '..' + today, b.run('__att'));
  ok('HR: each person, In / Out / Not in yet, Late, hours', /Kimberlyn Blones/.test(list) && /dtr-chip sent">In</.test(list) && /dtr-chip ok">Out</.test(list) && /Not in yet/.test(list) && /8:40 AM <span class="att-late">Late/.test(list), list);
  ok('  where: Office (map link) · Away with the distance · No location', /href="https:\/\/maps\.google\.com\/\?q=14\.555,121\.0244"[^>]*><span class="att-where office">Office/.test(list) && /Away · 5\.0 km from the office/.test(list) && /No location \(not allowed\)/.test(list), list);
  ok('  the undo note shows under the name', /time out 16:10 undone/.test(list));
  ok('  names are escaped', /&lt;Angelica&gt;|&lt;ANGELICA&gt;/i.test(list) && !/<ANGELICA>/i.test(list));
  ok('  the line: 2 of 3 in · 1 late, and the office point button', /2 of 3 in · 1 late/.test(b.els.attSum.innerHTML) && /data-att="office"/.test(b.els.attActs.innerHTML), b.els.attSum.innerHTML);
  b = await board('admin', fx({ places: false, office: null, canSet: false, rows: rows.map(r => Object.assign({}, r, { inPlace: null, outPlace: null })) }));
  list = b.els.attList.innerHTML;
  ok('admin: the times, no Where column, no map, no office button', /8:40 AM/.test(list) && !/<th>Where<\/th>/.test(list) && !/maps\.google/.test(list) && !/data-att="office"/.test(b.els.attActs.innerHTML), list);
  b = await board('hr', { success: false, message: "Unknown GET action: 'getAttendance'" });
  ok('before Code.gs 13: says to paste it', /Code\.gs version 13/.test(b.els.attList.innerHTML));
  b = await board('sales', fx());
  ok('sales: the board does not load', b.run('__att').length === 0);

  sec('6 · the wiring (by source)');
  const THEME = read('js/theme.js'), HTML = read('hr-dtr.html'), CARD = read('js/attendance.js'), DC = read('js/dtr-card.js'), API = read('js/api.js'), APP = fs.readFileSync(path.join(__dirname, '../../app.py'), 'utf8');
  ok('theme.js loads the card after the models, on the person\'s own home', /'js\/dtr-model\.js', 'js\/dtr-sign\.js', 'js\/dtr-card\.js', 'js\/attendance-model\.js', 'js\/attendance\.js'/.test(THEME) && /'css\/attendance\.css'/.test(THEME));
  ok('hr-dtr.html: Records | Time in and out, as tabs, with the board\'s scripts', /role="tablist"/.test(HTML) && /data-v="att"[^>]*>Time in and out</.test(HTML) && /js\/attendance-model\.js[\s\S]*js\/hr-attendance\.js/.test(HTML));
  ok('the card never writes localStorage', !/localStorage\s*\.\s*setItem|localStorage\[/.test(CARD));
  ok('HR and the director get "Today: N of M in" on their home', /s\.role === 'hr' \|\| s\.role === 'director'/.test(DC) && /attSummaryText\(b\.summary, true\)/.test(DC) && /hr-dtr\.html\?view=taps/.test(DC));
  ok('api.js: the taps are POSTs, the reads never cached', /'timeIn', 'timeOut', 'undoTimeOut', 'attachTapLocation', 'saveAttendanceSettings', 'refreshDtrFromTaps'/.test(API) && /NO_CACHE_READS = \[[^\]]*'getMyAttendance', 'getAttendance'/.test(API));
  ok('app.py lets only the homes and hr-dtr ask for the location', /_GEO_PAGES = frozenset\(\['\/dashboard\.html', '\/admin\.html', '\/hr-home\.html', '\/leadgen-home\.html', '\/management-home\.html', '\/accounting-home\.html',\s*'\/director-home\.html', '\/hr-dtr\.html'\]\)/.test(APP));

  console.log('\n' + (FAIL ? 'FAIL — ' + FAIL + ' of ' + N : 'all ' + N + ' ok'));
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
