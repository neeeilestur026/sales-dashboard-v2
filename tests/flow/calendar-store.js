/* A434 — the calendar's backend (FlowAPI 212): getCalendar, and what the visit actions learned for it.
 *
 * Run:  node tests/flow/calendar-store.js
 *
 * Neil, 21 Dec 2026: one calendar for next year with plant visits, office visits, online presentations and client
 * shutdowns; sales, admin, HR, management and the director all see it; a rep plans a monthly or weekly itinerary and turns
 * an entry from planned to actual once the client confirms. His answers: the director still approves a confirmed plant or
 * office visit; a planned entry always has a day; everyone sees every rep's entries.
 * Runs the real FlowAPI.gs through its dispatcher (gasload), so the secret, the roles and the lock are under test too.
 */
const { load, call } = require('./gasload');
const path = require('path');

let FAIL = 0, N = 0;
const ok = (l, c, e) => { N++; if (c) console.log('  ok   ' + l); else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 500))); } };
const sec = (t) => console.log('\n== ' + t + ' ==');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
const NEIL = { actorName: 'Neil Estur', actorRole: 'director', actorUsername: 'neil' };
const GERALD = { actorName: 'Gerald Lucena', actorRole: 'sales', actorUsername: 'sales2' };
const KIM = { actorName: 'Kim Reyes', actorRole: 'sales', actorUsername: 'kim' };
const ADMIN = { actorName: 'Ada Admin', actorRole: 'admin', actorUsername: 'admin' };
const HR = { actorName: 'Hana R', actorRole: 'hr', actorUsername: 'hr' };
const MGMT = { actorName: 'Mia Mgmt', actorRole: 'management', actorUsername: 'mgmt' };
const ACCT = { actorName: 'Ana Acct', actorRole: 'accounting', actorUsername: 'acct' };
const CONTACTS = JSON.stringify([{ id: 'P1', name: 'R. Cruz', position: 'Maintenance planner', emails: ['rcruz@plant-a.ph'], phones: ['0917 123 4567'] }]);

function setup(settings) {
  const store = settings ? { FlowSettings: Object.keys(settings).map(k => ({ Key: k, Value: settings[k] })) } : {};
  const c = load(GS, store);
  const add = (o) => call(c, 'saveClientBookClient', Object.assign({ tier: 'Major', sector: 'Cement', contactsJson: CONTACTS }, o, NEIL)).clientNo;
  const ids = {
    both: add({ company: 'Northpoint Cement', owner: 'Gerald Lucena', siteAddress: 'Norzagaray, Bulacan', headOfficeAddress: 'Ortigas, Pasig' }),
    plant: add({ company: 'Bayside Power', owner: 'Gerald Lucena', siteAddress: 'Limay, Bataan' }),
    kim: add({ company: 'Cebu Industrial Parts', owner: 'Kim Reyes', siteAddress: 'Mandaue, Cebu', headOfficeAddress: 'Cebu City' })
  };
  const today = c._fieldToday();
  const day = (n) => c._vpAddDays(today, n);
  const snap = () => JSON.stringify([store.VisitPlans || [], store.VisitPlanLog || []]);
  const plan = (who, o) => call(c, 'saveVisitPlan', Object.assign({ light: true }, o, who));
  return { c, store, ids, today, day, snap, plan };
}
const row = (store, no) => (store.VisitPlans || []).filter(v => v['Visit Plan No'] === no)[0] || {};
const logs = (store, no) => (store.VisitPlanLog || []).filter(l => l['Visit Plan No'] === no).map(l => l['Kind']);

