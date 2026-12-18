#!/usr/bin/env node
/* ============================================================================
   generate_sets_pages.js  —  builds /sets/<slug>.html for sets in the SETS
   object inside hub.html (the old homepage, which still owns the catalogue).

     node generate_sets_pages.js --only 2026-topps-chrome-f1,2026-topps-chrome-sapphire-f1

   Use --only. The live 2025 pages carry hand-built "The Chase" market panels
   that a full regeneration would erase, and /sets/index.html is maintained by
   hand for the same reason. A bare run (no --only) still rebuilds everything.
   ========================================================================== */
const fs = require('fs');

/* Amazon Associates closed the account (Dec 2026). Keep false unless it's
   reinstated; true puts the supplies row and the Amazon disclosure back. */
const AMAZON_ON = false;
const GEAR_ROW = '<p class="gear">🛡️ Protect the chase: <a href="https://amzn.to/4oHSeuK" target="_blank" rel="noopener sponsored">🧤 Sleeves ↗</a> · <a href="https://amzn.to/43OseUU" target="_blank" rel="noopener sponsored">🛡️ Toploaders ↗</a> · <a href="https://amzn.to/4w2IIES" target="_blank" rel="noopener sponsored">🖼️ Mag holders ↗</a> · <a href="https://amzn.to/4xxIJ5c" target="_blank" rel="noopener sponsored">📦 Storage ↗</a> <span class="gm">· Amazon</span></p>';
const path = require('path');

/* ---------------- MONETIZATION CONFIG (edit these two, then re-run) --------
   EPN_CAMPID     — your 10-digit eBay Partner Network campaign id ('' = plain
                    eBay links, no tracking, until you paste it).
   ADSENSE_CLIENT — your AdSense publisher id 'ca-pub-XXXXXXXXXXXXXXXX'
                    ('' = no ad code emitted until AdSense approves you).      */
const EPN_CAMPID     = '5339157397';
const ADSENSE_CLIENT = '';

const ROOT = __dirname;
const html = fs.readFileSync(path.join(ROOT, 'hub.html'), 'utf8');
const OUT = path.join(ROOT, 'sets');
const SITE = 'https://www.f1cardindex.com';

// ---- extract the SETS object literal (string-aware brace matching) ----------
function extractObject(src, marker){
  const i = src.indexOf(marker);
  if(i < 0) throw new Error('SETS not found');
  const start = src.indexOf('{', i);
  let depth = 0, inStr = false, q = '', esc = false;
  for(let k = start; k < src.length; k++){
    const c = src[k];
    if(inStr){ if(esc) esc = false; else if(c === '\\') esc = true; else if(c === q) inStr = false; continue; }
    if(c === '"' || c === "'" || c === '`'){ inStr = true; q = c; continue; }
    if(c === '{') depth++;
    else if(c === '}'){ depth--; if(depth === 0) return src.slice(start, k + 1); }
  }
  throw new Error('unbalanced braces in SETS');
}
const SETS = eval('(' + extractObject(html, 'const SETS =') + ')');
const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg > -1 ? String(process.argv[onlyArg + 1] || '').split(',').filter(Boolean) : null;
if (ONLY) ONLY.forEach(s => { if (!SETS[s]) throw new Error('--only: no set ' + s); });
const slugs = Object.keys(SETS);
console.log('Found', slugs.length, 'sets:', slugs.join(', '));

