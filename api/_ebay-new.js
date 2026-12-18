// =============================================================================
//  api/_ebay-new.js (served at /api/ebay-new)  —  "Just listed on eBay": new F1 one-of-ones and autographs
// -----------------------------------------------------------------------------
//  GET /api/ebay-new → { fetched_at, items: [{ id, title, price, auction, bids, ends_at,
//                        listed_at, img, url, driver, kinds: ['one'|'auto'] }] }
//
//  Two newest-first searches (card singles, $100+, auctions and Buy It Now): one-of-ones
//  (SuperFractor, Padparadscha, 1/1, printing plate) and autographs. Each listing is matched
//  to a tracked driver by name; unmatched ones are dropped. Up to 30 of each kind are kept. Refreshed at most every 15 minutes
//  (2 eBay calls from the shared daily budget); the homepage polls it for new arrivals.
// =============================================================================

const E = require('./_ebay');

const TTL_MIN = 15, PER_KIND = 30;
const IS_ONE = /superfractor|padparadscha|printing plate|(^|[^\d])1\/1([^\d]|$)/i;
const IS_AUTO = /\bauto(graph(ed)?)?s?\b|\bsigned\b/i;

let drivers = null;   // [{ id, re }] longest name first, so "Emerson Fittipaldi Jr" beats "Emerson Fittipaldi"
async function driverMatchers() {
  if (drivers) return drivers;
  const rows = await (await E.sb('f1_goldin_keywords?select=driver_id,keyword')).json();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  drivers = (Array.isArray(rows) ? rows : [])
    .sort((a, b) => b.keyword.length - a.keyword.length)
    .map(r => ({ id: r.driver_id, re: new RegExp(`(?<![a-z\\u00c0-\\u024f])${esc(r.keyword.toLowerCase())}(?![a-z\\u00c0-\\u024f])`, 'i') }));
  return drivers;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }
  try {
    const cached = await E.cacheGet('new:feed');
    if (cached && Date.now() - cached.at < TTL_MIN * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await E.budget(2))) { res.status(200).json(cached ? { ...cached.data, stale: true } : { items: [] }); return; }

    const base = { category_ids: '261328', sort: 'newlyListed', limit: '60', filter: 'price:[100..],priceCurrency:USD' };
    const [ones, autos] = await Promise.all([
      E.search({ ...base, q: '(superfractor, padparadscha, 1/1, plate) (f1, formula)' }),
      E.search({ ...base, q: '(auto, autograph, autographed, signed) (f1, formula)' }),
    ]);
    const ms = await driverMatchers();
    const seen = new Map();
    for (const it of [...(ones.itemSummaries || []), ...(autos.itemSummaries || [])]) {
      if (!E.usable(it)) continue;
      const d = ms.find(m => m.re.test(it.title));
      if (!d) continue;
      const kinds = [IS_ONE.test(it.title) && 'one', IS_AUTO.test(it.title) && 'auto'].filter(Boolean);
      if (!kinds.length) continue;
      const s = E.slim(it);
      if (!seen.has(s.id)) seen.set(s.id, { ...s, driver: d.id, kinds });
    }
    // autographs get listed far more often than 1/1s: keep the newest of each kind so both tabs have a full rail
    const all = [...seen.values()].sort((a, b) => Date.parse(b.listed_at || 0) - Date.parse(a.listed_at || 0));
    const pick = new Set([...all.filter(x => x.kinds.includes('one')).slice(0, PER_KIND), ...all.filter(x => x.kinds.includes('auto')).slice(0, PER_KIND)]);
    const items = all.filter(x => pick.has(x));
    const data = { fetched_at: new Date().toISOString(), items };
    await E.cacheSet('new:feed', data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
