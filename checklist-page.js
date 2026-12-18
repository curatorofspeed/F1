/* F1 Card Index — driver checklist pages: keeps the photo gallery current. The page ships with the
   driver's hand-entered record sales that have photos (<script id="ckx">); this adds the approved
   database sales with photos (newest records included) and redraws the gallery with the shared
   templates in sets/market.js (window.F1CI_T). Tabs, the photo viewer and Copy link come from
   sets/set-page.js; the checklist tracker itself is the page's own script. */
(function () {
  'use strict';
  const T = window.F1CI_T, D = window.F1CI_DATA || {};
  const gal = document.getElementById('spGal'), id = document.body.getAttribute('data-driver');
  if (!T || !gal || !id || !D.supabaseUrl || !window.fetch) return;
  let baked = {};
  try { baked = JSON.parse((document.getElementById('ckx') || {}).textContent || '{}'); } catch (e) { return; }
  const q = 'f1_sales?driver_id=eq.' + encodeURIComponent(id) + '&status=eq.approved&image_url=not.is.null&price_usd=gt.0' +
    '&select=title,price_usd,sale_date,url,image_url,source&order=price_usd.desc&limit=12';
  fetch(D.supabaseUrl + '/rest/v1/' + q, { headers: { apikey: D.supabaseAnonKey, Authorization: 'Bearer ' + D.supabaseAnonKey } })
    .then(r => r.ok ? r.json() : null)
    .then(rows => {
      if (!Array.isArray(rows)) return;
      const live = rows.map(r => ({ d: id, t: r.title || '', p: Math.round(Number(r.price_usd) || 0), dt: r.sale_date || '', img: r.image_url || '', u: r.url || '', src: r.source || '' }));
      const top = T.mergeTop([baked.top || [], live], 8);
      if (top.some(s => s.img)) gal.innerHTML = T.driverGallery(top, baked.who || { name: '' }, baked.photo);
    })
    .catch(() => {});
})();
