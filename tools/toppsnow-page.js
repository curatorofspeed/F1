/* =============================================================================
   tools/toppsnow-page.js — /sets/topps-now-f1: every F1 Topps NOW card since 2020

   Built by generate_sets_pages.js (it passes in the set pages' CSS, icons, photo
   viewer and eBay link builder), so the page looks and works like the other set
   checklists: one tab per year with tick-offs and search (sets/set-page.js), the
   market, and print runs & parallels. The card list is tools/data/toppsnow.js.

   The market is every verified sale whose title says "Topps Now" (approved
   f1_sales rows, plus the hand-entered record sales the homepage also counts),
   matched to a card by its year and card number. sets/topps-now.js refreshes it
   live in the browser; the build bakes it in so the page is complete without it.
   ============================================================================= */
'use strict';
const TN = require('./data/toppsnow.js');

const SLUG = 'topps-now-f1';
const COLOR = '#ff5a1f';
const NAME = 'Topps NOW Formula 1';

/* ---------------------------------------------------------------- the data */
const COLS = ['y', 'n', 'who', 'team', 'moment', 'pr', 'out', 'closes', 'flags', 'par', 'handle', 'src'];
const cards = TN.cards.map(r => { const c = {}; COLS.forEach((k, i) => { c[k] = r[i]; }); c.key = c.y + '-' + c.n; return c; });
const years = [...new Set(cards.map(c => c.y))].sort((a, b) => b - a);
const byYear = y => cards.filter(c => c.y === y).sort((a, b) => cmpNum(a.n, b.n));
/* card numbers: 1, 2 … then the pre-season P cards */
const cmpNum = (a, b) => { const pa = /^P/.test(a), pb = /^P/.test(b); return pa !== pb ? (pa ? 1 : -1) : parseInt(String(a).replace(/^P/, ''), 10) - parseInt(String(b).replace(/^P/, ''), 10); };
const printed = list => list.reduce((a, c) => a + (c.pr || 0), 0);
const FLAG = { A: 'Auto', DA: 'Dual auto', R: 'Relic', AR: 'Auto relic', SP: 'Short prints' };

/* ---------------------------------------------------------------- sales → cards */
/* the same counting the browser does (sets/topps-now.js) */
const LIVE = require('../sets/topps-now.js');
const { isTN, cardOf, market, perCard, salesCell } = LIVE;

/* every approved sale whose title says Topps Now (driver sales only, as everywhere on the site) */
async function fetchSales(D) {
  const rows = [];
  for (let off = 0; off < 10000; off += 1000) {
    const q = 'f1_sales?status=eq.approved&driver_id=not.is.null&price_usd=gt.0&title=ilike.*topps*now*&select=driver_id,title,price_usd,sale_date,url,image_url,source&order=id&limit=1000&offset=' + off;
    const r = await fetch(D.supabaseUrl + '/rest/v1/' + q, { headers: { apikey: D.supabaseAnonKey, Authorization: 'Bearer ' + D.supabaseAnonKey } });
    if (!r.ok) throw new Error('Supabase ' + r.status);
    const page = await r.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows.filter(r => isTN(r.title)).map(r => ({ d: r.driver_id, t: r.title || '', p: Math.round(Number(r.price_usd) || 0), dt: r.sale_date || '', u: r.url || '', img: r.image_url || '', src: r.source || '' }));
}
/* the hand-entered record sales (index-data.js) the homepage also counts, minus those already in the database */
function extrasFrom(D, db, T) {
  const entry = (id, e) => Object.assign({ d: id, t: e.card || '', p: Math.round(Number(e.price) || 0), dt: e.date || '', img: e.img || '', u: e.url || '', src: e.source || '' },
    e.url ? {} : { k: (e.card || '') + '|' + e.price + '|' + (e.date || '') });
  const out = [];
  for (const d of D.drivers || []) for (const e of d.top10 || []) if (isTN(e.card)) out.push(entry(d.id, e));
  for (const f of D.feed || []) if (isTN(f.card)) out.push(entry(f.driver, f));
  return T.mergeTop([out]).filter(c => !db.some(r => T.sameSale(r, c)));
}

/* ---------------------------------------------------------------- page bits */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d, withYear) => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? MON[+m[2] - 1] + ' ' + (+m[3]) + (withYear ? ', ' + m[1] : '') : ''; };
const num = n => Math.round(Number(n) || 0).toLocaleString('en-US');
const toppsUrl = h => 'https://www.topps.com/products/' + encodeURIComponent(h);
const label = c => c.who || c.team || c.moment || 'Card ' + c.n;

