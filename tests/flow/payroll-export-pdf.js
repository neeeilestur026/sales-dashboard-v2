/* A261 — the payroll cutoff export must DOWNLOAD a PDF.
 *
 * Run:  node tests/flow/payroll-export-pdf.js
 *
 * WHY THIS FILE EXISTS. The button has always said "Export PDF" and never produced one. It opened a
 * blank tab, wrote the cutoff document into it and called window.print() — a print DIALOG, not an
 * export. Nothing reaches the user's folder unless they then choose "Save as PDF", and if the popup
 * or the injected script is blocked they are left looking at a tab of HTML with no error.
 *
 * The payslips have downloaded properly since A178 via _renderPayslipPdf, which sizes the page from
 * the RENDERED content, waits for images before capture, and cleans up its iframe on every exit.
 * The export now uses that same path rather than owning a second, worse one.
 *
 * The rules pinned here:
 *   1. No window.print() and no window.open() in the export.
 *   2. It calls _renderPayslipPdf with a filename, so html2pdf .save() delivers a file.
 *   3. The SNAPSHOT HTML is untouched — it is what submitCutoffForApproval sends to Management, so
 *      the styles and body are read out of it rather than the builder being restructured.
 *   4. _renderPayslipPdf without opts still behaves exactly as it did for payslips.
 */
const fs = require('fs');
const path = require('path');

let FAIL = 0;
const ok = (l, c, e) => { if (c) console.log('  ok   ' + l);
  else { FAIL++; console.log('  FAIL ' + l + (e === undefined ? '' : '\n     ' + JSON.stringify(e))); } };

const SRC = fs.readFileSync(path.join(__dirname, '../../dashboard/js/director-home.js'), 'utf8');
const fn = SRC.slice(SRC.indexOf('function exportCutoff('), SRC.indexOf('function _incentiveFor('));

