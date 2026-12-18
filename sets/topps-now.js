/* F1 Card Index — /sets/topps-now-f1 in the browser: the market refreshed live from every
   approved sale whose title says Topps Now (each card's "sold" cell, the market tab, the photo
   rail), and the "on sale now" note taken down once ordering closes.
   Node (tools/toppsnow-page.js) uses the same cardOf / market / perCard / salesCell, so the
   build and the browser count the same way. Needs sets/market.js (window.F1CI_T) and
   index-data.js (window.F1CI_DATA) on the page. */
(function () {
  'use strict';
  const isTN = t => /\btopps\s*now\b/i.test(String(t || ''));
  /* the card a sale is of: the title's year and its first card number ("#038", "#037-A", "#P3"), never a serial ("#2/5") */
  function cardOf(t) {
    const s = String(t || '');
    const y = (s.match(/^\s*(20\d\d)\b/) || [])[1];
    const m = s.match(/#\s*(P)?0*(\d{1,3})(?![\d\/])/i);
    return y && m ? y + '-' + (m[1] ? 'P' : '') + m[2] : '';
  }
  /* the market from sale rows {d,t,p,dt,u,img,src}: every row is its own sale; the top lists drop doubles */
  function market(rows, T, now) {
    const list = rows.filter(s => Number(s.p) > 0);
    const cut = new Date((now || Date.now()) - 90 * 864e5).toISOString().slice(0, 10);
    const recent = list.filter(s => String(s.dt || '') >= cut);
    const byDate = (a, b) => String(b.dt || '').localeCompare(String(a.dt || ''));
    const latest = list.slice().sort(byDate);
    return {
      sales: list.length, volume: list.reduce((a, s) => a + Number(s.p), 0),
      sales_90d: recent.length, volume_90d: recent.reduce((a, s) => a + Number(s.p), 0),
      last_sale: latest[0] ? latest[0].dt : null,
      top: T.mergeTop([list], 8),
      latest: T.mergeTop([latest.slice(0, 12)]).sort(byDate).slice(0, 6)
    };
  }
  /* per card: how many sold, and the best price */
  function perCard(rows) {
    const o = {};
    for (const s of rows) {
      const k = cardOf(s.t);
      if (!k || !(Number(s.p) > 0)) continue;
      const e = o[k] || (o[k] = { n: 0, top: null });
      e.n++;
      if (!e.top || Number(s.p) > Number(e.top.p)) e.top = s;
    }
    return o;
  }
  function salesCell(st, T) {
    if (!st || !st.n) return '<span class="tn-none">—</span>';
    return st.n + ' sold · <a href="' + T.esc(T.saleHref(st.top)) + '">top ' + T.money(st.top.p) + '</a>';
  }
  const API = { isTN, cardOf, market, perCard, salesCell };
  if (typeof module === 'object' && module.exports) { module.exports = API; return; }

  /* ================= browser ================= */
  const $ = s => document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
  const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  /* ordering closed: drop the "on sale now" note, and the row's order link until its print run is published */
  function expire() {
    const today = localDay();
    $$('[data-until]').forEach(el => {
      if (el.getAttribute('data-until') >= today) return;
      if (el.classList.contains('tn-live')) { el.remove(); return; }
      const a = el.querySelector('.tn-order');
      if (a) a.outerHTML = '<span class="tn-none">not yet</span>';
      el.removeAttribute('data-until');
    });
  }

  async function refresh() {
    const T = window.F1CI_T, d = window.F1CI_DATA || {};
    if (!T || !d.supabaseUrl || !window.fetch) return;
    const rows = [];
    try {
      for (let off = 0; off < 10000; off += 1000) {
        const r = await fetch(d.supabaseUrl + '/rest/v1/f1_sales?status=eq.approved&driver_id=not.is.null&price_usd=gt.0&title=ilike.*topps*now*' +
          '&select=driver_id,title,price_usd,sale_date,url,image_url,source&order=id&limit=1000&offset=' + off,
          { headers: { apikey: d.supabaseAnonKey, Authorization: 'Bearer ' + d.supabaseAnonKey } });
        if (!r.ok) return;
        const page = await r.json();
        if (!Array.isArray(page)) return;
        rows.push.apply(rows, page);
        if (page.length < 1000) break;
      }
    } catch (e) { return; }
    let baked = {};
    try { baked = JSON.parse(($('#tnx') || {}).textContent || '{}'); } catch (e) {}
    const db = rows.filter(r => isTN(r.title)).map(r => ({ d: r.driver_id, t: r.title || '', p: Math.round(Number(r.price_usd) || 0), dt: r.sale_date || '', u: r.url || '', img: r.image_url || '', src: r.source || '' }));
    const all = db.concat((baked.extras || []).filter(c => !db.some(r => T.sameSale(r, c))));
    const drivers = {}; (d.drivers || []).forEach(x => { drivers[x.id] = x; });
    const m = market(all, T, Date.now()), per = perCard(all), meta = baked.meta || {};
    const box = $('#smkBody'); if (box) box.innerHTML = T.marketBody(m, meta, drivers);
    const gal = $('#spGal'); if (gal) gal.innerHTML = T.gallery(m, meta, drivers);
    const strip = $('#spMkt'); if (strip) { const h = T.headStrip(m); strip.innerHTML = h; strip.hidden = !h; }
    $$('[data-sales]').forEach(td => { const h = salesCell(per[td.getAttribute('data-sales')], T); if (td.innerHTML !== h) td.innerHTML = h; });
  }

  const go = () => { expire(); refresh(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
