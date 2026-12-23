/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   month-check.js — A331. The page. Every rule lives in month-check-model.js.

   What accounting reviews before closing a month: anything recorded twice, invoices and receivables
   that do not meet, billing above the order, a missing VAT type, EWT that is not what the customer's
   rate gives, EWT without its 2307, balances left half-paid, every save that went through with a
   reason, and any demo record in the live data. Read-only: it lists, a person corrects.

   getMonthCheck is a secured read, so it goes through Flask (postFlow), which says who is asking.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */

let mcSession = null;
let mcData = null;

const mcE = (v) => flowEsc(v);
const mcM = (v) => flowMoney(v, 'PHP');
const MC_WHERE = {   // where each kind of record is corrected
  duplicateReceivables: 'flow-ar-aging.html', duplicatePayments: 'flow-collections.html',
  invoiceNoReceivable: 'flow-invoices.html', receivableNoInvoice: 'flow-ar-aging.html',
  overBilled: 'flow-invoices.html', invoiceVatMissing: 'flow-invoices.html', orderVatMissing: 'flow-sales-orders.html', ewtOff: 'flow-collections.html',
  no2307: 'flow-collections.html', partialOld: 'flow-ar-aging.html', overrides: '', demo: '',
  // A426 H4
  deliveredNotInvoiced: 'flow-invoices.html', beyondReceived: 'flow-sales-orders.html', costVsPO: 'flow-sales-orders.html',
  provisional: 'flow-sales-orders.html', shipmentsOpen: 'flow-shipments.html', legacyOpen: 'flow-sales-orders.html',
  // A432 — the review lists (all months)
  clientsToComplete: 'flow-clients.html', customersNotInMaster: 'flow-clients.html', sameClient: 'flow-clients.html',
  stockNoCost: 'flow-inventory.html', stockDupNumbers: 'flow-inventory.html', invoiceZeroCost: 'flow-invoices.html',
  invoiceCostAbovePrice: 'flow-invoices.html', receivablesOdd: 'flow-ar-aging.html', paidNoRef: 'flow-payment-requests.html',
  poNoSO: 'flow-purchase-orders.html', receivingNoPO: 'flow-receiving.html', deliveredNotInvoicedOld: 'flow-invoices.html'
};
/* A432 — 5.9: records to review across ALL months (getReviewLists, FlowAPI 210). Read-only: each says where it is
   corrected. Rows before the cutover are labelled history by the server, so old migrated rows do not read as new mistakes. */
const MC_REVIEW = [
  ['clientsToComplete', 'Clients to complete', 'Missing VAT type, terms, TIN, EWT rate or address. Orders and payments are checked against these.'],
  ['customersNotInMaster', 'Names not on the Clients list', 'Used on orders, invoices or receivables but matching no client. Add the client, or merge the name (Clients page, Not on the list).'],
  ['sameClient', 'One client listed twice', 'Two rows on the Clients list read as one company. Merge one into the other on the Clients page.'],
  ['stockNoCost', 'Stock with no cost', 'Invoicing these books no cost of goods, so profit reads too high. Enter the cost or receive the goods against their PO.'],
  ['stockDupNumbers', 'Item numbers used twice', 'Two items share a number, so a line can land on the wrong one. Give one of them its own number.'],
  ['invoiceZeroCost', 'Invoices with no cost of goods', 'A stock line on these invoices was costed at zero.'],
  ['invoiceCostAbovePrice', 'Cost above the sale', 'The cost of goods booked is more than the sale. Check the cost or the price.'],
  ['receivablesOdd', 'Receivables to check', 'A negative amount, or no due date, so aging and follow-ups cannot place them.'],
  ['paidNoRef', 'Paid with no reference or value date', 'The bank reference (or cheque or voucher number) and the date the money left say what paid them. New ones cannot be marked paid without both.'],
  ['poNoSO', 'POs with no sales order and no purpose', 'Nothing says what these were bought for. New POs state a purpose.'],
  ['receivingNoPO', 'Receivings with no PO', 'Nothing says what was ordered or what it cost. Most are the migrated history.'],
  ['deliveredNotInvoicedOld', 'Delivered, not invoiced (old way)', 'Marked Delivered with no invoice. Bill them, or correct the status.']
];
let mcReview = null;

