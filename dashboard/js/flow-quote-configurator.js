/* flow-quote-configurator.js — A172/A173 Quote Configurator.
 *
 * The preview on the right is the REAL PDF from /flow/quotation-pdf, not an HTML lookalike.
 * A replica would mean two independent layout engines — ReportLab measuring flowables in points and a
 * browser measuring CSS — and they do not agree about where a page ends. The preview would then be
 * confidently wrong about the orphaned signature block it exists to catch. Rendering the real
 * document costs a round trip; the totals update instantly in JS so the page still feels live.
 *
 * TWO MODES:
 *   free    — the rep builds the lines (director/admin). Items are editable.
 *   fromPR  — ?fromPR=<prNo>, the process-flow path. Lines come from the purchase request at
 *             management's Final Price and are DISPLAY-ONLY, because createQuotationFromPR rebuilds
 *             every line server-side from PricingRequestItems and ignores whatever the browser sends.
 *             Editable fields there would silently discard the rep's work.
 */

let qcSession = null;
let qcRole = '';
let qcRecommended = '';        // A205 — which option the stored total is built from
/* A205 — alternative offers stay INERT until the whole chain supports them: FlowAPI.gs v111 for the
   Option No column, and a PDF generator that renders options as alternatives. Ungated, a user could
   tag two options and get a document that quietly SUMS them — the exact overstatement this feature
   exists to prevent, shipped as a feature. Off means the column is hidden and every line is an
   ordinary charged item: precisely today's behaviour. */
let qcOptionsEnabled = false;
let qcItems = [];                 // [{ lineKey, itemNo, itemName, qty, price, uom, origItemNo, origItemName, itemId, vat, imageDataUrl }]
let qcSeq = 0;                    // monotonic — a slow response from an older edit must never win
let qcAbort = null;
let qcTimer = null;
let qcLastUrl = '';
let qcPhotoTarget = '';
let qcQuotationNo = '';           // set once saved, so a second Finalize updates instead of duplicating
/* A241 — which document design this record renders in. A quotation that predates the redesign keeps
   design 1 until someone edits it, so a client's copy never silently restyles itself; a new one, and
   any record saved from here, is design 2. Read from layoutJson.v on load, stamped by qcLayoutJson()
   on save. */
let qcDesignVersion = 2;

/* A242 — WHICH DESIGN THE LIVE PREVIEW RENDERS AT, and why it is not simply qcDesignVersion.
 *
 * Reported as "the group feature doesn't work": a rep opened an existing quotation, typed a Group on
 * a line, and the preview showed no band. Nothing was broken — the record predated A241, so
 * qcDesignVersion loaded as 1, and design 1 has no bands at all. But qcLayoutJson() stamps v:2 on
 * EVERY save, so the moment they pressed Finalize the document would have banded. The preview was
 * showing a design the save was never going to produce.
 *
 * So the rule is: preview what the save will write.
 *   • 'document' mode regenerates a PDF that has already gone out and must reproduce it faithfully
 *     (qcRegenerateOnly), so it keeps the version the record was stored at.
 *   • 'edit' mode always saves v:2, so it always previews 2.
 */
function qcPreviewDesign() {
  return (qcMode === 'document') ? qcDesignVersion : 2;
}
let qcFromPr = '';                // the process-flow path
let qcLocked = false;             // items display-only (fromPR, and A176 document mode)
/* A242 — line selection on the fromPR path. `qcPartial` says the rows carry PR-line state; the
   CHECKBOXES only appear once the backend is known to understand a `lines` parameter, because an
   older one ignores it and quotes everything — a rep would tick 3 and send 5 to a client. Set async
   below; until it resolves the column stays hidden and the save sends no selection, which is exactly
   the old behaviour. */
let qcPartial = false;
let qcPartialUI = false;
/* THE LINES THIS QUOTATION WILL ACTUALLY CARRY. One definition, read by the total, the live preview
   and the layout blob alike — if any of them disagreed, the rep would approve a figure the document
   does not show. Off the fromPR path it is simply every row, which is what it has always been. */
function qcQuotedItems() {
  return (qcPartial && qcPartialUI) ? qcItems.filter(i => !i.prTaken && i.qtSel) : qcItems;
}
if (typeof flowVersionAtLeast === 'function') {
  flowVersionAtLeast(136).then(v => {
    qcPartialUI = !!v;
    if (qcPartialUI && qcPartial && typeof qcRenderItems === 'function') qcRenderItems();
  }).catch(() => { qcPartialUI = false; });
}
let qcInventory = [];             // for the admin free-type datalist
/* A178 — item photos. `qcPhotoDocs` is what Drive already holds (lineKey -> docId) and `qcPhotoDirty`
   is what changed in THIS session; together they are the idempotence rule — stored and not dirty means
   the save skips it, so an unedited regenerate issues no writes at all. `qcPhotoFailed` is the safety
   catch: if the read-back could not run we must REFUSE to file, because the new PDF would silently
   replace a good one with a photo-less copy. */
let qcPhotoDocs = {};
let qcPhotoDirty = {};
let qcPhotoLoad = null;           // the in-flight read-back — every save awaits it first
let qcPhotoFailed = false;
let qcPreviewPhotos = false;      // include images in the NEXT completed preview render, once
/* A176 — one surface, two modes:
     'edit'     the record is Draft/Rejected and the viewer may change it. Finalize writes the
                record (updateQuotation / createQuotation) AND files the PDF.
     'document' anything else. The money is locked to the record and the button only re-renders and
                re-files the PDF — it never calls updateQuotation, so the A119 status gate is never
                hit and ANY role can refresh the document at ANY status. That is what keeps the A123
                approve-gate escapable: an approver facing a stale/unverified PDF has no Edit and
                could not use one anyway. */
let qcMode = 'edit';
/* A251 — the pricing request the quotation being EDITED was built from. Management reprices the
   request, not the quotation, so without this the new prices have no route into the document the
   client is actually going to receive. */
let qcEditPrNo = '';

const QC_VAT_PCT = 0.12;
const QC_DEBOUNCE = 500;
const QC_WAKE_AFTER = 4000;       // Render's free tier sleeps; say so rather than spin silently

/* A175 — this module no longer owns a page of its own: it is the create half of flow-quotations.html.
   It therefore has NO DOMContentLoaded handler, no auth guard and no navbar call — the host page does
   the auth check once and calls qcInit() from inside its own boot, AFTER the history has rendered, so
   a fault in here can never stop the quotation list from loading. */
function qcInit(opts) {
  qcSession = (opts && opts.session) || null;
  if (!qcSession) {
    try { qcSession = JSON.parse(localStorage.getItem('session') || '{}'); } catch (e) { qcSession = {}; }
  }
  qcRole = qcSession.role || '';

  const d = document.getElementById('qcDate');
  if (d) d.value = (typeof flowToday === 'function') ? flowToday() : hxToday();

  qcPrefillDoc();
  qcBindInputs();
  const photo = document.getElementById('qcPhotoInput');
  if (photo) photo.addEventListener('change', qcPhotoChosen);

  qcAddRow();
  if (qcRole === 'admin' || qcRole === 'director') qcLoadInventory();
  qcRenderTotals();
  const sec = document.getElementById('qcCreate');       // A424 — opened before the page had started: load the picker now
  if (sec && sec.hasAttribute && !sec.hasAttribute('hidden')) qcEnsureClientPick();
}

/* Show/hide the create half. Collapsed on a plain visit so the history is the landing view; opened by
   the New Quotation buttons, by ?fromPR=, and by Edit/Revise. */
function qcToggleCreate(open) {
  const sec = document.getElementById('qcCreate');
  if (!sec) return false;
  const show = (open === undefined) ? sec.hasAttribute('hidden') : !!open;
  if (show) sec.removeAttribute('hidden'); else sec.setAttribute('hidden', '');
  const btn = document.getElementById('qcToggleBtn');
  if (btn) btn.textContent = show ? '▲ Hide' : '+ New Quotation';
  if (show) {
    qcEnsureClientPick();       // A407 — the rep's Client Book, read the first time the builder opens
    qcRenderItems();            // re-measure now that the section is laid out
    qcSchedulePreview();
    try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* older browsers */ }
  }
  return show;
}

/* Clear the builder back to a blank quotation (leaves the remembered doc defaults in place). */
let qcWasV3 = false;   // A452 — the quotation in the form was made on the new page
function qcResetForm() {
  qcWasV3 = false;
  qcQuotationNo = '';
  qcPdfPendingNo = '';                                    // A385
  const more = document.getElementById('qcMore'); if (more) more.open = true;
  const sw = document.getElementById('qcSubmitWrap'); if (sw) sw.hidden = true;
  const nh = document.getElementById('qcNoHint'); if (nh) nh.hidden = true;
  /* A281 — back to a supply quotation. Without this, building a hire and then pressing New would
     leave the next one silently typed as a service quotation. qcTypeChanged() runs at the END of
     this function, once the items are cleared: the column HEADINGS are its business, not
     qcRenderItems', so resetting without it leaves "Duration / Rate" and two orphaned header cells
     above rows that no longer have them. */
  const qcTypeEl = document.getElementById('qcQuoteType'); if (qcTypeEl) qcTypeEl.value = '';
  const qcKindEl = document.getElementById('qcServiceKind'); if (qcKindEl) qcKindEl.value = '';
  const qcTermsEl = document.getElementById('qcServiceTerms'); if (qcTermsEl) qcTermsEl.value = '';
  qcEditPrNo = '';                                        // A251
  qcDesignVersion = 2;          // A241 — a brand-new quotation is born on the new design
  qcFromPr = '';
  qcLocked = false;
  qcMode = 'edit';
  qcItems = [];
  qcPhotoDocs = {}; qcPhotoDirty = {}; qcPhotoLoad = null; qcPhotoFailed = false; qcPreviewPhotos = false;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('qcNo', ''); set('qcCustomer', ''); set('qcSubject', ''); set('qcDiscount', 0);
  set('qcDate', (typeof flowToday === 'function') ? flowToday() : hxToday());
  set('qcNote', ''); set('qcPlantSite', '');
  qcResetClientPick();          // A407 — no client chosen, and the details a pick filled are cleared
  qcFillSalespeople();
  /* A178 — these three selects are RESTORED by qcLoadExisting but were never reset, so they leaked
     into the next quotation: after viewing one saved with photos off, every later save silently
     blanked its images. qcVat leaking matters most — it is inside the A123 freshness stamp, so the
     wrong VAT option would be stamped onto a brand-new quotation. Safe here because qcLoadExisting
     resets FIRST and restores afterwards. */
  set('qcPhotos', 'on'); set('qcVat', 'inclusive'); set('qcDescMode', 'long');
  const br = document.getElementById('qcBrochures'); if (br) br.value = '';
  const msg = document.getElementById('qcMsg'); if (msg) msg.innerHTML = '';
  const title = document.getElementById('formTitle'); if (title) title.textContent = 'New Quotation';
  const btn = document.getElementById('qcFinalizeBtn'); if (btn) btn.disabled = false;
  qcSyncLock();
  qcTypeChanged();              // A281 — headings and the hire cells, back to supply
  qcAddRow();                   // renders + reschedules the preview
}

/* Start a brand-new quotation: clear whatever was loaded, then open the builder. */
function qcNewQuotation() {
  qcResetForm();
  qcToggleCreate(true);
}

/* A176 — the single opener the history row uses, for both jobs.
   mode 'edit'     → change the quotation (Draft/Rejected, sales/admin).
   mode 'document' → regenerate/refile its PDF only, at any status, for any role. */
/* A257 — RE-READ THE RECORD BEFORE EDITING IT.
   This used to open whatever `qList` held. `qList` is an in-memory array filled once on page load
   and refreshed only by an explicit action, so a page left open goes stale without limit — the 60s
   read cache does not help, because nothing re-reads. Editing from a stale copy then writes it back:
   updateQuotation rewrites every line from the payload, so the rep silently reverts whatever changed
   in the meantime and sees the OLD description with a price they know is right, which is exactly how
   2026-426-KIM-SPI presented. Re-reading costs one request and removes the whole class of problem.
   Falls back to the cached row if the read fails — better to edit a stale record than to be unable
   to open it at all — and says so rather than pretending it is current. */
async function qcOpen(no, mode, record) {
  let q = record || null;
  if (!q) {
    try {
      const r = await fetchFlow('getQuotations', {}, { fresh: true });
      q = ((r && r.data) || []).find(x => String(x.quotationNo) === String(no)) || null;
      if (typeof qList !== 'undefined' && Array.isArray(qList) && r && r.data) qList = r.data;
    } catch (e) {
      q = (typeof qList !== 'undefined')
        ? qList.find(x => String(x.quotationNo) === String(no)) : null;
      if (q) qcMsg('Could not re-read ' + no + ' just now — editing the copy this page already had. '
        + 'Reload before saving if someone else may have changed it.', false);
    }
  }
  if (!q) { alert('Quotation ' + no + ' is not in the list — hit Refresh and try again.'); return; }
  qcMode = (mode === 'document') ? 'document' : 'edit';
  qcToggleCreate(true);
  qcLoadExisting(q);
}

/* Lock/unlock the commercial half. In document mode the figures MUST match the record — a document
   that disagrees with its own record is exactly what A123 flags as out of date, and on a Pending
   quotation that blocks its own approval. Prices change through Edit/Revise, which re-enter approval. */
function qcSyncLock() {
  const lockMoney = (qcMode === 'document');   // NOT qcLocked — ?fromPR locks only the item rows
  ['qcNo', 'qcDate', 'qcCustomer', 'qcDiscount', 'qcVat'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = lockMoney;
    el.title = lockMoney ? 'Locked to the saved quotation — use Edit or Revise to change the figures.' : '';
  });
  const btn = document.getElementById('qcFinalizeBtn');
  if (btn) {
    btn.textContent = qcFinalizeLabel();
    /* A178 — refuse rather than destroy. If the archived photos could not be read back, filing now
       would replace a good document with a photo-less copy, and the rep would have no way to tell. */
    if (qcPhotoFailed) {
      btn.disabled = true;
      btn.title = 'The saved product photos could not be read back — filing now would produce a '
                + 'document without them. Reload the page and reopen this quotation.';
    } else if (btn.title && btn.title.indexOf('product photos') === 0) {
      btn.title = '';
    }
  }
  const hint = document.getElementById('qcModeHint');
  if (hint) hint.style.display = (qcMode === 'document') ? '' : 'none';
  qcSyncRefreshBtn();                                     // A251
}

/* Edit/Revise from the history: load a saved quotation into the builder so the same surface that
   creates a document also revises it. Finalize then routes through updateQuotation. */
