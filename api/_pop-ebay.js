// =============================================================================
//  api/_pop-ebay.js (served at /api/ebay-pop)  —  live eBay auctions for Pop Card Index (popcardindex.com)
// -----------------------------------------------------------------------------
//  GET /api/ebay-pop?key=starwars
//    → { key, total, pages, fetched_at, items: [{ id, title, price, currency, auction,
//        bids, ends_at, listed_at, img, url }] }
//  GET /api/ebay-pop?key=new
//    → { key, partial, fetched_at, items: [...same fields, newest listed first] }
//
//  Pop Card Index's live-auction feed (its api/live.js) reads eBay through here because this
//  project already holds the eBay keys, the token cache and the shared daily call budget.
//
//  Fixed searches only (a franchise key, never free text), so nobody can spend the budget on
//  searches of their own. Each key is one search, swept page by page: every auction at $20+ in
//  the card-singles category, closing soonest first. Only ~10-20% of them have a bid, so all
//  pages are read and only listings with bids are kept.
//
//  key=new is Pop's "1/1s & Autos just listed" rail: three newest-first searches for one-of-ones and
//  autographs listed at $100+ (auctions and Buy It Now), the way F1's own /api/ebay-new works. Pop's
//  api/live.js?feed=new matches each listing to its characters. Kept 15 minutes (3 calls a refresh,
//  at most ~290 a day).
//
//  Quota: a sweep costs one call per 200 listings (~59 calls for all five keys in Dec 2026) and
//  is kept an hour in f1_ebay_cache, so Pop's sweeps cost at most ~1,400 calls a day. Calls draw on the
//  shared budget (ebay_budget_take) with a lower ceiling than F1's own functions (3,000 against
//  4,200), so the F1 site always keeps its share.
//
//  Listing data only (title, price, photo, link); no seller or buyer information.
// =============================================================================

const E = require('./_ebay');

const POP = {
  starwars: { q: 'star wars', cat: '183050' },                       // Non-Sport Trading Card Singles
  marvel:   { q: 'marvel', cat: '183050' },
  disney:   { q: '(disney, pixar)', cat: '183050' },
  lorcana:  { q: 'lorcana', cat: '183454' },                         // CCG Individual Cards
  movies:   { q: '(harry potter, lord of the rings, jurassic park, jurassic world, marilyn monroe, bruce lee)', cat: '183050' },
};
const TTL_MIN = 60, POP_BUDGET = 3000, LIMIT = 200, MAX_PAGES = 30, PARALLEL = 8;

// "just listed": eBay keeps a search query to 100 characters and one category, so the franchises are
// split this way (one-of-ones barely exist outside the big three; Lorcana cards sit in their own category)
const NEW = [
  { q: '(superfractor, padparadscha, 1/1, printing plate) (star wars, marvel, disney, pixar)', cat: '183050' },
  { q: '(auto, autograph, signed) (star wars, marvel, disney, pixar, potter, jurassic, monroe, bruce lee)', cat: '183050' },
  { q: '(signed, autograph, auto, 1/1) lorcana', cat: '183454' },
];
const NEW_TTL_MIN = 15;

const take = async n => {
  const r = await E.sb('rpc/ebay_budget_take', { method: 'POST', body: JSON.stringify({ p_n: n, p_max: POP_BUDGET }) });
  return r.ok && (await r.json()) === true;
};

async function sweep(key) {
  const base = { q: POP[key].q, category_ids: POP[key].cat, sort: 'endingSoonest', limit: String(LIMIT),
                 filter: 'buyingOptions:{AUCTION},price:[20..],priceCurrency:USD' };
  const first = await E.search({ ...base, offset: '0' });
  const total = first.total || 0;
  const pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(total / LIMIT)));
  const got = [first];
  let partial = false;
  if (pages > 1) {
    if (await take(pages - 1)) {
      const todo = Array.from({ length: pages - 1 }, (_, i) => i + 1);
      await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, async () => {
        while (todo.length) {
          const p = todo.shift();
          try { got.push(await E.search({ ...base, offset: String(p * LIMIT) })); } catch (e) { partial = true; }
        }
      }));
    } else partial = true;
  }
  const seen = new Map();
  for (const j of got) {
    for (const it of j.itemSummaries || []) {
      if (!E.usable(it)) continue;
      const s = E.slim(it);
      if (s.auction && s.bids > 0 && !seen.has(s.id)) seen.set(s.id, s);
    }
  }
  return { key, total, pages, partial, fetched_at: new Date().toISOString(),
           items: [...seen.values()].sort((a, b) => Date.parse(a.ends_at || 0) - Date.parse(b.ends_at || 0)) };
}

async function newest() {
  const got = await Promise.allSettled(NEW.map(s => E.search({ q: s.q, category_ids: s.cat, sort: 'newlyListed', limit: String(LIMIT),
                                                                filter: 'price:[100..],priceCurrency:USD' })));
  if (!got.some(g => g.status === 'fulfilled')) throw got[0].reason;
  const seen = new Map();
  for (const g of got) {
    for (const it of (g.status === 'fulfilled' && g.value.itemSummaries) || []) {
      if (!E.usable(it)) continue;
      const s = E.slim(it);
      if (!seen.has(s.id)) seen.set(s.id, s);
    }
  }
  return { key: 'new', partial: got.some(g => g.status !== 'fulfilled'), fetched_at: new Date().toISOString(),
           items: [...seen.values()].sort((a, b) => Date.parse(b.listed_at || 0) - Date.parse(a.listed_at || 0)) };
}

module.exports = async (req, res) => {
  const key = String((req.query || {}).key || '');
  const isNew = key === 'new';
  if (!POP[key] && !isNew) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(400).json({ error: 'unknown search', keys: [...Object.keys(POP), 'new'] });
    return;
  }
  res.setHeader('Cache-Control', isNew ? 'public, s-maxage=120, stale-while-revalidate=300' : 'public, s-maxage=300, stale-while-revalidate=1800');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }
  const ck = `pop:${key}`;
  try {
    const cached = await E.cacheGet(ck);
    if (cached && Date.now() - cached.at < (isNew ? NEW_TTL_MIN : TTL_MIN) * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await take(isNew ? NEW.length : 1))) {
      res.status(200).json(cached ? { ...cached.data, stale: true } : { key, total: 0, pages: 0, items: [], over_budget: true });
      return;
    }
    const data = isNew ? await newest() : await sweep(key);
    await E.cacheSet(ck, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 200) });
  }
};