document.addEventListener('DOMContentLoaded', async () => {
  mcSession = requireOversight();
  if (!mcSession) return;
  renderNavbar('flow-month-check');
  document.getElementById('mcRefresh').addEventListener('click', () => load());
  document.getElementById('mcPrint').addEventListener('click', () => window.print());
  document.getElementById('mcMonth').addEventListener('change', (e) => { mcPicked = e.target.value; render(); });
  await load();
});

async function load() {
  const body = document.getElementById('mcBody');
  body.innerHTML = '<div class="dr-empty">Loading…</div>';
  if (typeof _flowConfigured !== 'function' || !_flowConfigured()) {
    body.innerHTML = '<div class="dr-empty">Process Flow backend is not configured.</div>';
    return;
  }
  let live = false;
  try { live = await flowVersionAtLeast(169); } catch (e) { live = false; }
  if (!live) {
    body.innerHTML = '<div class="mc-banner">The Month check needs FlowAPI 169. Paste FlowAPI.gs into Apps Script, deploy it, then reload this page.</div>';
    document.getElementById('mcMeta').textContent = '';
    return;
  }
  try {
    let at210 = false;
    try { at210 = await flowVersionAtLeast(210); } catch (e) { at210 = false; }
    const [r, rv] = await Promise.all([postFlow('getMonthCheck', {}),
      at210 ? postFlow('getReviewLists', {}).catch(() => null) : Promise.resolve(null)]);   // A432 — side by side, one wait
    if (!r || !r.success) throw new Error((r && r.message) || 'Could not load the month check.');
    mcData = r;
    mcReview = rv && rv.success ? rv : null;
  } catch (e) {
    body.innerHTML = `<div class="mc-banner bad">${mcE(e.message)}</div>`;
    return;
  }
  fillMonths();
  const orLink = document.getElementById('mcOrderRec');   // A426
  if (orLink) orLink.hidden = !(mcSession.role === 'director' || mcData.o2c);
  render();
}

let mcPicked = null;   // the month the user chose ('' = the whole ledger); null until they choose

function fillMonths() {
  const sel = document.getElementById('mcMonth');
  const months = mcMonths(mcData);
  const label = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  sel.innerHTML = months.map(m => `<option value="${mcE(m)}">${mcE(label(m))}</option>`).join('') +
    '<option value="">The whole ledger</option>';
  // First visit: the last month that has ended, since that is the one being closed.
  const thisMonth = flowToday().slice(0, 7);
  sel.value = mcPicked !== null && (mcPicked === '' || months.indexOf(mcPicked) >= 0)
    ? mcPicked : (months.find(m => m < thisMonth) || months[0] || '');
}

function render() {
  if (!mcData) return;
  const month = document.getElementById('mcMonth').value;
  const res = monthCheck(mcData, month, flowToday());
  const when = month ? new Date(month + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) : 'The whole ledger';
  document.getElementById('mcMeta').textContent =
    `${when} · ${res.total ? res.total + (res.total === 1 ? ' thing' : ' things') + ' to look at' : 'nothing to look at'}` +
    (res.asOf ? ` · balances as of ${flowDate(res.asOf)}` : '');

  const banner = res.safeguards ? '' :
    '<div class="mc-banner bad">The safeguards are switched off (FlowSettings: safeguards = off), so saves are not being checked. Switch them back on once the reason for turning them off has passed.</div>';
  document.getElementById('mcBody').innerHTML = banner + indexHtml(res.checks, 'Checks') + res.checks.filter(c => c.items.length).map(sectionHtml).join('') + reviewHtml();
}

/* A446 — Neil, 23 Dec 2026: only what has something to look at is listed. The checks that found nothing are one line that
   opens to their names, so it can still be seen that they ran. */
