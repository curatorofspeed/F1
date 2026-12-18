// =============================================================================
//  api/_ebay-bin.js (served at /api/ebay-bin)  —  a driver's Buy It Now listings on eBay
// -----------------------------------------------------------------------------
//  GET /api/ebay-bin?driver=verstappen
//    → { driver, fetched_at, items: [{ title, price, currency, img, url }] }
//
//  Buy It Now is ~95% of eBay's F1 card market (~250,000 listings for the 93
//  drivers), far too many to store, so each board asks for its driver's most
//  valuable listings (card singles, $25+, highest asking price first) when the
//  section scrolls into view.
//
//  Quota guards (eBay Browse allows 5,000 calls a day):
//   - only drivers in f1_goldin_keywords are accepted (no arbitrary searches);
//   - results are kept in f1_ebay_bin for 90 minutes and served from there, so a
//     driver costs at most ~16 calls a day however often its board is viewed;
//   - the edge caches the response for 15 minutes on top.
//
//  Listing data only (title, price, photo, link); no seller or buyer information.
//  Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, EBAY_CLIENT_ID, EBAY_CLIENT_SECRET.
// =============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EBAY_ID      = (process.env.EBAY_CLIENT_ID || '').trim();
const EBAY_SECRET  = (process.env.EBAY_CLIENT_SECRET || '').trim();

const TTL_MIN = 90, KEEP = 24, FETCH = 80;
const SEARCH = 'https://api.ebay.com/buy/browse/v1/item_summary/search';
// multi-card "pick one" listings, lots, sealed product, breaks and fakes aren't a card you can buy outright
const NOT_A_CARD = /\b(you pick|u-?pick|pick your|pick from|choose your|choose from|select your|complete your set|lot of|lots?\b|team set|hobby box|blaster|mega box|sealed|case break|break spot|random|mystery|repack|reprints?|rp\b|custom|fan made|facsimile|digital|proxy)\b/i;

let token = null, tokenExp = 0;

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
    headers: { Authorization: 'Basic ' + Buffer.from(`${EBAY_ID}:${EBAY_SECRET}`).toString('base64'),
               'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`eBay login failed (HTTP ${r.status})`);
  token = j.access_token;
  tokenExp = Date.now() + (j.expires_in || 7200) * 1000;
  return token;
}

const bigImage = u => u ? u.replace('/thumbs/images/', '/images/').replace(/\/s-l\d+\.(jpg|jpeg|png|webp)\b/, '/s-l500.$1') : '';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=600');
  const missing = [['SUPABASE_URL', SUPABASE_URL], ['SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY],
                   ['EBAY_CLIENT_ID', EBAY_ID], ['EBAY_CLIENT_SECRET', EBAY_SECRET]].filter(x => !x[1]).map(x => x[0]);
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }

  const driver = String((req.query && req.query.driver) || '').toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(driver)) { res.status(400).json({ error: 'driver required' }); return; }
  try {
    const kw = await (await sb(`f1_goldin_keywords?driver_id=eq.${driver}&select=keyword`)).json();
    if (!Array.isArray(kw) || !kw.length) { res.status(404).json({ error: 'unknown driver' }); return; }

    const cached = await (await sb(`f1_ebay_bin?driver_id=eq.${driver}&select=fetched_at,items`)).json();
    if (Array.isArray(cached) && cached[0] && Date.now() - Date.parse(cached[0].fetched_at) < TTL_MIN * 60e3) {
      res.status(200).json({ driver, fetched_at: cached[0].fetched_at, items: cached[0].items, cached: true });
      return;
    }

    const tok = await ebayToken();
    const params = new URLSearchParams({
      q: `${kw[0].keyword} (f1, formula, f2, f3)`, category_ids: '261328', sort: '-price', limit: String(FETCH),
      filter: 'buyingOptions:{FIXED_PRICE},price:[25..],priceCurrency:USD',
    });
    const r = await fetch(`${SEARCH}?${params}`, { headers: { Authorization: `Bearer ${tok}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`eBay search failed (HTTP ${r.status})`);
    const items = (j.itemSummaries || [])
      .filter(it => it.legacyItemId && it.title && !NOT_A_CARD.test(it.title) && it.price && it.price.currency === 'USD')
      .slice(0, KEEP)
      .map(it => ({ title: it.title, price: Number(it.price.value), currency: 'USD',
                    img: bigImage(it.image && it.image.imageUrl), url: `https://www.ebay.com/itm/${it.legacyItemId}` }));
    const fetched_at = new Date().toISOString();
    await sb('f1_ebay_bin?on_conflict=driver_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
                                                   body: JSON.stringify({ driver_id: driver, fetched_at, items }) });
    res.status(200).json({ driver, fetched_at, items });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
