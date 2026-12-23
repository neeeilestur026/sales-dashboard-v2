/* flow-expenses.js — redesigned Expenses ledger on the FlowAPI.
   One Operating Expenses list, newest voucher first (A322; it was category, then date), with the
   per-category totals above it and an overall total. Add/edit/delete + per-record Docs. */

let expSession = null;
let expViewer = false;           // A231: management looks, does not touch
let allExp = [];                 // all expense records (camelCase from getExpenses)
let collapsed = {};              // type → collapsed?

const EXP_TYPES = ['Operating', 'General & Administrative', 'Other'];
const TYPE_LABEL = { 'Operating': 'Operating Expenses (OpEx)', 'General & Administrative': 'General & Administrative', 'Other': 'Other / Non-Operating' };
const TYPE_BADGE = { 'Operating': 'b-opex', 'General & Administrative': 'b-ga', 'Other': 'b-other' };

// Default category → type map (mirrors FlowAPI _EXP_TYPE_MAP) for the Add/Edit auto-fill.
const EXP_TYPE_MAP = {
  'advertising': 'Operating', 'commission': 'Operating', 'delivery expense': 'Operating',
  'representation': 'Operating', 'transportation and travel': 'Operating', 'load allowances': 'Operating',
  'postage and communication': 'Operating', 'repairs and maintenance': 'Operating', 'supplies expense': 'Operating',
  'tools and equipment': 'Operating', 'fuel': 'Operating', 'toll': 'Operating', 'meals': 'Operating',
  'gas': 'Operating', 'transportation': 'Operating',
  'salaries and wages': 'Operating', 'payroll': 'Operating',
  'employee benefits': 'General & Administrative',
  'statutory benefits': 'General & Administrative', 'rent expense': 'General & Administrative',
  'utilities': 'General & Administrative', 'depreciation expense': 'General & Administrative',
  'legal fees': 'General & Administrative', 'professional fees': 'General & Administrative',
  'permits and licenses': 'General & Administrative', 'bank service charge': 'General & Administrative',
  'janitorial': 'General & Administrative', 'medical expenses': 'General & Administrative',
  'miscellaneous': 'General & Administrative', 'revolving fund': 'General & Administrative',
  'revolving funds': 'General & Administrative',
  'cost of goods sold': 'Other', 'inventory': 'Other', 'interest expense': 'Other', 'interest income': 'Other'
};
// A381 (Neil, 28 Oct 2026): Marketing Expense and Subscription Expense added
const EXP_CATEGORIES = ['Advertising', 'Bank service charge', 'Commission', 'Cost of Goods Sold',
  'Delivery Expense', 'Depreciation expense', 'Employee benefits', 'Interest expense', 'Interest income',
  'Inventory', 'Janitorial', 'Legal fees', 'Load allowances', 'Marketing Expense', 'Medical expenses', 'Miscellaneous',
  'Permits and licenses', 'Postage and communication', 'Professional fees', 'Rent expense',
  'Repairs and maintenance', 'Representation', 'Revolving fund', 'Salaries and wages', 'Statutory benefits',
  'Subscription Expense', 'Supplies expense', 'Tools and equipment', 'Transportation and travel', 'Utilities'];

function expTypeFor(cat) { return EXP_TYPE_MAP[String(cat || '').trim().toLowerCase()] || 'Operating'; }