function qcLoadExisting(q) {
  if (!q) return;
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const dt = (typeof flowDate === 'function') ? flowDate : (v => String(v || '').slice(0, 10));
  const mode = qcMode;            // qcResetForm clears it — the caller's choice must survive the wipe
  qcResetForm();
  qcMode = mode;
  qcQuotationNo = String(q.quotationNo || '');
  qcEditPrNo = String(q.prNo || '');                      // A251
  qcSyncClientPick();                                     // A407 — a saved quotation keeps its client: no picker
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = (v == null ? '' : v); };
  set('qcNo', q.quotationNo);
  set('qcDate', dt(q.date));
  set('qcCustomer', q.customer);
  set('qcSubject', q.subject);
  set('qcDiscount', num(q.discountPct) || 0);

  // Layout JSON (A172) — restore the template, photo switch and the three summary blocks.
  let lay = {}; try { lay = q.layoutJson ? (JSON.parse(q.layoutJson) || {}) : {}; } catch (e) { lay = {}; }
  qcDesignVersion = Number(lay.v) || 1;   // A241 — absent means this record predates the redesign
  if (lay.photos === false) set('qcPhotos', 'off');
  const blocks = lay.blocks || {};
  [['qcBlkScope', 'scope', 'qcScope'], ['qcBlkExcl', 'exclusions', 'qcExclusions'],
   ['qcBlkOpts', 'options', 'qcOptions']].forEach(([cb, key, ta]) => {
    const on = !!(blocks[key] || lay[key]);
    const c = document.getElementById(cb); if (c) c.checked = on;
    if (lay[key]) set(ta, lay[key]);
  });
  qcSyncBlocks();

  // Document fields from the record's last PDF stamp, so regenerating reproduces the same document.
  let prev = {}; try { prev = q.pdfData ? (JSON.parse(q.pdfData) || {}) : {}; } catch (e) { prev = {}; }
  if (prev.doc) {
    [['address', 'qcAddress'], ['attention', 'qcAttention'], ['designation', 'qcDesignation'],
     ['email', 'qcEmail'], ['rfqNo', 'qcRfq'], ['validity', 'qcValidity'], ['delivery', 'qcDelivery'],
     ['payment', 'qcPayment'], ['warranty', 'qcWarranty'], ['sigName', 'qcSigName'],
     ['sigDesignation', 'qcSigDesignation'], ['sigViber', 'qcSigViber'], ['sigMobile', 'qcSigMobile'],
     ['sigEmail', 'qcSigEmail'], ['note', 'qcNote'], ['plantSite', 'qcPlantSite']]
      .forEach(([k, id]) => { if (prev.doc[k]) set(id, prev.doc[k]); });
    if (prev.vatOption) set('qcVat', prev.vatOption);
    if (prev.descMode) set('qcDescMode', prev.descMode);
  }
  if (!document.getElementById('qcRfq').value && q.clientRefNo) set('qcRfq', q.clientRefNo);
  /* A178 — plant site precedence: the last filed document wins, then the stored column. The document
     is what the client received, and it is the only one of the two that an edit here can update
     (updateQuotation does not write the Plant Site column), so preferring the column would silently
     revert a rep's correction the next time they opened the quotation. */
  if (!document.getElementById('qcPlantSite').value && q.plantSite) set('qcPlantSite', q.plantSite);
  // A218 — show whose deal it is. `salesperson` is resolved server-side (the column, then the
  // initials in the number, then the creator), so a legacy quotation already reads correctly.
  qcFillSalespeople(q.salesperson || q.createdBy || '');

  qcItems = (q.items || []).map(it => ({
    lineKey: it.lineKey || qcLineKey(),
    itemNo: it.itemNo || 'N/A', itemName: it.itemName || it.itemNo || '',
    qty: num(it.qty), price: num(it.price), uom: it.uom || '',
    origItemNo: it.origItemNo || '', origItemName: it.origItemName || '',
    itemId: it.itemId || '', vat: it.vat || '', imageDataUrl: '',
    optionNo: String(it.optionNo || '').trim(),            // A205
    // A281 — the hire shape, straight off QuotationItems. A supply line reads three blanks.
    chargeKind: String(it.chargeKind || '').trim(),
    rateBasis: String(it.rateBasis || '').trim() || String(it.uom || '').trim(),
    duration: num(it.duration) || '',                      // A452 — never read back before, so opening a hire to edit set it to 1 day
    scope: ''                                              // A235 — filled from layoutJson just below
  }));
  /* A281 — the quotation's own type, restored BEFORE the rows render so the columns come back with
     the right headings and the hire cells are present. The rental terms are not a QuotationItems or
     Quotations column: like scope and the note blocks they ride the Layout JSON the configurator
     already round-trips. */
  const qcTypeSel = document.getElementById('qcQuoteType');
  if (qcTypeSel) qcTypeSel.value = String(q.type || '').trim().toLowerCase() === 'service' ? 'Service' : '';
  const qcKindIn = document.getElementById('qcServiceKind');
  if (qcKindIn) qcKindIn.value = String(q.serviceKind || '');
  const qcSvcTerms = document.getElementById('qcServiceTerms');
  if (qcSvcTerms) qcSvcTerms.value = String(lay.serviceTerms || '');
  qcTypeChanged();
  /* A235 — put each item's scope of supply back on its line. It is NOT in `q.items`: QuotationItems
     has no scope column and deliberately never will (adding one is the width trap that has bitten
     this codebase five times, and no total, sales order or commission reads scope). It lives in the
     Layout JSON blob the configurator already round-trips, keyed by Line Key. */
  const qcScopeStore = Array.isArray(lay.itemScopes) ? lay.itemScopes : [];
  if (qcScopeStore.length) {
    // A240 — the WHOLE entry is carried now (scope, blocks, hidden flag), not just the scope string,
    // so the three travel together through both the identity path and the positional fallback below.
    const byKey = {};
    qcScopeStore.forEach(e => { if (e && e.k) byKey[String(e.k)] = e; });
    /* Positional fallback, and only under two conditions at once. createQuotationFromPR rebuilds every
       line server-side from PricingRequestItems and assigns NEW Line Keys, so the keys stored on that
       first save match nothing and identity alone would drop the scope the rep had already typed.
       Requiring that NO key matched and that the counts agree is what stops the fallback ever
       shuffling scope between items on an ordinary edit, where identity is available and correct. */
    const anyKeyHit = qcItems.some(i => byKey[String(i.lineKey)] !== undefined);
    const alignable = !anyKeyHit && qcScopeStore.length === qcItems.length;
    qcItems.forEach((it, idx) => {
      const hit = byKey[String(it.lineKey)];
      const e = (hit !== undefined) ? hit : (alignable ? (qcScopeStore[idx] || {}) : {});
      it.scope = String(e.s || '');
      it.blocks = (Array.isArray(e.blocks) ? e.blocks : [])
                    .map(b => ({ t: String((b || {}).t || ''), b: String((b || {}).b || '') }));
      it.hidePrice = !!e.hide;
      it.group = String(e.g || '');                                   // A241
      it.more = {};                                        // A452 — what only the new page writes (asked for, brand, model, client's code, details) rides along untouched
      ['ask', 'br', 'md', 'cc', 'sp'].forEach(k => { if (e[k] && e[k].length) it.more[k] = e[k]; });
    });
  }
  qcWasV3 = Number(lay.v) >= 3;
  // A205: restore which option the stored total was built from, so reopening and re-saving does not
  // silently re-target the total to the cheapest.
  qcRecommended = String(q.recommendedOption || '').trim();
  if (qcRecommended && !qcItems.some(i => i.optionNo === qcRecommended)) qcRecommended = '';
  if (!qcItems.length) qcItems = [{ lineKey: qcLineKey(), itemNo: '', itemName: '', qty: 1, price: 0,
    uom: '', origItemNo: '', origItemName: '', itemId: '', vat: '', imageDataUrl: '', optionNo: '',
    scope: '' }];                                          // A235
  // Document mode locks the figures (items included) but leaves the photo buttons live, because the
  // document half of the builder is where photos are managed.
  qcLocked = (qcMode === 'document');
  qcRenderItems();
  qcSyncLock();
  /* A178 — put the saved product photos back on their lines. Fire-and-forget on purpose: this function
     is called straight from inline onclick attributes in flow-quotations.js, so making it async would
     un-await it at every one of those call sites. qcSavePdf awaits qcPhotoLoad instead. */
  if (qcQuotationNo) qcPhotoLoad = qcLoadPhotos(qcQuotationNo);

  const esc = hxEsc;
  const title = document.getElementById('formTitle');
  const savedDate = dt(q.date);
  const today = (typeof flowToday === 'function') ? flowToday() : hxToday();
  if (qcMode === 'document') {
    if (title) title.textContent = 'Document — ' + qcQuotationNo;
    /* A179 — document mode CANNOT move the date: it never calls updateQuotation (that is what lets an
       approver refile a document for a quotation they may not edit), and the freshness check compares
       the document's stamp against the record both here and in Apps Script — where a mismatch is a hard
       refusal to approve. Printing today while the record said otherwise would make the quotation
       permanently unapprovable, so say plainly which date it will carry. */
    qcBanner('Rebuilding the document for <strong>' + esc(qcQuotationNo) + '</strong> (' + esc(q.status || 'Draft')
      + '). The figures are locked to the saved quotation; change the terms, signatory or summary blocks, '
      + 'then <strong>Regenerate &amp; file PDF</strong>. Nothing about the quotation itself is altered — '
      + 'it keeps its saved date, <strong>' + esc(savedDate) + '</strong>. To date it today, use Edit '
      + '(Draft or Rejected) or Revise (Approved or Sent).');
  } else {
    if (title) title.textContent = 'Edit ' + qcQuotationNo;
    /* A179 — you are re-issuing it now, so it carries today's date. Done here rather than silently at
       save time so the rep can see it in the Date field and put the old one back if they only came to
       fix a typo. */
    let dateNote = '';
    if (savedDate && savedDate !== today) {
      set('qcDate', today);
      dateNote = ' Dated <strong>' + esc(today) + '</strong> because you are re-issuing it now — set the '
               + 'Date field back to ' + esc(savedDate) + ' if it should keep its original date.';
    }
    qcBanner('Editing <strong>' + esc(qcQuotationNo)
      + '</strong>. Finalize saves the changes and refiles the PDF — a re-priced quotation goes back '
      + 'through approval before it can be sent.' + dateNote);
  }
  if (qcRole === 'admin' || qcRole === 'director') qcLoadInventory();
  qcOnChange();
}

/* A178 — put a quotation's archived item photos back on their lines.

   The server half has existed since A172 (v99) and nothing ever called it, which is the whole bug:
   every regenerate rebuilt the document from lines whose photo had been blanked, and filed that
   photo-less PDF over the good one in Drive. A123's stale-PDF banner pushes users down exactly that
   path, so the damage was routine rather than rare.

   Photos are ordinary Documents rows (module Quotation, docType 'Item Photo') with the line key in the
   filename — the same store getQuotationPhotos reads. */
async function qcLoadPhotos(no) {
  qcPhotoDocs = {}; qcPhotoDirty = {}; qcPhotoFailed = false;
  const btn = document.getElementById('qcFinalizeBtn');
  // Hold the save shut while Drive is being read. getQuotationPhotos fetches one blob per photo, so
  // this window is seconds long on a photo-heavy quotation — and a Regenerate inside it would file a
  // document missing the very photos still in flight.
  if (btn) { btn.disabled = true; btn.textContent = 'Loading photos…'; }
  try {
    const r = await fetchFlow('getQuotationPhotos', { quotationNo: no }, { fresh: true });
    const dupes = [];
    ((r && r.data) || []).forEach(d => {
      const k = String(d.lineKey || '');
      if (!k) return;                       // a filename _photoLineKey could not parse
      // addDocument carries no idempotency token and postFlow does not retry it, so a response lost
      // after the write leaves a second row for one line. Sheet order is append order: newest wins.
      if (qcPhotoDocs[k]) dupes.push(qcPhotoDocs[k].docId);
      qcPhotoDocs[k] = { docId: d.docId };
      const it = qcItems.find(i => String(i.lineKey) === k);
      if (it) it.imageDataUrl = 'data:' + (d.mimeType || 'image/jpeg') + ';base64,' + d.base64;
    });
    dupes.forEach(id => { postFlow('deleteDocument', { docId: id }).catch(() => {}); });
    qcPreviewPhotos = true;                 // show them once, so the rep can see they are really there
    qcRenderItems();
    qcOnChange();
  } catch (e) {
    qcPhotoFailed = true;
    qcMsg('The saved product photos could not be read back, so filing a new PDF now would lose them. '
        + 'Reload the page and reopen this quotation, or re-attach each photo by hand.', false);
  } finally {
    if (btn) btn.disabled = false;
    qcSyncLock();                           // restores the mode-correct label, or keeps the hard stop
  }
}

/* Doc fields are remembered per user. A176 — read BOTH key casings: the retired PDF dialog saved
   `Validity`/`SigName`, this builder saves `validity`/`sigName`. Without the fallback every rep would
   silently lose their remembered signature block the day the dialog went away. */
function qcPrefillDoc() {
  let d = {};
  try { d = (typeof flowLoadDefaults === 'function' ? flowLoadDefaults('quotation') : {}) || {}; } catch (e) { d = {}; }
  const pick = k => d[k] || d[k.charAt(0).toUpperCase() + k.slice(1)] || '';
  const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
  /* A385 — the CLIENT's address, attention, designation and email are no longer carried from the last quotation:
     they were the previous client's, and on a quotation from a request they won over the request's own (which only
     filled empty boxes). Only the rep's own defaults carry over: terms, validity, signatory. */
  set('qcValidity', pick('validity') || '30 days');
  set('qcDelivery', pick('delivery') || '1-3 weeks upon receipt of order');
  set('qcPayment', pick('payment') || '30 days upon delivery and receipt of invoice');
  set('qcWarranty', pick('warranty') || '1 year');
  set('qcSigName', pick('sigName') || qcSession.name || '');
  set('qcSigDesignation', pick('sigDesignation'));
  set('qcSigViber', pick('sigViber'));
  set('qcSigMobile', pick('sigMobile'));
  set('qcSigEmail', pick('sigEmail'));
  set('qcScope', pick('scope'));
  set('qcExclusions', pick('exclusions'));
  set('qcOptions', pick('options'));
  ['Scope', 'Excl', 'Opts'].forEach((k, i) => {
    const src = [pick('scope'), pick('exclusions'), pick('options')][i];
    if (src) document.getElementById('qcBlk' + k).checked = true;
  });
  qcSyncBlocks();
}

function qcBindInputs() {
  ['qcNo', 'qcDate', 'qcCustomer', 'qcSubject', 'qcDiscount', 'qcVat', 'qcPhotos', 'qcDescMode',
   'qcAddress', 'qcAttention', 'qcDesignation', 'qcEmail', 'qcRfq', 'qcPlantSite', 'qcValidity', 'qcDelivery',
   'qcPayment', 'qcWarranty', 'qcSigName', 'qcSigDesignation', 'qcSigViber', 'qcSigMobile',
   'qcSigEmail', 'qcNote', 'qcScope', 'qcExclusions', 'qcOptions']
    .forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', qcOnChange);
      el.addEventListener('change', qcOnChange);
    });
  ['qcBlkScope', 'qcBlkExcl', 'qcBlkOpts'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => { qcSyncBlocks(); qcOnChange(); });
  });
  // A385: a client with a priced request waiting is quoted from it, not by hand a second time
  const cu = document.getElementById('qcCustomer');
  if (cu) cu.addEventListener('change', qcReadyPrHint);
  // A385: the "Send for approval now" tick names the button
  const sn = document.getElementById('qcSubmitNow');
  if (sn) sn.addEventListener('change', () => { const b = document.getElementById('qcFinalizeBtn'); if (b) b.textContent = qcFinalizeLabel(); });
  // A178: turning photos back on is a photo-set change, so let the next preview carry the images.
  const ph = document.getElementById('qcPhotos');
  if (ph) ph.addEventListener('change', () => { qcPreviewPhotos = true; });
}

function qcSyncBlocks() {
  const pair = [['qcBlkScope', 'qcScopeWrap'], ['qcBlkExcl', 'qcExclWrap'], ['qcBlkOpts', 'qcOptsWrap']];
  pair.forEach(([cb, wrap]) => {
    const on = document.getElementById(cb).checked;
    document.getElementById(wrap).style.display = on ? '' : 'none';
  });
}

function qcOnChange() { qcRenderTotals(); qcSchedulePreview(); }

// ── the process-flow path ───────────────────────────────────────────────────

/* A251 — one request, fetched the way this page has always fetched it: the sales-scoped list first,
   then the unscoped one, because an admin-raised PR is not in a rep's scoped list. Shared by the
   ?fromPR path and by the price refresh, so the two can never disagree about which record is meant. */
async function qcFetchPr(prNo) {
  const want = String(prNo || '');
  if (!want) return null;
  const scoped = flowOwnsRecordsOnly(qcRole) ? { requestedBy: qcSession.name } : {};   // A280
  /* A385 — fresh: a cached copy could still show lines that went out a minute ago */
  let res = await fetchFlow('getPricingRequests', scoped, { fresh: true });
  let pr = ((res && res.data) || []).find(p => String(p.prNo) === want);
  if (!pr && flowOwnsRecordsOnly(qcRole)) {
    res = await fetchFlow('getPricingRequests', {}, { fresh: true });
    pr = ((res && res.data) || []).find(p => String(p.prNo) === want);
  }
  return pr || null;
}

/* ?fromPR=<prNo>. The rep contributes only the quotation number, subject, discount and the layout —
   every line is management's, at management's price. */
