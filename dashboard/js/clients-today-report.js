/* clients-today-report.js — A439 · clients for today inside the daily reports: the "Clients for today" section of a rep's
 * report (js/sales-report.js: their own page and the team daily reports) and the count beside each rep's name in the team
 * list (js/team-daily-reports.js).
 *
 * Neil, 22 Dec 2026: "can we bridge or link or connect this to the daily report for each sales, and the team daily report
 * that can be seen by HR, management, and director". One read (getClientDay) beside the report's own, never in their way:
 * the report draws first and the section appears when it answers; quiet when it cannot be read. No amounts are shown.
 * What a day's list is, is js/clients-today-model.js. */
function _ctrE(s) { return typeof flowEsc === 'function' ? flowEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function ctrRead(params) {
  if (typeof postFlow !== 'function' || typeof ctmReport !== 'function') return Promise.resolve(null);
  return postFlow('getClientDay', params || {}).then(r => (r && r.success && Array.isArray(r.rows) ? r : null)).catch(() => null);
}
/** "8 of 12 updated, 2 moved from earlier" */
function ctrWords(x) { return !x || !x.total ? '' : x.updated + ' of ' + x.total + ' updated'; }
function ctrMore(x) { return [x.moved ? x.moved + ' moved from earlier days' : '', x.noAnswer ? x.noAnswer + ' with no answer' : ''].filter(Boolean).join(', '); }
/** The section. o: {own, name, day, today, sent: the numbers fixed at 4:30, or null}. '' = nothing to show. */
function ctrHtml(x, o) {
  if (!x || (!x.total && !x.off && !o.own && !o.rep)) return '';
  const past = o.day < o.today, open = 'clients-today.html' + (o.own ? (past ? '?day=' + o.day : '') : '?user=' + encodeURIComponent(o.name) + (past ? '&day=' + o.day : ''));
  const head = '<div class="sr-bar"><h3>Clients for today <span class="sr-count">' + _ctrE(ctrWords(x)) + '</span></h3><a class="sr-ctopen" href="' + _ctrE(open) + '">Open the list</a></div>';
  if (!x.total && !x.off) return head + '<p class="dh-meta">' + (o.own ? (past ? 'Nothing was planned for this day.' : 'No clients planned for today yet.') : 'Nothing planned for this day.') + '</p>';
  const s = o.sent, drift = s && (s.updated !== x.updated || s.total !== x.total);
  const row = (r) => {
    const v = r.visit, cal = v ? '<a href="calendar.html?date=' + _ctrE(v.date || r.planned) + '&amp;id=' + encodeURIComponent(v.no) + '">On the calendar</a> ' + _ctrE(ctmVisitWord(r)) : '';
    const act = o.own && !past && r.state === 'wait' && !(v && v.date > o.today) ? '<a class="sr-ctup" href="clients-today.html?no=' + encodeURIComponent(r.no) + '" aria-label="Update ' + _ctrE(r.company) + '">Update</a>' : '';
    return '<li class="' + r.state + '"><span class="sr-ctck" aria-hidden="true">' + (r.state === 'done' ? '✓' : '') + '</span><div><b>' + _ctrE(r.company) + '</b><span class="sr-ctp">' + _ctrE(r.purpose) + '</span>' +
      (r.text ? '<span class="sr-ctw">' + _ctrE(r.text) + '</span>' : '') + (cal ? '<span class="sr-ctc">' + cal + '</span>' : '') + '</div>' + act + '</li>';
  };
  const part = (label, st) => { const l = x.list.filter(r => r.state === st); return l.length ? '<h4>' + label + ' <span>' + l.length + '</span></h4><ul class="sr-ct">' + l.map(row).join('') + '</ul>' : ''; };
  return head + '<span class="sr-ctbar" aria-hidden="true"><i style="transform:scaleX(' + (x.total ? x.updated / x.total : 0).toFixed(3) + ')"></i></span>' +
    (ctrMore(x) || drift ? '<p class="dh-meta">' + _ctrE([ctrMore(x) ? ctrMore(x) + '.' : '', drift ? 'When the 4:30 report was submitted: ' + ctrWords(s) + '.' : ''].filter(Boolean).join(' ')) + '</p>' : '') +
    part(past ? 'No update that day' : 'Still waiting', 'wait') + part('Updated', 'done') + part('Moved on or taken off', 'off');
}
if (typeof module !== 'undefined' && module.exports) module.exports = { ctrRead, ctrWords, ctrMore, ctrHtml };
