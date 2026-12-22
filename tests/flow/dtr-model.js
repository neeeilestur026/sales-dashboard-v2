/* A422 — the daily time record's pure rules (dashboard/js/dtr-model.js). */
const M = require('../../dashboard/js/dtr-model.js');
let fail = 0, n = 0;
const eq = (l, g, w) => { n++; const o = JSON.stringify(g) === JSON.stringify(w);
  if (!o) { fail++; console.log('  FAIL', l, '\n     got ', JSON.stringify(g), '\n     want', JSON.stringify(w)); } else console.log('  ok  ', l, '=', JSON.stringify(g)); };
const ok = (l, c, x) => { n++; if (!c) { fail++; console.log('  FAIL', l, x === undefined ? '' : JSON.stringify(x)); } else console.log('  ok  ', l); };
const sec = t => console.log('\n== ' + t + ' ==');
const W = (in1, out1, in2, out2, extra) => Object.assign({ type: 'work', in1, out1, in2, out2 }, extra || {});
const H = d => M.dtrDayHours(d);

sec('1 · cutoffs');
eq('A = the 26th of the month before to the 10th', M.dtrPeriodRange('2026-10-A'), { from: '2026-09-26', to: '2026-10-10' });
eq('B = the 11th to the 25th', M.dtrPeriodRange('2026-10-B'), { from: '2026-10-11', to: '2026-10-25' });
eq('Sep 26 – Oct 10 has 15 days', M.dtrDays('2026-10-A').length, 15);
eq('Oct 26 – Nov 10 has 16 days (October has 31)', M.dtrDays('2026-11-A').length, 16);
eq('the year end: Dec 26, 2026 – Jan 10, 2027', M.dtrPeriodRange('2027-01-A'), { from: '2026-12-26', to: '2027-01-10' });
eq('  and its days run across the year', [M.dtrDays('2027-01-A')[0], M.dtrDays('2027-01-A')[6], M.dtrDays('2027-01-A').slice(-1)[0]], ['2026-12-26', '2027-01-01', '2027-01-10']);
eq('a date names its cutoff', ['2026-09-26', '2026-10-10', '2026-10-11', '2026-10-25', '2026-12-31'].map(M.dtrPeriodOf), ['2026-10-A', '2026-10-A', '2026-10-B', '2026-10-B', '2027-01-A']);
eq('a bad period gives nothing', [M.dtrPeriodRange('2026-13-A'), M.dtrDays('x')], [null, []]);

sec('2 · counting a work day (Neil, A415: from 8:00, Late after 8:15, to 17:00, never overtime)');
eq('the standard day is 8 hours', H(W('8:00', '12:00', '13:00', '17:00')).hours, 8);
eq('7:50 counts from 8:00', H(W('7:50', '12:00', '13:00', '17:00')).hours, 8);
eq('8:14 counts from 8:00, not late', [H(W('8:14', '12:00', '13:00', '17:00')).hours, H(W('8:14', '12:00', '13:00', '17:00')).late], [8, false]);
eq('8:40 counts from 8:00, marked Late', [H(W('8:40', '12:00', '13:00', '17:00')).hours, H(W('8:40', '12:00', '13:00', '17:00')).late], [8, true]);
eq('out at 15:20 → 6.33 h', H(W('8:00', '12:00', '13:00', '15:20')).hours, 6.33);
eq('out at 18:30 counts to 17:00 → 8 h', H(W('8:00', '12:00', '13:00', '18:30')).hours, 8);
eq('a morning only (half day) → 4 h', H(W('8:00', '12:00', '', '')).hours, 4);
eq('an afternoon only → 4 h; 13:30 in is Late', [H(W('', '', '13:30', '17:00')).hours, H(W('', '', '13:30', '17:00')).late], [4, true]);
eq('straight through 8:00 → 17:00 (no lunch times) → 8 h, lunch not counted', H(W('8:00', '', '', '17:00')).hours, 8);
eq('out for lunch at 11:30 → the morning to the minute', H(W('8:00', '11:30', '13:00', '17:00')).hours, 7.5);
ok('times in 24-hour only: "5pm" is refused with a reason', H(W('8:00', '12:00', '13:00', '5pm')).problems.some(p => /not a time/.test(p)));
ok('time out before time in is a problem', H(W('8:00', '12:00', '17:00', '13:00')).problems.some(p => /not after time in/.test(p)));
ok('a half with one time is a problem', H(W('8:00', '', '13:00', '17:00')).problems.some(p => /morning needs both/.test(p)));
ok('a work day with no times asks for them', H(W('', '', '', '')).problems.length === 1);

