/* A452 — the new quotation page's rules (dashboard/js/quote-model.js), and the page and the server agreeing on them.
 *   node tests/flow/quote-model.js */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const { load } = require('./gasload.js');
const GS = path.join(ROOT, 'apps-script', 'FlowAPI.gs');
Object.assign(global, require(path.join(ROOT, 'dashboard/js/sales-lists-model.js')));
const M = require(path.join(ROOT, 'dashboard/js/quote-model.js'));
let n = 0, bad = 0;
const ok = (name, c, got) => { n++; if (!c) bad++; console.log((c ? '  ok   ' : '  FAIL ') + name + (c || got === undefined ? '' : '\n         ' + JSON.stringify(got).slice(0, 700))); };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), a);
const ME = { name: 'Ana Cruz', title: 'Sales Engineer', mobile: '0917 000 0000', email: 'ana@x.test' };
const TODAY = '2026-12-24';

console.log('== 1 · one set of rules ==');
{
  const cut = (f) => { const s = fs.readFileSync(path.join(ROOT, f), 'utf8'), a = s.indexOf('/* A452-SHARED-BEGIN'), b = s.indexOf('/* A452-SHARED-END */'); return a < 0 || b < 0 ? f : s.slice(a, b); };
  const a = cut('apps-script/FlowAPI.gs'), b = cut('dashboard/js/quote-model.js');
  ok('the server and the page carry the same text', a.length > 8000 && a === b, [a.length, b.length]);
}
console.log('== 2 · a pasted block read apart ==');
{
  eq('a plain name stays', M.qmSplit('Hydraulic hose 3/4 in, 2 m'), { name: 'Hydraulic hose 3/4 in, 2 m', brand: '', model: '', specs: [] });
  eq('lines with labels', M.qmSplit('TORQUE WRENCH 3/4 IN\nBrand: Kestrel\nModel No.: KTW-600\n- Range 100 to 600 N.m\n• Accuracy 4%'),
    { name: 'TORQUE WRENCH 3/4 IN', brand: 'Kestrel', model: 'KTW-600', specs: ['Range 100 to 600 N.m', 'Accuracy 4%'] });
  const one = M.qmSplit('Portable Welding Kit Brand: Greenfield Type: Gas Cylinder Capacity: 2 L');
  ok('one long line with labels', one.name === 'Portable Welding Kit' && one.brand === 'Greenfield' && one.specs.length === 2, one);
  eq('starts with a label', M.qmSplit('Product Name: Hand pump\nBrand: Ironwell').name, 'Hand pump');
  eq('a heading line is not a detail', M.qmSplit('Hand pump\nSpecifications:\n700 bar').specs, ['700 bar']);
  ok('a second brand is kept as a detail', M.qmSplit('Kit\nBrand: A\nBrand: B').specs.join() === 'Brand: B');
  ok('qmLong sees it', M.qmLong({ name: 'A\nB' }) && !M.qmLong({ name: 'Torque wrench 3/4 in, 100 to 600 N·m' }));
  const t = M.qmTidy({ name: 'Pump\nBrand: X\n700 bar', brand: 'Typed', model: '', specs: ['700 bar'] });
  eq('tidying never replaces what was typed, nor repeats a detail', [t.name, t.brand, t.specs], ['Pump', 'Typed', ['700 bar']]);
}
const PR = { prNo: 'PR-1', customer: 'Northpoint Mining', clientNo: 'CB-1', plantSite: 'Itogon, Benguet', docJson: JSON.stringify({ rfqNo: 'RFQ 27432', companyAddress: 'Itogon', contactPerson: 'Rosa D', designation: 'Buyer', contactEmail: 'r@n.test' }),
  items: [{ line: 1, itemNo: '40-22-39-6259', itemName: 'Torque wrench 3/4\nBrand: Kestrel\nModel: KTW-600\nAccuracy 4%', qty: 2, finalPrice: 45940, uom: 'pc', origItemNo: '40-22-39-6259', origItemName: 'WRENCH TORQUE 3/4 DR', itemId: 'IT1' },
    { line: 2, itemNo: 'N/A', itemName: 'Hydraulic hose 2 m', qty: 5, finalPrice: 6120, uom: 'pc', origItemNo: '', origItemName: 'Hydraulic hose 2 m', itemId: '' }] };
