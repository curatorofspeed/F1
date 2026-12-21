#!/usr/bin/env node
/* =============================================================================
   tools/restyle_driver_pages.js — the driver price pages (/drivers/<id>) in the homepage's
   look, laid out like the set pages and driver checklists.

     node tools/restyle_driver_pages.js

   The pages' own content is kept as it is: the 6-month trend chart and its script, the top-10
   table, the checklist tables, the links to other drivers. Around it each run rebuilds the
   homepage shell (tools/site-shell.js), a header (eyebrow, the page's h1, facts from its own
   top-10 table, the record line, actions), a photo rail (the driver's top sales with photos —
   same gallery as the checklists — and the eBay panel) and the Friday-email box.
   First run on an old page also drops its "card alerts" form: it posted to a create_alert
   function that doesn't exist, so it always failed; the Friday-email box covers it.
   Repeat runs read back what the page holds (<script id="pgsrc"> + the content markers),
   so they change nothing unless the data or the shell did.

   The old generators (generate_driver_pages.js, tools/generate_driver_pages.js) are retired:
   they read seed data that has moved and would overwrite sitemap.xml.
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const { blocks } = require('./html-blocks');
const SHELL = require('./site-shell');
const PARTS = require('./page-parts');
const T = require('../sets/market.js');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'drivers');
const SITE = 'https://www.f1cardindex.com';
const IDX = fs.readFileSync(path.join(ROOT, 'index-data.js'), 'utf8');
const D = (() => { const window = {}; new Function('window', IDX)(window); return window.F1CI_DATA; })();
const DRV = Object.fromEntries(D.drivers.map(x => [x.id, x]));

const h = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = x => String(x).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const plain = x => unesc(String(x || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('missing ' + a); return s.slice(i + a.length, j); };
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');

const CSS = `
/* ---------- driver price page: its own content, in the homepage's look ---------- */
.setpage .back{display:inline-flex;align-items:center;min-height:24px;font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);text-decoration:none;margin:0 0 12px}
.setpage .back:hover{color:var(--gold)}
.pg .pg-lede{max-width:70ch;margin:4px 0 0;font-size:15px;line-height:1.6;text-wrap:pretty}
.pg .pg-rec b{font-size:15px}
.pg .pg-rec-m{color:var(--muted)}
.pg .sp-body h2{margin:34px 0 12px;font:700 22px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.5px}
.pg .sp-body > h2:first-child{margin-top:0}
.pg .sp-body p{max-width:75ch;margin:12px 0;line-height:1.6;text-wrap:pretty}
.pg .sp-body a:not([class]){color:var(--teal)}
.pg .tbl-note{margin:-4px 0 12px;font:600 10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.pg table{width:100%;border-collapse:separate;border-spacing:0;background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);overflow:hidden;font-size:14px}
.pg th,.pg td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
.pg th{background:var(--panel2);font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.pg tr:last-child td{border-bottom:0}
.pg tbody tr:hover{background:var(--panel2)}
.pg td.rk{width:42px;font:700 12px var(--mono);color:var(--muted)}
.pg tbody tr:nth-child(-n+3) td.rk{color:var(--gold)}
.pg td.pr{font:700 13px var(--mono);color:var(--gold);white-space:nowrap;font-variant-numeric:tabular-nums}
.pg td.dt,.pg th.dt{color:var(--muted);white-space:nowrap}
.pg td a{color:var(--txt);text-decoration:none;font-weight:600}
.pg td a:hover{color:var(--gold);text-decoration:underline}
.pg td.dt a{color:var(--gold);font-weight:600}
.pg h3.cl-set{margin:24px 0 10px;font:700 18px/1.1 var(--disp);text-transform:uppercase;letter-spacing:.4px}
.pg h3.cl-set a{color:var(--txt);text-decoration:none}
.pg h3.cl-set a:hover{color:var(--gold)}
.pg table.cl .rc{display:inline-block;margin-left:7px;padding:3px 6px 2px;border-radius:999px;background:var(--up);color:var(--btn-ink);font:700 9.5px/1 var(--mono);letter-spacing:.08em;vertical-align:2px}
.pg .xlinks{display:flex;flex-wrap:wrap;gap:6px}
.pg .xlinks a{display:inline-flex;align-items:center;padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--txt);font:600 12px var(--sans);text-decoration:none}
.pg .xlinks a:hover{border-color:var(--muted)}
.pg .gear{display:none}
/* the 6-month trend (its script draws the SVG; these colours follow the theme) */
.pg .trend{margin:0 0 8px;padding:16px 18px;background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--lc,var(--gold));border-radius:var(--r);box-shadow:var(--shadow)}
.pg .trend h2{margin:0 0 4px;font-size:20px}
.pg .trend .tn{margin:0 0 10px;font-size:12.5px;color:var(--muted)}
.pg .trend svg{display:block;width:100%;height:120px}
.pg .trend svg path[stroke="none"]{fill:color-mix(in srgb,var(--gold) 14%,transparent)}
.pg .trend svg path[fill="none"]{stroke:var(--gold)}
.pg .trend svg circle{fill:var(--gold)}
.pg .trend .tstats{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;font-size:12.5px;color:var(--muted)}
.pg .trend .tstats b{color:var(--txt);font-family:var(--mono)}
/* eBay panel (same as the set pages and checklists) */
.setpage .eshop{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--lc,var(--gold));border-radius:var(--r);box-shadow:var(--shadow);padding:18px 20px 20px}
.setpage .eshop-h{display:flex;justify-content:space-between;align-items:baseline;gap:6px 16px;flex-wrap:wrap;margin:0 0 12px}
.setpage .eshop-h b{font:700 20px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.4px}
.setpage .eshop-h span{font:600 10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.setpage .eshop-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:10px}
.setpage .eshop-t{position:relative;display:flex;flex-direction:column;gap:3px;min-height:72px;padding:12px 34px 12px 14px;border-radius:12px;background:var(--panel2);border:1px solid var(--line);border-top:3px solid var(--lc,var(--gold));color:var(--txt);text-decoration:none;transition:transform .15s,border-color .15s}
.setpage .eshop-t b{font-weight:700;font-size:14.5px}
.setpage .eshop-t span{font-size:12px;line-height:1.35;color:var(--muted)}
.setpage .eshop-t i{position:absolute;top:10px;right:12px;font-style:normal;font-weight:700;color:var(--gold)}
.setpage .eshop-t:hover{transform:translateY(-2px);border-color:var(--gold);border-top-color:var(--lc,var(--gold))}
.sp-gal-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:14px;filter:drop-shadow(0 12px 16px rgba(0,0,0,.28))}
@media (max-width:760px){
  .setpage .eshop{padding:16px}
  .setpage .eshop-g{display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px 2px;scroll-snap-type:x proximity}
  .setpage .eshop-g::-webkit-scrollbar{display:none}
  .setpage .eshop-t{flex:0 0 150px;scroll-snap-align:start}
  .pg th,.pg td{padding:9px 10px}
  .pg td.dt,.pg th.dt{display:none}
  .pg table.cl td.dt{display:table-cell}
}
@media (prefers-reduced-motion:reduce){.setpage .eshop-t:hover{transform:none}}
`;

/* what a page holds: head bits, header bits (h1, lede, record) and its own content */
function read(html, id) {
  const head = {
    title: unesc(between(html, '<title>', '</title>')),
    desc: unesc((html.match(/<meta name="description" content="([^"]*)"/) || [, ''])[1])
  };
  const saved = html.match(/<script type="application\/json" id="pgsrc">([\s\S]*?)<\/script>/);
  if (saved) {                                              /* built by this tool before */
    const j = JSON.parse(saved[1]);
    return { head: Object.assign(head, { itemList: j.itemList }), top: j.top, content: between(html, '<!--content-->', '<!--/content-->').trim() };
  }
  /* first-generation page */
  let itemList = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const o = JSON.parse(m[1]);
    if (o['@type'] === 'ItemList') { delete o['@context']; itemList = o; }
  }
  const main = between(html, '<main>', '</main>');
  const inner = main.slice(main.indexOf('<div class="wrap">') + '<div class="wrap">'.length, main.lastIndexOf('</div>'));
  const top = { h1: '', lede: '', rec: null };
  const nodes = [];
  let alertsDropped = false;
  for (const b of blocks(inner)) {
    if (b.type !== 'el') continue;
    const cls = ' ' + b.cls + ' ';
    if (b.tag === 'span' && / tag /.test(cls)) continue;
    if (b.tag === 'h1') { top.h1 = b.html.replace(/^<h1[^>]*>|<\/h1>$/g, '').trim(); continue; }
    if (b.tag === 'p' && / lede /.test(cls)) { top.lede = b.html.replace(/^<p[^>]*>|<\/p>$/g, '').trim(); continue; }
    if (/ record /.test(cls)) {
      const part = c => plain((b.html.match(new RegExp('<div class="' + c + '">([\\s\\S]*?)</div>')) || [, ''])[1]);
      top.rec = { price: part('r-price'), card: part('r-card'), meta: part('r-meta') };
      continue;
    }
    if (/ alertbox /.test(cls)) { alertsDropped = true; continue; }
    if (b.tag === 'script' && b.html.includes('/* ---- alerts signup ---- */')) {
      const a = b.html.indexOf('/* ---- alerts signup ---- */'), z = b.html.indexOf('/* ---- sparkline ---- */');
      if (z < a) throw new Error(id + ': alerts/sparkline markers out of order');
      nodes.push(b.html.slice(0, a) + b.html.slice(z));
      continue;
    }
    nodes.push(b.html);
  }
  if (!top.h1 || !alertsDropped) throw new Error(id + ': unexpected page layout');
  return { head: Object.assign(head, { itemList }), top, content: nodes.join('\n') };
}

/* facts from the page's own top-10 table (so the header agrees with it) */
function facts(content) {
  const t = content.match(/<table>([\s\S]*?)<\/table>/);
  if (!t) return [];
  const rows = [...t[1].matchAll(/<tr><td class="rk">[\s\S]*?<\/tr>/g)].map(m => m[0]);
  const dts = rows.map(r => [...r.matchAll(/<td class="dt">([\s\S]*?)<\/td>/g)].map(x => plain(x[1])));
  const years = dts.map(x => (x[0] || '').match(/\d{4}/)).filter(Boolean).map(m => +m[0]).sort();
  const srcs = [...new Set(dts.map(x => x[1]).filter(Boolean))];
  return [
    rows.length ? ['i-layers', `<b>${rows.length}</b> top verified sales`] : null,
    years.length ? ['i-cal', years[0] === years[years.length - 1] ? String(years[0]) : `${years[0]}–${years[years.length - 1]}`] : null,
    srcs.length ? ['i-cards', h(srcs.slice(0, 3).join(', ') + (srcs.length > 3 ? ' & more' : ''))] : null
  ].filter(Boolean).map(([ic, x]) => `<li><svg aria-hidden="true"><use href="#${ic}"/></svg>${x}</li>`).join('');
}

function build(id, p) {
  const dd = DRV[id] || {};
  const name = dd.name || p.top.h1.replace(/ F1 Card Prices$/, '');
  const canonical = `${SITE}/drivers/${id}`;
  const color = /^#[0-9a-f]{3,8}$/i.test(dd.color || '') ? dd.color : '#8a968f';
  const cl = (D.checklistPages || {})[id];
  const rec = p.top.rec && p.top.rec.price
    ? `<p class="sp-mkt pg-rec"><span class="label">Record</span> <b>${h(p.top.rec.price)}</b> ${h(p.top.rec.card)}${p.top.rec.meta ? ` <span class="pg-rec-m">· ${h(p.top.rec.meta)}</span>` : ''}</p>` : '';
  const curated = (dd.top10 || []).filter(e => e.img && Number(e.price) > 0).map(e => Object.assign({ d: id, t: e.card || '', p: Math.round(Number(e.price)), dt: e.date || '', img: e.img, u: e.url || '', src: e.source || '' },
    e.url ? {} : { k: (e.card || '') + '|' + e.price + '|' + (e.date || '') })).sort((a, b) => b.p - a.p);
  const who = { name, abbr: dd.abbr || '', color }, photo = dd.photo || null;
  const header = `<header class="sp-head">
  <a class="back" href="/#drivers">&larr; All drivers</a>
  <p class="sp-eyebrow"><i aria-hidden="true"></i>${h('Price guide' + (dd.team ? ' · ' + dd.team : '') + (dd.number ? ' · #' + dd.number : ''))}</p>
  <h1>${p.top.h1}</h1>
  <ul class="sp-facts">${facts(p.content)}</ul>
  <div class="sp-actions">
    <a class="btn" href="/#${id}">Live board &rarr;</a>
    ${cl ? `<a class="btn ghost" href="/${h(cl)}">Card checklist</a>\n    ` : ''}<button type="button" class="btn ghost" data-copy><svg aria-hidden="true"><use href="#i-link"/></svg>Copy link</button>
  </div>
  ${rec}
  <p class="pg-lede">${p.top.lede}</p>
