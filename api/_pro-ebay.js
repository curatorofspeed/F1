// =============================================================================
//  api/_pro-ebay.js (served at /api/ebay-pro)  —  live eBay auctions for Pro Card Index (procardindex.com)
// -----------------------------------------------------------------------------
//  GET /api/ebay-pro?key=s1|s2|s3|s4
//    → { key, total, pages, fetched_at, items: [{ id, title, price, currency, auction,
//        bids, ends_at, listed_at, img, url }] }
//  GET /api/ebay-pro?key=new
//    → { key, partial, fetched_at, items: [...same fields, newest listed first] }
//  GET /api/ebay-pro?key=bb1 | all-football | new-basketball ...  the other searches (api/_pro-ebay-groups.json):
//    three or four player groups a sport (bb basketball, mb baseball, fb football, hk hockey, cb combat sports),
//    "all-<sport>" (every auction of the sport at $50+ with 3+ bids) and a "just listed" search a sport
//
//  Same design as api/_pop-ebay.js (Pop Card Index): this project holds the eBay keys, the token cache and
//  the shared daily call budget, so Pro Card Index's api/live.js reads eBay through here.
//
//  Fixed searches only (a player group, never free text). Each key is one search of soccer players'
//  names in Sports Trading Card Singles, auctions at $20+, closing soonest first. Only the first
//  MAX_PAGES pages are read (the auctions ending soonest, which is what the site shows) and only
//  listings with bids are kept.
//
//  Quota: soccer's 4 keys x 10 pages every 2 hours (~480 calls a day) plus "new" (2 calls every
//  15 minutes, ~190 a day); each other sport 2 keys x 3 pages every 4 hours plus its "new" (2 calls an
//  hour): ~84 a day a sport. Calls draw on the shared budget (ebay_budget_take) with the lowest ceiling
//  of the three sites (2,600 against Pop's 3,000 and F1's 4,200), so F1 and Pop always keep their share.
//
//  Listing data only (title, price, photo, link); no seller or buyer information.
// =============================================================================

const E = require('./_ebay');

// eBay keeps a query to 100 characters, so the tracked players are split into four groups
const POP = {
  s1: { q: '(yamal, bellingham, mbappe, haaland, vinicius, wirtz, pedri, pulisic, musiala)', cat: '261328' },   // Sports Trading Card Singles
  s2: { q: '(saka, foden, cole palmer, lautaro, rodrygo, harry kane, valverde, gavi, alphonso davies)', cat: '261328' },
  s3: { q: '(endrick, mainoo, estevao, cubarsi, doue, santiago gimenez)', cat: '261328' },
  s4: { q: '(messi, cristiano ronaldo, neymar, modric, zlatan, iniesta, xavi, luis suarez, aguero)', cat: '261328' },
};
const TTL_MIN = 120, POP_BUDGET = 2600, LIMIT = 200, MAX_PAGES = 10, PARALLEL = 8;
/* the other sports' searches (Pro Card Index writes them with tools/ebay_groups.js): each key may set its own
   pages and ttl (minutes); "new" holds each sport's just-listed searches */
const GROUPS = require('./_pro-ebay-groups.json');
const KEYS = { ...POP, ...(GROUPS.keys || {}) };

// "just listed": the sport's 200 newest one-of-ones and 200 newest autographs at $100+, whoever is on the card.
// Pro Card Index keeps the ones of players it tracks (about 550: far more than fit eBay's 100-character queries)
const NEW = [
  { q: '(superfractor, 1/1, printing plate)', cat: '261328', aspect: 'Sport:{Soccer}' },
  { q: '(auto, autograph, signed)', cat: '261328', aspect: 'Sport:{Soccer}' },
];
const NEW_TTL_MIN = 15;
const NEW_BY_KEY = { new: NEW, ...Object.fromEntries(Object.entries(GROUPS.new || {}).map(([sport, list]) => ['new-' + sport, list])) };
const NEW_TTL_BY_KEY = k => k === 'new' ? NEW_TTL_MIN : (GROUPS.newTtl || 60);

const take = async n => {
  const r = await E.sb('rpc/ebay_budget_take', { method: 'POST', body: JSON.stringify({ p_n: n, p_max: POP_BUDGET }) });
  return r.ok && (await r.json()) === true;
};

async function sweep(key) {
  /* "all-<sport>" keys have no names: every auction of the sport with real bidding (their own filter), so Pro Card Index
     can match any player it tracks, not only the ones that fit a 100-character query */
  const base = { ...(KEYS[key].q ? { q: KEYS[key].q } : {}), category_ids: KEYS[key].cat, sort: 'endingSoonest', limit: String(LIMIT),
                 filter: KEYS[key].filter || 'buyingOptions:{AUCTION},price:[20..],priceCurrency:USD' };
  /* the other sports' searches keep to their own sport (eBay's Sport aspect), so a hockey "matthews" never brings Clay Matthews */
  if (KEYS[key].aspect) base.aspect_filter = `categoryId:${KEYS[key].cat},${KEYS[key].aspect}`;
  const first = await E.search({ ...base, offset: '0' });
  const total = first.total || 0;
  const pages = Math.min(KEYS[key].pages || MAX_PAGES, Math.max(1, Math.ceil(total / LIMIT)));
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

async function newest(key) {
  const got = await Promise.allSettled(NEW_BY_KEY[key].map(s => E.search({ q: s.q, category_ids: s.cat, sort: 'newlyListed', limit: String(LIMIT),
                                                                filter: 'price:[100..],priceCurrency:USD',
                                                                ...(s.aspect ? { aspect_filter: `categoryId:${s.cat},${s.aspect}` } : {}) })));
  if (!got.some(g => g.status === 'fulfilled')) throw got[0].reason;
  const seen = new Map();
  for (const g of got) {
    for (const it of (g.status === 'fulfilled' && g.value.itemSummaries) || []) {
      if (!E.usable(it)) continue;
      const s = E.slim(it);
      if (!seen.has(s.id)) seen.set(s.id, s);
    }
  }
  return { key, partial: got.some(g => g.status !== 'fulfilled'), fetched_at: new Date().toISOString(),
           items: [...seen.values()].sort((a, b) => Date.parse(b.listed_at || 0) - Date.parse(a.listed_at || 0)) };
}

module.exports = async (req, res) => {
  const key = String((req.query || {}).key || '');
  const isNew = !!NEW_BY_KEY[key];
  if (!KEYS[key] && !isNew) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(400).json({ error: 'unknown search', keys: [...Object.keys(KEYS), ...Object.keys(NEW_BY_KEY)] });
    return;
  }
  res.setHeader('Cache-Control', isNew ? 'public, s-maxage=120, stale-while-revalidate=300' : 'public, s-maxage=300, stale-while-revalidate=1800');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }
  const ck = `pro:${key}`;
  try {
    const cached = await E.cacheGet(ck);
    if (cached && Date.now() - cached.at < (isNew ? NEW_TTL_BY_KEY(key) : (KEYS[key].ttl || TTL_MIN)) * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await take(isNew ? NEW_BY_KEY[key].length : 1))) {
      res.status(200).json(cached ? { ...cached.data, stale: true } : { key, total: 0, pages: 0, items: [], over_budget: true });
      return;
    }
    const data = isNew ? await newest(key) : await sweep(key);
    await E.cacheSet(ck, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 200) });
  }
};