sec('1 · who reads the calendar');
{
  const { c, store, day } = setup();
  ok('getVersion = 215', JSON.parse(c._dispatch({ action: 'getVersion' }).getContent()).version === 215);
  [GERALD, ADMIN, HR, MGMT, NEIL].forEach(who => {
    const r = call(c, 'getCalendar', Object.assign({ from: day(0), to: day(30) }, who));
    ok('  ' + who.actorRole + ' reads it', r.success && Array.isArray(r.visits) && Array.isArray(r.shutdowns) && r.from === day(0) && r.to === day(30), r);
  });
  ok('  a read of nothing creates no tab', !('VisitPlans' in store) && !('Shutdowns' in store) && !('VisitPlanLog' in store));
  ['accounting', 'leadgen', 'warehouse', ''].forEach(role => {
    const r = call(c, 'getCalendar', { actorName: 'X', actorRole: role });
    ok('  ' + (role || 'no role') + ' is refused', !r.success && /open to sales, admin, hr, management, director/.test(r.message), r);
  });
  ok('  no name is refused', !call(c, 'getCalendar', { actorRole: 'sales' }).success);
  ok('  no secret, no read', !call(c, 'getCalendar', Object.assign({ flowSecret: '' }, GERALD)).success);
  const long = call(c, 'getCalendar', Object.assign({ from: day(0), to: day(401) }, GERALD));
  ok('  more than 400 days at a time is refused', !long.success && /up to 400 days/.test(long.message), long);
  const back = call(c, 'getCalendar', Object.assign({ from: day(5), to: day(1) }, GERALD));
  ok('  a range that ends before it starts is refused', !back.success, back);
  const dflt = call(c, 'getCalendar', GERALD);
  ok('  with no range: from the 1st of this month, never past 31 December next year', dflt.success && dflt.from === c._fieldToday().slice(0, 7) + '-01' &&
     dflt.to <= dflt.lastDay && dflt.lastDay === (+c._fieldToday().slice(0, 4) + 1) + '-12-31', dflt);
  const may = (who) => call(c, 'getCalendar', who).may;
  ok('  what each may do: a rep plans, the director decides, admin and HR only read', may(GERALD).plan && !may(GERALD).decide && may(NEIL).decide && !may(NEIL).plan &&
     !may(ADMIN).plan && !may(ADMIN).decide && !may(ADMIN).shutdowns && !may(HR).shutdowns && may(MGMT).shutdowns && may(MGMT).editAllShutdowns && !may(GERALD).editAllShutdowns);
  const { c: off } = setup({ calendar: 'off' });
  ok('  FlowSettings calendar = off closes it', !call(off, 'getCalendar', GERALD).success);
  const { c: narrow } = setup({ calendarRoles: 'sales,director' });
  ok('  calendarRoles narrows it', call(narrow, 'getCalendar', NEIL).success && !call(narrow, 'getCalendar', ADMIN).success);
}

