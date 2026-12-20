/* flow-clients.js — client master (A145). Contact/address details prefill the purchase request. */
let cliData = [];
let cliSession = null;
let cliViewer = false;    // A231: management looks, does not touch
/* A331 — FlowAPI 169: the client's tax defaults. Shown to everyone once live; editable only by the
   roles the server lets change them (saveClient refuses anyone else). */
let cliSg = false;
/* A432 — the review (FlowAPI 210). cliView is remembered per browser so the list opens where the person left it. */
let cliReview = null, cliMay210 = false;
let cliView = (() => { try { return localStorage.getItem('cliView') || 'all'; } catch (e) { return 'all'; } })();
const CLI_REVIEW_ROLES = ['accounting', 'admin', 'management', 'director'];
const cliRole = () => String((cliSession && cliSession.role) || '').toLowerCase();
const cliMayMerge = () => cliReview && cliReview.mayMerge;
const cliMayTax = () => cliSg && ['accounting', 'admin', 'director'].includes(String((cliSession && cliSession.role) || '').toLowerCase());
const CLI_EWT_LABEL = { '': '—', auto: '1% goods / 2% services', '1': '1%', '2': '2%', none: 'none' };
const CLI_VAT_LABEL = { 'VAT-12': '12%', 'VAT-0': 'zero-rated', 'VAT-EX': 'exempt' };

document.addEventListener('DOMContentLoaded', async () => {
  cliSession = requireFlowOperations();                 // A231 — management admitted as a viewer
  if (!cliSession) return;
  cliViewer = isFlowViewerRole(cliSession);
  flowSetViewerOnly(cliViewer);
  /* Hide the whole add/edit card — see flow-suppliers.js for why the Save button alone is not enough. */
  if (cliViewer) { const fc = document.getElementById('formCard'); if (fc) fc.style.display = 'none'; const nb = document.getElementById('cliNewBtn'); if (nb) nb.hidden = true; }
  renderNavbar('flow-clients');
  renderFlowNav('flow-clients.html');
  const s = document.getElementById('cSearch');
  if (s) s.addEventListener('input', () => { if (typeof hxPageReset === 'function') hxPageReset('clients'); render(); });
  try { cliSg = (typeof flowVersionAtLeast === 'function') ? await flowVersionAtLeast(169) : false; }
  catch (e) { cliSg = false; }
  if (cliSg) {
    document.getElementById('cTaxBlock').hidden = false;
    if (!cliMayTax()) {
      ['cVatType', 'cZeroRef', 'cEwtRate', 'cTin'].forEach(id => { document.getElementById(id).disabled = true; });
      document.getElementById('cTaxNote').textContent = 'Set by accounting, admin or the director. New sales orders take this VAT type, and payments are checked against this EWT rate.';
    }
  }
  try { cliMay210 = CLI_REVIEW_ROLES.includes(cliRole()) && typeof flowVersionAtLeast === 'function' && await flowVersionAtLeast(210); }
  catch (e) { cliMay210 = false; }
  await loadClients();
});

async function loadClients() {
  const c = document.getElementById('container');
  c.innerHTML = '<div class="loading-overlay"><div class="spinner spinner-lg"></div><span>Loading...</span></div>';
  try {
    const r = await fetchFlow('getClients');
    cliData = ((r && r.data) || []).slice().sort((a, b) => String(a.customer).localeCompare(String(b.customer)));
    if (cliMay210) {
      try { const rv = await postFlow('getClientReview', {}); cliReview = rv && rv.success && Array.isArray(rv.toComplete) ? rv : null; } catch (e) { cliReview = null; }
    }
    render();
  } catch (e) { c.innerHTML = `<p style="color:var(--hx-red);">${flowEsc(e.message)}</p>`; }
}

