/* =============================================================================
   blog-new.js — a "New" tag on the Blog links (the sidebar menu, and the footer link, which is
   the only Blog link on phones) for 7 days after a post goes live, until this visitor opens
   the blog.

   The newest post's date comes from Supabase (rpc f1_blog_latest: public, read-only, only the
   newest published post's date, slug and title) and is kept for an hour in localStorage
   (f1ci_blog_latest) so most pages don't ask again. Opening /blog or a post marks it as seen
   (f1ci_blog_seen). Loaded by index.html, and by /site-shell.js on every generated page and
   on the blog itself.
   ============================================================================= */
(function () {
  var WEEK = 7 * 864e5, HOUR = 36e5;
  var LATEST = 'f1ci_blog_latest', SEEN = 'f1ci_blog_seen';
  var onBlog = /^\/blog(\/|$)/.test(location.pathname);
  function get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }

  function tag(latest) {
    var t = Date.parse(latest || '');
    if (!t) return;
    var seen = Date.parse(get(SEEN) || '') || 0;
    if (onBlog) { if (seen < t) put(SEEN, latest); return; }
    if (Date.now() - t > WEEK || seen >= t) return;
    var links = document.querySelectorAll('.side-nav a[href="/blog"], footer a[href="/blog"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.querySelector('.nav-tag')) continue;
      var pill = document.createElement('span');
      pill.className = 'nav-tag';
      pill.textContent = 'New';
      if (a.closest('.side-nav')) a.classList.add('nav-new');   /* same look as the new-release items */
      else pill.style.cssText = 'margin-left:6px;vertical-align:1px';
      a.appendChild(pill);
    }
  }

  function run() {
    var c = get(LATEST);
    if (!onBlog && c && Date.now() - c.at < HOUR) { tag(c.latest); return; }
    var d = window.F1CI_DATA || {};
    if (!d.supabaseUrl || !d.supabaseAnonKey || !window.fetch) return;
    fetch(d.supabaseUrl + '/rest/v1/rpc/f1_blog_latest', { headers: { apikey: d.supabaseAnonKey, Authorization: 'Bearer ' + d.supabaseAnonKey } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rows) {
        if (!Array.isArray(rows)) return;
        var latest = (rows[0] && rows[0].published_at) || null;
        put(LATEST, { at: Date.now(), latest: latest });
        tag(latest);
      })
      .catch(function () { /* no tag, no harm */ });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
