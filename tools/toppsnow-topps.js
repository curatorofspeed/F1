#!/usr/bin/env node
/* =============================================================================
   tools/toppsnow-topps.js — the monthly Topps check for /sets/topps-now-f1, done in a Claude
   session Drew starts ("refresh Topps NOW"). Never scheduled: Topps' site blocks automated
   reading, so this reads only the few cards that need it, at a person's pace, with Drew there.

     node tools/toppsnow-topps.js todo                 cards waiting for Topps' details
     node tools/toppsnow-topps.js snippet              browser code that reads their Topps pages
     node tools/toppsnow-topps.js apply <file>         what Topps' pages would change
     node tools/toppsnow-topps.js apply <file> --write …and save it to tools/data/toppsnow.js
   then: node generate_sets_pages.js --toppsnow && node generate_sets_pages.js --index,
   check /sets/topps-now-f1, commit and push.

   In the Claude app's browser: open https://www.topps.com/robots.txt (a tiny page; robots.txt
   allows reading any topps.com address without a "?"), run the snippet's code with
   javascript_tool, poll window.__tnTopps until done (each request is 4 seconds apart), then
   save JSON.stringify(window.__tnTopps) to a scratch file for apply.
   If Topps answers "You have been blocked" or shows a challenge, the snippet stops at once:
   don't retry, don't work around it, never solve a CAPTCHA; tell Drew and try another month.

   Where things are on a card's page (checked Dec 18 2026): the title carries the final print
   run ("Carlos Sainz - 2026 Formula 1® Topps NOW® - Card 79 - PR: 1518"); the metafields hold
   product_year, subjects, properties (team), street_date_value and expiration_date
   ("$D2026-11-24T00:00:00.000Z") and short_description (HTML: "Look for:" list, parallels).
   The flags/parallels reading of short_description was written without a live page to test
   on (Topps blocked the browser that day): check apply's output against the page.
   ============================================================================= */
'use strict';
const fs = require('fs');
const T = require('./toppsnow-data');
const { F } = T;

const today = () => new Date().toISOString().slice(0, 10);
const daysSince = d => (Date.parse(today()) - Date.parse(d)) / 864e5;
const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const TEAMWORD = /team|racing|scuderia|mclaren|mercedes|ferrari|williams|alpine|haas|sauber|aston|cadillac|audi|red bull|\brb\b|alfa|renault|alphatauri|toro rosso|racing point|kick/i;
const looksLikeName = s => !TEAMWORD.test(s) && !/\d/.test(s) && /^[A-Z][\p{L}'.-]+( [\p{L}'.-]+)+$/u.test(strip(s));

/* cards that need Topps: spotted on eBay, or out in the last 150 days without a print run */
function todo(rows) {
  return rows.filter(r => r[F.src] === 'ebay' || (r[F.pr] == null && r[F.out] && daysSince(r[F.out]) <= 150))
    .map(r => ({ y: r[F.y], n: String(r[F.n]), who: r[F.who], why: r[F.src] === 'ebay' ? 'spotted on eBay' : 'no print run yet', out: r[F.out] }));
}

/* ------------------------------------------------------------------ the browser part */
/* Runs in a topps.com tab. Finds the wanted cards in the product sitemap (newest files first),
   then reads each card's page. One request every 4 s; stops at the first block. */