sec('2 · everyone sees every rep, and every live shutdown');
{
  const { c, store, ids, day, plan } = setup();
  const g = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(3), time: '09:30', purpose: 'Hose audit' });
  const k = plan(KIM, { clientNo: ids.kim, kind: 'Online presentation', date: day(4) });
  const gone = plan(GERALD, { clientNo: ids.plant, kind: 'Office visit', date: day(5) });
  call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: gone.visitPlanNo }, GERALD));
  const far = plan(GERALD, { clientNo: ids.plant, kind: 'Plant visit', date: day(60) });
  const sh = call(c, 'saveShutdown', Object.assign({ company: 'Luzon Agri Mills', site: 'Kiln 2', start: day(2), end: day(6), scope: 'Kiln relining' }, NEIL));
  const old = call(c, 'saveShutdown', Object.assign({ company: 'Metro Hydraulics', start: day(10), end: day(12) }, NEIL));
  call(c, 'archiveShutdown', Object.assign({ shutdownNo: old.shutdownNo, reason: 'called off' }, NEIL));
  ok('four visits and two shutdowns saved', g.success && k.success && gone.success && far.success && sh.success && old.success, [g, k, gone, far, sh, old].map(x => x.message));
  const kimRead = call(c, 'getCalendar', Object.assign({ from: day(0), to: day(30) }, KIM));
  const nos = kimRead.visits.map(v => v.no);
  ok('Kim reads Gerald\'s visit and her own, in day order', nos.join() === [g.visitPlanNo, k.visitPlanNo].join(), kimRead.visits);
  const gv = kimRead.visits[0], kv = kimRead.visits[1];
  ok('  Gerald\'s is not hers; hers is', gv.mine === false && kv.mine === true);
  ok('  the entry says who, what, where, when and its state', gv.user === 'Gerald Lucena' && gv.company === 'Northpoint Cement' && gv.kind === 'Plant visit' && gv.time === '09:30' &&
     gv.location === 'Plant' && gv.address === 'Norzagaray, Bulacan' && gv.purpose === 'Hose audit' && gv.status === 'Draft' && gv.state === 'planned', gv);
  ok('  the removed one and the one outside the range are left out', nos.indexOf(gone.visitPlanNo) < 0 && nos.indexOf(far.visitPlanNo) < 0);
  ok('  the live shutdown overlapping the range is there, the archived one is not', kimRead.shutdowns.length === 1 && kimRead.shutdowns[0].company === 'Luzon Agri Mills' &&
     kimRead.shutdowns[0].canEdit === false, kimRead.shutdowns);
  ok('  the reps list names both', kimRead.reps.join() === 'Gerald Lucena,Kim Reyes', kimRead.reps);
  const hrRead = call(c, 'getCalendar', Object.assign({ from: day(0), to: day(30) }, HR));
  ok('HR reads the same entries and the shutdown, and owns none', hrRead.visits.length === 2 && hrRead.visits.every(v => v.mine === false) && hrRead.shutdowns.length === 1);
  const all = JSON.stringify([kimRead, hrRead, call(c, 'getCalendar', Object.assign({ from: day(0), to: day(30) }, NEIL))]);
  ok('no answer carries a travel estimate, an email or a phone', !/travelEstimate|Travel Estimate|rcruz@|0917 123 4567/.test(all));
}

sec('3 · a planned entry: the client, the kind and the day are enough');
{
  const { c, store, ids, day, plan, snap } = setup();
  const p1 = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(10) });
  const r1 = row(store, p1.visitPlanNo);
  ok('a plant visit with no people: a draft, 31 wide, the plant address copied', p1.success && p1.status === 'Draft' && r1.__arity === 31 && r1['Kind'] === 'Plant visit' &&
     r1['Location'] === 'Plant' && r1['Address'] === 'Norzagaray, Bulacan' && r1['Contacts JSON'] === '[]' && r1['Client Confirmed At'] === '', r1);
  const p2 = plan(GERALD, { clientNo: ids.plant, kind: 'Office visit', date: day(10) });
  ok('an office visit to a client with no head office address yet: saved, the address left for later', p2.success && row(store, p2.visitPlanNo)['Location'] === 'Head office' &&
     row(store, p2.visitPlanNo)['Address'] === '', p2);
  const p3 = plan(GERALD, { clientNo: ids.both, kind: 'Online presentation', date: day(11), address: 'Teams' });
  ok('an online presentation: Location Online, the platform kept', p3.success && row(store, p3.visitPlanNo)['Location'] === 'Online' && row(store, p3.visitPlanNo)['Address'] === 'Teams' &&
     p3.plan.kind === 'Online presentation', p3);
  const before = snap();
  const refusals = [
    ['without light, the old full check still applies', { clientNo: ids.plant, kind: 'Office visit', date: day(12), light: false }, /no head office address/],
    ['a kind that does not exist', { clientNo: ids.both, kind: 'Lunch', date: day(12) }, /Say what kind: Plant visit, Office visit, Online presentation/],
    ['a plant visit at the head office', { clientNo: ids.both, kind: 'Plant visit', location: 'Head office', date: day(12) }, /A plant visit is at the plant/],
    ['an office visit at the plant', { clientNo: ids.both, kind: 'Office visit', location: 'Plant', date: day(12) }, /An office visit is at the head office/],
    ['another rep\'s client', { clientNo: ids.kim, kind: 'Plant visit', date: day(12) }, /not in your Client Book/],
    ['a day that has passed', { clientNo: ids.both, kind: 'Plant visit', date: day(-1) }, /has passed/],
    ['past 31 December of next year', { clientNo: ids.both, kind: 'Plant visit', date: (+c._fieldToday().slice(0, 4) + 2) + '-01-01' }, /up to 31 December \d{4}/]
  ];
  refusals.forEach(([label, o, re]) => { const r = plan(GERALD, o); ok('  refused: ' + label, !r.success && re.test(r.message), r); });
  ok('  and none of them wrote anything', snap() === before);
  const last = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: (+c._fieldToday().slice(0, 4) + 1) + '-12-31' });
  ok('31 December of next year itself is open', last.success, last);
  const admin = call(c, 'saveVisitPlan', Object.assign({ light: true, clientNo: ids.both, kind: 'Plant visit', date: day(13) }, ADMIN));
  ok('admin cannot plan (read only)', !admin.success && /Only a sales rep/.test(admin.message));
}

