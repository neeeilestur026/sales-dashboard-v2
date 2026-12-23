/* hidden-people.js — A446 · "Names not shown", under the list on Daily reports.
 *
 * Neil, 23 Dec 2026: test, User, Rojan Leo Francisco and Jay Ralph leave the daily report, team and rep lists; their old
 * records stay. One setting (FlowSettings hiddenPeople, js/flow-api.js), so a name can be added or brought back here by the
 * director or management. Closed, it is one line with a count. A change saves at once and can be undone; nothing else of a
 * person changes: not their login, not their records.
 *
 * Needs: #hiddenPeople on the page, flow-api.js. hpMount({ logins, onChange }) — logins: every login read by the page. */
const HP = { open: false, busy: false, logins: [], onChange: null };
const _hpE = (v) => (typeof flowEsc === 'function' ? flowEsc(v) : String(v == null ? '' : v));
const _hpName = (u) => String((u && (u.fullName || u.name || u.username)) || '').trim();
/** The names a person can still take off the lists: every login that is not hidden, by name. */
function hpChoices(logins) { return Array.from(new Set(flowShown(logins || []).map(_hpName).filter(Boolean))).sort((a, b) => a.localeCompare(b)); }

function hpMount(o) {
  const el = document.getElementById('hiddenPeople'), s = typeof getSession === 'function' ? getSession() : null;
  if (!el || !s || ['director', 'management'].indexOf(String(s.role || '').toLowerCase()) < 0) return;   // the backend refuses anyone else
  HP.logins = (o && o.logins) || []; HP.onChange = (o && o.onChange) || null;
  if (!HP.wired) {
    HP.wired = true;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || HP.busy) return;
      if (b.hasAttribute('data-hp-toggle')) { HP.open = !HP.open; hpDraw(); el.querySelector('[data-hp-toggle]').focus(); return; }
      if (b.hasAttribute('data-hp-back')) hpBack(b.getAttribute('data-hp-back'));
    });
    el.addEventListener('change', (e) => { if (e.target.id === 'hpAdd' && e.target.value) hpHide(e.target.value); });
  }
  el.hidden = false;
  hpDraw();
}
function hpDraw() {
  const el = document.getElementById('hiddenPeople'), names = flowHiddenNames(), n = names.length;
  el.innerHTML = '<button type="button" class="hp-top" data-hp-toggle aria-expanded="' + HP.open + '" aria-controls="hpBody"><span>Names not shown</span><span class="hp-n">' + (n || 'None') + '</span></button>' +
    '<div class="hp-body" id="hpBody"' + (HP.open ? '' : ' hidden') + '><p>Left out of the daily report, team and rep lists. Their logins and old records stay.</p>' +
    (n ? '<ul>' + names.map(x => '<li><span>' + _hpE(x) + '</span><button type="button" class="hp-back" data-hp-back="' + _hpE(x) + '"' + (HP.busy ? ' disabled' : '') + ' aria-label="Show ' + _hpE(x) + ' again">Show again</button></li>').join('') + '</ul>' : '') +
    '<label class="hp-add"><span>Take a name off the lists</span><select id="hpAdd"' + (HP.busy ? ' disabled' : '') + '><option value="">Choose a name</option>' +
    hpChoices(HP.logins).map(x => '<option>' + _hpE(x) + '</option>').join('') + '</select></label></div>';
}
async function hpSave(list, said, undo) {
  HP.busy = true; hpDraw();
  let ok = false;
  try { await flowHiddenSave(list); ok = true; } catch (e) { if (typeof hxToast === 'function') hxToast(String((e && e.message) || e), { tone: 'error' }); }
  HP.busy = false; hpDraw();
  if (!ok) return;
  if (HP.onChange) HP.onChange();
  if (said && typeof hxSnackbar === 'function') hxSnackbar(said, { action: 'Undo', onAction: () => hpSave(undo, '', null) });
}
function hpHide(name) { const was = flowHiddenNames().slice(); return hpSave(was.concat([name]), name + ' is off the lists.', was); }
function hpBack(name) { const was = flowHiddenNames().slice(); return hpSave(was.filter(x => x !== name), name + ' shows in the lists again.', was); }
