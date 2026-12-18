#!/usr/bin/env node
/* ============================================================================
   generate_sets_pages.js  —  /sets and /sets/<slug>.html, in the homepage's look
   (sidebar, Light/Dark, fonts: tools/site-shell.js) with each set's market from
   the sales data (tools/set-market.js + sets/market.js). The catalogue is the SETS
   object inside hub.html.

     node generate_sets_pages.js            rebuild /sets, restyle every set page
                                            (content kept — hand-built panels like
                                            the 2025 "The Chase" survive) and refresh
                                            its market numbers; new sets get a page
     node generate_sets_pages.js --only a,b rebuild those pages' content from hub.html
                                            (erases hand edits on them)
     node generate_sets_pages.js --index    /sets only

   Needs the network: market numbers come from Supabase (public read). If it's
   unreachable, pages keep the numbers they already have.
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
/* ---- the homepage's look: shell from tools/site-shell.js; market numbers from tools/set-market.js,
   rendered with the same templates the browser uses to refresh them (sets/market.js) ---- */
const SHELL = require('./tools/site-shell');
const MK = require('./tools/set-market');
const T = require('./sets/market.js');

const lineOf = slug => /composite/.test(slug) ? 'composite' : /carbon/.test(slug) ? 'carbon' : /lights-out/.test(slug) ? 'lightsout'
  : /logofractor/.test(slug) ? 'logofractor' : /sapphire/.test(slug) ? 'sapphire' : /dynasty/.test(slug) ? 'dynasty' : 'chrome';
