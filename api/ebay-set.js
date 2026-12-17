// =============================================================================
//  api/ebay-set.js  —  live eBay counts for a set checklist page
// -----------------------------------------------------------------------------
//  GET /api/ebay-set?set=2026-topps-carbon-f1
//    → { fetched_at, total, scanned, kws: [driver keywords seen], by: { key: [listings, lowest $] } }
//  keys: "12|lindblad" (card #12 of that driver), "|lindblad" (any of that driver's cards in the
//  set), "BR-AS" (a set code, e.g. an insert or autograph), "12" (card number alone).
//
//  One search for the set's name (card singles, auctions and Buy It Now, lowest price first,
//  up to 4 pages of 200). Each listing is matched to a driver and its "#" card number. The set
//  page turns its "Shop ↗" links into "14 listed · from $8 ↗". Refreshed every 6 hours (up to
//  4 calls from the shared daily budget).
// =============================================================================

const E = require('./_ebay');

const TTL_MIN = 360, PAGES = 4;

let drivers = null;
async function driverMatchers() {
  if (drivers) return drivers;
  const rows = await (await E.sb('f1_goldin_keywords?select=keyword')).json();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  drivers = (Array.isArray(rows) ? rows : []).map(r => r.keyword.toLowerCase()).sort((a, b) => b.length - a.length)
    .map(kw => ({ kw, re: new RegExp(`(?<![a-z\\u00c0-\\u024f])${esc(kw)}(?![a-z\\u00c0-\\u024f])`, 'i') }));
  return drivers;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }

  const set = String((req.query && req.query.set) || '').toLowerCase();
  const m = set.match(/^((19|20)\d\d)-([a-z0-9-]{3,60})-f1$/);
  if (!m) { res.status(400).json({ error: 'set slug like 2026-topps-carbon-f1 required' }); return; }
  try {
    const key = `set:${set}`;
    const cached = await E.cacheGet(key);
    if (cached && Date.now() - cached.at < TTL_MIN * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await E.budget(PAGES))) { res.status(200).json(cached ? { ...cached.data, stale: true } : { by: {} }); return; }

    const q = `${m[1]} ${m[3].replace(/-/g, ' ')} (f1, formula)`;
    const ms = await driverMatchers();
    const by = {}, kws = new Set();
    const add = (k, price) => { const v = by[k] || (by[k] = [0, price]); v[0]++; if (price && (price < v[1] || !v[1])) v[1] = price; };
    let total = 0, scanned = 0;
    for (let page = 0; page < PAGES; page++) {
      const j = await E.search({ q, category_ids: '261328', sort: 'price', limit: '200', offset: String(page * 200) });
      total = j.total || total;
      const items = j.itemSummaries || [];
      for (const it of items) {
        if (!E.usable(it) || !it.title.includes(m[1])) continue;
        scanned++;
        const s = E.slim(it);
        const d = ms.find(x => x.re.test(it.title));
        const num = ((it.title.match(/#\s?([A-Z0-9]+(?:-[A-Z0-9]+)*)/i) || [])[1] || '').toUpperCase();
        if (d) { kws.add(d.kw); add(`|${d.kw}`, s.price); if (num) add(`${num}|${d.kw}`, s.price); }
        if (num) add(num, s.price);
      }
      if (items.length < 200) break;
    }
    const data = { fetched_at: new Date().toISOString(), total, scanned, kws: [...kws], by };
    await E.cacheSet(key, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