function browserJob(WANT, GAP, MAX_FILES) {
  const S = window.__tnTopps = { done: false, blocked: false, started: new Date().toISOString(), log: [], results: [] };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const BLOCK = /You have been blocked|Attention Required|Just a moment|Verify you are human|challenge-platform|captcha/i;
  async function get(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    const text = await r.text();
    if (r.status === 403 || r.status === 429 || r.status === 503 || (r.status !== 200 && BLOCK.test(text.slice(0, 30000)))) {
      S.blocked = true; S.log.push(`blocked: HTTP ${r.status} on ${url} — stopped`); throw new Error('blocked');
    }
    return { status: r.status, text };
  }
  const rsc = html => { let out = ''; const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g; let m; while ((m = re.exec(html))) { try { out += JSON.parse(m[1]); } catch (e) { /* skip */ } } return out; };
  const balanced = (t, i) => { let d = 0, s = false; for (let k = i; k < t.length; k++) { const c = t[k]; if (s) { if (c === '\\') k++; else if (c === '"') s = false; continue; } if (c === '"') s = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) return t.slice(i, k + 1); } } return null; };
  const KEYS = ['product_year', 'subjects', 'properties', 'street_date_value', 'expiration_date', 'short_description'];
  (async () => {
    try {
      const want = new Map(WANT.map(w => [w.y + '#' + String(w.n).toUpperCase(), w]));
      const found = new Map();
      const idx = await get('/products/sitemap.xml');
      const files = (idx.text.match(/<loc>[^<]*\/products\/sitemap\/\d+\.xml<\/loc>/g) || []).map(s => s.replace(/<\/?loc>/g, '').replace(/^https?:\/\/[^/]+/, ''));
      for (const f of files.reverse().slice(0, MAX_FILES)) {
        if (found.size === want.size) break;
        await sleep(GAP);
        const x = await get(f);
        for (const m of x.text.matchAll(/<loc>[^<]*\/products\/([a-z0-9-]+-(\d{4})-formula-1-r-topps-now-r-card-(p?\d+))<\/loc>/gi)) {
          const key = m[2] + '#' + m[3].toUpperCase().replace(/^(P?)0+(?=\d)/, '$1');
          if (want.has(key) && !found.has(key)) found.set(key, m[1]);
        }
        S.log.push(`${f}: ${found.size}/${want.size} found`);
      }
      for (const [key, w] of want) {
        const handle = found.get(key);
        if (!handle) { S.results.push({ y: w.y, n: w.n, missing: true }); continue; }
        await sleep(GAP);
        const p = await get('/products/' + handle);
        const t = rsc(p.text);
        let product = null, mf = null, i = -1;
        const pi = t.indexOf('"product":{"title":');
        if (pi >= 0) { try { product = JSON.parse(balanced(t, pi + 10)); } catch (e) { /* keep null */ } }
        /* the card's own details: other products on the page ("you may also like") have theirs too */
        const plain = v => String(v || '').replace(/[®™]/g, '').toLowerCase();
        const title = plain(product && product.title);
        let fallback = null;
        while ((i = t.indexOf('"metafields":{', i + 1)) >= 0) {
          const b = balanced(t, i + 13);
          if (!b || !b.includes('product_year')) continue;
          let all = null;
          try { all = JSON.parse(b); } catch (e) { continue; }
          const subj = all.subjects && Array.isArray(all.subjects.value) ? all.subjects.value : [];
          const pick = {}; for (const k of KEYS) pick[k] = all[k] ? all[k].value : null;
          if (subj.length && subj.every(x => title.includes(plain(x)))) { mf = pick; break; }
          if (!fallback && all.product_year && title.includes(String(all.product_year.value) + ' formula')) fallback = pick;
        }
        if (!mf) mf = fallback;
        S.results.push({ y: w.y, n: w.n, handle, status: p.status, title: product && product.title,
          sku: product && product.variants && product.variants[0] && product.variants[0].sku, mf });
        S.log.push(`${key}: ${product ? product.title : 'no product data'}`);
      }
    } catch (e) { if (!S.blocked) S.log.push('error: ' + e.message); }
    S.done = true;
  })();
  return 'started: poll window.__tnTopps';
}

function snippet(rows) {
  const want = todo(rows).map(w => ({ y: w.y, n: w.n }));
  return `(${browserJob.toString()})(${JSON.stringify(want)}, 4000, 12)`;
}

