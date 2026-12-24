// =============================================================================
//  api/_holo-ebay.js (served at /api/ebay-holo)  —  live eBay auctions for Holo Card Index (holocardindex.com)
// -----------------------------------------------------------------------------
//  GET /api/ebay-holo?key=p1..p7 (Pokémon) | h1..h18 (Pokémon by name, until Holo has moved to the p keys) | o1..o8 (One Piece, holocardindex.com/one-piece/) | m1..m8 (Magic, /magic/) | y1..y8 (Yu-Gi-Oh!, /yugioh/)
//    → { key, total, pages, partial, fetched_at, items: [{ id, title, price, currency, auction, bids, ends_at,
//        listed_at, img, url }] }
//
//  Same design as api/_pro-ebay.js: this project holds the eBay keys, the token cache and the shared daily call
//  budget, so Holo Card Index's api/live.js reads eBay through here.
//
//  Fixed searches only. Each key is "pokemon" plus a group of the Pokémon / trainers Holo follows (eBay keeps a
//  query to 100 characters; groups sized by how much each one trades, Pikachu and Charizard on their own) in CCG
//  Individual Cards (183454), auctions at $50+, closing soonest first. Only the first MAX_PAGES pages are read (10 for
//  Pikachu and Charizard, ~3,500 and ~2,300 such auctions at a time) and only listings with bids are kept.
//  The groups mirror HoloIndex/tools/data/pokemon.json: change both together. The o keys are "one piece" plus groups of
//  the One Piece characters in HoloIndex/tools/data/onepiece.json (Luffy on his own), same category and rules.
//
//  Quota: at most 16 keys x 4 pages + 2 x 10 every 3 hours (~670 calls a day when the site is busy), plus One Piece's
//  7 x 4 + 1 x 6 (~270), plus Magic's and Yu-Gi-Oh!'s 8 keys each at 1-3 pages (~280). Calls draw on the
//  shared daily budget (ebay_budget_take) with a ceiling of 2,800: on a heavy day Pro stops at 2,600 and Holo at
//  2,800, so Pop (3,000) and F1 (4,200) always keep their share of eBay's 5,000.
//
//  Listing data only (title, price, photo, link); no seller or buyer information.
// =============================================================================

const E = require('./_ebay');

