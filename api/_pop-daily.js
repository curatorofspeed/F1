// =============================================================================
//  api/_pop-daily.js (served at /api/pop-daily)  —  Pop Card Index's daily job: Goldin results, newsletter signups, Friday issue
// -----------------------------------------------------------------------------
//  GET /api/pop-daily?run=1    the daily run. Supabase pg_cron job 'pop-daily' calls it at 12:05 UTC (Vercel's
//                              Hobby plan can't take another cron). Anyone may call it, but a run happens at most
//                              once every 20 hours, and the Friday issue isn't built before 12:00 UTC. Nothing a
//                              caller sends changes what it does: sales come from Goldin's own results for lots in
//                              Pop's live feed, and at most one draft is created a week.
//  GET /api/pop-daily?dry=1    what a run would do; it only reads, nothing is written or sent
//  Authorization: Bearer CRON_SECRET skips the 20-hour wait (and with ?issue=1, builds the issue any day).
//
//  1. Goldin results. Pop's live feed (popcardindex.com/api/live) lists the Goldin lots for the
//     Index's characters. Each run adds them to a watch list (f1_ebay_cache 'pop:goldin-watch'). Once a
//     lot has closed, Goldin's sold search gives its final price, and the sale goes into
//     pop_sales at what the buyer paid (winning bid + Goldin's buyer's premium, like F1; price_original
//     keeps the bid), approved, unless its link is already on file or was taken off on purpose
//     (popcardindex.com/tools/data/removed_sales.json). A lot Goldin doesn't report sold within 7 days
//     of its close (unsold, withdrawn) is dropped.
//  2. Signups. Pop addresses that reached the subscribers table but not Resend (the site's fallback
//     when /api/pop-subscribe fails) are added to the Resend list. It never undoes an unsubscribe.
//  3. Fridays: the week's issue (popcardindex.com/api/newsletter?format=json) is created in Resend as
//     a DRAFT broadcast to the Pop list, once a week. Send it from Resend (Broadcasts); set AUTOSEND
//     below to true to send each issue as soon as it's created instead.
// =============================================================================

const P = require('./_pop');

const AUTOSEND = false;
const GOLDIN_API = 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2';
const GOLDIN_IMG = 'https://d2tt46f3mh26nl.cloudfront.net/public/Lots';
/* a lot's photo: <lot path>/<image name>@1x, or the image name itself when it is already a full address (PSA hosts
   some Goldin photos: "https://d1htnxwo4o0jhw.cloudfront.net/cert/.../small/x.jpg"). Gluing the lot path onto those
   made 28 broken photos in pop_sales (mended Dec 2026 by Pop's tools/fix_goldin_images.py). */
const goldinImg = (lot, name) => !name ? null : /^https?:\/\//.test(name) ? String(name).replace(/@1x$/, '') : lot ? `${GOLDIN_IMG}/${lot}/${name}@1x` : null;
/* a watched lot's photo from Pop's live feed before that was fixed: the address after the glued-on lot path */
const unglue = u => { const m = /^https?:\/\/.+?\/(https?:\/\/.+)$/.exec(u || ''); return m ? m[1].replace(/@1x$/, '') : u; };
const WATCH_KEY = 'pop:goldin-watch';
const MAX_LOOKUPS = 20, MAX_SIGNUPS = 10, GIVE_UP_DAYS = 7;