/* ── A432 — the review views ───────────────────────────────────────────── */
const CLI_VIEWS = [
  ['all', 'All clients', null, ''],
  ['toComplete', 'To complete', r => r.toComplete.length, 'Clients missing what orders and payments are checked against: VAT type, payment terms, TIN, EWT rate or address. Busiest first.'],
  ['notInMaster', 'Not on the list', r => r.notInMaster.length, 'Names used on orders, invoices or receivables that match no client on the list. Add the client, or merge the name into the client it belongs to. Merging rewrites no record.'],
  ['sameClient', 'Same client twice', r => r.sameClient.length, 'Two rows on the list that read as one company. Merge one into the other; the old row stays, marked as merged.'],
  ['merged', 'Merged', r => r.merges.length, 'Names that now read as another client, who decided and why. Undo puts a name back on its own.']
];
function cliRenderViews() {
  const box = document.getElementById('cliViews'), why = document.getElementById('cliWhy');
  if (!box) return;
  if (!cliReview) { box.hidden = true; why.hidden = true; cliView = 'all'; return; }
  if (!CLI_VIEWS.some(v => v[0] === cliView)) cliView = 'all';
  box.hidden = false;
  box.innerHTML = CLI_VIEWS.map(([k, label, n]) => {
    const c = n ? n(cliReview) : cliData.length;
    return `<button type="button" role="tab" class="hx-chip${k === cliView ? ' on' : ''}" aria-selected="${k === cliView}" onclick="cliPick('${k}')">${flowEsc(label)} <span class="n">${c}</span></button>`;
  }).join('');
  const v = CLI_VIEWS.find(x => x[0] === cliView);
  why.textContent = v ? v[3] : ''; why.hidden = !why.textContent;
}
function cliPick(k) {
  cliView = k;
  try { localStorage.setItem('cliView', k); } catch (e) {}
  render();
}
const cliQ = () => (document.getElementById('cSearch').value || '').toLowerCase();
const cliChipsOf = (list) => list.map(m => `<span class="cli-miss">${flowEsc(m)}</span>`).join(' ');
function cliRenderReview(c) {
  const q = cliQ(), R = cliReview, may = !cliViewer, merge = cliMayMerge();
  const J = (v) => flowEsc(JSON.stringify(v));
  let head = '', rows = [];
  if (cliView === 'toComplete') {
    head = '<th>Client</th><th>Missing</th><th class="num">Orders</th><th>Last order</th><th></th>';
    rows = R.toComplete.filter(x => !q || x.customer.toLowerCase().includes(q)).map(x => `<tr class="cli-row" onclick='editClient(${J(x.customer)})'>
      <td>${flowEsc(x.customer)}</td><td>${cliChipsOf(x.missing)}</td><td class="num">${x.salesOrders || ''}</td><td>${flowEsc(x.last ? flowDate(x.last) : '')}</td>
      <td class="act">${may ? `<button type="button" class="link-btn" onclick='event.stopPropagation();editClient(${J(x.customer)})'>Complete</button>` : ''}</td></tr>`);
  } else if (cliView === 'notInMaster') {
    head = '<th>Name on the books</th><th>Used on</th><th>Closest on the list</th><th></th>';
    rows = R.notInMaster.filter(x => !q || x.name.toLowerCase().includes(q)).map(x => {
      const used = [x.salesOrders && x.salesOrders + ' order' + (x.salesOrders > 1 ? 's' : ''), x.invoices && x.invoices + ' invoice' + (x.invoices > 1 ? 's' : ''),
        x.receivables && x.receivables + ' receivable' + (x.receivables > 1 ? 's' : '')].filter(Boolean).join(', ');
      return `<tr><td>${flowEsc(x.name)}</td><td>${flowEsc(used)}${x.last ? `<div class="cli-sub">last ${flowEsc(flowDate(x.last))}</div>` : ''}</td>
        <td>${x.suggest.length ? flowEsc(x.suggest.join(' / ')) : '<span class="cli-sub">none close</span>'}</td>
        <td class="act">${may ? `<button type="button" class="link-btn" onclick='cliAddFrom(${J(x.name)})'>Add to the list</button>` : ''}
          ${merge ? `<button type="button" class="link-btn" onclick='cliMergeAsk(${J(x.name)}, ${J(x.suggest[0] || '')})'>Merge…</button>` : ''}</td></tr>`;
    });
  } else if (cliView === 'sameClient') {
    head = '<th>Names on the list</th><th></th>';
    rows = R.sameClient.filter(g => !q || g.names.join(' ').toLowerCase().includes(q)).map(g => `<tr><td>${g.names.map(flowEsc).join('<div class="cli-sub">also</div>')}</td>
      <td class="act">${merge ? `<button type="button" class="link-btn" onclick='cliMergeAsk(${J(g.names[1])}, ${J(g.names[0])})'>Merge…</button>` : ''}</td></tr>`);
  } else if (cliView === 'merged') {
    head = '<th>Name</th><th>Reads as</th><th>Decided</th><th>Why</th><th></th>';
    rows = R.merges.filter(m => !q || (m.from + ' ' + m.into).toLowerCase().includes(q)).map(m => `<tr><td>${flowEsc(m.from)}</td><td>${flowEsc(m.into)}</td>
      <td>${flowEsc(m.by)}<div class="cli-sub">${flowEsc(m.at ? flowDate(m.at) : '')}</div></td><td>${flowEsc(m.reason)}</td>
      <td class="act">${merge ? `<button type="button" class="link-btn" onclick='cliUndoMerge(${J(m.from)}, ${J(m.into)})'>Undo</button>` : ''}</td></tr>`);
  }
  c.innerHTML = rows.length ? `<table class="flow-table cli-review"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`
                            : `<p class="flow-empty">${q ? 'Nothing matches the search.' : 'Nothing to look at here.'}</p>`;
}
function cliAddFrom(name) {
  resetForm();
  document.getElementById('cName').value = name;
  document.getElementById('formTitle').textContent = 'New Client';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { const f = document.getElementById('cContact'); if (f) f.focus({ preventScroll: true }); }, 350);
}
/* One window: which client the name belongs to, what that changes (a preview — nothing is written), the blanks it
   can fill on the client, and why. Nothing is merged until "Merge" is pressed. */