const HOLO = {
  // Pokémon: Holo follows every one of them, so these read the whole category one price band at a time and ask eBay only
  // for auctions that have a bid (the h keys below asked by name and threw the lots without bids away)
  p1: { q: 'pokemon', cat: '183454', price: '50..60', bids: 1, pages: 10 },
  p2: { q: 'pokemon', cat: '183454', price: '60.01..75', bids: 1, pages: 10 },
  p3: { q: 'pokemon', cat: '183454', price: '75.01..100', bids: 1, pages: 10 },
  p4: { q: 'pokemon', cat: '183454', price: '100.01..150', bids: 1, pages: 10 },
  p5: { q: 'pokemon', cat: '183454', price: '150.01..250', bids: 1, pages: 10 },
  p6: { q: 'pokemon', cat: '183454', price: '250.01..500', bids: 1, pages: 10 },
  p7: { q: 'pokemon', cat: '183454', price: '500.01..', bids: 1, pages: 10 },
  h1: { q: 'pokemon pikachu', cat: '183454', pages: 10 },
  h2: { q: 'pokemon (charizard, charmander)', cat: '183454', pages: 10 },
  h3: { q: 'pokemon (gengar, blastoise, dragonite, eternatus)', cat: '183454' },
  h4: { q: 'pokemon (umbreon, mewtwo, venusaur, sabrina)', cat: '183454' },
  h5: { q: 'pokemon (gyarados, mew, lugia, rayquaza, decidueye)', cat: '183454' },
  h6: { q: 'pokemon (raichu, zapdos, alakazam, snorlax, vaporeon)', cat: '183454' },
  h7: { q: 'pokemon (moltres, machamp, tyranitar, eevee, espeon, zacian)', cat: '183454' },
  h8: { q: 'pokemon (flareon, articuno, squirtle, magikarp, jolteon, ninetales, acerola)', cat: '183454' },
  h9: { q: 'pokemon (suicune, giratina, typhlosion, celebi, ditto, arcanine, clefairy)', cat: '183454' },
  h10: { q: 'pokemon (gardevoir, ho-oh, bulbasaur, raikou, entei, scizor, lapras, togekiss)', cat: '183454' },
  h11: { q: 'pokemon (feraligatr, slowpoke, kyogre, garchomp, greninja, groudon, latias, yveltal)', cat: '183454' },
  h12: { q: 'pokemon (reshiram, metagross, psyduck, ampharos, arceus, blaziken, lillie, scyther)', cat: '183454' },
  h13: { q: 'pokemon (lucario, togepi, victini, jigglypuff, jirachi, meganium, shaymin, sceptile, mimikyu)', cat: '183454' },
  h14: { q: 'pokemon (milotic, absol, leafeon, glaceon, sylveon, iono, misty, salamence, kyurem)', cat: '183454' },
  h15: { q: 'pokemon (marnie, dialga, marshadow, hydreigon, palkia, swampert, solgaleo, latios, infernape, erika)', cat: '183454' },
  h16: { q: 'pokemon (darkrai, xerneas, genesect, cynthia, calyrex, zekrom, zoroark, dragapult, deoxys, miraidon)', cat: '183454' },
  h17: { q: 'pokemon (terapagos, zamazenta, serena, koraidon, lusamine, lycanroc, necrozma, meowscarada, lunala)', cat: '183454' },
  h18: { q: 'pokemon (gholdengo, ogerpon, penny, cinderace, pecharunt, nemona, mudkip)', cat: '183454' },
  o1: { q: 'one piece luffy', cat: '183454', pages: 6 },
  o2: { q: 'one piece (shanks, zoro, nami, robin)', cat: '183454' },
  o3: { q: 'one piece (ace, sabo, law, hancock, yamato, uta, sanji)', cat: '183454' },
  o4: { q: 'one piece (chopper, usopp, franky, brook, jinbe, buggy, kaido, bonney)', cat: '183454' },
  o5: { q: 'one piece (teach, blackbeard, whitebeard, newgate, linlin, katakuri, pudding, kid)', cat: '183454' },
  o6: { q: 'one piece (mihawk, crocodile, doflamingo, koby, garp, kuzan, sakazuki, borsalino, marco)', cat: '183454' },
  o7: { q: 'one piece (roger, rayleigh, xebec, oden, enel, shirahoshi, rebecca, carrot, perona, vivi)', cat: '183454' },
  o8: { q: 'one piece (smoker, tashigi, lucci, vegapunk, moria, kuma, killer, dragon, koala, reiju)', cat: '183454' },
  // Magic (holocardindex.com/magic/): CCG Individual Cards like Pokémon (the Browse API ignores the old MTG category
  // 38292), "mtg" or "magic" plus the cards in HoloIndex/tools/data/magic.json by their most distinctive words
  // (Holo's matcher keeps only the followed cards)
  m1: { q: '(mtg, magic) black lotus', cat: '183454', pages: 2 },
  m2: { q: '(mtg, magic) mox (pearl, sapphire, jet, ruby, emerald, diamond)', cat: '183454', pages: 3 },
  m3: { q: '(mtg, magic) (ancestral, timetwister, alexandria, bazaar, tabernacle, juzam, candelabra, workshop)', cat: '183454', pages: 2 },
  m4: { q: 'mtg (underground, volcanic, tropical, tundra, bayou, badlands, plateau, savannah, scrubland, taiga)', cat: '183454', pages: 2 },
  m5: { q: '(mtg, magic) (cradle, monolith, moat, drain, necropotence, imperial, chaos, wheel, walk)', cat: '183454', pages: 2 },
  m6: { q: '(mtg, magic) (ring, jace, ragavan, sheoldred, bowmasters, liliana, elesh, atraxa, ugin)', cat: '183454' },
  m7: { q: 'mtg (doubling, smothering, rhystic, crypt, demonic, cyclonic, will, plowshares, counterspell)', cat: '183454', pages: 2 },
  m8: { q: '(mtg, magic) (birds, bolt, ritual, wrath, shivan, serra, pit, sengir, llanowar, mahamoti, lion)', cat: '183454', pages: 2 },
  // Yu-Gi-Oh! (holocardindex.com/yugioh/): "yugioh" plus the cards in HoloIndex/tools/data/yugioh.json by their most
  // distinctive words, CCG Individual Cards like the rest (Holo's matcher keeps only the followed cards)
  y1: { q: 'yugioh blue eyes white dragon', cat: '183454', pages: 3 },
  y2: { q: 'yugioh dark magician', cat: '183454', pages: 3 },
  y3: { q: 'yugioh (red-eyes, exodia, forbidden, kuriboh, jinzo, summoned, gaia, luster, envoy, emperor)', cat: '183454', pages: 2 },
  y4: { q: 'yugioh (slifer, obelisk, ra, ultimate, paladin, relinquished, restrict, buster, skull, chaos)', cat: '183454', pages: 2 },
  y5: { q: 'yugioh (reborn, greed, raigeki, heart, mirror, cylinder, sanctity, virus, sarcophagus, orichalcos)', cat: '183454', pages: 2 },
  y6: { q: 'yugioh (volstgalph, stein, doomcaliber, librarian, mechanicalchacer, necroface, vice, duster)', cat: '183454' },
  y7: { q: 'yugioh (stardust, fairy, majestic, rose, archfiend, neos, cyber, chimeratech, eatos, formula)', cat: '183454', pages: 2 },
  y8: { q: 'yugioh (utopia, ash, accesscode, alternative, morphing, injection, yata, tri-horned, wizard)', cat: '183454', pages: 2 }
};
const TTL_MIN = 180, HOLO_BUDGET = 2800, LIMIT = 200, MAX_PAGES = 4, PARALLEL = 4;