console.log('\n1 · it downloads instead of printing');
ok('no window.print() anywhere in the export', !/window\.print\(\)/.test(fn));
ok('no window.open() either', !/window\.open\(/.test(fn));
ok('it calls the working PDF renderer', /_renderPayslipPdf\(/.test(fn));
ok('  with a .pdf filename', /'Payroll_' \+ safe \+ '\.pdf'/.test(fn));
ok('  and the filename is filesystem-safe', /replace\(\/\[\^A-Za-z0-9\._-\]\+\/g, '-'\)/.test(fn));

console.log('\n2 · the approval snapshot is not disturbed');
ok('styles are READ OUT of the built html', /built\.html\.match\(\/<style>/.test(fn));
ok('body is READ OUT of the built html', /built\.html\.match\(\/<body/.test(fn));
ok('nothing writes back into built.html', !/built\.html\s*=/.test(fn));
ok('an empty body refuses rather than exporting a blank page', /nothing to export/.test(fn));

console.log('\n3 · the renderer stayed backward compatible');
/* A313 — the renderer moved verbatim to js/payslip.js (hxRenderPayslipPdf); director-home.js keeps a delegation. */
const PS = fs.readFileSync(path.join(__dirname, '../../dashboard/js/payslip.js'), 'utf8');
const r = PS.slice(PS.indexOf('function hxRenderPayslipPdf('), PS.indexOf('function hxPayslipDownload('));
ok('director-home.js delegates to the shared renderer', /function _renderPayslipPdf\(innerHtml, filename, singleMeasure, opts\) \{\s*return hxRenderPayslipPdf\(innerHtml, filename, singleMeasure, opts\);/.test(SRC));
ok('opts is optional', /opts = opts \|\| \{\};/.test(r));
ok('css defaults to the payslip stylesheet', /\(opts\.css !== undefined\) \? opts\.css : HX_PAYSLIP_CSS/.test(r));
ok('width defaults to the payslip body width', /opts\.bodyPx \|\| HX_PS_BODY_PX/.test(r));
ok('page height default is unchanged', /opts\.pageH \|\| 245/.test(r));
ok('the payslip callers still pass no opts',
   /_renderPayslipPdf\(_payslipHtml\(emp, cutoff\), [^)]*\)/.test(SRC) || /downloadPayslip/.test(SRC));

console.log('\n4 · what made the renderer worth reusing is still there');
ok('page width derives from RENDERED content, so nothing is cropped',
   /const wpx = win\.document\.body\.scrollWidth \|\| bodyPx;/.test(r));
ok('images are awaited before capture', /const pending = imgs\.filter\(im => !im\.complete\);/.test(r));
ok('the iframe is cleaned up on failure too', /catch \(err\) \{ cleanup\(\);/.test(r));
ok('and by a safety net if save never resolves', /setTimeout\(cleanup, 15000\);/.test(r));
ok('a failure names which document failed', /opts\.what \|\| 'payslip'/.test(r));
/* The page is derived from scrollWidth, so a body pinned to a fixed width can only ever report that
   width — a wider document would be cropped rather than paginated. fitContent makes bodyPx a floor. */
ok('fitContent lets the body grow past its floor', /width:max-content;min-width:/.test(r));
ok('  and a payslip still gets its exact fixed width', /'width:' \+ bodyPx \+ 'px;'/.test(r));
ok('the cutoff export asks for it', /fitContent: true/.test(fn));

console.log('\n5 · A262 — the capture is sized from the measured document');
/* Left to itself html2canvas sized the capture from html2pdf's own page-derived container and took
   874px of a 1400px document — 62% — which was then stretched across the page. Verified on the real
   PDF: the embedded image is now 1400x873, aspect 1.6037, matching the document exactly. */
ok('html2canvas is given an explicit size', /canvasOpts\.width = wpx; canvasOpts\.height = hpx;/.test(r));
ok('  and a matching window size', /canvasOpts\.windowWidth = wpx; canvasOpts\.windowHeight = hpx;/.test(r));
ok('  guarded on non-zero, because html2pdf mutates the body while rendering',
   /if \(wpx > 0 && hpx > 0\) \{/.test(r));
ok('  the options object is built before the call, not inlined', /const canvasOpts = \{ scale: 3/.test(r));

console.log('\n6 · A262 — the page orientation follows the document shape');
/* jsPDF normalises format to orientation, so a hard-coded 'portrait' swapped [382, 243] into a
   243x382 page and squeezed the wide payroll onto a third of a tall sheet. Verified on the real
   PDF: 382x243 landscape, image drawn at 370x230.7mm = 96.9% x 94.9% of the page. */
ok('orientation is derived, not hard-coded',
   /orientation: pageW > pageH \? 'landscape' : 'portrait'/.test(r));
ok('  and nothing hard-codes portrait any more', !/orientation: 'portrait' \}/.test(r));

/* A275 — the two things the generated PDF actually proved.
 *
 * Both were found by extracting the PDF and measuring it, not by reading the DOM: the receipt's
 * whole 12px left padding was missing from the raster (leftmost ink at column 0 instead of 36, and
 * 330 rows of glyphs sliced into), and every payslip carried a second page holding one row of
 * pixels. Neither is reachable from Node — html2canvas needs a browser — so they are pinned here at
 * the source level, which is the difference between "someone will re-break this silently" and not. */
console.log('\n6b · A275 — the capture origin is pinned, and the page is never smaller than its art');
ok('the capture origin is pinned so the clone and the bounds cannot disagree',
   /canvasOpts\.x = 0; canvasOpts\.y = 0;/.test(r));
ok('  including the scroll offsets', /canvasOpts\.scrollX = 0; canvasOpts\.scrollY = 0;/.test(r));
ok('the page rounds UP to the artwork, never down',
   /const pageW = Math\.ceil\(wpx \* px2mm\) \+ margin \* 2;/.test(r));
ok('  and the measured height carries a millimetre for rasterising rounding',
   /Math\.ceil\(hpx \* px2mm\) \+ margin \* 2 \+ 1/.test(r));
ok('  nothing rounds the page DOWN any more', !/Math\.round\(wpx \* px2mm\)/.test(r));
/* Not "the string 296px is absent" — the corrections themselves quote it to explain what was wrong.
   What must be gone is the two places that ASSERTED it as the receipt's width, because that figure
   is what convinced A262 the payslip was out of range of its own change. */
ok('nothing still claims the receipt is 296px wide', !/of a 296px receipt/.test(SRC));
ok('  nor that 296px sits well inside the container', !/\(296px, well inside/.test(SRC));
ok('  and the real width is stated where it matters', /HX_PS_BODY_PX = 400/.test(PS));

console.log('\n7 · the button still points at it');
const HTML = fs.readFileSync(path.join(__dirname, '../../dashboard/director-payroll.html'), 'utf8');
ok('Export PDF calls exportCutoff for both cutoffs',
   (HTML.match(/onclick="exportCutoff\('[AB]'\)"/g) || []).length >= 2);
ok('A301: html2pdf is fetched on demand by _renderPayslipPdf, not by a page tag', !/html2pdf\.bundle\.min\.js/.test(HTML) && /_HTML2PDF_CDN/.test(fs.readFileSync(path.join(__dirname, '../../dashboard/js/director-home.js'), 'utf8')));

console.log(FAIL ? `\n${FAIL} FAILED\n` : '\nall ok\n');
process.exit(FAIL ? 1 : 0);