console.log('== 3 · from a request ==');
{
  const q = M.qmFromPr(M.qmNew(ME, TODAY), PR, PR.items, [{ itemId: 'IT1', brand: 'KESTREL', model: 'KTW-600' }]), a = q.items[0], b = q.items[1];
  eq('client, site and RFQ come with it', [q.customer, q.clientNo, q.plantSite, q.clientRefNo, q.cameBy, q.doc.attention], ['Northpoint Mining', 'CB-1', 'Itogon, Benguet', 'RFQ 27432', 'RFQ', 'Rosa D']);
  eq('each fact in its own place', [a.name, a.ask, a.brand, a.model, a.specs], ['Torque wrench 3/4', 'WRENCH TORQUE 3/4 DR', 'KESTREL', 'KTW-600', ['Accuracy 4%']]);
  ok('the key says which line it is', M.qmStored(q).items.every((i, n) => new RegExp('^LKPR' + (n + 1) + 'Z[A-Z0-9]+$').test(i.lineKey)));
  ok('asked and offered the same: said once', b.ask === '' && b.model === '' && b.code === '', b);
  eq('the price is management\'s', [a.price, a.prPrice, b.price], [45940, 45940, 6120]);
  const p = M.qmPrParams(q, M.qmStored(q));
  ok('nothing changed: no price and no quantity is sent', !/"(price|qty)"/.test(p.edits) && p.items === undefined && !p.extraItems && p.lines === '[1,2]', p.edits);
  a.price = '46,000'; q.items.push(M.qmItem({ name: 'Extra', price: 5 }));
  const p2 = M.qmPrParams(q, M.qmStored(q));
  ok('a changed price is sent, and an added item apart', JSON.parse(p2.edits)[1].price === 46000 && JSON.parse(p2.extraItems).length === 1 && JSON.parse(p2.order).length === 3, p2);
}
/** ids of what stands in the way */
const stops = (q, c) => M.qmChecks(q, Object.assign({ brands: { Kestrel: '1 year' }, client: { vatType: 'VAT-12', places: ['benguet'] }, photo: () => true }, c)).filter((x) => x.lv === 'stop');
const good = () => { const q = M.qmFromPr(M.qmNew(ME, TODAY), PR, PR.items, []); Object.assign(q, { vatOption: 'inclusive' }); Object.assign(q.doc, { delivery: 'Ex stock', payment: '30 days', warranty: '1 year' }); return q; };
console.log('== 4 · the checks ==');
{
  eq('a good one has none', stops(good()).map((x) => x.id), []);
  const e = M.qmNew(ME, TODAY); eq('an empty one', stops(e).map((x) => x.id), ['client', 'items']);
  const one = (name, change, id, c) => { const q = good(); change(q); const s = stops(q, c); ok(name, s.length === 1 && s[0].id.indexOf(id) === 0 && s[0].fix.length > 0, s); return [q, s[0]]; };
  one('no name', (q) => { q.items[0].name = ''; }, 'name:');
  one('no quantity', (q) => { q.items[0].qty = ''; }, 'qty:');
  one('letters in a price', (q) => { q.items[0].price = '12x5'; }, 'price:');
  one('the client\'s code in the model box', (q) => { q.items[0].model = '40-22-39-6259'; }, 'code:');
  one('no RFQ number', (q) => { q.clientRefNo = ''; }, 'rfq');
  one('no tax type on record', (q) => { q.vatOption = ''; }, 'vat', { client: null });
  one('another tax type than the record', (q) => { q.vatOption = 'zero'; }, 'vat');
  one('no delivery time', (q) => { q.doc.delivery = ''; }, 'delivery');
  one('no payment', (q) => { q.doc.payment = ''; }, 'payment');
  one('a brand with no warranty set', (q) => { q.doc.warranty = ''; }, 'warranty');
  one('no title', (q) => { q.doc.sigDesignation = ''; }, 'sign');
  one('broken characters', (q) => { q.items[0].specs = ['Range â€“ 600']; }, 'chars:');
  one('only one option', (q) => { q.items[0].opt = 'A'; }, 'opt1');
  one('no recommended option', (q) => { q.items[0].opt = 'A'; q.items[1].opt = 'B'; }, 'optrec');
  const answer = (name, change, id, c) => {
    const [q, x] = one(name, change, id, c), f = x.fix.filter((k) => k[1] === 'ok')[0];
    ok('  and it can be answered', !!f && (q.doc.ok[f[2]] = f[3], stops(q, c).length === 0), x);
    return q;
  };
  const free = answer('no price', (q) => { q.items[1].price = 0; }, 'free:');
  free.items[1].name = 'Hose\nBrand: Q'; ok('  another problem still shows', stops(free).some((x) => x.id.indexOf('long:') === 0));
  answer('a hire of 1 day', (q) => { M.qmSetKind(q, 'Service'); q.items[1].time = 7; }, 'time:');
  answer('no photo', () => 0, 'photo', { photo: (i) => i.model === 'KTW-600' });
  answer('the site is in another province', (q) => { q.plantSite = 'Mariveles, Bataan'; }, 'site');
  answer('a note left in the text', (q) => { q.doc.note = 'Price TBC'; }, 'note:');
  answer('two warranties', (q) => { q.items[0].specs.push('Warranty: 6 months'); }, 'two');
  answer('no contact', (q) => { q.doc.attention = ''; }, 'contact');
  const q2 = good(); q2.doc.ok = { site: 'Mariveles, Bataan' }; q2.plantSite = 'Davao City'; ok('an answer counts only for the text it answered', stops(q2).map((x) => x.id).join() === 'site');
  const q3 = good(); q3.vatOption = 'zero'; q3.vatReason = 'PEZA'; eq('a reason settles the tax type', stops(q3).length, 0);
  eq('places', [M.qmPlaces('Freeport Zone, Mariveles, Bataan'), M.qmPlaces('Quezon City'), M.qmPlaces('Lucena, Quezon'), M.qmPlaces('Cagayan de Oro')], [['bataan'], ['metro manila'], ['quezon'], ['cagayan de oro']]);
  const old = M.qmOpen(M.qmBase({ customer: 'X', items: [{ itemName: 'Pump', qty: 1, price: 5, lineKey: 'LK1' }] })), now = M.qmOpen(M.qmBase({ customer: 'X', items: [{ itemName: 'Pump', qty: 1, price: 5, lineKey: 'LK1' }] }));
  now.doc.attention = 'Rosa'; eq('a late change is not asked about what the client\'s version already had', M.qmLateChecks(now, old, {}).length, 0);
  now.items[0].qty = 0; eq('  only about what is new', M.qmLateChecks(now, old, {}).map((x) => x.id), ['qty:LK1']);
}
console.log('== 5 · copy, extra items, words ==');
{
  const st = M.qmStored(good()), c = M.qmCopy(st, ME, TODAY, '2026-640');
  ok('a copy starts with no client, request, code or date of the old one', !c.customer && !c.clientRefNo && !c.plantSite && !c.items[0].ask && c.date === TODAY && !c.doc.attention && c.items[0].prPrice === null, c.items[0]);
  ok('  new keys, the same goods', c.items[0].key !== st.items[0].lineKey && c.items[0].name === 'Torque wrench 3/4' && c.items[0].price === 45940);
  ok('  and its prices must be looked at', stops(c).some((x) => x.id === 'old'));
  const x = M.qmExtra(st, TODAY, '2026-640'); ok('extra items: the client stays, the items are empty', x.customer === 'Northpoint Mining' && x.items.length === 0 && x.doc.attention === 'Rosa D');
  eq('a short subject by itself', M.qmSubject(good()), 'Torque wrench 3/4 and 1 more');
  const w = good(); w.doc.warranty = ''; w.items[0].brand = 'Kestrel'; w.items[1].brand = 'Tidemark';
  eq('the warranty follows the brands', M.qmWarranty(w, { kestrel: '1 year', Tidemark: '6 months' }), '1 year (Kestrel); 6 months (Tidemark)');
  eq('stages', [['Draft'], ['Rejected'], ['Pending Admin'], ['Approved'], ['Sent'], ['Sent', 'Waiting'], ['Sent', 'Sent back'], ['Lost']].map((s) => M.qmStage({ status: s[0], revState: s[1] })), ['draft', 'back', 'wait', 'approved', 'sent', 'waitchange', 'sentback', 'closed']);
}
console.log('== 6 · the PDF ==');
{
  const st = M.qmStored(good()), p = M.qmPdfPayload(st, { no: '2026-663-AC', rev: 1, photos: { [st.items[0].lineKey]: 'data:image/png;base64,AA' } });
  ok('design 3, with each fact apart', p.designVersion === 3 && p.rev === 1 && p.items[0].brand === 'Kestrel' && p.items[0].ask && p.items[0].specs.length === 1 && p.items[0].imageDataUrl && !p.items[1].imageDataUrl, p.items[0]);
  const v2 = M.qmOpen(M.qmBase({ customer: 'X', layoutJson: '{"v":2}', items: [{ itemName: 'Pump\n700 bar', qty: 1, price: 5, lineKey: 'LK1' }] }));
  eq('an old quotation keeps its look', M.qmPdfPayload(M.qmStored(v2)).designVersion, 2);
  v2.items[0].brand = 'Ironwell'; eq('  until one of the new facts is used', M.qmPdfPayload(M.qmStored(v2)).designVersion, 3);
  const rec = { pdfLink: 'x', pdfData: JSON.stringify(M.qmPdfData(st)) }; eq('the saved PDF is fresh', M.qmPdfState(rec, st), 'fresh');
  const s2 = JSON.parse(JSON.stringify(st)); s2.docJson = s2.docJson.replace('Ex stock', '6 weeks'); eq('  and stale after another delivery time', M.qmPdfState(rec, s2), 'stale');
}
console.log('== 7 · the page and the server, there and back ==');
{
  const Y = new Date().getFullYear(), who = { actorName: 'Ana Cruz', actorRole: 'sales' };
  const st = { ActivityLog: [], Quotations: [], QuotationItems: [], QuotationVersions: [], Inventory: [], Documents: [], SalesOrders: [], SalesOrderItems: [], Clients: [], ClientAliases: [], FlowSettings: [{ Key: 'requireClientPick', Value: 'off' }],
    PricingRequests: [{ 'PR No': 'PR-1', Date: Y + '-12-20', Customer: 'Northpoint Mining', 'Requested By': 'Ana Cruz', Salesperson: 'Ana Cruz', Status: 'Returned to Sales' }],
    PricingRequestItems: PR.items.map((i) => ({ 'PR No': 'PR-1', Line: i.line, 'Item No': i.itemNo, 'Item Name': i.itemName, Qty: i.qty, 'Final Price': i.finalPrice, UOM: i.uom, 'Orig Item No': i.origItemNo, 'Orig Item Name': i.origItemName, 'Item ID': i.itemId, Included: true })), ClientBook: [], ClientBookLinks: [], ClientBookLog: [], QuotationEmails: [], ItemDetails: [] };
  const c = load(GS, st), call = (action, w, p) => JSON.parse(c._dispatch(Object.assign({ action, flowSecret: 'test-secret' }, w, p || {})).getContent());
  const read = (no) => call('getQuotations', who, {}).data.filter((q) => q.quotationNo === no)[0], day = (x) => String(x).slice(0, 10);
  const same = (name, no, sent) => { const b = M.qmBase(read(no), day), d = M._qmChanges(sent, b); ok(name + ': the server holds what the page sent', d.length === 0, d); const r = M._qmChanges(b, M.qmStored(M.qmOpen(b))); ok('  and opening it changes nothing', r.length === 0, r); return b; };
  const pdf = (no, s) => call('saveQuotationPDF', who, { quotationNo: no, pdfBase64: Buffer.from('%PDF-1.4').toString('base64'), fileName: 'q.pdf', pdfData: JSON.stringify(M.qmPdfData(s)) });

  const send = (q, s) => { const x = M.qmCreate(q, s, 'CR-' + Math.random()); return call(x[0], who, x[1]); };
  const q = good(); q.from = {}; q.clientNo = ''; q.date = Y + '-12-24'; q.budget = true; q.items[0].hide = true; q.items[1].scope = 'Hose\nCouplers'; q.items[0].group = 'Tools'; q.lay.exclusions = 'Import duties'; q.doc.ok = { site: 'x' };
  let s = M.qmStored(q), r = send(q, s);
  ok('made by hand, as a Draft', r.success && read(r.quotationNo).status === 'Draft', r); let b = same('  by hand', r.quotationNo, s);
  ok('  the saved PDF is known to be fresh', pdf(r.quotationNo, s).success && M.qmPdfState(read(r.quotationNo), M.qmBase(read(r.quotationNo), day)) === 'fresh');
  const sub = call('submitQuotationApproval', who, { quotationNo: r.quotationNo }); ok('  and it can go for approval', sub.success, sub);

  const h = good(); h.date = Y + '-12-24'; h.from = {}; h.clientNo = ''; h.items.forEach((i) => { i.key = M.qmKey(); i.prLine = 0; i.prPrice = null; }); M.qmSetKind(h, 'Service'); h.items[0].time = 7; h.items[1].charge = 'Deposit'; h.items[1].basis = 'LOT'; h.items[1].time = ''; h.lay.serviceTerms = 'Client pays fuel';
  s = M.qmStored(h); r = send(h, s); b = same('a hire', r.quotationNo, s);
  ok('  7 days, and no VAT on the deposit', M._qmTotals(b).gross === 45940 * 2 * 7 + 6120 * 5 && M._qmTotals(b).vatBase === 45940 * 14, M._qmTotals(b));
  ok('  the total is the server\'s', read(r.quotationNo).total === M._qmTotals(b).gross, read(r.quotationNo).total);

  const p = M.qmFromPr(M.qmNew(ME, Y + '-12-24'), PR, PR.items, []); p.vatOption = 'inclusive'; Object.assign(p.doc, { delivery: 'Ex stock', payment: '30 days', warranty: '1 year' }); p.items[0].specs = ['Accuracy 4%', 'Steel case']; p.items.reverse();
  s = M.qmStored(p); r = send(p, s);
  ok('from a request', r.success, r); same('  from the request, lines in another order', r.quotationNo, s);
  pdf(r.quotationNo, s); eq('  management\'s own prices need one approval', call('submitQuotationApproval', who, { quotationNo: r.quotationNo }).status, 'Pending Management');

  // a quotation the old page made: no page facts, only the PDF's own
  st.Quotations.push({ 'Quotation No': Y + '-500-AC', Date: Y + '-11-02', Customer: 'Bayside', Status: 'Sent', 'Created By': 'Ana Cruz', Salesperson: 'Ana Cruz', Subject: '', 'Discount %': 5, 'Layout JSON': '{"template":"full","photos":true,"blocks":{"scope":false,"exclusions":true,"options":false},"scope":"kept but off","exclusions":"Duties","options":"","v":2}',
    'PDF Link': 'https://x', 'PDF Data JSON': JSON.stringify({ v: 1, doc: { attention: 'Leo', validity: '30 days', delivery: '1-3 weeks', payment: '30 days', warranty: '1 year', sigName: 'Ana Cruz', descMode: 'long' }, vatOption: 'exclusive' }) });
  st.QuotationItems.push({ 'Quotation No': Y + '-500-AC', 'Item No': 'RC-258', 'Item Name': 'CYLINDER\nBrand: Ironwell\n25 tons', 'Quoted Qty': 2, 'Quoted Price': 100, 'Line Total': 200, UOM: 'PC(S)' });
  c._ROWS_MEMO = null; b = M.qmBase(read(Y + '-500-AC'), day); const o = M.qmOpen(b);
  ok('an old quotation opens with no change', M._qmChanges(b, M.qmStored(o)).length === 0, M._qmChanges(b, M.qmStored(o)));
  o.doc.attention = 'Mia'; r = call('saveQuotationChange', who, Object.assign(M.qmParams(M.qmStored(o)), { quotationNo: Y + '-500-AC', ifRev: 0, preview: true }));
  ok('a new contact on it is one small change', r.success && !r.big && r.changes.length === 1 && r.changes[0].k === 'contact', r);
  o.items[0].price = 95; r = call('saveQuotationChange', who, Object.assign(M.qmParams(M.qmStored(o)), { quotationNo: Y + '-500-AC', ifRev: 0, preview: true }));
  ok('a new price goes to management', r.success && r.big && r.changes[0].k === 'price' && r.total === 180.5, r);
  ok('the page lists the same changes as the server', JSON.stringify(M._qmChanges(b, M.qmStored(o))) === JSON.stringify(r.changes));
}
console.log('\n' + n + ' checks, ' + bad + ' FAILED'); process.exit(bad ? 1 : 0);