const take = async n => {
  const r = await E.sb('rpc/ebay_budget_take', { method: 'POST', body: JSON.stringify({ p_n: n, p_max: HOLO_BUDGET }) });
  return r.ok && (await r.json()) === true;
};

async function sweep(key) {
  const K = HOLO[key];
  const base = { q: K.q, category_ids: K.cat, sort: 'endingSoonest', limit: String(LIMIT),
                 filter: `buyingOptions:{AUCTION},price:[${K.price || '50..'}],priceCurrency:USD${K.bids ? `,bidCount:[${K.bids}..]` : ''}` };
  const first = await E.search({ ...base, offset: '0' });
  const total = first.total || 0;
  const pages = Math.min(HOLO[key].pages || MAX_PAGES, Math.max(1, Math.ceil(total / LIMIT)));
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

module.exports = async (req, res) => {
  const key = String((req.query || {}).key || '');
  if (!HOLO[key]) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(400).json({ error: 'unknown search', keys: Object.keys(HOLO) });
    return;
  }
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
  const missing = E.missingEnv();
  if (missing.length) { res.setHeader('Cache-Control', 'no-store'); res.status(503).json({ error: 'not configured', missing }); return; }
  const ck = `holo:${key}`;
  try {
    const cached = await E.cacheGet(ck);
    if (cached && Date.now() - cached.at < TTL_MIN * 60e3) { res.status(200).json({ ...cached.data, cached: true }); return; }
    if (!(await take(1))) {
      res.status(200).json(cached ? { ...cached.data, stale: true } : { key, total: 0, pages: 0, items: [], over_budget: true });
      return;
    }
    const data = await sweep(key);
    await E.cacheSet(ck, data);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e).slice(0, 200) });
  }
};
