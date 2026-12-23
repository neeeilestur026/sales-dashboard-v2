/* client-hub-history.js — A445 (Neil, 23 Dec 2026) · a client's History tab on the Client hub, for the director.
 *
 * It is the Client tracker's page for one client, inside the client's own card: the quotations, orders and visits on one
 * line of time, and the items quoted to it at more than one price. The three reads are the tracker's (open reads) and run
 * once, when the tab is first opened, so the hub itself is not slowed. The events come from client-rollup.js (crTimeline,
 * crPriceFindings), unchanged; the other roles keep the Client tracker page and never load a row here. */
const CHH = { state: '', data: null, more: {} };

/** A record belongs to the card that carries its name; else to the cards whose name says the same company. */
function chhIndex(cards) {
  const exact = {}, canon = {};
  (cards || []).forEach(c => [c.company].concat(c.names || []).forEach(n => {
    exact[crRawKey(n)] = c.key;
    const k = crCanonKey(n);
    if (k) { canon[k] = canon[k] || []; if (canon[k].indexOf(c.key) < 0) canon[k].push(c.key); }
  }));
  return (name) => { const raw = crRawKey(name); return !raw ? [] : exact[raw] ? [exact[raw]] : canon[crCanonKey(name)] || []; };
}
function chhPick(card, cards, d) {
  const keys = chhIndex(cards), mine = (rows, f) => (rows || []).filter(r => r && keys(r[f]).indexOf(card.key) >= 0);
  const b = { quotations: mine(d.quotations, 'customer'), orders: mine(d.orders, 'customer'), visits: mine(d.visits, 'company') };
  return { b: b, events: crTimeline(b, {}), prices: crPriceFindings(b.quotations) };
}
function chhMoney(n) { return typeof flowMoney === 'function' ? flowMoney(n, 'PHP') : String(n); }
function chhHtml(c) {
  if (CHH.state === 'bad') return '<p class="ch-none">Could not read the history. <button type="button" class="ch-link" data-hist-again>Try again</button></p>';
  if (!CHH.data) return '<p class="ch-none" role="status">Reading the quotations, orders and visits…</p>';
  const p = chhPick(c, CH.cards, CHH.data), n = p.events.length;
  if (!n) return '<p class="ch-none">No quotation, order or visit is recorded for this client yet.</p>';
  const value = p.b.quotations.reduce((s, q) => s + (typeof flowQuotationNet === 'function' ? flowQuotationNet(q) : (parseFloat(q.total) || 0)), 0);
  const sums = chFact('Quotations', p.b.quotations.length + (value ? ' <span class="ch-dim">' + _chE(chhMoney(value)) + '</span>' : '')) + chFact('Sales orders', String(p.b.orders.length)) +
    chFact('Visits', String(p.b.visits.length)) + chFact('Last activity', _chE(chDay(p.events[0].date)));
  const prices = p.prices.length ? '<section class="ch-group"><h4 class="ch-gh">Quoted at more than one price</h4><div class="ch-facts">' + p.prices.slice(0, 6).map(f =>
    '<div class="ch-fact ch-price"><span class="ch-fk">' + _chE(f.item.slice(0, 80)) + '</span><span class="ch-fv">' + _chE(chhMoney(f.low)) + ' to ' + _chE(chhMoney(f.high)) +
    '<span class="ch-fsub">' + _chE(f.quotes.map(x => chDay(x.date)).join(', ')) + '</span></span></div>').join('') + '</div>' +
    '<p class="ch-sub">There may be a good reason: another supplier, a new rate or a bigger quantity.</p></section>' : '';
  const word = { quotation: 'Quotation', sent: 'Sent to the client', visit: 'Visit', order: 'Sales order' };
  const line = (e) => '<li><span class="ch-uday">' + _chE(e.date ? chDay(e.date) : 'No date') + '</span><span class="ch-umain"><span class="ch-ukind">' + _chE(word[e.kind] || e.kind) +
    (e.kind === 'visit' || !e.ref ? '' : ' <span class="ch-dim">' + _chE(e.ref) + '</span>') + (e.value ? ' <span class="ch-hval">' + _chE(chhMoney(e.value)) + '</span>' : '') + '</span>' +
    '<span class="ch-utext">' + _chE((e.kind === 'quotation' ? [e.title === 'Quotation' ? '' : e.title, e.status, e.who] : e.kind === 'visit' ? [e.title === 'Client visit' ? '' : e.title, e.who, e.note.slice(0, 220)]
      : e.kind === 'order' ? [e.quotationNo ? 'from ' + e.quotationNo : 'no quotation recorded'] : [e.who]).filter(Boolean).join(', ')) + '</span></span></li>';
  const cap = CHH.more[c.key] ? n : 20;
  return chGroup('In short', sums, '') + prices + '<section class="ch-group"><h4 class="ch-gh">Everything, newest first</h4><div class="ch-facts"><ul class="ch-upd">' + p.events.slice(0, cap).map(line).join('') + '</ul></div>' +
    (n > cap ? '<p class="ch-sub"><button type="button" class="ch-link" data-hist-all>Show all ' + n + '</button></p>' : '') + '</section>';
}
function chhDraw() {
  const c = CH.cards.find(x => x.key === CH.open), el = _chId('chPanel-history');
  if (c && el) el.innerHTML = chhHtml(c);
}
/** The tab was opened: read once, then draw every client from the same rows. */
async function chhOpen() {
  if (CHH.data || CHH.state === 'busy') return;
  CHH.state = 'busy'; chhDraw();
  const rows = (a) => fetchFlow(a).then(r => { if (!r || r.success === false) throw new Error((r && r.message) || a); return r.data || []; });
  try {
    const [q, s, v] = await Promise.all([rows('getQuotations'), rows('getSalesOrders'), rows('getClientVisits')]);
    CHH.data = { quotations: q, orders: s, visits: v }; CHH.state = '';
  } catch (e) { CHH.state = 'bad'; }
  chhDraw();
}