// Goldin's keyword search chokes on grading text and punctuation; the card part of the title finds the lot
// (the same rule as the F1 radar's _sold_keyword)
const soldKeyword = t => String(t || '').replace(/\s+-\s+(PSA|SGC|BGS|CGC|TAG|HGA)\b.*$/, '').replace(/[()#/,]/g, ' ').replace(/\s+/g, ' ').trim();
const cardPart = t => String(t || '').split(' - ')[0].replace(/[()#/,]/g, ' ').replace(/\s+/g, ' ').trim();

// What the buyer paid at Goldin: the winning bid plus Goldin's buyer's premium, rounded half-up to the dollar
// (the F1 radar's paid_price). Goldin's lots carry their premium; 20% through early Sep 2023, 22% since. Auction lots
// ending after 2024-06-22 pay at least $19 (goldin.co's calculateBuyersPremium: a bid under $86.36 pays bid + $19);
// Fixed Price lots have no minimum.
const GOLDIN_MIN_BP_FROM = '2024-06-22T00:00:00';
const minPremium = end => { const e = String(end || '').trim().replace(' ', 'T');
  return !e || (e.length > 10 ? e.slice(0, 19) > GOLDIN_MIN_BP_FROM : e >= GOLDIN_MIN_BP_FROM.slice(0, 10)); };
const paidPrice = (bid, bp, end, fixed) =>
  Math.floor((!fixed && bid < 86.36 && minPremium(end) ? bid + 19 : bid * (100 + bp) / 100) + 0.5);
const premiumOn = date => (String(date || '') < '2023-09-15' ? 20 : 22);

function gradeOf(t) {   // tools/fetch_sales.py grade_of, for a title alone
  t = String(t || '');
  let m = t.match(/\b(PSA|BGS|SGC|CGC|CSG|TAG|HGA|Beckett)\b(?:\/DNA)?[\s\-]+(?:[A-Z][A-Za-z\-\+/]*\s+){0,3}(10|[1-9](?:\.5)?)\b/);
  if (m) return (m[1] === 'Beckett' ? 'BGS' : m[1]) + ' ' + m[2];
  m = t.match(/\b(PSA|BGS|SGC|CGC)\b(?:\/DNA)?\s+(?:Authentic|Auth)\b/i);
  return m ? m[1].toUpperCase() + ' Authentic' : 'Raw';
}

async function goldinSold(keyword) {
  const r = await fetch(GOLDIN_API, { method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', Origin: 'https://goldin.co', Referer: 'https://goldin.co/' },
    body: JSON.stringify({ search: { keyword, size: 80, from: 0, hasAnalyticsConsent: false, queryType: 'Highest_Bids', show_only: 'Sold' } }) });
  const j = await r.json().catch(() => null);
  return ((j && j.searchalgolia) || {}).lots || [];
}

async function finalResult(lot) {
  const slug = lot.url.split('/item/')[1];
  for (const kw of [...new Set([soldKeyword(lot.title), cardPart(lot.title)].filter(Boolean))]) {
    const hit = (await goldinSold(kw)).find(l => l.meta_slug === slug);
    if (hit) return hit;
  }
  return null;
}

async function cacheGet(key) {
  const rows = await P.sb(`f1_ebay_cache?key=eq.${encodeURIComponent(key)}&select=data`);
  return (Array.isArray(rows) && rows[0] && rows[0].data) || null;
}
async function cacheSet(key, data) {
  await P.sb('f1_ebay_cache?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key, fetched_at: new Date().toISOString(), data }) });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  const dry = q.dry === '1';
  const secret = process.env.CRON_SECRET;
  const authed = !!secret && String((req.headers && req.headers.authorization) || '') === 'Bearer ' + secret;
  if (!dry && !authed && q.run !== '1') { res.status(400).json({ error: 'add ?run=1 for the daily run, or ?dry=1 to see what it would do' }); return; }
  const missing = P.missingEnv();
  if (missing.length) { res.status(503).json({ error: 'not configured', missing }); return; }

  const now = Date.now(), out = { dry, at: new Date(now).toISOString() };
  try {
    // ---- 1. Goldin results ----
    const watch = (await cacheGet(WATCH_KEY)) || { lots: {} };
    watch.lots = watch.lots || {};
    if (!dry && !authed && watch.last_run && now - Date.parse(watch.last_run) < 20 * 36e5) {
      res.status(200).json({ ...out, skipped: 'ran in the last 20 hours', last_run: watch.last_run });
      return;
    }
    const feed = await fetch(`${P.POP_SITE}/api/live`, { signal: AbortSignal.timeout(25000) }).then(r => r.json()).catch(() => null);
    let added = 0;
    for (const a of (feed && feed.lots) || []) {
      if (a.source !== 'Goldin' || !/goldin\.co\/item\//.test(a.url || '')) continue;
      const slug = a.url.split('/item/')[1];
      if (!watch.lots[slug]) added++;
      watch.lots[slug] = { driver_id: a.driver_id, title: a.title, url: a.url, image_url: a.image_url || null,
                           ends_at: a.ends_at || null, bid: a.current_bid || 0, seen_at: new Date(now).toISOString() };
    }
    const due = Object.entries(watch.lots).filter(([, l]) => l.ends_at && Date.parse(l.ends_at) < now - 20 * 60e3)
      .sort((a, b) => Date.parse(a[1].ends_at) - Date.parse(b[1].ends_at)).slice(0, MAX_LOOKUPS);
    const sales = [], tally = { sold: 0, unsold: 0, waiting: 0, gave_up: 0 };
    for (const [slug, lot] of due) {
      const hit = await finalResult(lot).catch(() => null);
      const st = String((hit && hit.status) || '');
      if (hit && st === 'Completed_Sold' && Number(hit.current_price) > 0) {
        const title = String(hit.title || lot.title).trim(), date = String(hit.end_timestamp || lot.ends_at).slice(0, 10);
        // the price is what the buyer paid (bid + buyer's premium), as on F1; the bid and the premium are kept
        const bid = Number(hit.current_price), bp = Number(hit.buyer_premium) > 0 ? Number(hit.buyer_premium) : premiumOn(date);
        sales.push({ driver_id: lot.driver_id, title, grade: gradeOf(title), price_usd: paidPrice(bid, bp, hit.end_timestamp || lot.ends_at, hit.auction_type === 'Fixed_Price'), price_original: bid, buyer_premium: bp,
                     sale_date: date, source: 'goldin', url: lot.url,
                     image_url: unglue(lot.image_url) || goldinImg(hit.lot_id, hit.primary_image_name),
                     status: 'approved' });
        tally.sold++; delete watch.lots[slug];
      } else if (hit && st.startsWith('Completed')) {
        tally.unsold++; delete watch.lots[slug];
      } else if (Date.parse(lot.ends_at) < now - GIVE_UP_DAYS * 864e5) {
        tally.gave_up++; delete watch.lots[slug];
      } else tally.waiting++;
    }
    // already on file, or taken off on purpose
    let fresh = sales;
    if (sales.length) {
      const inList = `(${sales.map(s => `"${s.url}"`).join(',')})`;
      const have = await P.sb(`pop_sales?select=url&url=in.${encodeURIComponent(inList)}`);
      const removed = await fetch(`${P.POP_SITE}/tools/data/removed_sales.json`).then(r => r.json()).catch(() => ({}));
      const skip = new Set([...((have || []).map(r => r.url)), ...((removed && removed.urls) || [])]);
      fresh = sales.filter(s => !skip.has(s.url));
    }
    let inserted = [];
    if (!dry && fresh.length) {
      inserted = await P.sb('pop_sales?on_conflict=driver_id,title,price_usd', { method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(fresh) }) || [];
    }
    out.goldin = { watching: Object.keys(watch.lots).length, added_to_watch: added, looked_up: due.length, ...tally,
                   new_sales: dry ? fresh.length : inserted.length, sales: fresh.map(s => `${s.driver_id} $${s.price_usd} ${s.title.slice(0, 70)}`) };

    // the sales part is done: save before anything that depends on Resend
    watch.last_run = out.at;
    if (!dry) await cacheSet(WATCH_KEY, watch);

    // ---- 2. signups that missed Resend (Pop signups have been tagged 'pop' since Dec 17, 2026) ----
    const since = watch.signups_synced_at || '2026-12-17T00:00:00Z';
    const subs = await P.sb(`subscribers?select=email,created_at&source=like.pop*&unsubscribed_at=is.null&created_at=gt.${encodeURIComponent(since)}` +
      `&order=created_at.asc&limit=${MAX_SIGNUPS}`) || [];
    let synced = 0, error = null;
    for (const s of subs) {
      if (dry) { synced++; continue; }
      try { await P.addToPopList(s.email, { resubscribe: false }); } catch (e) { error = String(e.message || e).slice(0, 160); break; }
      watch.signups_synced_at = s.created_at; synced++;
    }
    out.signups = { checked_since: since, waiting: subs.length, synced, ...(error ? { error } : {}) };
    if (!dry && synced) await cacheSet(WATCH_KEY, watch);

    // ---- 3. Friday: this week's issue, as a draft in Resend ----
    const d = new Date(now);
    if ((d.getUTCDay() === 5 && d.getUTCHours() >= 12) || (q.issue === '1' && (authed || dry))) try {
      const issue = await fetch(`${P.POP_SITE}/api/newsletter?format=json&t=${now}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json());
      const name = `The Weekly Index · ${issue.weekKey}`;
      const list = await P.resend('/broadcasts?limit=100');
      if (!list.ok) throw new Error(`Resend broadcasts ${list.status}: ${JSON.stringify(list.body).slice(0, 160)}`);
      const existing = ((list.body && list.body.data) || []).find(b => b.name === name);
      if (existing) out.issue = { name, skipped: 'already created', id: existing.id, status: existing.status };
      else if (!issue.hasContent) out.issue = { name, skipped: 'nothing to report this week' };
      else if (dry) out.issue = { name, would_create: true, subject: issue.subject, counts: issue.counts };
      else {
        const b = await P.resend('/broadcasts', { method: 'POST', body: JSON.stringify({
          segment_id: P.POP_SEGMENT, from: P.POP_FROM, subject: issue.subject, html: issue.html, text: issue.text, name }) });
        if (!b.ok) throw new Error(`Resend broadcast ${b.status}: ${JSON.stringify(b.body).slice(0, 160)}`);
        out.issue = { name, created: b.body && b.body.id, subject: issue.subject, counts: issue.counts, sent: false };
        if (AUTOSEND) {
          const s = await P.resend(`/broadcasts/${b.body.id}/send`, { method: 'POST', body: '{}' });
          out.issue.sent = s.ok;
        }
      }
    } catch (e) { out.issue = { ...(out.issue || {}), error: String((e && e.message) || e).slice(0, 200) }; }
    res.status(200).json(out);
  } catch (e) {
    res.status(500).json({ ...out, error: String((e && e.message) || e).slice(0, 300) });
  }
};
