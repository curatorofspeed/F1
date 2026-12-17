/* F1 Card Index — newsletter signup boxes for the standalone pages (driver checklists, driver price
   pages, set checklists, guides).
     <div data-nl-signup data-source="checklist" data-driver="hamilton" data-name="Lewis Hamilton"></div>
   With a driver, the box follows that driver ("Your drivers" in the Friday email); without one it is a plain
   signup. Someone who already subscribed on this device gets a one-click follow (driver boxes) and no plain
   boxes. Posts to the subscribe_follow RPC with the site's public key, read from /index-data.js only when
   someone submits. */
(function () {
  var boxes = document.querySelectorAll('[data-nl-signup]');
  if (!boxes.length) return;
  var subscribed = false, saved = '';
  try { subscribed = !!localStorage.getItem('f1ci_subscribed'); saved = localStorage.getItem('f1ci_sub_email') || ''; } catch (e) {}
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var css = document.createElement('style');
  css.textContent =
    '.nls{margin:28px 0;padding:20px 22px;border:1px solid #2a2e33;border-left:4px solid #d9b878;border-radius:14px;background:#15171a;color:#eef1f3;' +
      'display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:10px 26px;align-items:center;text-align:left}' +
    '.nls p{margin:0}.nls-e{font:700 11px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.16em;text-transform:uppercase;color:#d9b878}' +
    '.nls h2{margin:6px 0 0;font-size:20px;line-height:1.25;color:#eef1f3;letter-spacing:0;text-transform:none}' +
    '.nls-t{margin-top:6px!important;color:#9aa3a9;font-size:14px;line-height:1.55}' +
    '.nls form{display:flex;gap:8px;flex-wrap:wrap;margin:0}' +
    '.nls input[type=email]{flex:1;min-width:200px;background:#1b1e22;border:1px solid #3a4047;border-radius:10px;color:#eef1f3;padding:11px 12px;font:inherit;font-size:16px}' +
    '.nls button[type=submit]{background:#d9b878;color:#1a1508;border:0;border-radius:10px;padding:11px 16px;font:inherit;font-weight:700;font-size:14px;cursor:pointer}' +
    '.nls button[disabled]{opacity:.6;cursor:default}' +
    '.nls-me{flex-basis:100%;font-size:13px;color:#9aa3a9}.nls-me b{color:#eef1f3;font-weight:600}' +
    '.nls-lk{background:none;border:0;padding:0;color:#d9b878;font:inherit;cursor:pointer;text-decoration:underline}' +
    '.nls-m{grid-column:1/-1;font-size:13px;min-height:1.2em;color:#9aa3a9}.nls-m.ok{color:#39e08a}.nls-m.err{color:#ff8a8a}' +
    '.nls [hidden]{display:none!important}' +
    '.nls .vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '.nls input:focus-visible,.nls button:focus-visible{outline:2px solid #d9b878;outline-offset:2px}' +
    '@media (max-width:720px){.nls{grid-template-columns:1fr;padding:18px}}';
  document.head.appendChild(css);

  var creds = null;
  function getCreds() {
    if (!creds) {
      creds = fetch('/index-data.js').then(function (r) { return r.text(); }).then(function (t) {
        var D = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
        return { url: D.supabaseUrl, key: D.supabaseAnonKey };
      });
      creds.catch(function () { creds = null; });
    }
    return creds;
  }

  Array.prototype.forEach.call(boxes, function (el, i) {
    var drv = el.getAttribute('data-driver') || '', src = el.getAttribute('data-source') || 'page';
    var last = (el.getAttribute('data-name') || '').trim().split(/\s+/).pop();
    if (!drv || !last) { drv = ''; if (subscribed) { el.hidden = true; return; } }
    var id = 'nls-' + i;
    /* outside the page's content column (price pages, guides): take on its width */
    if (!el.closest('.wrap')) el.classList.add('wrap');
    el.innerHTML = '<section class="nls" aria-labelledby="' + id + '-h"><div><p class="nls-e">Free · every Friday</p>' +
      '<h2 id="' + id + '-h">' + (drv ? 'Follow ' + esc(last) + ' in the Friday email' : 'The F1 card market, every Friday') + '</h2>' +
      '<p class="nls-t">' + (drv
        ? esc(last) + '’s sales and live lots in a section of their own, plus the week’s biggest sales, records and lots ending. Unsubscribe any time.'
        : 'The week’s biggest sales and new records, the lots ending this weekend and fresh one-of-ones on eBay. Unsubscribe any time.') +
      ' <a href="/newsletter" style="color:#d9b878">See past issues</a>.</p></div>' +
      '<form novalidate>' +
        (saved ? '<p class="nls-me">As <b>' + esc(saved) + '</b> · <button type="button" class="nls-lk">use another email</button></p>' : '') +
        '<label class="vh" for="' + id + '">Email address</label>' +
        '<input id="' + id + '" type="email" inputmode="email" autocomplete="email" placeholder="you@email.com" value="' + esc(saved) + '"' + (saved ? ' hidden' : '') + ' required>' +
        '<input class="vh" type="text" tabindex="-1" autocomplete="off" aria-hidden="true" data-hp>' +
        '<button type="submit">' + (drv ? 'Follow ' + esc(last) : 'Subscribe') + '</button></form>' +
      '<p class="nls-m" role="status" aria-live="polite"></p></section>';

    var form = el.querySelector('form'), inp = el.querySelector('#' + id), hp = el.querySelector('[data-hp]');
    var btn = form.querySelector('button[type=submit]'), msg = el.querySelector('.nls-m'), ch = el.querySelector('.nls-lk');
    if (ch) ch.onclick = function () { ch.parentNode.remove(); inp.hidden = false; inp.value = ''; inp.focus(); };
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (btn.disabled || hp.value) return;
      var email = inp.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.className = 'nls-m err'; msg.textContent = 'Please enter a valid email address.'; inp.hidden = false; inp.focus(); return; }
      btn.disabled = true; msg.className = 'nls-m'; msg.textContent = 'Saving…';
      getCreds().then(function (c) {
        return fetch(c.url + '/rest/v1/rpc/subscribe_follow', { method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: c.key, Authorization: 'Bearer ' + c.key },
          body: JSON.stringify({ subscriber_email: email, signup_source: src, follow_driver: drv || null }) });
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        try { localStorage.setItem('f1ci_subscribed', '1'); localStorage.setItem('f1ci_sub_email', email); } catch (x) {}
        form.hidden = true; msg.className = 'nls-m ok';
        msg.textContent = drv ? '🏁 Done: ' + last + ' is in your Friday email.' : '🏁 You’re on the grid. The next issue lands Friday.';
      }).catch(function () {
        btn.disabled = false; msg.className = 'nls-m err'; msg.textContent = 'Something went wrong. Please try again in a moment.';
      });
    });
  });
})();