</header>`;
  const rail = `<aside class="sp-rail" aria-label="Photos and eBay">
  <figure class="sp-gal" id="spGal">${T.driverGallery(curated, who, photo)}</figure>
  ${PARTS.driverEshop({ full: name, last: name.split(' ').slice(-1)[0], rookieYear: dd.rookieYear, tag: 'pg-' + id })}
</aside>`;
  const body = `<div class="sp-body">
<!--content-->
${p.content}
<!--/content-->
<div data-nl-signup data-source="price-page" data-driver="${h(id)}" data-name="${h(name)}"></div>
</div>`;
  const graph = [
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'F1 Card Index', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Drivers & checklists', item: SITE + '/#drivers' },
      { '@type': 'ListItem', position: 3, name: name, item: canonical }] }
  ];
  if (p.head.itemList) graph.push(p.head.itemList);
  return SHELL.open({
      title: p.head.title, desc: p.head.desc, canonical, css: PARTS.LAYOUT_CSS + CSS,
      jsonld: { '@context': 'https://schema.org', '@graph': graph },
      crumbs: [['Drivers & checklists', '/#drivers'], [name + ' price guide', '']], current: '', nav: 'drivers', bodyAttrs: `data-driver="${h(id)}"`
    }) + PARTS.ICONS + '\n' +
    `<div class="setpage sp pg" style="--lc:${color}">\n${header}\n${rail}\n${body}\n</div>\n` + PARTS.VIEWER + '\n' +
    `<script type="application/json" id="pgsrc">${json({ itemList: p.head.itemList, top: p.top })}</script>\n` +
    `<script type="application/json" id="ckx">${json({ top: curated.slice(0, 8), who, photo })}</script>` +
    SHELL.close({ tab: 'drivers', scripts: ['<script src="/nl-signup.js" defer></script>', '<script src="/sets/market.js" defer></script>',
      '<script src="/sets/set-page.js" defer></script>', '<script src="/checklist-page.js" defer></script>'] });
}

const done = [];
for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.html')).sort()) {
  const id = f.replace(/\.html$/, ''), file = path.join(DIR, f);
  fs.writeFileSync(file, build(id, read(fs.readFileSync(file, 'utf8'), id)));
  done.push(id);
}
console.log('Restyled ' + done.length + ' driver price pages: ' + done.join(', '));