sec('3 · day types');
eq('rest: no hours, not counted', [H({ type: 'rest' }).hours, H({ type: 'rest' }).counted], [0, false]);
eq('paid leave: 8 h', H({ type: 'leave', remark: 'SERVICE INCENTIVE LEAVE' }).hours, 8);
ok('  and its remark is required', H({ type: 'leave' }).problems.length === 1);
eq('absent: 0 h', H({ type: 'absent' }).hours, 0);
eq('a holiday not worked: 0 h; worked: its times', [H({ type: 'holiday' }).hours, H({ type: 'holiday', in1: '8:00', out1: '12:00' }).hours], [0, 4]);
eq('stored days drop times that do not belong (leave keeps none) and tidy the rest', [M.dtrNormDay({ date: 'd', type: 'leave', in1: '8:00', remark: 'SIL' }).in1, M.dtrNormDay({ date: 'd', type: 'work', in1: '08:00', out1: '12:00', in2: '13:00', out2: '17:00' }).in1], ['', '8:00']);

sec('4 · a new DTR, and Neil\'s sample');
const gayle = M.dtrPrefill('2026-10-A', 'Mon,Tue,Wed,Thu,Fri,Sat', {});
eq('Gayle works Mon–Sat: Sundays 27 Sep and 4 Oct are rest days', gayle.filter(d => d.type === 'rest').map(d => d.date), ['2026-09-27', '2026-10-04']);
gayle[2] = M.dtrNormDay(Object.assign({}, gayle[2], { remark: 'SERVICE INCENTIVE LEAVE' }));   // Monday 28 Sep, as in his sample (times kept)
eq('Neil\'s sample: 13 days present, 104 hours', [M.dtrTotals(gayle).present, M.dtrTotals(gayle).hours], [13, 104]);
eq('the others work Mon–Fri: Nov 11–25 has 11 weekdays = 88 h; Oct 11–25 has 10 = 80 h', [M.dtrTotals(M.dtrPrefill('2026-11-B', '', {})).hours, M.dtrTotals(M.dtrPrefill('2026-10-B', '', {})).hours], [88, 80]);
eq('a payroll holiday comes in named, unworked', M.dtrPrefill('2026-12-A', '', { '2026-11-30': 'Bonifacio Day' }).find(d => d.date === '2026-11-30'), { date: '2026-11-30', type: 'holiday', in1: '', out1: '', in2: '', out2: '', remark: 'BONIFACIO DAY', hours: 0, late: false });
eq('work days by name, any case; blank is Mon–Fri', [M.dtrWorkDays('mon, WED,fri'), M.dtrWorkDays('')], [[1, 3, 5], [1, 2, 3, 4, 5]]);

sec('5 · what it prints');
eq('the labels for Sep 26 – Oct 10, 2026', M.dtrLabels('2026-10-A'), { pill: 'ATTENDANCE · SEP 26 – OCT 10, 2026', covered: 'SEPTEMBER 26 – OCTOBER 10', year: '2026', short: 'Sep 26 – Oct 10' });
eq('across the new year', M.dtrLabels('2027-01-A').pill, 'ATTENDANCE · DEC 26, 2026 – JAN 10, 2027');
eq('  and its year', M.dtrLabels('2027-01-A').year, '2026–2027');
eq('names as names', [M.dtrPersonName('DANDAN', 'CRYSTAL GAYLE'), M.dtrPersonName('RUFINO', 'CHLOE MIKAELLA')], ['Crystal Gayle Dandan', 'Chloe Mikaella Rufino']);
eq('a date as the record prints it', M.dtrDateLabel('2026-09-26'), { weekday: 'Saturday', date: '26 September 2026' });
eq('hours as printed', [8, 104, 6.333, 7.5].map(M.dtrHoursText), ['8', '104', '6.33', '7.50']);