sec('4 · a month at once: entries, each on its own');
{
  const { c, store, ids, day, snap } = setup();
  const E = [{ clientNo: ids.both, kind: 'Plant visit', date: day(7) }, { clientNo: ids.kim, kind: 'Plant visit', date: day(8) },
             { clientNo: ids.plant, kind: 'Online presentation', date: day(9), time: '14:00' }];
  const r = call(c, 'saveVisitPlan', Object.assign({ entries: JSON.stringify(E) }, GERALD));
  ok('two saved, one refused, in order, the refusal naming the company', r.success && r.saved === 2 && r.refused === 1 && r.results.map(x => x.ok).join() === 'true,false,true' &&
     /Cebu Industrial Parts: Client .* is not in your Client Book/.test(r.results[1].message) && /2 planned, 1 not saved/.test(r.message), r);
  ok('  two rows, drafts, each with its own log line', store.VisitPlans.length === 2 && store.VisitPlans.every(v => v['Status'] === 'Draft' && v.__arity === 31) &&
     store.VisitPlanLog.length === 2 && store.VisitPlanLog.every(l => l['Kind'] === 'created'));
  const before = snap();
  const again = call(c, 'saveVisitPlan', Object.assign({ entries: JSON.stringify([E[0], E[2]]) }, GERALD));
  ok('a retry (the reply was lost) writes nothing and hands back the visits already there', again.success && again.saved === 0 && again.results.every(x => !x.ok && x.duplicate && x.twin) &&
     again.results[0].twin.visitPlanNo === r.results[0].visitPlanNo && again.results[1].twin.clientNo === ids.plant && snap() === before, again);
  const twice = call(c, 'saveVisitPlan', Object.assign({ entries: JSON.stringify([{ clientNo: ids.both, kind: 'Plant visit', date: day(20) }, { clientNo: ids.both, kind: 'Office visit', date: day(20) }]) }, GERALD));
  ok('the same client twice on one day in one batch: the second is refused', twice.saved === 1 && !twice.results[1].ok && /already have a visit/.test(twice.results[1].message), twice);
  const many = call(c, 'saveVisitPlan', Object.assign({ entries: JSON.stringify(Array.from({ length: 41 }, (x, i) => ({ clientNo: ids.both, kind: 'Plant visit', date: day(i + 30) }))) }, GERALD));
  ok('more than 40 at a time is refused whole', !many.success && /up to 40/.test(many.message), many);
  ok('  entries that cannot be read are refused', !call(c, 'saveVisitPlan', Object.assign({ entries: '{nope' }, GERALD)).success);
}

