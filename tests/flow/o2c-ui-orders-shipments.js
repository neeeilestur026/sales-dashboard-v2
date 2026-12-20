/* A426 — the order-to-collection screens on Sales Orders and Shipment Monitoring, and the cost sheet (front end).
 *
 * Run:  node tests/flow/o2c-ui-orders-shipments.js
 *
 * The screens live in js/flow-o2c-orders.js, which the two pages fetch only when the read says the switch is on.
 * Pinned here:
 *   0. Off is unchanged: no `o2c` on the read → the file is never fetched and the lists render as before; on, an
 *      old-way order differs only by its "Old way" tag. The cost sheet of any other order opens exactly as before.
 *   1. A new order: its status worked out (no picker in the edit form), "View costs", a Deliveries link, and the
 *      order sheet's per-line table (ordered, purchased, shipped, received, delivered, invoiced, collected).
 *   2. Deliveries: who may record or void, the form's prefill, its payload, the same clientRef on a reason resend.
 *   3. Shipments: the status worked out and read-only, the filter, the add form's payload, the edit payload
 *      (updateShipment reads `items`, not `lines`), void and delete for the director or admin only.
 *   4. The cost sheet of a new order is a read-out: no Save, one line saying why; a refused save turns into it.
 *   5. The pages read what FlowAPI.gs really returns, and what they send it is accepted (gasload).
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { load, call } = require(path.join(__dirname, 'gasload.js'));

const D = path.join(__dirname, '..', '..', 'dashboard') + '/';
const read = f => fs.readFileSync(D + f, 'utf8');
let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e).slice(0, 900))); } };
const sec = t => console.log('\n' + t);

/* ── a stub DOM: elements by id, enough for the functions under test ── */
function mkEl(id, extra) {
  const cls = new Set();
  return Object.assign({
    id, tag: '', value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, hidden: false, disabled: false, children: [],
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: () => {} },
    addEventListener() {}, setAttribute() {}, getAttribute: () => null, focus() {}, remove() {}, closest: () => null,
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; },
    querySelector: () => null, querySelectorAll: () => [], parentNode: null
  }, extra || {});
}
function sandbox(files, opts) {
  opts = opts || {};
  const els = {}, created = [], scripts = [], posts = [];
  (opts.ids || []).forEach(i => { els[i] = mkEl(i); });
  const ctx = {
    console, Math, JSON, Date, Promise, Number, String, Array, Object, isNaN, parseFloat, Set,
    setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, scrollTo() {},
    document: {
      getElementById: id => els[id] || null,
      addEventListener() {},
      querySelector: sel => (opts.query && opts.query(sel, false)) || null,
      querySelectorAll: sel => (opts.query && opts.query(sel, true)) || [],
      createElement: tag => { const e = mkEl(''); e.tag = tag; created.push(e); return e; },
      head: mkEl('head', { appendChild(c) {
        scripts.push(c.src);
        if (opts.serveScripts) { vm.runInContext(read(c.src), ctx, { filename: c.src }); if (c.onload) c.onload(); }
        else if (c.onerror) c.onerror();
        return c;
      } }),
      body: mkEl('body', { contains: () => true }),
      documentElement: mkEl('html')
    },
    localStorage: { getItem: k => (k === 'session' ? JSON.stringify(ctx.__session || {}) : null), setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    location: { search: '', href: '' }, navigator: {},
    hxMayDelete: () => String((ctx.__session || {}).role) !== 'accounting', hxNum: v => parseFloat(v) || 0,
    __session: opts.session || { role: 'admin', name: 'Gayle Admin' }, __data: {}, __posts: posts
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/flow-api.js'), ctx, { filename: 'flow-api.js' });
  vm.runInContext('fetchFlow = function (a, p) { var d = __data[a]; return Promise.resolve(typeof d === "function" ? d(p) : (d || { success: true, data: [] })); };' +
                  'postFlow = function (a, p) { __posts.push({ action: a, params: p }); var r = __data["post:" + a]; return Promise.resolve(typeof r === "function" ? r(p) : (r || { success: true, message: "ok" })); };', ctx);
  files.forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
  return { ctx, els, created, scripts, posts, run: src => vm.runInContext(src, ctx) };
}
const tick = () => new Promise(r => setImmediate(r));

/* ── sample rows, shaped like getSalesOrders / getShipments ── */
const LEGACY = [
  { soNo: 'SO-L1', quotationNo: 'Q-1', date: '2026-11-02', customer: 'ACME', status: 'Delivered', total: 1000, supplierType: 'Local',
    items: [{ itemNo: 'A', itemName: 'Pump', qty: 1, price: 1000 }] },
  { soNo: 'SO-L2', quotationNo: '', date: '2026-10-02', customer: 'Bolt Co', status: 'Open', total: 500, supplierType: 'International', items: [] }
];
const NEWROW = { soNo: 'SO-N', quotationNo: 'Q-9', date: '2027-01-05', customer: 'ACME', status: 'Partly delivered', statusSaved: 'Open',
  statusComputed: true, orderWay: 'new', total: 10000, supplierType: 'Local', items: [{ itemId: 'ITM-1', itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 10, price: 1000 }] };
const LIST_IDS = ['listContainer', 'soSearch', 'soYear', 'soMonth', 'soCustomer', 'soFilterMeta'];

function soPage(o2c, rows, session) {
  const files = ['js/hx-list.js', 'js/flow-sales-orders.js'].concat(o2c ? ['js/flow-o2c-orders.js'] : []);
  const p = sandbox(files, { ids: LIST_IDS, session });
  p.ctx.__rows = rows;
  p.run(`soList = __rows; soViewer = ${session && session.role === 'management'}; soO2c = ${!!o2c}; renderSOs();`);
  return p.els.listContainer.innerHTML;
}

function part0() {
  sec('0 · off is unchanged');
  const off = soPage(false, LEGACY);
  ok('the list renders with the switch off', /SO-L1/.test(off) && /SO-L2/.test(off));
  ok('  and carries nothing of A426: no way tag, no worked-out status, no Deliveries link',
     !/New way|Old way|o2c-st|>Deliveries</.test(off), off.match(/New way|Old way|o2c-st|>Deliveries</));
  const on = soPage(true, LEGACY.map(s => Object.assign({ orderWay: 'legacy' }, s)));
  ok('with it on, old-way orders get an "Old way" tag', (on.match(/>Old way</g) || []).length === 2);
  ok('  the tag says who can move it (A429)', /title="Recorded the old way, as before\. The director can move it to the new way before its first invoice: Reports → Order recording\.">Old way</.test(on));
  const stripped = on.replace(/ <span class="flow-badge" title="Recorded the old way, as before[^"]*">Old way<\/span>/g, '');
  ok('  and nothing else: without the tag the list is byte for byte the switched-off list', stripped === off);
}

/** loadSOs as the page runs it; the stub head "serves" a script by running it, as the browser would (part 5). */
async function runLoad(o2c) {
  const p = sandbox(['js/hx-list.js', 'js/flow-sales-orders.js'], { ids: LIST_IDS, serveScripts: true });
  p.ctx.__data.getSalesOrders = Object.assign({ success: true, data: LEGACY.map(s => Object.assign({}, s, o2c ? { orderWay: 'legacy' } : {})) }, o2c ? { o2c: true } : {});
  await p.run('loadSOs()');
  return { scripts: p.scripts, o2c: p.run('soO2c'), html: p.els.listContainer.innerHTML };
}

function part1() {
  sec('1 · a new order in the list and the edit form');
  const html = soPage(true, [Object.assign({ orderWay: 'legacy' }, LEGACY[0]), NEWROW]);
  const rowN = html.split('<tr').find(r => /SO-N/.test(r)) || '';   // A432 — rows carry a class now
  const rowL = html.split('<tr').find(r => /SO-L1/.test(r)) || '';
  const ACTS = (read('js/flow-sales-orders.js').match(/function soItemActs\(s\) \{[\s\S]*?\n\}/) || [''])[0];   // A432 — the order window's actions
  ok('the new order shows its worked-out status, not the saved one', /o2c-st[^"]*" title="Worked out[^"]*">Partly delivered</.test(rowN) && !/>Open</.test(rowN), rowN.slice(0, 600));
  ok('  a "New way" tag', />New way</.test(rowN));
  ok('  "View costs" (its cost sheet is a read-out); a Deliveries link in its window, for a new-way order only', />View costs</.test(rowN) &&
     /soIsNew\(s\) \? `<button[^`]*>Deliveries<\/button>` : ''/.test(ACTS));
  ok('the old-way order keeps "Costs", its own status badge and no Deliveries link', />Costs</.test(rowL) && /b-status-delivered/.test(rowL) && !/>Deliveries</.test(rowL));

  // the edit form: the status picker gives way to the status as worked out, and comes back for any other order
  const sel = mkEl('status', { style: {} });
  sel.parentNode = mkEl('statusCell');
  const p = sandbox(['js/flow-o2c-orders.js'], { ids: [] });
  p.els.status = sel;
  p.ctx.__s = NEWROW;
  p.run('o2cStatusField(null)');
  ok('an old order never builds the read-out (the form is untouched)', sel.parentNode.children.length === 0 && sel.style.display === undefined);
  p.run('o2cStatusField(__s)');
  const note = sel.parentNode.children[0];
  ok('a new order hides the picker and shows the worked-out status', sel.style.display === 'none' && note && /Partly delivered/.test(note.innerHTML) && note.style.display === '');
  p.els.o2cStatusRead = note;
  p.run('o2cStatusField(null)');
  ok('  reset: the picker is back and the read-out hidden', sel.style.display === '' && note.style.display === 'none');
  const src = read('js/flow-sales-orders.js');
  ok('editSO sets the picker from statusSaved for a new order (updateSalesOrder ignores a typed one)',
     /\(soIsNew\(s\) \? s\.statusSaved : s\.status\) \|\| 'Open'/.test(src) && /if \(soO2c\) o2cStatusField\(s\);/.test(src));
}

function part1b() {
  sec('1b · the order sheet: where each line is, and the cost');
  const p = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'accounting' } });
  p.ctx.__o = { success: true, soNo: 'SO-N', orderWay: 'new', o2c: true, status: 'Partly delivered',
    lines: [{ itemId: 'ITM-1', itemNo: 'HP-1', itemName: 'Hydraulic pump', ordered: 10, price: 1000, purchased: 10, shipped: 6, received: 6, delivered: 2, invoiced: 12, collected: 1110 }],
    cost: { purchase: 200, duties: 0, delivery: 50, other: 0, bank: 25, bankTotal: 50, deliveryToClient: 300, fx: 12.5, sales: 2000, estimated: 0, received: 600, cogs: 575, provisional: true },
    receipts: [{ mrNo: 'MR-1', poNo: 'PO-1', date: '2027-01-10', currency: 'USD', fcValue: 100, rate: 56.25, rateFrom: 'typed', costPHP: 5625, status: '' }] };
  const lines = p.run('o2cLinesHtml(__o)');
  const heads = (lines.match(/<th[^>]*>([^<]+)<\/th>/g) || []).map(h => h.replace(/<[^>]+>/g, ''));
  ok('the per-line table has the seven stages', JSON.stringify(heads) === JSON.stringify(['Item', 'Ordered', 'Purchased', 'Shipped', 'Received', 'Delivered', 'Invoiced', 'Collected']), heads);
  ok('  each count in its column, collected in pesos', /<td class="num"[^>]*>10<\/td>/.test(lines) && />6<\/td>/.test(lines) && />2<\/td>/.test(lines) && /₱1,110\.00/.test(lines));
  ok('  a count above the order is marked, not hidden', /color:var\(--hx-warn\);" title="More than the 10 ordered">12</.test(lines));
  const cost = p.run('o2cCostHtml(__o)');
  ok('the cost read-out: total cost and gross profit from the records', /Total cost[\s\S]*₱575\.00/.test(cost) && /Gross profit[\s\S]*₱1,425\.00/.test(cost));
  ok('  forex kept apart, provisional said, receipts listed with their rate', /Forex loss of ₱12\.50/.test(cost) && /provisional/.test(cost) && /MR-1/.test(cost) && /56\.25.*entered at receiving/.test(cost));
  ok('  no cost block for an old order (cost is null)', p.run('o2cCostHtml({ cost: null })') === '');
}

async function part2() {
  sec('2 · deliveries');
  const dels = [
    { drNo: 'DR-1', soNo: 'SO-N', date: '2027-01-12', receivedBy: 'J. Cruz', deliveryCost: 300, status: 'Delivered', signedOnFile: true, invoices: ['INV-9'], items: [{ itemName: 'Hydraulic pump', qty: 2 }] },
    { drNo: 'DR-2', soNo: 'SO-N', date: '2027-01-14', receivedBy: 'M. Reyes', deliveryCost: 0, status: 'Delivered', signedOnFile: false, invoices: [], items: [{ itemName: 'Hydraulic pump', qty: 1 }] },
    { drNo: 'DR-3', soNo: 'SO-N', date: '2027-01-15', receivedBy: '', deliveryCost: 0, status: 'Void', voidReason: 'Keyed twice by mistake', signedOnFile: false, invoices: [], items: [] }
  ];
  const order = { lines: [{ itemId: 'ITM-1', itemNo: 'N/A', itemName: 'Hydraulic pump', ordered: 10, received: 6, delivered: 3 },
                          { itemId: 'ITM-2', itemNo: 'N/A', itemName: 'Gauge', ordered: 2, received: 0, delivered: 0 }] };
  const rowOf = (html, dr) => (html.split('<tr data-i=').find(r => r.indexOf('<strong>' + dr + '</strong>') >= 0) || '');
  const acc = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'accounting' } });
  acc.ctx.__d = dels; acc.ctx.__o = order;
  const h = acc.run('o2cDeliveriesHtml(__d, __o)');
  ok('accounting may record a delivery', /onclick="o2cDeliveryForm\(true\)">Record a delivery</.test(h));
  ok('  and void one not yet invoiced, but not one an invoice bills', /o2cVoidDelivery\(1\)/.test(rowOf(h, 'DR-2')) && !/o2cVoidDelivery/.test(rowOf(h, 'DR-1')));
  ok('  the signed receipt: on file, or missing with Attach', /On file/.test(rowOf(h, 'DR-1')) && /Missing[\s\S]*>Attach</.test(rowOf(h, 'DR-2')));
  ok('  billed on INV-9; a void delivery shows its reason and no Void', /INV-9/.test(rowOf(h, 'DR-1')) && /Keyed twice by mistake/.test(rowOf(h, 'DR-3')) && !/o2cVoidDelivery\(2\)/.test(h));
  const mg = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'management' } });
  mg.run('flowSetViewerOnly(true)');
  mg.ctx.__d = dels; mg.ctx.__o = order;
  const hm = mg.run('o2cDeliveriesHtml(__d, __o)');
  ok('management (a viewer here) sees the list and documents, nothing to record or void', /DR-2/.test(hm) && !/Record a delivery|o2cVoidDelivery|>Attach</.test(hm) && />Documents</.test(hm));
  ok('no deliveries: a plain empty line', /No deliveries yet/.test(acc.run('o2cDeliveriesHtml([], __o)')));

  const fill = l => acc.run('o2cDeliverFill(' + JSON.stringify(l) + ')');
  ok('the form fills what is left to deliver, up to what has come in', fill({ ordered: 10, received: 6, delivered: 3 }) === 3 && fill({ ordered: 10, received: 20, delivered: 0 }) === 10);
  ok('  nothing received or all delivered: 0 (typing more asks the reason on the server)', fill({ ordered: 2, received: 0, delivered: 0 }) === 0 && fill({ ordered: 5, received: 5, delivered: 5 }) === 0);
  const form = acc.run('o2cDeliveryFormHtml(__o)');
  ok('  the form: a quantity per line, the DR number optional, received by, the day (today), the cost',
     (form.match(/class="o2cDq"/g) || []).length === 2 && /value="3"/.test(form) && /id="o2cDrNo"/.test(form) && /id="o2cDrBy"/.test(form) &&
     new RegExp('id="o2cDrDate" value="' + acc.run('flowToday()') + '"').test(form) && /id="o2cDrCost"/.test(form));

  const pay = (f) => acc.run('o2cDeliveryPayload("SO-N", ' + JSON.stringify(f) + ', __o.lines, "CR-1")');
  const good = pay({ drNo: ' DR-77 ', date: '2027-01-20', receivedBy: 'J. Cruz', deliveryCost: '450', notes: 'gate 2', qty: ['3', '0'] });
  ok('the payload: only lines going out, the typed DR number, cost as a number, the clientRef',
     good.payload && good.payload.soNo === 'SO-N' && good.payload.drNo === 'DR-77' && good.payload.deliveryCost === 450 && good.payload.clientRef === 'CR-1' &&
     JSON.stringify(JSON.parse(good.payload.items)) === JSON.stringify([{ itemId: 'ITM-1', itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 3 }]), good);
  ok('  blank DR number and cost: the server numbers it, cost 0', (r => r.payload.drNo === '' && r.payload.deliveryCost === 0)(pay({ date: '2027-01-20', receivedBy: 'x', qty: ['1', ''] })));
  ok('  refused before sending: nothing going out, a negative quantity, no day, no one who received it, a negative cost',
     /how many/.test(pay({ date: '2027-01-20', receivedBy: 'x', qty: ['0', ''] }).error) && /below zero/.test(pay({ date: '2027-01-20', receivedBy: 'x', qty: ['-1', '2'] }).error) &&
     /day/.test(pay({ date: '', receivedBy: 'x', qty: ['1'] }).error) && /who received/.test(pay({ date: '2027-01-20', receivedBy: ' ', qty: ['1'] }).error) &&
     /cost cannot/.test(pay({ date: '2027-01-20', receivedBy: 'x', deliveryCost: '-5', qty: ['1'] }).error));

  // a rule broken: the reason dialog, then the SAME payload (same clientRef) with overrideReason
  acc.run('flowWithReason = function (res, resend) { return res && res.needsReason ? resend({ overrideReason: "Straight from the supplier to site" }) : res; };');
  let n = 0;
  acc.ctx.__data['post:createDelivery'] = () => (++n === 1 ? { success: false, needsReason: 'deliveredBeforeReceived', problems: [] } : { success: true, drNo: 'DR-77' });
  acc.ctx.__pl = good.payload;
  const res = await acc.run('o2cSave("createDelivery", __pl)');
  const [a, b] = acc.posts;
  ok('a delivery that needs a reason is sent again with the same clientRef and the reason', res.success && acc.posts.length === 2 && a.params.clientRef === 'CR-1' &&
     b.params.clientRef === 'CR-1' && b.params.overrideReason === 'Straight from the supplier to site' && b.params.items === a.params.items, acc.posts);
}

function part3() {
  sec('3 · shipments');
  const p = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'admin' } });
  const st = s => p.run('o2cShipStatus(' + JSON.stringify(s) + ')');
  ok('a new order’s shipment shows its status as worked out', /b-open[^"]*" title="Worked out from the PO[^"]*">In transit</.test(st({ status: 'In transit' })));
  ok('  a void one says why in its title', /title="Void: Supplier cancelled the lot">Void</.test(st({ status: 'Void', voidReason: 'Supplier cancelled the lot' })));
  ok('the filter matches "In Transit" to "In transit" once the switch is on', p.run('o2cShipStatusIs({ status: "In transit" }, "In Transit")') && !p.run('o2cShipStatusIs({ status: "Arrived" }, "In Transit")'));
  const merged = p.run('o2cShipLinesMerge([{ itemId: "ITM-1", itemName: "Hydraulic pump", qty: 4 }], [{ itemId: "ITM-1", itemName: "Hydraulic pump", ordered: 10 }, { itemId: "ITM-2", itemNo: "G-2", itemName: "", ordered: 2 }])');
  ok('the shipment’s lines first, then the order’s others at 0', JSON.stringify(merged) === JSON.stringify([
    { itemId: 'ITM-1', itemName: 'Hydraulic pump', qty: 4, ordered: 10 }, { itemId: 'ITM-2', itemName: 'G-2', qty: 0, ordered: 2 }]), merged);

  const sp = f => p.run('o2cShipPayload(' + JSON.stringify(f) + ', [{ itemId: "ITM-1", itemName: "Hydraulic pump" }, { itemId: "ITM-2", itemName: "Gauge" }], "CR-S")');
  const g = sp({ soNo: 'SO-N', poNo: 'PO-1', mode: 'AIR', etd: '2027-01-02', eta: '2027-01-09', awb: '123', forwarder: 'DHL', remarks: '', qty: ['6', '0'] });
  ok('the add form’s payload is createShipment’s, items as JSON, with a clientRef', g.payload && g.payload.soNo === 'SO-N' && g.payload.poNo === 'PO-1' &&
     g.payload.forwarder === 'DHL' && g.payload.clientRef === 'CR-S' && JSON.stringify(JSON.parse(g.payload.items)) === JSON.stringify([{ itemId: 'ITM-1', itemName: 'Hydraulic pump', qty: 6 }]), g);
  ok('  refused before sending: no order, an ETA before the ETD, nothing on it',
     /sales order/.test(sp({ soNo: '', qty: ['1'] }).error) && /ETA is before/.test(sp({ soNo: 'SO-N', etd: '2027-01-09', eta: '2027-01-02', qty: ['1'] }).error) && /what is on/.test(sp({ soNo: 'SO-N', qty: ['0', ''] }).error));

  // the edit payload: no status, forwarder, and the lines as `items` (what updateShipment reads)
  const vals = { shMode: 'SEA', shEtd: '2027-01-02', shEta: '2027-01-20', shAwb: 'AWB-1', shPrincipal: 'Pumps Inc', shRemarks: 'r', o2cShFwd: 'Kerry' };
  Object.keys(vals).forEach(k => { p.els[k] = mkEl(k, { value: vals[k] }); });
  const inputs = [mkEl('', { value: '5' }), mkEl('', { value: '0' })];
  const p2 = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'admin' }, query: (sel, all) => (all && sel === '#o2cShLines .o2cShQ' ? inputs : null) });
  Object.keys(vals).forEach(k => { p2.els[k] = mkEl(k, { value: vals[k] }); });
  p2.run('O2CS.lines = [{ itemId: "ITM-1", itemName: "Hydraulic pump" }, { itemId: "ITM-2", itemName: "Gauge" }]');
  const hp = p2.run('o2cShipHeaderPayload("SHM-9")');
  ok('the edit payload sends no status, the forwarder, and the lines as items', !('status' in hp) && hp.forwarder === 'Kerry' && hp.mode === 'SEA' && !('lines' in hp) &&
     JSON.stringify(JSON.parse(hp.items)) === JSON.stringify([{ itemId: 'ITM-1', itemName: 'Hydraulic pump', qty: 5 }]), hp);

  // void and delete: the director or admin, never accounting; nothing for an old order's shipment
  const timeline = (role, row) => {
    let box = null;
    const grid = mkEl('grid');
    const acts = mkEl('acts', { parentNode: { insertBefore: b => { box = b; } } });
    grid.nextElementSibling = acts;
    const t = sandbox(['js/flow-o2c-orders.js'], { session: { role }, query: (sel) => (sel === '#shTlBody .sh-editgrid' ? grid : null) });
    t.els.shStatusEdit = mkEl('shStatusEdit', { parentNode: mkEl('cell') });
    t.els.shRemarks = mkEl('shRemarks', { parentNode: mkEl('remCell') });
    t.ctx.__row = row;
    t.run('o2cShipTimeline(__row)');
    return { box: box ? box.innerHTML : '', statusCell: t.els.shStatusEdit.parentNode.innerHTML, grid };
  };
  const NEWSHIP = { shipmentId: 'SHM-9', soNo: 'SO-N', poNo: 'PO-1', orderWay: 'new', status: 'Paid', statusComputed: true, forwarder: 'Kerry', lines: [{ itemId: 'ITM-1', itemName: 'Hydraulic pump', qty: 5 }] };
  const adm = timeline('admin', NEWSHIP), acc = timeline('accounting', NEWSHIP);
  ok('admin may void and delete a new order’s shipment', /o2cShipVoid\(\)/.test(adm.box) && /o2cShipDelete\(\)/.test(adm.box));
  ok('  accounting may add one but neither void nor delete', !/o2cShipVoid|o2cShipDelete/.test(acc.box) && /Add another shipment for SO-N/.test(acc.box));
  ok('  the status is read-only, as worked out (no picker)', /o2c-st[^>]*>Paid</.test(adm.statusCell) && !/<select/.test(adm.statusCell));
  ok('  forwarder and PO join the details', adm.grid.children.some(c => /id="o2cShFwd"[^>]*value="Kerry"/.test(c.innerHTML)) && adm.grid.children.some(c => /value="PO-1" disabled/.test(c.innerHTML)));
  const voided = timeline('admin', Object.assign({}, NEWSHIP, { status: 'Void', voidReason: 'Supplier cancelled the lot' }));
  ok('  a void shipment says so, offers no Void again (Delete stays: the server decides)', /This shipment is void: Supplier cancelled the lot/.test(voided.box) && !/o2cShipVoid\(\)/.test(voided.box) && /o2cShipDelete/.test(voided.box));
  const legacy = timeline('admin', Object.assign({}, NEWSHIP, { orderWay: 'legacy', statusComputed: undefined }));
  ok('an old order’s shipment is left exactly as rendered', legacy.box === '' && legacy.statusCell === '' && legacy.grid.children.length === 0);

  // the list on the page: off unchanged; on, an old-way list differs in nothing
  const shPage = (o2c, rows, extra) => {
    const t = sandbox(['js/hx-list.js', 'js/flow-shipments.js'].concat(o2c ? ['js/flow-o2c-orders.js'] : []), { ids: ['shList', 'shSearch', 'shStatus', 'shMeta'] });
    t.els.shStatus.value = (extra && extra.filter) || '';
    t.ctx.__rows = rows;
    t.run(`shList = __rows; shO2c = ${!!o2c}; renderShipments();`);
    return t.els.shList.innerHTML;
  };
  const OLD = [{ shipmentId: 'SHM-1', soNo: 'SO-L1', customer: 'ACME', status: 'In Transit', supplierKind: 'local', progress: { done: 2, total: 13 } },
               { shipmentId: 'SHM-2', soNo: 'SO-L2', customer: 'Bolt', status: 'Pending', supplierKind: 'intl', progress: { done: 0, total: 25 } }];
  const offList = shPage(false, OLD);
  ok('shipments, switch off: the list as before', /SHM-1/.test(offList) && !/o2c-st|New way/.test(offList));
  ok('  switch on with only old-way shipments: byte for byte the same', shPage(true, OLD.map(s => Object.assign({ orderWay: 'legacy' }, s))) === offList);
  const onList = shPage(true, OLD.concat([NEWSHIP]).map(s => Object.assign({ orderWay: 'legacy' }, s)));
  const newRow = onList.split('<tr>').find(r => /SHM-9/.test(r)) || '';
  ok('  a new order’s shipment: worked-out status, PO, forwarder and lines under its number, a New way tag',
     /o2c-st[^>]*>Paid</.test(newRow) && /PO PO-1 · Kerry · 5 × Hydraulic pump/.test(newRow) && />New way</.test(newRow), newRow.slice(0, 500));
  ok('  the filter finds "In transit" by "In Transit"', /SHM-1/.test(shPage(true, OLD.concat([Object.assign({}, NEWSHIP, { status: 'In transit' })]), { filter: 'In Transit' })) &&
     /SHM-9/.test(shPage(true, OLD.concat([Object.assign({}, NEWSHIP, { status: 'In transit' })]), { filter: 'In Transit' })));
  const src = read('js/flow-shipments.js');
  ok('shSaveHeader: an old order’s shipment still sends its typed status; a new one sends o2cShipHeaderPayload',
     /\(shO2c && o2cShipIsNew\(id\)\) \? o2cShipHeaderPayload\(id\) : \{\s*shipmentId: id,\s*mode: document\.getElementById\('shMode'\)\.value, status: document\.getElementById\('shStatusEdit'\)\.value/.test(src));
  const kpi = read('flow-shipments.html');
  ok('the Pending KPI counts a new order’s Ordered and Paid, and is unchanged otherwise', /s\.statusComputed \? \(st\(s\) === 'ordered' \|\| st\(s\) === 'paid'\) : st\(s\) === 'pending'/.test(kpi));
}

async function part4() {
  sec('4 · the cost sheet of a new order is a read-out');
  const ids = ['soCostEditorModal', 'sceTitle', 'sceSub', 'sceMsg', 'sceSales', 'sceCogsType', 'sceShippingCompany', 'sceComps', 'sceBank', 'sceTotalCogs', 'sceGross', 'sceSaveBtn'];
  const p = sandbox(['js/so-cost-editor.js'], { ids });
  const sub = p.els.sceSub, inserted = [];
  sub.parentNode = { insertBefore: (n) => { inserted.push(n); p.els[n.id] = n; } };
  p.els.sceCogsType.value = 'local';
  const cancel = mkEl('cancel');
  p.els.soCostEditorModal.querySelector = sel => (sel === '.flow-modal-foot .btn-secondary' ? cancel : null);
  p.ctx.__data.getSOBankCharges = { success: true, count: 1, total: 50, rows: [{ prNo: 'PRF-1', charge: 50 }] };
  const PRE = { soNo: 'SO-L1', customer: 'ACME', sales: 1000, cogsType: 'local', purchaseOfGoods: 400 };
  p.ctx.__pre = PRE;
  p.run('openSoCostEditor(__pre, function () {})');
  ok('any other order: Save shown, title "Edit SO Costs", no note made', p.els.sceSaveBtn.style.display === '' && p.els.sceTitle.textContent === 'Edit SO Costs' && inserted.length === 0);
  p.run('openSoCostEditor(__pre, null, { readOnly: true })');
  ok('  a viewer: read-only as before (A244), still no note', p.els.sceSaveBtn.style.display === 'none' && inserted.length === 0 && cancel.textContent === 'Close');
  p.ctx.__preNew = Object.assign({}, PRE, { soNo: 'SO-N' });
  p.run('openSoCostEditor(__preNew, null, { readOnly: true, records: true })');
  const note = inserted[0];
  ok('a new order: Save hidden, one line saying it is worked out from its receivings, payments and invoices',
     p.els.sceSaveBtn.style.display === 'none' && note && note.id === 'sceRecordsNote' && /receivings, payments and invoices/.test(note.textContent) && note.style.display === '');
  await tick();
  ok('  and the bank-charge advice (for typing them) is not shown', p.els.sceBank.style.display === 'none');
  p.run('openSoCostEditor(__pre, function () {})');
  await tick();
  ok('  the next ordinary order: the note hidden, Save back, the bank-charge advice back', note.style.display === 'none' && p.els.sceSaveBtn.style.display === '' && p.els.sceBank.style.display === '');
  p.ctx.__preRO = Object.assign({}, PRE, { soNo: 'SO-N', readOnly: true });
  p.run('openSoCostEditor(__preRO, function () {})');
  ok('  getSOCostDetails’ readOnly on the record opens it the same way', note.style.display === '' && p.els.sceSaveBtn.style.display === 'none');
  // a page that opens a new order without knowing: the server refuses the save, and the editor becomes the read-out
  p.ctx.__saved = false;
  p.run('openSoCostEditor(__pre, function () { __saved = true; })');
  p.ctx.__data['post:saveSOCostDetails'] = { success: false, readOnly: true, message: 'SO-N is recorded the new way: its cost sheet is read from its records.' };
  await p.run('_sceSave()');
  ok('  a save refused as readOnly turns into the read-out and says why', p.els.sceSaveBtn.style.display === 'none' && note.style.display === '' &&
     /recorded the new way/.test(p.els.sceMsg.textContent) && !p.ctx.__saved);
  p.run('openSoCostEditor(__pre, function () {})');
  p.ctx.__data['post:saveSOCostDetails'] = { success: false, message: 'Some other refusal.' };
  await p.run('_sceSave()');
  ok('  any other refusal is shown as before, and the editor stays editable', p.els.sceMsg.textContent === 'Some other refusal.' && p.els.sceSaveBtn.style.display === '');
}

async function part5() {
  sec('5 · what FlowAPI.gs returns, read by the pages; what they send, accepted');
  const ACC = { actorRole: 'accounting', actorName: 'Ana Acct' }, ADM = { actorRole: 'admin', actorName: 'Gayle Admin' };
  const boot = (o2c) => {
    const store = {
      FlowSettings: o2c ? [{ Key: 'o2c', Value: 'on' }] : [],
      Inventory: [{ 'Item No': 'N/A', 'Description': 'Hydraulic pump', 'Available Balance': 0, 'Currency': 'PHP', 'Type': 'Stock', 'Item ID': 'ITM-00001' }],
      SalesOrders: [{ 'SO No': 'SO-A', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Open', 'Total': 10000, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' },
                    { 'SO No': 'SO-L', 'Date': '2026-11-02', 'Customer': 'ACME', 'Status': 'Delivered', 'Total': 500, 'VAT Type': 'VAT-12', 'Supplier Type': 'Local' }],
      SalesOrderItems: [{ 'SO No': 'SO-A', 'Item No': 'N/A', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Price/Unit': 1000, 'Total Price': 10000, 'Item ID': 'ITM-00001' }],
      PurchaseOrders: [{ 'PO No': 'PO-A1', 'SO No': 'SO-A', 'Date': '2026-11-03', 'Supplier': 'Pumps Inc', 'Currency': 'PHP', 'Total Purchase (FC)': 1000, 'Status': 'Approved', 'Exchange Rate': 1 }],
      PurchaseOrderItems: [{ 'PO No': 'PO-A1', 'Item Name': 'Hydraulic pump', 'Qty': 10, 'Purchase Price/Unit (FC)': 100, 'Item ID': 'ITM-00001' }],
      APAging: [{ 'AP No': 'AP-1', 'PO No': 'PO-A1', 'Currency': 'PHP', 'Amount (FC)': 1000, 'Amount (PHP)': 1000, 'Status': 'Unpaid', 'Paid (PHP)': 0 }],
      Shipments: [{ 'Shipment ID': 'SHM-1', 'SO No': 'SO-A', 'Customer': 'ACME', 'Status': 'Pending', 'Stages (JSON)': '{}' },
                  { 'Shipment ID': 'SHM-2', 'SO No': 'SO-L', 'Customer': 'ACME', 'Status': 'In Transit', 'Stages (JSON)': '{}' }],
      OrderMode: [{ 'SO No': 'SO-A', 'Mode': 'new' }],
      PaymentRequests: [], Clients: [{ 'Customer': 'ACME', 'Payment Terms': '30 days' }], MaterialsReceiving: [], ReceivingItems: [], Invoices: [], InvoiceItems: [],
      ARAging: [], Collections: [], Journal: [], ActivityLog: [], SOCostDetails: [], Documents: [], Overrides: []
    };
    return { ctx: load(undefined, store), store };
  };
  const off = boot(false);
  const soOff = call(off.ctx, 'getSalesOrders', ACC), shOff = call(off.ctx, 'getShipments', ACC);
  ok('switch off: neither read says o2c, so neither page fetches the new screens', !soOff.o2c && !shOff.o2c && !soOff.data.some(s => s.orderWay));

  const { ctx, store } = boot(true);
  const rc = call(ctx, 'createReceiving', Object.assign({ poNo: 'PO-A1', supplier: 'Pumps Inc', currency: 'PHP', date: '2026-11-10', confirmNoDocs: true,
    items: JSON.stringify([{ itemNo: 'N/A', itemName: 'Hydraulic pump', qty: 6, price: 100, itemId: 'ITM-00001' }]) }, ACC));
  ok('(fixture) six pumps received on the new order', rc.success, rc);
  const p = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'admin' } });
  p.ctx.__o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-A' }, ACC));
  ok('getO2COrder: the lines the sheet reads', p.ctx.__o.success && p.ctx.__o.orderWay === 'new' && p.ctx.__o.lines[0].received === 6, p.ctx.__o);
  const f = { date: '2026-11-15', receivedBy: 'J. Cruz', qty: p.ctx.__o.lines.map(l => String(p.run('o2cDeliverFill(' + JSON.stringify(l) + ')'))) };
  ok('  the form fills 6 (ordered 10, received 6, none delivered)', f.qty[0] === '6', f.qty);
  const built = p.run('o2cDeliveryPayload("SO-A", ' + JSON.stringify(f) + ', __o.lines, "CR-D1")');
  const dr = call(ctx, 'createDelivery', Object.assign({}, built.payload, ADM));
  ok('createDelivery takes the form’s payload as it is', dr.success && /^DR/.test(dr.drNo), dr);
  ok('  and the same clientRef again is a duplicate, not a second delivery', call(ctx, 'createDelivery', Object.assign({}, built.payload, ADM)).duplicate === true && store.Deliveries.length === 1);
  p.ctx.__d = call(ctx, 'getDeliveries', Object.assign({ soNo: 'SO-A' }, ACC)).data;
  p.ctx.__o = call(ctx, 'getO2COrder', Object.assign({ soNo: 'SO-A' }, ACC));
  const dh = p.run('o2cDeliveriesHtml(__d, __o)');
  ok('getDeliveries: the list shows it, its receipt missing, not yet invoiced, voidable', dh.indexOf('<strong>' + dr.drNo + '</strong>') >= 0 && /Missing/.test(dh) && /Not yet/.test(dh) && /o2cVoidDelivery\(0\)/.test(dh) && /6 × Hydraulic pump/.test(dh));
  ok('  the per-line table now says 6 delivered', /<td class="num"[^>]*>6<\/td><td class="num"[^>]*>6<\/td>/.test(p.run('o2cLinesHtml(__o)').replace(/\s+</g, '<')));
  const so = call(ctx, 'getSalesOrders', ACC);
  const rowA = so.data.find(s => s.soNo === 'SO-A'), rowL = so.data.find(s => s.soNo === 'SO-L');
  ok('getSalesOrders: o2c on the read, the order’s way, its status worked out', so.o2c === true && rowA.orderWay === 'new' && rowA.statusComputed === true && rowA.status === 'Partly delivered' && rowL.orderWay === 'legacy', rowA);
  const list = soPage(true, so.data);
  ok('  the list shows it', />Partly delivered</.test(list.split('<tr>').find(r => /SO-A/.test(r)) || '') && />Old way</.test(list.split('<tr>').find(r => /SO-L/.test(r)) || ''));

  const shipBuilt = p.run('o2cShipPayload({ soNo: "SO-A", poNo: "PO-A1", mode: "AIR", etd: "2026-11-05", eta: "2026-11-09", forwarder: "DHL", qty: ["4"] }, [{ itemId: "ITM-00001", itemName: "Hydraulic pump" }], "CR-S1")');
  const cs = call(ctx, 'createShipment', Object.assign({}, shipBuilt.payload, ADM));
  ok('createShipment takes the add form’s payload', cs.success && cs.shipmentId, cs);
  const sh = call(ctx, 'getShipments', ACC);
  const sA = sh.data.find(s => s.shipmentId === cs.shipmentId), sL = sh.data.find(s => s.shipmentId === 'SHM-2');
  ok('getShipments: o2c, a worked-out status, the forwarder and lines the list reads', sh.o2c === true && sA.statusComputed === true && sA.orderWay === 'new' &&
     sA.forwarder === 'DHL' && sA.lines.length === 1 && sA.lines[0].qty === 4 && sL.orderWay === 'legacy' && !sL.statusComputed, sA);
  const inputs = [mkEl('', { value: '3' })];
  const q = sandbox(['js/flow-o2c-orders.js'], { session: { role: 'admin' }, query: (sel, all) => (all && sel === '#o2cShLines .o2cShQ' ? inputs : null) });
  Object.entries({ shMode: 'SEA', o2cShFwd: 'Kerry' }).forEach(([k, v]) => { q.els[k] = mkEl(k, { value: v }); });
  q.ctx.__lines = sA.lines;
  q.run('O2CS.lines = o2cShipLinesMerge(__lines, null)');
  const up = call(ctx, 'updateShipment', Object.assign({}, q.run('o2cShipHeaderPayload(' + JSON.stringify(cs.shipmentId) + ')'), ADM));
  const after = call(ctx, 'getShipments', ACC).data.find(s => s.shipmentId === cs.shipmentId);
  ok('updateShipment takes the edit payload: lines to 3, forwarder Kerry, status still worked out', up.success && after.lines[0].qty === 3 && after.forwarder === 'Kerry' && after.statusComputed === true, after);
  const cd = call(ctx, 'getSOCostDetails', Object.assign({ soNo: 'SO-A' }, ACC));
  ok('getSOCostDetails: a new order’s row says readOnly (the cost editor opens it as the read-out)', cd.data.length === 1 && cd.data[0].readOnly === true, cd);
  const refused = call(ctx, 'saveSOCostDetails', Object.assign({ record: JSON.stringify({ soNo: 'SO-A', sales: 1 }) }, ACC));
  ok('  and a save is refused with readOnly, which the editor turns into the read-out', refused.success === false && refused.readOnly === true, refused);
  let r = await runLoad(false);
  ok('loadSOs, switch off: js/flow-o2c-orders.js is never fetched, the page is as before', r.scripts.length === 0 && r.o2c === false && !/Old way/.test(r.html), r.scripts);
  r = await runLoad(true);
  ok('loadSOs, switch on: the file is fetched once and the list carries the way tags', r.scripts.length === 1 && r.scripts[0] === 'js/flow-o2c-orders.js' && r.o2c === true && />Old way</.test(r.html), r.scripts);
}

(async () => {
  try { part0(); part1(); part1b(); await part2(); part3(); await part4(); await part5(); }
  catch (e) { FAIL++; console.log('  FAIL threw: ' + ((e && e.stack) || e)); }
  console.log(FAIL ? '\n' + FAIL + ' FAILED' : '\nall ok');
  process.exit(FAIL ? 1 : 0);
})();