/* eBay search for one card: "2026 Topps Now (F1,Formula) #71 Antonelli" */
function cardQuery(c) {
  const who = String(c.who || '').split(/\s*[&;,]\s*|\s+and\s+/)[0];
  const last = who && !/team|racing|scuderia|mclaren|mercedes|ferrari|williams|alpine|haas|sauber|aston|cadillac|audi|red bull|rb\b/i.test(who) ? who.split(' ').slice(-1)[0] : '';
  return c.y + ' Topps Now (F1,Formula) #' + c.n + (last ? ' ' + last : '');
}

/* a card still waiting on Topps' count: out in the last five weeks */
const pending = (c, today) => !c.pr && !!c.out && (Date.parse(today) - Date.parse(c.out)) / 864e5 < 35;

function row(c, ctx, max, sales, today) {
  const { esc, ebayShop, T } = ctx;
  const flags = String(c.flags || '').split(' ').filter(Boolean).map(f => `<span class="tn-f">${esc(FLAG[f] || f)}</span>`).join('');
  const sub = [c.who && c.moment ? c.moment : '', c.team && c.team !== c.who ? c.team : ''].filter(Boolean).join(' · ');
  const live = c.closes && c.closes >= today;
  const spotted = c.src === 'ebay';   /* tools/toppsnow-spot.js: seen in eBay presales, not yet checked on Topps */
  const pr = c.pr ? `<b>${num(c.pr)}</b><i class="tn-bar" style="--w:${Math.max(2, Math.round(Math.sqrt(c.pr / max) * 100))}%"></i>`
    : live ? `<a class="tn-order" href="${esc(toppsUrl(c.handle))}" target="_blank" rel="noopener">On sale ↗</a>`
    : pending(c, today) ? '<span class="tn-none">not yet</span>' : '<span class="tn-none" title="Topps hasn’t published this print run">—</span>';
  return `<tr data-ck="n${String(c.y).slice(2)}-${esc(c.n)}" data-card="${esc(c.key)}"${live ? ' data-until="' + esc(c.closes) + '"' : ''}>` +
    `<td class="num">#${esc(c.n)}</td>` +
    `<td><b class="tn-w">${esc(label(c))}</b>${flags}${spotted ? '<span class="tn-f tn-eb" title="Spotted in eBay presale listings. Topps’ print run and details to come.">eBay presale</span>' : ''}${sub ? `<span class="tn-m">${esc(sub)}</span>` : ''}<span class="tn-ks" data-sales="${esc(c.key)}">${salesCell(sales[c.key], T)}</span></td>` +
    (spotted && c.out ? `<td class="tn-d" title="First eBay presale listing">~${esc(day(c.out))}</td>` : `<td class="tn-d">${esc(day(c.out))}</td>`) +
    `<td class="pr r tn-pr">${pr}</td>` +
    `<td class="tn-k" data-sales="${esc(c.key)}">${salesCell(sales[c.key], T)}</td>` +
    `<td><a class="shop" href="${ebayShop(cardQuery(c), '', 'set-' + SLUG)}" target="_blank" rel="noopener sponsored">Shop ↗</a></td></tr>`;
}