sec('5 · the client confirmed: planned → actual');
{
  const { c, store, ids, day, plan } = setup();
  const p = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(5) });
  const thin = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, clientNo: ids.both, kind: 'Plant visit', date: day(6), send: true, light: true }, GERALD));
  ok('confirming needs the full details (light does not apply to a confirmation)', !thin.success && /Choose who you will visit/.test(thin.message), thin);
  const full = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, clientNo: ids.both, kind: 'Plant visit', location: 'Plant', date: day(6), time: '10:00',
    contactIds: '["P1"]', send: true }, GERALD));
  const r = row(store, p.visitPlanNo);
  ok('a plant visit goes to the director, the day moved, the confirmation stamped', full.success && full.status === 'Pending Director' && r['Date'] === day(6) &&
     !!r['Client Confirmed At'] && r['Client Confirmed By'] === 'Gerald Lucena' && !!r['Submitted At'] && logs(store, p.visitPlanNo).join() === 'created,edited,sent', [full, r, logs(store, p.visitPlanNo)]);
  ok('  the calendar shows it as actual', call(c, 'getCalendar', Object.assign({ from: day(0), to: day(10) }, KIM)).visits[0].state === 'actual');
  const dec = call(c, 'decideVisitPlans', Object.assign({ visitPlanNos: [p.visitPlanNo], decision: 'approve' }, NEIL));
  ok('  the director approves it as before', dec.success && row(store, p.visitPlanNo)['Status'] === 'Approved');

  const o = plan(GERALD, { clientNo: ids.plant, kind: 'Online presentation', date: day(0), address: 'Zoom' });
  const oc = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: o.visitPlanNo, clientNo: ids.plant, kind: 'Online presentation', date: day(0), address: 'Zoom',
    someoneElse: 'The plant manager', send: true }, GERALD));
  const or = row(store, o.visitPlanNo);
  ok('an online presentation: Confirmed, no approval, nothing sent to the director', oc.success && oc.status === 'Confirmed' && or['Submitted At'] === '' && !!or['Client Confirmed At'] &&
     /Confirmed with the client/.test(oc.message) && logs(store, o.visitPlanNo).join() === 'created,edited,confirmed', [oc, logs(store, o.visitPlanNo)]);
  const notYours = call(c, 'decideVisitPlans', Object.assign({ visitPlanNos: [o.visitPlanNo], decision: 'approve' }, NEIL));
  ok('  the director has nothing to approve on it', !notYours.success && /not waiting for you/.test(notYours.message));
  const done = call(c, 'markVisitPlanDone', Object.assign({ visitPlanNo: o.visitPlanNo, result: 'They asked for a quotation' }, GERALD));
  ok('  on its day it is marked done', done.success && row(store, o.visitPlanNo)['Status'] === 'Done' && logs(store, o.visitPlanNo).pop() === 'done', done);
  ok('  and the calendar says done', call(c, 'getCalendar', Object.assign({ from: day(0), to: day(10) }, ADMIN)).visits.filter(v => v.no === o.visitPlanNo)[0].state === 'done');

  const edit = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, clientNo: ids.both, kind: 'Plant visit', location: 'Plant', date: day(7), contactIds: '["P1"]' }, GERALD));
  ok('changing an approved visit sends it back to the director (as before)', edit.success && edit.status === 'Pending Director' && logs(store, p.visitPlanNo).pop() === 'reopened', edit);
}

sec('6 · sending planned entries in bulk (the Client visits page)');
{
  const { c, store, ids, day, plan } = setup();
  const thin = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(4) });
  const online = plan(GERALD, { clientNo: ids.plant, kind: 'Online presentation', date: day(4), someoneElse: 'The buyer' });
  const r1 = call(c, 'submitVisitPlans', Object.assign({ visitPlanNos: [thin.visitPlanNo, online.visitPlanNo] }, GERALD));
  ok('an entry with no people yet stops the whole send, naming it', !r1.success && /has no address or people yet/.test(r1.message) && row(store, thin.visitPlanNo)['Status'] === 'Draft', r1);
  const r2 = call(c, 'submitVisitPlans', Object.assign({ visitPlanNos: [online.visitPlanNo] }, GERALD));
  ok('a complete online presentation is confirmed, not sent', r2.success && row(store, online.visitPlanNo)['Status'] === 'Confirmed' && /1 online presentation confirmed/.test(r2.message), r2);
}

