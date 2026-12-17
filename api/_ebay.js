// =============================================================================
//  api/_ebay.js  —  shared helpers for the eBay functions (not a route: the leading
//  underscore keeps Vercel from serving it)
// -----------------------------------------------------------------------------
//  - one eBay application token per warm instance (client credentials);
//  - f1_ebay_cache: answers kept per key so the same search isn't repeated;
//  - ebay_budget_take(): a daily call budget every function draws from first
//    (Browse allows 5,000 calls a day; the 6-hourly radar uses ~550 of them);
//  - slim(): the listing fields the site shows. Listing data only, never seller
//    or buyer information.
// =============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EBAY_ID      = (process.env.EBAY_CLIENT_ID || '').trim();
const EBAY_SECRET  = (process.env.EBAY_CLIENT_SECRET || '').trim();

const DAILY_BUDGET = 4200;
const SEARCH = 'https://api.ebay.com/buy/browse/v1/item_summary/search';
// multi-card "pick one" listings, lots, sealed product, breaks and fakes aren't a card you can buy outright
const NOT_A_CARD = /\b(you pick|u-?pick|pick your|pick from|choose your|choose from|select your|complete your set|lot of|lots?\b|team set|hobby box|blaster|mega box|sealed|case break|break spot|random|mystery|repack|reprints?|rp\b|custom|fan made|facsimile|digital|proxy)\b/i;

let token = null, tokenExp = 0;

function missingEnv() {
  return [['SUPABASE_URL', SUPABASE_URL], ['SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY],
          ['EBAY_CLIENT_ID', EBAY_ID], ['EBAY_CLIENT_SECRET', EBAY_SECRET]].filter(x => !x[1]).map(x => x[0]);
}

async function sb(path, opts = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
}

async function budget(n) {
  const r = await sb('rpc/ebay_budget_take', { method: 'POST', body: JSON.stringify({ p_n: n, p_max: DAILY_BUDGET }) });
  return r.ok && (await r.json()) === true;
}

async function cacheGet(key) {
  const rows = await (await sb(`f1_ebay_cache?key=eq.${encodeURIComponent(key)}&select=fetched_at,data`)).json();
  return Array.isArray(rows) && rows[0] ? { at: Date.parse(rows[0].fetched_at), data: rows[0].data } : null;
}

async function cacheSet(key, data) {
  await sb('f1_ebay_cache?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ key, fetched_at: new Date().toISOString(), data }) });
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

async function search(params) {
  const tok = await ebayToken();
  const r = await fetch(`${SEARCH}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${tok}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`eBay search failed (HTTP ${r.status})`);
  return j;
}

const bigImage = u => u ? u.replace('/thumbs/images/', '/images/').replace(/\/s-l\d+\.(jpg|jpeg|png|webp)\b/, '/s-l500.$1') : '';

function slim(it) {
  const auction = (it.buyingOptions || []).includes('AUCTION');
  const p = (auction && it.currentBidPrice) || it.price || {};
  return {
    id: it.legacyItemId || it.itemId,
    title: it.title,
    price: Number(p.value) || 0,
    currency: p.currency || 'USD',
    auction,
    bids: auction ? (it.bidCount || 0) : null,
    ends_at: auction ? (it.itemEndDate || null) : null,
    listed_at: it.itemCreationDate || null,
    img: bigImage(it.image && it.image.imageUrl),
    url: it.legacyItemId ? `https://www.ebay.com/itm/${it.legacyItemId}` : (it.itemWebUrl || '').split('?')[0],
  };
}

const usable = it => it && it.title && (it.legacyItemId || it.itemId) && !NOT_A_CARD.test(it.title) &&
  ((it.currentBidPrice && it.currentBidPrice.currency === 'USD') || (it.price && it.price.currency === 'USD'));

module.exports = { missingEnv, sb, budget, cacheGet, cacheSet, search, slim, usable, bigImage, NOT_A_CARD };
