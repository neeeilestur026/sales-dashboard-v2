/* dtr-sign.js — A437 · the signature window for daily time records.
 *
 * One window (the portal's own hx-ask dialog: a bottom sheet on a phone) with three views that follow each other:
 *   add      — a photo of the signature on white paper, or a picture; Flask cleans it (/payroll/signature-clean)
 *   preview  — how it will look on the record; "Use this signature" saves it to this login (/payroll/signature-save)
 *   sign     — what is being signed, the saved signature, one button
 *
 *   dtrSignOpen({ title, sum, statement, ok, act })  → what act() answered, or null when closed without signing.
 *                                                      act runs when the person presses ok; it does the signing.
 *                                                      use: 'notice' signs a salary notice (A440), whatever the DTR's switch says.
 *   dtrSignOpen({ manage: true })                    → only the picture: true when saved.
 *   dtrSignCheck()                                   → type a Ref, read whose signature it is.
 *   dtrSignAt(iso)                                   → '26 Jan, 2:14 PM' (Manila)
 *
 * The picture is kept in the page's memory only, never in the browser's storage. Who signs is the signed-in person:
 * the server takes their saved picture itself, so nothing here can sign for someone else.
 */
(function () {
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var open = null;
  function esc(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function still() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function hasCamera() { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } }
  function src(image) { return /^[A-Za-z0-9+\/]+=*$/.test(String(image || '')) ? 'data:image/png;base64,' + image : ''; }

  window.dtrSignAt = function (iso) {
    var d = new Date(String(iso || ''));
    if (isNaN(d.getTime())) return '';
    var m = new Date(d.getTime() + 8 * 3600000), h = m.getUTCHours();
    return m.getUTCDate() + ' ' + MON[m.getUTCMonth()] + ', ' + (h % 12 || 12) + ':' + ('0' + m.getUTCMinutes()).slice(-2) + ' ' + (h < 12 ? 'AM' : 'PM');
  };
  /** The signature on its line, as the PDF prints it: white paper in both themes, because the record is paper. */
  window.dtrSignStrip = function (image, name) {
    return '<div class="dsg-paper"><img src="' + src(image) + '" alt="Your signature"><span>' + esc(name || '') + '</span></div>';
  };

  /** The photo, turned upright and made smaller here, so a phone sends about 300 KB and not 6 MB. */
  function shrink(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var s = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(im.naturalWidth * s)); c.height = Math.max(1, Math.round(im.naturalHeight * s));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
          c.toBlob(function (b) { URL.revokeObjectURL(url); resolve(b || file); }, 'image/jpeg', 0.9);
        } catch (e) { URL.revokeObjectURL(url); resolve(file); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); resolve(file); };       // the server says it in plain words
      im.src = url;
    });
  }

  function dialog(label) {
    if (open) open(null);
    var d = document.createElement('dialog'), back = document.activeElement, done = false, settle;
    d.className = 'hx-ask dsg'; d.setAttribute('aria-labelledby', 'dsgT');
    d.innerHTML = '<div class="hx-ask-in dsg-in"></div>';
    document.body.appendChild(d);
    var p = new Promise(function (r) { settle = r; });
    var finish = function (val) {
      if (done) return; done = true; open = null;
      var bye = function () { try { d.close(); } catch (e) {} d.remove(); try { if (back && back.isConnected) back.focus({ preventScroll: true }); } catch (e) {} };
      if (still()) bye(); else { d.classList.add('hx-ask-out'); setTimeout(bye, 160); }
      settle(val);
    };
    open = finish;
    /* the file picker's own "cancel" bubbles up to here: only the dialog's closes the window */
    d.addEventListener('cancel', function (e) { if (e.target !== d) return; e.preventDefault(); if (!d.dsgBusy) finish(null); });
    d.addEventListener('click', function (e) { if (e.target === d && !d.dsgBusy) finish(null); });
    d.addEventListener('close', function () { if (!d.dsgBusy) finish(null); });     // a second Esc closes it whatever we say; while signing, wait for the answer
    d.showModal();
    return { el: d, body: d.firstChild, done: p, finish: finish, over: function () { return done; } };
  }
  function show(w, title, html, buttons, focus) {
    w.body.innerHTML = '<div class="dsg-view"><h2 id="dsgT" class="hx-ask-t">' + esc(title) + '</h2>' + html +
      '<p class="hx-ask-e" role="alert" hidden></p><div class="hx-ask-b">' + buttons + '</div></div>';
    var f = w.body.querySelector(focus || '.hx-ask-ok');
    if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  function fail(w, msg) { var e = w.body.querySelector('.hx-ask-e'); if (e) { e.textContent = msg; e.hidden = false; } }
  function busy(w, on, label) {
    w.el.dsgBusy = !!on;
    w.body.querySelectorAll('button').forEach(function (b) { b.disabled = !!on; });
    var ok = w.body.querySelector('.hx-ask-ok');
    if (ok && on && label) { ok.setAttribute('data-was', ok.textContent); ok.textContent = label; }
    if (ok && !on && ok.getAttribute('data-was')) ok.textContent = ok.getAttribute('data-was');
  }
  var NO = '<button type="button" class="hx-ask-no" data-s="no">Not now</button>';

  window.dtrSignOpen = function (o) {
    o = o || {};
    var s = typeof getSession === 'function' ? getSession() : null, me = (s && s.name) || '';
    var w = dialog(), saved = null, draft = null;

    function add(err) {
      var cam = hasCamera();
      show(w, saved ? 'Replace your signature' : 'Add your signature',
        '<ol class="dsg-how"><li>Sign on plain white paper with a dark pen.</li><li>Take a photo from straight above, close up, in good light.</li></ol>' +
        '<p class="dsg-small">You do this once. Only you can see the picture; others see it on the records you sign.</p>' +
        '<input type="file" accept="image/*" capture="environment" hidden data-f="cam"><input type="file" accept="image/*" hidden data-f="pick">',
        (saved ? '<button type="button" class="hx-ask-no" data-s="back">Back</button>' : NO) +
        (cam ? '<button type="button" class="hx-ask-no" data-s="pick">Choose a picture</button><button type="button" class="hx-ask-ok" data-s="cam">Take a photo</button>'
             : '<button type="button" class="hx-ask-ok" data-s="pick">Choose a picture</button>'));
      if (err) fail(w, err);
      w.body.querySelectorAll('input[type=file]').forEach(function (i) { i.addEventListener('change', function () { if (i.files && i.files[0]) take(i.files[0]); }); });
    }
    function take(file) {
      show(w, 'Cleaning your picture…', '<div class="dsg-paper dsg-wait" role="status"><span>Taking the paper away, keeping the ink</span></div>', '<button type="button" class="hx-ask-no" data-s="again" disabled>Choose another</button><button type="button" class="hx-ask-ok" disabled>Use this signature</button>');
      w.el.dsgBusy = true;
      shrink(file).then(apiCleanSignature).then(function (r) {
        w.el.dsgBusy = false;
        if (w.over()) return;
        if (!r || !r.success || !src(r.image)) throw new Error((r && r.message) || 'That picture could not be read. Try another photo.');
        draft = r.image; preview();
      }).catch(function (e) { w.el.dsgBusy = false; if (!w.over()) add(e.message); });
    }
    function preview() {
      show(w, 'This is how it will look', dtrSignStrip(draft, me) +
        '<p class="hx-ask-m">By using it, you agree that it counts as your handwritten signature on the daily time records and salary notices you sign.</p>',
        '<button type="button" class="hx-ask-no" data-s="again">Choose another</button><button type="button" class="hx-ask-ok" data-s="use">Use this signature</button>');
    }
    function use() {
      busy(w, true, 'Saving…');
      apiSaveMySignature(draft, o.use).then(function (r) {
        busy(w, false);
        if (w.over()) return;
        if (!r || !r.success) throw new Error((r && r.message) || 'Your signature could not be saved. Try again.');
        saved = draft;
        if (o.manage) { if (typeof hxToast === 'function') hxToast('Your signature is saved.'); w.finish(true); } else sign();
      }).catch(function (e) { busy(w, false); fail(w, e.message); });
    }
    function sign() {
      if (o.manage) {
        show(w, 'Your signature', dtrSignStrip(saved, me) + '<p class="dsg-small">Only you can see this picture. Others see it on the records you sign.</p>',
          '<button type="button" class="hx-ask-no" data-s="add">Replace picture</button><button type="button" class="hx-ask-ok" data-s="no">Done</button>');
        return;
      }
      show(w, o.title || 'Sign your daily time record', (o.sum ? '<p class="dsg-sum">' + esc(o.sum) + '</p>' : '') + dtrSignStrip(saved, me) +
        '<p class="hx-ask-m">' + esc(o.statement || 'I confirm this daily time record is true and correct.') + '</p>',
        '<button type="button" class="hx-ask-no dsg-rep" data-s="add">Replace picture</button>' + NO + '<button type="button" class="hx-ask-ok" data-s="sign">' + esc(o.ok || 'Sign and confirm') + '</button>');
    }
    function go() {
      busy(w, true, 'Signing…');
      Promise.resolve().then(o.act).then(function (r) {
        busy(w, false);
        if (!r || !r.success) { if (r && r.needSignature) { saved = null; add(r.message); return; } throw new Error((r && r.message) || 'It was not signed. Try again.'); }
        r.image = saved; w.finish(r);
      }).catch(function (e) { busy(w, false); if (w.el.open) fail(w, e.message); else { w.finish(null); if (typeof hxToast === 'function') hxToast(e.message, { tone: 'error' }); } });
    }

    w.body.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-s]');
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-s');
      if (a === 'no') w.finish(null);
      else if (a === 'cam' || a === 'pick') { var i = w.body.querySelector('[data-f="' + a + '"]'); i.value = ''; i.click(); }
      else if (a === 'again' || a === 'add') add();
      else if (a === 'back') sign();
      else if (a === 'use') use();
      else if (a === 'sign') go();
    });
    show(w, o.manage ? 'Your signature' : (o.title || 'Sign your daily time record'), '<div class="dsg-paper dsg-wait" role="status"><span>Getting your signature…</span></div>', NO, '.hx-ask-no');
    apiGetMySignature(o.use).then(function (r) {
      if (w.over()) return;
      if (!r || !r.success) throw new Error((r && r.message) || 'Your signature could not be read. Close this and try again.');
      if (r.has && src(r.image)) { saved = r.image; sign(); } else add();
    }).catch(function (e) { if (!w.over()) fail(w, e.message); });
    return w.done;
  };

  /* ── what does this Ref stand for? (HR, admin, management, the director) ─────────────────────────── */
  var SAYS = {
    valid: ['Valid', 'The record is unchanged since it was signed.'],
    changed: ['Not valid any more', 'The record was changed after this signature.'],
    withdrawn: ['Undone', 'The signer took this signature back.'],
    replaced: ['Replaced', 'The record was signed again later. That signature has another Ref.'],
    broken: ['Do not trust it', 'This signature was altered outside the portal.']
  };
  window.dtrSignCheck = function () {
    var w = dialog();
    show(w, 'Check a signature', '<label class="dsg-small" for="dsgRef">The Ref printed under the signature on the PDF</label>' +
      '<input id="dsgRef" class="hx-ask-f dsg-ref" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="K7AB-C2D3">' +
      '<div class="dsg-found" aria-live="polite"></div>',
      '<button type="button" class="hx-ask-no" data-s="no">Close</button><button type="button" class="hx-ask-ok" data-s="check">Check</button>', '#dsgRef');
    var out = w.body.querySelector('.dsg-found'), inp = w.body.querySelector('#dsgRef');
    var run = function () {
      w.body.querySelector('.hx-ask-e').hidden = true;
      if (inp.value.replace(/[^A-Za-z0-9]/g, '').length !== 8) { fail(w, 'A Ref has 8 letters and numbers, like K7AB-C2D3.'); inp.focus(); return; }
      busy(w, true, 'Checking…');
      apiVerifyDtrSign(inp.value).then(function (r) {
        busy(w, false);
        if (!r || !r.success) throw new Error((r && r.message) || 'Could not check it. Try again.');
        if (!r.found) { out.innerHTML = '<p class="dsg-res"><b>Not found</b>No signature has this Ref. Check the letters again.</p>'; return; }
        var say = SAYS[r.state] || SAYS.broken, who = String(r.employee || '').split(',');
        out.innerHTML = '<p class="dsg-res' + (r.state === 'valid' ? ' ok' : r.state === 'broken' || r.state === 'changed' ? ' bad' : '') + '"><b>' + esc(say[0]) + '</b>' + esc(say[1]) + '</p>' +
          '<dl class="dsg-dl"><dt>Signed by</dt><dd>' + esc(r.by) + '</dd><dt>As</dt><dd>' + ({ prepared: 'Prepared by', issued: 'Issued for the company', received: 'Acknowledged by the employee' }[r.role] || 'Employee') + '</dd><dt>When</dt><dd>' + esc(dtrSignAt(r.at)) + '</dd>' +
          '<dt>Record</dt><dd>' + (r.notice ? 'Salary notice ' + esc(r.dtrNo) + ', ' : '') + esc(dtrPersonName(who[0], (who[1] || '').trim())) + ', ' + esc(dtrLabels(r.period).short) + '</dd></dl>';
      }).catch(function (e) { busy(w, false); fail(w, e.message); });
    };
    w.body.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-s]');
      if (!b || b.disabled) return;
      if (b.getAttribute('data-s') === 'no') w.finish(null); else run();
    });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    return w.done;
  };
})();