sec('7 · moving a planned entry, and back to planned');
{
  const { c, store, ids, day, plan } = setup();
  const p = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(5) });
  const q = plan(GERALD, { clientNo: ids.both, kind: 'Office visit', date: day(9) });
  const mv = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, moveTo: day(8) }, GERALD));
  ok('moved to another day, nothing else changed, one log line', mv.success && row(store, p.visitPlanNo)['Date'] === day(8) && row(store, p.visitPlanNo)['Kind'] === 'Plant visit' &&
     logs(store, p.visitPlanNo).join() === 'created,moved' && store.VisitPlanLog.filter(l => l['Kind'] === 'moved')[0]['From'] === day(5), mv);
  const same = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, moveTo: day(8) }, GERALD));
  ok('  to the same day: nothing changed, nothing logged', same.success && same.unchanged && logs(store, p.visitPlanNo).length === 2);
  const clash = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, moveTo: day(9) }, GERALD));
  ok('  onto a day with a visit to the same client: refused', !clash.success && /already have a visit/.test(clash.message), clash);
  const kim = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, moveTo: day(6) }, KIM));
  ok('  another rep cannot move it', !kim.success && /not yours/.test(kim.message));
  call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, clientNo: ids.both, kind: 'Office visit', location: 'Head office', date: day(9), contactIds: '["P1"]', send: true }, GERALD));
  const mvSent = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, moveTo: day(10) }, GERALD));
  ok('  a confirmed one is not dragged: its day changes in the entry, so the director sees it', !mvSent.success && /confirmed with the client/.test(mvSent.message), mvSent);
  const back = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, plan: 'planned', reason: 'Client moved the date' }, GERALD));
  const r = row(store, q.visitPlanNo);
  ok('back to planned: Draft, the confirmation and the decision cleared, the log keeps why', back.success && r['Status'] === 'Draft' && r['Client Confirmed At'] === '' &&
     r['Submitted At'] === '' && logs(store, q.visitPlanNo).pop() === 'back to planned' &&
     store.VisitPlanLog.filter(l => l['Kind'] === 'back to planned')[0]['Note'] === 'Client moved the date', back);
  const again = call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, plan: 'planned' }, GERALD));
  ok('  a planned entry is planned already', !again.success && /planned already/.test(again.message));
}

sec('8 · removing a planned entry, and the Undo');
{
  const { c, store, ids, day, plan } = setup();
  const p = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(5) });
  const rm = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo }, GERALD));
  ok('the rep removes their own planned entry with no reason', rm.success && rm.removed && row(store, p.visitPlanNo)['Status'] === 'Cancelled' &&
     row(store, p.visitPlanNo)['Cancel Reason'] === 'Removed from the calendar.' && logs(store, p.visitPlanNo).pop() === 'removed', rm);
  ok('  it leaves the calendar', !call(c, 'getCalendar', Object.assign({ from: day(0), to: day(9) }, GERALD)).visits.length);
  const kimUndo = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, restore: true }, KIM));
  ok('  another rep cannot put it back', !kimUndo.success && /not yours/.test(kimUndo.message));
  const undo = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, restore: true }, GERALD));
  ok('  Undo puts it back as it was', undo.success && row(store, p.visitPlanNo)['Status'] === 'Draft' && row(store, p.visitPlanNo)['Cancel Reason'] === '' &&
     logs(store, p.visitPlanNo).pop() === 'restored' && call(c, 'getCalendar', Object.assign({ from: day(0), to: day(9) }, GERALD)).visits.length === 1, undo);
  ok('  a second Undo is refused', !call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, restore: true }, GERALD)).success);
  call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo, clientNo: ids.both, kind: 'Plant visit', location: 'Plant', date: day(5), contactIds: '["P1"]', send: true }, GERALD));
  const sentRm = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: p.visitPlanNo }, GERALD));
  ok('a confirmed visit still needs a reason to cancel', !sentRm.success && /Say why/.test(sentRm.message));
  const q = plan(GERALD, { clientNo: ids.plant, kind: 'Plant visit', date: day(6) });
  const dirRm = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo }, NEIL));
  ok('the director cancels a rep\'s entry only with a reason', !dirRm.success && /Say why/.test(dirRm.message));
  call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, reason: 'Duplicate of last week' }, GERALD));
  const noUndo = call(c, 'cancelVisitPlan', Object.assign({ visitPlanNo: q.visitPlanNo, restore: true }, GERALD));
  ok('a visit cancelled with a reason is not "removed": no Undo', !noUndo.success && /cancelled, not removed/.test(noUndo.message), noUndo);
}

