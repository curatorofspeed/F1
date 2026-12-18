// =============================================================================
//  api/_ebay-live.js (served at /api/ebay-live)  —  minute-by-minute eBay bids near the close
// -----------------------------------------------------------------------------
//  The 6-hourly radar is the only other thing that reads eBay, so a bid on the
//  site could be hours old in an auction's last hour. While someone has the Index
//  open and an eBay lot is within 90 minutes of closing, the page calls this about
//  once a minute (see pollBids in index.html). One eBay Browse search returns
//  every F1 card auction ending in that window; matching rows in f1_sales get the
//  current bid, bid count and end time, and the page then re-reads live_auctions.
//
//  Quota guards (Browse allows 5,000 calls a day; the radar uses ~370):
//   - the response is cached at Vercel's edge for 60 s, so visitors share one call;
//   - if the lots in the window were refreshed under 50 s ago (updated_at), eBay is
//     skipped, so a cache-busting query string can't drain the quota either.
//
//  Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (as the other functions),
//                EBAY_CLIENT_ID, EBAY_CLIENT_SECRET (production keyset).
// =============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EBAY_ID      = (process.env.EBAY_CLIENT_ID || '').trim();       /* a pasted value can carry a line break */
const EBAY_SECRET  = (process.env.EBAY_CLIENT_SECRET || '').trim();

const WINDOW_MIN = 90;   // matches the page's POLL_BEFORE
const MIN_GAP_S  = 50;   // never call eBay more often than this, whatever the cache does
const SEARCH = 'https://api.ebay.com/buy/browse/v1/item_summary/search';

let token = null, tokenExp = 0;   // kept while the function instance stays warm

async function sb(path, opts = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
}

async function ebayToken() {
  if (token && Date.now() < tokenExp - 60e3) return token;
  const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${EBAY_ID}:${EBAY_SECRET}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`eBay login failed (HTTP ${r.status})`);
  token = j.access_token;
  tokenExp = Date.now() + (j.expires_in || 7200) * 1000;
  return token;
}

const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=30');
  const missing = [['SUPABASE_URL', SUPABASE_URL], ['SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY],
                   ['EBAY_CLIENT_ID', EBAY_ID], ['EBAY_CLIENT_SECRET', EBAY_SECRET]].filter(x => !x[1]).map(x => x[0]);
  if (missing.length) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({ error: 'not configured', missing });
    return;
  }
  try {
    const now = Date.now(), hi = now + WINDOW_MIN * 60e3;
    const q = `f1_sales?source=eq.ebay&flags=cs.%7Blive_auction%7D&ends_at=gte.${encodeURIComponent(iso(now - 5 * 60e3))}` +
              `&ends_at=lte.${encodeURIComponent(iso(hi))}&select=id,source_item_id,price_usd,bids,ends_at,updated_at`;
    const rows = await (await sb(q)).json();
    if (!Array.isArray(rows) || !rows.length) { res.status(200).json({ window: 0, updated: 0 }); return; }

    const last = Math.max(...rows.map(r => Date.parse(r.updated_at) || 0));
    if (now - last < MIN_GAP_S * 1000) { res.status(200).json({ window: rows.length, updated: 0, fresh: true }); return; }

    // one search: every F1 card auction ending inside the window (our lots all match this query)
    const tok = await ebayToken();
    const found = new Map();
    for (let offset = 0; offset < 400; offset += 200) {
      const params = new URLSearchParams({
        q: '(f1, formula, f2, f3)', category_ids: '261328', sort: 'endingSoonest', limit: '200', offset: String(offset),
        filter: `buyingOptions:{AUCTION},itemEndDate:[${iso(now)}..${iso(hi)}]`,
      });
      const r = await fetch(`${SEARCH}?${params}`, { headers: { Authorization: `Bearer ${tok}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' } });
      const j = await r.json().catch(() => ({}));
      const items = j.itemSummaries || [];
      items.forEach(it => found.set(it.itemId, it));
      if (items.length < 200) break;
    }

    let updated = 0;
    const stamp = new Date().toISOString();
    for (const row of rows) {
      const it = found.get(row.source_item_id);
      if (!it) continue;
      const p = it.currentBidPrice || it.price;
      const patch = {};
      if (p && p.currency === 'USD' && Number(p.value) !== Number(row.price_usd)) patch.price_usd = Number(p.value);
      if (Number.isFinite(it.bidCount) && it.bidCount !== row.bids) patch.bids = it.bidCount;
      if (it.itemEndDate && Date.parse(it.itemEndDate) !== Date.parse(row.ends_at)) patch.ends_at = it.itemEndDate;
      if (!Object.keys(patch).length) continue;
      patch.updated_at = stamp;
      const r = await sb(`f1_sales?id=eq.${row.id}&source=eq.ebay&flags=cs.%7Blive_auction%7D`, { method: 'PATCH', body: JSON.stringify(patch) });
      if (r.ok) updated++;
    }
    // mark the whole window as just refreshed, so the 50 s guard holds across instances
    await sb(`f1_sales?id=in.(${rows.map(r => r.id).join(',')})`, { method: 'PATCH', body: JSON.stringify({ updated_at: stamp }) });

    res.status(200).json({ window: rows.length, matched: rows.filter(r => found.has(r.source_item_id)).length, updated });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
