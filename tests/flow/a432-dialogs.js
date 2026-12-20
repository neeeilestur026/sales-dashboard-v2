/* A432 (20 Dec 2026, review 4.3) — "portal dialogs, never browser pop-ups". Every question a page asks goes through
   hxConfirm / hxPrompt (js/hx-feedback.js, loaded by theme.js on every page): a card on a computer, a bottom sheet on
   a phone, named buttons. The browser's own confirm()/prompt() is left only as the fallback inside hx-feedback.js,
   flowConfirm/flowPrompt (flow-api.js) and flow-reason.js, for a browser without <dialog>. alert() is not a pop-up any
   more: hx-feedback.js turns it into the portal's toast (A375), so it is allowed. */
const fs = require('fs'), path = require('path');
const D = path.join(__dirname, '..', '..', 'dashboard');
let N = 0, FAIL = 0;
const ok = (name, cond, extra) => { N++; if (!cond) FAIL++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + JSON.stringify(extra))); };
const FALLBACK = new Set(['hx-feedback.js', 'flow-api.js', 'flow-reason.js', 'report.js']);   // report.js: no page loads it since A407 (report.html moved)
function strip(src) {   // comments and string contents out, so prose that says "prompt()" does not count
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1').replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
}
const left = [];
for (const f of fs.readdirSync(path.join(D, 'js')).filter(x => x.endsWith('.js'))) {
  if (FALLBACK.has(f)) continue;
  const s = strip(fs.readFileSync(path.join(D, 'js', f), 'utf8'));
  const re = /(^|[^A-Za-z0-9_$.])(window\.)?(confirm|prompt)\(/g; let m;
  while ((m = re.exec(s))) left.push(f + ':' + s.slice(0, m.index).split('\n').length + ' ' + m[3]);
}
ok('no page script calls the browser\'s confirm() or prompt()', left.length === 0, left);
const inline = [];
for (const f of fs.readdirSync(D).filter(x => x.endsWith('.html'))) {
  const h = fs.readFileSync(path.join(D, f), 'utf8');
  if (/on\w+="[^"]*(^|[^A-Za-z.])(confirm|prompt)\(/.test(h)) inline.push(f);
}
ok('no inline handler in a page asks with the browser\'s box', inline.length === 0, inline);
const FB = fs.readFileSync(path.join(D, 'js', 'hx-feedback.js'), 'utf8');
ok('hxConfirm and hxPrompt exist and fall back to the browser only without <dialog>; alert() is a toast', /window\.hxConfirm = function/.test(FB) && /window\.hxPrompt = function/.test(FB) && /var native = !window\.HTMLDialogElement/.test(FB) && /window\.alert = function \(m\) \{ toast\(/.test(FB));
const TH = fs.readFileSync(path.join(D, 'js', 'theme.js'), 'utf8');
ok('theme.js loads hx-feedback.js on every page', /hx-feedback\.js/.test(TH));
const missing = [];
for (const f of fs.readdirSync(D).filter(x => x.endsWith('.html'))) {
  const h = fs.readFileSync(path.join(D, f), 'utf8');
  if (/<script src="js\/[^"]+"/.test(h) && !/<script src="js\/theme\.js"/.test(h) && /hxConfirm|hxPrompt/.test(h.match(/<script src="js\/([^"]+)"/g).map(t => { try { return fs.readFileSync(path.join(D, t.match(/js\/([^"]+)/)[0]), 'utf8'); } catch (e) { return ''; } }).join('\n'))) missing.push(f);
}
ok('every page whose scripts ask a question loads theme.js', missing.length === 0, missing);
const dangers = [];
for (const f of fs.readdirSync(path.join(D, 'js')).filter(x => x.endsWith('.js'))) {
  const s = fs.readFileSync(path.join(D, 'js', f), 'utf8'); const re = /hxConfirm\((['"`])(Delete|Remove|Void|Erase)\b[^\n]*/g; let m;
  while ((m = re.exec(s))) if (!/danger: true/.test(m[0])) dangers.push(f + ': ' + m[0].slice(0, 60));
}
ok('a question that deletes, removes, voids or erases names its button and shows it red', dangers.length === 0, dangers);
console.log('\n' + (FAIL ? FAIL + ' FAILED of ' + N : 'all ' + N + ' passed'));
process.exit(FAIL ? 1 : 0);