let qcPrResult = null, qcPrCustomer = '';   // A385 — what the create said about the request; the request's client
async function qcLoadFromPR(prNo) {
  qcFromPr = String(prNo);
  qcPrResult = null;
  qcMode = 'edit';          // the rep still contributes the number, subject, discount and layout
  qcLocked = true;          // ...but every line is management's, rebuilt server-side
  qcPrClientNo = null;      // A407 — not known until the request is read: the picker waits
  qcSyncLock();
  qcSyncClientPick();
  try {
    const pr = await qcFetchPr(qcFromPr);
    if (!pr) { qcMsg('Purchase Request ' + qcFromPr + ' was not found, or is not returned to you.', false); return; }
    qcPrClientNo = String(pr.clientNo || '');               // A407 — a request on no client may be put on one here
    qcSyncClientPick();

    document.getElementById('qcCustomer').value = pr.customer || '';
    qcPrCustomer = pr.customer || '';
    const subj = document.getElementById('qcSubject');
    const included = (pr.items || []).filter(i => i.included);
    if (!subj.value) {
      const first = (included[0] && (included[0].itemName || included[0].itemNo)) || '';
      subj.value = (pr.customer || '') + (first ? ' — ' + first : '');
    }
    /* A178 — the plant site admin captured at sourcing. It sits OUTSIDE the docJson try below because
       it is a top-level PR field: a request whose doc block is malformed must still carry its
       destination. Without this the first PDF a client receives — the one built right here — had no
       Plant Site row at all, and it only reappeared if someone later reopened and regenerated. */
    const psEl = document.getElementById('qcPlantSite');
    if (psEl && !psEl.value && pr.plantSite) psEl.value = pr.plantSite;

    /* The client's contact block, from what admin captured on the request. A385 — ALWAYS from the request (blank where
       it has nothing), never "only into an empty box": the box could hold the previous client's details. */
    let dj = {};
    try { dj = JSON.parse(pr.docJson || '{}') || {}; } catch (e) { dj = {}; /* a PR without a doc block is fine */ }
    [['qcAddress', dj.companyAddress], ['qcAttention', dj.contactPerson], ['qcDesignation', dj.designation],
     ['qcEmail', dj.contactEmail], ['qcRfq', dj.prNumberClient || dj.rfqNo]].forEach(([id, v]) => {
      const el = document.getElementById(id); if (el) el.value = v || '';
    });
    /* A385 — fewer steps: the document details are already filled from the request, so they fold under More details;
       the number is suggested; and the quotation can go for approval in the same press. */
    const more = document.getElementById('qcMore'); if (more) more.open = false;
    if (qcOneStepOn()) { const sw = document.getElementById('qcSubmitWrap'), cb = document.getElementById('qcSubmitNow'); if (sw) sw.hidden = false; if (cb) cb.checked = true; }
    qcSuggestNo(pr.customer, (included[0] && (included[0].itemName || included[0].itemNo)) || '', false);
    qcSyncLock();

    /* A242 — WHICH LINES ARE STILL AVAILABLE, and which are already out on another quotation.
       flowPrRemaining is the same rule the server applies, so a line offered here is a line the
       server will accept. `quotable` was decided server-side (it needs the quotations' statuses,
       which this page never fetches). */
    const rem = (typeof flowPrRemaining === 'function') ? flowPrRemaining(pr, {})
                                                        : { open: included, ready: included, unpriced: [], quoted: [] };
    const readyLines = {}; rem.ready.forEach(i => { readyLines[String(i.line)] = 1; });
    const openLines = {};  rem.open.forEach(i => { openLines[String(i.line)] = 1; });

    qcItems = included.map(i => ({
      lineKey: qcLineKey(), optionNo: '', itemNo: i.itemNo || 'N/A', itemName: i.itemName || i.itemNo,
      qty: (typeof flowNum === 'function' ? flowNum(i.qty) : +i.qty) || 0,
      price: (typeof flowNum === 'function' ? flowNum(i.finalPrice) : +i.finalPrice) || 0,
      uom: i.uom || '', origItemNo: i.origItemNo || '', origItemName: i.origItemName || '',
      itemId: i.itemId || '', vat: i.vat || '', imageDataUrl: '', scope: '',  // A235
      /* A242 — the PR line this row came from, and its state. `prLine` is what travels back to the
         server as the selection; without it the server would have to re-derive which row is which
         by name, the very matching this codebase has been bitten by before. */
      prLine: (typeof flowNum === 'function' ? flowNum(i.line) : +i.line) || 0,
      prQuotedOn: String(i.quotedOn || ''),
      prTaken: !openLines[String(i.line)],
      prPriced: !!readyLines[String(i.line)],
      // Pre-ticked = priced AND still available. An unpriced line can be ticked, but loudly.
      qtSel: !!readyLines[String(i.line)]
    }));
    if (!qcItems.length) { qcMsg('That request has no included items to quote.', false); return; }

    qcPartial = true;
    qcRenderItems();

    /* A251 — the fully-quoted request. Every line has already gone out, so there is nothing this
       page can create: the table renders entirely disabled and the total is PHP 0.00, which reads
       as a broken page rather than a finished one. Say so plainly, name where the items went, and
       take away the Finalize button rather than leaving one that can only refuse. */
    if (!rem.open.length) {
      const wentTo = [];
      qcItems.forEach(i => {
        if (i.prTaken && i.prQuotedOn && wentTo.indexOf(i.prQuotedOn) < 0) wentTo.push(i.prQuotedOn);
      });
      const esc2 = (typeof flowEsc === 'function') ? flowEsc : (x => x);
      /* A251 — a repriced request lands here, and "nothing to do" is the wrong answer: the rep came
         to get the new price onto the document. If exactly one of the holding quotations is still
         editable, offer to refresh THAT one rather than leaving them to raise a duplicate. */
      const list = (typeof qList !== 'undefined' && Array.isArray(qList)) ? qList : [];
      const editable = wentTo.filter(no => {
        const q = list.find(x => String(x.quotationNo) === String(no));
        const st = q && String(q.status || 'Draft');
        return st === 'Draft' || st === 'Rejected';
      });
      const where = wentTo.length
        ? wentTo.map(n => '<strong>' + esc2(n) + '</strong>').join(' and ')
        : 'an earlier quotation';
      if (editable.length === 1) {
        qcBanner('All ' + included.length + ' item(s) on <strong>' + esc2(qcFromPr)
          + '</strong> are already on ' + where + '. If the request was repriced, update that '
          + 'quotation instead of raising a second one for the same items — one document, one number, '
          + 'and it goes back through approval.<br><button type="button" class="btn btn-primary btn-sm" '
          + 'style="margin-top:.5rem;" onclick="qcOpenAndRefresh(\'' + esc2(editable[0]).replace(/'/g, "\\'")
          + '\')">Open ' + esc2(editable[0]) + ' and update its prices</button>', 'warn');
      } else {
        qcBanner('Nothing left to quote on <strong>' + esc2(qcFromPr) + '</strong>. All '
          + included.length + ' item(s) are already out on ' + where
          + '. To change what the client was sent, reopen that quotation with Revise — creating a '
          + 'second one here would duplicate the same items.', 'warn');
      }
      const fb = document.getElementById('qcFinalizeBtn');
      if (fb) { fb.disabled = true; fb.title = 'Every item on this request has already been quoted.'; }
      qcOnChange();
      return;
    }

    /* Say what this quotation will contain BEFORE the rep presses anything. A partial quotation is
       a deliberate act; discovering afterwards that two lines did not go is how a client ends up
       waiting on an item nobody remembers. */
    const bits = [];
    if (rem.quoted.length) bits.push(rem.quoted.length + ' item(s) are already on a quotation and cannot be re-sent');
    if (rem.unpriced.length) bits.push(rem.unpriced.length + ' item(s) have no price yet and are left unticked');
    qcBanner('Building the quotation for <strong>' + (typeof flowEsc === 'function' ? flowEsc(qcFromPr) : qcFromPr)
      + '</strong>. Item prices are management’s and cannot be changed here — you set the quotation number, '
      + 'subject, discount, layout and each item’s scope. Untick a line to leave it for a later quotation.'
      + (bits.length
          ? '<br><strong>' + rem.ready.length + ' of ' + included.length + ' item(s) are ticked to go on this quotation.</strong> '
            + bits.join('; ') + '. Whatever you leave behind stays on the request and can be quoted later.'
          : ''));
    qcOnChange();
  } catch (e) {
    qcMsg('Could not load ' + qcFromPr + ' — ' + (e.message || 'unknown error'), false);
  }
}

/* ── A251: pull management's current prices into the quotation being edited ──────────────────────
   Management reprices the REQUEST. Nothing carried that back into the quotation the client is going
   to receive, so a repriced request left the rep with two bad options: send the stale figure, or
   raise a second quotation for the same items. This is the third: refresh in place, one document.

   PAIRING. createQuotationFromPR rebuilds every line server-side from PricingRequestItems, in the
   request's own order, and `itemId` is empty on both sides of this book — so position is the only
   key there is. Position alone is exactly the kind of guess that silently reprices the wrong line,
   so it is corroborated: the counts must agree AND every paired line must carry the same name. If
   either test fails this refuses and changes nothing, rather than repricing by luck.

   PRICE **AND** QUANTITY. This began as price-only, on the reasoning that a rep might have set a
   quantity deliberately. That was wrong: the request is management's record of the deal, and on
   PR-202608-058 the quotation carried 18 commissioning days against the request's 20, which put the
   document PHP 692,770 under the figure the business had agreed. Both fields come across, and both
   are itemised in the confirmation so nothing moves without the rep seeing it. */
function qcPairWithPr(prItems) {
  const included = (prItems || []).filter(i => i && i.included);
  if (included.length !== qcItems.length) {
    return { ok: false, why: 'The request now has ' + included.length + ' included item(s) but this '
      + 'quotation has ' + qcItems.length + '. Lines were added or removed, so they can no longer be '
      + 'matched up safely — open the request and rebuild the quotation instead.' };
  }
  /* A255 — A NAME THAT DIFFERS IS NOT AUTOMATICALLY A MISPAIR ANY MORE.
     Management can now re-specify a line — change its model number and description as well as its
     price — so the two sides legitimately disagree on exactly the case this refresh exists to carry.
     Refusing outright, as this did, dead-ends the one flow the rep needs.
     Neither is it safe to wave through: position is still the only key, and a genuine misalignment
     looks the same. So a line where NEITHER the model nor the name still corresponds is reported as
     a re-specification for the rep to confirm, with both texts shown. Counts disagreeing remains a
     hard refusal — that is a real structural mismatch, not an edit. */
  const norm = v => String(v == null ? '' : v).trim().toLowerCase();
  const respec = [];
  for (let n = 0; n < included.length; n++) {
    const aNo = norm(qcItems[n].itemNo), bNo = norm(included[n].itemNo);
    const aNm = norm(qcItems[n].itemName), bNm = norm(included[n].itemName);
    const corroborated = (aNo && aNo === bNo) || (aNm && aNm === bNm);
    if (!corroborated) {
      respec.push({ n,
        wasNo: qcItems[n].itemNo, wasName: qcItems[n].itemName,
        nowNo: included[n].itemNo, nowName: included[n].itemName });
    }
  }
  return { ok: true, rows: included, respec: respec };
}

async function qcRefreshPricesFromPR() {
  if (qcMode !== 'edit' || !qcQuotationNo || !qcEditPrNo) return;
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const M = n => (typeof flowMoney === 'function') ? flowMoney(n, 'PHP') : ('PHP ' + n.toFixed(2));
  const btn = document.getElementById('qcRefreshPrBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try {
    const pr = await qcFetchPr(qcEditPrNo);
    if (!pr) { qcMsg('Could not read ' + qcEditPrNo + ' — it was not found, or is not returned to you.', false); return; }
    const pair = qcPairWithPr(pr.items);
    if (!pair.ok) { qcMsg(pair.why, false); return; }

    const hits = [];
    let oldTotal = 0, newTotal = 0;
    const T = v => String(v == null ? '' : v).trim();
    pair.rows.forEach((src, n) => {
      const it = qcItems[n];
      const wasP = num(it.price), nowP = num(src.finalPrice);
      const wasQ = num(it.qty), nowQ = num(src.qty);
      /* A255 — the model and description move too. They are management's specification of what is
         being sold, and the quotation is the document the client reads. */
      const nowNo = T(src.itemNo) || T(it.itemNo);
      const nowNm = T(src.itemName) || T(it.itemName);
      oldTotal += wasQ * wasP; newTotal += nowQ * nowP;
      if (Math.abs(wasP - nowP) > 0.005 || Math.abs(wasQ - nowQ) > 1e-9
          || nowNo !== T(it.itemNo) || nowNm !== T(it.itemName)) {
        hits.push({ n, name: it.itemName || it.itemNo, wasP, nowP, wasQ, nowQ,
                    wasNo: T(it.itemNo), nowNo, wasNm: T(it.itemName), nowNm });
      }
    });

    if (!hits.length) {
      qcMsg('Already up to date — every line matches ' + qcEditPrNo + '.', true);
      return;
    }
    const say = h => {
      const bits = [];
      if (h.wasNo !== h.nowNo) bits.push('model ' + (h.wasNo || '—') + ' → ' + (h.nowNo || '—'));
      if (h.wasNm !== h.nowNm) bits.push('renamed to "' + h.nowNm + '"');
      if (Math.abs(h.wasQ - h.nowQ) > 1e-9) bits.push('qty ' + h.wasQ + ' → ' + h.nowQ);
      if (Math.abs(h.wasP - h.nowP) > 0.005) bits.push(M(h.wasP) + ' → ' + M(h.nowP));
      return '  • ' + h.name + '\n      ' + bits.join('\n      ');
    };
    const lines = hits.slice(0, 8).map(say).join('\n');
    const more = hits.length > 8 ? '\n  …and ' + (hits.length - 8) + ' more' : '';
    /* A255 — a line whose model AND name both moved cannot be corroborated by either, so position is
       all that is left. Say so explicitly rather than applying it quietly. */
    const rs = (pair.respec || []).length
      ? '\n\nRE-SPECIFIED — neither the model nor the description still matches on '
        + pair.respec.length + ' line(s), so these are paired by position alone. Check them:\n'
        + pair.respec.map(r => '  • line ' + (r.n + 1) + ': was ' + (r.wasNo || '—') + ' "' + r.wasName
            + '"\n      now ' + (r.nowNo || '—') + ' "' + r.nowName + '"').join('\n')
      : '';
    const msg = 'Update ' + qcQuotationNo + ' to match ' + qcEditPrNo + '?\n\n'
      + hits.length + ' of ' + qcItems.length + ' line(s) change:\n' + lines + more + rs
      + '\n\nQuotation total  ' + M(oldTotal) + '  →  ' + M(newTotal)
      + '\n           change  ' + M(newTotal - oldTotal)
      + '\n\nNothing is saved yet — review it, then press Finalize.';
    if (!await flowConfirm(msg)) return;

    hits.forEach(h => {
      qcItems[h.n].price = h.nowP; qcItems[h.n].qty = h.nowQ;
      qcItems[h.n].itemNo = h.nowNo; qcItems[h.n].itemName = h.nowNm;   // A255
    });
    qcRenderItems();
    qcOnChange();
    qcMsg(hits.length + ' line(s) updated from ' + qcEditPrNo + ' — total is now ' + M(newTotal)
      + '. Press Finalize to save; a repriced quotation goes back through approval.', true);
  } catch (e) {
    qcMsg('Could not refresh the prices — ' + (e.message || 'unknown error'), false);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Update prices from the request'; }
  }
}

/* A251 — the button only makes sense on a quotation that (a) is being edited, and (b) came from a
   pricing request. Anything else has no upstream price to pull. */
function qcSyncRefreshBtn() {
  const b = document.getElementById('qcRefreshPrBtn');
  if (!b) return;
  const on = qcMode === 'edit' && !!qcQuotationNo && !!qcEditPrNo && !qcFromPr;
  b.style.display = on ? '' : 'none';
  b.title = on ? 'Pull the current quantities and prices from ' + qcEditPrNo + ' into this quotation' : '';
}

/* A251 — open a quotation for editing and immediately offer its refreshed prices. This is the way
   out of a fully-quoted request: the rep wanted the repriced document, not a second one. */
async function qcOpenAndRefresh(no) {
  if (typeof qcOpen !== 'function') return;
  await qcOpen(no, 'edit');            // A257 — qcOpen re-reads, so this must wait for it
  qcRefreshPricesFromPR();
}

/* A385 — a quotation typed by hand never names a request, so the request stayed "For Quotation" and could be quoted a
   second time (PR-202609-059). When the rep picks a client who has a priced request waiting, say so and offer it. */
async function qcReadyPrHint() {
  if (qcFromPr || qcQuotationNo || qcMode === 'document') return;
  const cust = String((document.getElementById('qcCustomer') || {}).value || '').trim();
  if (!cust || typeof flowPrRemaining !== 'function') return;
  const key = typeof crCanonKey === 'function' ? crCanonKey(cust) : cust.toLowerCase();
  const scoped = flowOwnsRecordsOnly(qcRole) ? { requestedBy: qcSession.name } : {};
  const res = await fetchFlow('getPricingRequests', scoped).catch(() => null);
  const ready = ((res && res.data) || []).filter(r => !r.archived && (r.status === 'Returned to Sales' || r.status === 'Partly Quoted') &&
    (typeof crCanonKey === 'function' ? crCanonKey(r.customer) : String(r.customer || '').toLowerCase()) === key && flowPrRemaining(r).ready.length);
  if (!ready.length || String((document.getElementById('qcCustomer') || {}).value || '').trim() !== cust) return;
  const e = (typeof flowEsc === 'function') ? flowEsc : (x => x);
  qcBanner(ready.map(r => '<strong>' + e(r.prNo) + '</strong>').join(', ') + (ready.length === 1 ? ' is' : ' are') + ' priced and waiting for ' + e(cust) +
    '. Quote from it instead, so the request is closed and its items are not quoted twice. ' +
    ready.slice(0, 3).map(r => '<a class="btn btn-primary btn-sm" style="margin:.4rem .4rem 0 0;" href="flow-quotations.html?fromPR=' + encodeURIComponent(r.prNo) + '">Quote from ' + e(r.prNo) + '</a>').join(''), 'warn');
}

function qcBanner(html, tone) {
  const el = document.getElementById('qcMsg');
  // A251 — 'warn' is for the request that has nothing left to give: not an error, but not business
  // as usual either, and it must not look like the ordinary blue "here is your request" note.
  const skin = tone === 'warn'
    ? 'background:var(--hx-warn-soft);color:var(--hx-warn);border:1px solid var(--hx-warn-line);'
    : 'background:var(--hx-cyan-soft);color:var(--hx-cyan-ink);border:1px solid var(--hx-cyan);';
  el.innerHTML = '<div style="margin:.5rem 0 1rem;padding:.65rem .9rem;border-radius:10px;font-size:.86rem;'
    + skin + '">' + html + '</div>';
}

async function qcLoadInventory() {
  try {
    const r = await fetchFlow('getInventory');
    qcInventory = (r && r.data) || [];
    const dl = document.getElementById('qcInvList');
    if (dl) dl.innerHTML = qcInventory.map(i =>
      `<option value="${(typeof flowEsc === 'function' ? flowEsc(i.itemNo) : i.itemNo)}">${(typeof flowEsc === 'function' ? flowEsc(i.description) : i.description)}</option>`).join('');
  } catch (e) { /* the datalist is a convenience, not a requirement */ }
}

// ── items ───────────────────────────────────────────────────────────────────

function qcLineKey() {
  return 'LK' + Math.random().toString(36).slice(2, 8).toUpperCase() + Date.now().toString(36).slice(-4).toUpperCase();
}

function qcAddRow(item) {
  const row = Object.assign({ lineKey: qcLineKey(), itemNo: '', itemName: '', qty: 1, price: 0, optionNo: '',
    uom: '', origItemNo: '', origItemName: '', itemId: '', vat: '', imageDataUrl: '',
    scope: '' }, item || {});                              // A235
  // A283 — a line added while the form is building a hire IS a hire line. Without this the row is
  // born with three blanks, shows Rental/DAYS anyway, and bills for one day instead of the week.
  if (qcIsService()) qcEnsureHireShape(row);
  qcItems.push(row);
  qcRenderItems();
  qcOnChange();
}

function qcRemoveRow(key) {
  if (qcLocked) return;
  qcItems = qcItems.filter(i => i.lineKey !== key);
  if (!qcItems.length) qcAddRow(); else { qcRenderItems(); qcOnChange(); }
}

/** A205 — option groups present in the current draft, cheapest-first ordering handled by the caller. */
function qcOptionGroups() {
  if (!qcOptionsEnabled) return [];
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const g = {};
  qcItems.forEach(i => {
    const k = String(i.optionNo || '').trim();
    if (!k) return;
    (g[k] = g[k] || { key: k, lines: [], gross: 0, deposit: 0 }).lines.push(i);
    g[k].gross += qcLineAmount(i);                            // A282 — qty x rate x duration
    // A281 — carried per group so the option's own "+ VAT 12%" line can exclude a refundable
    // deposit the same way the total above it and the PDF's option band do.
    if (String(i.chargeKind || '').trim().toLowerCase() === 'deposit') g[k].deposit += qcLineAmount(i);
  });
  return Object.keys(g).sort((a, b) => (num(a) - num(b)) || a.localeCompare(b)).map(k => g[k]);
}

function qcSetRecommended(key) {
  if (qcLocked) return;
  qcRecommended = String(key || '').trim();
  qcRenderItems();
  qcOnChange();
}

function qcRenderItems() {
  const esc = hxEsc;
  const ro = qcLocked ? ' disabled' : '';
  const title = qcLocked ? ' title="Set by management on the purchase request"' : '';
  /* A205 — the Option cell. Blank keeps the line an ordinary charged item; a number puts it in a
     mutually exclusive group. The star marks which option the stored total is built from, so it only
     appears once a line is actually tagged. */
  const optCell = (i) => {
    if (!qcOptionsEnabled) return '';
    const cur = String(i.optionNo || '').trim();
    const opts = ['', '1', '2', '3', '4', '5']
      .map(v => `<option value="${v}"${v === cur ? ' selected' : ''}>${v ? 'Opt ' + v : '—'}</option>`).join('');
    const star = cur
      ? `<button type="button" class="qc-del qc-rec${qcRecommended === cur ? ' on' : ''}"
           style="margin-left:.25rem;${qcRecommended === cur ? 'color:var(--hx-warn);' : 'color:var(--hx-hair);'}"
           onclick="qcSetRecommended('${esc(cur)}')"
           title="${qcRecommended === cur ? 'This option is the one the quotation total is built from' : 'Make this the recommended option'}"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-label="Recommended"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></button>`
      : '';
    return `<td><select${ro}${title} onchange="qcSet('${esc(i.lineKey)}','optionNo',this.value)"
              style="width:100%;box-sizing:border-box;">${opts}</select>${star}</td>`;
  };
  /* A242 — the "goes on this quotation" tick. Only on the fromPR path, and only against a backend
     that honours it. A line already out on another quotation is shown, disabled, with the number it
     went out on: hiding it would leave the rep wondering where an item went, and it is the clearest
     possible statement of what a partial quotation already covered. */
  const selCell = (i) => {
    if (!(qcPartial && qcPartialUI)) return '';
    if (i.prTaken) {
      /* A251 — this used to print the whole quotation number with white-space:nowrap inside a 5%
         column, so it overflowed and sat on top of Item No and Description; a 12-line request was
         unreadable. The cell states the fact and clips; the number is in the tooltip and is named
         once in the banner, which is where a rep looks to answer "where did this item go". */
      return `<td class="num" title="Already quoted on ${esc(i.prQuotedOn)}"
                  style="text-align:center;">
                <span style="font-size:.9rem;color:var(--hx-ink-3);display:block;overflow:hidden;">✓</span></td>`;
    }
    const warn = i.prPriced ? '' : ' title="Management has not priced this item — it would print as free."';
    return `<td class="num"><input type="checkbox"${i.qtSel ? ' checked' : ''}${warn}
              onchange="qcSetSel('${esc(i.lineKey)}',this.checked)">
            ${i.prPriced ? '' : '<div style="font-size:.62rem;color:var(--hx-warn);">no price</div>'}</td>`;
  };
  /* A281 — the two cells a hire line needs and a supply line must not grow. Both write straight
     onto the item; the basis also writes UOM, because that is the field the renderer reads to
     decide whether the rate prints "/ DAY" beside it. */
  const svc = qcIsService();
  /* A283 — THE LAST WORD BEFORE ANYTHING IS DRAWN. qcAddRow and qcTypeChanged both normalise, but
     this catches every other way a line can reach the list (a from-PR load, a paste, a future
     caller) and makes "a cell shows a value the item does not hold" structurally impossible rather
     than merely fixed in the two places it was noticed. */
  if (svc) qcItems.forEach(qcEnsureHireShape);
  const kindCell = (i) => {
    if (!svc) return '';
    const cur = String(i.chargeKind || 'Rental');
    const opts = QC_CHARGE_KINDS.map(v => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`).join('');
    const warn = cur === 'Deposit' ? ' title="Refundable — credits the deposits liability, never revenue, and is not VATed."' : '';
    return `<td><select${ro}${warn} onchange="qcSet('${esc(i.lineKey)}','chargeKind',this.value)"
              style="width:100%;box-sizing:border-box;${cur === 'Deposit' ? 'color:var(--hx-warn);font-weight:600;' : ''}">${opts}</select></td>`;
  };
  const basisCell = (i) => {
    if (!svc) return '';
    const cur = String(i.rateBasis || 'DAYS');
    const opts = QC_RATE_BASES.map(v => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`).join('');
    return `<td><select${ro} onchange="qcSet('${esc(i.lineKey)}','rateBasis',this.value)"
              style="width:100%;box-sizing:border-box;">${opts}</select></td>`;
  };
  /* A282 — HOW LONG, beside how many. Only a time basis has one: on a LOT or PC line the cell
     shows a dash, because a "1" there invites the rep to change it and a flat fee has nothing to
     multiply. The line's running amount is printed under the box so the rep can see the three
     numbers resolve without going to the total. */
  const durCell = (i) => {
    if (!svc) return '';
    if (!qcIsTimeBasis(i.rateBasis)) {
      return `<td class="num" style="color:var(--hx-ink-3);" title="A flat charge is not multiplied by how long the tool is out.">&mdash;</td>`;
    }
    return `<td class="num"><input type="number" min="0" step="any" value="${i.duration == null || i.duration === '' ? 1 : i.duration}"${ro}${title}
              oninput="qcSet('${esc(i.lineKey)}','duration',this.value)">
            <div style="font-size:.62rem;color:var(--hx-ink-3);margin-top:.15rem;">= ${
              (typeof flowMoney === 'function') ? flowMoney(qcLineAmount(i), 'PHP') : qcLineAmount(i).toFixed(2)
            }</div></td>`;
  };
  document.getElementById('qcItemBody').innerHTML = qcItems.map(i => `
    <tr data-key="${esc(i.lineKey)}"${(qcPartial && qcPartialUI && (i.prTaken || !i.qtSel)) ? ' style="opacity:.55;"' : ''}>
      ${selCell(i)}
      ${optCell(i)}
      <td><input type="text" list="qcInvList" value="${esc(i.itemNo)}"${ro}${title}
            oninput="qcSet('${esc(i.lineKey)}','itemNo',this.value)"></td>
      <td><input type="text" value="${esc(i.itemName)}"${ro}${title}
            oninput="qcSet('${esc(i.lineKey)}','itemName',this.value)">
          ${i.origItemNo || i.origItemName ? `<div style="font-size:.7rem;color:var(--hx-ink-3);margin-top:.2rem;">
            requested: ${esc(i.origItemNo || '')} ${esc(i.origItemName || '')}</div>` : ''}</td>
      ${kindCell(i)}
      <td class="num"><input type="number" min="0" step="any" value="${i.qty}"${ro}${title}
            oninput="qcSet('${esc(i.lineKey)}','qty',this.value)"></td>
      <td class="num"><input type="number" min="0" step="any" value="${i.price}"${ro}${title}
            oninput="qcSet('${esc(i.lineKey)}','price',this.value)"></td>
      ${basisCell(i)}
      ${durCell(i)}
      <td><button class="btn btn-secondary btn-sm qc-photo-btn ${i.imageDataUrl ? 'qc-photo-on' : ''}"
            onclick="qcPickPhoto('${esc(i.lineKey)}')">${i.imageDataUrl ? '✓ photo' : '+ photo'}</button>${
          i.imageDataUrl ? `<button class="qc-del" style="margin-left:.3rem;"
            onclick="qcClearPhoto('${esc(i.lineKey)}')" title="Remove this photo">✕</button>` : ''}</td>
      <!-- A235 — a BUTTON, not an inline textarea: a textarea per row would wreck the layout the
           moment anyone typed a real scope. A236 — but its own CELL. Sharing the photo cell put two
           nowrap pills in a column sized for one, so the scope button overhung the remove button by
           84px and covered it completely. -->
      <td><button class="btn btn-secondary btn-sm qc-scope-btn ${qcLineMark(i) ? 'qc-scope-on' : ''}"
            onclick="qcOpenScope('${esc(i.lineKey)}')"
            title="Scope of supply, note blocks and price visibility for this line">${
            qcLineMark(i) || '+ details'}</button></td>
      <td>${qcLocked ? '' : `<button class="qc-del" onclick="qcRemoveRow('${esc(i.lineKey)}')" title="Remove line">✕</button>`}</td>
    </tr>`).join('');
  /* A205 — the header cell has to follow the gate too. The <th> is static markup, so leaving it
     visible while the body renders one fewer <td> shifts every cell under the wrong heading. */
  const thOpt = document.getElementById('qcThOption');
  if (thOpt) thOpt.style.display = qcOptionsEnabled ? '' : 'none';
  // A242 — same rule for the selection column, and for the same reason.
  const thPick = document.getElementById('qcThPick');
  if (thPick) thPick.style.display = (qcPartial && qcPartialUI) ? '' : 'none';
  const add = document.getElementById('qcAddBtn');
  if (add) add.style.display = qcLocked ? 'none' : '';
}

/* ── A235: scope of supply, per item ───────────────────────────────────────────────────────────
   Printed under THAT item's description on the PDF. Separate from the document-level Scope block,
   which stays for what is true of the whole offer (delivery, warranty, commissioning). */

let qcScopeKey = null;                                  // the line currently open in the editor

/** Entries in one item's scope — what the row button counts. Blank lines never count, so an
 *  accidental trailing newline does not light the button up as though scope had been written. */
function qcScopeCount(it) {
  return String((it || {}).scope || '').split('\n').filter(s => s.trim()).length;
}

/** A240 — what the row button says. It has to fit a column sized for one short pill (A236: a wider
 *  control here overhung the ✕ and covered it), so the parts are terse and the count comes first.
 *  Empty string means nothing is set, and the caller prints "+ details". */
function qcLineMark(it) {
  const n = qcScopeCount(it);
  const b = (Array.isArray((it || {}).blocks) ? it.blocks : []).length;
  const parts = [];
  if (n) parts.push('✓ ' + n);
  if (b) parts.push(b + ' note' + (b === 1 ? '' : 's'));
  if ((it || {}).hidePrice) parts.push('₱ hidden');
  if (String((it || {}).group || '').trim()) parts.push('▦ grouped');   // A241
  return parts.join(' · ');
}

/* A240 — the blocks being edited, held apart from qcItems until Save so Cancel really cancels.
   The row button counts scope entries AND blocks AND the hidden flag, so the rep can see from the
   table that a line carries something without opening it. */
let qcBlkDraft = [];

function qcOpenScope(key) {
  const it = qcItems.find(i => String(i.lineKey) === String(key));
  if (!it) return;
  qcScopeKey = key;
  const name = (it.itemName || it.itemNo || 'this item');
  document.getElementById('qcScopeItem').textContent = name;
  const box = document.getElementById('qcScopeText');
  box.value = String(it.scope || '');
  /* A385 — on a quotation made from a request the PRICES are management's, but the scope, notes, group and hidden price
     are layout and the rep's to write (they ride on the create). Only the saved-document mode keeps all of it locked. */
  const layLocked = qcScopeLocked();
  box.readOnly = layLocked;
  document.getElementById('qcScopeSave').style.display = layLocked ? 'none' : '';
  // A241 — the group and the unit. The unit selector always carries the line's CURRENT value even
  // when it is not one of ours (A147: a real unit from the pricing request is never overwritten),
  // so opening this modal on an old line and pressing Cancel cannot rewrite it.
  const grp = document.getElementById('qcGroup');
  grp.value = String(it.group || '');
  grp.readOnly = layLocked;
  const uom = document.getElementById('qcUom');
  uom.innerHTML = (typeof flowUomOptions === 'function') ? flowUomOptions(it.uom) : '';
  uom.disabled = !!qcLocked;
  document.getElementById('qcUomCustom').style.display = 'none';
  document.getElementById('qcUomCustom').value = '';
  // Deep copy: editing the draft must not reach qcItems until Save.
  qcBlkDraft = (Array.isArray(it.blocks) ? it.blocks : [])
                 .map(b => ({ t: String((b || {}).t || ''), b: String((b || {}).b || '') }));
  qcRenderBlocks();
  const hide = document.getElementById('qcHidePrice');
  hide.checked = !!it.hidePrice;
  hide.disabled = layLocked;
  document.getElementById('qcBlkAdd').style.display = layLocked ? 'none' : '';
  qcScopeTick();
  document.getElementById('qcScopeOverlay').classList.add('open');
  if (!qcLocked) box.focus();
}

/** One editor per block: a free-text heading and its body. Rendered from qcBlkDraft each time so
 *  add and remove cannot leave the DOM and the array disagreeing about which block is which. */
function qcRenderBlocks() {
  const host = document.getElementById('qcBlkList');
  if (!host) return;
  // `esc` is function-local in qcRenderItems, not a global — the same line, for the same reason.
  const esc = hxEsc;
  const ro = qcLocked ? ' readonly' : '';
  host.innerHTML = qcBlkDraft.map((b, i) => `
    <div class="qc-blk" style="border:1px solid var(--hx-hair);border-radius:8px;padding:.5rem;margin-top:.4rem;">
      <div style="display:flex;gap:.4rem;align-items:center;">
        <input type="text" value="${esc(b.t)}"${ro} style="flex:1;"
               placeholder="FACTORY ACCEPTANCE TEST — ITEMS 01 &amp; 02"
               oninput="qcBlkSet(${i},'t',this.value)">
        ${qcLocked ? '' : `<button class="qc-del" onclick="qcDelBlock(${i})" title="Remove this block">✕</button>`}
      </div>
      <textarea${ro} rows="3" style="margin-top:.35rem;width:100%;"
        placeholder="Leave a blank line between paragraphs."
        oninput="qcBlkSet(${i},'b',this.value)">${esc(b.b)}</textarea>
    </div>`).join('') ||
    '<div class="qc-scope-count">No note blocks on this line.</div>';
}

/** A241 — "Custom…" swaps the picker for a free-text box. The vocabulary makes the common unit one
 *  click; it does not become a cage, because the units a supplier quotes in are not ours to limit. */
/* ── A281 · THE HIRE OF A TOOL, NOT THE SALE OF ONE ──────────────────────────────────────────
 *
 * A276 built the whole engine — a quotation Type, service-aware invoicing that bills a rate over a
 * duration without moving stock, a refundable deposit that credits a liability instead of revenue,
 * and a renderer that prints SERVICE QUOTATION with DURATION and RATE columns. What it never got
 * was a way to SAY so: nothing in any UI set the type, and the PDF route never passed doc_type, so
 * the document could not be produced at all.
 *
 * A service line is a RATE OVER A DURATION. Qty is the duration, price is the rate, and the rate is
 * per something — which the renderer reads off the line's UOM and prints as "/ DAY" beside it, but
 * ONLY for a unit of time. A mobilization charged once per LOT is a flat fee, and "/ LOT" would
 * invite the reader to multiply it by a quantity that is already 1. So the basis picker offers both
 * kinds and the renderer decides which prints a suffix.
 *
 * CHARGE KIND is what the money IS, and it is the field the invoice reads: rental/operator/
 * mobilization credit 4100 Service Revenue and move no stock, while a DEPOSIT credits the 2100
 * liability, stays out of Total Sales, and is never VATed. Getting that wrong is the difference
 * between revenue and somebody else's money.
 */
const QC_CHARGE_KINDS = ['Rental', 'Operator', 'Mobilization', 'Demobilization', 'Consumable', 'Deposit'];
/* The time units the renderer turns into a "/ DAY" suffix, then the flat ones that print none.
   Kept in the same order the picker shows them, and matched to _RATE_BASIS in the PDF builder. */
const QC_RATE_BASES = ['DAYS', 'WEEKS', 'MONTHS', 'HOURS', 'SHIFTS', 'MANDAYS', 'LOT', 'PC(S)'];

/* CAN THIS SERVER DO A HIRE AT ALL? Two separate answers, and the arithmetic one governs.
 *
 * A281 — updateQuotation did not write 'Type' until v155, so on anything older a type CORRECTION
 * would be accepted by the form, shown on the document and silently dropped by the record.
 *
 * A282 — and _lineAmount did not multiply by the duration until v156. That one is worse: the form
 * would quote two wrenches for a week at 119,000, the client would receive a document saying
 * 119,000, and createQuotation would store 17,000 — one day of one tool. Every downstream figure,
 * the sales order, the invoice and the receivable, would follow the stored number. So below v156
 * the hire type is not offered AT ALL rather than offered and wrong.
 *
 * Both fail OPEN on an unknown version: a portal that cannot answer must not be locked out of work
 * it may well be able to do, and the version check is a courtesy to the deploy order, not a
 * correctness boundary. */
let qcHireUI = true;        // A282 — may this portal quote a hire?
let qcTypeEditUI = true;    // A281 — may an EXISTING quotation change type?
if (typeof flowVersionAtLeast === 'function') {
  flowVersionAtLeast(156).then(v => { qcHireUI = !!v; qcSyncTypeLock(); }).catch(() => { qcHireUI = true; });
  flowVersionAtLeast(155).then(v => { qcTypeEditUI = !!v; qcSyncTypeLock(); }).catch(() => { qcTypeEditUI = true; });
}

/** Freeze the type picker when this server could not record — or could not compute — a hire. */
function qcSyncTypeLock() {
  const el = document.getElementById('qcQuoteType');
  if (!el) return;
  const svcOpt = Array.prototype.filter.call(el.options || [], o => o.value === 'Service')[0];
  if (svcOpt) {
    svcOpt.disabled = !qcHireUI;
    svcOpt.textContent = qcHireUI ? 'Service — hire of a tool'
                                  : 'Service — hire of a tool (needs backend v156)';
  }
  const frozen = !!qcQuotationNo && !qcTypeEditUI;
  el.disabled = frozen || qcLocked;
  el.title = !qcHireUI
    ? 'This portal\u2019s backend is older than v156, the version that bills a hire as qty \u00d7 rate \u00d7 '
      + 'duration. Quoting one here would store a total for a single day. Paste FlowAPI.gs first.'
    : (frozen ? 'This portal\u2019s backend is older than v155, which is the version that records a '
              + 'change of type on an existing quotation. Create a new quotation to change it.' : '');
}

/* A282 — A HIRE HAS TWO MULTIPLIERS: how many tools, and for how long. A276 put the DURATION in
   the quantity column, which says "seven days of a wrench" and cannot say "two wrenches for a
   week" at all. Qty is now how many, Duration is how long, and the amount is qty x rate x duration.
   Only a rate per unit of TIME is spanned — the same rule that decides whether "/ DAY" prints
   beside the rate — so a mobilization per LOT stays one flat fee and a refundable deposit stays per
   tool. FlowAPI's _lineSpan and the PDF's rate_span carry the identical vocabulary; all three
   agreeing is what keeps the screen, the document and the receivable on the same number. */
const QC_TIME_BASES = ['DAY', 'DAYS', 'WEEK', 'WEEKS', 'MONTH', 'MONTHS', 'HOUR', 'HOURS',
                       'MANDAY', 'MANDAYS', 'SHIFT', 'SHIFTS'];

/** True when this line's rate is per unit of TIME, and so is multiplied by a duration. */
function qcIsTimeBasis(basis) {
  return QC_TIME_BASES.indexOf(String(basis || '').trim().toUpperCase().replace(/\.$/, '')) >= 0;
}

/* A283 — EVERY HIRE LINE CARRIES THE THREE FIELDS, FROM THE MOMENT IT EXISTS.
 *
 * qcAddRow seeds a line with no chargeKind, rateBasis or duration, and the Charge and Per cells
 * defaulted their DISPLAY to Rental/DAYS without writing either back. So a row added after the type
 * was switched to Service showed "Rental" and "DAYS" while the item itself held two empty strings —
 * and the Duration cell, which reads the item rather than the dropdown, correctly reported that
 * this was not a time-based charge and printed a dash.
 *
 * The dash was the visible half. The silent half: that line went into the payload with a blank
 * charge kind and a blank duration, so it billed for ONE rate-unit instead of seven, and a DEPOSIT
 * row added the same way would have posted as taxable service revenue instead of crediting the
 * 2100 liability — the client charged VAT on their own returnable money.
 *
 * So the item is the single source of truth and it is normalised the moment a line enters the list
 * or the type changes. A cell must never show a value the item does not hold. */
function qcEnsureHireShape(i) {
  if (!i) return i;
  if (!String(i.chargeKind || '').trim()) i.chargeKind = 'Rental';
  if (!String(i.rateBasis || '').trim()) { i.rateBasis = 'DAYS'; if (!i.uom) i.uom = 'DAYS'; }
  if (qcIsTimeBasis(i.rateBasis)) {
    if (!(flowNum(i.duration) > 0)) i.duration = 1;   // a time rate is never zero units long
  } else {
    i.duration = '';                                   // a flat charge has nothing to multiply
  }
  return i;
}

/** Strip the hire shape off every line — the type went back to a sale. */
function qcClearHireShape(i) {
  if (i) { i.chargeKind = ''; i.rateBasis = ''; i.duration = ''; }
  return i;
}

/** How many rate-units a line is charged for: its duration on a time rate, otherwise 1. */
function qcLineSpan(i) {
  if (!qcIsService() || !qcIsTimeBasis(i && i.rateBasis)) return 1;
  const n = (typeof flowNum === 'function') ? flowNum(i.duration) : (parseFloat(i.duration) || 0);
  return n > 0 ? n : 1;          // a time rate with no duration is one unit, never zero
}

/** THE line amount, on screen. Every total in this file goes through here. */
function qcLineAmount(i) {
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  return num(i.qty) * num(i.price) * qcLineSpan(i);
}

/** True when the form is building a hire rather than a sale. */
function qcIsService() {
  return String((document.getElementById('qcQuoteType') || {}).value || '').trim().toLowerCase() === 'service';
}

/** The type changed: relabel the columns and the two terms that differ, then re-render. */
function qcTypeChanged() {
  const svc = qcIsService();
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  const text = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  show('qcServiceKindWrap', svc);
  show('qcServiceTermsWrap', svc);
  show('qcThKind', svc);
  show('qcThBasis', svc);
  show('qcThDur', svc);                       // A282
  /* A282 — MAKE ROOM. A hire row carries three cells a supply row does not, and at the supply
     widths the description input collapsed to a single visible letter.
     The widths have to be FIXED to take effect. In the default auto layout a width is only a hint
     and a column's content minimum beats it — Photo and Scope hold buttons, so they kept 131px
     while the description, which holds a freely shrinkable input, was squeezed to 87px. Under
     table-layout:fixed the percentages below are obeyed exactly. Applied only while the form is
     building a hire, so the supply table keeps the auto layout ~102 live quotations were laid out
     with. */
  const width = (id, w) => { const el = document.getElementById(id); if (el) el.style.width = w; };
  const tbl = document.getElementById('qcItemBody');
  if (tbl && tbl.closest('table')) tbl.closest('table').style.tableLayout = svc ? 'fixed' : '';
  width('qcThNo', svc ? '10%' : '12%');
  width('qcThDesc', svc ? '28%' : '');
  width('qcThPhoto', svc ? '9%' : '15%');
  width('qcThScope', svc ? '9%' : '15%');
  width('qcThPrice', svc ? '10%' : '12%');
  width('qcThKind', '11%');
  width('qcThQty', svc ? '7%' : '8%');
  width('qcThBasis', '8%');
  width('qcThDur', '8%');
  /* The headings the renderer will print, shown here too — the rep should be looking at the same
     words the client will. */
  /* A282 — QTY IS QTY IN BOTH MODES. A276 relabelled it "Duration" on a hire, which is exactly the
     conflation this change undoes: on a hire it counts TOOLS and the span has a column of its own. */
  text('qcThQty', 'Qty');
  text('qcThPrice', svc ? 'Rate' : 'Unit Price');
  text('qcThDesc', svc ? 'Service & description' : 'Description');
  text('qcLblDelivery', svc ? 'Availability' : 'Delivery');
  text('qcLblWarranty', svc ? 'Support' : 'Warranty');
  const d = document.getElementById('qcDelivery'), w = document.getElementById('qcWarranty');
  if (d) d.placeholder = svc ? 'Subject to availability on the requested dates' : '1-3 weeks upon receipt of order';
  if (w) w.placeholder = svc ? 'Operator training and on-call support included' : '1 year';
  /* A service line with no basis prints a rate with no "/ DAY" beside it, which reads as a lump
     sum. Default the blank ones to DAYS — the overwhelmingly common hire — rather than leave the
     rep to discover the omission on the client's copy. */
  if (svc) {
    qcItems.forEach(qcEnsureHireShape);      // A283 — one definition, see qcEnsureHireShape
  } else {
    /* A282 — BACK TO A SALE, so the hire shape goes with it. Leaving a rate basis on the rows would
       leave a supply quotation whose lines still multiply by a duration it no longer shows a column
       for, and would store "Rental / DAYS / 7" on a record that says Supply. Cleared here, at the
       one moment the answer changes, rather than defended at every reader downstream. */
    qcItems.forEach(qcClearHireShape);
  }
  qcSyncTypeLock();
  qcRenderItems();
  qcOnChange();
}

function qcUomPick(v) {
  const box = document.getElementById('qcUomCustom');
  box.style.display = (v === '__custom__') ? '' : 'none';
  if (v === '__custom__') box.focus();
}

function qcUomValue() {
  const sel = String(document.getElementById('qcUom').value || '');
  if (sel !== '__custom__') return sel;
  return String(document.getElementById('qcUomCustom').value || '').trim();
}

function qcBlkSet(i, field, value) {
  if (qcLocked) return;
  if (qcBlkDraft[i]) qcBlkDraft[i][field] = String(value || '');
}

function qcAddBlock() {
  if (qcLocked) return;
  qcBlkDraft.push({ t: '', b: '' });
  qcRenderBlocks();
}

function qcDelBlock(i) {
  if (qcLocked) return;
  qcBlkDraft.splice(i, 1);
  qcRenderBlocks();
}

/** Live count while typing, so a rep can see the block growing without saving to find out. */
function qcScopeTick() {
  const n = String(document.getElementById('qcScopeText').value || '')
              .split('\n').filter(s => s.trim()).length;
  document.getElementById('qcScopeCount').textContent =
    n ? (n + (n === 1 ? ' entry' : ' entries') + ' — each prints on its own line under the item')
      : 'No entries yet. One inclusion per line.';
}

function qcCloseScope() {
  document.getElementById('qcScopeOverlay').classList.remove('open');
  qcScopeKey = null;
}

function qcSaveScope() {
  if (qcScopeLocked()) return qcCloseScope();
  const it = qcItems.find(i => String(i.lineKey) === String(qcScopeKey));
  if (it) {
    it.scope = String(document.getElementById('qcScopeText').value || '');
    // A240 — a block with neither a heading nor a body is a row the rep added and left empty; it
    // would print as a blank gap under the item. Drop it here rather than teach the renderer to.
    it.blocks = qcBlkDraft.map(b => ({ t: String(b.t || '').trim(), b: String(b.b || '') }))
                          .filter(b => b.t || b.b.trim());
    it.hidePrice = !!document.getElementById('qcHidePrice').checked;
    it.group = String(document.getElementById('qcGroup').value || '').trim();
    if (!qcLocked) it.uom = qcUomValue();   // A385 — a request's unit stays the request's
    qcRenderItems();
    qcOnChange();                                       // refresh the live preview
  }
  qcCloseScope();
}

/* A242 — ticking a line on or off this quotation. Deliberately NOT gated on qcLocked: the lock says
   management owns the PRICES, which is still true; choosing which of them go out today is the rep's
   call and is the whole point of the feature. */
function qcSetSel(key, on) {
  const it = qcItems.find(i => i.lineKey === key);
  if (!it || it.prTaken) return;
  it.qtSel = !!on;
  qcRenderItems();
  qcOnChange();
}

function qcSet(key, field, value) {
  if (qcLocked) return;
  const it = qcItems.find(i => i.lineKey === key);
  if (!it) return;
  /* A281 — the renderer reads the RATE's per-unit off the line's UOM, so the basis writes both.
     One control, one fact; a rep who sets "per week" and gets "/ DAY" on the client's copy would
     have no way to see why. */
  if (field === 'rateBasis') {
    it.uom = String(value || '');
    // A282 — a flat charge has no span. Dropping it here is what makes the dash in the duration
    // cell true rather than merely displayed: the payload cannot carry a stale 7 on a LOT line.
    if (!qcIsTimeBasis(value)) it.duration = '';
    else if (!(flowNum(it.duration) > 0)) it.duration = 1;
  }
  it[field] = (field === 'qty' || field === 'price') ? (parseFloat(value) || 0) : value;
  if (field === 'optionNo' && qcOptionsEnabled) {
    it.optionNo = String(value || '').trim();
    // A205: a recommendation pointing at a group that no longer exists would silently re-target the
    // total, so drop it and let the guard ask again rather than pick for the user.
    if (qcRecommended && !qcItems.some(x => String(x.optionNo || '').trim() === qcRecommended)) qcRecommended = '';
    qcRenderItems();
  }
  if (field === 'itemNo') {                       // A159: stamp the permanent id on an exact pick
    /* A387 — only on a real code exactly one row has. A shared 'N/A' (or TBA, none, a dash) used to stamp the FIRST N/A
       row's id on every no-code line, and that id rode to the order and the invoice and matched "exactly" there. */
    const noCode = /^(n\/?a|na|none|tba|-+)?$/i.test(String(value == null ? '' : value).trim());
    const hits = noCode ? [] : qcInventory.filter(x => String(x.itemNo) === String(value));
    const inv = hits.length === 1 ? hits[0] : null;
    it.itemId = inv ? (inv.itemId || '') : '';
    if (inv && !it.itemName) { it.itemName = inv.description || ''; qcRenderItems(); }
  }
  qcOnChange();
}

function qcPickPhoto(key) {
  qcPhotoTarget = key;
  const el = document.getElementById('qcPhotoInput');
  el.value = '';
  el.click();
}

async function qcPhotoChosen(ev) {
  const file = ev.target.files && ev.target.files[0];
  const it = qcItems.find(i => i.lineKey === qcPhotoTarget);
  if (!file || !it) return;
  if (file.size > 10 * 1024 * 1024) { qcMsg('That image is over 10MB — pick a smaller one.', false); return; }
  try {
    it.imageDataUrl = await qcDownscale(file, 900, 0.85);
    qcPhotoDirty[String(it.lineKey)] = true;   // A178: this one needs archiving on the next save
    qcPreviewPhotos = true;                    // ...and showing in the preview, once
    qcRenderItems();
    qcOnChange();
    /* A178 — a photo needs a line key to be filed under, and quotations written before A172 have none.
       Mint them at the moment a photo is actually attached, so quotations nobody photographs are never
       touched. Awaited here (not at save time) so the row already carries its real key. */
    await qcEnsureLineKeys();
  } catch (e) { qcMsg('Could not read that image.', false); }
}

/* A178 — drop a line's photo. Deliberately NOT gated on qcLocked: the photo buttons stay live while
   the figures are locked, because document mode is where photos are managed. The Drive file is trashed
   by the next save, not here, so an accidental click costs nothing until the document is refiled. */
function qcClearPhoto(key) {
  const it = qcItems.find(i => i.lineKey === key);
  if (!it || !it.imageDataUrl) return;
  it.imageDataUrl = '';
  qcPhotoDirty[String(key)] = true;
  qcPreviewPhotos = true;
  qcRenderItems();
  qcOnChange();
}

/* A190: the implementation moved to flowDownscaleImage in flow-api.js so the client-visit photo
   uses the same one. Behaviour is unchanged — same 900px / 0.85 JPEG re-encode. */
function qcDownscale(file, maxPx, quality) { return flowDownscaleImage(file, maxPx, quality); }

// ── live totals (instant, no server) ────────────────────────────────────────
/* Mirrors build_summary_table: the discount comes off the pre-VAT subtotal, then VAT applies to the
   net. Keep these in step if that ever changes. */
function qcTotals() {
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  /* A205 — base lines + the recommended option only. Summing every alternative here would show the
     person quoting a total the client can never be charged, and it is the figure that gets stored. */
  const groups = qcOptionGroups();
  const rec = (groups.length && !groups.some(g => g.key === qcRecommended))
    ? groups.slice().sort((a, b) => a.gross - b.gross)[0].key   // same cheapest fallback as both engines
    : qcRecommended;
  /* The gate check is NOT redundant. With options off, qcOptionGroups() is empty so `rec` is '', and
     a line still carrying a stale optionNo would fail the `k !== rec` test and be DROPPED from the
     total — understating the quotation instead of overstating it. Off means every line is a base
     line, full stop. */
  // A242: only the ticked lines. A total that included the two items being left behind would be a
  // figure the client's document never shows, and it is the figure that gets stored.
  const gross = qcQuotedItems().reduce((s, i) => {
    const k = qcOptionsEnabled ? String(i.optionNo || '').trim() : '';
    return (k && k !== rec) ? s : s + qcLineAmount(i);        // A282 — qty x rate x duration
  }, 0);
  const pct = Math.min(100, Math.max(0, num(document.getElementById('qcDiscount').value)));
  const discount = gross * pct / 100;
  const net = gross - discount;
  const opt = document.getElementById('qcVat').value;
  /* A281 — A REFUNDABLE DEPOSIT IS NOT VATED. It is the client's own money held against damage, not
     consideration for a supply, so createInvoice has kept it out of the tax since A278. The form
     used to tax it here, which meant the quotation promised one figure and the invoice billed
     another — on a document the client holds. Only a hire can carry a deposit line, so a supply
     quotation computes exactly what it always did. */
  const depositGross = qcIsService() ? qcQuotedItems().reduce((s, i) => {
    const k = qcOptionsEnabled ? String(i.optionNo || '').trim() : '';
    if (k && k !== rec) return s;
    return String(i.chargeKind || '').trim().toLowerCase() === 'deposit' ? s + qcLineAmount(i) : s;
  }, 0) : 0;
  const depositNet = depositGross - (depositGross * pct / 100);
  const vatBase = Math.max(0, net - depositNet);
  const vat = opt === 'inclusive' ? vatBase * QC_VAT_PCT : 0;
  return { gross, pct, discount, net, vat, grand: net + vat, opt, groups, rec, deposit: depositNet, vatBase };
}

function qcRenderTotals() {
  const t = qcTotals();
  const m = n => (typeof flowMoney === 'function') ? flowMoney(n, 'PHP') : ('PHP ' + n.toFixed(2));
  const label = t.opt === 'inclusive' ? 'Total (VAT Inclusive)'
              : t.opt === 'zero' ? 'Total (Zero-Rated)' : 'Total (VAT Exclusive)';
  /* A251 — a PHP 0.00 total with every row greyed out is arithmetically right and looks like a
     fault. Name the reason beside the figure, not only in the banner at the top of a long page. */
  let html = '';
  if (qcPartial && qcPartialUI && !qcQuotedItems().length) {
    html += `<div class="row" style="color:var(--hx-warn);"><span>No items are ticked — nothing to total</span>
      <span class="v" style="font-size:.72rem;">every line is already on another quotation</span></div>`;
  }
  html += `<div class="row"><span>Subtotal (VAT Exclusive)</span><span class="v">${m(t.gross)}</span></div>`;
  if (t.pct > 0) {
    html += `<div class="row disc"><span>Less: Discount (${t.pct}%)</span><span class="v">− ${m(t.discount)}</span></div>`;
    html += `<div class="row"><span>Net</span><span class="v">${m(t.net)}</span></div>`;
  }
  if (t.opt === 'inclusive') html += `<div class="row"><span>VAT (12%)${
    t.deposit > 0 ? ' <span style="font-size:.7rem;color:var(--hx-ink-3);">on ' + m(t.vatBase) + ' — the refundable deposit is not VATed</span>' : ''
  }</span><span class="v">${m(t.vat)}</span></div>`;
  html += `<div class="row grand"><span>${label}</span><span class="v">${m(t.grand)}</span></div>`;
  /* A205 — the alternatives, each priced on its own. Shown BELOW the total so it is obvious the
     total is one of them rather than all of them, which is the misreading that costs money. */
  if (t.groups.length) {
    html += `<div class="row" style="margin-top:.5rem;border-top:1px dashed var(--hx-hair);padding-top:.4rem;">
      <span style="font-weight:700;color:var(--hx-red);">Alternative offers</span>
      <span class="v" style="font-size:.72rem;color:var(--hx-ink-3);">client picks one · not cumulative</span></div>`;
    t.groups.forEach(g => {
      const vat = Math.max(0, g.gross - (qcIsService() ? (g.deposit || 0) : 0)) * QC_VAT_PCT;
      const on = g.key === t.rec;
      html += `<div class="row"><span>${on ? '✓ ' : ''}Option ${g.key}${on ? ' (in the total above)' : ''}</span>
        <span class="v">${m(g.gross)}</span></div>`;
      html += `<div class="row" style="font-size:.72rem;color:var(--hx-ink-3);"><span>&nbsp;&nbsp;+ VAT 12% ${m(vat)} → VAT-inc</span>
        <span class="v">${m(g.gross + vat)}</span></div>`;
    });
    if (!qcRecommended) {
      html += `<div class="row" style="color:var(--hx-warn);font-size:.74rem;"><span>⚠ No option marked as recommended —
        the cheapest is being used. Pick one before finalising.</span><span class="v"></span></div>`;
    }
    const lonely = t.groups.filter(g => g.lines.length === 1 && t.groups.length === 1);
    if (lonely.length) {
      html += `<div class="row" style="color:var(--hx-warn);font-size:.74rem;"><span>⚠ Only one option group —
        an alternative needs something to be an alternative to.</span><span class="v"></span></div>`;
    }
  }
  document.getElementById('qcTotals').innerHTML = html;
}

// ── the live document ───────────────────────────────────────────────────────

/* withImages=false for keystroke-driven previews. Base64 photos are hundreds of KB each and the preview
   re-posts on every pause in typing — five photos would mean ~1.5MB per keystroke burst, which is
   punishing on a free-tier server.
   A178: but a rep who attached a photo and saw only a placeholder concluded it had not worked, so
   qcRenderPreview passes true for the FIRST render after the photo set changes (qcPreviewPhotos) and
   false thereafter. The real save always passes true. */
function qcPayload(withImages) {
  const val = id => (document.getElementById(id) || {}).value || '';
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const on = id => document.getElementById(id).checked;
  const showPhotos = val('qcPhotos') !== 'off';
  return {
    quotationNo: val('qcNo') || 'PREVIEW',
    customer: val('qcCustomer'),
    date: val('qcDate'),
    vatOption: val('qcVat'),
    discountPct: Math.min(100, Math.max(0, num(val('qcDiscount')))),
    // A176: the renderer gates the per-item description sub-lines on desc_mode != "short". This used
    // to go unsent, so the route defaulted to "short" and every quotation built here silently lost
    // its multi-line descriptions. It now follows the selector, which defaults to Full.
    descMode: val('qcDescMode') || 'long',
    photos: showPhotos,
    designVersion: qcPreviewDesign(),                           // A241 / A242 — see the helper
    // A281 — what the renderer switches on. Blank/absent is a supply quotation, which is what every
    // caller that predates this sends, so nothing about the existing document moves.
    docType: qcIsService() ? 'Service' : '',
    recommendedOption: qcOptionsEnabled ? qcRecommended : '',   // A205
    items: qcQuotedItems().filter(i => (i.itemNo || i.itemName)).map(i => ({   // A242: the ticked lines
      itemNo: i.itemNo || 'N/A', itemName: i.itemName || i.itemNo,
      qty: num(i.qty), price: num(i.price),
      optionNo: String(i.optionNo || '').trim(),           // A205

      description: i.itemName || '',
      /* A281 — for a hire line this is the RATE BASIS, and it is what the renderer reads to print
         "/ DAY" beside the rate. Only a unit of TIME gets a suffix; LOT and PC print none. */
      uom: i.uom || '',                                  // A147: never force "pc(s)"
      chargeKind: String(i.chargeKind || '').trim(),     // A281
      rateBasis: String(i.rateBasis || '').trim(),
      // A282 — HOW LONG. The route multiplies qty x rate x this, and prints it as the DURATION
      // column. Only a time basis carries one; the route ignores it on anything else.
      duration: qcLineSpan(i),
      origItemNo: i.origItemNo || '', origItemName: i.origItemName || '',   // A86 pairing
      // A235 — this item's own scope of supply, printed under its description. Rides the item in
      // the payload rather than a QuotationItems column: that sheet is 13 wide and every positional
      // writer must match it, so a 14th column is the width trap that bit A186/A193/A205/A215/A218.
      // The payload is embedded in the PDF and round-trips by lineKey, which is already the item's
      // stable identity.
      scope: i.scope || '',
      // A240 — the note blocks and the hidden-price flag ride the same way, for the same reason.
      // `hidePrice` suppresses only the two money cells: the price is still in this payload and
      // total_ex_vat still sums it, so nothing downstream of the display changes.
      blocks: Array.isArray(i.blocks) ? i.blocks : [],
      hidePrice: !!i.hidePrice,
      group: String(i.group || ''),                      // A241 — the section band this line joins
      imageDataUrl: (showPhotos && withImages) ? (i.imageDataUrl || '') : ''
    })),
    doc: {
      address: val('qcAddress'), attention: val('qcAttention'), designation: val('qcDesignation'),
      email: val('qcEmail'), subject: val('qcSubject'), rfqNo: val('qcRfq'),
      note: val('qcNote'),                                 // prints on the final page (Full format)
      plantSite: val('qcPlantSite'),                       // A178: a plain document field, like the RFQ no
      descMode: val('qcDescMode') || 'long',
      validity: val('qcValidity'), delivery: val('qcDelivery'), payment: val('qcPayment'),
      warranty: val('qcWarranty'),
      /* A281 — the same two inputs, under the names the hire document uses. The route picks whichever
         pair matches docType, so one field can never end up printed under the other's heading. */
      availability: val('qcDelivery'), support: val('qcWarranty'),
      serviceTerms: qcIsService() ? val('qcServiceTerms') : '',
      sigName: val('qcSigName'), sigDesignation: val('qcSigDesignation'),
      sigMobile: val('qcSigMobile'), sigViber: val('qcSigViber') || val('qcSigMobile'),
      sigEmail: val('qcSigEmail'),
      // A173: the route reads these ONLY from doc — a top-level copy is silently ignored.
      scope: on('qcBlkScope') ? val('qcScope') : '',
      exclusions: on('qcBlkExcl') ? val('qcExclusions') : '',
      options: on('qcBlkOpts') ? val('qcOptions') : ''
    }
  };
}

function qcReady() {
  const p = qcPayload(false);
  return !!(p.customer && p.items.length);
}

function qcSchedulePreview() {
  clearTimeout(qcTimer);
  qcTimer = setTimeout(qcRenderPreview, QC_DEBOUNCE);
}

function qcState(text, kind) {
  document.getElementById('qcState').textContent = text;
  document.getElementById('qcDot').className = 'qc-dot' + (kind ? ' ' + kind : '');
}

async function qcRenderPreview() {
  if (!qcReady()) {
    document.getElementById('qcEmpty').style.display = '';
    qcState('waiting for a customer and an item', '');
    return;
  }
  const seq = ++qcSeq;
  if (qcAbort) { try { qcAbort.abort(); } catch (e) {} }
  qcAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;

  const wrap = document.getElementById('qcFrameWrap');
  wrap.classList.add('busy');
  qcState('rendering…', 'busy');

  const wakeTimer = setTimeout(() => {
    if (seq === qcSeq && !document.getElementById('qcWake')) {
      const n = document.createElement('div');
      n.className = 'qc-wake'; n.id = 'qcWake';
      n.textContent = 'waking the server — the first render after a quiet spell takes a moment';
      wrap.appendChild(n);
    }
  }, QC_WAKE_AFTER);

  /* A178 — the preview normally strips photos, because a ~150KB image re-posted on every pause in
     typing is wasted bandwidth. But a rep who attached a photo and saw a placeholder concluded it had
     not worked. So include the images on the FIRST render after the photo set changes, then go back to
     stripping. The flag is cleared on success, not here — a render aborted by the next keystroke must
     not consume the one chance to show it. */
  const withImages = qcPreviewPhotos;

  try {
    const res = await fetch('/flow/quotation-pdf', {
      method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(qcPayload(withImages)),
      signal: qcAbort ? qcAbort.signal : undefined
    });
    if (seq !== qcSeq) return;                    // a newer edit went out — discard this one
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { const j = await res.json(); if (j && j.message) msg = j.message; } catch (e) {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    if (seq !== qcSeq) return;
    const url = URL.createObjectURL(blob);
    document.getElementById('qcFrame').src = url;
    if (qcLastUrl) URL.revokeObjectURL(qcLastUrl);
    qcLastUrl = url;
    document.getElementById('qcEmpty').style.display = 'none';
    if (withImages) qcPreviewPhotos = false;      // it actually reached the pane — one shot spent
    qcState('up to date', '');
  } catch (e) {
    if (e && e.name === 'AbortError') return;     // superseded, not a failure
    if (seq !== qcSeq) return;
    qcState('preview failed — ' + (e.message || 'unknown'), 'err');
  } finally {
    clearTimeout(wakeTimer);
    const w = document.getElementById('qcWake'); if (w) w.remove();
    if (seq === qcSeq) wrap.classList.remove('busy');
  }
}

// ── finalize ────────────────────────────────────────────────────────────────

function qcMsg(text, good) {
  document.getElementById('qcMsg').innerHTML =
    `<div style="margin:.5rem 0 1rem;padding:.6rem .85rem;border-radius:10px;font-size:.86rem;
      background:${good ? 'var(--hx-ok-soft)' : 'var(--hx-red-soft)'};color:${good ? 'var(--hx-ok)' : 'var(--hx-red)'};
      border:1px solid ${good ? 'var(--hx-ok-line)' : 'var(--hx-red-line)'};">${(typeof flowEsc === 'function' ? flowEsc(text) : text)}</div>`;
}

function qcLayoutJson() {
  const val = id => (document.getElementById(id) || {}).value || '';
  const on = id => document.getElementById(id).checked;
  const lay = {
    // A176: the Template selector is gone — neither the Flask route nor the ReportLab renderer has
    // ever read `layout`, so it promised something it never did. Re-add it when A172-P4 is built.
    template: 'full', photos: val('qcPhotos') !== 'off',
    blocks: { scope: on('qcBlkScope'), exclusions: on('qcBlkExcl'), options: on('qcBlkOpts') },
    scope: val('qcScope'), exclusions: val('qcExclusions'), options: val('qcOptions')
  };
  /* A281 — the rental terms round-trip here for the same reason the per-item scope does: Quotations
     is 29 columns of positional writers and a 30th is the width trap this codebase has paid for
     five times. Written only when there are terms, so a supply quotation stores exactly the string
     it stored before. */
  const _svcTerms = val('qcServiceTerms').trim();
  if (_svcTerms) lay.serviceTerms = _svcTerms;
  /* A235 — per-item scope of supply. Stored in item ORDER and keyed by Line Key: the key is what an
     ordinary edit re-attaches by, the order is what the from-PR path falls back to when the server
     re-keys the lines (see qcLoadExisting). The key is omitted entirely when no item carries scope,
     so every quotation without it stores exactly the string it stored before A235.
     A236 — the SAME filter qcFinalize applies before saving `items`. It used to map every row,
     including the empty one the form always leaves at the bottom, so the stored list was one longer
     than the saved items. Keys still matched on an ordinary edit, but on the from-PR path the server
     re-keys every line and ORDER is the only thing holding the scope — and the fallback is disabled
     when the counts disagree. That silently dropped scope typed before the first save. */
  /* A240 — the same entry now carries the note blocks and the hidden-price flag. `hide` and `blocks`
     are written ONLY when set, so an entry that carries nothing new is byte-identical to the A236
     one and a quotation saved before A240 reloads unchanged. */
  /* A242 — ON THE fromPR PATH THE BLOB MUST DESCRIBE ONLY THE LINES BEING QUOTED, in the order the
     server will rebuild them. This is A236 repeating with a new cause. The entries are keyed by
     lineKey, but the server re-keys every line on this path, so ORDER is the only thing that holds
     scope to its item — and qcLoadExisting refuses the positional fallback unless the stored count
     equals the item count (:256). Emitting all 5 entries for a 3-line quotation would therefore not
     mis-attach the scope; it would silently DISCARD every scope, note, hidden-price flag and group
     the rep typed, at the moment they reopen the record. */
  const scopes = qcQuotedItems().filter(i => (i.itemNo || i.itemName)).map(i => {
    const e = { k: String(i.lineKey || ''), s: String(i.scope || '') };
    const blocks = (Array.isArray(i.blocks) ? i.blocks : [])
                     .map(b => ({ t: String((b || {}).t || ''), b: String((b || {}).b || '') }))
                     .filter(b => b.t || b.b.trim());
    if (blocks.length) e.blocks = blocks;
    if (i.hidePrice) e.hide = true;
    if (String(i.group || '').trim()) e.g = String(i.group).trim();   // A241
    if (i.more) Object.assign(e, i.more);                             // A452
    return e;
  });
  if (scopes.some(e => e.s.trim() || e.blocks || e.hide || e.g || e.ask || e.br || e.md || e.cc || e.sp)) lay.itemScopes = scopes;
  /* A241 — the DESIGN STAMP. Saving is what marks a record as "edited", and an edited record moves
     to the new document design; everything untouched keeps the look its client already has. Written
     unconditionally on save, so a quotation created today is design 2 from birth. */
  lay.v = qcWasV3 ? 3 : 2;   // A452 — one made on the new page keeps its own look
  return JSON.stringify(lay);
}

/* ── A385 — fewer steps from a priced request to a quotation in approval, and no error on the way ─────────────────────
   Neil, 30 Oct 2026: "find a way to remove unneccessary tasks". The number is suggested (the year's next one, then the
   rep's initials, the client and the item; FlowSettings quoteNoSuggest), the quotation goes for approval in the same
   press (quoteOneStep; untick "Send for approval now" for a Draft), and a PDF that fails after the quotation saved is
   made again on the next press — never an edit that rewrote the server's lines with every row on screen. */
let qcPdfPendingNo = '';   // the quotation saved, its PDF did not: the next Finalize only makes the PDF (and sends it)
function _qcSetting(k) { const c = (typeof qCfg !== 'undefined' && qCfg) || {}; return String(c[k] == null ? 'on' : c[k]).trim().toLowerCase() !== 'off'; }
function qcOneStepOn() { return _qcSetting('quoteOneStep'); }
function qcNoSuggestOn() { return _qcSetting('quoteNoSuggest'); }
function qcSendsNow() { const cb = document.getElementById('qcSubmitNow'), w = document.getElementById('qcSubmitWrap'); return !!(qcFromPr && cb && cb.checked && w && !w.hidden); }
function qcScopeLocked() { return qcMode === 'document' || (!!qcLocked && !qcFromPr); }
function qcFinalizeLabel() {
  if (qcMode === 'document') return 'Regenerate & file PDF';
  if (qcPdfPendingNo) return 'Make the PDF again';
  return qcSendsNow() ? 'Finalize and send for approval' : 'Finalize quotation';
}
/** The rep's initials as their quotation numbers already spell them ("GL", "KPB"), else from their name. */
function qcInitials() {
  const me = String((qcSession && qcSession.name) || '').toLowerCase(), list = (typeof qList !== 'undefined' && Array.isArray(qList)) ? qList : [];
  const mine = list.filter(q => String(q.createdBy || '').toLowerCase() === me || String(q.salesperson || '').toLowerCase() === me)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const q of mine) { const m = /^\d{4}-\d+-([A-Z]{2,4})-/.exec(String(q.quotationNo || '')); if (m) return m[1]; }
  return String((qcSession && qcSession.name) || '').split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase()).join('').slice(0, 3);
}
function qcShortClient(name) {
  const k = typeof crCanonKey === 'function' ? crCanonKey(name) : String(name || '').toLowerCase();
  return k.split(' ').filter(Boolean).slice(0, 2).join(' ').toUpperCase();
}
function qcShortItem(t) { return String(t || '').replace(/[^\w\s&/.-]/g, ' ').trim().split(/\s+/).slice(0, 4).join(' ').toUpperCase().slice(0, 32); }
/** Fill the number box with a suggestion, unless the rep has typed one (or `force` after a number was just taken). */
async function qcSuggestNo(customer, item, force) {
  const el = document.getElementById('qcNo'), hint = document.getElementById('qcNoHint');
  if (!el || !qcNoSuggestOn() || (!force && el.value.trim())) return;
  const r = await fetchFlow('suggestQuotationNo', {}, { fresh: true, noStore: true }).catch(() => null);
  if (!r || !r.success || !r.prefix) return;            // before FlowAPI 193 the box stays empty, as it was
  if (!force && el.value.trim()) return;                 // typed while we asked
  el.value = [r.prefix, qcInitials(), qcShortClient(customer), qcShortItem(item)].filter(Boolean).join('-');
  if (hint) hint.hidden = false;
  if (typeof qcOnChange === 'function') qcOnChange();
}
/** The quotation saved and its PDF did not: make the PDF, send it if asked, then finish as usual. */
async function qcFinishPending(btn) {
  const no = qcPdfPendingNo;
  btn.disabled = true; btn.textContent = 'Generating PDF…';
  try {
    const photoWarn = await qcSavePdf(no);
    qcPdfPendingNo = '';
    const sent = qcSendsNow() ? await qcSendForApproval(no) : '';
    qcMsg('The PDF for ' + no + ' is filed to Drive.' + sent + (photoWarn ? ' Note: ' + photoWarn + '.' : ''), true);
    if (typeof hxToast === 'function') hxToast('The PDF for ' + no + ' is filed to Drive.' + sent, { tone: 'ok' });
    btn.disabled = false; btn.textContent = qcFinalizeLabel();
    await qcAfterSave(no);
  } catch (e) {
    qcMsg('Quotation ' + no + ' is saved, but its PDF could not be made (' + (e.message || 'no reason given') + '). Press “Make the PDF again”.', false);
    btn.disabled = false; btn.textContent = qcFinalizeLabel();
  }
}
/** Send a quotation made from a request for approval; returns the sentence that says so. */
async function qcSendForApproval(no) {
  const r = await postFlow('submitQuotationApproval', { quotationNo: no }).catch(e => ({ success: false, message: String(e && e.message || e) }));
  return r && r.success ? ' It is with ' + (/Management/.test(r.status || '') ? 'management' : 'admin') + ' for approval.'
    : ' It is saved as a Draft — send it for approval from the list (' + ((r && r.message) || 'the submit did not go through') + ').';
}