const LINE = {
  chrome:      { name: 'Chrome',      color: '#8d9aa5' },
  sapphire:    { name: 'Sapphire',    color: '#2f6bff' },
  dynasty:     { name: 'Dynasty',     color: '#c19a3c' },
  logofractor: { name: 'LogoFractor', color: '#ED1C24' },
  lightsout:   { name: 'Lights Out',  color: '#7c4dff' },
  carbon:      { name: 'Carbon',      color: '#5b5b5b' },
  composite:   { name: 'Composite',   color: '#e3b341' }
};
const shortName = slug => SETS[slug].year + ' ' + LINE[lineOf(slug)].name;
const releasedAt = s => { const t = Date.parse(String(s.released || '').replace(/\s*\(.*\)\s*$/, '')); return isNaN(t) ? null : t; };
const NOW = Date.now();
const isNew = s => { const t = releasedAt(s); return !s.upcoming && t != null && t <= NOW && NOW - t < 120 * 864e5; };
const isoDay = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const driversById = D => { const o = {}; ((D && D.drivers) || []).forEach(d => { o[d.id] = d; }); return o; };
/* box art per set (tools/data/set-boxes.js → /img/sets/<slug>.webp) */
const BOXES = require('./tools/data/set-boxes.js');
Object.keys(BOXES).forEach(sl => { if (!SETS[sl]) throw new Error('set-boxes.js: unknown set ' + sl); });
const boxOf = slug => BOXES[slug] && fs.existsSync(path.join(ROOT, 'img', 'sets', slug + '.webp')) ? Object.assign({ img: '/img/sets/' + slug + '.webp' }, BOXES[slug]) : null;
const setMeta = slug => ({ short: shortName(slug), name: SETS[slug].name, upcoming: !!SETS[slug].upcoming, released: SETS[slug].released || '', year: SETS[slug].year, line: LINE[lineOf(slug)].name, box: boxOf(slug) });
const jsonScript = (id, o) => `<script type="application/json" id="${id}">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
/* what the browser merges with the live view: the hand-entered sales the view doesn't have */
const extrasFor = (mk, slug, n) => { const m = mk && mk.bySet[slug]; return m ? { n: m.extra.n, vol: Math.round(m.extra.vol), top: m.extra.top.slice(0, n) } : { n: 0, vol: 0, top: [] }; };
const marketOf = (mk, slug) => mk && mk.bySet[slug] ? mk.bySet[slug].merged : null;

/* the set page's own content, restyled in the homepage's language (scoped to .setpage) */
const SETPAGE_CSS = `
/* ---------- set checklist page ---------- */
.setpage{max-width:980px}
.setpage a:not([class]){color:var(--teal);text-decoration:none}
.setpage a:not([class]):hover{text-decoration:underline}
.setpage .back{display:inline-flex;align-items:center;min-height:24px;font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);text-decoration:none;margin:0 0 12px}
.setpage .back:hover{color:var(--gold)}
.setpage .eyebrow{margin:0 0 10px}
.setpage h1{margin:0 0 12px}
.setpage h1 .accent{color:var(--lc,var(--gold))}
.setpage .meta,.setpage .sub{color:var(--muted);font-size:14px;margin:0 0 16px}
.setpage .meta b,.setpage .sub b{color:var(--txt);font-weight:600}
.setpage .blurb{font-size:15px;line-height:1.6;margin:16px 0 8px;max-width:75ch;text-wrap:pretty}
.setpage .config{font-size:13px;color:var(--muted);margin:0 0 10px;max-width:80ch;text-wrap:pretty}
.setpage h2{font:700 22px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.5px;margin:38px 0 14px;display:flex;align-items:center;gap:8px;text-wrap:balance}
.setpage h3.grp{font:700 18px/1.1 var(--disp);text-transform:uppercase;letter-spacing:.4px;margin:26px 0 10px}
.setpage .grp .d{font:600 10px var(--mono);letter-spacing:.12em;color:var(--muted);margin-left:8px;text-transform:uppercase}
.setpage .panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);overflow:hidden}
.setpage .panel table{margin:0}
.setpage table{width:100%;border-collapse:collapse;font-size:14px}
.setpage th,.setpage td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top}
.setpage th{background:var(--panel2);font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.setpage tr:last-child td{border-bottom:none}
.setpage tbody tr:hover{background:var(--panel2)}
.setpage .num{font:600 12px var(--mono);color:var(--muted);width:60px;white-space:nowrap}
.setpage .rc{display:inline-block;font:700 9.5px/1 var(--mono);letter-spacing:.08em;color:var(--btn-ink);background:var(--up);border-radius:999px;padding:3px 6px 2px;margin-left:7px;vertical-align:2px}
.setpage .pr{font:700 13px var(--mono);color:var(--gold);white-space:nowrap;font-variant-numeric:tabular-nums}
.setpage .odds{color:var(--muted);font-size:13px}
.setpage .r{text-align:right}
.setpage .mono{font-family:var(--mono)}
.setpage .gold{color:var(--gold);font-weight:700}
.setpage ul.plain{list-style:none;padding:0;margin:0}
.setpage ul.plain li{padding:10px 14px;border-bottom:1px solid var(--line);font-size:14px}
.setpage ul.plain li:last-child{border-bottom:none}
.setpage ul.plain li .d{color:var(--muted);font-size:13px}
.setpage .chips{display:flex;flex-wrap:wrap;gap:6px}
.setpage .chip{cursor:default}
.setpage .chip:hover{border-color:var(--line)}
.setpage .key{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--lc,var(--gold));border-radius:var(--r);box-shadow:var(--shadow);margin:0}
.setpage .key li{padding:10px 16px}
.setpage .shop,.setpage .shopx{font:600 12px var(--sans);white-space:nowrap;color:var(--gold);text-decoration:none}
.setpage .shop:hover,.setpage .shopx:hover{text-decoration:underline}
.setpage ul.plain li .shop,.setpage .shopx{float:right;margin-left:10px}
.setpage td .shopx{float:none;margin-left:0}
.setpage .shop.live b,.setpage .shopx.live b{color:var(--txt)}
.setpage .cta{display:inline-flex;align-items:center;gap:8px;font:700 13px var(--sans);background:var(--gold);color:var(--btn-ink);border:1px solid var(--gold);border-radius:10px;padding:11px 16px;text-decoration:none;margin:2px 0 6px}
.setpage .cta:hover{filter:brightness(1.08)}
.setpage .eshop{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--lc,var(--gold));border-radius:var(--r);box-shadow:var(--shadow);padding:18px 20px 20px;margin:22px 0 0}
.setpage .eshop-h{display:flex;justify-content:space-between;align-items:baseline;gap:6px 16px;flex-wrap:wrap;margin:0 0 12px}
.setpage .eshop-h b{font:700 20px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.4px}
.setpage .eshop-h span{font:600 10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.setpage .eshop-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:10px}
.setpage .eshop-t{position:relative;display:flex;flex-direction:column;gap:3px;min-height:72px;padding:12px 34px 12px 14px;border-radius:12px;background:var(--panel2);border:1px solid var(--line);border-top:3px solid var(--lc,var(--gold));color:var(--txt);text-decoration:none;transition:transform .15s,border-color .15s}
.setpage .eshop-t b{font-weight:700;font-size:14.5px}
.setpage .eshop-t span{font-size:12px;line-height:1.35;color:var(--muted)}
.setpage .eshop-t i{position:absolute;top:10px;right:12px;font-style:normal;font-weight:700;color:var(--gold)}
.setpage .eshop-t:hover{transform:translateY(-2px);border-color:var(--gold);border-top-color:var(--lc,var(--gold))}
.setpage .gear{font-size:13px;color:var(--muted);margin:10px 2px 0}
.setpage .gear a{color:var(--gold);font-weight:600;white-space:nowrap}
.setpage .chgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px;margin-top:8px}
.setpage .ch{position:relative;background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);padding:14px 16px}
.setpage .ch .nm{font:700 18px/1.1 var(--disp);text-transform:uppercase;letter-spacing:.4px;margin:0 0 2px}
.setpage .ch .tier{position:absolute;top:12px;right:12px;font:600 9.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--gold);border:1px solid var(--line);border-radius:999px;padding:3px 7px 2px}
.setpage .ch .tier.sp{color:var(--ink)}
.setpage .ch .tier.oneone{color:var(--down)}
.setpage .ch .st{font-size:12.5px;color:var(--muted);margin:6px 0 4px;line-height:1.6}
.setpage .ch .st b{color:var(--txt)}
.setpage .ch .st .pr{color:var(--gold)}
.setpage .ch .live{color:var(--up);font-weight:700}
.setpage .ch a.sh{font:600 12px var(--sans);color:var(--gold);text-decoration:none}
.setpage .pills{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 18px}
.setpage .pill{background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:5px 13px;font-size:12.5px;color:var(--muted)}
.setpage .pill b{color:var(--gold)}
.setpage .card{padding:18px 20px;margin:0 0 16px}
.setpage .card h2{margin:0 0 12px}
.setpage .card.blurb{background:linear-gradient(100deg,color-mix(in srgb,var(--lc,var(--gold)) 10%,var(--panel)),var(--panel))}
.setpage .note{font-size:12.5px;color:var(--muted);margin-top:10px}
.setpage .set-foot{margin:30px 0 0;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;max-width:90ch}
.setpage .set-foot a{color:var(--gold);text-decoration:none}
/* the market section */
.media{position:relative;display:block;aspect-ratio:4/5;background:var(--panel2);border-bottom:1px solid var(--line);overflow:hidden}
.media img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:12px;transition:transform var(--dur-2) var(--ease)}
.tile{position:absolute;inset:0;display:grid;place-items:center;font:800 40px var(--disp);letter-spacing:1px;color:var(--tc,var(--muted));background:linear-gradient(160deg,color-mix(in srgb,var(--tc,var(--muted)) 14%,var(--panel2)),var(--panel2))}
.smk{margin:34px 0 0}
.setpage .smk .sec-h{margin-bottom:8px}
.setpage .smk .sec-h h2{margin:0}
.smk-lede{color:var(--muted);margin:0 0 14px;max-width:72ch;font-size:13.5px;text-wrap:pretty}
.smk-k{margin-bottom:4px}
.smk-k .kpi{padding:14px 16px}
.smk-k .kpi-v{font-size:22px;margin:8px 0 2px}
.smk-h{font:700 16px/1 var(--disp);text-transform:uppercase;letter-spacing:.4px;margin:22px 0 10px}
.smk-h span{font:600 10px var(--mono);letter-spacing:.12em;color:var(--muted);margin-left:8px}
.smk-g{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(156px,1fr);gap:10px;overflow-x:auto;scroll-snap-type:x proximity;padding:2px 2px 10px;scrollbar-width:thin}
.smk-c{display:flex;flex-direction:column;overflow:hidden;text-decoration:none;color:var(--txt);scroll-snap-align:start;border-top:3px solid var(--tc,var(--line));transition:border-color var(--dur-1) var(--ease)}
.smk-c:hover{border-color:var(--gold);border-top-color:var(--tc,var(--gold))}
.smk-c:hover .media img{transform:scale(1.04)}
.smk-c .b{display:flex;flex-direction:column;gap:2px;padding:10px 12px 12px}
.smk-c .p{font:700 16px var(--mono);font-variant-numeric:tabular-nums}
.smk-c .w{font-weight:600;font-size:13px}
.smk-c .t{font-size:12px;line-height:1.35;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.smk-c .m{font:600 9.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-top:4px}
.smk-l{list-style:none;margin:0;padding:4px 16px}
.setpage .smk-l li a{display:grid;grid-template-columns:100px minmax(0,1fr) auto;gap:12px;align-items:center;padding:11px 0;border-top:1px solid var(--line);text-decoration:none;color:var(--txt)}
.setpage .smk-l li:first-child a{border-top:0}
.smk-l li a:hover .who b{color:var(--gold)}
.smk-p{font:700 14px var(--mono);font-variant-numeric:tabular-nums}
.smk-d{font:600 10px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
.smk-none{color:var(--muted);margin:0;padding:16px 18px;border:1px dashed var(--line);border-radius:var(--r)}
@media (max-width:760px){
  .smk-k{grid-template-columns:repeat(2,minmax(0,1fr))}
  .setpage .smk-l li a{grid-template-columns:84px minmax(0,1fr)}
  .smk-d{grid-column:2}
  .setpage .eshop{padding:16px}
  .setpage .eshop-g{display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px 2px;scroll-snap-type:x proximity}
  .setpage .eshop-g::-webkit-scrollbar{display:none}
  .setpage .eshop-t{flex:0 0 150px;scroll-snap-align:start}
  .setpage th,.setpage td{padding:9px 10px}
}
@media (prefers-reduced-motion:reduce){.setpage .eshop-t:hover{transform:none}}
/* ---------- set page layout: header, photo rail, tabs (sets/set-page.js) ---------- */
.sp{max-width:1240px;display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"head" "rail" "body";gap:20px;align-items:start}
.sp-head{grid-area:head;min-width:0}
.sp-rail{grid-area:rail;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-content:start}
.sp-body{grid-area:body;min-width:0}
.sp-eyebrow{display:flex;align-items:center;gap:10px;margin:0 0 10px;font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.sp-eyebrow i{width:22px;height:4px;border-radius:2px;background:var(--lc,var(--red));transform:skewX(-20deg)}
.sp-head h1{margin:0 0 14px}
.sp-facts{list-style:none;display:flex;flex-wrap:wrap;gap:8px 20px;margin:0 0 16px;padding:0;font-size:13.5px;color:var(--muted)}
.sp-facts li{display:inline-flex;align-items:center;gap:7px}
.sp-facts svg{width:16px;height:16px;flex:none}
.sp-facts b{color:var(--txt);font-weight:600}
.sp-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 14px}
.sp-actions .btn svg{width:15px;height:15px}
.sp-got{font:600 10.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--up);border:1px solid color-mix(in srgb,var(--up) 45%,var(--line));border-radius:999px;padding:7px 11px}
.sp-src{font:600 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);text-decoration:none;padding:6px 4px}
.sp-src:hover{color:var(--gold)}
.sp-mkt{margin:0 0 12px;padding:10px 14px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--lc,var(--gold));border-radius:12px;font-size:13.5px;color:var(--muted);text-wrap:pretty}
.sp-mkt .label{margin-right:6px}
.sp-mkt b{color:var(--txt);font:700 13.5px var(--mono)}
.setpage .sp-mkt a{color:var(--gold);font-weight:600;text-decoration:none;white-space:nowrap}
.setpage .sp-mkt a:hover{text-decoration:underline}
.sp-head .blurb{margin:4px 0 0}
.sp-head .card.blurb{margin:8px 0 0}
/* photo rail */
.sp-gal{margin:0;background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);overflow:hidden}
.box{position:absolute;top:var(--oy,50%);left:var(--ox,50%);height:var(--size,82%);transform:translate(-50%,-50%);filter:drop-shadow(0 10px 12px rgba(4,4,10,.32));transition:transform var(--dur-2) var(--ease);pointer-events:none}
.box img{display:block;height:100%;width:auto;max-width:none;clip-path:var(--shape,none)}
.sp-gal-stage{position:relative;height:220px;overflow:hidden;background:linear-gradient(150deg,color-mix(in srgb,var(--lc) 26%,var(--panel2)),var(--panel2) 72%)}
.sp-gal-credit{position:absolute;right:10px;bottom:8px;font:600 9px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.sp-gal-cap .sp-gal-n:first-child{margin-left:0}
.sp-gal-rec{margin-left:auto;font-size:12px}
.sp-gal-cap .sp-gal-rec b{font-size:13px}
.sp-gal-th{position:relative}
.sp-gal-pr{position:absolute;left:50%;bottom:5px;transform:translateX(-50%);padding:2px 6px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--txt);font:700 10px var(--mono);white-space:nowrap}
.sp-gal-main{position:relative;display:block;width:100%;height:clamp(240px,34vh,340px);padding:16px;border:0;border-radius:0;cursor:zoom-in;background:linear-gradient(150deg,color-mix(in srgb,var(--lc) 26%,var(--panel2)),var(--panel2) 72%)}
.sp-gal-main img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 12px 16px rgba(0,0,0,.28));transition:transform var(--dur-2) var(--ease)}
.sp-gal-main:hover img{transform:scale(1.03)}
.sp-gal-cap{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin:0;padding:10px 14px 12px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.sp-gal-cap b{color:var(--txt);font:700 16px var(--mono)}
.sp-gal-n{margin-left:auto;font:600 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase}
.sp-gal-t{flex-basis:100%;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sp-gal-ths{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:0 14px 14px}
.sp-gal-th{height:104px;padding:6px 6px 22px;border:1px solid var(--line);border-radius:8px;background:var(--panel2);cursor:zoom-in}
.sp-gal-th img{width:100%;height:100%;object-fit:contain}
.sp-gal-th:hover{border-color:var(--gold)}
.sp-gal-empty{position:relative;height:200px;overflow:hidden;background:linear-gradient(150deg,color-mix(in srgb,var(--lc) 28%,var(--panel2)),var(--panel2) 72%)}
.sp-gal-yr{position:absolute;left:14px;bottom:-18px;font:800 96px/1 var(--disp);letter-spacing:-1px;color:color-mix(in srgb,var(--lc) 45%,transparent)}
.sp-gal-ln{position:absolute;left:16px;top:14px;font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--txt);background:color-mix(in srgb,var(--panel) 80%,transparent);border:1px solid var(--line);border-radius:999px;padding:4px 8px 3px}
.setpage .sp-rh{display:block;margin:0 0 10px;font:700 16px/1 var(--disp);text-transform:uppercase;letter-spacing:.4px}
.sp-keys{display:none;background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);padding:14px 16px}
.sp-keys ul{list-style:none;margin:0;padding:0;display:grid;gap:8px;font-size:12.5px;line-height:1.45}
.sp-keys li{position:relative;padding-left:14px}
.sp-keys li::before{content:"";position:absolute;left:0;top:.55em;width:6px;height:6px;border-radius:2px;background:var(--lc,var(--red))}
.setpage .sp-rail .eshop{margin:0}
/* tabs, search, check-offs */
.sp-tabs{display:flex;gap:2px;margin:0 0 14px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
.sp-tabs::-webkit-scrollbar{display:none}
.sp-tab{flex:none;margin-bottom:-1px;padding:10px 12px 11px;border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);font:600 13.5px var(--sans);white-space:nowrap;cursor:pointer}
.sp-tab:hover{color:var(--txt)}
.sp-tab[aria-selected="true"]{color:var(--txt);border-bottom-color:var(--red)}
.sp-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0 0 12px}
.sp-search{position:relative;flex:1 1 240px;max-width:440px}
.sp-search input{width:100%;font:inherit;color:var(--txt);background:var(--panel);border:1px solid var(--field-line);border-radius:10px;padding:9px 12px 9px 36px}
.sp-search svg{position:absolute;left:12px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.sp-count{margin-left:auto;font:600 10.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.sp-empty{margin:0 0 12px;padding:14px 16px;border:1px dashed var(--line);border-radius:12px;color:var(--muted)}
.sp-panel{outline:none}
.setpage .sp-panel > h2:first-child,.setpage .sp-panel > .card:first-child,.setpage .sp-panel > .smk:first-child{margin-top:0}
.sp-hide{display:none!important}
.setpage th.ck,.setpage td.ck{width:42px;padding-right:0}
.setpage .ck-box{width:18px;height:18px;margin:0;vertical-align:-4px;accent-color:var(--up);cursor:pointer}
.setpage li > .ck-box{margin:0 10px 0 0}
.setpage tr.got td,.setpage li.got{background:color-mix(in srgb,var(--up) 9%,transparent)}
/* photo viewer */
.sp-lb{width:min(92vw,560px);max-width:none;padding:0;border:0;background:transparent;color:var(--txt)}
.sp-lb::backdrop{background:rgba(0,0,0,.78)}
.sp-lb-in{position:relative;padding:18px 18px 16px;background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.sp-lb img{display:block;width:100%;height:min(62vh,560px);object-fit:contain;background:var(--panel2);border-radius:10px}
.sp-lb-cap{display:grid;justify-items:center;gap:2px;margin:12px 0 0;text-align:center}
.sp-lb-p{font:700 22px var(--mono)}
.sp-lb-t{font-weight:600}
.sp-lb-m,.sp-lb-n{font:600 10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.sp-lb-go{margin:8px 0 4px;color:var(--gold);font-weight:600;text-decoration:none}
.sp-lb-go:hover{text-decoration:underline}
.sp-lb-x,.sp-lb-nav{position:absolute;display:grid;place-items:center;width:40px;height:40px;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--panel);color:var(--txt);cursor:pointer;box-shadow:var(--shadow)}
.sp-lb-x{top:10px;right:10px;z-index:1}
.sp-lb-nav{top:calc(18px + min(62vh,560px) / 2 - 20px)}
.sp-lb-prev{left:8px}
.sp-lb-next{right:8px}
.sp-lb-x svg,.sp-lb-nav svg{width:18px;height:18px}
.sp-toast{position:fixed;left:50%;bottom:24px;z-index:60;transform:translateX(-50%);padding:10px 16px;border-radius:999px;background:var(--txt);color:var(--bg);font:600 13px var(--sans);box-shadow:var(--shadow)}
@media (max-width:900px){.sp-toast{bottom:calc(84px + env(safe-area-inset-bottom))}}
@media (min-width:1240px){
  .sp{grid-template-columns:300px minmax(0,1fr);grid-template-areas:"rail head" "rail body";column-gap:32px;row-gap:18px}
  /* the column scrolls with the page (no scrollbar of its own); only the eBay panel stays in view */
  .sp-rail{display:block;align-self:stretch}
  .sp-keys{display:block;margin-top:12px}
  .setpage .sp-rail .eshop{position:sticky;top:76px;margin-top:12px;padding:14px 16px 16px}
  .setpage .sp-rail .eshop-h b{font-size:16px}
  .setpage .sp-rail .eshop-g{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
  .setpage .sp-rail .eshop-t{min-height:0;padding:8px 26px 8px 10px;border-top-width:2px}
  .setpage .sp-rail .eshop-t b{font-size:12.5px}
  .setpage .sp-rail .eshop-t span{display:none}
  .setpage .sp-rail .eshop-t i{top:7px;right:9px}
}
`;

/* ---- set page layout (Dec 2026): header, photo rail, section tabs — runtime in sets/set-page.js ----
   The page's own sections (between the <!--content--> markers) are kept as they are, each tagged
   with the tab it belongs to (data-tab). The header, the photo rail with the eBay panel, the
   market tab and the tab bar are rebuilt from hub.html and the sales data on every run. Without
   JavaScript every section shows, stacked, as before. */
const { blocks } = require('./tools/html-blocks');
const TABS = [['parallels', 'Parallels'], ['base', 'Base cards'], ['autos', 'Autographs'], ['relics', 'Relics'], ['inserts', 'Inserts'],
  ['chase', 'The Chase'], ['market', 'Market'], ['info', 'Set info']];
const tabOf = h2 => {
  const t = h2.toLowerCase();
  return /^key cards/.test(t) ? 'info' : /^the chase/.test(t) ? 'chase' : /^parallel/.test(t) ? 'parallels' : /^base set/.test(t) ? 'base'
    : /^autograph/.test(t) ? 'autos' : /^relic/.test(t) ? 'relics' : /^insert/.test(t) ? 'inserts' : 'info';
};
const unesc = x => String(x).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const plain = h => unesc(String(h).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const lis = h => [...String(h).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(m => plain(m[1])).filter(Boolean);
/* set (or replace) data-tab on a node's opening tag */
const tagged = (html, tab) => html.replace(/^<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/,
  (m, name, attrs, sc) => '<' + name + attrs.replace(/\sdata-tab="[^"]*"/, '') + ' data-tab="' + tab + '"' + sc + '>');

/* a page's content → its blurb, its nodes tagged by tab, and its key cards (for the rail) */
function splitContent(content, prevBlurb) {
  const bs = blocks(content);
  const hasBase = bs.some(b => b.h2 && /^base set/i.test(plain(b.h2)));
  let blurb = prevBlurb || '', tab = null, wantKeys = false;
  const nodes = [], keys = [];
  for (const b of bs) {
    if (b.type !== 'el') { if (b.type === 'comment' && !/^<!--\/?(market|blurb)-->$/.test(b.html)) nodes.push(b.html); continue; }
    const cls = ' ' + b.cls + ' ';
    if (/ (smk|eshop) /.test(cls)) continue;                                              /* rebuilt every run */
    if (tab === null && (b.tag === 'h1' || / (back|eyebrow|meta|cta|sub|pills) /.test(cls))) continue;    /* the old header */
    if (tab === null && / blurb /.test(cls)) { blurb = b.html; continue; }
    if (/ set-foot /.test(cls) || /\sdata-nl-signup\b/.test(b.attrs)) { nodes.push(tagged(b.html, 'all')); continue; }
    if (b.h2) {
      const h = plain(b.h2);
      tab = tabOf(h); wantKeys = /^key cards/i.test(h);
      if (wantKeys && b.tag !== 'h2') { keys.push(...lis(b.html)); wantKeys = false; }   /* Lights Out: heading and list in one card */
    } else if (wantKeys && / key /.test(cls)) { keys.push(...lis(b.html)); wantKeys = false; }
    nodes.push(tagged(b.html, tab === null || (/ chips /.test(cls) && !hasBase) ? 'info' : tab));
  }
  return { blurb, nodes, keys };
}

const SP_ICONS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-cards" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="12" height="15" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/></symbol>
<symbol id="i-layers" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/><path d="m2 18 10 5 10-5" opacity=".5"/></symbol>
<symbol id="i-pen" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16c1.6-3.4 3.4-8 5.2-8 1.8 0-.6 7.4 1.2 7.4 1.6 0 2.6-5 4.3-5 1.5 0 .1 4 1.5 4 1.1 0 2.1-1.4 3.8-2.4"/><path d="M3 20.5h18"/></symbol>
<symbol id="i-cal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></symbol>
<symbol id="i-link" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></symbol>
<symbol id="i-prev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></symbol>
<symbol id="i-next" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></symbol>
</svg>`;
const SP_VIEWER = `<dialog class="sp-lb" id="spLb" aria-label="Card photo"><div class="sp-lb-in">
<button type="button" class="sp-lb-x" aria-label="Close"><svg aria-hidden="true"><use href="#i-x"/></svg></button>
<img alt="">
<button type="button" class="sp-lb-nav sp-lb-prev" aria-label="Previous photo"><svg aria-hidden="true"><use href="#i-prev"/></svg></button>
<button type="button" class="sp-lb-nav sp-lb-next" aria-label="Next photo"><svg aria-hidden="true"><use href="#i-next"/></svg></button>
<p class="sp-lb-cap"><b class="sp-lb-p"></b><span class="sp-lb-t"></span><span class="sp-lb-m"></span><a class="sp-lb-go" href="/#sales">Open the sale page &rarr;</a><span class="sp-lb-n"></span></p>
</div></dialog>`;

const relShort = s => { const m = String(s.released || '').match(/^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/); return m ? m[1].slice(0, 3) + ' ' + m[2] + ', ' + m[3] : String(s.released || ''); };
function spHead(slug, s, m, blurb) {
  const n = (s.autos || []).length;
  const facts = [
    s.baseSize ? ['i-cards', `<b>${esc(s.baseSize)}</b> base cards`] : null,
    parCount(s) ? ['i-layers', `<b>${parCount(s)}</b> parallels`] : null,
    n ? ['i-pen', `<b>${n}</b> autograph ${n === 1 ? 'set' : 'sets'}`] : null,
    s.released ? ['i-cal', (s.upcoming ? 'Out ' : 'Released ') + esc(relShort(s))] : null
  ].filter(Boolean);
  const strip = T.headStrip(m);
  return `<header class="sp-head">
  <a class="back" href="/sets">&larr; All set checklists</a>
  <p class="sp-eyebrow"><i aria-hidden="true"></i>Formula 1 &middot; ${esc(s.tier)}</p>
  <h1>${esc(s.name.replace(/ Formula 1$/, ''))}</h1>
  <ul class="sp-facts">${facts.map(([ic, h]) => `<li><svg aria-hidden="true"><use href="#${ic}"/></svg>${h}</li>`).join('')}</ul>
  <div class="sp-actions">
    <a class="btn" href="${ebayShop(setQuery(s), '', 'set-' + slug)}" target="_blank" rel="noopener sponsored">Shop on eBay &#8599;</a>
    <button type="button" class="btn ghost" data-copy><svg aria-hidden="true"><use href="#i-link"/></svg>Copy link</button>
    <span class="sp-got" id="spGot" hidden></span>
    ${s.source ? `<a class="sp-src" href="${esc(s.source)}" target="_blank" rel="noopener">Topps’ checklist &#8599;</a>` : ''}
  </div>
  <p class="sp-mkt" id="spMkt"${strip ? '' : ' hidden'}>${strip}</p>
  <!--blurb-->${blurb}<!--/blurb-->
</header>`;
}
function spRail(slug, s, m, drivers, keys) {
  return `<aside class="sp-rail" aria-label="Photos, key cards and eBay">
  <figure class="sp-gal" id="spGal">${T.gallery(m, setMeta(slug), drivers)}</figure>
  ${keys.length ? `<div class="sp-keys"><h2 class="sp-rh">Key cards</h2><ul>${keys.map(k => `<li>${esc(k)}</li>`).join('')}</ul></div>` : ''}
  ${eshopPanel(slug, s)}
</aside>`;
}
function spBody(slug, m, drivers, nodes) {
  const present = new Set(nodes.map(h => (h.match(/^<[a-zA-Z][\w-]*\b[^>]*?\sdata-tab="([^"]+)"/) || [])[1]).filter(Boolean));
  present.add('market');
  const tabs = TABS.filter(([id]) => present.has(id));
  return `<div class="sp-body">
  <div class="sp-tabs" role="tablist" aria-label="Checklist sections" hidden>${tabs.map(([id, label]) =>
    `<button type="button" role="tab" class="sp-tab" id="tab-${id}" data-tab="${id}" aria-controls="panel-${id}" aria-selected="false" tabindex="-1">${label}</button>`).join('')}</div>
  <div class="sp-tools" hidden>
    <div class="sp-search"><svg aria-hidden="true"><use href="#i-search"/></svg><label class="vh" for="spQ">Search this section</label><input id="spQ" type="search" autocomplete="off" spellcheck="false" placeholder="Search…"></div>
    <button type="button" class="chip sp-only" id="spOnly" aria-pressed="false">Checked only</button>
    <span class="sp-count" id="spCount" aria-live="polite"></span>
  </div>
  <p class="sp-empty" id="spEmpty" hidden></p>
  <section class="smk" data-tab="market" aria-labelledby="smk-h"><div class="sec-h"><h2 id="smk-h">The market</h2><a class="more" href="/#sales">Sales archive &rarr;</a></div><p class="smk-lede">What cards from this set have actually sold for: verified sales from Goldin, eBay, Fanatics and more. Each one opens its sale page on the Index.</p><div id="smkBody">${T.marketBody(m, setMeta(slug), drivers)}</div></section>
<!--content-->
${nodes.join('\n')}
<!--/content-->
</div>`;
}

/* a set page in the shell; content = the page's own sections */
function setShell(slug, head, content, mk, prev) {
  const s = SETS[slug], m = marketOf(mk, slug), drivers = driversById(mk ? mk.D : MK.siteData());
  const part = splitContent(content, prev && prev.blurb);
  const x = mk ? { [slug]: extrasFor(mk, slug, 8) } : ((prev && prev.x) || {});
  return SHELL.open({
      title: head.title, desc: head.desc, canonical: head.canonical, css: SETPAGE_CSS, head: AD_HEAD,
      crumbs: [['Set checklists', '/sets'], [s.name.replace(/ Formula 1$/, ''), '']], current: '/sets', bodyAttrs: `data-set="${slug}"`,
      jsonld: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'F1 Card Index', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: 'Set checklists', item: SITE + '/sets' },
        { '@type': 'ListItem', position: 3, name: s.name, item: SITE + '/sets/' + slug }] }
    }) + SP_ICONS +
    `\n<div class="setpage sp" style="--lc:${LINE[lineOf(slug)].color}">\n` +
    spHead(slug, s, m, part.blurb) + '\n' + spRail(slug, s, m, drivers, part.keys) + '\n' + spBody(slug, m, drivers, part.nodes) +
    `\n</div>\n` + SP_VIEWER + '\n' +
    jsonScript('setx', { sets: { [slug]: setMeta(slug) }, x }) +
    SHELL.close({ scripts: [countsTag(slug), '<script src="/nl-signup.js" defer></script>', '<script src="/sets/market.js" defer></script>', '<script src="/sets/set-page.js" defer></script>'] });
}

function headOf(h) {
  const t = h.match(/<title>([\s\S]*?)<\/title>/), d = h.match(/<meta name="description" content="([^"]*)"/), c = h.match(/<link rel="canonical" href="([^"]*)"/);
  if (!t || !d || !c) throw new Error('page head incomplete');
  return { title: unesc(t[1]), desc: unesc(d[1]), canonical: unesc(c[1]) };
}
function prevExtras(h) {
  const m = h.match(/<script type="application\/json" id="setx">([\s\S]*?)<\/script>/);
  try { return m ? JSON.parse(m[1]).x : null; } catch (e) { return null; }
}
const prevBlurb = h => { const m = h.match(/<!--blurb-->([\s\S]*?)<!--\/blurb-->/); return m ? m[1] : null; };
/* the page's own sections: between the markers (pages built by this version), or — first-generation
   pages — everything in <div class="wrap"> after the old site nav, inline scripts included */
function extractContent(h) {
  const a = h.indexOf('<!--content-->'), b = h.indexOf('<!--/content-->');
  if (a >= 0 && b > a) return h.slice(a + '<!--content-->'.length, b).trim();
  const body = h.indexOf('<body');
  let i = h.indexOf('</nav>', body);
  if (body < 0 || i < 0) throw new Error('no old site nav');
  let c = h.slice(i + '</nav>'.length, h.lastIndexOf('</body>'));
  c = c.replace(/(\s*<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>)+\s*$/, '');  /* the page's trailing script tags */
  c = c.replace(/<\/div>\s*$/, '');                                              /* the old .wrap */
  c = c.replace(/^\s*<span class="crumb">[\s\S]*?<\/span>\s*<\/div>/, '');       /* Lights Out: rest of its old header */
  c = c.replace(/<div class="foot">([\s\S]*?)<\/div>/, '<p class="set-foot">$1</p>');
  return c.trim();
}

/* live eBay counts on the driver rows ("14 listed · from $8"): sets/ebay-counts.js reads /api/ebay-set */
const countsTag = slug => `<script src="/sets/ebay-counts.js" data-set="${slug}" defer></script>`;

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
function setPage(slug, s, mk){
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
<p class="set-foot">Checklist data compiled by <a href="/">The F1 Card Index</a>. Print runs and odds per Topps release info; verify before purchase. Some links are eBay${AMAZON_ON ? ' or Amazon' : ''} affiliate links — we may earn a commission at no extra cost to you.</p>`;
  return setShell(slug, { title, desc, canonical }, body, mk);
}

// ---- /sets index page -------------------------------------------------------
const SETS_CSS = `
/* ---------- /sets ---------- */
.sx-hero{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:12px;margin-top:12px}
.sx-next{position:relative;overflow:hidden;display:grid;grid-template-columns:minmax(0,1fr);gap:24px;padding:26px;border-left:4px solid var(--lc)}
.sx-next.has-box{grid-template-columns:minmax(0,1fr) 220px}
.sx-next-art{position:relative;display:block;min-height:230px}
.sx-next-art .box{height:var(--size,82%)}
.sx-next::before{content:"";position:absolute;inset:0;background:linear-gradient(115deg,color-mix(in srgb,var(--lc) 16%,transparent),transparent 60%);pointer-events:none}
.sx-next>*{position:relative}
.sx-next h2{font-size:44px;line-height:.9;margin:12px 0 12px}
.sx-next h2 a{text-decoration:none}
.sx-next-t{color:var(--muted);margin:0 0 18px;max-width:54ch;text-wrap:pretty}
.sx-cd{display:flex;gap:8px;margin:0 0 20px;min-height:58px}
.sx-cd div{display:grid;justify-items:center;align-content:center;min-width:64px;padding:8px 10px 7px;border:1px solid var(--line);border-radius:10px;background:var(--panel)}
.sx-cd b{font:700 26px/1 var(--mono);font-variant-numeric:tabular-nums}
.sx-cd span{font:600 9.5px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin-top:5px}
.sx-next-f{list-style:none;display:flex;flex-wrap:wrap;gap:6px 16px;margin:-6px 0 18px;padding:0;font-size:13px;color:var(--muted)}
.sx-next-f b{font:700 15px var(--mono);color:var(--txt)}
.sx-lbw{padding:18px 18px 14px;display:flex;flex-direction:column}
.sx-lbw .sec-h{margin-bottom:2px}
.sx-lb{list-style:none;margin:6px 0 0;padding:0}
.sx-lb li a{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:10px;padding:11px 4px;border-top:1px solid var(--line);text-decoration:none}
.sx-lb li a:hover .who b{color:var(--gold)}
.rank{font:600 11px var(--mono);color:var(--muted);text-align:center}
.rank.pod{font-weight:700;color:var(--txt);border-radius:5px;padding:3px 0}
.rank.p1{background:color-mix(in srgb,var(--gold) 26%,transparent)}
.rank.p2{background:color-mix(in srgb,#9aa6ad 34%,transparent)}
.rank.p3{background:color-mix(in srgb,#b8733d 28%,transparent)}
.price{font:700 14px var(--mono);font-variant-numeric:tabular-nums}
.sx-lbn{margin:auto 0 0;padding-top:12px;font-size:12px;color:var(--muted)}
.kpi-v.txt{font:800 30px/1.02 var(--disp);text-transform:uppercase;letter-spacing:.3px;margin:10px 0 4px}
.kpi-s a{color:inherit;text-decoration:none}
.kpi-s a:hover{text-decoration:underline}
.sx-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 14px}
.sx-sort{display:inline-flex;align-items:center;gap:8px;margin-left:auto}
.sx-sort select{font:600 12px var(--sans);color:var(--txt);background:var(--panel);border:1px solid var(--field-line);border-radius:10px;padding:7px 10px}
.sx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(262px,1fr));gap:12px}
.sx{position:relative;display:flex;flex-direction:column;overflow:hidden;transition:border-color var(--dur-1) var(--ease)}
.sx:hover{border-color:color-mix(in srgb,var(--lc) 60%,var(--line))}
.sx-art{position:relative;height:172px;overflow:hidden;border-bottom:1px solid var(--line);background:linear-gradient(150deg,color-mix(in srgb,var(--lc) 28%,var(--panel2)),var(--panel2) 72%)}
.sx[data-line="carbon"] .sx-art{background-color:#151515;background-image:linear-gradient(27deg,#1b1b1b 5px,transparent 5px),linear-gradient(207deg,#1b1b1b 5px,transparent 5px),linear-gradient(27deg,#222 5px,transparent 5px),linear-gradient(207deg,#222 5px,transparent 5px),linear-gradient(90deg,#1d1d1d 10px,transparent 10px),linear-gradient(#202020 25%,#1a1a1a 25%,#1a1a1a 50%,transparent 50%,transparent 75%,#252525 75%,#252525);background-position:0 5px,10px 0,0 10px,10px 5px,0 0,0 0;background-size:20px 20px}
.sx-yr{position:absolute;left:14px;bottom:-16px;font:800 84px/1 var(--disp);letter-spacing:-1px;color:color-mix(in srgb,var(--lc) 45%,transparent);pointer-events:none}
.sx[data-line="carbon"] .sx-yr{color:rgba(255,255,255,.14)}
.sx-ln{position:absolute;z-index:1;left:16px;top:14px;font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--txt);background:color-mix(in srgb,var(--panel) 80%,transparent);border:1px solid var(--line);border-radius:999px;padding:4px 8px 3px}
.sx-art > img{position:absolute;right:18px;top:14px;height:calc(100% - 28px);width:auto;max-width:56%;object-fit:contain;filter:drop-shadow(0 12px 16px rgba(0,0,0,.3));transform:rotate(3deg);transition:transform var(--dur-2) var(--ease)}
.sx:hover .sx-art > img{transform:rotate(1deg) scale(1.04)}
.box{position:absolute;top:var(--oy,50%);left:var(--ox,50%);height:var(--size,82%);transform:translate(-50%,-50%);filter:drop-shadow(0 10px 12px rgba(4,4,10,.32));transition:transform var(--dur-2) var(--ease);pointer-events:none}
.box img{display:block;height:100%;width:auto;max-width:none;clip-path:var(--shape,none)}
.sx:hover .box{transform:translate(-50%,-52%) scale(1.04)}
.sx-b{display:flex;flex-direction:column;gap:6px;padding:14px 16px 16px;flex:1}
.sx-l{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;min-height:20px}
.sx-tag{font:700 9.5px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:#16130b;background:#e3b341;border-radius:999px;padding:4px 7px 3px;white-space:nowrap}
.sx-tag.up{background:transparent;color:var(--txt);border:1px solid var(--line)}
.sx-n{font:800 25px/.95 var(--disp);text-transform:uppercase;letter-spacing:.4px;margin:2px 0 0;text-wrap:balance}
.sx-n a{text-decoration:none}
.sx-s{font-size:12.5px;color:var(--muted);margin:0}
.sx-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:6px 0 0;padding:10px 0 0;border-top:1px solid var(--line)}
.sx-kv div{min-width:0}
.sx-kv dt{font:600 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.sx-kv dd{margin:3px 0 0;font:700 15px var(--mono);font-variant-numeric:tabular-nums;white-space:nowrap}
.sx-top{position:relative;z-index:1;font-size:12px;line-height:1.4;color:var(--muted);text-decoration:none;margin-top:8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sx-top b{color:var(--txt);font-weight:600}
.sx-top:hover{color:var(--txt)}
.sx-top span{color:var(--gold);font:600 10px var(--mono);letter-spacing:.1em;text-transform:uppercase}
.sx-none{margin:6px 0 0;padding-top:10px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.sx-e{position:relative;z-index:1;align-self:flex-start;margin-top:auto;padding-top:10px;font:600 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--gold);text-decoration:none}
.sx-e:hover{text-decoration:underline}
.sx-empty{color:var(--muted);margin:16px 0 0}
.linkish{background:none;border:0;padding:0;color:var(--gold);font:inherit;text-decoration:underline;cursor:pointer}
.sx-trk{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px 28px;align-items:center;margin-top:36px}
.sx-trk h2{margin:8px 0 8px}
.sx-trk p{margin:0;color:var(--muted);max-width:56ch}
.sx-trk-l{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.sx-note{font-size:12px;color:var(--muted);margin:28px 0 0;max-width:92ch;text-wrap:pretty}
.sx-note a{color:var(--gold)}
@media (max-width:1120px){.sx-hero{grid-template-columns:minmax(0,1fr)}}
@media (max-width:760px){
  .sx-next{grid-template-columns:minmax(0,1fr);padding:20px;gap:16px}
  .sx-next h2{font-size:34px}
  .sx-next.has-box{grid-template-columns:minmax(0,1fr)}
  .sx-next-art{order:-1;min-height:170px;margin:-4px 0 -8px}
  .sx-trk{grid-template-columns:minmax(0,1fr)}
  .sx-sort{margin-left:0}
}
@media (max-width:540px){
  .sx-grid{grid-template-columns:minmax(0,1fr)}
  .sx-art{height:124px}
  .sx-yr{font-size:66px;bottom:-12px}
  .sx-art > img{top:10px;height:calc(100% - 20px)}
  .sx-b{padding:12px 14px 14px;gap:5px}
  .sx-n{font-size:22px}
  .sx-cd div{min-width:54px;padding:7px 8px 6px}
  .sx-cd b{font-size:21px}
  .sx-tools .chips{width:100%}
}
`;
function indexPage(mk){
  const D = mk ? mk.D : MK.siteData();
  const drivers = driversById(D);
  const lineRank = { chrome: 0, sapphire: 1, logofractor: 2, dynasty: 3, lightsout: 4, carbon: 5, composite: 6 };
  const relOrYear = sl => releasedAt(SETS[sl]) || Date.UTC(SETS[sl].year, 0);
  /* newest first: set year, then release date, then product line */
  const order = slugs.slice().sort((a, b) => SETS[b].year - SETS[a].year || relOrYear(b) - relOrYear(a) || lineRank[lineOf(a)] - lineRank[lineOf(b)]);
  const metaAll = {}; order.forEach(sl => { metaAll[sl] = setMeta(sl); });
  const mOf = sl => marketOf(mk, sl);
  const ranked = order.filter(sl => mOf(sl) && mOf(sl).sales).sort((a, b) => mOf(b).volume - mOf(a).volume);
  const tot = ranked.reduce((a, sl) => ({ v: a.v + mOf(sl).volume, n: a.n + mOf(sl).sales }), { v: 0, n: 0 });
  const best = T.mergeTop(ranked.map(sl => mOf(sl).top.slice(0, 1)), 1)[0];
  const bestSet = best && ranked.find(sl => mOf(sl).top[0] && T.sameSale(mOf(sl).top[0], best));
  const years = [...new Set(order.map(sl => SETS[sl].year))].sort((a, b) => b - a);
  const span = Math.min(...years) + ' – ' + Math.max(...years);

  /* hero: the next release (or the newest), and the most traded sets */
  const nextSlug = order.find(sl => SETS[sl].upcoming) || order.find(sl => isNew(SETS[sl])) || order[0];
  const ns = SETS[nextSlug], up = !!ns.upcoming, nRel = releasedAt(ns);
  const firstSentence = t => { const m = String(t || '').match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : String(t || ''); };
  const facts = [[ns.baseSize, 'base cards'], [parCount(ns), 'parallels'], [(ns.inserts || []).length, 'insert sets'], [(ns.autos || []).length, 'autograph sets']].filter(f => f[0]);
  const hero = `<div class="sx-hero">
  <div class="card sx-next${boxOf(nextSlug) ? ' has-box' : ''}" style="--lc:${LINE[lineOf(nextSlug)].color}">
    <div>
      <p class="label">${up ? 'Out next' : 'Just released'} &middot; ${esc(ns.released)}</p>
      <h2><a href="/sets/${nextSlug}">${esc(ns.name.replace(/ Formula 1$/, ''))}</a></h2>
      <p class="sx-next-t">${esc(firstSentence(ns.blurb))}</p>
      <ul class="sx-next-f">${facts.map(([v, l]) => `<li><b>${esc(v)}</b> ${l}</li>`).join('')}</ul>
      ${up && nRel ? `<div class="sx-cd" data-cd="${isoDay(nRel)}" role="timer" aria-label="Time until release"><div><b>${esc(ns.released.replace(/,? \d{4}$/, ''))}</b><span>release day</span></div></div>` : ''}
      <div class="btn-row"><a class="btn" href="/sets/${nextSlug}">See the checklist &rarr;</a><a class="btn ghost" href="${ebayShop(setQuery(ns), '', 'sets-hero')}" target="_blank" rel="noopener sponsored">${up ? 'Pre-orders' : 'Shop it'} on eBay &#8599;</a></div>
    </div>
    ${boxOf(nextSlug) ? `<a class="sx-next-art" href="/sets/${nextSlug}" tabindex="-1" aria-hidden="true">${T.boxArt(boxOf(nextSlug), '')}</a>` : ''}
  </div>
  <div class="card sx-lbw">
    <div class="sec-h"><h2>Most traded sets</h2><span class="label">verified sales</span></div>
    <ol class="sx-lb" id="sxLb">${T.leaders(ranked.map(sl => ({ slug: sl, m: mOf(sl) })), metaAll)}</ol>
    <p class="sx-lbn">Every verified sale whose listing names the set. Sort the grid below by <b>Most traded</b> for the full ranking.</p>
  </div>
</div>`;

  const kpi = (l, v, s, k, cls) => `<div class="card kpi"><p class="label">${l}</p><p class="kpi-v${cls ? ' ' + cls : ''}"${k ? ` data-k="${k}"` : ''}>${v}</p><p class="kpi-s"${k ? ` data-k="${k}v"` : ''}>${s}</p></div>`;
  const kpis = `<div class="kpis">` +
    kpi('Sets covered', order.length, esc(span) + ' &middot; Chrome, Sapphire, Dynasty &amp; more') +
    `<div class="card kpi"><p class="label">Tracked across sets</p><p class="kpi-v" data-k="vol">${T.moneyShort(tot.v)}</p><p class="kpi-s" data-k="n">${T.num(tot.n)} verified sales</p></div>` +
    kpi('Most traded set', ranked[0] ? esc(shortName(ranked[0])) : '—', ranked[0] ? T.moneyShort(mOf(ranked[0]).volume) + ' &middot; ' + T.num(mOf(ranked[0]).sales) + ' sales' : '', 'topset', 'txt') +
    kpi('Highest sale', best ? T.money(best.p) : '—', best ? `<a href="${esc(T.saleHref(best))}"><b>${esc((drivers[best.d] || { name: best.d }).name)}</b> &middot; ${esc(bestSet ? shortName(bestSet) : '')}</a>` : '', 'best') +
    `</div>`;

  const cards = order.map((sl, i) => {
    const s = SETS[sl], m = mOf(sl), line = lineOf(sl);
    const tag = s.upcoming ? `<span class="sx-tag up">Out ${esc(String(s.released).replace(/,? \d{4}$/, ''))}</span>` : isNew(s) ? '<span class="sx-tag">New</span>' : '';
    const spec = [s.baseSize ? s.baseSize + '-card base' : '', parCount(s) + ' parallels', (s.upcoming ? 'out ' : 'released ') + s.released].filter(Boolean).join(' &middot; ');
    return `<article class="sx card" data-set="${sl}" data-year="${s.year}" data-line="${line}" data-order="${i}" data-vol="${m ? Math.round(m.volume) : 0}" data-top="${m && m.top[0] ? Math.round(m.top[0].p) : 0}" data-n90="${m ? m.sales_90d : 0}" style="--lc:${LINE[line].color}">
  <div class="sx-art" data-art><span class="sx-yr" aria-hidden="true">${s.year}</span><span class="sx-ln">${esc(LINE[line].name)}</span>${boxOf(sl) ? T.boxArt(boxOf(sl), '') : T.cardArt(m)}</div>
  <div class="sx-b">
    <p class="sx-l"><span class="label">${esc(s.year)} &middot; ${esc(s.tier)}</span>${tag}</p>
    <h3 class="sx-n"><a class="stretch" href="/sets/${sl}">${esc(s.name.replace(/^\d{4} /, '').replace(/ Formula 1$/, ''))}</a></h3>
    <p class="sx-s">${esc(spec).replace(/&amp;middot;/g, '&middot;')}</p>
    <div class="sx-m" data-m>${T.cardMarket(m, setMeta(sl), drivers)}</div>
    <a class="sx-e" href="${ebayShop(setQuery(s), '', 'sets-idx-' + sl)}" target="_blank" rel="noopener sponsored">Shop on eBay &#8599;</a>
  </div>
</article>`;
  }).join('\n');

  const chips = (attr, label, opts) => `<div class="chips" role="group" aria-label="${label}">` +
    opts.map(([v, t], i) => `<button class="chip" type="button" data-${attr}="${v}" aria-pressed="${i === 0}">${t}</button>`).join('') + `</div>`;
  const grid = `<section class="sec" aria-labelledby="h-all">
  <div class="sec-h"><h2 id="h-all">All sets</h2><span class="label" id="sxCount">${order.length} sets</span></div>
  <div class="sx-tools noprint">
    ${chips('fy', 'Filter by year', [['all', 'All years']].concat(years.map(y => [String(y), String(y)])))}
    ${chips('fl', 'Filter by product line', [['all', 'All lines'], ['chrome', 'Chrome'], ['sapphire', 'Sapphire'], ['dynasty', 'Dynasty'], ['more', 'More']])}
    <label class="sx-sort"><span class="label">Sort</span><select id="sxSort"><option value="new">Newest first</option><option value="vol">Most traded</option><option value="top">Highest sale</option><option value="hot">Busiest, last 90 days</option></select></label>
  </div>
  <div class="sx-grid" id="sxGrid">
${cards}
  </div>
  <p class="sx-empty" id="sxEmpty" hidden>No sets match those filters. <button type="button" class="linkish" id="sxReset">Show every set</button></p>
</section>`;

  const pages = D.checklistPages || {};
  const trackIds = Object.keys(pages).filter(id => drivers[id]).slice(0, 10);
  const tracker = `<section class="card pad sx-trk" aria-labelledby="h-trk">
  <div><p class="label">Collection trackers</p><h2 id="h-trk">Track your own run</h2><p>Every Topps parallel for ${Object.keys(pages).length} drivers: tick what you own, see what’s left to chase and climb the collector leaderboard. Saved on your device, no sign-up.</p></div>
  <div class="sx-trk-l">${trackIds.map(id => `<a class="chip" href="/${esc(pages[id])}">${esc(drivers[id].name)}</a>`).join('')}<a class="more" href="/#checklists">All driver checklists &rarr;</a></div>
</section>`;

  const body = `<div class="view-head">
  <div>
    <p class="eyebrow">Every Topps F1 release &middot; ${esc(span)}</p>
    <h1 id="h-sets" tabindex="-1">Set checklists</h1>
    <p class="lede">Base sets, every parallel with its print run, autographs and inserts for ${order.length} Topps Formula 1 sets — and what each set’s cards actually sell for.</p>
  </div>
  <span class="status" id="sxLive" data-state="curated"><i></i>As of ${esc(T.fmtDate(new Date().toISOString()))}</span>
</div>
${kpis}
${hero}
${grid}
<div data-nl-signup data-source="sets"></div>
${tracker}
<p class="sx-note">How sets are counted: a sale belongs to a set when its listing title starts with the year and names the product (“2025 Topps Chrome F1 …”). Prices are as reported by the auction house or marketplace; hand-verified record sales are included. <a href="/methodology">Methodology</a>.</p>
${jsonScript('setx', { sets: metaAll, x: Object.fromEntries(order.map(sl => [sl, extrasFor(mk, sl, 1)])) })}`;

  const canonical = `${SITE}/sets`;
  const desc = `Every Topps Formula 1 set from ${span.replace(' – ', ' to ')}: checklists with every parallel and print run, plus what each set’s cards sell for — ${T.moneyShort(tot.v)} across ${T.num(tot.n)} verified sales.`;
  return SHELL.open({
    title: 'F1 Card Set Checklists & Values — Topps Chrome, Sapphire, Dynasty | F1 Card Index',
    desc, canonical, css: SETS_CSS, head: AD_HEAD, crumbs: [['Set checklists', '']], current: '/sets',
    jsonld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'CollectionPage', name: 'F1 Trading Card Set Checklists', url: canonical, description: desc,
        mainEntity: { '@type': 'ItemList', numberOfItems: order.length, itemListElement: order.map((sl, i) => ({ '@type': 'ListItem', position: i + 1, name: SETS[sl].name, url: `${SITE}/sets/${sl}` })) } },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'F1 Card Index', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Set checklists', item: canonical }] }
    ] }
  }) + body + SHELL.close({ scripts: ['<script src="/nl-signup.js" defer></script>', '<script src="/sets/market.js" defer></script>'] });
}

// ---- write ------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
const targets = ONLY || slugs;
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
(async () => {
  let mk = null;
  try { mk = await MK.setMarket(); }
  catch (e) { console.warn('Market data unavailable (' + e.message + ') — pages keep the numbers they have.'); }
  if (mk || !fs.existsSync(path.join(OUT, 'index.html')) || process.argv.includes('--index')) {
    if (!mk && process.argv.includes('--index')) console.warn('/sets is being built without market numbers.');
    fs.writeFileSync(path.join(OUT, 'index.html'), indexPage(mk));
    console.log('Wrote sets/index.html');
  }
  if (process.argv.includes('--index')) return;
  if (!mk && !ONLY) { console.warn('Set pages left as they are (no market data).'); return; }
  const done = [];
  for (const slug of targets) {
    const file = path.join(OUT, slug + '.html');
    if (ONLY || !fs.existsSync(file)) { fs.writeFileSync(file, setPage(slug, SETS[slug], mk)); done.push(slug + ' (built)'); continue; }
    const h = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, setShell(slug, headOf(h), extractContent(h), mk, { x: prevExtras(h), blurb: prevBlurb(h) }));
    done.push(slug);
  }
  console.log('Wrote ' + done.length + ' set page(s): ' + done.join(', '));
})().catch(e => { console.error(e); process.exit(1); });