function yearSection(y, ctx, sales, today) {
  const { esc } = ctx;
  const list = byYear(y), withPr = list.filter(c => c.pr);
  const max = Math.max(1, ...withPr.map(c => c.pr));
  const big = withPr.slice().sort((a, b) => b.pr - a.pr)[0], small = withPr.slice().sort((a, b) => a.pr - b.pr)[0];
  const tot = printed(list), open = list.filter(c => pending(c, today)).length, unknown = list.length - withPr.length - open;
  const facts = [`<b>${list.length}</b> cards`, tot ? `<b>${num(tot)}</b> printed` : '', withPr.length ? `average <b>${num(tot / withPr.length)}</b> a card` : '',
    big ? `biggest <b>#${esc(big.n)} ${esc(label(big))}</b> (${num(big.pr)})` : '', small ? `smallest <b>#${esc(small.n)} ${esc(label(small))}</b> (${num(small.pr)})` : '',
    open ? `${open} still to be counted` : '', unknown ? `${unknown} with no published print run` : ''].filter(Boolean).join(' · ');
  return `<section data-tab="y${y}" aria-labelledby="h-y${y}">
<h2 id="h-y${y}">${y} Topps NOW F1</h2>
<p class="config tn-sum">${facts}</p>
<div class="panel"><table class="tn-t"><thead><tr><th>#</th><th>Card</th><th class="tn-d">Out</th><th class="r">Print run</th><th class="tn-k">Sold on the Index</th><th></th></tr></thead><tbody>
${list.map(c => row(c, ctx, max, sales, today)).join('\n')}
</tbody></table></div>
</section>`;
}

/* the parallel ladder each year used most (Topps lists it on every card's page) */
function ladders() {
  const out = [];
  for (const y of years) {
    const f = {};
    byYear(y).forEach(c => { if (c.par) f[c.par] = (f[c.par] || 0) + 1; });
    const best = Object.entries(f).sort((a, b) => b[1] - a[1])[0];
    if (best) out.push([y, best[0], best[1], byYear(y).length]);
  }
  return out;
}

function infoSection(ctx, perDriver) {
  const { esc } = ctx;
  const withPr = cards.filter(c => c.pr);
  const top = withPr.slice().sort((a, b) => b.pr - a.pr).slice(0, 10);
  const low = withPr.slice().sort((a, b) => a.pr - b.pr).slice(0, 10);
  const li = c => `<li><span class="tn-lr">${c.y} #${esc(c.n)}</span><b>${esc(label(c))}</b><span class="pr">${num(c.pr)}</span></li>`;
  const lad = ladders();
  const flagCount = f => cards.filter(c => String(c.flags || '').split(' ').includes(f)).length;
  return `<section data-tab="about" aria-labelledby="h-about">
<h2 id="h-about">How Topps NOW works</h2>
<p class="config tn-p">Topps NOW cards are made to order. Topps puts a card on sale on topps.com within a day or two of a race result, a record or a big announcement, and sells it for a few days only. When the sale closes, every copy ordered is printed, so the print run is exactly how many people bought it, and Topps then publishes that number. A card nobody wanted might print a few hundred copies; a title-winning moment can run past 100,000.</p>
<p class="config tn-p">Numbered parallels are dropped into orders at random, so any order can turn up a coloured /99 or a one-of-one. Some cards also have autographs, relics or short-printed image variations in the mix, as noted on each card in the year tabs (Auto, Relic, Short prints).</p>
<h3 class="grp">Parallels by year <span class="d">as Topps listed them</span></h3>
<p class="config">The ladder Topps’ listings name most often each year. Up to 2023 the colours changed with the team, and many listings don’t name the ladder at all.</p>
<div class="panel"><table><thead><tr><th>Year</th><th>Parallels</th><th class="r">Listed on</th></tr></thead><tbody>
${lad.map(([y, p, n, all]) => `<tr><td class="num">${y}</td><td>${esc(p)}</td><td class="r odds">${n} of ${all} cards</td></tr>`).join('')}
</tbody></table></div>
<p class="config tn-p">2026 added Chrome parallels for the biggest print runs: from 50,000 copies, Chrome /99 and /50; from 100,000, Chrome /25, /10, /5 and a 1/1 SuperFractor; from 500,000, a 1/1 White OpalFractor too.</p>
<div class="tn-cols">
<div><h3 class="grp">Biggest print runs <span class="d">all years</span></h3><ol class="tn-lb panel">${top.map(li).join('')}</ol></div>
<div><h3 class="grp">Smallest print runs <span class="d">the rarest base cards</span></h3><ol class="tn-lb panel">${low.map(li).join('')}</ol></div>
</div>
<h3 class="grp">Most Topps NOW cards <span class="d">by driver, every year</span></h3>
<div class="panel"><table><thead><tr><th>Driver</th><th class="r">Cards</th><th class="r">Printed</th></tr></thead><tbody>
${perDriver.slice(0, 12).map(d => `<tr><td>${d.id ? `<a href="/#driver/${esc(d.id)}">${esc(d.name)}</a>` : esc(d.name)}</td><td class="r mono">${d.n}</td><td class="r pr">${num(d.pr)}</td></tr>`).join('')}
</tbody></table></div>
<p class="config tn-p">Topps’ listings flag ${flagCount('A') + flagCount('DA') + flagCount('AR')} cards with autographs in the mix, ${flagCount('R') + flagCount('AR')} with relics and ${flagCount('SP')} with short-printed variations.</p>
</section>`;
}