/* ------------------------------------------------------------------ reading a card's page */
const text = html => String(html || '').replace(/<\/(li|p|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, '’').replace(/[ \t]+/g, ' ');

/* "Look for:" items → A, DA, AR, R, SP; the parallels list → "Gold Foil /50 · …" */
function lookFor(html) {
  const lines = text(html).split('\n').map(s => s.trim()).filter(Boolean);
  let sec = '';
  const look = [], par = [];
  for (const l of lines) {
    if (/^look for:?$/i.test(l)) { sec = 'look'; continue; }
    if (/^parallels?( structure)?:?$/i.test(l)) { sec = 'par'; continue; }
    if (/:$/.test(l)) { sec = ''; continue; }
    if (sec === 'look') look.push(l);
    else if (sec === 'par') par.push(l);
  }
  const has = test => look.some(test);
  const auto = l => /\bauto/i.test(l), relic = l => /relic|memorabilia|patch/i.test(l);
  const flags = [
    has(l => auto(l) && !relic(l) && !/dual/i.test(l)) && 'A',
    has(l => /dual\s+auto/i.test(l)) && 'DA',
    has(l => auto(l) && relic(l)) && 'AR',
    has(l => relic(l) && !auto(l)) && 'R',
    has(l => /short print|image variation|\bSP\b|variation/i.test(l)) && 'SP',
  ].filter(Boolean);
  const ladder = par.map(l => l.replace(/\bparallels?\b/ig, '').replace(/\s+/g, ' ').replace(/(\D)\s*\/\s*(\d)/, '$1 /$2').trim())
    .filter(l => /\/\s*\d|1\/1/.test(l));
  return { flags: flags.join(' '), par: ladder.join(' · ') };
}

/* one result from the browser → a row as Topps lists the card */
function fromTopps(r, now = today()) {
  const mf = r.mf || {};
  const title = String(r.title || '');
  const who = title.split(/\s+-\s+/)[0].replace(/[®™]/g, '').replace(/\s+/g, ' ').trim();
  const n = ((title.match(/Card\s+(P?\d+)/i) || [])[1] || String(r.n)).toUpperCase().replace(/^(P?)0+(?=\d)/, '$1');
  const skuYear = ((r.sku || '').match(/-(\d\d)TN-/) || [])[1];
  const y = +mf.product_year || (skuYear ? 2000 + +skuYear : +r.y);
  const prm = title.match(/PR:\s*([\d,]+)/i);
  const pr = prm ? +prm[1].replace(/,/g, '') : null;
  const subjects = Array.isArray(mf.subjects) ? mf.subjects : [];
  const props = Array.isArray(mf.properties) ? mf.properties : [];
  const team = subjects.length <= 1 && looksLikeName(who) ? (props[0] || '') : '';
  const date = v => String(v || '').replace(/^\$D/, '');
  const out = date(mf.street_date_value).slice(0, 10);
  const exp = date(mf.expiration_date);
  const closes = exp && exp.slice(0, 10) >= now ? exp.slice(0, 10) : '';
  const lf = lookFor(mf.short_description);
  return [y, n, who, team, '', pr, out, closes, lf.flags, lf.par, closes ? (r.handle || '') : ''];
}

const show = v => (v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('en-US') : v);

function apply(rows, results, now = today()) {
  const changes = [];
  const next = rows.map(r => r.slice());
  for (const r of results) {
    if (r.missing) { changes.push(`${r.y} #${r.n}: not found in Topps' newest sitemap files (left as is)`); continue; }
    if (!r.title) { changes.push(`${r.y} #${r.n}: page read but no product data (left as is)`); continue; }
    const t = fromTopps(r, now);
    const cur = T.find(next, t[F.y], t[F.n]);
    if (!cur || cur[F.src] === 'ebay') {
      const d = cur ? `replaces the eBay-spotted "${cur[F.who]}"` : 'new card';
      if (cur) next.splice(next.indexOf(cur), 1);
      T.insert(next, t);
      changes.push(`${t[F.y]} #${t[F.n]} ${t[F.who]}: ${d} — team ${show(t[F.team])}, out ${show(t[F.out])}, print run ${show(t[F.pr])}, flags ${show(t[F.flags])}, parallels ${show(t[F.par])}${t[F.closes] ? ', on sale until ' + t[F.closes] : ''}`);
      continue;
    }
    /* a card already on the list: Topps fills the print run and the on-sale state; the rest stays */
    const ch = [];
    const set = (k, v, why) => { if (v !== cur[F[k]]) { ch.push(`${why} ${show(cur[F[k]])} → ${show(v)}`); cur[F[k]] = v; } };
    if (t[F.pr] != null) set('pr', t[F.pr], 'print run');
    set('closes', t[F.closes], 'ordering closes');
    set('handle', t[F.handle], 'order link');
    if (!cur[F.flags] && t[F.flags]) set('flags', t[F.flags], 'flags');
    if (!cur[F.par] && t[F.par]) set('par', t[F.par], 'parallels');
    if (t[F.who] && strip(t[F.who]).toLowerCase() !== strip(cur[F.who]).toLowerCase()) ch.push(`(Topps names it "${t[F.who]}", the list says "${cur[F.who]}": kept)`);
    changes.push(`${cur[F.y]} #${cur[F.n]} ${cur[F.who]}: ${ch.length ? ch.join('; ') : 'no change'}`);
  }
  /* cards whose ordering window has passed */
  for (const r of next) {
    if (r[F.closes] && r[F.closes] < now) { changes.push(`${r[F.y]} #${r[F.n]} ${r[F.who]}: ordering closed ${r[F.closes]} (on-sale note removed)`); r[F.closes] = ''; r[F.handle] = ''; }
  }
  return { next, changes };
}

function main() {
  const [cmd, file] = process.argv.slice(2);
  const { text: src, rows } = T.load();
  if (cmd === 'todo') {
    const list = todo(rows);
    console.log(list.length ? list.map(w => `${w.y} #${w.n} ${w.who} — ${w.why}${w.out ? ' (out ' + w.out + ')' : ''}`).join('\n') : 'Nothing waiting for Topps.');
  } else if (cmd === 'snippet') {
    if (!todo(rows).length) { console.error('Nothing waiting for Topps.'); process.exit(1); }
    console.log(snippet(rows));
  } else if (cmd === 'apply' && file) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && raw.blocked) console.log('Note: Topps blocked the browser partway; only what was read is used.');
    const results = Array.isArray(raw) ? raw : raw.results || [];
    const { next, changes } = apply(rows, results);
    console.log(changes.join('\n') || 'No changes.');
    if (process.argv.includes('--write')) console.log(T.save(src, next, today()) ? 'Saved tools/data/toppsnow.js' : 'Nothing to save.');
    else console.log('(preview only: add --write to save)');
  } else {
    console.log('usage: node tools/toppsnow-topps.js todo | snippet | apply <file> [--write]');
    process.exit(1);
  }
}

if (require.main === module) main();
module.exports = { todo, snippet, lookFor, fromTopps, apply };
