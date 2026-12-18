// =============================================================================
//  api/newsletter-preview.js  —  admin: preview this week's issue, or send a test of it
// -----------------------------------------------------------------------------
//  POST { secret, action: 'preview' }            → { weekKey, subject, preheader, html, audience, lastSend, sections }
//  POST { secret, action: 'test', to: 'a@b.c' }  → sends ONE email, subject "[Test] …", to that address only
//  `secret` is the admin dashboard passphrase (checked by the database, as the other admin tools are).
//  A test uses the "Your drivers" of that address if it's subscribed (or `drivers: [...]` if given).
//  Nothing here sends to the list or touches the once-a-week lock.
// =============================================================================

const N = require('./_newsletter');

const RESEND_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.FROM_EMAIL || 'The F1 Card Index <weekly@f1cardindex.com>';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // the blog's daily draft (Supabase pg_cron → /api/blog-drafts → ?blog=cron), checked by its own token
  if (req.query && req.query.blog === 'cron') return require('./_blog').handleCron(req, res);
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { res.status(500).json({ error: 'missing Supabase env' }); return; }
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const secret = String(b.secret || '').trim();
  const ok = secret && await N.sb('rpc/newsletter_admin_ok', { method: 'POST', body: JSON.stringify({ p_secret: secret }) }).catch(() => false);
  if (ok !== true) { await new Promise(r => setTimeout(r, 600)); res.status(401).json({ error: 'wrong passphrase' }); return; }
  // /admin's Blog section (POST /api/blog-admin → here): drafts, edits, approval
  if (String(b.action || '').startsWith('blog-')) return require('./_blog').handleAdmin(b, res);

  const drivers = Array.isArray(b.drivers) ? b.drivers.map(String).filter(x => /^[a-z0-9-]{2,40}$/.test(x)).slice(0, 3) : [];
  try {
    const issue = await N.buildIssue();
    const subject = N.subjectFor(issue), preheader = N.preheaderFor(issue);

    if (b.action === 'test') {
      if (!RESEND_KEY) { res.status(500).json({ error: 'RESEND_API_KEY is not set' }); return; }
      const to = String(b.to || '').trim();
      if (!EMAIL.test(to)) { res.status(400).json({ error: 'enter the address to send the test to' }); return; }
      const me = await N.sb(`subscribers?email=eq.${encodeURIComponent(to.toLowerCase())}&select=drivers`).catch(() => []);
      const follow = drivers.length ? drivers : ((me && me[0] && me[0].drivers) || []);
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject: '[Test] ' + subject,
          html: N.renderIssue(issue, { unsubUrl: N.SITE + '/newsletter', follow }) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { res.status(502).json({ error: j.message || `Resend → ${r.status}` }); return; }
      res.status(200).json({ ok: true, id: j.id, to, subject: '[Test] ' + subject, follow });
      return;
    }

    const [subs, last] = await Promise.all([
      N.sb('subscribers?select=unsubscribed_at,bounced_at,drivers,source').catch(() => []),
      N.sb('newsletter_sends?select=week_key,sent_at,recipients&order=sent_at.desc&limit=1').catch(() => []),
    ]);
    const all = Array.isArray(subs) ? subs : [];
    const list = all.filter(s => !N.isOtherSite(s));   // the F1 audience: Pop Card Index signups are left out of the send
    const otherSite = all.filter(s => N.isOtherSite(s) && !s.unsubscribed_at && !s.bounced_at).length;
    const bySource = {};
    list.filter(s => !s.unsubscribed_at && !s.bounced_at).forEach(s => { const k = s.source || 'unknown'; bySource[k] = (bySource[k] || 0) + 1; });
    res.status(200).json({
      weekKey: issue.weekKey, subject, preheader,
      html: N.renderIssue(issue, { unsubUrl: N.SITE + '/newsletter', follow: drivers }),
      audience: { active: list.filter(s => !s.unsubscribed_at && !s.bounced_at).length,
                  paused: list.filter(s => !s.unsubscribed_at && s.bounced_at).length,
                  unsubscribed: list.filter(s => s.unsubscribed_at).length,
                  following: list.filter(s => !s.unsubscribed_at && (s.drivers || []).length).length, bySource, otherSite },
      lastSend: (last && last[0]) || null,
      sections: { lead: !!issue.lead, records: issue.records.length, topSales: issue.topSales.length, ending: issue.ending.length,
                  justListed: issue.justListed.length, supply: issue.supply.length, news: issue.news.length },
    });
  } catch (e) {
    res.status(500).json({ error: String((e && e.message) || e) });
  }
};