function cliMergeAsk(from, suggest) {
  if (!window.HTMLDialogElement) { flowMsg('msg', 'This browser cannot show the merge window. Use a current browser.', false); return; }
  const names = cliData.filter(x => !x.mergedInto && String(x.customer).toLowerCase() !== String(from).toLowerCase()).map(x => x.customer);
  const d = document.createElement('dialog');
  d.className = 'hx-ask cli-merge';
  d.setAttribute('aria-labelledby', 'cmT');
  d.innerHTML = `<form method="dialog" class="hx-ask-in">
    <h2 id="cmT" class="hx-ask-t">Merge a client name</h2>
    <p class="hx-ask-m">“${flowEsc(from)}” is which client on the list?</p>
    <select class="hx-ask-f" id="cmInto" aria-label="The client it belongs to"><option value="">Choose the client…</option>
      ${names.map(n => `<option${n === suggest ? ' selected' : ''}>${flowEsc(n)}</option>`).join('')}</select>
    <p class="hx-ask-m cli-prev" id="cmPrev" aria-live="polite">Choose the client to see what changes.</p>
    <label class="cli-fill" id="cmFillWrap" hidden><input type="checkbox" id="cmFill" checked> <span id="cmFillTxt"></span></label>
    <textarea class="hx-ask-f" id="cmWhy" rows="2" maxlength="300" placeholder="Why are they one client? For example: same TIN 123-456-789-000"></textarea>
    <p class="hx-ask-e" role="alert" hidden></p>
    <div class="hx-ask-b"><button type="button" class="hx-ask-no">Cancel</button><button type="submit" class="hx-ask-ok" disabled>Merge</button></div>
  </form>`;
  document.body.appendChild(d);
  const $ = (s) => d.querySelector(s), err = $('.hx-ask-e'), ok = $('.hx-ask-ok');
  const close = () => { try { d.close(); } catch (e) {} d.remove(); };
  const say = (t) => { err.textContent = t; err.hidden = !t; };
  let seq = 0;
  const preview = async () => {
    const into = $('#cmInto').value, mine = ++seq;
    ok.disabled = true; say(''); $('#cmFillWrap').hidden = true;
    if (!into) { $('#cmPrev').textContent = 'Choose the client to see what changes.'; return; }
    $('#cmPrev').textContent = 'Checking…';
    try {
      const r = await postFlow('previewClientMerge', { from, into });
      if (mine !== seq) return;
      if (!r || !r.success) { $('#cmPrev').textContent = ''; say((r && r.message) || 'Could not check this merge.'); return; }
      $('#cmPrev').textContent = r.message;
      if (r.fills && r.fills.length) {
        $('#cmFillTxt').textContent = 'Also fill the blanks on “' + into + '” from this row: ' + r.fills.map(f => f.field.toLowerCase()).join(', ') + '.';
        $('#cmFillWrap').hidden = false;
      }
      ok.disabled = false;
    } catch (e) { if (mine === seq) { $('#cmPrev').textContent = ''; say(e.message); } }
  };
  $('#cmInto').addEventListener('change', preview);
  $('.hx-ask-no').addEventListener('click', close);
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  const ref = 'cm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const into = $('#cmInto').value, reason = $('#cmWhy').value.trim();
    if (!into) { say('Choose the client it belongs to.'); return; }
    if (reason.length < 4) { say('Say why they are one client.'); $('#cmWhy').focus(); return; }
    ok.disabled = true; ok.textContent = 'Merging…'; say('');
    try {
      const r = await postFlow('mergeClientNames', { from, into, reason, fillBlanks: !$('#cmFillWrap').hidden && $('#cmFill').checked ? 'true' : '', clientRef: ref });
      if (!r || !r.success) throw new Error((r && r.message) || 'Not merged.');
      close();
      if (typeof hxToast === 'function') hxToast(r.message, { tone: 'ok' }); else flowMsg('msg', r.message, true);
      await loadClients();
    } catch (er) { say(er.message); ok.disabled = false; ok.textContent = 'Merge'; }
  });
  d.showModal();
  if ($('#cmInto').value) preview();
  setTimeout(() => { try { $('#cmInto').focus(); } catch (e) {} }, 30);
}
async function cliUndoMerge(from, into) {
  if (!await flowConfirm('“' + from + '” will be its own name again, no longer read as “' + into + '”. Fields filled on the client stay.',
    { title: 'Undo this merge?', ok: 'Undo merge', cancel: 'Keep it' })) return;
  try {
    const r = await postFlow('undoClientMerge', { from });
    if (!r || !r.success) throw new Error((r && r.message) || 'Not undone.');
    if (typeof hxToast === 'function') hxToast(r.message, { tone: 'ok' }); else flowMsg('msg', r.message, true);
    await loadClients();
  } catch (e) { flowMsg('msg', e.message, false); }
}