// ---- helpers ----------------------------------------------------------------
const esc = s => String(s == null ? '' : s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function ebayShop(q, params, tag){
  let u = 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(q) + (params || '');
  if (tag) u += '&customid=' + encodeURIComponent(tag);   // EPN reports by page
  if (EPN_CAMPID) u += '&mkevt=1&mkcid=1&mkrid=711-53200-19255-0&campid='
    + encodeURIComponent(EPN_CAMPID) + '&toolid=10001';
  return u;
}
/* eBay search wording for a set: listings write "F1" or "Formula 1", which eBay treats as different
   words, so ask for either. "2026 Topps Carbon (F1,Formula)", "2026 Topps Chrome Sapphire (F1,Formula)". */
function setQuery(s){
  const line = s.line === 'Formula 1' ? '' : String(s.line || '').replace(/\s*Edition$/, '');
  return [s.year, s.brand, line].filter(Boolean).join(' ') + ' (F1,Formula)';
}
/* a subset's own search: drop the product word the set name repeats ("Carbon Cuts" -> "Cuts") and roman numerals */
function subsetQuery(s, name){
  const line = String(s.line || '').replace(/\s*Edition$/, '');   /* sellers often drop "Edition" */
  let n = String(name).replace(/\s+(I|II|III)$/, '');
  if (line && line !== 'Formula 1' && n.toLowerCase().startsWith(line.toLowerCase() + ' ')) n = n.slice(line.length + 1);
  return [s.year, s.brand, line === 'Formula 1' ? '' : line, n].filter(Boolean).join(' ');
}
const AD_HEAD = ADSENSE_CLIENT
  ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></scr`+`ipt>`
  : '';
function adSlot(){
  if (!ADSENSE_CLIENT) return '';
  return `<ins class="adsbygoogle" style="display:block;margin:26px 0" data-ad-client="${ADSENSE_CLIENT}" data-ad-format="auto" data-full-width-responsive="true"></ins>`
    + `<scr`+`ipt>(adsbygoogle=window.adsbygoogle||[]).push({});</scr`+`ipt>`;
}

const ESHOP_CSS = `.eshop{background:linear-gradient(120deg,var(--panel),var(--panel2));border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:12px;padding:14px 16px 16px;margin:18px 0 0}
.eshop-h{display:flex;justify-content:space-between;align-items:baseline;gap:6px 14px;flex-wrap:wrap;margin:0 0 10px}
.eshop-h b{font-size:15px}
.eshop-h span{font-size:11px;color:var(--muted)}
.eshop-g{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.eshop-t{position:relative;display:block;padding:10px 30px 10px 12px;border-radius:9px;background:var(--bg);border:1px solid var(--line);color:var(--txt)}
.eshop-t b{display:block;font-size:14px}
.eshop-t span{display:block;font-size:12px;color:var(--muted)}
.eshop-t i{position:absolute;top:9px;right:11px;font-style:normal;color:var(--gold);font-weight:700}
.eshop-t:hover{border-color:var(--gold)}
.eshop .eshop-t,.eshop .eshop-t:hover{text-decoration:none}
@media (max-width:560px){.eshop-g{grid-template-columns:repeat(2,minmax(0,1fr))}}
ul.plain li .shop{float:right;margin-left:10px}`;
const CSS = `
:root{--bg:#0c0d0e;--panel:#15171a;--panel2:#1b1e22;--line:#2a2e33;--txt:#eef1f3;--muted:#828c93;--gold:#d9b878;--teal:#c4cdd2;--rc:#39e08a}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--txt);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;line-height:1.55;-webkit-font-smoothing:antialiased}
.wrap{max-width:900px;margin:0 auto;padding:22px 18px 80px}
a{color:var(--teal);text-decoration:none}a:hover{text-decoration:underline}
.back{display:inline-block;color:var(--muted);font-size:13px;margin-bottom:18px}
.eyebrow{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--gold);font-weight:700}
h1{font-size:clamp(24px,5vw,34px);font-weight:800;letter-spacing:-.01em;line-height:1.12;margin:8px 0 8px}
.meta{color:var(--muted);font-size:14px;margin:0 0 18px}
.meta b{color:var(--txt);font-weight:600}
.blurb{font-size:15px;color:#cfd6db;margin:0 0 8px}
.config{font-size:13px;color:var(--muted);margin:0 0 26px}
h2{font-size:17px;margin:30px 0 12px;display:flex;align-items:center;gap:8px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line)}
th{background:var(--panel2);font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600}
tr:last-child td{border-bottom:none}
tbody tr:hover{background:rgba(255,255,255,.02)}
.num{font-family:ui-monospace,Menlo,Consolas,monospace;color:var(--muted);width:52px}
.rc{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.05em;color:#062;background:var(--rc);border-radius:4px;padding:1px 5px;margin-left:7px;vertical-align:1px}
.pr{font-family:ui-monospace,Menlo,Consolas,monospace;color:var(--gold);white-space:nowrap}
.odds{color:var(--muted);font-size:13px}
ul.plain{list-style:none;padding:0;margin:0}
ul.plain li{padding:9px 14px;border-bottom:1px solid var(--line);font-size:14px}
ul.plain li:last-child{border-bottom:none}
ul.plain li .d{color:var(--muted);font-size:13px}
.chips{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 0}
.chip{font-size:12.5px;background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:4px 11px;color:#cfd6db}
.key{background:linear-gradient(120deg,var(--panel),var(--panel2));border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:10px;padding:14px 16px;margin:0}
.key li{margin:0 0 4px}
.shop{font-size:12px;white-space:nowrap;color:var(--gold);font-weight:600}
.shop:hover{text-decoration:underline}
.cta{display:inline-flex;align-items:center;gap:8px;background:linear-gradient(120deg,var(--panel),var(--panel2));border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:10px;padding:10px 16px;margin:0 0 8px;font-size:14px;font-weight:700;color:var(--txt)}
.cta:hover{border-color:var(--gold);text-decoration:none}
${ESHOP_CSS}
.foot{margin-top:40px;padding-top:18px;border-top:1px solid var(--line);color:var(--muted);font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin-top:8px}
.setcard{display:block;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;transition:border-color .14s}
.setcard:hover{border-color:var(--gold);text-decoration:none}
.setcard .yr{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:var(--gold);letter-spacing:.08em}
.setcard .nm{font-size:16px;font-weight:700;color:var(--txt);margin:6px 0 4px;line-height:1.25}
.setcard .sm{font-size:12.5px;color:var(--muted)}
.gear{font-size:13px;color:var(--muted);margin:10px 2px 0}
.gear a{color:var(--gold);font-weight:600;white-space:nowrap}
.gear .gm{font-size:11px}
.gear .hot{color:#e5484d;font-weight:800;font-size:11px;margin-left:2px}

/* ===== quality floor (impeccable) ===== */
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--gold,#d9b878)!important;outline-offset:2px!important}
::selection{background:var(--gold,#d9b878);color:#141008}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
@media (forced-colors:active){a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline-color:CanvasText!important}}
@media (max-width:760px){input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:16px!important}}

/* ===== site nav (impeccable design) ===== */
.hd-nav{display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;margin:2px 0}
.hd-nav a{color:var(--muted,#828c93);text-decoration:none}
.hd-nav a:hover{color:var(--gold,#d9b878)}

/* brand type (impeccable design) */
body{font-family:'Sora',system-ui,-apple-system,'Segoe UI',sans-serif}
h1,h2,h3{font-family:'Saira Condensed',system-ui,sans-serif}
.grp{margin:26px 0 8px;font-size:20px}.grp .d{font:500 11px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.08em;color:var(--muted,#828c93);margin-left:6px;text-transform:uppercase}
`;

/* live eBay counts on the driver rows ("14 listed · from $8"): sets/ebay-counts.js reads /api/ebay-set */
const countsTag = slug => `<script src="/sets/ebay-counts.js" data-set="${slug}" defer></script>`;
function shell(title, desc, canonical, body, slug){
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${AD_HEAD}
<style>${CSS}</style>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Saira+Condensed:wght@600;700;800&family=Sora:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
<link rel="icon" href="/icon.svg?v=helmet1" type="image/svg+xml"><link rel="icon" href="/favicon-32.png?v=helmet1" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=helmet1">
</head>
<body>
<div class="wrap">
<nav class="hd-nav" aria-label="Site" data-role="impeccable-nav">
<a class="hd-logo" href="/" aria-label="F1 Card Index home"><img src="/img/logo-helmet.svg" alt="" width="24" height="22" style="display:block"></a><a href="/">Market</a>
<!--MKT <a href="/shop">Shop</a> MKT-->
<a href="/sets">Sets</a>
<!--MKT <a href="/consign">Sell</a> MKT-->
</nav>
${body}</div>${slug ? countsTag(slug) : ''}<script src="/nl-signup.js" defer></script></body></html>`;
}

/* Shop on eBay panel: the searches collectors run for a set, tagged per page for EPN reports */
function eshopPanel(slug, s){
  const tag = 'set-' + slug, sq = setQuery(s);
  const rcRow = (s.baseDrivers || (s.baseGroups || []).flatMap(g => g.rows)).find(r => r[3] === 'RC');
  const rcLast = rcRow ? String(rcRow[1]).split(' ').slice(-1)[0] : '';
  const tiles = [
    ['Ending soon', 'Auctions closing next', ebayShop(sq, '&_sacat=212&LH_Auction=1&_sop=1', tag)],
    ['Hobby boxes', 'Sealed boxes and cases', ebayShop(sq + ' hobby (box,case)', '&_sop=15', tag)],
    ['Autographs', 'Signed cards from the set', ebayShop(sq, '&_sacat=261328&Autographed=Yes', tag)],
    ['SuperFractors & 1/1s', 'One-of-ones', ebayShop(sq + ' (superfractor,1/1)', '&_sacat=212', tag)],
    rcLast ? [rcLast + ' rookies', 'The RCs in this set', ebayShop(subsetQuery(s, rcRow[1]), '&_sacat=261328&Features=Rookie', tag)]
           : ['Buy It Now', 'Newest listings first', ebayShop(sq, '&_sacat=212&LH_BIN=1&_sop=10', tag)],
    ['Sold prices', 'What they actually sold for', ebayShop(sq, '&_sacat=212&LH_Sold=1&LH_Complete=1&_sop=13', tag)]
  ];
  return `<div class="eshop"><div class="eshop-h"><b>Shop ${esc(s.name)} on eBay</b><span>Affiliate links · we may earn a commission</span></div><div class="eshop-g">` +
    tiles.map(([t, sub, u]) => `<a class="eshop-t" href="${u}" target="_blank" rel="noopener sponsored"><b>${esc(t)}</b><span>${esc(sub)}</span><i aria-hidden="true">↗</i></a>`).join('') + `</div></div>`;
}

// ---- per-set checklist page -------------------------------------------------
/* parallels in a set: one ladder (s.parallels) or one per brand (s.ladders: [{name, rows}]) */
const parCount = s => s.parallels ? s.parallels.length : (s.ladders || []).reduce((a, L) => a + L.rows.filter(r => r[0] !== 'Base').length, 0);   /* base rows aren't parallels */
function setPage(slug, s){
  const canonical = `${SITE}/sets/${slug}`;
  const title = `${s.name} Checklist — Base Set, Parallels & Autos | F1 Card Index`;
  const desc = `Full ${s.name} checklist: ${s.baseSize}-card base set, ${parCount(s)} parallels with print runs${s.upcoming ? '' : ' and odds'}, autographs, inserts and key rookie cards.`;

  const tag = 'set-' + slug, sq = setQuery(s);
  const shopLink = (q, params) => `<a class="shop" href="${ebayShop(q, params, tag)}" target="_blank" rel="noopener sponsored">Shop ↗</a>`;
  const baseRow = r =>
    `<tr><td class="num">#${esc(r[0])}</td><td>${esc(r[1])}${r[3] === 'RC' ? '<span class="rc">RC</span>' : ''}</td><td class="odds">${esc(r[2] || '')}</td><td>${shopLink(subsetQuery(s, r[1]))}</td></tr>`;
  const base = (s.baseDrivers || []).map(baseRow).join('');
  /* multi-brand sets: one base table and one parallel ladder per brand */
  const short = n => String(n).replace(/^Topps /, '');
  const ladders = (s.ladders || []).map(L => `<h3 class="grp">${esc(L.name)} <span class="d">${L.rows.length} versions</span></h3><div class="panel"><table><thead><tr><th>Parallel</th><th># / Run</th><th>Note</th><th></th></tr></thead><tbody>${
    L.rows.map(p => `<tr><td>${esc(p[0])}</td><td class="pr">${p[1] == null ? '—' : p[1] === 1 ? '1/1' : '/' + p[1]}</td><td class="odds">${esc(p[2] || '')}</td><td><a class="shop" href="${ebayShop(sq + ' ' + short(L.name) + (p[0] === 'Base' ? '' : ' ' + p[0].replace(/ Refractor$/, '')), '&_sacat=212', tag)}" target="_blank" rel="noopener sponsored">Shop ↗</a></td></tr>`).join('')
  }</tbody></table></div>`).join('');
  const groups = (s.baseGroups || []).map(g => `<h3 class="grp">${esc(g.name)} <span class="d">${g.range ? esc(g.range) + ' · ' : ''}${g.rows.length} cards</span></h3>${g.note ? `<p class="config">${esc(g.note)}</p>` : ''}<div class="panel"><table><thead><tr><th>#</th><th>Driver</th><th>Team</th><th></th></tr></thead><tbody>${g.rows.map(baseRow).join('')}</tbody></table></div>`).join('');
  const eshop = eshopPanel(slug, s);


  const par = (s.parallels || []).map(p =>
    `<tr><td>${esc(p[0])}</td><td class="pr">${p[1] != null ? '/' + p[1] : '—'}</td><td class="odds">${esc(p[2] || '')}</td><td><a class="shop" href="${ebayShop(p[0] === 'Base' ? sq : sq + ' ' + p[0], '&_sacat=212', tag)}" target="_blank" rel="noopener sponsored">Shop ↗</a></td></tr>`
  ).join('');

  const autos = (s.autos || []).map(a => `<li>${shopLink(subsetQuery(s, a[0]))}<b>${esc(a[0])}</b><div class="d">${esc(a[1] || '')}</div></li>`).join('');
  const inserts = (s.inserts || []).map(i => `<li>${shopLink(subsetQuery(s, i[0]))}${esc(i[0])}${i[1] ? ' <span class="d">· ' + esc(i[1]) + '</span>' : ''}</li>`).join('');
  const relics = (s.relics || []).map(a => `<li>${shopLink(subsetQuery(s, a[0]))}<b>${esc(a[0])}</b><div class="d">${esc(a[1] || '')}</div></li>`).join('');
  const subs = (s.subsets || []).map(x => `<span class="chip">${esc(x)}</span>`).join('');
  const keys = (s.keyCards || []).map(k => `<li>${esc(k)}</li>`).join('');

  const body = `
<a class="back" href="/sets">← All checklists</a>
<div class="eyebrow">◆ ${esc(s.brand)} · ${esc(s.line)}</div>
<h1>${esc(s.name)}</h1>
<p class="meta"><b>${esc(s.year)}</b> · ${esc(s.tier)}${s.released ? (s.upcoming ? ' · Out ' : ' · Released ') + esc(s.released) : ''}${s.baseSize ? ' · ' + esc(s.baseSize) + '-card base' : ''}</p>
<a class="cta" href="${ebayShop(sq, '', tag)}" target="_blank" rel="noopener sponsored">Shop ${esc(s.name)} on eBay \u2197</a>
${s.blurb ? `<p class="blurb">${esc(s.blurb)}</p>` : ''}
${s.config ? `<p class="config">${esc(s.config)}</p>` : ''}
${eshop}

${keys ? `<h2>Key Cards</h2><ul class="key plain">${keys}</ul>` : ''}

${par ? `<h2>Parallel Ladder</h2><div class="panel"><table><thead><tr><th>Parallel</th><th># / Run</th><th>Odds / Note</th><th></th></tr></thead><tbody>${par}</tbody></table></div>
${AMAZON_ON ? GEAR_ROW : ''}${adSlot()}` : ''}

${ladders ? `<h2>Parallel Ladders</h2><p class="config">Every brand has its own ladder. Print runs as published by checklist trackers; Topps hasn’t released odds yet.</p>${ladders}
${AMAZON_ON ? GEAR_ROW : ''}${adSlot()}` : ''}

${groups ? `<h2>Base Set — by brand</h2>${s.baseNote ? `<p class="config">${esc(s.baseNote)}</p>` : ''}${groups}` : ''}
${base ? `<h2>Base Set — Drivers</h2>${s.baseNote ? `<p class="config">${esc(s.baseNote)}</p>` : ''}<div class="panel"><table><thead><tr><th>#</th><th>Driver</th><th>Team</th><th></th></tr></thead><tbody>${base}</tbody></table></div>` : ''}
${subs ? `<div class="chips" style="margin-top:12px">${subs}</div>` : ''}

${autos ? `<h2>Autographs</h2><div class="panel"><ul class="plain">${autos}</ul></div>` : ''}
${relics ? `<h2>Relics</h2><div class="panel"><ul class="plain">${relics}</ul></div>` : ''}
${inserts ? `<h2>Inserts</h2><div class="panel"><ul class="plain">${inserts}</ul></div>` : ''}

<div data-nl-signup data-source="set"></div>
<div class="foot">Checklist data compiled by <a href="/">The F1 Card Index</a>. Print runs and odds per Topps release info; verify before purchase. Some links are eBay${AMAZON_ON ? ' or Amazon' : ''} affiliate links — we may earn a commission at no extra cost to you.</div>`;
  return shell(title, desc, canonical, body, slug);
}

// ---- /sets index page -------------------------------------------------------
function indexPage(){
  const canonical = `${SITE}/sets`;
  const lineRank = { 'Formula 1': 0, 'Sapphire Edition': 1 };
  const order = slugs.slice().sort((a, b) =>
    SETS[b].year - SETS[a].year
    || (lineRank[SETS[a].line] ?? 2) - (lineRank[SETS[b].line] ?? 2)
    || (SETS[a].brand > SETS[b].brand ? 1 : -1));
  const cards = order.map(slug => {
    const s = SETS[slug];
    return `<a class="setcard" href="/sets/${slug}">
      <span class="yr">${esc(s.year)} · ${esc(s.tier)}${s.upcoming ? ' · out ' + esc(s.released.replace(/, \d{4}$/, '')) : ''}</span>
      <span class="nm">${esc(s.name.replace(s.year + ' ', ''))}</span>
      <span class="sm">${s.baseSize ? esc(s.baseSize) + '-card base · ' : ''}${parCount(s)} parallels</span></a>`;
  }).join('');
  const body = `
<a class="back" href="/">← F1 Card Index</a>
<div class="eyebrow">◆ Set Checklists</div>
<h1>F1 Trading Card Set Checklists</h1>
<p class="meta">Base sets, full parallel ladders with print runs, inserts &amp; autographs — Topps Chrome, Sapphire &amp; Dynasty.</p>
<div class="grid">${cards}</div>
<div data-nl-signup data-source="set"></div>
<div class="foot">Compiled by <a href="/">The F1 Card Index</a>.</div>`;
  return shell('F1 Trading Card Set Checklists — Topps Chrome, Sapphire, Dynasty', 'Complete F1 card set checklists: base sets, parallel ladders with print runs and odds, autographs and inserts for Topps Chrome, Sapphire and Dynasty.', canonical, body);
}

// ---- write ------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
const targets = ONLY || slugs;
if (process.argv.includes('--index')) { fs.writeFileSync(path.join(OUT, 'index.html'), indexPage()); console.log('Wrote sets/index.html'); process.exit(0); }
if (!ONLY) fs.writeFileSync(path.join(OUT, 'index.html'), indexPage());
/* --inject: for pages edited by hand after generation (Chase panels, custom layouts), add the
   Shop on eBay panel and its CSS, tag every eBay link with the page's EPN customid and let their
   searches match "F1" as well as "Formula 1" — without regenerating (which would erase the edits). */
function retagEbay(href, tag){
  const [base, qs] = href.replace(/&amp;/g, '&').split('?');
  if (!qs) return href;
  const parts = qs.split('&').map(kv => { const i = kv.indexOf('='); return i < 0 ? [kv, ''] : [kv.slice(0, i), kv.slice(i + 1)]; });
  for (const p of parts) if (p[0] === '_nkw') {
    let q = decodeURIComponent(p[1].replace(/\+/g, ' '));
    if (!/\(F1,Formula\)/.test(q)) q = q.replace(/\bFormula 1\b/, '(F1,Formula)');
    p[1] = encodeURIComponent(q);
  }
  if (!parts.some(p => p[0] === 'customid')) {
    const at = parts.findIndex(p => p[0] === 'mkevt');
    parts.splice(at < 0 ? parts.length : at, 0, ['customid', encodeURIComponent(tag)]);
  }
  return base + '?' + parts.map(p => p[0] + '=' + p[1]).join('&');
}
function injectPage(slug){
  const file = path.join(OUT, slug + '.html');
  let h = fs.readFileSync(file, 'utf8');
  if (h.includes('class="eshop"')) return 'already has the panel';
  const tag = 'set-' + slug;
  if (!h.includes('</style>')) throw new Error(slug + ': no </style>');
  h = h.replace('</style>', ESHOP_CSS + '\n</style>');
  const body = h.indexOf('<body');
  let at = h.indexOf('<h2', body);
  if (at < 0) throw new Error(slug + ': no <h2> to insert before');
  /* custom layouts wrap each heading in a card: go in front of the wrapper, not inside it */
  const wrap = h.slice(body, at).match(/<(div|section)\b[^>]*>\s*$/);
  if (wrap) at -= wrap[0].length;
  h = h.slice(0, at) + eshopPanel(slug, SETS[slug]) + '\n' + h.slice(at);
  let n = 0;
  h = h.replace(/href="(https:\/\/www\.ebay\.com\/sch\/i\.html\?[^"]+)"/g, (m, u) => { n++; return 'href="' + retagEbay(u, tag) + '"'; });
  fs.writeFileSync(file, h);
  return n + ' eBay links tagged';
}
/* --inject also adds per-card / per-set Shop links to hand-edited pages: a Shop cell on every row of a
   driver table, and a Shop link on every autograph and insert list item. Names come from the page itself. */
const ROWSHOP_CSS = `.shopx{float:right;margin-left:10px;font-size:12px;white-space:nowrap;color:var(--gold);font-weight:600;text-decoration:none}
.shopx:hover{text-decoration:underline}
td .shopx{float:none;margin-left:0}`;
const textOf = x => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
function injectRows(slug, h){
  if (h.includes('class="shopx"')) return [h, 'row links already there'];
  const s = SETS[slug], tag = 'set-' + slug;
  const link = q => `<a class="shopx" href="${ebayShop(q, '&_sacat=212', tag)}" target="_blank" rel="noopener sponsored">Shop ↗</a>`;
  let rows = 0, items = 0;
  /* driver tables */
  h = h.replace(/<table>([\s\S]*?)<\/table>/g, (m, inner) => {
    const head = inner.match(/<thead>([\s\S]*?)<\/thead>/);
    if (!head) return m;
    const ths = [...head[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(x => textOf(x[1]));
    const col = ths.indexOf('Driver');
    if (col < 0) return m;
    let out = inner.replace(/<\/tr>\s*<\/thead>/, '<th></th></tr></thead>');
    out = out.replace(/<tbody>([\s\S]*?)<\/tbody>/, (mm, body) => '<tbody>' + body.replace(/<tr>([\s\S]*?)<\/tr>/g, (r, cells) => {
      const tds = [...cells.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
      if (!tds[col]) return r;
      const name = textOf(tds[col][1].replace(/<span class="rc">[^<]*<\/span>/, ''));
      if (!name) return r;
      rows++;
      return '<tr>' + cells + '<td>' + link(subsetQuery(s, name)) + '</td></tr>';
    }) + '</tbody>');
    return '<table>' + out + '</table>';
  });
  /* autograph and insert lists: every <li> between an Autographs/Inserts heading and the end of its list */
  h = h.replace(/(<h2>(?:Autographs|Inserts|Relics)[^<]*<\/h2>[\s\S]*?)(<\/ul>)/g, (m, sect, end) => sect.replace(/<li>([\s\S]*?)<\/li>/g, (li, body) => {
    let name = body.startsWith('<b>') ? textOf(body.match(/<b>([\s\S]*?)<\/b>/)[1]) : textOf(body.split(/<span class="d">| — /)[0]);
    name = name.replace(/\s*\(\d+\)$/, '').replace(/^\d{4}\s+/, '');
    if (!name || /^signers\b|\binclude\b/i.test(name)) return li;
    items++;
    return '<li>' + link(subsetQuery(s, name)) + body + '</li>';
  }) + end);
  if (rows || items) h = h.replace('</style>', ROWSHOP_CSS + '\n</style>');
  return [h, rows + ' card rows, ' + items + ' set items'];
}
/* --panel-refresh rebuilds only the "Shop on eBay" panel on existing pages (hand-edited ones included) */
if (process.argv.includes('--panel-refresh')) {
  for (const slug of targets) {
    const file = path.join(OUT, slug + '.html');
    const h = fs.readFileSync(file, 'utf8');
    const a = h.indexOf('<div class="eshop">'), g = h.indexOf('<div class="eshop-g">', a), b = h.indexOf('</div></div>', g);
    if (a < 0 || g < 0 || b < 0 || h.indexOf('<div class="eshop">', a + 1) >= 0) throw new Error(slug + ': expected one eBay panel');
    fs.writeFileSync(file, h.slice(0, a) + eshopPanel(slug, SETS[slug]) + h.slice(b + '</div></div>'.length));
    console.log(slug + ': panel refreshed');
  }
  process.exit(0);
}
/* --counts-script adds only the live-counts script to existing pages (hand-edited ones included) */
if (process.argv.includes('--counts-script')) {
  for (const slug of targets) {
    const file = path.join(OUT, slug + '.html');
    let h = fs.readFileSync(file, 'utf8');
    if (h.includes('/sets/ebay-counts.js')) { console.log(slug + ': already has it'); continue; }
    if (h.split('</body>').length !== 2) throw new Error(slug + ': expected one </body>');
    fs.writeFileSync(file, h.replace('</body>', countsTag(slug) + '</body>'));
    console.log(slug + ': added');
  }
  process.exit(0);
}
if (process.argv.includes('--inject')) {
  for (const slug of targets) {
    let msg = injectPage(slug);
    const file = path.join(OUT, slug + '.html');
    const [h, rmsg] = injectRows(slug, fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, h);
    console.log(slug + ': ' + msg + '; ' + rmsg);
  }
  process.exit(0);
}
for (const slug of targets) fs.writeFileSync(path.join(OUT, slug + '.html'), setPage(slug, SETS[slug]));
console.log('Wrote ' + (ONLY ? '' : 'sets/index.html + ') + targets.length + ' checklist page(s) to ./sets/: ' + targets.join(', '));