/* ── A407 · the client named from the rep's Client Book ──────────────────────────────────────────────────────────────
   Neil, 25 Nov 2026: "New purchase requests and quotations must pick the client from the rep's book; a new client can be
   added there in place." A sales rep on FlowAPI 204 gets the shared picker (js/client-pick.js) above Customer:
     · a quotation typed by hand (no request): required (FlowSettings requireClientPick 'off' = optional). Picking fills
       the customer as the book spells it, and the address, attention, designation, email and plant site where they are
       empty (or were filled by an earlier pick); createQuotation carries clientNo and the server links the quotation;
     · a quotation from a request that is on no client: optional, "Put this request on a client", sent as clientNo with
       createQuotationFromPR, which links the request (the customer and the lines stay the request's);
     · editing or re-filing a saved quotation, or a request already on a client: no picker.
   Another role, an older FlowAPI, or a book that cannot be read: the builder is exactly as it was. */
let qcPick = null;              // the picker, once mounted
let qcPickFor = '';             // 'new' (by hand) · 'pr' (a request on no client) · '' (hidden)
let qcPrClientNo = null;        // the request's own client on the ?fromPR path; null until the request is read
let qcPickLoading = null;
const QC_PICK_FILLS = ['qcAddress', 'qcAttention', 'qcDesignation', 'qcEmail', 'qcPlantSite'];
/* A424 — Gerald, 12 Dec 2026: the builder said "Choose the client from your Client Book" with no picker on screen, so the
   quotation could not be saved at all. New Quotation answers before the page has finished starting (qcInit waits for the
   inventory), and a load that ran then saw no role, skipped the picker and was kept for the page's life — as was a load
   whose read dropped. Now the role comes from the session when qcInit has not run yet, a load that mounted nothing is
   tried again on the next ask, and the server's needClient reads the book again (force: it is 204 or later). */