document.addEventListener('DOMContentLoaded', async () => {
  expSession = requireFlowOperations();                 // A231 — management admitted as a viewer
  if (!expSession) return;
  expViewer = isFlowViewerRole(expSession);
  flowSetViewerOnly(expViewer);
  renderNavbar('flow-expenses');
  renderFlowNav('flow-expenses.html');
  document.getElementById('reloadBtn').addEventListener('click', loadExpenses);
  /* Docs, Print, Refresh and every filter stay — they read. Add, Edit, ✕ and the salaries
     reclassify go: reclassifyExpenses rewrites the TYPE on every matching row at once, which is the
     single most destructive button on this page and the last one that should survive a viewer. */
  const addBtn = document.getElementById('addBtn');
  if (expViewer) { if (addBtn) addBtn.style.display = 'none'; }
  else if (addBtn) addBtn.addEventListener('click', () => openExpModal());
  const reclassBtn = document.getElementById('reclassSalariesBtn');
  if (reclassBtn) {
    if (expViewer) reclassBtn.style.display = 'none';
    else reclassBtn.addEventListener('click', reclassSalaries);
  }
  document.getElementById('printBtn').addEventListener('click', () => window.print());
  ['search', 'yearSel', 'monthSel', 'catFilter'].forEach(id =>
    document.getElementById(id).addEventListener('input', render));
  // populate category datalist
  document.getElementById('catList').innerHTML = EXP_CATEGORIES.map(c => `<option value="${flowEsc(c)}">`).join('');
  await loadExpenses(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  hxDeepLink(() => openExpModal());   // A378 — the phone app's + button
  if (!expViewer) _incPrefill();      // A417 — ?incentive=<ID> from the accounting card
});

/* ── A417 — AN INCENTIVE PAID OUTSIDE PAYROLL, CONFIRMED INTO EXPENSES ───────────────────────────
   From the 2nd cutoff of November 2026 the director's incentives are not paid through payroll. Accounting's
   home lists them ("Incentives to record"); Record opens this page with ?incentive=<ID>, and the Add Expense
   form arrives filled in from the incentive — person, type, amount, cutoff, reason — so nothing is typed
   twice, and every field stays editable. Saving stores Legacy Key INC:<ID> on the expense and puts the
   expense number on the incentive (markIncentiveRecorded), which takes it off the list. An expense that
   already carries the key is opened for editing instead: one incentive is never two expenses. */
let _incFrom = null;   // { id, key } while the form is filling an incentive
const _INC_CATEGORY = { 'Commission': 'Commission', 'Sales Incentive': 'Commission', 'Referral': 'Commission',
  'Performance Bonus': 'Employee benefits', 'Perfect Attendance': 'Employee benefits', 'Other': 'Employee benefits' };
function _incCutoffLabel(period) {
  const m = /^(\d{4})-(\d{2})-([AB])$/.exec(String(period || ''));
  if (!m) return String(period || '');
  const mon = new Date(+m[1], +m[2] - 1, 1).toLocaleString('en-US', { month: 'long' });
  return (m[3] === 'A' ? '1st' : '2nd') + ' cutoff, ' + mon + ' ' + m[1];
}
async function _incPrefill() {
  const id = new URLSearchParams(location.search).get('incentive');
  if (!id) return;
  if (typeof apiGetIncentivesToRecord !== 'function') return;
  let inc = null;
  try { inc = (((await apiGetIncentivesToRecord()) || {}).data || []).find(r => r.incentiveId === id) || null; } catch (e) { inc = null; }
  if (!inc) { flash('That incentive was not found — reload the accounting home and try again.', false); return; }
  if (inc.status === 'Voided') { flash('That incentive was voided — there is nothing to record.', false); return; }
  const key = 'INC:' + id;
  const have = allExp.find(r => String(r.legacyKey || '') === key) || (inc.expNo ? allExp.find(r => String(r.expNo) === inc.expNo) : null);
  if (have) {
    if (!inc.expNo && typeof apiMarkIncentiveRecorded === 'function') { try { await apiMarkIncentiveRecorded(id, have.expNo); } catch (e) {} }
    openExpModal(have.rowIndex);
    flash('Already recorded as ' + have.expNo + ' — opened it so you can edit it.', true);
    return;
  }
  openExpModal();
  _incFrom = { id, key };
  const cat = _INC_CATEGORY[inc.category] || 'Employee benefits';
  const set = (fid, v) => { const el = document.getElementById(fid); if (el) el.value = v; };
  set('fCategory', cat);
  set('fType', expTypeFor(cat));
  set('fDescription', (inc.category || 'Incentive') + ' — ' + inc.employee + ' — ' + _incCutoffLabel(inc.period));
  set('fAmount', inc.amount);
  set('fVoucher', id);
  set('fNotes', inc.reason || '');
  const note = document.getElementById('expFromInc');
  if (note) {
    note.textContent = 'From payroll incentive ' + id + ' (paid outside payroll). Check it, choose Paid from, then Save.';
    note.style.display = '';
  }
}

async function loadExpenses() {
  const c = document.getElementById('container');
  c.innerHTML = '<div class="dr-empty">Loading expenses…</div>';
  try {
    const res = await fetchFlow('getExpenses');
    allExp = (res && res.data) || [];
    buildYearOptions();
    buildCatOptions();
    render();
  } catch (e) {
    c.innerHTML = `<div class="dr-empty" style="color:var(--hx-red);">${flowEsc(e.message)}</div>`;
  }
}

function _yr(d) { const s = flowDate(d); return s ? s.slice(0, 4) : ''; }
function _mo(d) { const s = flowDate(d); return s ? s.slice(5, 7) : ''; }

function buildYearOptions() {
  const sel = document.getElementById('yearSel');
  const years = new Set();
  allExp.forEach(r => { const y = _yr(r.date); if (y) years.add(y); });
  years.add(String(new Date().getFullYear()));
  const list = Array.from(years).sort((a, b) => b.localeCompare(a));
  const cur = sel.value || String(new Date().getFullYear());
  sel.innerHTML = '<option value="">All years</option>' +
    list.map(y => `<option value="${y}"${y === cur ? ' selected' : ''}>${y}</option>`).join('');
}

function buildCatOptions() {
  const sel = document.getElementById('catFilter');
  const cats = Array.from(new Set(allExp.map(r => r.category).filter(Boolean))).sort();
  const cur = sel.value;
  sel.innerHTML = '<option value="">All categories</option>' +
    cats.map(c => `<option value="${flowEsc(c)}"${c === cur ? ' selected' : ''}>${flowEsc(c)}</option>`).join('');
}

function filtered() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  const y = document.getElementById('yearSel').value;
  const m = document.getElementById('monthSel').value;
  const cf = document.getElementById('catFilter').value;
  return allExp.filter(r => {
    if (y && _yr(r.date) !== y) return false;
    if (m && _mo(r.date) !== m) return false;
    if (cf && r.category !== cf) return false;
    if (q) {
      const hay = (r.voucherNo + ' ' + r.client + ' ' + r.description + ' ' + r.category).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/* A322 — the list reads newest voucher first. Numbers compare as numbers inside the text, so
   PR-202610-014 comes above PR-202610-009 and PR-202609-120, and 1050 above 998. The same voucher
   (or a tie) falls back to the newest date; rows with no voucher go last, newest date first. */
const _VOUCHER_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function byVoucherDesc(a, b) {
  const va = String(a.voucherNo || '').trim(), vb = String(b.voucherNo || '').trim();
  if (!va !== !vb) return va ? -1 : 1;
  return (va && _VOUCHER_ORDER.compare(vb, va)) || flowDate(b.date).localeCompare(flowDate(a.date));
}

function render() {
  const rows = filtered();

  // ── Single OpEx umbrella: one classification, categories underneath ──
  const total = rows.reduce((s, r) => s + flowNum(r.amount), 0);
  const catMap = {};
  rows.forEach(r => { const cat = r.category || 'Uncategorized'; catMap[cat] = (catMap[cat] || 0) + flowNum(r.amount); });
  const cats = Object.keys(catMap);

  document.getElementById('kTotal').textContent = flowMoney(total, 'PHP');
  document.getElementById('kCount').textContent = rows.length;
  const kCats = document.getElementById('kCats');
  if (kCats) kCats.textContent = cats.length;

  const y = document.getElementById('yearSel').value;
  const m = document.getElementById('monthSel').value;
  const mLabel = m ? new Date(2000, parseInt(m, 10) - 1, 1).toLocaleString('en-US', { month: 'long' }) + ' ' : '';
  document.getElementById('metaLine').textContent =
    `Period: ${mLabel}${y || 'All years'} · ${rows.length} record(s) · newest voucher first.`;

  const c = document.getElementById('container');
  if (!rows.length) { c.innerHTML = '<div class="dr-empty">No expenses match the current filters.</div>'; return; }

  const all = rows.slice().sort(byVoucherDesc);   // A322 — newest voucher first, not grouped by category
  const pg = hxPage('exp', all, 'render'), list = pg.rows;   // A432 — 25 a page; the totals above still cover every row
  const catBar = cats.sort((a, b) => catMap[b] - catMap[a])
    .map(cat => `<span>${flowEsc(cat)} <b>${flowMoney(catMap[cat], 'PHP')}</b></span>`).join('');

  const html = `<div class="ex-group">
      <div class="ex-group-head" style="cursor:default;">
        <span class="gt">Operating Expenses (OpEx)</span>
        <span class="gc">${all.length} record(s) · ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'}</span>
        <span class="gsub">${flowMoney(total, 'PHP')}</span>
      </div>
      <div class="ex-group-body">
        <div class="ex-catbar">${catBar}</div>
        <div class="ex-scroll"><table class="ex-table hx-wide"><thead><tr>
          <th class="c-vou">Voucher</th><th class="c-date">Date</th><th class="c-cat">Category</th>
          <th class="c-desc">Description</th>
          <th class="num c-amt">Amount</th><th class="c-act"></th></tr></thead><tbody>
          ${list.map(rowHtml).join('')}
        </tbody></table></div>${pg.pager}
      </div></div>
    <div class="ex-grand"><span class="gl">Total Operating Expenses</span><span class="gv">${flowMoney(total, 'PHP')}</span></div>`;
  c.innerHTML = html;

  c.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openExpModal(b.getAttribute('data-edit'))));
  c.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => delExpense(b.getAttribute('data-del'))));
  c.querySelectorAll('[data-docs]').forEach(b => b.addEventListener('click', () =>
    openDocsModal('Expense', b.getAttribute('data-docs'), 'Expense ' + b.getAttribute('data-docs'))));
}

