/* F1 Card Index — what each set's cards sell for, on /sets and the set checklist pages.
   One file, two jobs:
     - Node (generate_sets_pages.js via tools/set-market.js): the templates the build renders
       into the HTML, so numbers and top sales are on the page before any script runs.
     - Browser: refreshes those numbers from the live f1_set_market view (Supabase) merged with
       the hand-entered record sales baked into the page (<script id="setx">), the same way the
       homepage merges them; plus the /sets filters, sorting and release countdown.
   Sale cards link to the homepage's sale pages (/#sale/<driver>-<hash>), so a click stays on the site. */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim();
  const fixNames = t => String(t || '').replace(/\bAndrea\s+Kimi\s+Antonelli\b/gi, 'Kimi Antonelli');
  const day = d => String(d || '').slice(0, 10);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = d => { const m = day(d).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? MON[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : ''; };
  const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const moneyShort = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? '$' + Math.round(n / 1e3) + 'K' : money(n);
  const num = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const SRC = { goldin: 'Goldin', ebay: 'eBay', fanatics: 'Fanatics', 'fanatics collect': 'Fanatics', pwcc: 'PWCC', 'card ladder': 'Card Ladder', heritage: 'Heritage' };
  const srcName = s => SRC[norm(s).toLowerCase()] || norm(s);
  const tc = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#8a968f';
  const GRADE = /\b(PSA|BGS|SGC|CGC|TAG|HGA|CSG)\b[^0-9]{0,14}?(\d{1,2}(?:\.5)?)\b/i;

  /* the homepage's "same sale" test (sameSale in index.html), kept the same here. A sale's own link tells it apart: two
     copies of a card can go for the same price on the same day. A record entered by hand often has no link, and dates an
     evening auction a day before the database does, so those are matched by price and day, unless the year, print run, card
     number or copy number says they are different cards. */
  const linkKey = u => String(u || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  const dateKey = d => { d = String(d || ''); return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : /^\d{4}$/.test(d) ? d + '-00-00' : '0000'; };
  function marks(title) {                      /* what a title says about which card it is: cardSpec in index.html */
    const t = fixNames(norm(title)), head = t.split(/\s+-\s+(?=(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG|Topps Encased|Pop\b))/i)[0].trim();
    const n = head.match(/\(#?(\d{1,4})\s*\/\s*(\d{1,4})\)/) || head.match(/(?:^|\s)#?(\d{1,4})\/(\d{1,4})(?=\s|$|\))/);
    return {
      year: (t.match(/^(?:19|20)\d{2}\b/) || [''])[0],
      num: ((head.match(/#([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)(?![\/\d])/) || ['', ''])[1]).toUpperCase(),
      run: n ? +n[2] : 0,
      copy: n ? +n[1] + '/' + +n[2] : ''
    };
  }
  function sameSale(a, b) {
    if (a.d !== b.d) return false;
    const x = linkKey(a.u), y = linkKey(b.u), p = dateKey(a.dt), q = dateKey(b.dt);
    const equal = Math.round(a.p) === Math.round(b.p), days = Math.abs(Date.parse(p) - Date.parse(q)) / 864e5;
    if (x && x === y) return equal || !(days > 7);     /* at another price on another day, the link was copied from the other sale */
    if (!equal || x && y && !(Math.min(x.length, y.length) > 40 && (x.startsWith(y) || y.startsWith(x)))) return false;   /* a link cut short is still that link */
    const A = marks(a.t), B = marks(b.t), no = (k) => A[k] && B[k] && A[k] !== B[k];
    if (no('year') || no('run') || no('num') || no('copy')) return false;
    if (isNaN(days)) return fixNames(norm(a.t)).toLowerCase() === fixNames(norm(b.t)).toLowerCase();
    const first = /-01$/;                              /* by hand, the 1st can stand for the month */
    return days <= (A.copy && B.copy ? 7 : 2) || !x && !y && (first.test(p) || first.test(q)) && p.slice(0, 7) === q.slice(0, 7);
  }
  /* one entry per sale, the higher price kept, highest first */
  function mergeTop(lists, n) {
    const out = [];
    for (const list of lists) for (const s of list || []) {
      if (!s || !(Number(s.p) > 0)) continue;
      const i = out.findIndex(e => sameSale(e, s));
      if (i < 0) out.push(s);
      else if (Number(s.p) > Number(out[i].p)) out[i] = s;
    }
    out.sort((a, b) => b.p - a.p || String(b.dt || '').localeCompare(String(a.dt || '')));
    return n ? out.slice(0, n) : out;
  }
  /* a set's live view row + its baked hand-entered extras {n, vol, top} */
  function merge(v, x) {
    v = v || {}; x = x || { n: 0, vol: 0, top: [] };
    return {
      sales: (Number(v.sales) || 0) + (x.n || 0),
      volume: (Number(v.volume) || 0) + (x.vol || 0),
      sales_90d: Number(v.sales_90d) || 0,
      volume_90d: Number(v.volume_90d) || 0,
      last_sale: v.last_sale || null,
      top: mergeTop([v.top || (v.top1 ? [v.top1] : []), x.top], 8),
      latest: v.latest || []
    };
  }
  function hash36(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
  const saleHref = s => '/#sale/' + s.d + '-' + hash36(s.u || s.k || (fixNames(norm(s.t)) + '|' + Math.round(s.p) + '|' + (s.dt || '')));

  /* "2025 Topps Chrome F1 Chrome Autographs SuperFractor #CAC-ANT Kimi Antonelli Signed … - PSA 10"
     → "Chrome Autographs SuperFractor #CAC-ANT Signed …" (driver and set are on the card already) */
  function shortTitle(t, name) {
    let h = fixNames(norm(t)).split(/\s+[-–]\s+(?=(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG|Topps Encased|Pop\b))/i)[0];
    h = h.replace(/^(?:19|20)\d{2}(?:-\d{2})?\s+/, '')
      .replace(/^(?:Topps\s+)?(?:Chrome\s+)?(?:(?:Sapphire|LogoFractor)(?:\s+Edition)?|Dynasty|Lights\s*Out|Carbon|Composite)\b\s*(?:(?:Formula\s*(?:One|1)|F1)\b\s*)?/i, '')   /* product named */
      .replace(/^(?:Topps\s+)?(?:Chrome\s+)?(?:Formula\s*(?:One|1)|F1)\b(?:\s+(?:Sapphire|LogoFractor)(?:\s+Edition)?\b)?\s*/i, '')        /* flagship */
      .replace(/^(?:F1|Formula\s*1)\b\s*/i, '')                                        /* "Formula 1 F1 …" */
      .replace(/\s+(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG)\b\s*(?:GEM\s*(?:MT|MINT)\s*)?\d{1,2}(?:\.5)?\b.*$/i, '');   /* grade: shown on its own */
    if (name) for (const n of [name, name.split(' ').slice(-1)[0]]) h = h.replace(new RegExp('\\s*\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), '');
    h = h.replace(/\s{2,}/g, ' ').replace(/^[\s·,–-]+|[\s·,–-]+$/g, '').trim();
    if (/^#\S+$/.test(h)) h = 'Base ' + h;                                                /* just a card number */
    return h || norm(t);
  }
  const grade = t => { const m = String(t || '').match(GRADE); return m ? m[1].toUpperCase() + ' ' + m[2] : ''; };

  /* ---------- templates (build + browser) ---------- */
  const who = (drivers, id) => drivers[id] || { name: id ? id.charAt(0).toUpperCase() + id.slice(1) : '', color: '', abbr: '' };
  function saleCard(s, drivers) {
    const d = who(drivers, s.d);
    const meta = [srcName(s.src), grade(s.t), fmtDate(s.dt)].filter(Boolean).join(' · ');
    return `<a class="smk-c card" href="${esc(saleHref(s))}" style="--tc:${tc(d.color)}"><span class="media">${s.img
      ? `<img src="${esc(s.img)}" alt="" loading="lazy" decoding="async">` : `<span class="tile">${esc(d.abbr || '')}</span>`}</span>` +
      `<span class="b"><span class="p">${money(s.p)}</span><span class="w">${esc(d.name)}</span><span class="t">${esc(shortTitle(s.t, d.name))}</span>` +
      `<span class="m">${esc(meta)}</span></span></a>`;
  }
  function saleRow(s, drivers) {
    const d = who(drivers, s.d);
    return `<li><a href="${esc(saleHref(s))}" style="--tc:${tc(d.color)}"><span class="smk-p">${money(s.p)}</span>` +
      `<span class="who"><b>${esc(d.name)}</b><span>${esc(shortTitle(s.t, d.name))}</span></span>` +
      `<span class="smk-d">${esc([srcName(s.src), fmtDate(s.dt)].filter(Boolean).join(' · '))}</span></a></li>`;
  }
  /* set page: "The market" section body */
  function marketBody(m, set, drivers) {
    if (!m || !m.sales) {
      return `<p class="smk-none">${set.upcoming
        ? `Out ${esc(set.released)} — the first sales from this set will show up here as they’re logged.`
        : 'No verified sales from this set on the Index yet — they’ll show up here as they’re logged.'}</p>`;
    }
    const top = m.top[0], td = top ? who(drivers, top.d) : null;
    const k = (l, v, s) => `<div class="card kpi"><p class="label">${l}</p><p class="kpi-v">${v}</p><p class="kpi-s">${s}</p></div>`;
    return `<div class="kpis smk-k">` +
      k('Tracked sales', moneyShort(m.volume), num(m.sales) + ' verified sale' + (m.sales === 1 ? '' : 's')) +
      k('Last 90 days', num(m.sales_90d), m.sales_90d ? moneyShort(m.volume_90d) + ' changed hands' : 'no sales logged') +
      k('Top sale', top ? money(top.p) : '—', top ? `<b>${esc(td.name)}</b> · ${esc(fmtDate(top.dt))}` : '') +
      k('Latest sale', m.last_sale ? esc(fmtDate(m.last_sale).replace(/, \d{4}$/, '')) : '—', m.last_sale ? esc(fmtDate(m.last_sale).slice(-4)) + ' · updated as sales are logged' : '') +
      `</div>` +
      (m.top.length ? `<h3 class="smk-h">Top sales <span>${m.top.length === 1 ? 'the record' : 'the ' + m.top.length + ' biggest'}</span></h3><div class="smk-g">${m.top.map(s => saleCard(s, drivers)).join('')}</div>` : '') +
      (m.latest.length ? `<h3 class="smk-h">Latest sales <span>most recent first</span></h3><ol class="smk-l card">${m.latest.map(s => saleRow(s, drivers)).join('')}</ol>` : '');
  }
  /* /sets card: the market lines */
  function cardMarket(m, set, drivers) {
    if (!m || !m.sales) return `<p class="sx-none">${set.upcoming ? 'Sales start at release' : 'No verified sales yet'}</p>`;
    const top = m.top[0], d = top ? who(drivers, top.d) : null;
    return `<dl class="sx-kv"><div><dt>Tracked</dt><dd>${moneyShort(m.volume)}</dd></div><div><dt>Sales</dt><dd>${num(m.sales)}</dd></div>` +
      `<div><dt>Top sale</dt><dd>${top ? moneyShort(top.p) : '—'}</dd></div></dl>` +
      (top ? `<a class="sx-top" href="${esc(saleHref(top))}"><span>Record:</span> <b>${esc(d.name)}</b> · ${esc(shortTitle(top.t, d.name))}</a>` : '');
  }
  function cardArt(m, drivers) {
    const top = m && m.top.find(s => s.img);
    return top ? `<img src="${esc(top.img)}" alt="" loading="lazy" decoding="async">` : '';
  }
  /* /sets: most traded sets, ranked */
  function leaders(rows, sets) {
    return rows.slice(0, 5).map((r, i) => `<li><a href="/sets/${esc(r.slug)}"><span class="rank${i < 3 ? ' pod p' + (i + 1) : ''}">${i + 1}</span>` +
      `<span class="who"><b>${esc(sets[r.slug].short)}</b><span>${num(r.m.sales)} sales · top ${r.m.top[0] ? moneyShort(r.m.top[0].p) : '—'}</span></span>` +
      `<span class="price">${moneyShort(r.m.volume)}</span></a></li>`).join('');
  }
  /* set page: the photo gallery (the set's top sales with photos) and the header's market line */
  const bigImg = u => /i\.ebayimg\.com\/.*\/s-l\d+\./.test(u) ? u.replace(/s-l\d+\./, 's-l1600.') : u;
  /* a set's box on its colour panel (tools/data/set-boxes.js): sized and placed per box, and cut to
     its outline when the image has a white background */
  const boxArt = (box, alt) => box ? `<span class="box" style="--size:${box.size || '82%'};--ox:${box.ox || '50%'};--oy:${box.oy || '50%'}` +
    `${box.shape ? ';--shape:' + box.shape : ''}"><img src="${esc(box.img)}" alt="${esc(alt || '')}" decoding="async"></span>` : '';
  function gallery(m, set, drivers) {
    const pics = m ? m.top.filter(s => s.img).slice(0, set.box ? 3 : 4) : [];
    const note = set.upcoming ? 'Out ' + esc(set.released) + '. Photos of the biggest sales will show here once they’re logged.' : 'Photos of the biggest sales will show here once they’re logged.';
    const item = (s, i, chip) => {
      const d = who(drivers, s.d), short = shortTitle(s.t, d.name), meta = [srcName(s.src), grade(s.t), fmtDate(s.dt)].filter(Boolean).join(' · ');
      return `<button type="button" class="${i || chip ? 'sp-gal-th' : 'sp-gal-main'}" data-i="${i}" data-img="${esc(bigImg(s.img))}" data-href="${esc(saleHref(s))}" ` +
        `data-p="${money(s.p)}" data-cap="${esc(d.name + ' · ' + short)}" data-m="${esc(meta)}" aria-label="${esc('Enlarge photo: ' + d.name + ', ' + short + ', sold for ' + money(s.p))}">` +
        `<img src="${esc(s.img)}" alt=""${i ? ' loading="lazy"' : ''} decoding="async">${chip ? `<span class="sp-gal-pr">${moneyShort(s.p)}</span>` : ''}</button>`;
    };
    if (set.box) {
      const stage = `<div class="sp-gal-stage">${boxArt(set.box, set.name + ' box')}<span class="sp-gal-credit">Box: Topps</span></div>`;
      if (!pics.length) return stage + `<p class="sp-gal-cap">${note}</p>`;
      return stage + `<p class="sp-gal-cap"><span class="sp-gal-n">Top sales</span><span class="sp-gal-rec">record <b>${money(pics[0].p)}</b></span></p>` +
        `<div class="sp-gal-ths">${pics.map((s, i) => item(s, i, true)).join('')}</div>`;
    }
    if (!pics.length) {
      return `<div class="sp-gal-empty"><span class="sp-gal-yr" aria-hidden="true">${esc(set.year)}</span><span class="sp-gal-ln">${esc(set.line)}</span></div>` +
        `<p class="sp-gal-cap">${note}</p>`;
    }
    const top = pics[0], td = who(drivers, top.d);
    return item(top, 0) +
      `<p class="sp-gal-cap"><b>${money(top.p)}</b>${pics.length > 1 ? '<span class="sp-gal-n">Top ' + pics.length + ' sales</span>' : ''}<span class="sp-gal-t">${esc(td.name)} · ${esc(shortTitle(top.t, td.name))}</span></p>` +
      (pics.length > 1 ? `<div class="sp-gal-ths">${pics.slice(1).map((s, i) => item(s, i + 1)).join('')}</div>` : '');
  }
  /* driver checklist pages: the driver's top sales with photos; else the card photo we keep for drivers
     without one (tools/data/driver-photos.js); else their initials */
  function driverGallery(top, who1, photo) {
    const pics = (top || []).filter(s => s.img).slice(0, 4);
    if (pics.length) return gallery({ top: pics }, { box: null }, { [pics[0].d]: who1 });
    if (photo && photo.img) {
      return `<div class="sp-gal-stage sp-gal-photo"><img src="${esc(photo.img)}" alt="${esc(who1.name + ': ' + photo.card)}" decoding="async"></div>` +
        `<p class="sp-gal-cap"><span class="sp-gal-t">${esc(photo.card)}. Photos of ${esc(who1.name)}’s biggest sales will show here once they’re logged.</span></p>`;
    }
    return `<div class="sp-gal-empty"><span class="sp-gal-yr" aria-hidden="true">${esc(who1.abbr || '')}</span></div>` +
      `<p class="sp-gal-cap">Photos of ${esc(who1.name)}’s biggest sales will show here once they’re logged.</p>`;
  }
  function headStrip(m) {
    if (!m || !m.sales) return '';
    const top = m.top[0];
    return `<span class="label">Market</span> <b>${moneyShort(m.volume)}</b> across ${num(m.sales)} verified sale${m.sales === 1 ? '' : 's'}` +
      (top ? ` · record <b>${money(top.p)}</b>` : '') + ` <a href="#panel-market" data-go="market">See the market &rarr;</a>`;
  }
  const T = { esc, sameSale, mergeTop, merge, saleHref, hash36, shortTitle, money, moneyShort, num, fmtDate, srcName, tc, saleCard, saleRow, marketBody, cardMarket, cardArt, leaders, gallery, headStrip, boxArt, driverGallery };
  if (typeof module === 'object' && module.exports) { module.exports = T; return; }

  /* ================= browser ================= */
  window.F1CI_T = T;                                   /* the driver checklist pages draw their gallery with these */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const baked = (() => { try { return JSON.parse(($('#setx') || {}).textContent || '{}'); } catch (e) { return {}; } })();
  const D = () => window.F1CI_DATA || {};
  const driverMap = () => { const o = {}; (D().drivers || []).forEach(d => { o[d.id] = d; }); return o; };

  /* release countdowns: <span data-cd="2026-12-29"> */
  function countdowns() {
    const els = $$('[data-cd]');
    if (!els.length) return;
    const tick = () => {
      const now = Date.now();
      els.forEach(el => {
        const t = Date.parse(el.getAttribute('data-cd') + 'T00:00:00'), left = t - now;
        const dd = Math.floor(left / 864e5), hh = Math.floor(left % 864e5 / 36e5), mm = Math.floor(left % 36e5 / 6e4);
        if (el.classList.contains('sx-cd')) {
          el.innerHTML = left <= 0 ? '<div><b>Out</b><span>now</span></div>'
            : [[dd, dd === 1 ? 'day' : 'days'], [hh, 'hrs'], [mm, 'min']].map(([v, l]) => `<div><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`).join('');
        } else el.textContent = left <= 0 ? 'out now' : dd >= 1 ? 'in ' + dd + (dd === 1 ? ' day' : ' days') : 'tomorrow';
      });
    };
    tick(); setInterval(tick, 30e3);
  }

  /* /sets: year + line filters and sort */
  function filters() {
    const grid = $('#sxGrid');
    if (!grid) return;
    const state = { year: 'all', line: 'all', sort: 'new' };
    const cards = $$('.sx', grid), count = $('#sxCount');
    const apply = () => {
      let shown = 0;
      cards.forEach(c => {
        const ok = (state.year === 'all' || c.dataset.year === state.year) && (state.line === 'all' || c.dataset.line === state.line || (state.line === 'more' && /^(carbon|composite|lightsout|logofractor)$/.test(c.dataset.line)));
        c.hidden = !ok; if (ok) shown++;
      });
      const key = { new: c => +c.dataset.order, vol: c => -(+c.dataset.vol || 0), top: c => -(+c.dataset.top || 0), hot: c => -(+c.dataset.n90 || 0) }[state.sort];
      cards.slice().sort((a, b) => key(a) - key(b) || (+a.dataset.order - +b.dataset.order)).forEach(c => grid.appendChild(c));
      if (count) count.textContent = shown + (shown === 1 ? ' set' : ' sets');
      $('#sxEmpty').hidden = shown > 0;
    };
    $$('[data-fy]').forEach(b => b.addEventListener('click', () => { state.year = b.dataset.fy; $$('[data-fy]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); apply(); }));
    $$('[data-fl]').forEach(b => b.addEventListener('click', () => { state.line = b.dataset.fl; $$('[data-fl]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); apply(); }));
    const sel = $('#sxSort');
    if (sel) sel.addEventListener('change', () => { state.sort = sel.value; apply(); });
    const reset = $('#sxReset');
    if (reset) reset.addEventListener('click', () => { $$('[data-fy="all"],[data-fl="all"]').forEach(b => b.click()); });
  }

  /* live numbers: the view + the baked extras */
  async function refresh() {
    if (document.body.getAttribute('data-market') === 'own') return;   /* the page draws its own market (Topps Now) */
    const d = D();
    if (!d.supabaseUrl || !window.fetch) return;
    const one = document.body.getAttribute('data-set');
    const q = one ? 'f1_set_market?slug=eq.' + encodeURIComponent(one) + '&select=*'
      : 'f1_set_market?select=slug,sales,volume,sales_90d,volume_90d,last_sale,top1:top->0';
    let rows;
    try {
      const r = await fetch(d.supabaseUrl + '/rest/v1/' + q, { headers: { apikey: d.supabaseAnonKey, Authorization: 'Bearer ' + d.supabaseAnonKey } });
      if (!r.ok) return;
      rows = await r.json();
    } catch (e) { return; }
    if (!Array.isArray(rows)) return;
    const drivers = driverMap(), view = {};
    rows.forEach(r => { view[r.slug] = r; });
    const meta = baked.sets || {};
    if (one) {
      if (!meta[one]) return;
      const m = merge(view[one], (baked.x || {})[one]);
      const box = $('#smkBody'); if (box) box.innerHTML = marketBody(m, meta[one], drivers);
      const gal = $('#spGal'); if (gal) gal.innerHTML = gallery(m, meta[one], drivers);
      const strip = $('#spMkt'); if (strip) { const h = headStrip(m); strip.innerHTML = h; strip.hidden = !h; }
      return;
    }
    const all = Object.keys(meta).map(slug => ({ slug, m: merge(view[slug], (baked.x || {})[slug]) }));
    all.forEach(({ slug, m }) => {
      const c = $('.sx[data-set="' + slug + '"]');
      if (!c) return;
      c.dataset.vol = Math.round(m.volume); c.dataset.top = m.top[0] ? Math.round(m.top[0].p) : 0; c.dataset.n90 = m.sales_90d;
      const mk = $('[data-m]', c); if (mk) mk.innerHTML = cardMarket(m, meta[slug], drivers);
      if ($('[data-art] .box', c)) return;                   /* the box stays; the photo is for sets without one */
      const art = $('[data-art] img', c), html = cardArt(m, drivers);
      if (html && !art) $('[data-art]', c).insertAdjacentHTML('beforeend', html);
      else if (html && art && m.top.find(s => s.img).img !== art.getAttribute('src')) art.outerHTML = html;
    });
    const ranked = all.filter(r => r.m.sales).sort((a, b) => b.m.volume - a.m.volume);
    const lb = $('#sxLb'); if (lb) lb.innerHTML = leaders(ranked, meta);
    const tot = ranked.reduce((a, r) => ({ v: a.v + r.m.volume, n: a.n + r.m.sales }), { v: 0, n: 0 });
    const best = mergeTop(ranked.map(r => r.m.top.slice(0, 1)), 1)[0];
    const set = (k, h) => { const el = $('[data-k="' + k + '"]'); if (el) el.innerHTML = h; };
    set('vol', moneyShort(tot.v)); set('n', num(tot.n) + ' verified sales');
    if (ranked[0]) { set('topset', esc(meta[ranked[0].slug].short)); set('topsetv', moneyShort(ranked[0].m.volume) + ' · ' + num(ranked[0].m.sales) + ' sales'); }
    if (best) {
      const bs = ranked.find(r => r.m.top[0] && sameSale(r.m.top[0], best));
      set('best', money(best.p));
      set('bestv', `<a href="${esc(saleHref(best))}"><b>${esc(who(drivers, best.d).name)}</b> · ${esc(bs ? meta[bs.slug].short : '')}</a>`);
    }
    const st = $('#sxLive'); if (st) { st.setAttribute('data-state', 'live'); st.lastChild.textContent = 'Live data'; }
  }

  const go = () => {
    if (!document.getElementById('sxGrid') && !document.body.hasAttribute('data-set')) return;   /* not /sets or a set page */
    countdowns(); filters(); refresh();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