function qcEnsureClientPick(force) {
  if (qcPick) return Promise.resolve();
  if (!qcPickLoading || force) {
    const run = qcLoadClientPick(force).catch(() => { /* the builder stays as it was */ });
    qcPickLoading = run;
    run.then(() => { if (!qcPick && qcPickLoading === run) qcPickLoading = null; });
  }
  return qcPickLoading;
}
function qcPickRole() {
  if (qcRole) return qcRole;
  try { return String((JSON.parse(localStorage.getItem('session') || '{}') || {}).role || ''); } catch (e) { return ''; }
}
async function qcLoadClientPick(force) {
  if (qcPick || qcPickRole() !== 'sales' || typeof cpMount !== 'function' || typeof cpLoadBook !== 'function') return;
  const row = document.getElementById('qcClientPickRow');
  if (!row) return;
  const book = await cpLoadBook({ force: !!force });
  if (!book.ok || qcPick) return;
  qcPick = cpMount(row, { inputId: 'qcClientNo', clients: book.clients, lists: book.lists, what: 'quotation',
    onPick: qcClientPicked, submitId: 'qcFinalizeBtn', whyId: 'qcClientWhy' });
  if (!qcPick) return;
  const cust = document.getElementById('qcCustomer');           // A424 — a customer typed (or filled in by the browser)
  if (cust && cust.addEventListener) cust.addEventListener('change', () => qcPickTyped(true));   // that is a book client: chosen
  qcSyncClientPick();
}
/** A424 — the Customer box names exactly one client in the rep's book (its name or another spelling, any case): choose
 *  it. Quiet on the box's change; at save time it says so, so the rep sees the book's spelling before the PDF is made. */
