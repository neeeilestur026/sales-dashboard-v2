/* profit-by-month.js — A449 (23 Dec 2026) · opens profit-by-month.html for admin. The report itself is js/accounting-profit.js,
 * the script that drew it at the foot of admin's home and still draws it on accounting's. */
(function () {
  function open() {
    if (!requireAdmin()) return;
    renderNavbar('profit-by-month');
    if (typeof renderFlowNav === 'function') renderFlowNav('flow-accounting.html');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open); else open();
})();
