/* =============================================================================
   tools/site-shell.js — the homepage's look for the standalone pages (/sets and the
   set checklists, built by generate_sets_pages.js).

   The pieces that must match the homepage exactly are read from index.html at
   build time: the colour tokens (light + "tron" dark), the sidebar (logo + menu),
   the mobile logo, the "New" chip, the icon sprite, the footer and the phone tab
   bar. Menu or footer changes on the homepage reach these pages the next time
   they are generated. The component CSS below is copied from index.html's rules
   of the same names; the theme choice is shared (localStorage f1CardIndex:v1).
   Runtime: /site-shell.js (theme buttons, driver search, footer year).
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HOME = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SITE = 'https://www.f1cardindex.com';

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function cut(start, endTag) {
  const i = HOME.indexOf(start);
  if (i < 0) throw new Error('site-shell: index.html has no ' + start);
  const j = HOME.indexOf(endTag, i);
  if (j < 0) throw new Error('site-shell: no ' + endTag + ' after ' + start);
  return HOME.slice(i, j + endTag.length);
}
function cssBlock(sel) {
  const m = HOME.match(new RegExp('\\n' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*\\}'));
  if (!m) throw new Error('site-shell: index.html has no CSS block ' + sel);
  return m[0].trim();
}
/* homepage views are hash routes; from another page they live at /#view */
const rehome = h => h.replace(/(<a\b[^>]*?\shref=")#/g, '$1/#');   /* links only: <use href="#i-…"> icons stay local */

const TOKENS = cssBlock(':root') + '\n' + cssBlock('html[data-theme="tron"]');
const SPRITE = cut('<svg width="0" height="0" style="position:absolute" aria-hidden="true">', '</svg>');
const ASIDE = rehome(cut('<aside class="side">', '</aside>')).replace('<a class="brand" href="/#overview">', '<a class="brand" href="/">');
const M_BRAND = cut('<a class="m-brand"', '</a>').replace('href="#overview"', 'href="/"');
const M_NEW = HOME.includes('<a class="m-new"') ? cut('<a class="m-new"', '</a>') : '';
const FOOTER = rehome(cut('<footer class="foot">', '</footer>'));
const TABBAR = rehome(cut('<nav class="tabbar"', '</nav>'));
const THEME_BOOT = cut("<script>(function(){var t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)')", '</script>');
const FONTS = cut('<link rel="preconnect" href="https://fonts.googleapis.com">', 'display=swap" rel="stylesheet">');

const CSS = `${TOKENS}
*{box-sizing:border-box}
html{color-scheme:light}
html[data-theme="tron"]{color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit}
img{max-width:100%;display:block}
button{font:inherit}
[hidden]{display:none!important}
.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:12px;top:-80px;z-index:100;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 14px;font-weight:600}
.skip:focus{top:12px}
/* ---------- shell (index.html) ---------- */
.app{display:grid;grid-template-columns:var(--side-w) minmax(0,1fr);min-height:100vh}
.side{position:sticky;top:0;height:100vh;overflow-y:auto;background:var(--panel);border-right:1px solid var(--line);padding:24px 14px 18px;display:flex;flex-direction:column;gap:22px}
.brand{text-decoration:none;display:block;padding:0 8px}
.brand-logo{display:block;width:100%;max-width:188px;height:auto;color:var(--txt);margin:2px 0 12px}
.lg-r{fill:var(--red)}
.m-helmet{width:27px;height:auto;color:var(--txt);vertical-align:-5px;margin-right:8px}
.m-brand .red{color:var(--red)}
.tag{display:block;font:600 10px/1.2 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.side-h{font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);padding:0 10px 6px;margin:0}
.side-nav{display:grid;gap:2px}
.side-nav a{display:flex;align-items:center;gap:11px;padding:9px 10px;border-radius:10px;text-decoration:none;font-weight:500;color:var(--muted)}
.side-nav a:hover{background:var(--panel2);color:var(--txt)}
.side-nav a[aria-current="page"]{background:var(--panel2);color:var(--txt);font-weight:600;box-shadow:inset 3px 0 0 var(--red)}
.side-nav svg{width:18px;height:18px;flex:none}
.nav-tag{font:700 9.5px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:#16130b;background:#e3b341;border-radius:999px;padding:4px 7px 3px}
.side-nav .nav-new{color:var(--txt)}
.side-nav .nav-new .nav-tag{margin-left:auto}
.side-nav .nav-new svg{color:var(--red)}
.m-new,.m-new-ic{display:none}
.side-foot{margin-top:auto;display:grid;gap:12px}
.theme{display:grid;grid-template-columns:1fr 1fr;gap:4px;background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:3px}
.theme button{font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;border:0;background:transparent;color:var(--muted);padding:8px;border-radius:7px;cursor:pointer}
.theme button[aria-pressed="true"]{background:var(--panel);color:var(--txt);box-shadow:var(--shadow)}
.col{min-width:0;display:flex;flex-direction:column}
.top{position:sticky;top:0;z-index:20;padding:12px 32px;background:var(--bg);background:color-mix(in srgb,var(--bg) 88%,transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.top-in{display:flex;align-items:center;gap:16px;max-width:1216px;margin:0 auto;width:100%}
.m-brand{display:none;font:800 22px/.9 var(--disp);text-transform:uppercase;text-decoration:none;letter-spacing:.5px}
.crumb{font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.crumb b{color:var(--txt);font-weight:600}
.crumb a{color:inherit;text-decoration:none}
.crumb a:hover{color:var(--txt);text-decoration:underline}
.search{position:relative;margin-left:auto;width:min(380px,100%);flex:none}
.search input{width:100%;font:inherit;color:var(--txt);background:var(--panel);border:1px solid var(--field-line);border-radius:10px;padding:9px 40px 9px 36px}
.search .mag{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--muted);pointer-events:none}
.search kbd{position:absolute;right:10px;top:50%;transform:translateY(-50%);font:600 11px var(--mono);color:var(--muted);border:1px solid var(--line);border-radius:5px;padding:1px 6px;background:var(--panel2)}
.qres{position:absolute;left:0;right:0;top:calc(100% + 6px);background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:6px;list-style:none;margin:0;max-height:60vh;overflow:auto;z-index:5}
.qres a{display:grid;grid-template-columns:44px minmax(0,1fr);gap:10px;align-items:center;padding:7px;border-radius:8px;text-decoration:none}
.qres a:hover,.qres a:focus-visible{background:var(--panel2)}
.qempty{padding:10px;color:var(--muted)}
.abbr{display:grid;place-items:center;height:32px;border-radius:7px;background:var(--panel2);border-left:3px solid var(--tc,var(--line));font:700 11px var(--mono);letter-spacing:.04em}
.who{min-width:0}
.who b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who>span{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
main{padding:28px 32px 48px;max-width:1280px;width:100%;margin:0 auto;flex:1}
/* ---------- type + components (index.html) ---------- */
.view-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}
.eyebrow{font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 8px}
h1{font:800 clamp(34px,5vw,50px)/.92 var(--disp);text-transform:uppercase;letter-spacing:.5px;margin:0;text-wrap:balance}
h1:focus{outline:none}
.lede{color:var(--muted);margin:10px 0 0;max-width:62ch;text-wrap:pretty}
h2{font:700 22px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.5px;margin:0;text-wrap:balance}
.label{font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.sec{margin-top:36px}
.sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap}
.more{display:inline-flex;align-items:center;min-height:24px;font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--gold);text-decoration:none;white-space:nowrap}
.more:hover{text-decoration:underline}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.pad{padding:20px}
.status{display:inline-flex;align-items:center;gap:8px;font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:7px 12px;background:var(--panel)}
.status i{width:7px;height:7px;border-radius:50%;background:var(--muted)}
.status[data-state="live"] i{background:var(--up);box-shadow:0 0 0 3px color-mix(in srgb,var(--up) 22%,transparent)}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.kpi{padding:16px 18px}
.kpi-v{font:700 28px/1.1 var(--mono);margin:10px 0 4px;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.kpi-s{font-size:12px;color:var(--muted)}
.kpi-s b{color:var(--gold);font-weight:600}
.btn{display:inline-flex;align-items:center;gap:8px;font:700 13px var(--sans);background:var(--gold);color:var(--btn-ink);border:1px solid var(--gold);border-radius:10px;padding:11px 16px;text-decoration:none;cursor:pointer}
.btn:hover{filter:brightness(1.08)}
.btn.ghost{background:transparent;color:var(--txt);border-color:var(--line)}
.btn.ghost:hover{border-color:var(--muted);filter:none}
.btn-row{display:flex;gap:8px;flex-wrap:wrap}
.chips{display:flex;flex-wrap:wrap;gap:6px;max-width:100%}
.chip{display:inline-flex;align-items:center;gap:7px;font:600 12px var(--sans);padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--panel);color:var(--txt);text-decoration:none;cursor:pointer;white-space:nowrap}
.chip:hover{border-color:var(--muted)}
.chip[aria-pressed="true"]{background:var(--txt);border-color:var(--txt);color:var(--bg)}
.stretch::after{content:"";position:absolute;inset:0;border-radius:var(--r)}
.fine{font-size:12px;line-height:1.6;color:var(--muted);margin:0;max-width:78ch;text-wrap:pretty}
.foot{border-top:1px solid var(--line);padding:24px 32px 40px;max-width:1280px;margin:0 auto;width:100%}
.foot-nav{display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:12px}
.foot-more{display:grid;grid-template-columns:210px minmax(0,1fr);gap:22px;margin:4px 0 20px;padding-top:18px;border-top:1px solid var(--line)}
.foot-more p.side-h{padding:0 0 8px}
.foot-more ul{list-style:none;margin:0;padding:0}
.foot-more .cols{columns:180px;column-gap:20px}
.foot-more a{display:inline-flex;align-items:center;min-height:24px;font-size:12px;color:var(--muted);text-decoration:none}
.foot-more a:hover{color:var(--gold)}
.foot-nav a{display:inline-flex;align-items:center;min-height:24px;font:600 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);text-decoration:none}
.foot-nav a:hover{color:var(--gold)}
.tabbar{display:none}
@media (max-width:700px){.foot-more{grid-template-columns:minmax(0,1fr);gap:14px}}
@media (max-width:1120px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:900px){
  .app{grid-template-columns:minmax(0,1fr)}
  .side{display:none}
  .top{padding:10px 16px;padding-top:calc(10px + env(safe-area-inset-top))}
  .top-in{flex-wrap:wrap;gap:10px}
  .m-brand{display:block}
  .m-new{display:inline-flex;align-items:center;gap:7px;margin-left:auto;min-height:32px;padding:0 10px 0 5px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--txt);font:600 12.5px var(--sans);text-decoration:none;white-space:nowrap}
  .m-new:hover{border-color:var(--red)}
  .m-new-ic{width:15px;height:15px;color:var(--red);flex:none}
  .crumb{display:none}
  .search{order:3;width:100%;margin-left:0}
  .search kbd{display:none}
  main{padding:20px 16px 32px}
  .foot{padding:20px 16px calc(96px + env(safe-area-inset-bottom))}
  .tabbar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));position:fixed;left:0;right:0;bottom:0;z-index:30;background:var(--panel);border-top:1px solid var(--line);padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
  .tabbar a{display:grid;justify-items:center;gap:3px;text-decoration:none;color:var(--muted);font:600 10px var(--sans);border-radius:10px;padding:6px 0;font-size:min(10px,2.55vw);letter-spacing:-.01em;white-space:nowrap}
  .tabbar svg{width:21px;height:21px}
  .tabbar a[aria-current="page"]{color:var(--txt)}
  .tabbar a[aria-current="page"] svg{color:var(--red)}
}
@media (max-width:370px){.m-new-yr{display:none}.m-new{gap:6px;padding:0 9px 0 4px;font-size:12px}}
@media (max-width:340px){.m-new .nav-tag{display:none}.m-new-ic{display:block}.m-new{padding:0 10px 0 8px}}
@media (max-width:760px){input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:16px!important}}
@media (max-width:540px){
  .kpi{padding:14px}
  .kpi-v{font-size:22px}
  .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-ms-overflow-style:none;padding-bottom:2px;scroll-padding-inline:16px}
  .chips::-webkit-scrollbar{display:none}
}
@media (max-width:900px) and (max-height:500px) and (orientation:landscape){
  .top{position:static}
  .tabbar{padding-top:3px}
  .tabbar a{grid-auto-flow:column;align-items:center;justify-content:center;gap:6px;padding:5px 2px;font-size:11px}
  .tabbar svg{width:17px;height:17px}
}
@supports (padding:max(0px)){
  @media (max-width:900px){
    .top,main,.foot{padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right))}
    .tabbar{padding-left:max(4px,env(safe-area-inset-left));padding-right:max(4px,env(safe-area-inset-right))}
  }
}
@media (prefers-contrast:more){
  :root{--muted:#3d4843;--line:#8a978f}
  html[data-theme="tron"]{--muted:#8fbac4;--line:#3f8391}
}
@media (prefers-reduced-transparency:reduce){.top{background:var(--bg);-webkit-backdrop-filter:none;backdrop-filter:none}}
@media print{
  :root,html[data-theme="tron"]{--bg:#fff;--panel:#fff;--panel2:#fff;--line:#c9d1cd;--field-line:#7f8a84;--txt:#000;--muted:#3d4843;--gold:#6e4d12;--up:#0b5e2a;--down:#a31b1b;--shadow:none}
  .side,.top,.tabbar,.skip,.foot-more,.btn-row,.more,.chips,.noprint{display:none!important}
  .app{display:block}
  main,.foot{padding:0;max-width:none}
  .card{box-shadow:none;break-inside:avoid}
  a{text-decoration:none}
}
/* the Friday-email box (nl-signup.js paints it dark for the older pages): follow the theme here */
.shell .nls{background:var(--panel);border-color:var(--line);border-left-color:var(--gold);color:var(--txt);box-shadow:var(--shadow);margin:36px 0 8px}
.shell .nls h2{color:var(--txt);font:700 22px/1.05 var(--disp);text-transform:uppercase;letter-spacing:.5px}
.shell .nls-e,.shell .nls-lk,.shell .nls a{color:var(--gold)!important}
.shell .nls-e{font:600 11px var(--mono);letter-spacing:.14em}
.shell .nls-t,.shell .nls-me,.shell .nls-m{color:var(--muted)}
.shell .nls-me b{color:var(--txt)}
.shell .nls input[type=email]{background:var(--panel2);border-color:var(--field-line);color:var(--txt)}
.shell .nls button[type=submit]{background:var(--gold);color:var(--btn-ink)}
.shell .nls-m.ok{color:var(--up)}.shell .nls-m.err{color:var(--down)}
.shell .nls input:focus-visible,.shell .nls button:focus-visible{outline-color:var(--gold)}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.stretch:focus-visible{outline:none}
.stretch:focus-visible::after{outline:2px solid var(--gold);outline-offset:2px}
main:focus,main:focus-visible{outline:none}
::selection{background:var(--gold);color:var(--btn-ink)}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
@media (forced-colors:active){a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,.stretch:focus-visible::after{outline-color:CanvasText}}
`;

const ICONS = '<link rel="icon" href="/icon.svg?v=helmet1" type="image/svg+xml">\n<link rel="icon" href="/favicon-32.png?v=helmet1" sizes="32x32">\n<link rel="manifest" href="/site.webmanifest?v=helmet1">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=helmet1">';

/* <head> … </head> plus the opening of the shell, up to and including <main> */
function open({ title, desc, canonical, css = '', jsonld = null, head = '', crumbs = [], current = '/sets', nav = '', bodyAttrs = '' }) {
  const ld = jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>\n` : '';
  let aside = current ? ASIDE.replace(`<a href="${current}">`, `<a href="${current}" aria-current="page">`) : ASIDE;
  if (nav) aside = aside.replace(`data-nav="${nav}" href="/#${nav}">`, `data-nav="${nav}" href="/#${nav}" aria-current="page">`);
  const crumb = [['The Index', '/']].concat(crumbs).map(([t, h], i, a) =>
    i === a.length - 1 ? `<b>${esc(t)}</b>` : `<a href="${esc(h)}">${esc(t)}</a>`).join(' &nbsp;/&nbsp; ');
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="F1 Card Index">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
${THEME_BOOT}
${ICONS}
${FONTS}
${head}<style>
${CSS}${css}</style>
${ld}</head>
<body class="shell"${bodyAttrs ? ' ' + bodyAttrs : ''}>
<a class="skip" href="#main">Skip to content</a>
${SPRITE}
<div class="app">
  ${aside}
  <div class="col">
    <header class="top"><div class="top-in">
      ${M_BRAND}
      ${M_NEW}
      <div class="crumb">${crumb}</div>
      <div class="search" role="search">
        <svg class="mag" aria-hidden="true"><use href="#i-search"/></svg>
        <label class="vh" for="q">Search drivers</label>
        <input id="q" type="search" placeholder="Search drivers or teams…" autocomplete="off" spellcheck="false" aria-controls="qres" aria-expanded="false">
        <kbd aria-hidden="true">/</kbd>
        <ul class="qres" id="qres" hidden></ul>
      </div>
    </div></header>

    <main id="main" tabindex="-1">
`;
}

/* closes <main>, adds the homepage footer and phone tab bar, then the page's scripts */
function close({ scripts = [], tab = 'checklists' } = {}) {
  const tabbar = TABBAR.replace(`data-nav="${tab}" href="/#${tab}"`, `data-nav="${tab}" href="/#${tab}" aria-current="page"`);
  return `
    </main>

    ${FOOTER}
  </div>
</div>

${tabbar}

<script src="/index-data.js" defer></script>
<script src="/site-shell.js" defer></script>
${scripts.join('\n')}
</body>
</html>
`;
}

module.exports = { open, close, esc, SITE };