sec('9 · online presentations never reach travel or accounting');
{
  const { c, store, ids, day, plan } = setup();
  const pv = plan(GERALD, { clientNo: ids.both, kind: 'Plant visit', date: day(1) });
  call(c, 'saveVisitPlan', Object.assign({ visitPlanNo: pv.visitPlanNo, clientNo: ids.both, kind: 'Plant visit', location: 'Plant', date: day(1), contactIds: '["P1"]', send: true }, GERALD));
  call(c, 'decideVisitPlans', Object.assign({ visitPlanNos: [pv.visitPlanNo], decision: 'approve' }, NEIL));
  const ov = plan(GERALD, { clientNo: ids.plant, kind: 'Online presentation', date: day(1), someoneElse: 'The buyer' });
  call(c, 'submitVisitPlans', Object.assign({ visitPlanNos: [ov.visitPlanNo] }, GERALD));
  const monday = c._vpAddDays(day(1), -((new Date(day(1) + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const trav = c._travVisitsFor('Gerald Lucena', monday).map(r => r['Visit Plan No']);
  ok('the travel week counts the approved plant visit only', trav.join() === pv.visitPlanNo, trav);
  const acct = call(c, 'getVisitPlans', ACCT).data.map(v => v.visitPlanNo);
  ok('accounting sees the approved plant visit only', acct.join() === pv.visitPlanNo, acct);
  const mine = call(c, 'getVisitPlans', GERALD).data;
  ok('the rep\'s own list has both, each with its kind and confirmation', mine.length === 2 && mine.some(v => v.kind === 'Online presentation' && v.status === 'Confirmed' && v.clientConfirmedBy === 'Gerald Lucena') &&
     mine.some(v => v.kind === 'Plant visit' && v.status === 'Approved'), mine);
}

sec('10 · rows from before A434 have no Kind');
{
  const { c, store, day } = setup();
  const base = { 'Date': day(2), 'User': 'Gerald Lucena', 'Company': 'Old Co', 'Status': 'Approved', 'Contacts JSON': '[]', 'Someone Else': 'Plant manager' };
  store.VisitPlans = [Object.assign({ 'Visit Plan No': 'VP-202611-001', 'Location': 'Plant', 'Address': 'Somewhere' }, base),
                      Object.assign({ 'Visit Plan No': 'VP-202611-002', 'Location': 'Head office', 'Address': 'Makati' }, base),
                      Object.assign({ 'Visit Plan No': 'VP-202611-003', 'Location': 'Other', 'Address': 'A hotel' }, base, { 'Status': 'Draft' })];
  const r = call(c, 'getCalendar', Object.assign({ from: day(0), to: day(5) }, MGMT));
  ok('Plant → plant visit, Head office and Other → office visit', r.visits.map(v => v.kind).join() === 'Plant visit,Office visit,Office visit', r.visits);
  ok('  approved is actual, a draft is planned', r.visits.map(v => v.state).join() === 'actual,actual,planned');
  ok('  getVisitPlans says the same kinds', call(c, 'getVisitPlans', NEIL).data.map(v => v.kind).sort().join() === 'Office visit,Office visit,Plant visit');
}

console.log('\n' + (FAIL ? 'FAIL — ' + FAIL + ' of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