function qcPickTyped(quiet) {
  if (!qcPick || qcPickFor !== 'new' || qcPick.value() || qcPick.isHidden()) return false;
  const typed = String((document.getElementById('qcCustomer') || {}).value || '').trim();
  if (!typed || !qcPick.suggest(typed)) return false;
  const c = qcPick.client() || {};
  if (!quiet) qcMsg('Chosen from your Client Book: ' + c.company + '. Check the client, then press ' + qcFinalizeLabel() + ' again.', true);
  return true;
}
/** What the picker does for the quotation on screen now. */
function qcSyncClientPick() {
  if (!qcPick) return;
  const fresh = !qcQuotationNo && qcMode !== 'document';
  const cfg = (typeof qCfg !== 'undefined' && qCfg) || {};
  qcPickFor = !fresh ? '' : !qcFromPr ? 'new' : (qcPrClientNo === '' ? 'pr' : '');
  if (qcPickFor === 'new') qcPick.setMode({ hidden: false, required: cpRequired(qcPickRole(), cfg), label: 'Client', hint: '' });
  else if (qcPickFor === 'pr') qcPick.setMode({ hidden: false, required: false, label: 'Put this request on a client',
    hint: qcFromPr + ' is not on a client in your Client Book yet. Choosing one keeps the request and this quotation with it.' });
  else qcPick.setMode({ hidden: true, required: false });
}
function qcResetClientPick() {
  QC_PICK_FILLS.forEach(id => { const el = document.getElementById(id); if (el && el.dataset && el.dataset.cbfill === '1') { el.value = ''; el.dataset.cbfill = ''; } });
  qcPrClientNo = null;
  if (qcPick) qcPick.clear();
  qcSyncClientPick();
}
/** A client picked for a quotation typed by hand: the customer as the book spells it, and the details it has. */
function qcClientPicked(c) {
  if (!c || qcPickFor !== 'new') return;                  // on a request's quotation the pick only links the request
  const fill = (id, v, always) => {
    const el = document.getElementById(id);
    if (!el || (!always && el.value && el.dataset.cbfill !== '1')) return;   // a box the rep typed in is never touched
    el.value = v || ''; if (el.dataset) el.dataset.cbfill = v ? '1' : '';
  };
  const p = (c.contacts || []).find(x => x.primary) || (c.contacts || [])[0] || {};
  fill('qcCustomer', c.company, true);
  fill('qcAddress', c.headOfficeAddress || c.siteAddress);
  fill('qcPlantSite', c.siteAddress);
  fill('qcAttention', p.name); fill('qcDesignation', p.position); fill('qcEmail', (p.emails || [])[0]);
  qcOnChange();
  try { const h = qcReadyPrHint(); if (h && h.catch) h.catch(() => {}); } catch (e) { /* a hint, never a failure */ }   // a priced request waiting? say so
}
/** The clientNo a create carries: the picked client, while the picker is in use. */
function qcClientParam() {
  const v = qcPick && qcPickFor ? qcPick.value() : '';
  return v ? { clientNo: v } : {};
}
/** The server still asked for the client (needClient): say it at the picker, and at the top of the builder. */
async function qcNeedClient(message) {
  await qcEnsureClientPick(true);                         // A424 — the picker never loaded: read the book now
  if (qcPick) {
    qcPickFor = 'new';
    if (qcPickTyped()) return;                            // the customer typed is a book client: chosen, press again
    qcPick.showError(message, true);
  }
  qcMsg(message, false);
}

