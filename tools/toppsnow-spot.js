#!/usr/bin/env node
/* =============================================================================
   tools/toppsnow-spot.js — once a week: new F1 Topps NOW cards, spotted in eBay presale listings.

     node tools/toppsnow-spot.js             add them to tools/data/toppsnow.js
     node tools/toppsnow-spot.js --dry-run   only say what it would add

   Topps' own site blocks automated reading (Dec 2026), so this doesn't read topps.com. Sellers
   list presales within days of a drop ("PRESALE 2026 Topps NOW F1 Isack Hadjar #82 …"), so one
   eBay search per season (newest listings first, Trading Card Singles, up to 2 × 200 listings,
   each call taken from the site's shared daily eBay budget) shows the new card numbers.

   A card is added when listings from at least two different sellers agree on its number and
   who's on it, no other reading has two sellers, and the number is plausible (at most 15 past
   the newest card that season). It goes in marked "ebay" (the row's 12th field): print run
   blank, release date = the first presale listing, team = that driver's team on earlier cards
   the same season. Topps' details replace it later (tools/toppsnow-topps.js, with Drew).
   Listing titles are only read to spot the card: no titles, prices, photos or seller names
   are kept or shown.

   Env: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
   Optional: TN_COMMIT_MSG (file for the commit message), GITHUB_STEP_SUMMARY.
   Run by .github/workflows/toppsnow-weekly.yml, which rebuilds the pages and commits.
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('./toppsnow-data');
const { F } = T;

const MIN_SELLERS = 2;
const PAGES = 2, LIMIT = 200;
const MAX_JUMP = 15;            /* ignore numbers far past the newest card ("#882" typos) */
const FIRST_SEASON_MAX = 30;    /* a season the checklist hasn't seen yet: cards #1–30 */

/* ------------------------------------------------------------ who's on a card */
const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const norm = s => strip(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const TEAMWORD = /team|racing|scuderia|mclaren|mercedes|ferrari|williams|alpine|haas|sauber|aston|cadillac|audi|red bull|\brb\b|alfa|renault|alphatauri|toro rosso|racing point|kick/i;
const MULTI = /, | & /;
const looksLikeName = s => !TEAMWORD.test(s) && !/\d/.test(s) && /^[A-Z][\p{L}'.-]+( [\p{L}'.-]+)+$/u.test(s);
const TEAMS = ['racing bulls', 'red bull', 'mclaren', 'ferrari', 'mercedes', 'williams', 'aston martin', 'alpine', 'haas', 'audi', 'cadillac', 'sauber', 'alphatauri', 'alfa romeo', 'renault', 'racing point'];

function siteDrivers() {
  try {
    const w = {};
    new Function('window', fs.readFileSync(path.join(__dirname, '..', 'index-data.js'), 'utf8'))(w);
    return (w.F1CI_DATA && w.F1CI_DATA.drivers || []).map(d => d.name).filter(Boolean);
  } catch (e) { return []; }
}

/* people the checklist (or the site) knows as drivers, and the teams it names */
function dictionary(rows) {
  const site = siteDrivers();
  const siteSet = new Set(site.map(norm));
  const multiParts = new Set(rows.filter(r => MULTI.test(r[F.who])).flatMap(r => r[F.who].split(MULTI)).map(norm));
  const withTeam = new Set(rows.filter(r => r[F.team]).map(r => norm(r[F.who])));
  const names = new Map();   /* norm → spelling on the checklist (Topps') */
  for (const r of rows) {
    for (const who of String(r[F.who]).split(MULTI)) {
      const k = norm(who);
      if (looksLikeName(who) && (withTeam.has(k) || multiParts.has(k) || siteSet.has(k)) && !names.has(k)) names.set(k, who);
    }
  }
  const lastOf = k => k.split(' ').slice(-1)[0];
  const coveredLast = new Set([...names.keys()].map(lastOf));
  for (const who of site) { const k = norm(who); if (!names.has(k) && !coveredLast.has(lastOf(k)) && looksLikeName(who)) names.set(k, who); }
  const lastCount = {};
  for (const k of names.keys()) lastCount[lastOf(k)] = (lastCount[lastOf(k)] || 0) + 1;
  const people = [...names].map(([k, who]) => ({ who, k, last: lastOf(k), lastOk: lastCount[lastOf(k)] === 1 && lastOf(k).length >= 4 }));

  /* team cards: the newest spelling of each team on the checklist */
  const teams = new Map();
  for (const r of rows) {
    if (!TEAMWORD.test(r[F.who]) || MULTI.test(r[F.who]) || looksLikeName(r[F.who])) continue;
    const t = norm(r[F.who]);
    const key = TEAMS.find(x => t.includes(x));
    if (key && (!teams.has(key) || teams.get(key).y < r[F.y])) teams.set(key, { y: r[F.y], who: r[F.who] });
  }
  return { people, teams };
}

