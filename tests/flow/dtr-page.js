/* A422 — the daily time records page (hr-dtr.html + js/hr-dtr.js), the home card, and the director's grid tags. */
const fs = require('fs');
const path = require('path');
const { page } = require('./pageload');
const M = require('../../dashboard/js/dtr-model.js');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + String(e).slice(0, 700))); } };
const sec = t => console.log('\n== ' + t + ' ==');
const D = path.join(__dirname, '../../dashboard/');
const read = f => fs.readFileSync(D + f, 'utf8');

const P = '2026-12-A';
const rec = (emp, user, status, extra) => Object.assign({ dtrNo: 'DTR-' + user, period: P, employee: emp, username: user, position: 'Staff',
  days: M.dtrPrefill(P, '', {}), totalHours: 88, daysPresent: 11, status, preparedBy: 'Angelica Simeon', preparedAt: '2026-12-10T01:00:00Z',
  sentAt: '', employeeAnswer: '', employeeNote: '', answeredAt: '', filedBy: '', filedAt: '', updatedBy: '', updatedAt: '2026-12-10T01:00:00Z', locked: false }, extra || {});
function fixture(o) {
  o = o || {};
  return Object.assign({ success: true, period: P, locked: false, canEdit: true, role: 'hr', holidays: {}, signOffs: { checkedBy: 'Neil Estur', approvedBy: 'Hilario Estur' },
    data: [rec('BLONES, KIMBERLYN', 'sales1', 'Draft'), rec('LUCENA, GERALD', 'sales2', 'Confirmed', { answeredAt: '2026-12-11T02:00:00Z' }),
           rec('DANDAN, CRYSTAL GAYLE', 'admin', 'Correction asked', { employeeNote: 'Dec 5 I was on leave' })],
    eligible: [{ employee: 'BLONES, KIMBERLYN', username: 'sales1', position: 'Staff', workDays: '', hasDtr: true },
               { employee: 'LUCENA, GERALD', username: 'sales2', position: 'Staff', workDays: '', hasDtr: true },
               { employee: 'DANDAN, CRYSTAL GAYLE', username: 'admin', position: 'Staff', workDays: 'Mon,Tue,Wed,Thu,Fri,Sat', hasDtr: true },
               { employee: 'LIMPOCO, AIRA', username: 'leadgen1', position: '', workDays: '', hasDtr: false }] }, o);
}
async function open(role, data) {
  const p = page(['js/dtr-model.js', 'js/hr-dtr.js'], 'hr-dtr.html', { username: 'u', name: 'Someone', role }, {});
  p.run('matchMedia = function(){ return { matches: false }; }; requireDtrAccess = function(){ return __session; };' +
        '__api = []; __fx = ' + JSON.stringify(data) + ';' +
        'apiGetDtrs = function(per){ __api.push("getDtrs:"+per); return Promise.resolve(__fx); };' +
        'apiSaveDtr = function(no, days, pos){ __api.push("saveDtr:"+no+":"+days.length+":"+pos); return Promise.resolve({ success: true, message: "Saved." }); };' +
        'apiSendDtr = function(no){ __api.push("sendDtr:"+no); return Promise.resolve({ success: true, message: "Sent." }); };' +
        'apiFileDtrs = function(nos){ __api.push("fileDtrs:"+nos.join(",")); return Promise.resolve({ success: true, message: "Filed." }); };' +
        'apiStartDtrs = function(per){ __api.push("startDtrs:"+per); return Promise.resolve({ success: true, made: [] }); };' +
        'hxToast = function(m){ __api.push("toast:"+m); };');
  p.els.dtrPeriod.value = P;
  await p.boot();
  await new Promise(r => setImmediate(r));
  return p;
}