async function qcFinalize() {
  // A176 — document mode never writes the record; it only rebuilds and refiles the PDF.
  if (qcMode === 'document') return qcRegenerateOnly();
  if (qcPdfPendingNo) return qcFinishPending(document.getElementById('qcFinalizeBtn'));   // A385
  const val = id => (document.getElementById(id) || {}).value || '';
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const btn = document.getElementById('qcFinalizeBtn');
  if (!val('qcNo').trim()) { qcMsg('Quotation No is required — it is your own code' + (qcNoSuggestOn() ? ' (a suggestion is filled in when the server can make one).' : ', not auto-generated.'), false); return; }
  if (!val('qcSubject').trim()) { qcMsg('Subject is required — it prints on the document.', false); return; }
  if (!qcQuotationNo && qcPick && qcPick.isRequired() && qcPickTyped()) return;             // A424 — the customer typed is a book client
  if (!qcQuotationNo && qcPick && !qcPick.check()) { qcMsg(CP_MISSING, false); return; }   // A407 — the client, from the rep's book
  if (!qcFromPr && !val('qcCustomer').trim()) { qcMsg('Customer is required.', false); return; }
  const priced = qcItems.filter(i => (i.itemNo || i.itemName));
  if (!priced.length) { qcMsg('Add at least one item.', false); return; }
  /* A205 — with alternatives on the document, the stored total is base + ONE option, so which option
     is not a detail the system may decide quietly: it changes the value carried into approval, the
     sales order and the pipeline. Block rather than guess. */
  const qcGroups = qcOptionGroups();
  if (qcGroups.length && !qcRecommended) {
    qcMsg('Mark one option as recommended — it decides the quotation total that goes to approval and the sales order.', false);
    return;
  }
  if (qcGroups.length === 1) {
    qcMsg('Option ' + qcGroups[0].key + ' is the only option — either add another alternative, or clear the Option tag so it is an ordinary line.', false);
    return;
  }
  /* A235 — the Layout JSON is ONE Google Sheets cell and a cell holds at most 50,000 characters. Past
     that the write fails inside Apps Script with an opaque error, after the rep has pressed Finalize
     and while their typing is the thing that gets lost. Refuse here instead, naming the cause, while
     the text is still on screen to shorten. Nothing is truncated silently. */
  const qcLay = qcLayoutJson();
  if (qcLay.length > 45000) {
    // A240 — the note blocks ride the same cell, so they are already inside this measurement; the
    // message names them so a rep who blew the limit with a long note is not told to shorten scope.
    qcMsg('The scope of supply, note blocks and summary text are too long to store — ' +
          qcLay.length.toLocaleString() +
          ' characters against a 45,000 limit. Shorten the longest item scope or note and save again.',
          false);
    return;
  }

  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    let res, newNo;

    if (qcFromPr && !qcQuotationNo) {
      /* The process-flow path. Exactly five keys — the server rebuilds every line from
         PricingRequestItems at management's Final Price and carries itemId / uom / vat /
         origItemNo / origItemName / plantSite / the client RFQ, then flips the PR to Quoted.
         Sending items here would be ignored, so we don't pretend otherwise. A407 — plus clientNo
         when the rep put a request that was on no client on one (FlowAPI 204 links the request). */
      const base = Object.assign({
        prNo: qcFromPr, quotationNo: val('qcNo').trim(), subject: val('qcSubject').trim(),
        layoutJson: qcLayoutJson(),
        discountPct: Math.min(100, Math.max(0, num(val('qcDiscount')))),
        clientRef: (typeof flowClientRef === 'function') ? flowClientRef() : ('QC-' + Date.now())
      }, qcClientParam());
      /* A242 — WHICH lines. Sent only when the backend understands it (qcPartialUI); an older one
         ignores the key and quotes everything still open, which is why the checkboxes are hidden in
         that case rather than shown and silently disregarded. The server re-derives availability and
         refuses anything already out, so this is a request, not an instruction. */
      if (qcPartial && qcPartialUI) {
        const picked = qcQuotedItems().map(i => i.prLine);
        if (!picked.length) {
          qcMsg('Tick at least one item to put on this quotation.', false);
          btn.disabled = false; btn.textContent = qcFinalizeLabel(); return;
        }
        base.lines = JSON.stringify(picked);
      }
      res = await postFlow('createQuotationFromPR', base);
      // A158: a ₱0 line is a real freebie, not a mistake — confirm, then repeat with the override.
      if (res && !res.success && res.needsConfirm === 'zeroPrice') {
        if (!await flowConfirm(res.message + '\n\nCreate the quotation with those items as free?')) {
          btn.disabled = false; btn.textContent = qcFinalizeLabel(); return;
        }
        res = await postFlow('createQuotationFromPR', Object.assign({}, base, { confirmZero: true }));
      }
      /* A385 — the number was taken (by a colleague, a moment ago): suggest the next one instead of a dead end */
      if (res && !res.success && res.existing && qcNoSuggestOn()) {
        await qcSuggestNo(qcPrCustomer || '', '', true);
        qcMsg(res.message + ' The next free number is filled in — press ' + qcFinalizeLabel() + ' again.', false);
        btn.disabled = false; btn.textContent = qcFinalizeLabel(); return;
      }
      if (!res || !res.success) throw new Error((res && res.message) || 'Save failed.');
      newNo = res.quotationNo;
      if (res.duplicate) {
        /* A242 — this no longer means "the request is Quoted"; it means EVERY ITEM on it is out
           already. A request with items still outstanding never lands here. */
        if (res.retried) qcPrResult = { status: res.status, remaining: res.remaining };   // A385 — our own retry: it IS this quotation
        else {
          qcMsg(res.message || ('Every item on that request is already quoted (' + newNo + ').'), true);
          btn.disabled = false; btn.textContent = qcFinalizeLabel();
          await qcAfterSave(newNo);
          return;
        }
      } else qcPrResult = { status: res.status, remaining: res.remaining };
      // A174: layout now rides along on the create above. It used to be a follow-up
      // updateQuotation call, and that call deleted every line of the quotation it had just made.
    } else {
      const items = priced.map(i => ({
        itemNo: i.itemNo || 'N/A', itemName: i.itemName || i.itemNo,
        qty: num(i.qty), price: num(i.price), uom: i.uom || '',
        origItemNo: i.origItemNo || '', origItemName: i.origItemName || '',
        itemId: i.itemId || '', vat: i.vat || '', lineKey: i.lineKey,
        optionNo: String(i.optionNo || '').trim(),         // A205
        /* A281 — the hire shape createQuotation has stored since A276 and nothing had ever sent.
           A282 — and `duration` is now a real second multiplier rather than a copy of qty: qty is
           how many tools, duration is for how long, and the stored Line Total is the product of the
           three. Sent only on a line whose rate is per unit of TIME, so a mobilization per LOT and a
           refundable deposit stay flat. A supply line sends three blanks, as it always did. */
        chargeKind: String(i.chargeKind || '').trim(),
        rateBasis: String(i.rateBasis || '').trim(),
        duration: (qcIsService() && qcIsTimeBasis(i.rateBasis)) ? qcLineSpan(i) : ''
      }));
      const common = {
        customer: val('qcCustomer').trim(), date: val('qcDate'), subject: val('qcSubject').trim(),
        discountPct: Math.min(100, Math.max(0, num(val('qcDiscount')))),
        // A178: createQuotation already stores this in the Plant Site column; updateQuotation ignores
        // it today, which is why the read-back prefers the document's own stamp over the column.
        plantSite: val('qcPlantSite').trim(),
        recommendedOption: qcOptionsEnabled ? qcRecommended : '',   // A205 — decides the stored Total
        layoutJson: qcLayoutJson(), items: JSON.stringify(items),
        // A218 — WHOSE deal. Sent on both paths; createQuotation stores it, and an edit can correct
        // an attribution that was wrong (there was no correction path at all before this).
        salesperson: (val('qcSalesperson') || qcSession.name),
        // A281 — Type · Service Kind. createQuotation has read these since A276.
        quoteType: qcIsService() ? 'Service' : '',
        serviceKind: qcIsService() ? val('qcServiceKind').trim() : ''
      };
      if (qcQuotationNo) {
        res = await postFlow('updateQuotation', Object.assign({ quotationNo: qcQuotationNo,
          newQuotationNo: val('qcNo').trim() }, common));
        newNo = val('qcNo').trim();
      } else {
        res = await postFlow('createQuotation', Object.assign({ quotationNo: val('qcNo').trim(),
          createdBy: qcSession.name,
          clientRef: (typeof flowClientRef === 'function') ? flowClientRef() : ('QC-' + Date.now())
        }, common, qcClientParam()));                     // A407 — the client from the rep's book; the server links it
        newNo = val('qcNo').trim();
        if (res && !res.success && res.needClient) {
          await qcNeedClient(res.message);
          btn.disabled = false; btn.textContent = qcFinalizeLabel(); return;
        }
      }
      if (!res || !res.success) throw new Error((res && res.message) || 'Save failed.');
      // A63: an item the rep typed that isn't in inventory becomes a Catalog record at balance 0.
      if (qcRole === 'admin' || qcRole === 'director') await qcAutoAddItems(items);
    }

    const created = !qcQuotationNo;
    qcQuotationNo = newNo;
    try { if (typeof flowSaveDefaults === 'function') flowSaveDefaults('quotation', qcPayload(false).doc); } catch (e) {}

    btn.textContent = 'Generating PDF…';
    if (qcFromPr && created) qcPdfPendingNo = newNo;       // A385 — until the PDF is filed, the next press only makes it
    const photoWarn = await qcSavePdf(newNo);
    qcPdfPendingNo = '';
    const sent = (qcFromPr && created && qcSendsNow()) ? await qcSendForApproval(newNo) : '';

    /* A385 — say what happened to the request: Quoted, or part of it with the rest still to quote */
    const pr = qcPrResult || {}, partly = pr.status === 'Partly Quoted';
    const said = 'Quotation ' + newNo + ' saved' + (qcFromPr
          ? (partly ? '; ' + qcFromPr + ' is partly quoted — ' + (pr.remaining || 'some') + ' item(s) left to quote later' : ' and ' + qcFromPr + ' is now Quoted') : '')
        + '. The PDF is filed to Drive.' + sent;
    qcMsg(said + (photoWarn ? ' Note: ' + photoWarn + ' — the document itself is fine.' : ''), true);
    if (typeof hxToast === 'function') hxToast(said, { tone: 'ok' });   // A385 — the form resets below; the toast stays to say what happened
    btn.disabled = false; btn.textContent = qcFinalizeLabel();
    await qcAfterSave(newNo);
  } catch (e) {
    qcMsg(qcPdfPendingNo ? 'Quotation ' + qcPdfPendingNo + ' is saved, but its PDF could not be made (' + (e.message || 'no reason given') + '). Press “Make the PDF again”.'
                         : (e.message || 'Could not save.'), false);
    btn.disabled = false; btn.textContent = qcFinalizeLabel();
  }
}

/* A175 — the history is on this same page now, so a finished quotation refreshes the list in place
   and opens its review, instead of reloading the whole page to get there. */
async function qcAfterSave(no) {
  try {
    if (typeof loadQuotations === 'function') await loadQuotations();
    if (typeof qOrg !== 'undefined' && qOrg && qOrg.pick && qOrg.state && qOrg.state.chip !== 'all') qOrg.pick('all');   // A432 — the list opens on "With the client"; the one just saved is never hidden
    if (typeof flowRefreshKpis === 'function') flowRefreshKpis();
  } catch (e) { /* the list has its own error state */ }
  qcResetForm();
  qcToggleCreate(false);
  try { if (typeof openReviewModal === 'function') openReviewModal(no); } catch (e) { /* review is a bonus */ }
}

/* A176 — the document half of the old PDF dialog: re-render this quotation's PDF and refile it,
   touching nothing else. No updateQuotation, so the A119 status gate is never hit and this works at
   any status for any role — which is what lets an approver clear the A123 stale/unverified block on
   a Pending quotation they are not allowed to edit. */
async function qcRegenerateOnly() {
  const btn = document.getElementById('qcFinalizeBtn');
  if (!qcQuotationNo) { qcMsg('No quotation is loaded.', false); return; }
  btn.disabled = true; btn.textContent = 'Generating PDF…';
  try {
    const photoWarn = await qcSavePdf(qcQuotationNo);
    qcMsg('The document for ' + qcQuotationNo + ' has been rebuilt and filed to Drive.'
        + (photoWarn ? ' Note: ' + photoWarn + ' — the document itself is fine.' : ''), true);
    btn.disabled = false; btn.textContent = 'Regenerate & file PDF';
    await qcAfterSave(qcQuotationNo);
  } catch (e) {
    qcMsg(e.message || 'Could not regenerate the document.', false);
    btn.disabled = false; btn.textContent = 'Regenerate & file PDF';
  }
}

async function qcAutoAddItems(items) {
  const known = new Set(qcInventory.map(i => String(i.itemNo || '').toLowerCase()));
  for (const it of items) {
    const no = String(it.itemNo || '').toLowerCase();
    if (!no || no === 'n/a' || known.has(no)) continue;
    try {
      await postFlow('addInventoryItem', { itemNo: it.itemNo, description: it.itemName,
        balance: 0, currency: 'PHP', type: 'Catalog' });
    } catch (e) { /* "already exists" is fine */ }
  }
}