function render() {
  const c = document.getElementById('container');
  cliRenderViews();
  if (cliReview && cliView !== 'all') { cliRenderReview(c); return; }
  const q = (document.getElementById('cSearch').value || '').toLowerCase();
  const rows = cliData.filter(x => !q || String(x.customer).toLowerCase().includes(q) || String(x.contactPerson).toLowerCase().includes(q));
  if (!rows.length) { c.innerHTML = `<p class="flow-empty">${q ? 'No client matches this search.' : 'No clients yet.'}${cliViewer ? '' : ' Press New client (or it fills in when you save a purchase request).'}</p>`; return; }
  /* A432 — 4.1: 25 a page, five columns; email, address, notes and Delete are in the client's window a row click opens. */
  const pg = hxPage('clients', rows, 'render');
  const key = x => JSON.stringify(String(x.customer)).replace(/"/g, '&quot;');
  c.innerHTML = `<table class="flow-table hx-l-table"><thead><tr>
    <th>Customer</th><th class="hx-l-nophone">Phone</th><th>Terms</th>${cliSg ? '<th class="hx-l-nophone">VAT</th>' : ''}<th class="hx-l-act"><span class="sr-only">Actions</span></th></tr></thead><tbody>${pg.rows.map(x => `
    <tr class="hx-l-row" tabindex="0" onclick="cliOpen(${key(x)})" onkeydown="if(event.key==='Enter'){cliOpen(${key(x)})}">
      <td><b>${flowEsc(x.customer)}</b>${x.mergedInto ? `<div class="cli-sub">reads as ${flowEsc(x.mergedInto)}</div>` : ''}${x.contactPerson ? `<div class="ar-sub">${flowEsc(x.contactPerson)}${x.designation ? ' · ' + flowEsc(x.designation) : ''}</div>` : ''}</td>
      <td class="hx-l-nophone">${flowEsc(x.phone)}</td><td>${flowEsc(x.paymentTerms)}</td>
      ${cliSg ? `<td class="hx-l-nophone">${flowEsc(CLI_VAT_LABEL[x.vatType] || '—')}</td>` : ''}
      <td class="hx-l-act">${cliViewer ? '' : `<button type="button" class="hx-l-main" onclick='event.stopPropagation();editClient(${JSON.stringify(x.customer)})'>Edit</button>`}<button type="button" class="hx-l-more" aria-label="More for ${flowEsc(x.customer)}" onclick="event.stopPropagation();cliOpen(${key(x)})">•••</button></td></tr>`).join('')}</tbody></table>${pg.pager}`;
}
function cliOpen(name) {
  const x = cliData.find(c => String(c.customer) === String(name));
  if (!x) return;
  const btns = cliViewer ? [] : [{ label: 'Edit', primary: true, run: () => editClient(x.customer) }]
    .concat(hxMayDelete() ? [{ label: 'Delete', danger: true, run: () => deleteClientRec(x.customer) }] : []);
  hxDetail(x.customer, hxListDL([
    ['Reads as', x.mergedInto ? flowEsc(x.mergedInto) : ''], ['Contact', flowEsc(x.contactPerson) + (x.designation ? ' · ' + flowEsc(x.designation) : '')],
    ['Email', flowEsc(x.email)], ['Phone', flowEsc(x.phone)], ['Payment terms', flowEsc(x.paymentTerms)], ['RFQ ref', flowEsc(x.rfqRef)],
    ['Address', flowEsc(x.address)], ['Notes', flowEsc(x.notes)],
    ['VAT', cliSg ? flowEsc(CLI_VAT_LABEL[x.vatType] || '') : ''], ['Zero-rating ref', cliSg ? flowEsc(x.zeroRatingRef) : ''],
    ['EWT', cliSg && x.ewtRate ? flowEsc(CLI_EWT_LABEL[x.ewtRate] || x.ewtRate) : ''], ['TIN', cliSg ? flowEsc(x.tin) : '']
  ]), btns);
}
/* A432 — 4.3: one New button; the form shows only while adding or editing. */
function cliShowForm(on) {
  const fc = document.getElementById('formCard'); if (!fc || cliViewer) return;
  fc.hidden = !on;
  if (on) { try { fc.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} const n = document.getElementById('cName'); if (n) n.focus(); }
}
function cliNew() { resetForm(); cliShowForm(true); }
function cliCloseForm() { resetForm(); cliShowForm(false); }

function editClient(name) {
  const x = cliData.find(c => String(c.customer) === String(name));
  if (!x) return;
  document.getElementById('cName').value = x.customer || '';
  document.getElementById('cContact').value = x.contactPerson || '';
  document.getElementById('cDesignation').value = x.designation || '';
  document.getElementById('cEmail').value = x.email || '';
  document.getElementById('cPhone').value = x.phone || '';
  document.getElementById('cRfq').value = x.rfqRef || '';
  document.getElementById('cTerms').value = x.paymentTerms || '';
  document.getElementById('cAddress').value = x.address || '';
  document.getElementById('cNotes').value = x.notes || '';
  if (cliSg) {                                             // A331
    document.getElementById('cVatType').value = x.vatType || '';
    document.getElementById('cZeroRef').value = x.zeroRatingRef || '';
    document.getElementById('cEwtRate').value = x.ewtRate || '';
    document.getElementById('cTin').value = x.tin || '';
    cliTaxChanged();
  }
  document.getElementById('formTitle').textContent = 'Edit ' + x.customer;
  cliShowForm(true);   // A432 — the form opens where it is
}

function resetForm() {
  ['cName','cContact','cDesignation','cEmail','cPhone','cRfq','cTerms','cAddress','cNotes','cVatType','cZeroRef','cEwtRate','cTin'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const zb = document.getElementById('cZeroBlock'); if (zb) zb.hidden = true;
  document.getElementById('formTitle').textContent = 'New Client';
  document.getElementById('formMsg').style.display = 'none';
}

function cliTaxChanged() {
  document.getElementById('cZeroBlock').hidden = document.getElementById('cVatType').value !== 'VAT-0';
}

async function saveClientRec() {
  const customer = document.getElementById('cName').value.trim();
  if (!customer) { flowMsg('formMsg', 'Customer name is required.', false); document.getElementById('cName').focus(); return; }
  const tax = {};
  if (cliMayTax()) {                                       // A331 — only sent by the roles that may set them
    tax.vatType = document.getElementById('cVatType').value;
    tax.zeroRatingRef = tax.vatType === 'VAT-0' ? document.getElementById('cZeroRef').value.trim() : '';
    tax.ewtRate = document.getElementById('cEwtRate').value;
    tax.tin = document.getElementById('cTin').value.trim();
    if (tax.vatType === 'VAT-0' && !tax.zeroRatingRef) {
      flowMsg('formMsg', 'A zero-rated client needs its zero-rating reference.', false); document.getElementById('cZeroRef').focus(); return;
    }
  }
  const btn = document.getElementById('saveBtn'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const res = await postFlow('saveClient', Object.assign(tax, {
      customer, contactPerson: document.getElementById('cContact').value.trim(),
      designation: document.getElementById('cDesignation').value.trim(),
      email: document.getElementById('cEmail').value.trim(),
      phone: document.getElementById('cPhone').value.trim(),
      rfqRef: document.getElementById('cRfq').value.trim(),
      paymentTerms: document.getElementById('cTerms').value.trim(),
      address: document.getElementById('cAddress').value.trim(),
      notes: document.getElementById('cNotes').value.trim()
    }));
    if (!res.success) throw new Error(res.message);
    cliCloseForm();                                  // A432 — the form closes; the message shows above the list
    flowMsg('msg', 'Client saved.', true);
    await loadClients();
  } catch (e) { flowMsg('formMsg', e.message, false); }
  finally { btn.disabled = false; btn.textContent = 'Save Client'; }
}

async function deleteClientRec(name) {
  if (!await flowConfirm('Delete client ' + name + '?')) return;
  try {
    const res = await postFlow('deleteClient', { customer: name });
    if (!res.success) throw new Error(res.message);
    flowMsg('msg', 'Client removed.', true);
    await loadClients();
  } catch (e) { flowMsg('msg', e.message, false); }
}
