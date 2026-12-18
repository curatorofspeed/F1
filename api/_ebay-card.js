// =============================================================================
//  api/_ebay-card.js (served at /api/ebay-card)  —  "Copies for sale now": live eBay listings of one card
// -----------------------------------------------------------------------------
//  GET /api/ebay-card?driver=antonelli&year=2025&num=CAC-ANT     (or &words=… without a number)
//    → { fetched_at, items: [{ id, title, price, auction, bids, ends_at, img, url }] }
//
//  One search for year + driver + card number (auctions and Buy It Now, card singles),
//  keeping only listings that carry that card number. The page splits them into the same
//  parallel (its compKey rule) and other parallels, and prints the asking range against the
//  sale. Cached an hour per card in f1_ebay_cache; each fresh search takes 1 call from the
//  shared daily budget, so arbitrary parameters can't drain eBay's quota.
// =============================================================================

const E = require('./_ebay');

const TTL_MIN = 60, KEEP = 60;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=900');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }

  const q = req.query || {};
  const driver = String(q.driver || '').toLowerCase();
  const year = String(q.year || '');
  const num = String(q.num || '').toUpperCase().replace(/^#/, '');
  const words = String(q.words || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!/^[a-z0-9-]{2,40}$/.test(driver) || !/^(19|20)\d\d$/.test(year) || (num && !/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(num)) ||
      num.length > 16 || !/^[a-z0-9 ]{0,40}$/.test(words) || (!num && !words)) {
    res.status(400).json({ error: 'need driver, year and a card number (or words)' }); return;
  }
  try {
    const kw = await (await E.sb(`f1_goldin_keywords?driver_id=eq.${driver}&select=keyword`)).json();
    if (!Array.isArray(kw) || !kw.length) { res.status(404).json({ error: 'unknown driver' }); return; }

    const key = `card:${driver}|${year}|${num}|${words}`;
    const cached = await E.cacheGet(key);
    if (cached && Date.now() - cached.at < TTL_MIN * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await E.budget(1))) { res.status(200).json(cached ? { ...cached.data, stale: true } : { items: [] }); return; }

    const j = await E.search({ q: [year, kw[0].keyword, num || words].join(' '), category_ids: '261328', limit: '100' });
    // the card number must really be in the title: "#8" for a plain number, the code itself for "CAC-ANT"
    const has = !num ? () => true : /^\d+$/.test(num)
      ? t => new RegExp(`(#|no\\.?\\s*)0*${num}(?![\\d/])`, 'i').test(t)
      : t => new RegExp(`(^|[^A-Z0-9])${num.replace(/-/g, '[- ]?')}([^A-Z0-9]|$)`, 'i').test(t);
    const items = (j.itemSummaries || []).filter(it => E.usable(it) && it.title.includes(year) && has(it.title)).slice(0, KEEP).map(E.slim);
    const data = { fetched_at: new Date().toISOString(), items };
    await E.cacheSet(key, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
