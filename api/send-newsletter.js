// =============================================================================
//  api/send-newsletter.js  —  The Weekly Index (Friday send)
// -----------------------------------------------------------------------------
//  Builds this week's issue (api/_newsletter.js), saves its web copy to the archive
//  (/newsletter/<week>), pauses addresses Resend reports as bounced or suppressed, and sends
//  one email per active subscriber through Resend — each with its own unsubscribe link and
//  its own "Your drivers" section.
//
//  Required Vercel env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY,
//  CRON_SECRET (guards this endpoint), FROM_EMAIL (optional).
//
//  Manual test (sends ONLY to the given address, ignores the list and the once-a-week lock,
//  saves nothing):
//    curl -X POST "https://www.f1cardindex.com/api/send-newsletter?test=you@example.com" \
//         -H "Authorization: Bearer <CRON_SECRET>"
// =============================================================================

const N = require('./_newsletter');

const RESEND_KEY  = process.env.RESEND_API_KEY;
const FROM_EMAIL  = process.env.FROM_EMAIL || 'The F1 Card Index <weekly@f1cardindex.com>';
const CRON_SECRET = process.env.CRON_SECRET;

async function sendBatch(emails) {
  const r = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(emails),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Resend batch → ${r.status} ${text}`);
  return text;
}
const chunk = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

module.exports = async (req, res) => {
  if (!CRON_SECRET || req.headers.authorization !== 'Bearer ' + CRON_SECRET) { res.status(401).json({ error: 'unauthorized' }); return; }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !RESEND_KEY) {
    res.status(500).json({ error: 'missing env (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / RESEND_API_KEY)' }); return;
  }
  const testTo = req.query && req.query.test ? String(req.query.test).trim() : null;
  if (testTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testTo)) { res.status(400).json({ error: 'test must be an email address' }); return; }
  const weekKey = N.weekKey(new Date());

  try {
    if (!testTo) {
      const existing = await N.sb(`newsletter_sends?week_key=eq.${encodeURIComponent(weekKey)}&select=week_key`);
      if (Array.isArray(existing) && existing.length) { res.status(200).json({ skipped: 'already sent this week', weekKey }); return; }
    }

    const issue = await N.buildIssue();
    if (!issue.hasContent && !testTo) { res.status(200).json({ skipped: 'no content this week', weekKey }); return; }
    const subject = N.subjectFor(issue);

    let recipients, hygiene = null;
    if (testTo) {
      const me = await N.sb(`subscribers?email=eq.${encodeURIComponent(testTo.toLowerCase())}&select=drivers`).catch(() => []);
      recipients = [{ email: testTo, unsub_token: 'test-token', drivers: (me && me[0] && me[0].drivers) || [] }];
    } else {
      hygiene = await N.pruneBounces(RESEND_KEY).catch(e => ({ error: String(e.message || e) }));
      recipients = await N.sb('subscribers?select=email,unsub_token,drivers,source&unsubscribed_at=is.null&bounced_at=is.null');
      recipients = (Array.isArray(recipients) ? recipients : []).filter(r => r && r.email && !N.isOtherSite(r));   // Pop Card Index signups don't get the F1 email
      if (!recipients.length) { res.status(200).json({ skipped: 'no active subscribers', weekKey }); return; }
      await N.saveIssue(issue);   // the web copy exists before the email lands ("View in browser")
    }

    const emails = recipients.map(r => {
      const unsubUrl = `${N.SITE}/api/unsubscribe?token=${encodeURIComponent(r.unsub_token)}`;
      return {
        from: FROM_EMAIL,
        to: [r.email],
        subject: testTo ? '[Test] ' + subject : subject,
        html: N.renderIssue(issue, { unsubUrl, follow: r.drivers || [] }),
        headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      };
    });

    let sent = 0;
    for (const batch of chunk(emails, 100)) { await sendBatch(batch); sent += batch.length; }

    if (!testTo) {
      await N.sb('newsletter_sends', { method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ week_key: weekKey, recipients: sent, subject, status: 'sent' }) });
    }
    res.status(200).json({ ok: true, weekKey, sent, test: !!testTo, subject, hygiene,
      sections: { lead: !!issue.lead, records: issue.records.length, sales: issue.topSales.length, ending: issue.ending.length,
                  justListed: issue.justListed.length, supply: issue.supply.length, news: issue.news.length } });
  } catch (err) {
    res.status(500).json({ error: String((err && err.message) || err), weekKey });
  }
};