/* A184: the five per-type columns (Toll/Fuel/Meals/Load/Other) cost ~440px of table width while being
   almost entirely empty — across 325 live rows Load carried a value in 7, Toll 17, Fuel 39, Meals 72.
   They fold into ONE cell that names only the parts that actually have a value, so nothing is lost and
   the em-dash noise goes away. Amount stays the authoritative total and is untouched. */
const EX_PARTS = [['toll', 'Toll'], ['fuel', 'Fuel'], ['meals', 'Meals'],
                  ['loadBalance', 'Load'], ['other', 'Other']];

function exBreakdownCell(r) {
  const parts = EX_PARTS
    .filter(([k]) => flowNum(r[k]) > 0)
    .map(([k, label]) => `${label} ${flowMoney(r[k], 'PHP')}`);
  if (!parts.length) return '<span class="ex-dim">—</span>';
  return `<span class="ex-break" title="${flowEsc(parts.join(' · '))}">${flowEsc(parts.join(' · '))}</span>`;
}

function rowHtml(r) {
  // A184: Client and Description clamp to two lines; the full text stays reachable via title=.
  const clip = (v) => {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '<span class="ex-dim">—</span>';
    return `<span class="ex-cell-clip" title="${flowEsc(s)}">${flowEsc(s)}</span>`;
  };
  return `<tr>
    <td class="c-vou">${flowEsc(r.voucherNo || '—')}</td>
    <td class="c-date">${flowEsc(flowDate(r.date) || r.date || '—')}</td>
    <td class="c-cat">${clip(r.category)}</td>
    <td class="c-desc">${clip(r.description)}${String(r.client || '').trim() ? `<div class="ar-sub">${flowEsc(r.client)}</div>` : ''}${EX_PARTS.some(([k]) => flowNum(r[k]) > 0) ? `<div class="ar-sub">${exBreakdownCell(r)}</div>` : ''}</td>
    <td class="num amt c-amt">${flowMoney(r.amount, 'PHP')}</td>
    <td class="c-act hx-w-act">
      ${expViewer ? '' : `<button class="ex-act" data-edit="${r.rowIndex}">Edit</button>`}
      <button class="ex-act" data-docs="${flowEsc(r.expNo)}">Docs</button>
      ${expViewer || !hxMayDelete() ? '' : `<button class="ex-act" data-del="${r.rowIndex}">✕</button>`}
    </td></tr>`;
}