function indexHtml(checks, label) {
  const hits = checks.filter(c => c.items.length), clear = checks.filter(c => !c.items.length);
  return (hits.length ? `<ul class="mc-index" aria-label="${mcE(label)}">${hits.map(c => `
    <li class="hit"><a href="#mc-${mcE(c.key)}"><span>${mcE(c.title)}</span><span class="n">${c.items.length}</span></a></li>`).join('')}</ul>` : '') +
    (clear.length ? `<details class="mc-clear"><summary>${clear.length === checks.length ? 'All ' + checks.length + ' checks found nothing' : clear.length + (clear.length === 1 ? ' check' : ' checks') + ' found nothing'}</summary>
    <ul>${clear.map(c => `<li id="mc-${mcE(c.key)}"><b>${mcE(c.title)}</b><span>${mcE(c.why)}</span></li>`).join('')}</ul></details>` : '');
}

/* A432 — the review lists, after the month's checks: their own index, the same sections, not filtered by month. */
function reviewHtml() {
  if (!mcReview || !mcReview.lists) return '';
  const checks = MC_REVIEW.map(([key, title, why]) => ({ key, title, why, items: mcReview.lists[key] || [] }));
  const n = checks.reduce((t, c) => t + c.items.length, 0);
  const cut = mcReview.cutover ? new Date(mcReview.cutover + 'T00:00:00').toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return `<div class="mc-group" id="mc-review"><h2 class="mc-group-t">Records to review <span class="c">${n || 'none'}</span></h2>
    <p class="mc-why">All months, not only the one picked above. Read-only: nothing here changes a record.${cut ? ` Rows dated before ${mcE(cut)} are marked history (the migrated records).` : ''}</p></div>` + indexHtml(checks, 'Records to review') + checks.filter(c => c.items.length).map(sectionHtml).join('');
}

function sectionHtml(c) {
  const where = MC_WHERE[c.key];
  const n = c.items.length;
  const head = `<h2>${mcE(c.title)} <span class="c">${n}</span></h2>
    <p class="mc-why">${mcE(c.why)}${where ? ` Correct it on <a href="${mcE(where)}">${mcE(pageName(where))}</a>.` : ''}</p>`;
  const isOv = c.key === 'overrides' || !c.items.some(it => it.amount != null);   // A432 — lists with no amounts drop the column
  const rows = c.items.map(it => `<tr>
      <td>${mcE(it.ref)}</td>
      <td>${mcE(it.customer)}</td>
      <td class="when">${mcE(it.date)}</td>
      ${isOv ? '' : `<td class="num">${it.amount == null ? '' : mcM(it.amount)}</td>`}
      <td class="detail${c.key === 'overrides' ? ' reason' : ''}">${mcE(it.detail)}</td></tr>`).join('');
  const sum = isOv ? '' : c.items.reduce((t, it) => t + (Number(it.amount) || 0), 0);
  return `<section class="mc-sec" id="mc-${mcE(c.key)}">${head}
    <div class="mc-wrap"><table class="flow-table mc-table"><thead><tr>
      <th>${c.key === 'overrides' ? 'Record' : 'Ref'}</th><th>${c.key === 'overrides' ? 'Who' : (c.key in MC_PARTY ? MC_PARTY[c.key] : 'Customer')}</th><th>Date</th>${isOv ? '' : '<th class="num">Amount</th>'}<th>${c.key === 'overrides' ? 'What and why' : 'What to look at'}</th>
    </tr></thead><tbody>${rows}</tbody>
    ${isOv ? '' : `<tfoot><tr><td colspan="3">${n} listed</td><td class="num">${mcM(sum)}</td><td></td></tr></tfoot>`}
    </table></div></section>`;
}

const MC_PARTY = { stockNoCost: 'Item', stockDupNumbers: 'Item', paidNoRef: 'Paid to', poNoSO: 'Supplier', receivingNoPO: 'Supplier',
  clientsToComplete: '', customersNotInMaster: '', sameClient: '' };   // A432 — what the second column holds
function pageName(href) {
  return { 'flow-ar-aging.html': 'AR Aging', 'flow-collections.html': 'Collections', 'flow-invoices.html': 'Invoices', 'flow-sales-orders.html': 'Sales Orders',
    'flow-clients.html': 'Clients', 'flow-inventory.html': 'Inventory', 'flow-payment-requests.html': 'Payment Requests',
    'flow-purchase-orders.html': 'Purchase Orders', 'flow-receiving.html': 'Receiving', 'flow-shipments.html': 'Shipments' }[href] || href;
}
