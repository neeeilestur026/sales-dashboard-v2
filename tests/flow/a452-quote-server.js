/* A452 — the server side of the new quotation page (FlowAPI 217): the number, who may change what, a PDF before approval,
 * one approval for management's exact prices, and late changes as Rev 1, Rev 2.   node tests/flow/a452-quote-server.js */
const path = require('path');
const { load } = require('./gasload.js');
const GS = path.join(__dirname, '..', '..', 'apps-script', 'FlowAPI.gs');
let n = 0, bad = 0;
const ok = (name, c, got) => { n++; if (!c) bad++; console.log((c ? '  ok   ' : '  FAIL ') + name + (c || got === undefined ? '' : '\n         ' + JSON.stringify(got).slice(0, 700))); };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), a);
const ANA = { actorName: 'Ana Cruz', actorRole: 'sales' }, BEN = { actorName: 'Ben Diaz', actorRole: 'sales' }, ADM = { actorName: 'Ada Lim', actorRole: 'admin' },
  MG = { actorName: 'Mia Tan', actorRole: 'management' }, DIR = { actorName: 'Dan Uy', actorRole: 'director' }, ACC = { actorName: 'Ace Ong', actorRole: 'accounting' };
const Y = new Date().getFullYear();
const PDF = Buffer.from('%PDF-1.4 x').toString('base64');
function setup(extra) {
  const st = Object.assign({ ActivityLog: [], Quotations: [], QuotationItems: [], QuotationVersions: [], Inventory: [], Documents: [], SalesOrders: [], SalesOrderItems: [], Clients: [], ClientAliases: [],
    FlowSettings: [{ Key: 'requireClientPick', Value: 'off' }], PricingRequests: [], PricingRequestItems: [], ClientBook: [], ClientBookLinks: [], ClientBookLog: [], QuotationEmails: [], ItemDetails: [] }, extra || {});
  const c = load(GS, st);
  const call = (action, who, p) => JSON.parse(c._dispatch(Object.assign({ action, flowSecret: 'test-secret' }, who, p || {})).getContent());
  const row = no => st.Quotations.find(q => q['Quotation No'] === no);
  const lines = no => st.QuotationItems.filter(q => q['Quotation No'] === no);
  return { st, c, call, row, lines };
}
const item = (k, name, qty, price, more) => Object.assign({ lineKey: k, itemNo: 'N/A', itemName: name, qty, price, uom: 'pc' }, more || {});
const DOC = { address: 'Batangas', attention: 'Ana R', designation: 'Buyer', email: 'a@x.test', validity: '30 days', delivery: '6 weeks', payment: '30 days', warranty: '1 year', sigName: 'Ana Cruz' };
const base = (more) => Object.assign({ customer: 'Northfield Power', date: Y + '-01-04', subject: 'Gauge', autoNumber: true, status: 'Draft', createdBy: 'Ana Cruz', discountPct: 0, vatOption: 'inclusive',
  docJson: JSON.stringify(DOC), layoutJson: JSON.stringify({ template: 'full', itemScopes: [{ k: 'LKA', br: 'ACME', md: 'PG-1', sp: ['Dial 100 mm'] }], v: 3 }), items: JSON.stringify([item('LKA', 'Pressure gauge', 10, 4850)]) }, more || {});
const pdf = (s, no, who, data) => s.call('saveQuotationPDF', who || ANA, { quotationNo: no, pdfBase64: PDF, fileName: no + '.pdf', pdfData: JSON.stringify(data || {}) });
/** a quotation taken all the way to Sent */
function sent(s, more) {
  const no = s.call('createQuotation', ANA, base(more)).quotationNo;
  pdf(s, no); s.call('submitQuotationApproval', ANA, { quotationNo: no });
  if (s.row(no).Status === 'Pending Admin') s.call('approveQuotation', ADM, { quotationNo: no, acknowledgeDeviation: true });
  s.call('approveQuotation', MG, { quotationNo: no, acknowledgeDeviation: true });
  s.call('sendQuotation', ANA, { quotationNo: no });
  return no;
}