/* Render the real document with photos and file it to Drive, stamped so A123's staleness check has
   something to compare the record against.

   A173 — build BOTH from the saved record, never from the browser's copy. On the from-PR path the
   server rebuilds every line itself from PricingRequestItems and dates the quotation with its own
   clock, so the browser's version can differ in the item fields it carries (uom, the requested-vs-
   offered pair) and almost certainly differs in date format. Stamping the browser's version would
   describe something the record does not contain — and A123 compares the two, so a brand-new
   quotation would be flagged out of date and its approval blocked on the spot. */
async function qcSavePdf(no) {
  /* A178 — never build the document while the archived photos are still loading, and never build it
     at all if that load failed. Both cases would file a PDF missing photos the record really has,
     over the top of the good one. The button is already gated; this closes the programmatic path. */
  if (qcPhotoLoad) { try { await qcPhotoLoad; } catch (e) { /* qcLoadPhotos already reported it */ } }
  if (qcPhotoFailed) {
    throw new Error('Refusing to refile the PDF — the saved product photos could not be read back, so '
      + 'the new document would lose them. Reload the page and reopen this quotation.');
  }

  const payload = qcPayload(true);
  payload.quotationNo = no;

  // Attach-PDFs ride only on the real save — they are base64 documents, far too heavy for a preview
  // that re-posts on every pause in typing. The server appends them after the quotation's last page.
  const brFiles = Array.from((document.getElementById('qcBrochures') || {}).files || []);
  if (brFiles.length && typeof fileToDataURL === 'function') {
    try { payload.brochures = await Promise.all(brFiles.map(fileToDataURL)); }
    catch (e) { throw new Error('Could not read an attached PDF — ' + (e.message || 'unsupported file')); }
  }

  /* A179 — declared HERE, not down beside the stamp where they used to live. The record's date has
     to be formatted the moment it is read (below), and a `const` referenced above its declaration is
     in its temporal dead zone — that throws a ReferenceError, and since this function is awaited by
     both qcFinalize and qcRegenerateOnly it would break every save and every regenerate. Having them
     early also retires the inline `typeof flowNum === 'function' ? …` forms that only existed because
     `num` was not yet in scope. */
  const num = (typeof flowNum === 'function') ? flowNum : (v => parseFloat(v) || 0);
  const dt = (typeof flowDate === 'function') ? flowDate : (d => String(d || '').slice(0, 10));

  let rec = null;
  try {
    const r = await fetchFlow('getQuotations', {}, { fresh: true });
    rec = ((r && r.data) || []).find(q => String(q.quotationNo) === String(no)) || null;
  } catch (e) { /* fall back to the local copy below */ }

  /* A178 — re-attaching the photos to the record's lines. Two bugs lived here:
       · the fallback array was COMPACTED (only rows that had a photo), so on the ?fromPR path — where
         the server mints its own line keys and every keyed lookup misses — a photo on row 3 of 3 was
         filed onto row 1;
       · it read raw qcItems rather than the filtered set actually written, so a single blank row
         above a photographed one shifted everything by one even on a direct create.
     The server owns the keys, so match on those first and fall back to the i-th ROW, never the i-th
     photo — and only when the two lists genuinely correspond. */
  const priced = qcItems.filter(i => (i.itemNo || i.itemName));
  const recKeys = rec ? (rec.items || []).map(it => String(it.lineKey || '')) : [];
  const alignable = !!rec && recKeys.length === priced.length && recKeys.every(k => !!k);
  if (rec) {
    const photoByKey = {};
    priced.forEach(i => { if (i.imageDataUrl) photoByKey[String(i.lineKey)] = i.imageDataUrl; });
    payload.customer = rec.customer || payload.customer;
    /* A179 — format it. Sheets hands back a Manila-midnight datetime, so the raw value is an ISO
       timestamp ('2026-07-28T16:00:00.000Z'); the route prints the string it is given, so the client's
       document read "Date 2026-07-28T16:00:00.000Z" — with a time, and a day early. */
    payload.date = dt(rec.date) || payload.date;
    payload.discountPct = num(rec.discountPct) || 0;
    payload.doc.subject = rec.subject || payload.doc.subject;
    /* A205 — regenerating from the STORED record, so the options come from the record too. Miss this
       and the filed PDF silently loses its alternative-offers layout, leaving the copy in Drive
       different from the one the client was shown. */
    payload.recommendedOption = String(rec.recommendedOption || '').trim();
    /* A240 — the three per-line facts that do NOT live in QuotationItems: this item's scope of
       supply, its note blocks, and whether its price prints. They ride in Layout JSON, so rebuilding
       payload.items from `rec.items` alone drops all three — the filed and reviewed PDF loses the
       scope blocks entirely and prints every hidden price. That is the SAME failure the A205 comment
       two lines above records, in the same function, for the same reason.

       Sourced from the RECORD's own layout first, which is what this function is documented to do
       (A173: build from the saved record, never the browser's copy) and is correct here because the
       save that precedes this call has already written it. The browser's line is the fallback, by key
       and then by position — identical to the photo logic below, and it is what covers the ?fromPR
       path, where the server mints its own line keys and every keyed lookup misses. */
    const layByKey = {};
    try {
      const _lay = JSON.parse(rec.layoutJson || '{}');
      (Array.isArray(_lay.itemScopes) ? _lay.itemScopes : []).forEach(e => {
        if (e && e.k) layByKey[String(e.k)] = e;
      });
      /* A241 — the design comes from the RECORD, not from this browser's state. Regenerating an old
         quotation must reproduce the document its client already holds, even if the tab happens to
         have a newer one loaded; the save that precedes a finalize has already stamped v:2, so the
         freshly-saved case reads 2 from here anyway. */
      payload.designVersion = Number(_lay.v) || 1;
    } catch (e) { /* a record with no or broken layout simply has no per-line detail */ }
    const localByKey = {};
    priced.forEach(i => { localByKey[String(i.lineKey)] = i; });

    payload.items = (rec.items || []).map((it, i) => {
      const lay = layByKey[String(it.lineKey)];
      const loc = localByKey[String(it.lineKey)] || (alignable ? priced[i] : null);
      return {
        itemNo: it.itemNo || 'N/A', itemName: it.itemName || it.itemNo,
        qty: num(it.qty) || 0,
        price: num(it.price) || 0,
        description: it.itemName || '',
        uom: it.uom || '',
        optionNo: String(it.optionNo || '').trim(),           // A205
        /* A383 — the hire shape, from the record like everything else here. Missing it, the route
           spans no line (it spans by rateBasis, never by uom), so a 7-day hire filed as "1 DAY" at
           one day's amount while the record kept the 7-day total, and a deposit was VATed. A record
           read from a backend that does not return the key falls back to this browser's line. */
        chargeKind: String(('chargeKind' in it ? it.chargeKind : (loc && loc.chargeKind)) || '').trim(),
        rateBasis: String(('rateBasis' in it ? it.rateBasis : (loc && loc.rateBasis)) || '').trim(),
        duration: ('duration' in it) ? it.duration : ((loc && loc.duration) || ''),
        // A86: the pairing the customer sees — what they asked for, then OUR OFFER
        origItemNo: it.origItemNo || '', origItemName: it.origItemName || '',
        scope: lay ? String(lay.s || '') : String((loc && loc.scope) || ''),
        group: lay ? String(lay.g || '') : String((loc && loc.group) || ''),   // A241
        blocks: lay ? (Array.isArray(lay.blocks) ? lay.blocks : [])
                    : ((loc && Array.isArray(loc.blocks)) ? loc.blocks : []),
        hidePrice: lay ? !!lay.hide : !!(loc && loc.hidePrice),
        imageDataUrl: photoByKey[String(it.lineKey)]
                      || (alignable ? (priced[i].imageDataUrl || '') : '')
      };
    });
  }
  /* A452 — a quotation made on the new page is printed by that page's own rules, from the record, so both pages give one PDF */
  if (rec && payload.designVersion >= 3 && typeof qmPdfPayload === 'function') {
    const pics = {}; payload.items.forEach((i, n) => { const k = String(((rec.items || [])[n] || {}).lineKey || ''); if (k && i.imageDataUrl) pics[k] = i.imageDataUrl; });
    const own = qmPdfPayload(qmBase(rec, dt), { no, rev: Number(rec.rev) || 0, photos: pics });
    if (payload.brochures) own.brochures = payload.brochures;
    own.doc = Object.assign({}, own.doc, payload.doc, { cameBy: own.doc.cameBy });
    Object.keys(payload).forEach(k => delete payload[k]); Object.assign(payload, own);
  }
  const res = await fetch('/flow/quotation-pdf', {
    method: 'POST', headers: hxAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('The quotation saved, but the PDF could not be generated. Open it and use Generate PDF.');
  const blob = await res.blob();
  const b64 = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.readAsDataURL(blob);
  });
  /* A173 — this MUST be byte-identical to what flow-quotations.js `qPdfStamp` builds, because
     `qPdfState` compares the two with JSON.stringify. That makes both the KEY ORDER and the exact
     value formatting load-bearing: a raw date instead of flowDate(), or a missing vatOption, and
     every quotation created here is flagged stale the moment it is saved — which blocks its
     approval. Key order below deliberately mirrors qPdfStamp field for field.
     A179 — `num`/`dt` are declared above the record fetch now; see the note there. */
  const src = rec || { customer: payload.customer, date: payload.date, subject: payload.doc.subject,
                       discountPct: payload.discountPct, items: payload.items.map(i => ({
                         itemNo: i.itemNo, qty: i.qty, price: i.price })) };
  const stamp = {
    v: 1, doc: payload.doc, vatOption: payload.vatOption, descMode: payload.descMode || 'long',
    /* A178 — same rows the document was built from. Its MEANING changed too: it used to warn "you
       must re-attach these by hand", which is no longer true now that photos are archived and read
       back. The stamp's shape and key order are untouched, so A123's comparison is unaffected. */
    hasImages: priced.some(i => !!i.imageDataUrl),
    stamp: {
      customer: String(src.customer || ''), date: dt(src.date) || '',
      subject: String(src.subject || ''), discountPct: num(src.discountPct) || 0,
      vatOption: payload.vatOption || '',
      items: (src.items || []).map(it => `${it.itemNo}|${num(it.qty)}|${num(it.price)}`)
    }
  };
  const filed = await postFlow('saveQuotationPDF', {
    quotationNo: no, fileName: 'Quotation_' + no + '.pdf',
    pdfBase64: b64, pdfData: JSON.stringify(stamp)
  });
  /* A452 (A401) — read the answer. A refused save used to look like a good one: 2026-6200 went to approval with no PDF. */
  if (!filed || !filed.success) {
    const why = (filed && filed.message) || 'no answer from the server';
    throw new Error(qcPdfPendingNo ? why : 'The quotation is saved, but its PDF was not filed: ' + why + ' Press the button again.');
  }

  /* A178 — archive the photos AFTER the document is filed, so a Drive hiccup here can never cost the
     deliverable. Returns a warning string for the caller to append to its success message. */
  try { return await qcSyncPhotos(no, recKeys, priced, alignable); }
  catch (e) { return 'a product photo could not be archived'; }
}

/* A178 — keep Drive in step with the item rows, so reopening this quotation reproduces its document.

   Idempotent by construction: a photo that was read back from Drive and not touched this session has
   an entry in qcPhotoDocs and none in qcPhotoDirty, so it is skipped — an unedited regenerate performs
   zero writes while the bytes still ride into the PDF. */
async function qcSyncPhotos(no, recKeys, priced, alignable) {
  let warn = '';
  let badKey = false;
  const jobs = [];
  const seen = {};

  priced.forEach((row, i) => {
    // The server's key wins when the two lists correspond — on the ?fromPR path the browser's keys
    // were never stored, so filing under them would orphan the photo on the next reopen.
    const k = String((alignable && recKeys[i]) || row.lineKey || '');
    if (!k) return;                      // a legacy line with no key at all: nothing to file it under
    /* _photoLineKey parses /^photo-([A-Za-z0-9]+)\./ back out of the filename, so a key carrying a
       dash or an underscore would upload fine and then be unreadable forever. Refuse instead. */
    if (!/^[A-Za-z0-9]+$/.test(k)) { badKey = true; return; }
    seen[k] = true;
    const stored = qcPhotoDocs[k];
    const dirty = !!qcPhotoDirty[String(row.lineKey)] || !!qcPhotoDirty[k];
    if (row.imageDataUrl && (!stored || dirty)) {
      jobs.push({ put: k, dataUrl: row.imageDataUrl, old: stored && stored.docId });
    } else if (!row.imageDataUrl && stored) {
      jobs.push({ del: k, old: stored.docId });
    }
  });

  /* A178 — a line that was deleted (or dropped on an edit) leaves its photo on Drive forever, and a
     later quotation could never reach it. Sweep those, but ONLY when the record and the rows provably
     correspond: acting on a stale or partial `rec` here would trash photos that are still in use. This
     is the one branch in the change that deletes anything, so it is the most heavily guarded. */
  if (alignable) {
    Object.keys(qcPhotoDocs).forEach(k => {
      if (!seen[k]) jobs.push({ del: k, old: qcPhotoDocs[k].docId });
    });
  }

  if (!jobs.length) return badKey ? 'a line has an unusable line key, so its photo was not archived' : '';

  const btn = document.getElementById('qcFinalizeBtn');
  const label = btn ? btn.textContent : '';
  for (let n = 0; n < jobs.length; n++) {
    const j = jobs[n];
    if (btn) btn.textContent = 'Filing photo ' + (n + 1) + ' of ' + jobs.length + '…';
    try {
      if (j.put) {
        const mime = (String(j.dataUrl).match(/^data:([^;]+);/) || [])[1] || 'image/jpeg';
        const b64 = String(j.dataUrl).split(',')[1] || '';
        const r = await postFlow('addDocument', {
          module: 'Quotation', refNo: no, docType: 'Item Photo',
          fileName: 'photo-' + j.put + '.' + (mime === 'image/png' ? 'png' : 'jpg'),
          fileBase64: b64, mimeType: mime
        });
        if (!r || !r.success) { warn = 'a product photo could not be archived'; continue; }
        qcPhotoDocs[j.put] = { docId: r.docId };
        qcPhotoDirty[j.put] = false;
        /* Add first, delete second — never the reverse. If the add failed after a delete, the line
           would have no photo on Drive at all; this way the worst case is a duplicate, which the next
           reopen trashes. */
        if (j.old) await postFlow('deleteDocument', { docId: j.old });
      } else {
        await postFlow('deleteDocument', { docId: j.old });
        delete qcPhotoDocs[j.del];
      }
    } catch (e) { warn = 'a product photo could not be archived'; }
  }
  if (btn && label) btn.textContent = label;
  if (badKey && !warn) warn = 'a line has an unusable line key, so its photo was not archived';
  return warn;
}

/* A178 — legacy quotations (56 of 57 live ones) have item rows with no Line Key, and the key is what a
   photo is filed under. Rather than write to every old record on sight, mint the keys only when a rep
   actually attaches a photo to one. reorderQuotationItems is the purpose-built action for it: it mints
   missing keys in place, is idempotent, and rewrites rows column-for-column from the schema so it
   cannot drop a column. Passing the CURRENT order makes it a key-backfill and nothing more. */
async function qcEnsureLineKeys() {
  if (!qcQuotationNo) return false;              // a brand-new quotation gets its keys on create
  let stored = [];
  try {
    const r = await fetchFlow('getQuotations', {}, { fresh: true });
    const rec = ((r && r.data) || []).find(q => String(q.quotationNo) === String(qcQuotationNo));
    stored = (rec && rec.items) || [];
  } catch (e) { return false; }
  if (!stored.length || stored.every(it => String(it.lineKey || '').trim())) return false;
  try {
    const order = stored.map(it => String(it.lineKey || '')).filter(Boolean);
    const res = await postFlow('reorderQuotationItems', {
      quotationNo: qcQuotationNo, order: JSON.stringify(order.length ? order : ['__mint__'])
    });
    if (!res || !res.success) return false;
    // Re-read so the browser's rows carry the keys that were just persisted.
    const r2 = await fetchFlow('getQuotations', {}, { fresh: true });
    const rec2 = ((r2 && r2.data) || []).find(q => String(q.quotationNo) === String(qcQuotationNo));
    const keys = ((rec2 && rec2.items) || []).map(it => String(it.lineKey || ''));
    if (keys.length === qcItems.length && keys.every(Boolean)) {
      qcItems.forEach((row, i) => {
        const oldKey = String(row.lineKey);
        if (oldKey !== keys[i]) {
          if (qcPhotoDirty[oldKey]) { qcPhotoDirty[keys[i]] = true; delete qcPhotoDirty[oldKey]; }
          row.lineKey = keys[i];
        }
      });
      qcRenderItems();
    }
    return true;
  } catch (e) { return false; }
}


/* A218 — who can a quotation belong to.
 *
 * The roster comes from the user directory rather than a hard-coded list, so a new hire needs no
 * code change. `pick` is the owner to select; the signed-in user is the default, which is right for
 * the common case of filing your own deal. The current value is always present as an option even if
 * the roster call fails or that person has since left — otherwise opening an old quotation would
 * silently reassign it to whoever happens to be first in the list on the next save. */
async function qcFillSalespeople(pick) {
  const sel = document.getElementById('qcSalesperson');
  if (!sel) return;
  const want = String(pick || qcSession.name || '');
  let names = [];
  try {
    const r = await apiGetUsers();
    names = flowShown((r && r.data) || [])   // A446 — the quotation's own salesperson is put back below
      // A280 — lead-gen owns quotations too; without it an admin reassigning one silently drops
      // the real owner from the dropdown (the qcSession.name fallback below hides this from the
      // owner themselves, but not from anyone else).
      .filter(u => ['sales', 'leadgen', 'admin', 'director', 'management'].indexOf(String(u.role || '').toLowerCase()) !== -1)
      .map(u => String(u.name || u.fullName || u.username || '').trim())
      .filter(Boolean);
  } catch (e) { names = []; }
  [qcSession.name, want].forEach(n => { if (n && names.indexOf(n) === -1) names.push(n); });
  names = Array.from(new Set(names)).sort();
  sel.innerHTML = names.map(n =>
    `<option value="${flowEsc(n)}"${n === want ? ' selected' : ''}>${flowEsc(n)}</option>`).join('');
}
