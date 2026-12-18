// =============================================================================
//  api/ebay-pop.js  —  live eBay auctions for Pop Card Index (popcardindex.com)
// -----------------------------------------------------------------------------
//  GET /api/ebay-pop?key=starwars&sort=ending&page=0
//    → { key, sort, page, total, fetched_at, items: [{ id, title, price, currency, auction,
//        bids, ends_at, listed_at, img, url }] }
//
//  Pop Card Index's live-auction feed (its api/live.js) reads eBay through here because this
//  project already holds the eBay keys, the token cache and the shared daily call budget.
//
//  Fixed searches only — a franchise key, a sort and a page, never free text — so nobody can
//  spend the budget on searches of their own:
//   - key:  starwars | marvel | disney | lorcana | movies (see POP below)
//   - sort: ending (closing soonest) | top (highest current bid first)
//   - page: 0-2, 200 auctions each, current bid $20+
//  Each answer is kept 30 minutes in f1_ebay_cache, so a search costs at most 48 calls a day.
//  Calls draw on the shared budget (ebay_budget_take) with a lower ceiling than F1's own
//  functions (3,000 against 4,200), so the F1 site always keeps its share.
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
const SORTS = { ending: 'endingSoonest', top: '-price' };
const TTL_MIN = 30, POP_BUDGET = 3000, LIMIT = 200, PAGES = 3;

module.exports = async (req, res) => {
  const q = req.query || {};
  const key = String(q.key || ''), sort = String(q.sort || 'ending'), page = Number(q.page || 0);
  if (!POP[key] || !SORTS[sort] || !Number.isInteger(page) || page < 0 || page >= PAGES) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(400).json({ error: 'unknown search', keys: Object.keys(POP), sorts: Object.keys(SORTS), pages: PAGES });
    return;
  }
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }
  const ck = `pop:${key}:${sort}:${page}`;
  try {
    const cached = await E.cacheGet(ck);
    if (cached && Date.now() - cached.at < TTL_MIN * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    const r = await E.sb('rpc/ebay_budget_take', { method: 'POST', body: JSON.stringify({ p_n: 1, p_max: POP_BUDGET }) });
    if (!(r.ok && (await r.json()) === true)) {
      res.status(200).json(cached ? { ...cached.data, stale: true } : { key, sort, page, total: 0, items: [], over_budget: true });
      return;
    }
    const j = await E.search({
      q: POP[key].q, category_ids: POP[key].cat, sort: SORTS[sort], limit: String(LIMIT), offset: String(page * LIMIT),
      filter: 'buyingOptions:{AUCTION},price:[20..],priceCurrency:USD',
    });
    const items = (j.itemSummaries || []).filter(E.usable).map(E.slim).filter(x => x.auction);
    const data = { key, sort, page, total: j.total || 0, fetched_at: new Date().toISOString(), items };
    await E.cacheSet(ck, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 200) });
  }
};