sec('A435 · the taps fill the record from the start date');
{
  const taps = { from: '2027-01-11', today: '2027-01-20', days: { '2027-01-11': { in: '8:40', out: '17:00' }, '2027-01-12': { in: '12:30', out: '' }, '2027-01-16': { in: '8:00', out: '12:00' } } };
  const days = M.dtrPrefill('2027-01-B', '', {}, taps), d = x => days.find(y => y.date === x);
  ok('a tapped day: the taps, Late, kept as the source', d('2027-01-11').in1 === '8:40' && d('2027-01-11').out2 === '17:00' && M.dtrDayHours(d('2027-01-11')).late && d('2027-01-11').src === 'tap' && d('2027-01-11').tap.in === '8:40', d('2027-01-11'));
  ok('no time out on a past day: to 5:00, NO TIME OUT', d('2027-01-12').in2 === '12:30' && d('2027-01-12').out2 === '17:00' && d('2027-01-12').remark === 'NO TIME OUT', d('2027-01-12'));
  ok('a worked rest day (Saturday) is a work day', d('2027-01-16').type === 'work' && M.dtrDayHours(d('2027-01-16')).hours === 4, d('2027-01-16'));
  ok('a past work day with no tap is left open for HR', d('2027-01-13').remark === 'NO TIME IN' && M.dtrDayHours(d('2027-01-13')).problems.length > 0, d('2027-01-13'));
  ok('today and later wait, with no remark yet', d('2027-01-20').remark === '' && d('2027-01-21').remark === '' && d('2027-01-21').src === 'tap', [d('2027-01-20'), d('2027-01-21')]);
  const before = M.dtrPrefill('2027-01-A', '', {}, taps);
  ok('a cutoff before the start date is the standard day, no source', before.every(x => !x.src) && before.find(x => x.date === '2027-01-04').in1 === '8:00');
  ok('src and tap survive dtrNormDay; nothing else does', JSON.stringify(M.dtrNormDay({ date: '2027-01-11', type: 'work', in1: '8:00', out2: '17:00', src: 'tap', tap: { in: '8:00', out: '' }, junk: 1 })).indexOf('junk') < 0 &&
     M.dtrNormDay({ date: '2027-01-11', type: 'work', src: 'evil' }).src === undefined);
}

sec('A437 · what a signature is tied to');
{
  const days = M.dtrPrefill('2026-12-A', '', { '2026-11-30': 'Bonifacio Day' }), K = d => M.dtrContentKey('2026-12-A', 'CRUZ, MAE', d), key = K(days);
  const change = (date, o) => days.map(x => x.date === date ? Object.assign({}, x, o) : x);
  eq('one line a day after the heading, the cutoff and the person', key.split('\n').length, 3 + days.length);
  ok('the same days give the same text, through JSON too', K(JSON.parse(JSON.stringify(days))) === key);
  ok('where a day came from does not count (src, tap)', K(change('2026-12-02', { src: 'tap', tap: { in: '7:58', out: '17:02' } })) === key);
  ['in1', 'out1', 'in2', 'out2', 'remark'].forEach(k => ok('  another ' + k + ' does', K(change('2026-12-02', { [k]: '9:01' })) !== key));
  ok('  another type, hours or late mark does', [{ type: 'leave' }, { hours: 7.5 }, { late: true }].every(o => K(change('2026-12-02', o)) !== key));
  ok('another person or cutoff does', M.dtrContentKey('2026-12-A', 'REYES, TINO', days) !== key && M.dtrContentKey('2026-12-B', 'CRUZ, MAE', days) !== key);
  ok('a remark cannot imitate another field', K(change('2026-12-02', { remark: 'A|B\nC' })).split('\n').length === 3 + days.length);
}

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
