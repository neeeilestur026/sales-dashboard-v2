/* old-page.js — A451 (23 Dec 2026) · one line on top of the pages a newer page took over: "Old records only", and where the new
 * one is. Neil's answer: admin's six old pages leave the menu and the search still finds them; their records stay as they are.
 * All daily reports is still in accounting's and management's menu, so only admin sees the line there.
 *
 * [the page the line leads to, its name, the words before it] */
const OLD_PAGES = {
  'admin-daily-report.html': ['my-daily-report.html', 'Daily reports', 'Your report of today is in'],
  'all-daily-reports.html': ['team-daily-reports.html', 'Daily reports', 'The team\'s new reports are in'],
  'admin-reports.html': ['team-daily-reports.html', 'Daily reports', 'The team\'s new reports are in'],
  'admin-summary.html': ['team-performance.html', 'Team performance', 'The team\'s figures are now in'],
  'admin-team.html': ['team-performance.html', 'Team performance', 'The team\'s figures are now in'],
  'admin-targets.html': ['team-performance.html', 'Team performance', 'The yearly targets are in the Sales plan, set by the director and management. The team\'s figures are in']
};
const OLD_PAGE_CSS = '.hx-oldpage{margin:0 0 14px;padding:10px 14px;border-radius:12px;background:var(--hx-inset);color:var(--hx-ink-2);font-size:14px;line-height:1.45}' +
  '.hx-oldpage b{color:var(--hx-ink);font-weight:600}.hx-oldpage a{color:var(--hx-cyan-ink,var(--hx-cyan));font-weight:600}@media print{.hx-oldpage{display:none}}';

function oldPageLine(page, role) {
  const o = OLD_PAGES[page];
  return o && role === 'admin' ? '<p class="hx-oldpage" role="note"><b>Old records only.</b> ' + o[2] + ' <a href="' + o[0] + '">' + o[1] + '</a>.</p>' : '';
}
/** The rows without the names left out of the lists (A446). of(row): its name. The list of names is read first. */
function oldShown(rows, of) { return typeof flowShown === 'function' ? flowShown(rows, of) : rows || []; }
function oldNames() { return typeof flowHiddenLoad === 'function' ? flowHiddenLoad() : Promise.resolve(); }

if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('DOMContentLoaded', () => {
  let role = ''; try { role = JSON.parse(localStorage.getItem('session') || 'null').role; } catch (e) { return; }
  const html = oldPageLine((location.pathname.split('/').pop() || '').toLowerCase(), role), main = document.querySelector('main');
  if (!html || !main) return;
  const st = document.createElement('style'); st.textContent = OLD_PAGE_CSS; document.head.appendChild(st);
  main.insertAdjacentHTML('afterbegin', html);
});