/* cards per driver (a card with two drivers counts for both) */
function driverTable(D) {
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const ids = {}; (D.drivers || []).forEach(d => { ids[norm(d.name)] = d.id; });
  const o = {};
  for (const c of cards) {
    for (const nm of String(c.who || '').split(/\s*(?:&|;|,|\band\b)\s*/).filter(Boolean)) {
      const id = ids[norm(nm)];
      if (!id && !/^[A-Z][a-z]+(?: [A-Z][\w'-]+)+$/.test(nm.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) continue;   /* teams and moments aren't drivers */
      if (/team|racing|scuderia|f1|formula|motorsport/i.test(nm)) continue;
      const e = o[nm] || (o[nm] = { name: nm, id: id || '', n: 0, pr: 0 });
      e.n++; e.pr += c.pr || 0;
    }
  }
  return Object.values(o).sort((a, b) => b.n - a.n || b.pr - a.pr);
}

function eshop(ctx) {
  const { esc, ebayShop } = ctx, tag = 'set-' + SLUG, q = 'Topps Now (F1,Formula)';
  const tiles = [
    ['Ending soon', 'Auctions closing next', ebayShop(q, '&_sacat=212&LH_Auction=1&_sop=1', tag)],
    ['Autographs', 'Signed Topps NOW cards', ebayShop(q + ' (auto,autograph,signed)', '&_sacat=212', tag)],
    ['FoilFractors & 1/1s', 'One-of-ones', ebayShop(q + ' (foilfractor,1/1,superfractor)', '&_sacat=212', tag)],
    ['Numbered parallels', 'Gold, Orange, Black, Red', ebayShop(q + ' (/99,/50,/25,/10,/5)', '&_sacat=212', tag)],
    ['Graded', 'PSA, BGS, CGC slabs', ebayShop(q + ' (PSA,BGS,CGC,SGC)', '&_sacat=212', tag)],
    ['Sold prices', 'What they actually sold for', ebayShop(q, '&_sacat=212&LH_Sold=1&LH_Complete=1&_sop=13', tag)]
  ];
  return `<div class="eshop"><div class="eshop-h"><b>Shop Topps NOW F1 on eBay</b><span>Affiliate links · we may earn a commission</span></div><div class="eshop-g">` +
    tiles.map(([t, sub, u]) => `<a class="eshop-t" href="${u}" target="_blank" rel="noopener sponsored"><b>${esc(t)}</b><span>${esc(sub)}</span><i aria-hidden="true">↗</i></a>`).join('') + `</div></div>`;
}

const CSS = `
/* ---------- Topps NOW ---------- */
.tn .tn-t td{vertical-align:middle}
.tn .tn-w{font-weight:600}
.tn .tn-m{display:block;font-size:12.5px;color:var(--muted);margin-top:2px;text-wrap:pretty}
.tn .tn-f{display:inline-block;font:700 9.5px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--txt);border:1px solid var(--line);border-radius:999px;padding:3px 6px 2px;margin-left:7px;vertical-align:2px;white-space:nowrap}
.tn .tn-f.tn-eb{color:var(--muted);border-style:dashed}
.tn .tn-d{font:600 12px var(--mono);color:var(--muted);white-space:nowrap}
.tn .tn-pr{min-width:92px}
.tn .tn-pr b{font-weight:700}
.tn .tn-bar{display:block;height:3px;border-radius:2px;margin:5px 0 0 auto;width:var(--w);max-width:84px;background:var(--lc)}
.tn .tn-k{font-size:13px;color:var(--muted);white-space:nowrap}
.tn .tn-k a{color:var(--txt);font-weight:600;text-decoration:none}
.tn .tn-k a:hover{color:var(--gold);text-decoration:underline}
.tn .tn-none{color:var(--muted)}
.tn .tn-order{font:700 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--lc);text-decoration:none;white-space:nowrap}
.tn .tn-order:hover{text-decoration:underline}
.tn .tn-sum b{color:var(--txt);font-weight:600}
.tn .tn-p{font-size:14px;line-height:1.6;color:var(--txt);max-width:75ch}
.tn .tn-live{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:14px 0 0;padding:10px 14px;border:1px solid var(--line);border-left:4px solid var(--lc);border-radius:12px;background:var(--panel);font-size:14px}
.tn .tn-live .label{color:var(--lc)}
.tn .tn-live a{font:700 12px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--lc);text-decoration:none;margin-left:auto}
.tn .tn-live a:hover{text-decoration:underline}
.tn .tn-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:0 18px}
.tn .tn-lb{list-style:none;margin:0;padding:0;counter-reset:lb}
.tn .tn-lb li{display:grid;grid-template-columns:22px 74px minmax(0,1fr) auto;align-items:baseline;gap:8px;padding:9px 14px;border-bottom:1px solid var(--line);font-size:13.5px;counter-increment:lb}
.tn .tn-lb li::before{content:counter(lb);font:600 11px var(--mono);color:var(--muted)}
.tn .tn-lb li:last-child{border-bottom:none}
.tn .tn-lb b{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tn .tn-lr{font:600 11px var(--mono);color:var(--muted);white-space:nowrap}
.tn .tn-ks{display:none}
.tn .tn-ks .tn-none{display:none}
@media (max-width:640px){
  .tn .tn-t th,.tn .tn-t td{padding:9px 7px}
  .tn .tn-t .tn-d,.tn .tn-t .tn-k{display:none}
  .tn .tn-ks{display:block;font-size:12px;color:var(--muted);margin-top:3px}
  .tn .tn-ks a{color:var(--txt);font-weight:600;text-decoration:none}
  .tn .tn-pr{min-width:0}
  .tn .tn-f{margin-left:5px}
}
`;

/* the page; ctx = the generator's helpers + data: { SHELL, SETPAGE_CSS, ICONS, VIEWER, esc, ebayShop, T, D, db, extras, SITE, jsonScript, adSlot, now } */
function page(ctx) {
  const { SHELL, SETPAGE_CSS, ICONS, VIEWER, esc, T, D, SITE, jsonScript } = ctx;
  const now = ctx.now || Date.now(), today = new Date(now).toISOString().slice(0, 10);
  const rows = (ctx.db || []).concat(ctx.extras || []);
  const m = market(rows, T, now), sales = perCard(rows);
  const drivers = {}; (D.drivers || []).forEach(d => { drivers[d.id] = d; });
  const meta = { short: 'Topps NOW', name: NAME, upcoming: false, released: '', year: years[0], line: 'Topps NOW', box: null };
  const per = driverTable(D);
  const all = cards.length, tot = printed(cards);
  const live = cards.filter(c => c.closes && c.closes >= today).sort((a, b) => cmpNum(b.n, a.n));
  const big = cards.filter(c => c.pr).sort((a, b) => b.pr - a.pr)[0];
  const first = byYear(years[years.length - 1])[0];

  const canonical = SITE + '/sets/' + SLUG;
  const title = `F1 Topps NOW Checklist ${years[years.length - 1]}–${years[0]}: Every Card & Print Run | F1 Card Index`;
  const desc = `Every Formula 1 Topps NOW card since ${years[years.length - 1]}: ${all} cards with their print runs, release dates, parallels and what they sell for.`;
  const facts = [['i-cards', `<b>${all}</b> cards since ${years[years.length - 1]}`], ['i-layers', `<b>${num(tot)}</b> printed`],
    big ? ['i-pen', `biggest run <b>${num(big.pr)}</b>`] : null].filter(Boolean);
  const keys = [
    m.top[0] ? `Record sale: ${T.money(m.top[0].p)} for ${T.shortTitle(m.top[0].t)}` : '',
    big ? `Biggest print run: ${big.y} #${big.n} ${label(big)}, ${num(big.pr)} copies` : '',
    first ? `The first F1 Topps NOW: ${first.y} #${first.n} ${label(first)}${first.moment && first.who ? ' (' + first.moment + ')' : ''}` : ''
  ].filter(Boolean);

  const tabs = years.map(y => [`y${y}`, String(y)]).concat([['about', 'Print runs & parallels'], ['market', 'Market']]);
  const head = `<header class="sp-head">
  <a class="back" href="/sets">&larr; All set checklists</a>
  <p class="sp-eyebrow"><i aria-hidden="true"></i>Formula 1 &middot; Printed to order</p>
  <h1>${esc(NAME)}</h1>
  <ul class="sp-facts">${facts.map(([ic, h]) => `<li><svg aria-hidden="true"><use href="#${ic}"/></svg>${h}</li>`).join('')}</ul>
  <div class="sp-actions">
    <a class="btn" href="${ctx.ebayShop('Topps Now (F1,Formula)', '', 'set-' + SLUG)}" target="_blank" rel="noopener sponsored">Shop on eBay &#8599;</a>
    <button type="button" class="btn ghost" data-copy><svg aria-hidden="true"><use href="#i-link"/></svg>Copy link</button>
    <span class="sp-got" id="spGot" hidden></span>
    <a class="sp-src" href="${esc(TN.source)}" target="_blank" rel="noopener">Topps’ archive &#8599;</a>
  </div>
  <p class="sp-mkt" id="spMkt"${T.headStrip(m) ? '' : ' hidden'}>${T.headStrip(m)}</p>
  <p class="blurb">Topps NOW is Topps’ print-to-order line: a card for a win, a record or a signing, on sale for a few days, then printed in exactly the number ordered. Here is every F1 Topps NOW card since ${years[years.length - 1]}, with its print run, its parallels and what it has sold for on the Index. Tick the ones you have; your list stays on this device.</p>
  ${live.map(c => `<p class="tn-live" data-until="${esc(c.closes)}"><span class="label">On sale now</span><span><b>#${esc(c.n)} ${esc(label(c))}</b> · ordering closes ${esc(day(c.closes))}</span><a href="${esc(toppsUrl(c.handle))}" target="_blank" rel="noopener">Order on Topps ↗</a></p>`).join('\n  ')}
</header>`;
  const rail = `<aside class="sp-rail" aria-label="Photos, key cards and eBay">
  <figure class="sp-gal" id="spGal">${T.gallery(m, meta, drivers)}</figure>
  ${keys.length ? `<div class="sp-keys"><h2 class="sp-rh">Key cards</h2><ul>${keys.map(k => `<li>${esc(k)}</li>`).join('')}</ul></div>` : ''}
  ${eshop(ctx)}
</aside>`;
  const body = `<div class="sp-body">
  <div class="sp-tabs" role="tablist" aria-label="Checklist years" hidden>${tabs.map(([id, l]) =>
    `<button type="button" role="tab" class="sp-tab" id="tab-${id}" data-tab="${id}" aria-controls="panel-${id}" aria-selected="false" tabindex="-1">${esc(l)}</button>`).join('')}</div>
  <div class="sp-tools" hidden>
    <div class="sp-search"><svg aria-hidden="true"><use href="#i-search"/></svg><label class="vh" for="spQ">Search this year</label><input id="spQ" type="search" autocomplete="off" spellcheck="false" placeholder="Search…"></div>
    <button type="button" class="chip sp-only" id="spOnly" aria-pressed="false">Checked only</button>
    <span class="sp-count" id="spCount" aria-live="polite"></span>
  </div>
  <p class="sp-empty" id="spEmpty" hidden></p>
${years.map(y => yearSection(y, ctx, sales, today)).join('\n')}
${infoSection(ctx, per)}
<section class="smk" data-tab="market" aria-labelledby="smk-h"><div class="sec-h"><h2 id="smk-h">The market</h2><a class="more" href="/#sales">Sales archive &rarr;</a></div><p class="smk-lede">What Topps NOW F1 cards have actually sold for: every verified sale on the Index whose listing says Topps Now, base cards, parallels and autographs together.</p><div id="smkBody">${T.marketBody(m, meta, drivers)}</div></section>
<div data-nl-signup data-source="set"></div>
<p class="set-foot">Card list, print runs and release dates from Topps’ own <a href="${esc(TN.source)}" target="_blank" rel="noopener">Formula 1 Topps NOW archive</a>, checked ${esc(day(TN.updated, true))}. A print run shows once Topps publishes it after the sale closes.${cards.some(c => c.src === 'ebay') ? ' Cards marked “eBay presale” were spotted in eBay presale listings (checked weekly) and get Topps’ details once they’re checked.' : ''} Sales from the Index’s verified sales. Some links are eBay affiliate links — we may earn a commission at no extra cost to you.</p>
</div>`;

  return SHELL.open({
      title, desc, canonical, css: SETPAGE_CSS + CSS, head: ctx.AD_HEAD || '',
      crumbs: [['Set checklists', '/sets'], ['Topps NOW', '']], current: '/sets/topps-now-f1',
      bodyAttrs: `data-set="${SLUG}" data-market="own" data-checks="${years.map(y => 'y' + y).join(' ')}"`,
      jsonld: [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'F1 Card Index', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: 'Set checklists', item: SITE + '/sets' },
        { '@type': 'ListItem', position: 3, name: NAME, item: canonical }] }]
    }) + ICONS +
    `\n<div class="setpage sp tn" style="--lc:${COLOR}">\n${head}\n${rail}\n${body}\n</div>\n` + VIEWER + '\n' +
    jsonScript('tnx', { extras: (ctx.extras || []).map(s => ({ d: s.d, t: s.t, p: s.p, dt: s.dt, u: s.u, img: s.img, src: s.src, k: s.k })), meta }) +
    SHELL.close({ scripts: ['<script src="/nl-signup.js" defer></script>', '<script src="/sets/market.js" defer></script>', '<script src="/sets/set-page.js" defer></script>', '<script src="/sets/topps-now.js" defer></script>'] });
}

/* /sets: the Topps NOW band under the hero */
function band(ctx) {
  const { esc } = ctx;
  const tot = printed(cards), big = cards.filter(c => c.pr).sort((a, b) => b.pr - a.pr)[0];
  return `<a class="card tn-band" href="/sets/${SLUG}" style="--lc:${COLOR}">
  <span class="label">Every card since ${years[years.length - 1]}</span>
  <b class="tn-band-n">Topps NOW F1</b>
  <span class="tn-band-t">The print-to-order cards Topps makes after every big moment: ${cards.length} cards, ${num(tot)} printed${big ? `, the biggest run ${num(big.pr)} (${big.y} #${esc(big.n)} ${esc(label(big))})` : ''}. Print runs, parallels and prices by year.</span>
  <span class="tn-band-go">See the checklist &rarr;</span>
</a>`;
}
const BAND_CSS = `
.tn-band{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:6px 18px;margin:12px 0 0;padding:16px 20px;border-left:4px solid var(--lc);text-decoration:none;color:inherit}
.tn-band:hover{border-color:color-mix(in srgb,var(--lc) 60%,var(--line));border-left-color:var(--lc)}
.tn-band .label{grid-column:1/-1}
.tn-band-n{font:800 26px/1 var(--disp);text-transform:uppercase;letter-spacing:.4px}
.tn-band-t{font-size:13.5px;color:var(--muted);text-wrap:pretty}
.tn-band-go{font:600 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--lc);white-space:nowrap}
@media (max-width:760px){.tn-band{grid-template-columns:minmax(0,1fr)}}
`;

module.exports = { SLUG, NAME, isTN, cardOf, market, perCard, fetchSales, extrasFrom, page, band, BAND_CSS, cards, years };
