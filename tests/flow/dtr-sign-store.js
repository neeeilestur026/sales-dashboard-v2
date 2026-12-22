/* A437 — signatures on the daily time record: the store in Code.gs, run for real on the gasload-code stub. */
const { makeCtx, seedSession } = require('./gasload-code');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 600))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');

const SECRET = 'server-secret', P = '2026-12-A', DAY = '2026-12-02';
/* small made-up "pictures": only the PNG start and the length matter to Code.gs (Flask makes the real ones) */
const PNG = tag => 'iVBORw0KGgo' + Buffer.from('made-up signature of ' + tag).toString('base64');

function fresh(props) {
  const store = {
    Users: [['Username', 'Password', 'Role', 'Full Name']],
    'Payroll Employees': [
      ['Last Name', 'First Name', 'Daily Rate', 'Other Income', 'HDMF Amount', 'Status', 'Pay Type', 'Fixed Amount', 'SSS Amount', 'PhilHealth Amount', 'Date Hired', 'Username', 'TIN'],
      ['CRUZ', 'MAE', 650, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'acct9', ''],
      ['REYES', 'TINO', 650, 0, 200, 'Active', 'Hourly', 0, 0, 0, '', 'sales9', ''],
    ],
    'Payroll Hours': [['Period', 'Employee', 'Date', 'Day Type', 'Hours']],
    'Payroll Holidays': [['Period', 'Date', 'Type']],
    'Payroll Approvals': [['Period', 'Cutoff Label', 'Submitted By', 'Submitted At', 'Status', 'Approved By', 'Decided At', 'Notes', 'Totals JSON', 'Snapshot HTML']],
  };
  seedSession(store, 't-hr', 'hr9', 'Ana Lim', 'hr');
  seedSession(store, 't-dir', 'dir9', 'Ben Tan', 'director');
  seedSession(store, 't-adm', 'admin9', 'Carla Go', 'admin');
  seedSession(store, 't-mae', 'acct9', 'Mae Cruz', 'accounting');
  seedSession(store, 't-tino', 'sales9', 'Tino Reyes', 'sales');
  const ctx = makeCtx(store, Object.assign({ USERS_SHEET_ID: 'users-sheet', INTERNAL_SHARED_SECRET: SECRET }, props || {}));
  ctx.__store = store;
  return ctx;
}
const get = (ctx, p) => JSON.parse(ctx.doGet({ parameter: p }).getContent());
const post = (ctx, b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
const viaFlask = (ctx, b) => post(ctx, Object.assign({ sharedSecret: SECRET }, b));
const list = (ctx, t) => get(ctx, { action: 'getDtrs', period: P, token: t || 't-dir' });
const rec = (ctx, name) => list(ctx).data.find(d => d.employee === name);
const mine = (ctx, t) => get(ctx, { action: 'getMyDtrs', token: t }).data[0];
const save = (ctx, t, d, change) => post(ctx, { action: 'saveDtr', token: t, dtrNo: d.dtrNo, days: JSON.stringify(d.days.map(x => x.date === DAY ? Object.assign({}, x, change) : x)) });
const MAE = 'CRUZ, MAE', TINO = 'REYES, TINO';

const ctx = fresh(), S = ctx.__store;
const start = post(ctx, { action: 'startDtrs', period: P, token: 't-hr' });
eq('HR starts two records', start.made && start.made.length, 2);
const maeNo = rec(ctx, MAE).dtrNo, tinoNo = rec(ctx, TINO).dtrNo;

sec('1 · switched off (as pasted): nothing changes');
eq('getMySignature says it is off', get(ctx, { action: 'getMySignature', token: 't-mae' }), { success: true, on: false, has: false });
eq('no picture can be saved', viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae'), consent: '1' }).off, true);
let r = post(ctx, { action: 'sendDtr', dtrNo: tinoNo, token: 't-hr' });
eq('HR sends without a signature, as today', [r.success, r.message], [true, 'Sent to REYES, TINO.']);
r = post(ctx, { action: 'answerDtr', dtrNo: tinoNo, answer: 'confirm', token: 't-tino' });
eq('Tino confirms without a signature, as today', [r.success, r.status, r.message], [true, 'Confirmed', 'Confirmed — HR files it with the director.']);
ok('no signature sheet was made', !S['DTR Signatures'] && !S['My Signatures'], Object.keys(S));

sec('2 · the switch is the director\'s');
eq('HR cannot turn it on', post(ctx, { action: 'saveDtrSettings', token: 't-hr', sign: 'on' }).success, false);
r = post(ctx, { action: 'saveDtrSettings', token: 't-dir', sign: 'on' });
eq('the director turns it on', [r.success, r.signOn], [true, true]);
eq('the pages are told', [list(ctx).signOn, get(ctx, { action: 'getMyDtrs', token: 't-tino' }).signOn], [true, true]);
eq('Tino\'s older confirmed record is left alone', [JSON.stringify(mine(ctx, 't-tino').sig), mine(ctx, 't-tino').mustResign], ['{}', false]);

sec('3 · each person\'s own picture');
eq('a browser cannot store a picture (only Flask, which cleans it)', post(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae'), consent: '1' }).success, false);
eq('it needs their consent', /Agree/.test(viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae') }).message), true);
eq('something that is not a PNG is refused', viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: '=IMPORTXML(1)', consent: '1' }).success, false);
eq('a picture too big for a cell is refused', viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('x') + 'A'.repeat(46000), consent: '1' }).success, false);
eq('Flask without a person signed in cannot store one', viaFlask(ctx, { action: 'saveMySignature', image: PNG('nobody'), consent: '1' }).success, false);
eq('by GET it is refused', /POST/.test(get(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae') }).message || ''), true);
eq('Mae (accounting) saves hers', viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae 1'), consent: '1' }).success, true);
eq('  and reads it back', get(ctx, { action: 'getMySignature', token: 't-mae' }).image, PNG('mae 1'));
eq('  another person sees only that THEY have none', get(ctx, { action: 'getMySignature', token: 't-tino', username: 'acct9' }).has, false);

sec('4 · HR sends: Prepared by');
r = post(ctx, { action: 'sendDtr', dtrNo: maeNo, token: 't-hr' });
eq('refused while HR has no picture', [r.success, r.needSignature], [false, true]);
eq('  and it stays a draft', rec(ctx, MAE).status, 'Draft');
viaFlask(ctx, { action: 'saveMySignature', token: 't-hr', image: PNG('ana'), consent: '1' });
viaFlask(ctx, { action: 'saveMySignature', token: 't-dir', image: PNG('ben'), consent: '1' });
r = post(ctx, { action: 'sendDtr', dtrNo: maeNo, token: 't-hr' });
eq('with one, it is sent and signed', [r.success, r.status, r.signed && r.signed.by], [true, 'With employee', 'Ana Lim']);
ok('  its Ref looks like AB12-CD34, never a number or a date', /^[A-HJ-NP-Z][2-9][A-HJ-NP-Z2-9]{2}-[A-HJ-NP-Z2-9]{4}$/.test(r.signed.ref), r.signed.ref);
eq('  the printed Prepared by is the signer', rec(ctx, MAE).preparedBy, 'Ana Lim');

sec('5 · the employee signs');
eq('Tino cannot sign Mae\'s record', post(ctx, { action: 'answerDtr', dtrNo: maeNo, answer: 'confirm', token: 't-tino' }).success, false);
eq('nor can HR or the director', ['t-hr', 't-dir'].map(t => post(ctx, { action: 'answerDtr', dtrNo: maeNo, answer: 'confirm', token: t }).success), [false, false]);
r = post(ctx, { action: 'answerDtr', dtrNo: maeNo, answer: 'confirm', token: 't-mae' });
eq('Mae signs hers', [r.success, r.status, r.signed.by, r.undoMs], [true, 'Confirmed', 'Mae Cruz', 300000]);
const ref1 = r.signed.ref;
let m = mine(ctx, 't-mae');
ok('her card: signed, valid, can still be undone', m.sig.employee.state === 'valid' && m.undoMs > 290000 && m.undoMs <= 300000 && m.mustResign === false, m.sig);
ok('the lists never carry a picture', JSON.stringify([list(ctx), get(ctx, { action: 'getMyDtrs', token: 't-mae' })]).indexOf('iVBOR') < 0);
eq('signing twice is refused', post(ctx, { action: 'answerDtr', dtrNo: maeNo, answer: 'confirm', token: 't-mae' }).success, false);

sec('6 · the PDF\'s pictures go to Flask only');
let pdf = viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-mae' });
const pics = d => ['employee', 'prepared'].map(k => pdf.images[d.sig[k].imageId]);
eq('through Flask: Mae\'s and HR\'s', pics(pdf.data[0]), [PNG('mae 1'), PNG('ana')]);
r = post(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-dir' });
eq('a browser asking the script itself gets the record and no picture', [r.success, r.images, JSON.stringify(r).indexOf('iVBOR')], [true, {}, -1]);
eq('another employee gets nothing', viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-tino' }).success, false);

sec('7 · undo, for five minutes');
r = post(ctx, { action: 'undoDtrSign', dtrNo: maeNo, token: 't-tino' });
eq('nobody else can undo it', r.success, false);
r = post(ctx, { action: 'undoDtrSign', dtrNo: maeNo, token: 't-mae' });
eq('Mae undoes it: it waits for her again, HR\'s signature stands', [r.success, rec(ctx, MAE).status, Object.keys(rec(ctx, MAE).sig)], [true, 'With employee', ['prepared']]);
r = post(ctx, { action: 'answerDtr', dtrNo: maeNo, answer: 'confirm', token: 't-mae' });
const ref2 = r.signed.ref;
ok('she signs again, with a new Ref', r.success && ref2 !== ref1, r);
const RealDate = ctx.Date, sixMin = 6 * 60000;
const late = fn => { const at = Date.now() + sixMin; class D extends RealDate { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } } ctx.Date = D; try { return fn(); } finally { ctx.Date = RealDate; } };
r = late(() => post(ctx, { action: 'undoDtrSign', dtrNo: maeNo, token: 't-mae' }));
eq('six minutes later it cannot be undone', [r.success, /5 minutes/.test(r.message)], [false, true]);

sec('8 · the director changes a signed record');
r = save(ctx, 't-dir', rec(ctx, MAE), {});
eq('saving it unchanged keeps both signatures', [r.signAgain, rec(ctx, MAE).sig.employee.state, rec(ctx, MAE).sig.prepared.state], [[], 'valid', 'valid']);
r = save(ctx, 't-dir', rec(ctx, MAE), { out2: '15:00' });
eq('a changed time: both must sign again', [r.success, r.signAgain.slice().sort(), /signed again/.test(r.message)], [true, ['employee', 'prepared'], true]);
m = mine(ctx, 't-mae');
ok('Mae\'s home is told, with the date it changed', m.mustResign === true && m.sig.employee.state === 'changed' && !!m.sig.employee.changedAt && m.status === 'Confirmed', m);
pdf = viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-dir' });
eq('no picture is given for the PDF', [Object.keys(pdf.images).length, pdf.data[0].sig.employee.state], [0, 'changed']);
r = save(ctx, 't-dir', rec(ctx, MAE), { out2: '17:00' });
eq('put back exactly as signed, both stand again', [r.signAgain, rec(ctx, MAE).sig.employee.state, rec(ctx, MAE).sig.employee.ref === ref2], [[], 'valid', true]);
save(ctx, 't-dir', rec(ctx, MAE), { out2: '15:00' });
eq('Tino cannot sign it again for her', post(ctx, { action: 'resignDtr', dtrNo: maeNo, token: 't-tino' }).success, false);
eq('Mae cannot sign as Prepared by', post(ctx, { action: 'resignDtr', dtrNo: maeNo, as: 'prepared', token: 't-mae' }).success, false);
eq('HR can still file it (payroll is not held up)', post(ctx, { action: 'fileDtrs', dtrNos: JSON.stringify([maeNo]), token: 't-hr' }).success, true);
eq('  it is filed', rec(ctx, MAE).status, 'Filed');
r = post(ctx, { action: 'resignDtr', dtrNo: maeNo, token: 't-mae' });
const ref3 = r.signed && r.signed.ref;
eq('Mae signs the filed record again: it stays filed', [r.success, rec(ctx, MAE).status, rec(ctx, MAE).sig.employee.state, mine(ctx, 't-mae').mustResign], [true, 'Filed', 'valid', false]);
eq('  only when needed', post(ctx, { action: 'resignDtr', dtrNo: maeNo, token: 't-mae' }).success, false);
r = post(ctx, { action: 'resignDtr', dtrNo: maeNo, as: 'prepared', token: 't-dir' });
eq('the director signs as Prepared by: the printed name follows', [r.success, rec(ctx, MAE).preparedBy, rec(ctx, MAE).sig.prepared.by], [true, 'Ben Tan', 'Ben Tan']);
eq('a filed record cannot be undone', post(ctx, { action: 'undoDtrSign', dtrNo: maeNo, token: 't-mae' }).success, false);

sec('9 · a new picture does not change older records');
viaFlask(ctx, { action: 'saveMySignature', token: 't-mae', image: PNG('mae 2'), consent: '1' });
eq('the new one is hers now', get(ctx, { action: 'getMySignature', token: 't-mae' }).image, PNG('mae 2'));
pdf = viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-mae' });
eq('the signed record keeps the one it was signed with', pdf.images[pdf.data[0].sig.employee.imageId], PNG('mae 1'));
eq('both versions are kept', S['My Signatures'].filter(x => x[1] === 'acct9').map(x => x[5]), ['Replaced', 'Current']);

sec('10 · checking a Ref');
const check = (ref, t) => get(ctx, { action: 'verifyDtrSign', ref, token: t || 't-hr' });
r = check(ref3.toLowerCase().replace('-', ' '));
eq('typed loosely, it answers who and which record', [r.found, r.state, r.by, r.employee, r.period, r.role], [true, 'valid', 'Mae Cruz', MAE, P, 'employee']);
eq('the undone one says so', check(ref1).state, 'withdrawn');
eq('the replaced one says so', check(ref2).state, 'replaced');
eq('an unknown Ref', check('ZZZZ-9999').found, false);
eq('an employee cannot look others up', check(ref3, 't-tino').success, false);

sec('11 · the sheet edited by hand');
const SS = S['DTR Signatures'], col = h => SS[0].indexOf(h), at = SS.findIndex(x => x[col('Ref')] === ref3);
const keep = SS[at].slice();
SS[at][col('Signer Name')] = 'Someone Else';
eq('another name: the Ref check says altered', check(ref3).state, 'broken');
pdf = viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-dir' });
eq('  and the PDF gets no picture for it', [pdf.data[0].sig.employee.state, pdf.images[pdf.data[0].sig.employee.imageId]], ['broken', undefined]);
SS[at] = keep.slice();
const DS = S['DTR'], jc = DS[0].indexOf('Days JSON'), di = DS.findIndex(x => x[0] === maeNo), was = DS[di][jc];
DS[di][jc] = was.replace('"15:00"', '"17:00"');
eq('hours changed in the DTR sheet itself: no longer what was signed', check(ref3).state, 'changed');
DS[di][jc] = was;
const MS = S['My Signatures'], mi = MS.findIndex(x => x[2] === PNG('mae 1')), img = MS[mi][2];
MS[mi][2] = PNG('forged');
pdf = viaFlask(ctx, { action: 'getDtrForPdf', dtrNo: maeNo, token: 't-dir' });
eq('a swapped picture is never drawn', pdf.images[pdf.data[0].sig.employee.imageId], '');
MS[mi][2] = img;
eq('put back, all is well', check(ref3).state, 'valid');
ok('the seal\'s key never leaves the script', JSON.stringify([list(ctx), check(ref3), pdf]).indexOf(ctx.PropertiesService.getScriptProperties().getProperty('SIGN_SEAL_KEY')) < 0);

sec('12 · switched off again');
post(ctx, { action: 'saveDtrSettings', token: 't-dir', sign: 'off' });
eq('the lists carry no signatures; the record is as before', [rec(ctx, MAE).sig, rec(ctx, MAE).status, mine(ctx, 't-mae').mustResign], [{}, 'Filed', false]);
ok('nothing was deleted', S['DTR Signatures'].length > 5 && S['My Signatures'].length > 4);

console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
process.exit(FAIL ? 1 : 0);