(async () => {
  sec('1 · HR sees the cutoff and what to do next');
  const hr = await open('hr', fixture());
  const acts = hr.els.dtrActs.innerHTML, list = hr.els.dtrList.innerHTML;
  ok('it reads the chosen cutoff', hr.run('__api').indexOf('getDtrs:' + P) >= 0);
  ok('one not started → "Start the missing 1"', /data-a="start">Start the missing 1</.test(acts), acts);
  ok('one confirmed → "File 1 confirmed with the director"', /data-a="fileall">File 1 confirmed with the director</.test(acts));
  ok('Download all PDFs, and the settings', /data-a="pdfall">Download all PDFs</.test(acts) && /Positions &amp; work days/.test(acts));
  ok('the draft can be sent to Kimberlyn; the confirmed one filed; the asked one shows the note', /Send to Kimberlyn/.test(list) && /data-a="file" data-no="DTR-sales2">File</.test(list) && /Crystal asked: “Dec 5 I was on leave”/.test(list), list.slice(0, 1200));
  ok('names read as names, the not-started person is listed', /<b>Kimberlyn Blones<\/b>/.test(list) && /Aira Limpoco/.test(list) && /Not started/.test(list));
  ok('the summary line counts by status', /1 confirmed · 1 to correct · 1 draft · 1 not started/.test(hr.els.dtrSum.textContent), hr.els.dtrSum.textContent);

  sec('2 · the editor');
  hr.run('dtrEditor(dtrRes.data[0])');
  let ed = hr.els.dtrEditor.innerHTML;
  ok('a draft opens editable, with Save & send', /data-a="savesend">Save &amp; send to Kimberlyn</.test(ed) && !/ disabled/.test(ed.split('dtr-days')[1] || ''), ed.slice(0, 600));
  ok('every day of the cutoff is a row, rest days marked', (ed.match(/class="dtr-day( rest)?" role="row" data-row=/g) || []).length === M.dtrDays(P).length && /dtr-day rest/.test(ed));
  ok('each row has the five day types', /data-t="work"[^>]*>Work<[\s\S]*data-t="rest"[\s\S]*data-t="leave"[\s\S]*data-t="absent"[\s\S]*data-t="holiday"/.test(ed));
  hr.run('dtrSave(true)');
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  const api = hr.run('__api');
  ok('Save & send saves the days and position, then sends', api.some(x => x === 'saveDtr:DTR-sales1:' + M.dtrDays(P).length + ':undefined' || /^saveDtr:DTR-sales1:16:/.test(x)) && api.indexOf('sendDtr:DTR-sales1') > api.findIndex(x => /^saveDtr:DTR-sales1/.test(x)), api);
  hr.run('dtrEditor(dtrRes.data[1])');
  ed = hr.els.dtrEditor.innerHTML;
  ok('HR opens a confirmed record read-only (no Save, inputs disabled)', !/data-a="save"/.test(ed) && / disabled/.test(ed));

  sec('3 · the director: edits a filed record, and is told it updates payroll');
  const dir = await open('director', fixture({ role: 'director', data: [rec('BLONES, KIMBERLYN', 'sales1', 'Filed', { filedBy: 'Angelica Simeon', filedAt: '2026-12-11T05:00:00Z' })] }));
  dir.run('dtrEditor(dtrRes.data[0])');
  ed = dir.els.dtrEditor.innerHTML;
  ok('a filed record is editable for the director, with the payroll note', /data-a="save"/.test(ed) && /A save also updates the payroll hours/.test(ed) && !/savesend/.test(ed));

  sec('4 · admin and management read; a locked cutoff edits nothing');
  const adm = await open('admin', fixture({ canEdit: false, role: 'admin' }));
  ok('admin: no Start, File or Send — but every PDF and Details', !/data-a="start"|data-a="fileall"|Send to|data-a="file"/.test(adm.els.dtrActs.innerHTML + adm.els.dtrList.innerHTML) && /data-a="pdf"/.test(adm.els.dtrList.innerHTML) && />Details</.test(adm.els.dtrList.innerHTML));
  const lock = await open('hr', fixture({ locked: true }));
  ok('locked: the note says so and nothing can be started, sent or filed', lock.els.dtrNote.textContent.indexOf('approved') > 0 && !/data-a="start"|data-a="fileall"|Send to/.test(lock.els.dtrActs.innerHTML + lock.els.dtrList.innerHTML));
  const old = await open('hr', { success: false, message: 'Unknown GET action: getDtrs' });
  ok('before Code.gs v9 the page says to paste it', /Code\.gs version 9/.test(old.els.dtrList.innerHTML));

  sec('5 · the page, the card, the menus, the grid (by their source)');
  const HTML = read('hr-dtr.html'), CARD = read('js/dtr-card.js'), THEME = read('js/theme.js'), NAV = read('js/ledger-nav.js'), DH = read('js/director-home.js'), API = read('js/api.js');
  ok('the page loads api, auth, the nav, the rules, then itself — and carries no inline style', /js\/api\.js[\s\S]*js\/auth\.js[\s\S]*js\/ledger-nav\.js[\s\S]*js\/dtr-model\.js[\s\S]*js\/hr-dtr\.js/.test(HTML) && !/<style|style="/.test(HTML));
  ok('theme.js loads the card (with its rules, in order) only on the person\'s own home', /DT_ROLES = \{ sales: 1, admin: 1, hr: 1, leadgen: 1, accounting: 1, management: 1, director: 1 \}/.test(THEME) && /\['js\/dtr-model\.js', 'js\/dtr-sign\.js', 'js\/dtr-card\.js', 'js\/attendance-model\.js', 'js\/attendance\.js'\]\.forEach[\s\S]*dj\.async = false/.test(THEME));   // A435 adds the Today card after the model it needs
  ok('A436: an accounting login has its own record on the accounting home (theme.js, the card and its home list agree)', /MINE = \['sales', 'admin', 'hr', 'leadgen', 'accounting'\]/.test(CARD) && /accounting: 'accounting-home\.html'/.test(CARD) && /accounting: 'accounting-home\.html'/.test(THEME));
  ok('  and there it sits up top, under the Today card, not under the low bulletin board', /upTop = page === 'accounting-home\.html'/.test(CARD) && /upTop \? document\.getElementById\('hxAtt'\) : document\.getElementById\('hxBoard'\)/.test(CARD));
  ok('the card never names who answers: the server takes it from the sign-in', /apiAnswerDtr\(rec\.dtrNo, 'confirm'\)/.test(CARD) && !/username/.test(CARD.split('function wire')[1]));
  ok('Confirm waits 6 s with an Undo before anything is sent', /pending = setTimeout\(send, 6000\)/.test(CARD) && /action: 'Undo'/.test(CARD));
  ok('the menu links: HR Work, admin Team, director Team, management Team', (NAV.match(/\['hr-dtr\.html', 'Daily time records'\]/g) || []).length === 4);
  ok('the director\'s grid reads the filed DTRs after it draws (outside the pinned Promise.all) and tags rows', /_readDtrs\(periodA, periodB\);/.test(DH) && /_dtrDecorate\(cutoff\);   \/\/ A422\n\}/.test(DH) && /dh-dtr-tag/.test(DH));
  ok('the API: writes are mutations (POST), the reads skip the cache', /'startDtrs', 'saveDtr', 'sendDtr', 'answerDtr', 'fileDtrs', 'saveDtrSettings'/.test(API) && /NO_CACHE_READS = \[[^\]]*'getDtrs', 'getMyDtrs'/.test(API));
  ok('the PDF opens through Flask with the sign-in header', /fetch\('\/payroll\/dtr-pdf', \{ method: 'POST', headers: hxAuthHeaders\(/.test(API));

  console.log(FAIL ? `\n${FAIL} of ${N} FAILED` : `\nall ${N} passed`);
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
