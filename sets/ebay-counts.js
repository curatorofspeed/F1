/* Live eBay counts on set checklist pages.
   Each driver row's "Shop ↗" link becomes "14 listed · from $8 ↗" (the link itself, with its EPN
   tag, is unchanged), and the eBay panel's heading gains the set's live listing count.
   Data: /api/ebay-set (one scan for small sets; per-driver counts for big ones). */
(function () {
  var me = document.currentScript, set = me && me.getAttribute('data-set');
  if (!set || !window.fetch || !String.prototype.normalize) return;
  var api = '/api/ebay-set?set=' + encodeURIComponent(set);
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var n = function (v) { return Number(v).toLocaleString('en-US'); };
  var money = function (v) { return '$' + (v >= 100 ? n(Math.round(v)) : v.toFixed(2).replace(/\.00$/, '')); };
  var get = function (u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };

  var css = document.createElement('style');
  css.textContent = '.shop.live b,.shopx.live b{color:var(--txt);font-weight:700}' +
    '.eshop-live{display:flex;align-items:center;gap:7px;margin:-4px 0 10px;font-size:12px;color:var(--muted)}.eshop-live b{color:var(--txt)}' +
    '.eshop-live i{width:7px;height:7px;border-radius:50%;background:var(--rc,#39e08a);box-shadow:0 0 0 0 rgba(57,224,138,.6);animation:eshopPulse 2s infinite}' +
    '@keyframes eshopPulse{70%{box-shadow:0 0 0 7px rgba(57,224,138,0)}100%{box-shadow:0 0 0 0 rgba(57,224,138,0)}}' +
    '@media (prefers-reduced-motion:reduce){.eshop-live i{animation:none}}';
  document.head.appendChild(css);

  get(api).then(function (j) {
    if (!j || !j.kw) return;
    var kws = Object.keys(j.kw).map(function (id) { return { id: id, re: new RegExp('(^|[^a-z])' + esc(j.kw[id]) + '($|[^a-z])') }; })
      .sort(function (a, b) { return b.re.source.length - a.re.source.length; });
    // driver rows: the row's own cells (not the link) name the driver
    var rows = [];
    Array.prototype.forEach.call(document.querySelectorAll('tr a.shop, tr a.shopx'), function (a) {
      var tr = a.closest('tr');
      var t = norm(Array.prototype.map.call(tr.cells, function (c) { return c.contains(a) ? '' : c.textContent; }).join(' '));
      for (var i = 0; i < kws.length; i++) if (kws[i].re.test(t)) { rows.push({ a: a, id: kws[i].id }); break; }
    });
    var live = j.complete ? j.scanned : j.total;
    var head = document.querySelector('.eshop-h');
    if (head && live) {
      var p = document.createElement('p');
      p.className = 'eshop-live';
      p.innerHTML = '<i aria-hidden="true"></i><span><b>' + n(live) + '</b> ' + (j.complete ? (live === 1 ? 'card' : 'cards') + ' from this set' : (live === 1 ? 'listing' : 'listings') + ' for this set') + ' on eBay right now</span>';
      head.insertAdjacentElement('afterend', p);
    }
    if (!rows.length) return;
    var paint = function (data) {
      rows.forEach(function (r) {
        var v = data[r.id];
        if (!v || !v[0]) return;
        r.a.innerHTML = '<b>' + n(v[0]) + '</b> listed' + (v[1] ? ' · from ' + money(v[1]) : '') + ' ↗';
        r.a.classList.add('live');
        r.a.setAttribute('aria-label', n(v[0]) + ' listed on eBay' + (v[1] ? ', Buy It Now from ' + money(v[1]) : '') + ' (opens eBay)');
      });
    };
    if (j.complete) { paint(j.drivers || {}); return; }
    var ids = [];
    rows.forEach(function (r) { if (ids.indexOf(r.id) < 0) ids.push(r.id); });
    get(api + '&ids=' + ids.slice(0, 60).join(',')).then(function (k) { if (k && k.drivers) paint(k.drivers); });
  });
})();
