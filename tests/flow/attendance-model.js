/* A435 — attendance-model.js: the place words, the preview through the DTR's own rules, HR's board. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const eq = (l, got, want) => ok(l + ' = ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), { got, want });
const sec = t => console.log('\n== ' + t + ' ==');
const ctx = { console };
vm.createContext(ctx);
for (const f of ['dtr-model.js', 'attendance-model.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../dashboard/js', f), 'utf8'), ctx, { filename: f });
const M = ctx;

sec('1 · the rules, counted by the record\'s own rules (dtrTapDay)');
const pv = (i, o) => { const r = M.attPreview(i, o); return [r.hours, r.late]; };
eq('in 6:10, out 5:00 PM → from 8:00, 8 h', pv('6:10', '17:00'), [8, false]);
eq('in 8:14 → 8:00, not late', pv('8:14', '17:00'), [8, false]);
eq('in 8:40 → 8:00, Late', pv('8:40', '17:00'), [8, true]);
eq('in 12:30 → from 1:00 PM, 4 h', pv('12:30', '17:00'), [4, false]);
eq('in 1:20 PM → from 1:00, Late', pv('13:20', '17:00'), [4, true]);
eq('out 3:20 PM → 6.33 h', pv('8:00', '15:20'), [6.33, false]);
eq('out 12:30 (lunch) → to 12:00, 4 h', pv('8:00', '12:30'), [4, false]);
eq('out 6:40 PM → to 5:00, 8 h', pv('8:00', '18:40'), [8, false]);
eq('no time out yet → nothing counted yet', pv('8:00', ''), [0, false]);
eq('time in from 5:00 AM to before 5:00 PM', [M.attCanTimeIn(299), M.attCanTimeIn(300), M.attCanTimeIn(1019), M.attCanTimeIn(1020)], [false, true, true, false]);
eq('a time out before 5:00 PM asks first; at 5:00 it does not', [M.attEarly(1019), M.attEarly(1020)], [true, false]);
eq('the reminder from 4:55 PM, only while timed in', [M.attRemind({ tin: '8:00' }, 1014), M.attRemind({ tin: '8:00' }, 1015), M.attRemind({ tin: '8:00', tout: '17:00' }, 1030), M.attRemind({}, 1030)], [false, true, false, false]);
eq('clock words', ['0:05', '8:05', '12:00', '17:05'].map(M.attClock), ['12:05 AM', '8:05 AM', '12:00 PM', '5:05 PM']);
eq('Manila minutes from the server\'s ms (UTC 00:40 = 8:40)', [M.attManilaMin(Date.parse('2027-01-12T00:40:00Z')), M.attManilaYmd(Date.parse('2027-01-11T16:30:00Z'))], [520, '2027-01-12']);

sec('2 · where a tap was made');
const office = { lat: 14.5547, lng: 121.0244, radius: 150 };
const at = (dLat, acc) => ({ lat: office.lat + dLat, lng: office.lng, acc });
eq('80 m away, precise → Office', M.attPlace(at(0.00072, 12), office).text, 'Office');
eq('2.3 km away → Away', M.attPlace(at(0.0207, 15), office).text, 'Away · 2.3 km from the office');
eq('an office computer, 1.5 km precision → Not precise', M.attPlace(at(0, 1534), office).text, 'Not precise (about 1.5 km)');
eq('no office point set yet → Place saved, with a map link', [M.attPlace(at(0, 10), null).text, /^https:\/\/maps\.google\.com\/\?q=14\.5547,121\.0244$/.test(M.attPlace(at(0, 10), null).map)], ['Place saved', true]);
eq('no location / refused', [M.attPlace(null, office).text, M.attPlace({ none: 'none: refused' }, office).text], ['No location', 'No location (not allowed)']);
eq('distance words', [85, 1534, 23456].map(M.attDistText), ['90 m', '1.5 km', '23 km']);
eq('spoken', M.attSpoken({ tin: '8:40', tout: '17:05', inPlace: at(0.0003, 10), outPlace: null }, office), 'Timed in at 8:40 AM, late, at the office. Timed out at 5:05 PM. 8 hours.');

sec('3 · HR\'s board for a day');
const people = [{ employee: 'BLONES, KIMBERLYN', username: 'sales1', workDays: '' }, { employee: 'DANDAN, CRYSTAL GAYLE', username: 'admin', workDays: 'Mon,Tue,Wed,Thu,Fri,Sat' },
  { employee: 'SIMEON, ANGELICA', username: 'hrmarketing', workDays: 'Mon,Wed,Fri' }];
const rows = [{ date: '2027-01-12', username: 'sales1', tin: '8:40', tout: '', inPlace: at(0, 10) }, { date: '2027-01-12', username: 'admin', tin: '7:55', tout: '17:02' }];
let b = M.attBoard('2027-01-12', people, rows, {}, office, '2027-01-12');
eq('Tuesday: Kim in (late), Gayle in and out, Angelica rests', b.list.map(x => [x.name, x.status, x.late]), [['Kimberlyn Blones', 'in', true], ['Crystal Gayle Dandan', 'out', false], ['Angelica Simeon', 'rest', false]]);
eq('  the line: 2 of 2 in · 1 late', M.attSummaryText(b.summary, true), 'Today: 2 of 2 in · 1 late');
b = M.attBoard('2027-01-12', people, rows, {}, office, '2027-01-13');
eq('the next day, Kim\'s open day reads "no time out" and counts to 5:00', [b.list[0].status, b.list[0].hours], ['noout', 8]);
b = M.attBoard('2027-01-13', people, [], {}, office, '2027-01-14');
eq('a past work day with no tap: missing; Angelica expected on Wednesday', b.list.map(x => x.status), ['missing', 'missing', 'missing']);
b = M.attBoard('2027-01-13', people, [], { '2027-01-13': 'Regular holiday' }, office, '2027-01-14');
eq('a holiday: nobody is expected', [b.list.map(x => x.status).join(), M.attSummaryText(b.summary, false)], ['holiday,holiday,holiday', 'That day: nobody is expected']);
eq('admin and management get no places: the board shows none', M.attBoard('2027-01-12', people, [{ date: '2027-01-12', username: 'sales1', tin: '8:00', tout: '', inPlace: null }], {}, null, '2027-01-12').list[0].inPlace.text, 'No location');

console.log('\n' + (FAIL ? 'FAIL — ' + FAIL + ' of ' + N : 'all ' + N + ' ok'));
process.exit(FAIL ? 1 : 0);