console.log('== 1 · the number ==');
{
  const old = (no, who) => ({ 'Quotation No': no, Customer: 'X', Status: 'Sent', 'Created By': who, Salesperson: who, Date: Y + '-01-02' });
  const s = setup({ Quotations: [old(Y + '-661-AC-APEX', 'Ana Cruz'), old(Y + '-662-GL', 'Gerald Lucena'), old(Y + '-6200-KPB', 'Kimberlyn Blones'), old((Y - 1) + '-900-ZZ', 'Ana Cruz')] });
  eq('suggestQuotationNo leaves the 62xx numbers out', s.call('suggestQuotationNo', ANA).seq, 663);
  const a = s.call('createQuotation', ANA, base());
  eq('the next number, with the rep\'s own initials', a.quotationNo, Y + '-663-AC');
  eq('another rep\'s, made by admin for them', s.call('createQuotation', ADM, base({ salesperson: 'Gerald Lucena', createdBy: 'Ada Lim' })).quotationNo, Y + '-664-GL');
  eq('a rep with no quotation yet: the first letters', s.call('createQuotation', { actorName: 'Mikaella Chloe Rufino', actorRole: 'sales' }, base({ createdBy: 'Mikaella Chloe Rufino' })).quotationNo, Y + '-665-MCR');
  const dup = s.call('createQuotation', ANA, base({ autoNumber: undefined, quotationNo: Y + ' - 663 ac' }));
  ok('spaces and capitals do not make a second number', !dup.success && dup.existing === Y + '-663-AC', dup);
  eq('a rep\'s quotation is theirs, whatever the page says', s.call('createQuotation', ANA, base({ salesperson: 'Ben Diaz' })) && s.st.Quotations[s.st.Quotations.length - 1].Salesperson, 'Ana Cruz');
  const e = setup(); eq('an empty year starts at 001', e.call('createQuotation', ANA, base()).quotationNo, Y + '-001-AC');
}
console.log('== 2 · figures that are not figures ==');
{
  const s = setup(), tryIt = (it, d) => s.call('createQuotation', ANA, base({ items: JSON.stringify([it]), discountPct: d === undefined ? 0 : d }));
  ok('"12,500" is 12500', tryIt(item('LKA', 'G', 2, '12,500')).success && s.st.QuotationItems[0]['Quoted Price'] === 12500 && s.st.QuotationItems[0]['Line Total'] === 25000, s.st.QuotationItems[0]);
  [[item('LKA', 'G', -1, 5), 0, 'a minus quantity'], [item('LKA', 'G', 0, 5), 0, 'quantity 0'], [item('LKA', 'G', 1, -5), 0, 'a minus price'], [item('LKA', 'G', 1, '12x5'), 0, 'letters in a price'], [item('LKA', 'G', 1, 5), 150, 'a 150% discount'],
   [item('LKA', '', 1, 5, { itemNo: '' }), 0, 'an item with no name']].forEach(x => ok(x[2] + ' is refused', tryIt(x[0], x[1]).success === false));
  ok('a free item (price 0) is allowed', tryIt(item('LKA', 'G', 1, 0)).success);
  eq('nothing was written for the refused ones', s.st.Quotations.length, 2);
}
console.log('== 3 · whose quotation it is ==');
{
  const s = setup(), no = s.call('createQuotation', ANA, base()).quotationNo;
  const tries = [['updateQuotation', { quotationNo: no, items: JSON.stringify([item('LKA', 'G', 1, 1)]) }], ['updateQuotation', { quotationNo: no, salesperson: 'Ben Diaz' }], ['updateQuotation', { quotationNo: no, layoutJson: '{}' }],
    ['deleteQuotation', { quotationNo: no }], ['saveQuotationPDF', { quotationNo: no, pdfBase64: PDF }], ['submitQuotationApproval', { quotationNo: no }]];
  tries.forEach(t => ok('another rep is refused: ' + t[0], s.call(t[0], BEN, t[1]).success === false));
  ok('nothing moved', s.row(no).Salesperson === 'Ana Cruz' && s.lines(no)[0]['Quoted Price'] === 4850 && !s.row(no)['PDF Link'], s.row(no));
  ok('the owner may not hand it to someone else', s.call('updateQuotation', ANA, { quotationNo: no, salesperson: 'Ben Diaz' }).success === false && s.row(no).Salesperson === 'Ana Cruz');
  ok('  sending her own name is fine', s.call('updateQuotation', ANA, { quotationNo: no, salesperson: 'Ana Cruz' }).success);
  ok('admin may', s.call('updateQuotation', ADM, { quotationNo: no, salesperson: 'Ben Diaz' }).success && s.row(no).Salesperson === 'Ben Diaz');
  ok('and it is Ben\'s now', s.call('updateQuotation', BEN, { quotationNo: no, subject: 'B' }).success);
  ok('a PDF for a quotation that is not there says so', s.call('saveQuotationPDF', ANA, { quotationNo: 'NOPE', pdfBase64: PDF }).success === false);
  s.call('updateQuotation', BEN, { quotationNo: no, vatOption: 'zero', vatReason: 'PEZA client', budget: 'Yes', cameBy: 'Viber', docJson: '{"attention":"Q"}' });
  eq('the page\'s own cells are saved', ['VAT Option', 'VAT Reason', 'Budget', 'Came By', 'Doc JSON'].map(h => s.row(no)[h]), ['zero', 'PEZA client', 'Yes', 'Viber', '{"attention":"Q"}']);
  const g = s.call('getQuotations', BEN, {}).data[0];
  eq('and read back', [g.vatOption, g.budget, g.cameBy, g.rev, g.revState, g.change === undefined], ['zero', 'Yes', 'Viber', 0, '', true]);
}
console.log('== 4 · no PDF, no approval, no sending (A401) ==');
{
  const s = setup(), no = s.call('createQuotation', ANA, base()).quotationNo;
  let r = s.call('submitQuotationApproval', ANA, { quotationNo: no });
  ok('submitting without a PDF is refused', !r.success && r.needsPdf && s.row(no).Status === 'Draft', r);
  s.row(no).Status = 'Pending Management';
  ok('so is approving', s.call('approveQuotation', MG, { quotationNo: no }).needsPdf === true);
  s.row(no).Status = 'Approved';
  ok('and sending', s.call('sendQuotation', ANA, { quotationNo: no }).needsPdf === true);
  s.row(no).Status = 'Draft';
  const mark = s.c._qmStamp(s.c._quoStored(s.row(no)));
  pdf(s, no, ANA, { stamp: { mark } });
  ok('with its PDF it goes', s.call('submitQuotationApproval', ANA, { quotationNo: no }).status === 'Pending Admin');
  s.lines(no)[0]['Duration'] = 30; s.lines(no)[0]['Rate Basis'] = 'DAYS';
  ok('a hire time changed after the PDF is seen', /does not match/.test(s.call('approveQuotation', ADM, { quotationNo: no }).message));
}
console.log('== 5 · from a request: one approval for management\'s own prices ==');
{
  const PR = { 'PR No': 'PR-1', Customer: 'Northfield Power', Status: 'Returned to Sales', 'Requested By': 'Ana Cruz', Salesperson: 'Ana Cruz', 'Doc JSON': '{}' };
  const li = (l, no, name, price) => ({ 'PR No': 'PR-1', Line: l, 'Item No': no, 'Item Name': name, Qty: 1, UOM: 'pc', Included: true, 'Final Price': price, 'Orig Item Name': 'asked ' + name });
  const mk = () => setup({ PricingRequests: [Object.assign({}, PR)], PricingRequestItems: [li(1, 'N/A', 'Gauge', 100), li(2, 'N/A', 'Valve', 200), li(3, 'V-9', 'Hose', 300)] });
  let s = mk(), r = s.call('createQuotationFromPR', ANA, Object.assign(base({ items: undefined }), { prNo: 'PR-1', edits: JSON.stringify({ 1: { itemName: 'Pressure gauge 100 mm', qty: 4, lineKey: 'LKPR1Zab' }, 2: { lineKey: 'LKPR2Zcd' }, 3: { lineKey: 'LKPR3Zef' } }), order: JSON.stringify(['LKPR3Zef', 'LKPR1Zab', 'LKPR2Zcd']) }));
  ok('created with the next number', r.success && r.quotationNo === Y + '-001-AC', r);
  eq('the lines in the page\'s order, reworded, at management\'s price', s.lines(r.quotationNo).map(x => [x['Line Key'], x['Item Name'], x['Quoted Qty'], x['Quoted Price']]), [['LKPR3Zef', 'Hose', 1, 300], ['LKPR1Zab', 'Pressure gauge 100 mm', 4, 100], ['LKPR2Zcd', 'Valve', 1, 200]]);
  pdf(s, r.quotationNo);
  eq('exact prices: straight to management', s.call('submitQuotationApproval', ANA, { quotationNo: r.quotationNo }).status, 'Pending Management');
  ok('management approves, with nothing to confirm', s.call('approveQuotation', MG, { quotationNo: r.quotationNo }).status === 'Approved');
  const other = (label, over, want) => {
    const t = mk(), q = t.call('createQuotationFromPR', ANA, Object.assign(base({ items: undefined }), { prNo: 'PR-1' }, over));
    pdf(t, q.quotationNo); t.call('submitQuotationApproval', ANA, { quotationNo: q.quotationNo });
    const a = t.call('approveQuotation', ADM, { quotationNo: q.quotationNo });
    ok(label, t.row(q.quotationNo).Status === 'Pending Admin' && a.needsConfirm === 'prDeviation' && want.test(a.message), [t.row(q.quotationNo).Status, a]);
  };
  other('a reworded item at another price is caught', { edits: JSON.stringify({ 1: { itemName: 'Something else', price: 80 } }) }, /Something else 100\.00 → 80\.00/);
  other('an added item is caught', { extraItems: JSON.stringify([item('LKX', 'Extra bolt', 1, 5)]) }, /Extra bolt 5\.00 \(not on the request\)/);
  other('a discount is caught', { discountPct: 50 }, /a discount of 50%/);
  s = mk(); r = s.call('createQuotationFromPR', ADM, Object.assign(base({ items: undefined }), { prNo: 'PR-1' }));
  eq('made by admin, it is the request\'s rep\'s', [s.row(r.quotationNo).Salesperson, r.quotationNo], ['Ana Cruz', Y + '-001-AC']);
  s = setup(Object.assign({ FlowSettings: [{ Key: 'quoteOneApproval', Value: 'off' }] }, { PricingRequests: [Object.assign({}, PR)], PricingRequestItems: [li(1, 'N/A', 'Gauge', 100)] }));
  r = s.call('createQuotationFromPR', ANA, Object.assign(base({ items: undefined }), { prNo: 'PR-1' })); pdf(s, r.quotationNo);
  eq('the switch puts two approvals back', s.call('submitQuotationApproval', ANA, { quotationNo: r.quotationNo }).status, 'Pending Admin');
}
console.log('== 6 · take back ==');
{
  const s = setup(), no = s.call('createQuotation', ANA, base()).quotationNo; pdf(s, no); s.call('submitQuotationApproval', ANA, { quotationNo: no });
  ok('another rep cannot', s.call('takeBackQuotation', BEN, { quotationNo: no }).success === false);
  ok('the rep can: it is a draft again', s.call('takeBackQuotation', ANA, { quotationNo: no }).status === 'Draft' && s.row(no).Status === 'Draft');
  ok('nothing left to take back', s.call('takeBackQuotation', ANA, { quotationNo: no }).success === false);
}
console.log('== 7 · a small change after sending ==');
{
  const s = setup(), no = sent(s), at = s.row(no)['Sent At'];
  eq('it was sent', [s.row(no).Status, s.row(no).Rev || 0], ['Sent', 0]);
  const ch = { quotationNo: no, ifRev: 0, docJson: JSON.stringify(Object.assign({}, DOC, { attention: 'Bo Reyes' })), clientRefNo: 'RFQ-9', pdfBase64: PDF, fileName: 'r1.pdf', pdfData: '{"n":1}', media: '["Photo of Pressure gauge"]' };
  let r = s.call('saveQuotationChange', ANA, Object.assign({}, ch, { preview: true, pdfBase64: undefined }));
  ok('preview says what would happen and writes nothing', r.preview && !r.big && r.changes.length === 3 && r.rev === 1 && !s.st.QuotationVersions.length, r);
  ok('without the PDF nothing is saved', s.call('saveQuotationChange', ANA, Object.assign({}, ch, { pdfBase64: '' })).success === false && !s.st.QuotationVersions.length);
  ok('another rep is refused', s.call('saveQuotationChange', BEN, ch).success === false);
  r = s.call('saveQuotationChange', ANA, ch);
  ok('saved at once as Rev 1, ready to send', r.success && r.applied && r.rev === 1 && s.row(no).Status === 'Approved' && s.row(no).Rev === 1 && JSON.parse(s.row(no)['Doc JSON']).attention === 'Bo Reyes' && s.row(no)['Client Ref No'] === 'RFQ-9', [r, s.row(no)]);
  ok('the follow-up clock is not restarted', String(s.row(no)['Sent At']) === String(at) && !!at);
  const v = s.call('getQuotationVersions', ANA, { quotationNo: no }).data;
  eq('the history: what the client had, and what changed', v.map(x => [x.rev, x.state, !!x.pdfLink, x.changes.length]), [[1, 'Current', true, 3], [0, 'Past', true, 0]]);
  ok('the old version can be read again, whole', v[1].quote.items[0].price === 4850 && JSON.parse(v[1].quote.docJson).attention === 'Ana R');
  ok('another rep cannot read it', s.call('getQuotationVersions', BEN, { quotationNo: no }).success === false);
  ok('an old page is told so', s.call('saveQuotationChange', ANA, Object.assign({}, ch, { ifRev: 0 })).stale === true);
  ok('nothing changed = nothing saved', s.call('saveQuotationChange', ANA, { quotationNo: no, ifRev: 1, pdfBase64: PDF }).unchanged === true && s.st.QuotationVersions.length === 2);
  ok('it is sent again', s.call('sendQuotation', ANA, { quotationNo: no }).status === 'Sent');
}
console.log('== 8 · a change of money after sending ==');
{
  const s = setup(), no = sent(s);
  s.call('setQuotationResult', ANA, { quotationNo: no, result: 'pending', followUpVia: 'Call', followUpDate: Y + '-01-05', followUpStatus: 'Waiting for reply' });
  const ch = { quotationNo: no, ifRev: 0, items: JSON.stringify([item('LKA', 'Pressure gauge', 12, 4600), item('LKB', 'Valve', 1, 900)]), pdfBase64: PDF, fileName: 'r1.pdf', pdfData: '{"n":2}', reason: 'Client asked' };
  let r = s.call('saveQuotationChange', ANA, ch);
  ok('it waits for management', r.success && !r.applied && r.rev === 1 && s.row(no)['Rev State'] === 'Waiting', r);
  ok('what the client has still counts', s.row(no).Status === 'Sent' && s.lines(no).length === 1 && s.lines(no)[0]['Quoted Price'] === 4850 && (s.row(no).Rev || 0) === 0);
  const g = s.call('getQuotations', MG, {}).data[0];
  ok('management sees old and new', g.change && g.change.rev === 1 && g.change.state === 'Waiting' && g.change.changes.some(x => /Price of Pressure gauge/.test(x.what) && x.from === '4,850.00' && x.to === '4,600.00') && !g.change.quote, g.change);
  ok('admin does not answer it', s.call('approveQuotation', ADM, { quotationNo: no }).success === false);
  ok('nor the director (as today)', s.call('approveQuotation', DIR, { quotationNo: no }).success === false);
  r = s.call('saveQuotationChange', ANA, Object.assign({}, ch, { items: JSON.stringify([item('LKA', 'Pressure gauge', 12, 4500)]) }));
  eq('changed again before the answer: the first one is replaced', s.st.QuotationVersions.map(v => v.State), ['Replaced', 'Waiting']);
  ok('an approval of the one that was replaced is refused', s.call('approveQuotation', MG, { quotationNo: no, versionId: s.st.QuotationVersions[0]['Version Id'] }).stale === true);
  ok('sent back: the rep is told why, the client\'s version stands', s.call('rejectQuotation', MG, { quotationNo: no, reason: 'Too low' }).revState === 'Sent back' && s.row(no).Status === 'Sent' && s.call('getQuotations', ANA, {}).data[0].change.note === 'Too low');
  r = s.call('saveQuotationChange', ANA, Object.assign({}, ch, { items: JSON.stringify([item('LKA', 'Pressure gauge', 12, 4700)]) }));
  r = s.call('approveQuotation', MG, { quotationNo: no });
  ok('approved once, by management: it is the record', r.success && r.rev === 1 && s.row(no).Status === 'Approved' && s.row(no).Rev === 1 && s.row(no)['Rev State'] === '' && s.lines(no)[0]['Quoted Price'] === 4700 && s.row(no).Total === 56400, [r, s.row(no)]);
  ok('it is a new offer: not sent yet, no follow-up result', !s.row(no)['Sent At'] && !s.row(no).Result && s.row(no)['Approved By'] === 'Mia Tan');
  eq('four rows of history, nothing deleted', s.st.QuotationVersions.map(v => v.State).sort(), ['Current', 'Past', 'Replaced', 'Replaced']);
  ok('  the reason it was sent back is kept', s.st.QuotationVersions.some(v => v.Note === 'Too low'));
  s.call('sendQuotation', ANA, { quotationNo: no });
  s.call('saveQuotationChange', ANA, { quotationNo: no, ifRev: 1, discountPct: 5, pdfBase64: PDF, pdfData: '{}' });
  ok('taken back: the sent version still counts', s.call('takeBackQuotation', ANA, { quotationNo: no }).success && s.row(no)['Rev State'] === '' && s.row(no).Status === 'Sent' && (s.row(no)['Discount %'] || 0) === 0);
  s.call('saveQuotationChange', ANA, { quotationNo: no, ifRev: 1, vatOption: 'zero', pdfBase64: PDF, pdfData: '{}' });
  s.call('closeQuotation', ANA, { quotationNo: no, outcome: 'Lost' });
  ok('closing the quotation closes the change too', s.row(no)['Rev State'] === '' && s.st.QuotationVersions.every(v => v.State !== 'Waiting'));
  ok('a closed quotation says to open it first', /Open it again first/.test(s.call('saveQuotationChange', ANA, { quotationNo: no, discountPct: 1, pdfBase64: PDF }).message));
}
console.log('== 9 · already ordered ==');
{
  const s = setup(), no = sent(s);
  s.st.SalesOrders.push({ 'SO No': 'PO-77', 'Quotation No': no, Status: 'Processing', Customer: 'Northfield Power' });
  const r = s.call('saveQuotationChange', ANA, { quotationNo: no, discountPct: 5, pdfBase64: PDF });
  ok('it stays as the client accepted it', !r.success && r.locked && /PO-77/.test(r.message), r);
  ok('the old Revise too', s.call('reviseQuotation', ANA, { quotationNo: no }).success === false && s.row(no).Status === 'Sent');
}
console.log('== 10 · the old page keeps working, and keeps history ==');
{
  const s = setup(), no = sent(s);
  ok('another rep cannot reopen it', s.call('reviseQuotation', BEN, { quotationNo: no }).success === false);
  ok('new terms in a new PDF of a sent quotation are refused', (function () { s.row(no)['PDF Data JSON'] = JSON.stringify({ doc: DOC }); const r = pdf(s, no, ANA, { doc: Object.assign({}, DOC, { payment: '180 days', warranty: '10 years' }) }); return !r.success && /payment, warranty/.test(r.message); })());
  ok('the same terms again are fine', pdf(s, no, ANA, { doc: Object.assign({}, DOC, { attention: 'Zed' }) }).success);
  ok('Revise keeps the version the client has', s.call('reviseQuotation', ANA, { quotationNo: no, reason: 'x' }).status === 'Draft' && s.st.QuotationVersions.length === 1 && s.row(no).Rev === 1);
  ok('and it can no longer be deleted', s.call('deleteQuotation', ANA, { quotationNo: no }).success === false && !!s.row(no));
  s.call('updateQuotation', ANA, { quotationNo: no, items: JSON.stringify([item('LKA', 'Pressure gauge', 10, 4000)]) });
  pdf(s, no); s.call('submitQuotationApproval', ANA, { quotationNo: no }); s.call('approveQuotation', ADM, { quotationNo: no }); s.call('approveQuotation', MG, { quotationNo: no });
  const v = s.call('getQuotationVersions', MG, { quotationNo: no }).data;
  ok('approved, it is Rev 1 in the history with what changed', v.length === 2 && v[0].state === 'Current' && v[0].rev === 1 && v[0].changes.some(c => c.k === 'price'), v.map(x => [x.state, x.changes]));
  const d = s.call('createQuotation', ANA, base()).quotationNo;
  ok('a plain draft is still deleted by its owner', s.call('deleteQuotation', ANA, { quotationNo: d }).success);
}
console.log('== 11 · what the page reads ==');
{
  const s = setup({ ClientBook: [{ 'Client No': 'CB-1', Company: 'Northfield Power', Key: '', Owner: 'Ana Cruz' }, { 'Client No': 'CB-2', Company: 'Ben Client', Key: '', Owner: 'Ben Diaz' }],
    Clients: [{ Customer: 'Northfield Power', 'Default VAT Type': 'VAT-0', 'Payment Terms': '60 days', TIN: '123-456', 'EWT Rate': 1 }, { Customer: 'Ben Client', 'Payment Terms': '30 days' }] });
  s.st.ClientBook.forEach(r => { r.Key = s.c._canonKey(r.Company); });
  const a = s.call('getQuoteForm', ANA), m = s.call('getQuoteForm', MG);
  eq('a rep gets their own clients\' tax type and terms', a.clients, [{ clientNo: 'CB-1', company: 'Northfield Power', vatType: 'VAT-0', terms: '60 days' }]);
  ok('never a TIN or a withholding rate', !/123-456|EWT|tin/i.test(JSON.stringify(a)));
  eq('management gets all', m.clients.length, 2);
  ok('HR has no quotation page', s.call('getQuoteForm', { actorName: 'H', actorRole: 'hr' }).success === false);
  ok('a rep does not set a warranty', s.call('saveBrandWarranty', ANA, { brand: 'RAD', warranty: '1 year' }).success === false);
  s.call('saveBrandWarranty', DIR, { brand: 'RAD', warranty: '1 Year against factory defects' }); s.call('saveBrandWarranty', ADM, { brand: 'CEJN', warranty: '6 months' });
  eq('the director and admin do, as typed', s.call('getQuoteForm', ANA).brands, { RAD: '1 Year against factory defects', CEJN: '6 months' });
  s.call('saveBrandWarranty', ADM, { brand: 'rad', warranty: '' });
  eq('a blank takes the brand off', s.call('getQuoteForm', ANA).brands, { CEJN: '6 months' });
}
console.log('== 12 · lead generation, brochures, who made it ==');
{
  const s = setup(), LG = { actorName: 'Lea Go', actorRole: 'leadgen' };
  ok('lead generation reads the quotation page', s.call('getQuoteForm', LG).success);
  const r = s.call('createQuotation', LG, base({ createdBy: '', salesperson: '' })), no = r.quotationNo;
  ok('and makes a quotation that is theirs', r.success && s.row(no).Salesperson === 'Lea Go' && s.row(no)['Created By'] === 'Lea Go', [r, s.row(no)]);
  ok('a rep does not change it', s.call('updateQuotation', ANA, { quotationNo: no, subject: 'x' }).success === false);
  s.st.Documents.push({ 'Doc ID': 'D1', Module: 'Quotation', 'Ref No': no, 'Doc Type': 'Brochure', 'File Name': 'a.pdf', 'Drive ID': 'F1' }, { 'Doc ID': 'D2', Module: 'Quotation', 'Ref No': no, 'Doc Type': 'Item Photo', 'File Name': 'photo-LKA.jpg', 'Drive ID': 'F2' });
  const b = s.call('getQuotationPhotos', LG, { quotationNo: no, kind: 'Brochure' }), p = s.call('getQuotationPhotos', LG, { quotationNo: no });
  const names = (x) => JSON.stringify([x.data, x.failed || x.missing || x.errors || x.message]);
  ok('brochures and photos are read apart', !/photo-LKA/.test(names(b)) && !/a\.pdf/.test(names(p)), [names(b), names(p)]);
}
console.log('\n' + n + ' checks, ' + bad + ' FAILED');
process.exit(bad ? 1 : 0);
