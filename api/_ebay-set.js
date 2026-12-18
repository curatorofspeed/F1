// =============================================================================
//  api/_ebay-set.js (served at /api/ebay-set)  —  live eBay counts for a set checklist page
// -----------------------------------------------------------------------------
//  GET /api/ebay-set?set=2026-topps-carbon-f1
//    → { fetched_at, total, scanned, complete, kw: { driver_id: keyword (all drivers) },
//        drivers: { driver_id: [listings, lowest Buy It Now $ or 0] } }
//  One search for the set's name (card singles, auctions and Buy It Now, cheapest first, up to
//  4 pages of 200), each listing matched to a driver by title. Exact when the set fits in those
//  pages ("complete": true). Cached 6 hours.
//
//  GET /api/ebay-set?set=2024-topps-chrome-f1&ids=verstappen,hamilton,…
//    → { drivers: { driver_id: [listings, lowest Buy It Now $ or 0] } }
//  For sets too big for one scan (2024 Chrome has ~35,000 listings): one search per driver
//  ("2024 topps chrome (f1, formula) verstappen") gives eBay's count and the cheapest Buy It
//  Now. Each driver is cached on its own for 24 hours, so any mix of drivers reuses earlier
//  answers and no request can cost more than one call per driver per set per day.
//
//  Every fresh eBay call is first drawn from the shared daily budget.
// =============================================================================

const E = require('./_ebay');

const SCAN_TTL = 6 * 3600e3, DRIVER_TTL = 24 * 3600e3, PAGES = 4, PARALLEL = 8;
// sibling editions share the base name ("2024 Topps Chrome" also finds Sapphire listings)
const EDITIONS = ['sapphire', 'logofractor'];

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let drivers = null;
async function driverMatchers() {
  if (drivers) return drivers;
  const rows = await (await E.sb('f1_goldin_keywords?select=driver_id,keyword')).json();
  drivers = (Array.isArray(rows) ? rows : []).map(r => ({ id: r.driver_id, kw: norm(r.keyword) }))
    .sort((a, b) => b.kw.length - a.kw.length)
    .map(d => ({ ...d, re: new RegExp(`(?<![a-z])${rx(d.kw)}(?![a-z])`) }));
  return drivers;
}

// up to n searches at a time; a failed one is left out (and not cached)
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const it = items[i++]; try { out.push(await fn(it)); } catch (e) { /* skip */ } }
  }));
  return out;
}

async function scan(set, year, words, skip, ms) {
  const key = `set:${set}`;
  const cached = await E.cacheGet(key);
  if (cached && Date.now() - cached.at < SCAN_TTL) return { ...cached.data, cached: true };
  if (!(await E.budget(PAGES))) return cached ? { ...cached.data, stale: true } : { drivers: {} };
  const out = {};
  let total = 0, scanned = 0, complete = false;
  for (let page = 0; page < PAGES; page++) {
    const j = await E.search({ q: `${year} ${words} (f1, formula)`, category_ids: '261328', sort: 'price', limit: '200', offset: String(page * 200) });
    if (page === 0) total = j.total || 0;
    const items = j.itemSummaries || [];
    for (const it of items) {
      if (!E.usable(it)) continue;
      const t = norm(it.title);
      if (!t.includes(year) || skip.some(w => t.includes(w))) continue;
      scanned++;
      const d = ms.find(x => x.re.test(t));
      if (!d) continue;
      const r = out[d.id] || (out[d.id] = [0, 0]), s = E.slim(it);
      r[0]++;
      if (!s.auction && s.price && (!r[1] || s.price < r[1])) r[1] = s.price;
    }
    if (items.length < 200) { complete = true; break; }
  }
  const data = { fetched_at: new Date().toISOString(), total, scanned, complete, drivers: out };
  await E.cacheSet(key, data);
  return data;
}

async function perDriver(set, year, words, skip, want, ms) {
  const prefix = `setdrv:${set}|`;
  const rows = await (await E.sb(`f1_ebay_cache?key=like.${encodeURIComponent(prefix)}*&select=key,fetched_at,data`)).json();
  const have = {};
  for (const r of Array.isArray(rows) ? rows : []) have[r.key.slice(prefix.length)] = { at: Date.parse(r.fetched_at), data: r.data };
  const need = want.filter(d => !have[d.id] || Date.now() - have[d.id].at >= DRIVER_TTL);
  let got = [];
  if (need.length && (await E.budget(need.length))) {
    got = await pool(need, PARALLEL, async d => {
      const j = await E.search({ q: `${year} ${words} (f1, formula) ${d.kw}`, category_ids: '261328', sort: 'price', limit: '50' });
      const bin = (j.itemSummaries || []).find(it => {
        if (!E.usable(it) || (it.buyingOptions || []).includes('AUCTION')) return false;
        const t = norm(it.title);
        return t.includes(year) && d.re.test(t) && !skip.some(w => t.includes(w));
      });
      return [d.id, [j.total || 0, bin ? E.slim(bin).price : 0]];
    });
    if (got.length) {
      const now = new Date().toISOString();
      await E.sb('f1_ebay_cache?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(got.map(([id, v]) => ({ key: prefix + id, fetched_at: now, data: v }))) });
    }
  }
  const out = {};
  for (const d of want) if (have[d.id]) out[d.id] = have[d.id].data;
  for (const [id, v] of got) out[id] = v;
  return { fetched_at: new Date().toISOString(), drivers: out };
}

module.exports = async (req, res) => {
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }

  const q = req.query || {};
  const set = String(q.set || '').toLowerCase();
  const m = set.match(/^((19|20)\d\d)-([a-z0-9-]{3,60})-f1$/);
  const ids = String(q.ids || '').toLowerCase();
  if (!m || (ids && !/^[a-z0-9-]+(,[a-z0-9-]+){0,59}$/.test(ids))) {
    res.status(400).json({ error: 'set slug like 2026-topps-carbon-f1 required; ids are driver ids, comma-separated' }); return;
  }
  try {
    const year = m[1], words = m[3].replace(/-/g, ' ');
    const skip = EDITIONS.filter(w => !words.includes(w));
    const ms = await driverMatchers();
    if (!ids) {
      const data = await scan(set, year, words, skip, ms);
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
      res.status(200).json({ ...data, kw: Object.fromEntries(ms.map(d => [d.id, d.kw])) });
      return;
    }
    // per-driver counts only for sets one scan can't cover
    const s = await E.cacheGet(`set:${set}`);
    if (!s || s.data.complete !== false) { res.status(409).json({ error: 'per-driver counts are for big sets; load the set first' }); return; }
    const want = [...new Set(ids.split(','))].map(id => ms.find(d => d.id === id)).filter(Boolean);
    const data = await perDriver(set, year, words, skip, want, ms);
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 120) });
  }
};