// ── Add / Edit modal ──
function openExpModal(rowIndex) {
  _incFrom = null;                                                     // A417 — set again by _incPrefill
  { const n = document.getElementById('expFromInc'); if (n) n.style.display = 'none'; }
  const rec = rowIndex ? allExp.find(r => String(r.rowIndex) === String(rowIndex)) : null;
  document.getElementById('expModalTitle').textContent = rec ? 'Edit Expense' : 'Add Expense';
  document.getElementById('expRowIndex').value = rec ? rec.rowIndex : '';
  document.getElementById('fDate').value = rec ? flowDate(rec.date) : flowToday();
  document.getElementById('fType').value = rec ? rec.type : 'Operating';
  document.getElementById('fCategory').value = rec ? (rec.category || '') : '';
  document.getElementById('fVoucher').value = rec ? (rec.voucherNo || '') : '';
  document.getElementById('fClient').value = rec ? (rec.client || '') : '';
  document.getElementById('fDescription').value = rec ? (rec.description || '') : '';
  document.getElementById('fAmount').value = rec ? rec.amount : '';
  document.getElementById('fToll').value = rec && rec.toll ? rec.toll : '';
  document.getElementById('fFuel').value = rec && rec.fuel ? rec.fuel : '';
  document.getElementById('fMeals').value = rec && rec.meals ? rec.meals : '';
  document.getElementById('fLoad').value = rec && rec.loadBalance ? rec.loadBalance : '';
  document.getElementById('fOther').value = rec && rec.other ? rec.other : '';
  document.getElementById('fNotes').value = rec ? (rec.notes || '') : '';
  // A320 — the books fields
  document.getElementById('fPaidFrom').value = rec ? (rec.paidFrom || '') : '';
  document.getElementById('fTin').value = rec ? (rec.supplierTin || '') : '';
  document.getElementById('fSi').value = rec ? (rec.siNo || '') : '';
  document.getElementById('fVat').value = rec && rec.vatAmount ? rec.vatAmount : '';
  document.getElementById('expFormMsg').style.display = 'none';
  document.getElementById('expModal').classList.add('open');
}
function closeExpModal() { _incFrom = null; document.getElementById('expModal').classList.remove('open'); }

