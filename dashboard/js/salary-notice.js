/* salary-notice.js — A440 · the Salary Adjustment Notice: one window for the director, HR and the employee.
 *
 *   snOpenNew(change)     the director, after a salary change: the letter fills itself, he checks it and sends it
 *                         change = { employee, key, cutoff, prevAmount, prevUnit, newAmount, newUnit }
 *   snOpen(notice)        any notice, for whoever may read it; the buttons are the steps this person can take
 *   snLoad(fresh)         getSalaryNotices once per page (the director and HR), shared by everything on it
 *   snListHtml(list, o)   the rows of a list; snWireList(host, find) opens them
 *   snPaper(notice)       the letter itself, in HTML: the design of the PDF, which reflows on a phone
 *
 * Nothing about a salary is kept in the browser. Every step is checked again by Code.gs from the session. The PDF is
 * drawn by Flask (pdf_generators/salary_notice_pdf.py); tests/flow/salary_notice_pdf.py keeps the two texts equal.
 */
(function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var TYPES = [['merit', 'Merit Increase'], ['market', 'Market Adjustment'], ['promotion', 'Promotion-Related Increase'], ['other', 'Other']];
  var TITLES = ['Mr.', 'Ms.', 'Mrs.', 'Mx.'];
  var cache = null;

  function esc(s) { return typeof hxEsc === 'function' ? hxEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function still() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function toast(m, tone) { if (typeof hxToast === 'function') hxToast(m, { tone: tone || 'ok' }); }
  function role() { var s = typeof getSession === 'function' ? getSession() : null; return (s && s.role) || ''; }

  /* ── words ─────────────────────────────────────────────────────────────────────────────────────── */
  function name(employee) { var p = String(employee || '').split(','); return dtrPersonName(p[0], (p[1] || '').trim()); }
  function firstName(employee) { return name(employee).split(' ')[0]; }
  function money(amount, unit) {
    var v = (Number(amount) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return v + (unit === 'cutoff' ? ' per cutoff' : ' per day');
  }
  /** '2027-01-A' → 'December 26, 2026 – January 10, 2027 cutoff' */
  function cutoffText(period) {
    var r = dtrPeriodRange(period); if (!r) return '';
    var a = dtrParts(r.from), b = dtrParts(r.to), A = MONTHS[a.m - 1], B = MONTHS[b.m - 1];
    return A + ' ' + a.d + (a.y !== b.y ? ', ' + a.y : '') + ' – ' + (A === B ? '' : B + ' ') + b.d + ', ' + b.y + ' cutoff';
  }
  /** 'Dec 26 – Jan 10' */
  function cutoffShort(period) { return dtrPeriodRange(period) ? dtrLabels(period).short.replace(/, \d{4}$/, '') : ''; }
  function longDate(ymd) { var p = dtrParts(ymd); return p.y ? MONTHS[p.m - 1] + ' ' + p.d + ', ' + p.y : ''; }
  /** 'Dec 28, 2026, 9:14 AM', Manila time. */
  function stamp(iso) {
    var t = new Date(iso).getTime(); if (isNaN(t)) return '';
    var d = new Date(t + 8 * 3600000), h = d.getUTCHours();
    return MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() + ', ' + (h % 12 || 12) + ':' + ('0' + d.getUTCMinutes()).slice(-2) + (h < 12 ? ' AM' : ' PM');
  }
  /* The signing window (js/dtr-sign.js) comes with the first notice that can be signed, not with the page. */
  var signer = null;
  function needSigner() {
    if (typeof dtrSignOpen === 'function') return Promise.resolve();
    return signer || (signer = Promise.all([['link', 'href', 'css/dtr-sign.css'], ['script', 'src', 'js/dtr-sign.js']].map(function (x) {
      return new Promise(function (ok, no) {
        var e = document.createElement(x[0]); if (x[0] === 'link') e.rel = 'stylesheet';
        e.onload = ok; e.onerror = function () { signer = null; no(new Error('The signing window did not open. Check the connection and try again.')); }; e[x[1]] = x[2]; document.head.appendChild(e);
      });
    })));
  }
  function signWith(o) { return needSigner().then(function () { return dtrSignOpen(o); }).catch(function (e) { toast(e.message, 'error'); return false; }); }
  window.snCutoffText = cutoffText; window.snCutoffShort = cutoffShort; window.snMoney = money;

  /* ── the letter ────────────────────────────────────────────────────────────────────────────────── */
  function signedLine(s) {
    if (!s) return '';
    return s.state === 'valid' ? '<em>Signed electronically ' + esc(stamp(s.at)) + '<br>Ref ' + esc(s.ref) + '</em>' : '<em>' + (s.state === 'broken' ? 'The signature could not be verified' : 'Changed after signing') + '</em>';
  }
  function ink(s, image) {
    if (image && /^[A-Za-z0-9+\/]+=*$/.test(image)) return '<img class="snp-ink" src="data:image/png;base64,' + image + '" alt="Signature">';
    return s && s.state === 'valid' ? '<span class="snp-sgd">Signed</span>' : '';
  }
  window.snPaper = function (n, images) {
    var full = name(n.employee), last = dtrPersonName(String(n.employee || '').split(',')[0], ''), sig = n.sig || {}, im = images || {};
    var eff = cutoffText(n.cutoff), byDir = n.signerRole === 'director', done = sig.received && sig.received.state === 'valid';
    var gap = function (w) { return '<i class="snp-gap" style="width:' + w + 'em"></i>'; };
    var f = function (key, html, tag) { return '<' + (tag || 'span') + ' data-f="' + key + '">' + html + '</' + (tag || 'span') + '>'; };
    return '<div class="snp-fit"><article class="snp" aria-label="Salary Adjustment Notice for ' + esc(full) + '">' +
      '<header class="snp-top"><img src="/static/images/logo-letterhead.png" alt="Hi-Escorp" width="226" height="49"><address><b>H.O. Estur Corporation</b><br>Blk 90 Lot 2 &amp; 4 Ph 1 University Heights<br>Brgy Kaypian, San Jose del Monte, Bulacan<br>www.hiescorp.com</address></header>' +
      '<div class="snp-title"><h3>Salary Adjustment Notice</h3><p><small>Date</small><b>' + esc(longDate(n.letterDate)) + '</b></p></div>' +
      '<div class="snp-who"><p><small>Employee name</small><b>' + esc(full) + '</b></p><p><small>Position</small>' + f('position', esc(n.position) || gap(9), 'b') + '</p><p><small>Department</small>' + f('department', esc(n.department) || gap(6), 'b') + '</p></div>' +
      '<p>Dear ' + f('title', n.title ? esc(n.title + ' ' + last) : gap(2.4) + ' ' + esc(last)) + ',</p>' +
      '<p>This is to formally inform you that effective with the ' + f('cutoff', eff ? esc(eff) : gap(8)) + ', your salary will be adjusted as follows:</p>' +
      '<dl class="snp-tab"><div><dt>Previous salary</dt><dd>' + esc(money(n.prevAmount, n.prevUnit)) + '</dd></div>' +
      '<div class="snp-big"><dt>New salary</dt><dd>' + esc(money(n.newAmount, n.newUnit)) + '</dd></div>' +
      '<div><dt>Effective</dt><dd>' + f('cutoff2', eff ? esc(eff) : gap(12)) + '</dd></div>' +
      '<div class="snp-type"><dt>Type of adjustment</dt><dd>' + TYPES.map(function (t) {
        var on = n.type === t[0];
        return '<span class="snp-tick' + (on ? ' on' : '') + '"><svg viewBox="0 0 14 14" aria-hidden="true"><rect x="1.4" y="2.4" width="10.5" height="10.5" rx="1.1"/>' + (on ? '<path d="M3.5 8.1 6.7 11.3 13.1 2.8" pathLength="1"/>' : '') + '</svg><span>' + t[1] +
          (t[0] === 'other' ? ': ' + f('other', on && n.typeOther ? esc(n.typeOther) : gap(5)) : '') + (on ? '<span class="snp-sr"> (chosen)</span>' : '') + '</span></span>';
      }).join('') + '</dd></div></dl>' +
      '<p>This adjustment is based on performance evaluation, company policy, and/or business considerations. All other terms and conditions of your employment remain unchanged.</p>' +
      '<p>We appreciate your continued contribution to the company and encourage you to maintain a high level of performance.</p>' +
      '<p class="snp-sin">Sincerely,</p>' +
      '<div class="snp-sig"><div class="snp-line">' + ink(sig.issued, im.issued) + '</div><p><b>' + (n.signerName ? esc(n.signerName) : '<span class="snp-wait">' + (byDir ? 'The director signs here' : 'HR signs here') + '</span>') + '</b><br><small>' + (byDir ? 'Director' : 'HR Department') + ', Hi-Escorp</small></p>' + signedLine(sig.issued) + '</div>' +
      '<div class="snp-ack"><h4>Acknowledgment</h4><p>I acknowledge receipt of this Salary Adjustment Notice.</p>' + signedLine(sig.received) +
      '<div class="snp-three"><p><span class="snp-line">' + ink(sig.received, im.received) + '</span><small>Employee signature</small></p><p><span class="snp-line"><b>' + (done ? esc(full) : '') + '</b></span><small>Printed name</small></p><p><span class="snp-line"><b>' + (done ? esc(ackDay(sig.received.at)) : '') + '</b></span><small>Date</small></p></div></div>' +
      '</article></div>';
  };
  function ackDay(iso) { var t = new Date(iso).getTime(); return isNaN(t) ? '' : longDate(new Date(t + 8 * 3600000).toISOString().slice(0, 10)); }

  /* ── where it is ───────────────────────────────────────────────────────────────────────────────── */
  /** [words, tone] for a list; who = the reader's role ('' = its employee). */
  function where(n, who) {
    var f = firstName(n.employee);
    if (n.status === 'Draft') return ['Draft, not sent', 'dim'];
    if (n.status === 'With HR') return who === 'hr' ? ['Waiting for your signature', 'now'] : ['With HR to sign', 'on'];
    if (n.status === 'Returned to director') return who === 'hr' ? ['Returned to the director', 'on'] : ['HR returned it', 'now'];
    if (n.status === 'With employee') return !who ? ['Waiting for your signature', 'now'] : n.hasLogin ? ['With ' + f + ' to acknowledge', 'on'] : ['Print it for ' + f + ' to sign', canSign(n, who) ? 'now' : 'on'];
    if (n.status === 'Question') return !who ? ['Your question is with ' + (n.signerRole === 'director' ? 'the director' : 'HR'), 'on'] : [f + ' asked a question', canSign(n, who) ? 'now' : 'on'];
    if (n.status === 'Acknowledged') return [(n.how === 'paper' ? 'Signed on paper ' : 'Acknowledged ') + stamp(n.answeredAt).split(',')[0], 'ok'];
    return [n.status, 'dim'];
  }
  function canSign(n, who) { return who === (n.signerRole === 'director' ? 'director' : 'hr'); }
  window.snWaits = function (n, who) { return where(n, who)[1] === 'now' || (who === 'director' && n.status === 'Draft'); };

  window.snLoad = function (fresh) {
    if (fresh || !cache) cache = apiGetSalaryNotices().then(function (r) { if (!r || !r.success) { cache = null; } return r; }, function (e) { cache = null; throw e; });
    return cache;
  };
  function changed(n) { cache = null; try { document.dispatchEvent(new CustomEvent('hx:salary-notice', { detail: n || null })); } catch (e) {} }

  window.snListHtml = function (list, o) {
    var who = (o && o.who !== undefined) ? o.who : role();
    if (!list.length) return '<p class="snl-none">' + esc((o && o.empty) || 'No salary notices yet.') + '</p>';
    return '<ul class="snl">' + list.map(function (n) {
      var w = where(n, who);
      return '<li><button type="button" class="snl-row" data-sn="' + esc(n.no) + '"><span class="snl-who"><b>' + esc(who ? name(n.employee) : 'Salary Adjustment Notice') + '</b><small>' + esc(money(n.prevAmount, n.prevUnit).replace(n.prevUnit === n.newUnit ? / per \w+$/ : /$^/, '')) + ' → ' + esc(money(n.newAmount, n.newUnit)) +
        '</small></span><span class="snl-cut">' + esc(cutoffShort(n.cutoff)) + '</span><span class="snl-st ' + w[1] + '">' + esc(w[0]) + '</span><svg class="snl-go" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></li>';
    }).join('') + '</ul>';
  };
  window.snWireList = function (host, find) {
    if (!host || host.snWired) return; host.snWired = true;
    host.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-sn]'); if (!b) return;
      var n = find(b.getAttribute('data-sn')); if (n) snOpen(n);
    });
  };

  /* ── the window ────────────────────────────────────────────────────────────────────────────────── */
  function windowOf(label) {
    var d = document.createElement('dialog'), back = document.activeElement, shut = false;
    d.className = 'hx-ask snx'; d.tabIndex = -1; d.setAttribute('aria-label', label);
    document.body.appendChild(d);
    var w = { el: d, busy: false, onClose: null };
    w.close = function () {
      if (shut || w.busy) return; shut = true;
      var bye = function () { try { d.close(); } catch (e) {} d.remove(); try { if (back && back.isConnected) back.focus({ preventScroll: true }); } catch (e) {} };
      if (still()) bye(); else { d.classList.add('hx-ask-out'); setTimeout(bye, 160); }
      if (w.onClose) w.onClose();
    };
    d.addEventListener('cancel', function (e) { if (e.target !== d) return; e.preventDefault(); w.close(); });
    d.addEventListener('click', function (e) { if (e.target === d) w.close(); });
    d.addEventListener('close', function (e) { if (e.target === d) w.close(); });
    return w;
  }
  function btn(act, label, cls) { return '<button type="button" class="' + (cls || 'hx-ask-no') + '" data-a="' + act + '">' + esc(label) + '</button>'; }
  function hold(w, on, act, label) {
    w.busy = !!on;
    w.el.querySelectorAll('button, input, select, textarea').forEach(function (b) { b.disabled = !!on; });
    var b = w.el.querySelector('[data-a="' + act + '"]');
    if (!b) return;
    if (on) { b.setAttribute('data-was', b.textContent); if (label) b.textContent = label; } else if (b.getAttribute('data-was')) b.textContent = b.getAttribute('data-was');
  }
  function say(w, msg) { var e = w.el.querySelector('.hx-ask-e'); if (e) { e.textContent = msg || ''; e.hidden = !msg; } }
  function head(n, extra) {
    return '<header class="snx-head"><div><h2 class="hx-ask-t">' + esc(extra || 'Salary Adjustment Notice') + '</h2><p>' + esc(name(n.employee)) + '</p></div>' +
      '<button type="button" class="snx-x" data-a="close" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>';
  }

  /* The director fills it. The letter beside the form is the form: each choice lands on the paper as it is made. */
  window.snOpenNew = function (change) {
    var draft = Object.assign({ no: '', title: '', position: '', department: '', type: '', typeOther: '', signerRole: 'hr', signerName: '', hasLogin: true, status: 'Draft', letterDate: '' }, change);
    return snLoad().then(function (r) {
      if (!r || !r.success) throw new Error((r && r.message) || 'The salary notices could not be read.');
      var p = (r.people || {})[draft.employee] || {};
      draft.title = p.title || ''; draft.position = p.position || ''; draft.department = p.department || ''; draft.hasLogin = p.hasLogin !== false;
      draft.signerRole = p.signer || 'hr'; draft.letterDate = r.today; draft.others = (r.data || []).filter(function (x) { return x.employee === draft.employee && ['Acknowledged', 'Cancelled'].indexOf(x.status) < 0; });
      fill(draft, r);
    }).catch(function (e) { toast(e.message, 'error'); });
  };
  function fill(n, r) {
    var w = windowOf('Salary Adjustment Notice'), saved = !!n.no, byDir = n.signerRole === 'director', who = firstName(n.employee), own = getSession() || {};
    if (byDir) n.signerName = own.name || '';
    var cuts = [[r.thisCutoff, 'This cutoff'], [r.nextCutoff, 'Next cutoff']];
    if (n.cutoff && n.cutoff !== r.thisCutoff && n.cutoff !== r.nextCutoff) cuts.unshift([n.cutoff, n.cutoff < r.thisCutoff ? 'As recorded' : 'Later cutoff']);
    var seg = function (key, opts, val) {
      return '<div class="snx-seg" role="radiogroup" aria-label="' + key[1] + '">' + opts.map(function (o) {
        return '<label><input type="radio" name="sn-' + key[0] + '" value="' + esc(o[0]) + '"' + (o[0] === val ? ' checked' : '') + '><span>' + esc(o[1]) + (o[2] ? '<small>' + esc(o[2]) + '</small>' : '') + '</span></label>';
      }).join('') + '</div>';
    };
    w.el.innerHTML = '<div class="snx-in snx-two">' + head(n) +
      '<form class="snx-form" novalidate>' +
      (n.status === 'Returned to director' && n.note ? '<p class="snx-note"><b>HR returned it</b>' + esc(n.note) + '</p>' : '') +
      (n.others && n.others.length && !saved ? '<p class="snx-note"><b>' + esc(who) + ' already has an unfinished notice</b>Sending this one replaces it.</p>' : '') +
      '<fieldset><legend>Greeting</legend>' + seg(['title', 'Greeting'], TITLES.map(function (t) { return [t, t]; }), n.title) + '</fieldset>' +
      '<label class="snx-f">Position<input type="text" class="hx-ask-f" data-k="position" maxlength="80" autocomplete="off" value="' + esc(n.position) + '"></label>' +
      '<label class="snx-f">Department<input type="text" class="hx-ask-f" data-k="department" maxlength="60" autocomplete="off" value="' + esc(n.department) + '"></label>' +
      '<fieldset><legend>The new salary starts with</legend>' + seg(['cutoff', 'The new salary starts with'], cuts.map(function (c) { return [c[0], c[1], cutoffShort(c[0])]; }), n.cutoff) + '</fieldset>' +
      '<fieldset class="snx-types"><legend>Type of adjustment</legend>' + TYPES.map(function (t) { return '<label><input type="radio" name="sn-type" value="' + t[0] + '"' + (n.type === t[0] ? ' checked' : '') + '><span>' + t[1] + '</span></label>'; }).join('') +
      '<input type="text" class="hx-ask-f" data-k="typeOther" maxlength="24" autocomplete="off" aria-label="What the other type is" placeholder="e.g. Regularization" value="' + esc(n.typeOther) + '"' + (n.type === 'other' ? '' : ' hidden') + '></fieldset>' +
      '<p class="snx-next">' + (byDir ? esc(who) + ' is in HR, so you sign this one. It then goes to ' + esc(who) + ' to acknowledge.' : n.hasLogin ? 'HR signs it and forwards it to ' + esc(who) + ', who signs to acknowledge.' : 'HR signs it and prints it. ' + esc(who) + ' has no login, so they sign the paper.') + '</p></form>' +
      '<div class="snx-paper">' + snPaper(n) + '</div>' +
      '<footer class="snx-foot"><p class="hx-ask-e" role="alert" hidden></p><div class="hx-ask-b">' + btn('draft', 'Keep as draft') + btn('pdf', 'View PDF') + btn('send', byDir ? 'Sign and send' : 'Send to HR', 'hx-ask-ok') + '</div></footer></div>';
    w.el.showModal(); if (byDir) needSigner().catch(function () {});
    var pane = w.el.querySelector('.snx-paper'), form = w.el.querySelector('form'), dirty = !saved;
    w.el.focus({ preventScroll: true });                               // no control starts out looking chosen
    var redraw = function () {
      var was = {}; pane.querySelectorAll('[data-f]').forEach(function (x) { was[x.getAttribute('data-f')] = x.textContent; });
      var at = pane.scrollTop; pane.innerHTML = snPaper(n); pane.scrollTop = at;
      pane.querySelectorAll('[data-f]').forEach(function (x) { if (was[x.getAttribute('data-f')] !== x.textContent) x.classList.add('snp-new'); });
      dirty = true; say(w, '');
    };
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    form.addEventListener('input', function (e) {
      var t = e.target, k = t.getAttribute('data-k') || String(t.name || '').replace('sn-', '');
      if (!k) return;
      n[k] = t.value;
      if (k === 'type') { var o = form.querySelector('[data-k="typeOther"]'); o.hidden = t.value !== 'other'; if (!o.hidden) o.focus(); }
      redraw();
    });
    var lacks = function () {
      return !n.title ? 'Choose Mr. or Ms. for the greeting.' : !String(n.position).trim() ? 'Type the position.' : !String(n.department).trim() ? 'Type the department.' : !n.cutoff ? 'Choose the cutoff the new salary starts with.' :
        !n.type ? 'Choose the type of adjustment.' : n.type === 'other' && !String(n.typeOther).trim() ? 'Say what the other type is.' : '';
    };
    var save = function () {
      if (!dirty && n.no) return Promise.resolve(n.no);
      return apiSaveSalaryNotice(n).then(function (x) {
        if (!x || !x.success) throw new Error((x && x.message) || 'It could not be saved. Try again.');
        n.no = x.no; dirty = false; changed(x.notice); return x.no;
      });
    };
    w.el.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-a]'); if (!b || b.disabled) return;
      var a = b.getAttribute('data-a'), miss;
      if (a === 'close') { w.close(); return; }
      if (a === 'draft') {
        if (!n.cutoff) { say(w, 'Choose the cutoff the new salary starts with.'); return; }
        hold(w, true, 'draft', 'Saving…');
        save().then(function () { hold(w, false, 'draft'); w.close(); toast('Kept as a draft. It is under Salary notices.'); }).catch(function (e) { hold(w, false, 'draft'); say(w, e.message); });
        return;
      }
      if ((miss = lacks())) { say(w, miss); var at = form.querySelector(!n.title ? '[name="sn-title"]' : !String(n.position).trim() ? '[data-k="position"]' : !String(n.department).trim() ? '[data-k="department"]' : !n.cutoff ? '[name="sn-cutoff"]' : n.type === 'other' ? '[data-k="typeOther"]' : '[name="sn-type"]'); if (at) at.focus(); return; }
      if (a === 'pdf') {
        hold(w, true, 'pdf', 'Opening…');
        apiOpenSalaryNoticePdf(save()).then(function (x) { hold(w, false, 'pdf'); if (!x.success) say(w, x.message); });
        return;
      }
      var send = function () { return save().then(function (no) { return apiMoveSalaryNotice(no, 'send'); }); };
      if (byDir) {
        signWith({ use: 'notice', title: 'Sign the notice for ' + who, sum: money(n.prevAmount, n.prevUnit) + ' → ' + money(n.newAmount, n.newUnit), statement: 'I issue this Salary Adjustment Notice for the company.', ok: 'Sign and send', act: send })
          .then(function (x) { if (x) sent(w, x); });
        return;
      }
      hold(w, true, 'send', 'Sending…');
      send().then(function (x) { hold(w, false, 'send'); if (!x || !x.success) throw new Error((x && x.message) || 'It was not sent. Try again.'); sent(w, x); })
        .catch(function (e) { hold(w, false, 'send'); say(w, e.message); });
    });
  }
  /** After a step: the window steps back, and the way out of a slip stays in reach. */
  function sent(w, x) {
    changed(x.notice); w.close();
    var back = x.status === 'With HR' ? 'recall' : x.undoMs > 0 ? 'undo' : '';
    if (back && typeof hxSnackbar === 'function') hxSnackbar(x.message, { action: 'Undo', duration: 8000, onAction: function () {
      apiMoveSalaryNotice(x.notice.no, back).then(function (y) { if (!y || !y.success) throw new Error((y && y.message) || 'It could not be undone.'); toast(y.message); changed(y.notice); }).catch(function (e) { toast(e.message, 'error'); });
    } }); else toast(x.message);
  }

  /* Reading it: HR, the employee, the director. */
  window.snOpen = function (n) {
    var who = n.mine ? '' : role();
    if (who === 'director' && (n.status === 'Draft' || n.status === 'Returned to director')) {
      return snLoad().then(function (r) { if (!r || !r.success) throw new Error((r && r.message) || 'Try again.'); fill(Object.assign({}, n), r); }).catch(function (e) { toast(e.message, 'error'); });
    }
    var w = windowOf('Salary Adjustment Notice'), images = {};
    var draw = function (extra) {
      var f = firstName(n.employee), st = n.status, sign = canSign(n, who), b = [], ok = '', form = '', wh = where(n, who);
      if (n.question) form += '<p class="snx-note"><b>' + (who ? esc(f) + ' asked' : 'You asked') + '</b>' + esc(n.question) + (n.reply ? '<b class="snx-re">' + (who ? 'Answer' : (n.signerRole === 'director' ? 'The director answered' : 'HR answered')) + '</b>' + esc(n.reply) : '') + '</p>';
      if (who && n.note) form += '<p class="snx-note"><b>Note</b>' + esc(n.note) + '</p>';
      if (st === 'With HR' && who === 'hr') { b.push(btn('return', 'Return to director')); ok = btn('sign', 'Sign and forward', 'hx-ask-ok'); }
      if (st === 'Question' && sign) { if (who === 'hr') b.push(btn('return', 'Return to director')); ok = btn('reply', 'Answer ' + f, 'hx-ask-ok'); }
      if (st === 'With employee' && !who) { b.push(btn('ask', 'Ask a question')); ok = btn('acknowledge', 'Sign to acknowledge', 'hx-ask-ok'); extra = extra || '<p class="snx-next">After you sign, HR keeps this notice and it leaves your portal. Ask HR if you need a copy.</p>'; }
      if (st === 'With employee' && sign && (!n.hasLogin || !n.undoMs)) b.push(btn('paper', 'Signed on paper'));
      if (st === 'With HR' && who === 'director') b.push(btn('recall', 'Take it back'));
      if (who === 'director' && ['With HR', 'With employee', 'Question'].indexOf(st) >= 0) b.unshift(btn('cancel', 'Cancel notice', 'hx-ask-no snx-quiet'));
      if (n.undoMs > 0) b.push(btn('undo', 'Undo'));
      if (st !== 'Cancelled') b.push(btn('pdf', 'View PDF', ok ? 'hx-ask-no' : 'hx-ask-ok'));
      w.el.innerHTML = '<div class="snx-in">' + head(n) + '<div class="snx-paper">' + '<p class="snx-st"><span class="snl-st ' + wh[1] + '">' + esc(wh[0]) + '</span></p>' + form + snPaper(n, images) + '</div>' +
        '<footer class="snx-foot">' + (extra || '') + '<p class="hx-ask-e" role="alert" hidden></p><div class="hx-ask-b">' + b.join('') + ok + '</div></footer></div>';
    };
    var asks = {
      'return': ['What should the director change?', 'Return it', 'e.g. The position is Senior Associate'],
      reply: ['Your answer', 'Send answer', ''],
      ask: ['Your question', 'Send question', 'e.g. Does this start this month?']
    };
    var write = function (act) {                                     // the note opens in the footer; the letter stays in view
      var a = asks[act];
      draw('<label class="snx-f">' + esc(a[0]) + '<textarea class="hx-ask-f" rows="2" maxlength="500" placeholder="' + esc(a[2]) + '"></textarea></label>');
      w.el.querySelector('.snx-foot .hx-ask-b').innerHTML = btn('back', 'Back') + btn('write', a[1], 'hx-ask-ok');
      w.act = act; w.el.querySelector('textarea').focus();
    };
    var step = function (act, note, label) {
      var b = act === w.act ? 'write' : act;
      hold(w, true, b, label || 'One moment…');
      return apiMoveSalaryNotice(n.no, act, note).then(function (x) {
        hold(w, false, b);
        if (!x || !x.success) throw new Error((x && x.message) || 'That did not work. Try again.');
        return x;
      }, function (e) { hold(w, false, b); throw e; });
    };
    var stay = function (x) { n = Object.assign({}, n, x.notice); w.act = ''; draw(); changed(n); toast(x.message); };
    draw(); w.el.showModal(); if (w.el.querySelector('[data-a="sign"], [data-a="acknowledge"]')) needSigner().catch(function () {});
    var go = w.el.querySelector('.hx-ask-ok'); if (go) go.focus({ preventScroll: true });
    w.el.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-a]'); if (!b || b.disabled) return;
      var a = b.getAttribute('data-a'), bad = function (e) { say(w, e.message); };
      if (a === 'close') w.close();
      else if (a === 'back') { w.act = ''; draw(); }
      else if (asks[a]) write(a);
      else if (a === 'write') { var t = w.el.querySelector('textarea').value.trim(); if (!t) { say(w, 'Type it first.'); w.el.querySelector('textarea').focus(); return; } step(w.act, t, 'Sending…').then(stay).catch(bad); }
      else if (a === 'pdf') { apiOpenSalaryNoticePdf(n.no).then(function (x) { if (!x.success) say(w, x.message); }); }
      else if (a === 'cancel') hxConfirm('Cancel this notice?\n\nThe salary itself stays as it is. The notice is kept in the list as cancelled.', { ok: 'Cancel notice', danger: true }).then(function (y) { if (y) step('cancel').then(function (x) { changed(x.notice); w.close(); toast(x.message); }).catch(bad); });
      else if (a === 'recall') step('recall').then(function (x) { changed(x.notice); w.close(); toast(x.message); }).catch(bad);
      else if (a === 'paper') hxConfirm('Did ' + firstName(n.employee) + ' sign the printed notice?\n\nKeep the paper copy. The portal records it as acknowledged today.', { ok: 'Yes, signed on paper' }).then(function (y) { if (y) step('paper').then(stay).catch(bad); });
      else if (a === 'undo') step('undo').then(function (x) { images = {}; stay(x); }).catch(bad);
      else if (a === 'sign' || a === 'acknowledge') {
        var mine = a === 'acknowledge';
        signWith({ use: 'notice', title: mine ? 'Acknowledge your salary notice' : 'Sign ' + firstName(n.employee) + '\u2019s salary notice', sum: money(n.prevAmount, n.prevUnit) + ' → ' + money(n.newAmount, n.newUnit) + ' · ' + cutoffShort(n.cutoff),
          statement: mine ? 'I acknowledge receipt of this Salary Adjustment Notice.' : 'I issue this Salary Adjustment Notice for the HR Department.', ok: mine ? 'Sign' : 'Sign and forward', act: function () { return apiMoveSalaryNotice(n.no, a); } })
          .then(function (x) {
            if (!x) return;
            images[mine ? 'received' : 'issued'] = x.image || '';
            stay(x);
            var pane = w.el.querySelector('.snx-paper'), at = w.el.querySelector(mine ? '.snp-three' : '.snp-sig');     // the letter scrolls, never the window
            if (pane && at && pane.scrollTo) pane.scrollTo({ top: pane.scrollTop + at.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3, behavior: still() ? 'auto' : 'smooth' });
          });
      }
    });
  };
})();
