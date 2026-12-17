// =============================================================================
//  api/ebay-set.js  —  live eBay counts for a set checklist page
// -----------------------------------------------------------------------------
//  GET /api/ebay-set?set=2026-topps-carbon-f1
//    → { fetched_at, total, scanned, complete, kw: { driver_id: keyword },
//        drivers: { driver_id: [listings, lowest Buy It Now $ or 0, eBay "Player/Athlete" count] } }
//
//  One search for the set's name (card singles, auctions and Buy It Now, cheapest first, up to
//  4 pages of 200). Each listing is matched to a driver by title. When a set has more listings
//  than 4 pages hold ("complete": false), eBay's own Player/Athlete breakdown, which covers every
//  match, stands in for the count. The set page turns its "Shop ↗" links into "14 listed · from
//  $8 ↗". Refreshed every 6 hours (up to 4 calls from the shared daily budget).
// =============================================================================

const E = require('./_ebay');

const TTL_MIN = 360, PAGES = 4;
// sibling editions share the base name ("2024 Topps Chrome" also finds Sapphire listings)
const EDITIONS = ['sapphire', 'logofractor'];

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let drivers = null;
async function driverMatchers() {
  if (drivers) return drivers;
  const rows = await (await E.sb('f1_goldin_keywords?select=driver_id,keyword')).json();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  drivers = (Array.isArray(rows) ? rows : []).map(r => ({ id: r.driver_id, kw: norm(r.keyword) }))
    .sort((a, b) => b.kw.length - a.kw.length)
    .map(d => ({ ...d, re: new RegExp(`(?<![a-z])${esc(d.kw)}(?![a-z])`) }));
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
    if (!(await E.budget(PAGES))) { res.status(200).json(cached ? { ...cached.data, stale: true } : { drivers: {} }); return; }

    const year = m[1], words = m[3].replace(/-/g, ' ');
    const skip = EDITIONS.filter(w => !words.includes(w));
    const ms = await driverMatchers();
    const out = {}, kw = {};
    const row = id => out[id] || (out[id] = [0, 0, 0]);
    let total = 0, scanned = 0, complete = false;
    for (let page = 0; page < PAGES; page++) {
      const j = await E.search({ q: `${year} ${words} (f1, formula)`, category_ids: '261328', sort: 'price', limit: '200',
        offset: String(page * 200), ...(page === 0 ? { fieldgroups: 'MATCHING_ITEMS,ASPECT_REFINEMENTS' } : {}) });
      if (page === 0) {
        total = j.total || 0;
        const dist = ((j.refinement && j.refinement.aspectDistributions) || []).find(a => /player|athlete/i.test(a.localizedAspectName || ''));
        for (const v of (dist && dist.aspectValueDistributions) || []) {
          const d = ms.find(x => x.re.test(norm(v.localizedAspectValue)));
          if (d) { row(d.id)[2] += v.matchCount || 0; kw[d.id] = d.kw; }
        }
      }
      const items = j.itemSummaries || [];
      for (const it of items) {
        if (!E.usable(it)) continue;
        const t = norm(it.title);
        if (!t.includes(year) || skip.some(w => t.includes(w))) continue;
        scanned++;
        const d = ms.find(x => x.re.test(t));
        if (!d) continue;
        const r = row(d.id), s = E.slim(it);
        kw[d.id] = d.kw;
        r[0]++;
        if (!s.auction && s.price && (!r[1] || s.price < r[1])) r[1] = s.price;
      }
      if (items.length < 200) { complete = true; break; }
    }
    const data = { fetched_at: new Date().toISOString(), total, scanned, complete, kw, drivers: out };
    await E.cacheSet(key, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
