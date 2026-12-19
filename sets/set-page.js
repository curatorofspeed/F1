/* F1 Card Index — set checklist pages: section tabs, search, check-off tracking, copy link and
   the photo viewer. The page works without it (every section stacked, as built); with it, the
   sections the build tagged data-tab="…" become tabs (?tab=… in the link), the checklist rows
   get a checkbox saved on this device (localStorage f1ci_set_<slug>), and the gallery photos
   open larger. Pairs with generate_sets_pages.js (markup) and sets/market.js (live numbers). */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const body = $('.sp-body'), bar = $('.sp-tabs');
  if (body && bar) tabs();
  shareAndViewer();
  function tabs() {
  const slug = document.body.getAttribute('data-set') || '';
  const KEY = 'f1ci_set_' + slug;
  /* the tabs whose rows get a checkbox; a page can name its own (Topps Now: one tab per year) */
  const CHECKS = (document.body.getAttribute('data-checks') || 'parallels base autos relics inserts').split(/\s+/).filter(Boolean);
  const NOUN = { parallels: 'parallels', base: 'base cards', autos: 'autographs', relics: 'relics', inserts: 'inserts' };
  const noun = id => NOUN[id] || 'cards';
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const hash = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };

  /* ---------- panels: each tab's sections, in page order ---------- */
  const tabs = $$('[role="tab"]', bar);
  const panels = {};
  tabs.forEach(t => {
    const id = t.dataset.tab, nodes = $$(':scope > [data-tab="' + id + '"]', body);
    if (!nodes.length) { t.remove(); return; }
    const p = document.createElement('div');
    p.className = 'sp-panel'; p.id = 'panel-' + id; p.tabIndex = -1;
    p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', t.id);
    nodes[0].before(p);
    nodes.forEach(n => p.appendChild(n));
    panels[id] = p;
  });
  const order = $$('[role="tab"]', bar).map(t => t.dataset.tab);
  if (!order.length) return;   /* (returns from tabs()) */

  /* ---------- rows: what can be ticked off, with a stable key ---------- */
  let saved = new Set();
  try { saved = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) {}
  const store = () => { try { if (saved.size) localStorage.setItem(KEY, JSON.stringify([...saved])); else localStorage.removeItem(KEY); } catch (e) {} };
  const textOf = el => { const c = el.cloneNode(true); $$('a.shop, a.shopx, input, .ck', c).forEach(x => x.remove()); return c.textContent; };
  const rows = {};
  CHECKS.forEach(id => {
    const p = panels[id];
    if (!p) return;
    rows[id] = [];
    let grp = '';
    /* group = the h3 above a table (multi-brand ladders) or the card it sits in (Lights Out) */
    const groupOf = el => {
      const card = el.closest('.card');
      if (card && p.contains(card)) { const h = $('h2', card); if (h) return h.textContent; }
      let n = el.closest('.panel, ul, table');
      while (n && n.parentElement !== p) n = n.parentElement;
      for (let s = n && n.previousElementSibling; s; s = s.previousElementSibling) {
        if (s.matches('h3.grp')) return s.firstChild ? s.firstChild.textContent : s.textContent;
        if (s.matches('h2')) break;
      }
      return '';
    };
    $$('tbody tr, ul.plain > li', p).forEach(r => {
      if (r.closest('ul.key')) return;
      const label = norm(textOf(r)).replace(/\s*·\s*$/, '');
      if (!label) return;
      grp = norm(groupOf(r));
      /* a row can carry its own stable key (data-ck) when its text changes, e.g. a print run filled in later */
      const k = r.getAttribute('data-ck') || (id[0] + hash(id + '|' + grp + '|' + label));
      const nameCell = r.matches('tr') ? (r.cells[1] && /^#/.test(r.cells[0].textContent.trim()) ? r.cells[1] : r.cells[0]) : r;
      const human = ((grp ? groupOf(r).trim() + ' ' : '') + textOf(nameCell).replace(/\s+/g, ' ').trim()).slice(0, 90);
      const box = document.createElement('input');
      box.type = 'checkbox'; box.className = 'ck-box';
      box.setAttribute('aria-label', 'I have ' + human);
      box.checked = saved.has(k);
      if (r.matches('tr')) {
        const td = document.createElement('td'); td.className = 'ck'; td.appendChild(box); r.insertBefore(td, r.firstChild);
      } else { box.classList.add('ck'); r.insertBefore(box, r.firstChild); }
      r.classList.toggle('got', box.checked);
      box.addEventListener('change', () => {
        if (box.checked) saved.add(k); else saved.delete(k);
        r.classList.toggle('got', box.checked);
        store(); counts(); if (state.only) filter();
      });
      rows[id].push({ r, k, box, text: norm(grp + ' ' + label) });
    });
    $$('thead tr', p).forEach(tr => { const th = document.createElement('th'); th.className = 'ck'; th.innerHTML = '<span class="vh">Got it</span>'; tr.insertBefore(th, tr.firstChild); });
  });

  /* ---------- toolbar: search, "checked only", progress ---------- */
  const tools = $('.sp-tools'), q = $('#spQ'), only = $('#spOnly'), count = $('#spCount'), got = $('#spGot'), empty = $('#spEmpty');
  const state = { tab: order[0], only: false };
  /* matches in the other tabs: a search on the wrong tab (2026 for a 2025 card) still finds them */
  let also = $('#spAlso');
  if (!also && empty) {
    also = document.createElement('p');
    also.className = 'sp-also'; also.id = 'spAlso'; also.hidden = true;
    also.setAttribute('aria-live', 'polite');
    empty.after(also);
  }
  const labelOf = id => { const t = $('[role="tab"][data-tab="' + id + '"]', bar); return t ? t.textContent.trim() : id; };
  function elsewhere(v, shown) {
    if (!also) return 0;
    const hits = v ? Object.keys(rows).filter(id => id !== state.tab)
      .map(id => [id, rows[id].filter(x => x.text.indexOf(v) > -1 && (!state.only || x.box.checked)).length]).filter(h => h[1]) : [];
    also.replaceChildren();
    also.hidden = !hits.length;
    if (hits.length) {
      also.append(shown ? 'Also in' : 'Found in');
      hits.forEach(([id, n]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip'; b.dataset.also = id;
        b.textContent = labelOf(id) + ' · ' + n;
        also.append(b);
      });
    }
    return hits.length;
  }
  function counts() {
    const list = rows[state.tab];
    if (list && count) count.textContent = list.filter(x => x.box.checked).length + ' of ' + list.length + ' checked';
    const all = Object.values(rows).reduce((a, l) => a + l.filter(x => x.box.checked).length, 0);
    if (got) { got.hidden = !all; got.textContent = all + ' checked'; }
  }
  function filter() {
    const list = rows[state.tab], p = panels[state.tab];
    if (!list || !p) return;
    const v = norm(q.value);
    let shown = 0;
    list.forEach(x => { const ok = (!v || x.text.indexOf(v) > -1) && (!state.only || x.box.checked); x.r.classList.toggle('sp-hide', !ok); if (ok) shown++; });
    /* a table, list, group heading or card with nothing left to show goes too */
    const narrowed = !!(v || state.only);
    $$('.panel, ul.plain, table, .card', p).forEach(c => {
      const rs = $$('tbody tr, ul.plain > li', c).filter(r => !r.closest('ul.key'));
      if (!rs.length) return;
      const hide = narrowed && !rs.some(r => !r.classList.contains('sp-hide'));
      c.classList.toggle('sp-hide', hide);
      if (!c.matches('.panel')) return;
      const prev = c.previousElementSibling;
      const h = prev && prev.matches('p.config') ? prev.previousElementSibling : prev;
      if (h && h.matches('h3.grp')) { h.classList.toggle('sp-hide', hide); if (prev !== h) prev.classList.toggle('sp-hide', hide); }
    });
    empty.hidden = shown > 0;
    const what = NOUN[state.tab] || labelOf(state.tab) + ' cards';
    if (!shown) empty.textContent = state.only && !v ? 'Nothing checked in ' + noun(state.tab) + ' yet — tick the cards you have.' : 'No ' + what + ' match “' + q.value.trim() + '”.';
    elsewhere(v, shown);
  }
  if (q) q.addEventListener('input', filter);
  /* "Found in 2025 · 1": open that tab with the same search */
  if (also) also.addEventListener('click', e => {
    const b = e.target.closest('button[data-also]');
    if (!b) return;
    const v = q.value;
    show(b.dataset.also);
    q.value = v; filter(); q.focus();
  });
  if (only) only.addEventListener('click', () => { state.only = !state.only; only.setAttribute('aria-pressed', String(state.only)); filter(); });

  /* ---------- tabs ---------- */
  function show(id, focus) {
    if (!panels[id]) id = order[0];
    state.tab = id;
    $$('[role="tab"]', bar).forEach(t => { const on = t.dataset.tab === id; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    Object.entries(panels).forEach(([k, p]) => { p.hidden = k !== id; });
    const checkable = !!rows[id] && rows[id].length && !!tools;
    if (tools) tools.hidden = !checkable;
    if (checkable) { q.placeholder = 'Search ' + noun(id) + '…'; q.value = ''; filter(); counts(); } else { if (empty) empty.hidden = true; if (also) also.hidden = true; }
    const u = new URL(location.href);
    if (id === order[0]) u.searchParams.delete('tab'); else u.searchParams.set('tab', id);
    history.replaceState(null, '', u.pathname + u.search + u.hash);
    if (focus) $('[role="tab"][data-tab="' + id + '"]', bar).focus();
  }
  bar.addEventListener('click', e => { const t = e.target.closest('[role="tab"]'); if (t) show(t.dataset.tab); });
  bar.addEventListener('keydown', e => {
    const i = order.indexOf(state.tab);
    const to = e.key === 'ArrowRight' ? order[(i + 1) % order.length] : e.key === 'ArrowLeft' ? order[(i - 1 + order.length) % order.length]
      : e.key === 'Home' ? order[0] : e.key === 'End' ? order[order.length - 1] : null;
    if (to) { e.preventDefault(); show(to, true); }
  });
  /* "See the market →" and other in-page jumps to a tab */
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-go]');
    if (!a || !panels[a.dataset.go]) return;
    e.preventDefault(); show(a.dataset.go);
    bar.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });
  bar.hidden = false;
  const want = new URL(location.href).searchParams.get('tab');
  show(want && panels[want] ? want : order[0]);
  counts();

  }   /* end of tabs() */

  function shareAndViewer() {
  /* ---------- copy / share the link ---------- */
  const toast = msg => {
    let t = $('.sp-toast');
    if (!t) { t = document.createElement('div'); t.className = 'sp-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 2200);
  };
  const copyBtn = $('[data-copy]');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    const url = location.href, title = document.title.replace(/\s*\|.*$/, '');
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); }
    catch (e) { const i = document.createElement('input'); i.value = url; document.body.appendChild(i); i.select(); try { document.execCommand('copy'); toast('Link copied'); } catch (_) { toast(url); } i.remove(); }
  });

  /* ---------- photo viewer ---------- */
  const lb = $('#spLb'), gal = $('#spGal');
  if (lb && gal && lb.showModal) {
    let i = 0;
    const items = () => $$('[data-img]', gal);
    const paint = () => {
      const list = items(), b = list[i];
      if (!b) return;
      $('img', lb).src = b.dataset.img; $('img', lb).alt = b.dataset.cap;
      $('.sp-lb-p', lb).textContent = b.dataset.p;
      $('.sp-lb-t', lb).textContent = b.dataset.cap;
      $('.sp-lb-m', lb).textContent = b.dataset.m;
      $('.sp-lb-go', lb).href = b.dataset.href;
      $('.sp-lb-n', lb).textContent = (i + 1) + ' of ' + list.length;
      $$('.sp-lb-nav', lb).forEach(n => { n.hidden = list.length < 2; });
    };
    const step = d => { const n = items().length; i = (i + d + n) % n; paint(); };
    gal.addEventListener('click', e => { const b = e.target.closest('[data-img]'); if (!b) return; i = +b.dataset.i || 0; paint(); lb.showModal(); });
    $('.sp-lb-x', lb).addEventListener('click', () => lb.close());
    $('.sp-lb-prev', lb).addEventListener('click', () => step(-1));
    $('.sp-lb-next', lb).addEventListener('click', () => step(1));
    lb.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); });
    lb.addEventListener('click', e => { if (e.target === lb) lb.close(); });   /* backdrop */
  }
  }   /* end of shareAndViewer() */
})();
