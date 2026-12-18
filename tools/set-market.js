/* =============================================================================
   tools/set-market.js — what each Topps F1 set's cards have sold for, for /sets
   and the set checklist pages (used by generate_sets_pages.js at build time).

   A sale belongs to a set the way index.html's cardSpec() decides it: the title
   starts with the year and names the product. Keep the three copies of that rule
   in sync — cardSpec() in index.html, the f1_set_market view in Supabase, setOf()
   here (and its twin in sets/market.js).

   Two sources, merged the way the homepage merges them:
     - f1_set_market (Supabase view): every approved database sale, live.
     - index-data.js: the hand-entered record sales (drivers[].top10 and feed) the
       homepage also counts. Some of these are also in the database, sometimes at
       a different price (hammer vs. with buyer's premium) — the homepage keeps the
       higher figure and counts the sale once, and so does this.
   The build bakes the merged numbers into the HTML (instant, indexable), plus the
   hand-entered "extras" per set so sets/market.js can merge them with the live
   view in the browser.
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function siteData() {
  const src = fs.readFileSync(path.join(ROOT, 'index-data.js'), 'utf8');
  const window = {};
  new Function('window', src)(window);
  return window.F1CI_DATA;
}

const norm = t => String(t || '').replace(/\s+/g, ' ').trim();
/* the set a sale title belongs to: "<year>-<product>", or '' */
function setOf(title) {
  const t = norm(title);
  const year = (t.match(/^(?:19|20)\d{2}\b/) || [''])[0];
  if (!year) return '';
  const k = /\bcomposite\b/i.test(t) ? 'topps-composite-f1'
    : /sapphire/i.test(t) ? 'topps-chrome-sapphire-f1'
    : /logofractor/i.test(t) ? 'topps-chrome-logofractor-f1'
    : /\btopps carbon\b/i.test(t) ? 'topps-carbon-f1'
    : /dynasty/i.test(t) ? 'topps-dynasty-f1'
    : /lights\s*out/i.test(t) ? 'topps-lights-out-f1'
    : /topps chrome|^(?:19|20)\d{2} chrome\b/i.test(t) && !/\bdisney\b/i.test(t) ? 'topps-chrome-f1' : '';   /* not Topps Chrome Disney Cars */
  return k ? year + '-' + k : '';
}

/* shared with the browser: the "same sale" test, merging, sale-page links */
const T = require('../sets/market.js');
const { sameSale, mergeTop, saleHref, hash36 } = T;

/* the hand-entered sales, in the view's shape {d,t,p,dt,img,u,src}; k = the homepage's sale-page key
   for one without a URL (its title, unrounded price and date, as index-data.js has them) */
const entry = (id, e) => Object.assign({ d: id, t: e.card || '', p: Math.round(Number(e.price) || 0), dt: e.date || '', img: e.img || '', u: e.url || '', src: e.source || '' },
  e.url ? {} : { k: (e.card || '') + '|' + e.price + '|' + (e.date || '') });
function curatedSales(D) {
  const out = [];
  for (const d of D.drivers || []) for (const e of d.top10 || [])
    out.push(entry(d.id, e));
  for (const f of D.feed || []) out.push(entry(f.driver, f));
  return mergeTop([out]);
}

async function rest(D, q) {
  const r = await fetch(D.supabaseUrl + '/rest/v1/' + q, { headers: { apikey: D.supabaseAnonKey, Authorization: 'Bearer ' + D.supabaseAnonKey } });
  if (!r.ok) throw new Error('Supabase ' + r.status + ' for ' + q.slice(0, 60));
  return r.json();
}
async function approvedSales(D) {
  const rows = [];
  for (let off = 0; ; off += 1000) {
    const page = await rest(D, 'f1_sales?status=eq.approved&driver_id=not.is.null&price_usd=gt.0&select=driver_id,title,price_usd,sale_date,url&order=id&limit=1000&offset=' + off);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows.map(r => ({ d: r.driver_id, t: r.title || '', p: Math.round(Number(r.price_usd) || 0), dt: r.sale_date || '', u: r.url || '' }));
}

/* Everything the pages need, per set slug:
   { sales, volume, sales_90d, volume_90d, last_sale, top: [8], latest: [6],
     extra: { n, vol, top: [8] } }   — extra = the hand-entered part the view doesn't have */
async function setMarket() {
  const D = siteData();
  const [view, db] = await Promise.all([rest(D, 'f1_set_market?select=*'), approvedSales(D)]);
  const bySet = {};
  for (const v of view) bySet[v.slug] = { ...v, top: v.top || [], latest: v.latest || [], extra: { n: 0, vol: 0, top: [] } };
  for (const c of curatedSales(D)) {
    const slug = setOf(c.t);
    if (!slug) continue;
    const m = bySet[slug] || (bySet[slug] = { slug, sales: 0, volume: 0, sales_90d: 0, volume_90d: 0, last_sale: null, top: [], latest: [], extra: { n: 0, vol: 0, top: [] } });
    const twin = db.find(r => sameSale(r, c));
    if (!twin || setOf(twin.t) !== slug) { m.extra.n++; m.extra.vol += c.p; m.extra.top.push(c); }
    else if (c.p > twin.p) { m.extra.vol += c.p - twin.p; m.extra.top.push(c); }   /* same sale, the record keeps the higher price */
  }
  for (const m of Object.values(bySet)) {
    m.extra.top = mergeTop([m.extra.top], 8);
    m.merged = T.merge(m, m.extra);   /* exactly what sets/market.js does with the live view */
  }
  return { D, bySet };
}

module.exports = { setMarket, setOf, sameSale, mergeTop, saleHref, siteData, hash36 };
