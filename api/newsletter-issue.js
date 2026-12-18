// =============================================================================
//  api/newsletter-issue.js  —  the newsletter's public pages
// -----------------------------------------------------------------------------
//  /newsletter            → archive of past issues + a signup form   (vercel.json rewrite)
//  /newsletter/2026-W51   → that week's issue as sent ("View in browser")
//  Issues are saved by send-newsletter.js when they go out (newsletter_issues, public read).
// =============================================================================

const N = require('./_newsletter');
const esc = N.esc;

const shell = (title, desc, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${N.SITE}/newsletter"><meta name="color-scheme" content="dark"><link rel="icon" href="/icon.svg?v=helmet1" type="image/svg+xml"><link rel="icon" href="/favicon-32.png?v=helmet1" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=helmet1">
<link href="https://fonts.googleapis.com/css2?family=Saira+Condensed:wght@700;800&family=Sora:wght@400;600;700&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#0c0d0e;--panel:#15171a;--panel2:#1b1e22;--line:#2a2e33;--txt:#eef1f3;--muted:#9aa3a9;--gold:#d9b878;--red:#e10600}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--txt);font:400 15px/1.6 Sora,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:28px 20px 60px}
.brand{font:800 24px/1 'Saira Condensed','Arial Narrow',Arial,sans-serif;text-decoration:none;color:var(--txt)}.brand b{color:var(--red)}
.bar{width:44px;height:3px;background:var(--red);border-radius:2px;margin:14px 0 26px}
.eyebrow{font:700 11px/1 'JetBrains Mono',Menlo,monospace;letter-spacing:.18em;text-transform:uppercase;color:var(--gold);margin:0}
h1{font:800 40px/1.02 'Saira Condensed','Arial Narrow',Arial,sans-serif;text-transform:uppercase;margin:10px 0 8px}
.lede{color:var(--muted);margin:0 0 22px;max-width:560px}
.sub{display:flex;gap:10px;flex-wrap:wrap;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;margin:0 0 34px}
.sub input{flex:1;min-width:220px;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--txt);padding:12px 13px;font:inherit}
.sub button{background:var(--gold);color:#1a1508;border:0;border-radius:9px;padding:12px 18px;font:700 15px Sora,Arial,sans-serif;cursor:pointer}
.sub p{flex-basis:100%;margin:0;font-size:13px;color:var(--muted);min-height:1em}
.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.list li{border-bottom:1px solid var(--line)}
.list a{display:block;padding:16px 4px;text-decoration:none;color:var(--txt)}
.list a:hover b,.list a:focus-visible b{color:var(--gold)}
.list span{display:block;font:600 11px/1.4 'JetBrains Mono',Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.list b{display:block;font-size:17px;margin-top:4px}.list i{display:block;font-style:normal;color:var(--muted);font-size:14px;margin-top:2px}
.empty{color:var(--muted)}
.list em.nx{font-style:normal;color:#1a1508;background:var(--gold);border-radius:4px;padding:1px 6px;margin-right:8px;letter-spacing:.1em}a{color:var(--gold)}:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
</style></head><body><div class="wrap">
<a class="brand" href="${N.SITE}/"><img src="/img/logo-helmet.svg" alt="" width="26" height="23" style="vertical-align:-4px;margin-right:9px"><b>F1</b> CARD INDEX</a><div class="bar"></div>
${body}
</div></body></html>`;

const fmtDate = iso => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtDay = iso => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

// an issue saved ahead of its send (no newsletter_sends row yet) is listed as the next issue
function archive(rows, sent) {
  const items = rows.map(r => {
    const when = sent.has(r.week_key) ? esc(fmtDate(r.sent_at)) : `<em class="nx">Next issue</em> Goes out ${esc(fmtDay(r.sent_at))}`;
    return `<li><a href="/newsletter/${esc(r.week_key)}"><span>${when}</span><b>${esc(r.subject)}</b>${r.preheader ? `<i>${esc(r.preheader)}</i>` : ''}</a></li>`;
  }).join('');
  return shell('The Weekly Index — F1 card market newsletter | F1 Card Index',
    'Every Friday: the biggest F1 card sales, new records, lots ending this weekend and new one-of-ones on eBay.', `
<p class="eyebrow">The Weekly Index</p>
<h1>The F1 card market, every Friday</h1>
<p class="lede">The week's biggest sales and new records, the lots ending this weekend, fresh one-of-ones on eBay, and the drivers you follow. Free; unsubscribe any time.</p>
<form class="sub" id="subscribe" novalidate>
  <label class="vh" for="em">Email address</label>
  <input id="em" type="email" autocomplete="email" placeholder="you@example.com" required>
  <input class="vh" type="text" id="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
  <button type="submit">Subscribe</button>
  <p id="msg" role="status" aria-live="polite"></p>
</form>
<p class="eyebrow" style="margin-bottom:12px">Issues</p>
${rows.length ? `<ul class="list">${items}</ul>` : '<p class="empty">Issues appear here as they go out.</p>'}
<script src="/index-data.js"></script>
<script>
(function(){
  var f=document.getElementById('subscribe'),em=document.getElementById('em'),hp=document.getElementById('hp'),msg=document.getElementById('msg'),btn=f.querySelector('button');
  f.addEventListener('submit',function(e){
    e.preventDefault(); if(btn.disabled||hp.value)return;
    var v=em.value.trim(); if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v)){msg.textContent='Please enter a valid email address.';em.focus();return;}
    var D=window.F1CI_DATA||{}; btn.disabled=true; msg.textContent='Subscribing…';
    fetch(D.supabaseUrl+'/rest/v1/rpc/subscribe_follow',{method:'POST',headers:{'Content-Type':'application/json',apikey:D.supabaseAnonKey,Authorization:'Bearer '+D.supabaseAnonKey},
      body:JSON.stringify({subscriber_email:v.toLowerCase(),signup_source:'archive',follow_driver:null})})
    .then(function(r){ if(!r.ok)throw 0; try{localStorage.setItem('f1ci_subscribed','1');localStorage.setItem('f1ci_sub_email',v.toLowerCase());}catch(x){}
      f.querySelector('input').remove(); btn.remove(); msg.textContent='You\\u2019re on the grid. The next issue lands Friday.'; })
    .catch(function(){ btn.disabled=false; msg.textContent='Something went wrong. Please try again in a moment.'; });
  });
})();
</script>`);
}

module.exports = async (req, res) => {
  // the blog's pages share this function (Vercel Hobby deploys at most 12): /blog → ?blog=… (vercel.json)
  if (req.query && req.query.blog) return require('./_blog').handlePublic(req, res);
  const week = String((req.query && req.query.week) || '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  try {
    if (week) {
      const ok = /^\d{4}-W\d{2}$/.test(week);
      const [rows, sends] = ok ? await Promise.all([N.sb(`newsletter_issues?week_key=eq.${week}&select=html,sent_at`),
        N.sb(`newsletter_sends?week_key=eq.${week}&select=week_key`).catch(() => [])]) : [[], []];
      if (!rows || !rows[0]) {
        res.setHeader('Cache-Control', 'public, s-maxage=300');
        res.status(404).send(shell('Issue not found | F1 Card Index', '', '<p class="eyebrow">The Weekly Index</p><h1>No issue for that week</h1><p class="lede"><a href="/newsletter">See every past issue</a>.</p>'));
        return;
      }
      if (!sends || !sends.length) {   // published ahead of the send: say so, and keep the cache short
        const bar = `<div style="background:#d9b878;color:#1a1508;text-align:center;font:600 13px/1.45 Sora,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;padding:10px 14px">` +
          `Preview: this issue goes out ${esc(fmtDay(rows[0].sent_at))}. <a href="/newsletter#subscribe" style="color:#1a1508;font-weight:700">Subscribe</a> to get it in your inbox.</div>`;
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        res.status(200).send(rows[0].html.replace(/<body([^>]*)>/, (m) => m + bar));
        return;
      }
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      res.status(200).send(rows[0].html);
      return;
    }
    const [rows, sends] = await Promise.all([
      N.sb('newsletter_issues?select=week_key,subject,preheader,sent_at&order=week_key.desc&limit=200'),
      N.sb('newsletter_sends?select=week_key&limit=1000').catch(() => []),
    ]);
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    res.status(200).send(archive(Array.isArray(rows) ? rows : [], new Set((sends || []).map(s => s.week_key))));
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).send(shell('F1 Card Index', '', '<h1>Something went wrong</h1><p class="lede">Please try again in a moment.</p>'));
  }
};