/* one listing → { y, n, who } or null (not a single F1 Topps NOW card we can read) */
function readListing(title, y, dict, NOT_A_CARD) {
  if (!title || NOT_A_CARD.test(title)) return null;
  if (!/topps\s*-?\s*now/i.test(title) || !/\bf1\b|formula\s*(1|one)\b/i.test(title)) return null;
  const firstYear = (title.match(/\b(20[12]\d)\b/) || [])[1];
  if (String(firstYear) !== String(y)) return null;
  const nums = [...new Set([...title.matchAll(/#\s*(P?\d{1,3})(?![\d/])/gi)].map(m => m[1].toUpperCase().replace(/^(P?)0+(?=\d)/, '$1')))];
  if (nums.length !== 1) return null;
  const t = ' ' + norm(title) + ' ';
  const hits = [];
  for (const p of dict.people) {
    let i = t.indexOf(' ' + p.k + ' ');
    if (i < 0 && p.lastOk) i = t.indexOf(' ' + p.last + ' ');
    if (i >= 0) hits.push({ who: p.who, i });
  }
  let who = '';
  if (hits.length) {
    const list = hits.sort((a, b) => a.i - b.i).map(h => h.who);
    who = list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' & ' + list[list.length - 1];
  } else if (/\bteam\b|constructor/.test(t)) {
    const key = TEAMS.find(x => t.includes(' ' + x + ' '));
    if (key && dict.teams.has(key)) who = dict.teams.get(key).who;
  }
  return who ? { y, n: nums[0], who } : null;
}

/* listings → what to add */
function decide(listings, rows) {
  const groups = new Map();
  for (const l of listings) {
    const key = l.y + '#' + l.n;
    if (!groups.has(key)) groups.set(key, { y: l.y, n: l.n, subjects: new Map() });
    const g = groups.get(key);
    const sk = l.who.split(MULTI).map(norm).sort().join('|');
    if (!g.subjects.has(sk)) g.subjects.set(sk, { sellers: new Set(), names: {}, first: '' });
    const s = g.subjects.get(sk);
    s.sellers.add(l.seller);
    s.names[l.who] = (s.names[l.who] || 0) + 1;
    if (l.listed && (!s.first || l.listed < s.first)) s.first = l.listed;
  }
  const out = { add: [], known: [], once: [], unclear: [], implausible: [] };
  for (const g of [...groups.values()].sort((a, b) => b.y - a.y || T.cmpNum(a.n, b.n))) {
    if (T.find(rows, g.y, g.n)) { out.known.push(g); continue; }
    const season = rows.filter(r => r[F.y] === g.y && /^\d+$/.test(r[F.n])).map(r => +r[F.n]);
    const top = season.length ? Math.max(...season) : 0;
    const n = parseInt(String(g.n).replace(/^P/, ''), 10);
    if (/^\d+$/.test(g.n) && (season.length ? n > top + MAX_JUMP : n > FIRST_SEASON_MAX)) { out.implausible.push(g); continue; }
    const subs = [...g.subjects.values()].sort((a, b) => b.sellers.size - a.sellers.size);
    const [best, next] = subs;
    if (best.sellers.size < MIN_SELLERS) { out.once.push(g); continue; }
    if (next && next.sellers.size >= MIN_SELLERS) { out.unclear.push(g); continue; }
    const who = Object.entries(best.names).sort((a, b) => b[1] - a[1])[0][0];
    const prev = rows.filter(r => r[F.y] === g.y && r[F.who] === who && r[F.team]).sort((a, b) => T.cmpNum(b[F.n], a[F.n]))[0];
    out.add.push({ y: g.y, n: g.n, who, sellers: best.sellers.size,
      row: [g.y, g.n, who, prev ? prev[F.team] : '', '', null, String(best.first).slice(0, 10), '', '', '', '', 'ebay'] });
  }
  return out;
}

const label = g => `${g.y} #${g.n}`;
const whoOf = g => { const s = [...g.subjects.values()].sort((a, b) => b.sellers.size - a.sellers.size)[0]; return Object.keys(s.names)[0]; };

async function main() {
  const DRY = process.argv.includes('--dry-run');
  const E = require('../api/_ebay');
  const missing = E.missingEnv();
  if (missing.length) { console.error('Missing env: ' + missing.join(', ')); process.exit(2); }

  const { text, rows } = T.load();
  const dict = dictionary(rows);
  const top = Math.max(...rows.map(r => r[F.y]));
  const years = [...new Set([top, new Date().getUTCFullYear()])].filter(y => y >= top).sort();

  const listings = [];
  let calls = 0, read = 0, failed = 0;
  for (const y of years) {
    for (let page = 0; page < PAGES; page++) {
      if (!(await E.budget(1))) { console.log('The shared eBay budget is used up for today; stopping early.'); break; }
      let j;
      try {
        j = await E.search({ q: `${y} topps now (f1,formula)`, category_ids: '261328', sort: 'newlyListed', limit: String(LIMIT), offset: String(page * LIMIT) });
      } catch (e) { console.log(`eBay search for ${y} failed: ${e.message}`); failed++; break; }
      calls++;
      const items = j.itemSummaries || [];
      read += items.length;
      for (const it of items) {
        if (!E.usable(it)) continue;
        const l = readListing(it.title, y, dict, E.NOT_A_CARD);
        if (l) listings.push({ ...l, seller: (it.seller && it.seller.username) || 'item:' + (it.legacyItemId || it.itemId), listed: it.itemCreationDate || '' });
      }
      if ((page + 1) * LIMIT >= (j.total || 0) || items.length < LIMIT) break;
    }
  }
  if (!calls) { console.error('No eBay search went through.'); process.exit(1); }

  const d = decide(listings, rows);
  const lines = [
    `Topps NOW weekly check, ${new Date().toISOString().slice(0, 10)}${DRY ? ' (dry run)' : ''}`,
    `eBay: ${calls} search${calls > 1 ? 'es' : ''} (${years.join(', ')}), ${read} listings read, ${listings.length} single Topps NOW F1 cards with a number and a known driver or team.`,
    `Already on the checklist: ${d.known.length ? d.known.map(label).join(', ') : 'none seen'}`,
    `Spotted: ${d.add.length ? d.add.map(a => `${a.y} #${a.n} ${a.who} (${a.sellers} sellers, first listed ${a.row[F.out]})`).join('; ') : 'nothing new'}`,
  ];
  if (d.once.length) lines.push(`Seen from one seller so far: ${d.once.map(g => label(g) + ' ' + whoOf(g)).join('; ')}`);
  if (d.unclear.length) lines.push(`Sellers disagree, left out: ${d.unclear.map(label).join(', ')}`);
  if (d.implausible.length) lines.push(`Numbers too far past the newest card, ignored: ${d.implausible.map(label).join(', ')}`);
  if (failed) lines.push(`${failed} search${failed > 1 ? 'es' : ''} failed.`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.map(l => '- ' + l).join('\n') + '\n');

  if (!d.add.length || DRY) return;
  const next = rows.slice();
  for (const a of d.add) T.insert(next, a.row);
  T.save(text, next);
  if (process.env.TN_COMMIT_MSG) {
    fs.writeFileSync(process.env.TN_COMMIT_MSG,
      `Topps NOW: ${d.add.map(a => `#${a.n} ${a.who}`).join(', ')} spotted in eBay presales\n\n` +
      `Weekly check (tools/toppsnow-spot.js): ${d.add.length} new card${d.add.length > 1 ? 's' : ''}, each listed by at least ${MIN_SELLERS} sellers.\n` +
      `Marked "eBay presale" on /sets/topps-now-f1 until Topps' print run and details are added.\n`);
  }
}

if (require.main === module) main().catch(e => { console.error(e.stack || e); process.exit(1); });
module.exports = { dictionary, readListing, decide, norm };