async function submitExpense() {
  const ri = document.getElementById('expRowIndex').value;
  const category = document.getElementById('fCategory').value.trim();
  const description = document.getElementById('fDescription').value.trim();
  if (!category) return formErr('Category is required.');
  if (!description) return formErr('Description is required.');
  const num = id => { const v = parseFloat(document.getElementById(id).value); return isNaN(v) ? 0 : v; };
  const amtRaw = document.getElementById('fAmount').value.trim();
  const payload = {
    date: document.getElementById('fDate').value, type: document.getElementById('fType').value,
    category, voucherNo: document.getElementById('fVoucher').value.trim(),
    client: document.getElementById('fClient').value.trim(), description,
    toll: num('fToll'), fuel: num('fFuel'), meals: num('fMeals'), loadBalance: num('fLoad'), other: num('fOther'),
    notes: document.getElementById('fNotes').value.trim(),
  };
  if (amtRaw !== '') payload.amount = parseFloat(amtRaw);
  // A320 — sent only when filled, so an edit never blanks what the books already know
  const pf = document.getElementById('fPaidFrom').value, tin = document.getElementById('fTin').value.trim(), si = document.getElementById('fSi').value.trim();
  if (pf) payload.paidFrom = pf;
  if (tin) payload.supplierTin = tin;
  if (si) payload.siNo = si;
  if (num('fVat') > 0) payload.vatAmount = num('fVat');
  const fromInc = (!ri && _incFrom) ? _incFrom : null;                 // A417
  if (fromInc) payload.legacyKey = fromInc.key;
  const btn = document.getElementById('expSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    let res;
    if (ri) {
      payload.rowIndex = ri;
      const was = allExp.find(r => String(r.rowIndex) === String(ri));
      if (was && was.expNo) payload.expNo = was.expNo;   // A325 — refused if that row now holds another expense
      res = await postFlow('updateExpense', payload);
    }
    else res = await postFlow('addExpense', payload);
    if (!res || !res.success) throw new Error((res && res.message) || 'Save failed.');
    let done = res.message || 'Saved.';
    if (fromInc && res.expNo) {                                         // A417 — off accounting's list
      let marked = null;
      try { marked = await apiMarkIncentiveRecorded(fromInc.id, res.expNo); } catch (e) { marked = null; }
      done = 'Recorded as ' + res.expNo + ' in Expenses.' + (marked && marked.success ? '' :
        ' (The incentive could not be marked — open it again from the accounting home; it will find this expense.)');
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
    }
    closeExpModal();
    flash(done, true);
    await loadExpenses(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) {
    formErr(e.message);
  } finally {
    btn.disabled = false; btn.textContent = 'Save';
  }
}

// Fold any legacy G&A / Other expenses into the single Operating (OpEx) umbrella. Run-once, safe to repeat.
async function reclassSalaries() {
  if (!await flowConfirm('Fold ALL expenses into Operating (OpEx)? Legacy General & Administrative / Other rows move to OpEx. Safe to run once.')) return;
  const btn = document.getElementById('reclassSalariesBtn');
  btn.disabled = true; btn.textContent = 'Folding…';
  try {
    const r = await postFlow('reclassifyExpenses', { type: 'Operating' });   // no category → all rows
    if (!r || !r.success) throw new Error((r && r.message) || 'Reclassify failed.');
    flash(r.message || 'Folded into OpEx.', true);
    await loadExpenses(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) {
    flash(e.message, false);
  } finally {
    btn.disabled = false; btn.textContent = 'Fold legacy → OpEx';
  }
}

async function delExpense(rowIndex) {
  const rec = allExp.find(r => String(r.rowIndex) === String(rowIndex));
  if (!rec) return;
  if (!await flowConfirm(`Delete expense ${rec.expNo} (${rec.category} · ${flowMoney(rec.amount, 'PHP')})?`)) return;
  try {
    const res = await postFlow('deleteExpense', { rowIndex, expNo: rec.expNo });   // A325 — the row must still be this one
    if (!res || !res.success) throw new Error((res && res.message) || 'Delete failed.');
    flash('Expense deleted.', true);
    await loadExpenses(); if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { flash(e.message, false); }
}

function formErr(msg) {
  const m = document.getElementById('expFormMsg');
  m.style.display = 'block'; m.textContent = msg; m.style.color = 'var(--hx-warn)';
}
function flash(text, ok) {   // A432 — 4.3: the same message box as every other flow page
  const m = document.getElementById('msg');
  if (m) m.style.color = '';
  flowMsg('msg', text, ok);
}
