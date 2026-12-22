// =============================================================================
//  api/_newsletter.js  —  The Weekly Index: build one issue, render it as email or web page
// -----------------------------------------------------------------------------
//  Shared by send-newsletter.js (the Friday send), newsletter-preview.js (admin preview and
//  test sends) and newsletter-issue.js (the web archive). Not a route: the leading underscore
//  keeps Vercel from serving it.
//
//  An issue covers the last 7 days:
//    lead        the week's biggest approved sale, and what the last copy of that card sold for
//    records     sales that beat the driver's best on file (database and hand-entered records)
//    topSales    the next biggest sales
//    ending      the biggest live lots (Goldin and eBay) closing in the next 4 days
//    justListed  one-of-ones and autographs newly listed on eBay at $100+ (the site's feed)
//    supply      the biggest moves in eBay listing counts against a week earlier
//    news        what's new on the site (NEWS below — edit freely)
//  Each subscriber also gets "Your drivers" for the drivers they follow.
//  Links open the item's page on the Index first (utm_source=newsletter); eBay links carry EPN.
//  Card names, "same card" matching and page ids are copies of the site's own (index.html).
// =============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE = 'https://www.f1cardindex.com';
// Pop Card Index signs people up into the same subscribers table (source 'pop', Dec 2026). They signed up
// for pop-culture cards, not F1, so the Friday F1 email leaves them out. Older Pop signups were saved under
// the default 'homepage' source and can't be told apart.
const isOtherSite = s => /^pop(?:$|[-_:])/i.test(String((s && s.source) || ''));
const DAY = 864e5;

// What's new on the site: shown for 10 days after its date. Newest first.
const NEWS = [
  { date: '2026-12-17', title: '2026 Topps Composite Formula 1: the checklist is up',
    text: 'Out December 29: all 862 cards across seven Topps brands, every parallel ladder, and Arvid Lindblad\u2019s rookie card in every base set.',
    path: '/sets/2026-topps-composite-f1', label: 'Open the checklist' },
  { date: '2026-12-17', title: 'New on the Index: every one-of-one and autograph',
    text: 'Two new tabs collect every 1/1 and every autograph on file by driver and type, and the newest ones listed on eBay show up as they appear.',
    hash: 'ones', label: 'See the 1/1s' },
  { date: '2026-12-16', title: '2026 Topps Carbon Formula 1: the full checklist',
    text: 'All 383 cards, every carbon-fibre parallel with print runs and odds, and live eBay counts for every driver.',
    path: '/sets/2026-topps-carbon-f1', label: 'Open the checklist' },
];

// ---------- small helpers ----------------------------------------------------
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = iso => Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z');
const fmtDay = iso => { const t = dayMs(iso); return isNaN(t) ? '' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
const fmtMonth = iso => { const t = dayMs(iso); return isNaN(t) ? '' : new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const lastName = n => String(n || '').trim().split(/\s+/).pop();
const compact = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? '$' + Math.round(n / 1e3) + 'K' : money(n);

function weekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - y0) / DAY + 1) / 7)).padStart(2, '0')}`;
}

// ---------- copies of the site's own card helpers (index.html) ----------------
function hash36(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
const NAME_FIX = [[/\bAndrea\s+Kimi\s+Antonelli\b/gi, 'Kimi Antonelli']];
const fixNames = t => NAME_FIX.reduce((s, [re, to]) => s.replace(re, to), String(t || ''));
const rawTitle = r => String(r.title || [r.year, r.set_name, r.parallel, r.serial].filter(Boolean).join(' ') || 'Sale').replace(/\s+/g, ' ').trim();
const cleanTitle = r => fixNames(rawTitle(r));
function cardSpec(s) {
  const t = String(s.card || '').replace(/\s+/g, ' ').trim();
  const head = t.split(/\s+-\s+(?=(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG|Topps Encased|Pop\b))/i)[0].trim();
  const year = (t.match(/^(?:19|20)\d{2}\b/) || [''])[0];
  const num = (head.match(/#([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)(?![\/\d])/) || ['', ''])[1];
  const ser = head.match(/\(#?(\d{1,4})\s*\/\s*(\d{1,4})\)/) || head.match(/(?:^|\s)#?(\d{1,4})\/(\d{1,4})(?=\s|$|\))/);
  const run = ser ? +ser[2] : 0;
  const hashAt = head.indexOf('#');
  const line = (hashAt > 0 ? head.slice(year.length, hashAt) : head.slice(year.length)).trim();
  return { head: head || t, year, num, serial: ser ? ser[1] + '/' + ser[2] : '', run, line,
    auto: /autograph|\bsigned\b|\bauto\b/i.test(t), patch: /patch|race-used|relic|swatch/i.test(t) };
}
function compKey(d, card) {
  const c = cardSpec({ card });
  if (!d || !c.num || !c.year) return '';
  const words = [...new Set(c.line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w && !/^(f1|formula|one|1|edition|card|cards|the)$/.test(w)))].sort().join(' ');
  return [d.id, c.year, words, c.num.toLowerCase(), c.run].join('|');
}
function headline(d, head) {
  const esc_ = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = String(d.name || '').trim().split(/\s+/).filter(Boolean).map(esc_);
  if (!parts.length) return head;
  const last = parts.pop();
  const re = new RegExp('\\s*' + (parts.length ? '(?:(?:' + parts.join('|') + ')\\s+)*' : '') + last + '\\b', 'ig');
  const h = head.replace(re, '').replace(/\s*\(#?\d{1,4}\s*\/\s*\d{1,4}\)\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  return h.length >= 8 ? h : head;
}
function shortCard(d, card) {
  const c = cardSpec({ card: String(card || '').replace(/\s+[–—]\s+(?=(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG|MBA|Topps Encased|Pop\b))/gi, ' - ') });
  let h0 = headline(d, c.head);
  if (/(^|[\s·])\/\S/.test(h0)) h0 = c.head;
  let h = h0
    .replace(/\bTopps\s+(?=(?:Chrome|Dynasty|Finest|Eccellenza|Paddock|Lights|Turbo|Sapphire|Formula|F1)\b)/gi, '')
    .replace(/(?<![#\w-])(?:Formula\s*(?:1|One)|F1)\b(?!-)/gi, '')   // keeps card numbers like #F1-4
    .replace(/\b(?:Authentic\s+)?Autograph(?:s|ed)?\b/gi, 'Auto')
    .replace(/\bSigned\s+(Rookie\s+)?((?:Race-Used\s+)?(?:Patch|Relic)\s+)?Cards?\b/gi, (m, r, pt) => (pt || '') + (r ? 'RC' : ''))
    .replace(/\bRookie\s+Cards?\b/gi, 'RC')
    .replace(/\bCards?\s*$/i, '')
    .replace(/\s+\b(?:PSA|BGS|SGC|CGC|TAG|HGA|CSG|MBA)\s+(?:\d|AUTH|Authentic|GEM|MINT|NM|EX|VG|GD|FR|PR|Pristine|Good|Fair|Poor)\b.*$/i, '')
    .replace(/\s{2,}/g, ' ').trim();
  const tail = h.match(/\s+((?:Race-Used\s+)?(Patch|Relic))$/i);
  if (tail && new RegExp('\\b' + tail[2] + '\\b', 'i').test(h.slice(0, tail.index))) h = h.slice(0, tail.index);
  if (c.serial && !h.replace(/[\s#]/g, '').includes(c.serial)) h += ' · ' + c.serial;
  return h.length >= 6 ? h : headline(d, c.head);
}
const GRADE_RE = /\b(PSA|BGS|SGC|CGC|TAG|HGA|CSG)\b[^0-9]{0,14}?(\d{1,2}(?:\.5)?)\b/i;
function gradeOf(card, grade) {
  const g = String(grade || '').trim();
  if (g && !/^raw$/i.test(g)) return g;
  const m = String(card || '').match(GRADE_RE);
  return m ? m[1].toUpperCase() + ' ' + m[2] : (g || 'Raw');
}
const isOne = t => /superfractor|padparadscha|printing plate|(^|[^\d])1\/1([^\d]|$)/i.test(t);
const isAuto = t => /autograph|\bsigned\b|\bauto\b/i.test(t);
const normSource = s => ({ goldin: 'Goldin', ebay: 'eBay', fanatics: 'Fanatics', pwcc: 'PWCC', heritage: 'Heritage' }[String(s || '').toLowerCase()] || String(s || ''));

// ---------- data ----------------------------------------------------------------
// Every lot still running at t0, biggest bid first. The view also holds finished lots the radar hasn't cleared yet,
// and Supabase answers with at most 1,000 rows however high the limit, so filter and read page by page.
async function liveLots(t0) {
  const q = 'live_auctions?select=driver_id,title,current_bid,bids,ends_on,ends_at,url,image_url,source,grade' +
    `&or=(ends_at.is.null,ends_at.gt.%22${new Date(t0).toISOString()}%22)&order=current_bid.desc.nullslast,url.asc&limit=1000`;
  let out = [];
  for (let off = 0; off < 10000; off += 1000) {
    const rows = (await sb(`${q}&offset=${off}`)) || [];
    out = out.concat(rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function sb(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${path.split('?')[0]} → ${r.status}`);
  const t = await r.text();          // writes with return=minimal answer 201/200/204 with no body
  return t ? JSON.parse(t) : null;
}

// the site's own data file: driver names, team colours, hand-entered top-10 boards, EPN campaign
async function siteData() {
  const r = await fetch(SITE + '/index-data.js', { headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) throw new Error('index-data.js → ' + r.status);
  const t = await r.text();
  return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
}

async function buildIssue(opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const t0 = now.getTime(), since = isoDate(t0 - 7 * DAY);
  const D = await siteData().catch(() => null);
  const byId = new Map(((D && D.drivers) || []).map(d => [d.id, d]));
  const known = id => !byId.size || byId.has(id);
  const drv = id => byId.get(id) || { id, name: String(id).replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), color: '#d9b878' };

  const [weekRows, liveRows, feedRows, supplyRows, blogRows] = await Promise.all([
    sb(`f1_sales?status=eq.approved&driver_id=not.is.null&price_usd=gt.0&sale_date=gte.${since}&order=price_usd.desc&limit=400` +
       `&select=driver_id,title,year,set_name,parallel,serial,grade,price_usd,sale_date,source,url,image_url`),
    liveLots(t0).catch(() => []),
    sb(`f1_ebay_cache?key=eq.${encodeURIComponent('new:feed')}&select=fetched_at,data`).catch(() => []),
    sb('f1_ebay_supply?select=day,driver_id,total,auctions&order=day.desc&limit=3000').catch(() => []),
    // the blog's posts from the 7 days before this issue (/blog), newest first
    sb(`f1_blog_posts?status=eq.published&published_at=gte.${new Date(t0 - 7 * DAY).toISOString()}&published_at=lte.${now.toISOString()}` +
       '&order=published_at.desc&limit=3&select=slug,kind,title,summary,published_at,cards').catch(() => []),
  ]);

  const seen = new Set();
  const week = (weekRows || []).filter(r => known(r.driver_id)).filter(r => {
    const k = r.url || [r.driver_id, r.title, r.price_usd, r.sale_date].join('|');
    if (seen.has(k)) return false; seen.add(k); return true;
  }).map(r => {
    const d = drv(r.driver_id), card = cleanTitle(r);
    return { d, card, short: shortCard(d, card), price: Math.round(+r.price_usd), date: r.sale_date, source: normSource(r.source),
      grade: gradeOf(card, r.grade), url: r.url || '', img: r.image_url || '', id: d.id + '-' + hash36(r.url || (card + '|' + Math.round(+r.price_usd) + '|' + r.sale_date)) };
  });

  const endAt = a => Date.parse(a.ends_at || (a.ends_on ? a.ends_on + 'T23:59:00Z' : ''));
  const live = (liveRows || []).filter(a => known(a.driver_id) && +a.current_bid > 0 && endAt(a) > t0).map(a => {
    const d = drv(a.driver_id), card = fixNames(a.title);
    return { d, card, short: shortCard(d, card), bid: Math.round(+a.current_bid), bids: a.bids, ends: endAt(a), source: normSource(a.source),
      grade: gradeOf(card, a.grade), url: a.url || '', img: a.image_url || '', id: a.driver_id + '-' + hash36(a.url || (a.title + '|' + a.ends_on)) };
  }).sort((a, b) => b.bid - a.bid);

  // the last copy of the same card, before this one (database history plus the hand-entered board)
  async function lastCopy(s) {
    const key = compKey(s.d, s.card);
    if (!key) return null;
    const rows = await sb(`f1_sales?status=eq.approved&driver_id=eq.${encodeURIComponent(s.d.id)}&sale_date=lt.${s.date}&price_usd=gt.0` +
      `&order=sale_date.desc&limit=400&select=title,year,set_name,parallel,serial,grade,price_usd,sale_date,url`).catch(() => []);
    const hits = (rows || []).filter(r => r.url !== s.url && compKey(s.d, cleanTitle(r)) === key)
      .map(r => ({ price: Math.round(+r.price_usd), date: r.sale_date, grade: gradeOf(cleanTitle(r), r.grade) }));
    ((byId.get(s.d.id) || {}).top10 || []).forEach(e => {
      if (e.url !== s.url && /^\d{4}-\d{2}-\d{2}/.test(e.date || '') && e.date < s.date && compKey(s.d, e.card) === key)
        hits.push({ price: Math.round(+e.price), date: e.date, grade: e.grade || '' });
    });
    hits.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return hits[0] || null;
  }

  const lead = week[0] || null;
  const leadLast = lead ? await lastCopy(lead) : null;
  const topSales = week.slice(1, 7);

  // records: a driver's best sale this week that beats everything on file before it. Without the
  // site's hand-entered boards (index-data.js) a "record" can't be confirmed, so none are claimed.
  const records = [];
  if (D) {
    const best = new Map();
    week.forEach(s => { if (!best.has(s.d.id)) best.set(s.d.id, s); });
    await Promise.all([...best.values()].slice(0, 30).map(async s => {
      const prior = await sb(`f1_sales?status=eq.approved&driver_id=eq.${encodeURIComponent(s.d.id)}&sale_date=lt.${since}&price_usd=gt.0` +
        `&order=price_usd.desc&limit=1&select=price_usd`).catch(() => null);
      if (prior === null) return;
      const dbBest = prior[0] ? +prior[0].price_usd : 0;
      const board = ((byId.get(s.d.id) || {}).top10 || []).filter(e => e.url !== s.url && !(String(e.date || '') >= since));
      const prev = Math.max(dbBest, ...board.map(e => +e.price || 0));
      if (prev > 0 && s.price > prev) records.push({ s, prev, pct: Math.round((s.price - prev) / prev * 100) });
    }));
    records.sort((a, b) => b.s.price - a.s.price);
  }

  const ending = live.filter(a => a.ends <= t0 + 4 * DAY && a.bid >= 50).slice(0, 6);

  const feed = (feedRows && feedRows[0] && feedRows[0].data && feedRows[0].data.items) || [];
  const justListed = feed.filter(it => known(it.driver) && Date.parse(it.listed_at) >= t0 - 7 * DAY)
    .sort((a, b) => b.price - a.price).slice(0, 4)
    .map(it => ({ ...it, d: drv(it.driver), short: shortCard(drv(it.driver), fixNames(it.title)) }));

  let supply = [];
  const days = [...new Set((supplyRows || []).map(r => r.day))].sort().reverse();
  const latest = days[0], ago = latest ? isoDate(dayMs(latest) - 7 * DAY) : null;
  if (latest && days.includes(ago)) {
    const prev = new Map(supplyRows.filter(r => r.day === ago).map(r => [r.driver_id, r]));
    supply = supplyRows.filter(r => r.day === latest && known(r.driver_id) && prev.has(r.driver_id) && prev.get(r.driver_id).total >= 300)
      .map(r => { const p = prev.get(r.driver_id).total; return { d: drv(r.driver_id), total: r.total, prev: p, pct: Math.round((r.total - p) / p * 100) }; })
      .filter(x => Math.abs(x.pct) >= 5).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 4);
  }

  const news = NEWS.filter(n => { const t = dayMs(n.date); return t <= t0 && t0 - t <= 10 * DAY; });

  const httpsImg = u => /^https:\/\/[^\s"'<>]+$/.test(String(u || '')) ? String(u) : '';
  const blog = (Array.isArray(blogRows) ? blogRows : []).map(p => ({ slug: p.slug, kind: p.kind, title: p.title, summary: p.summary || '',
    at: p.published_at, img: httpsImg(((Array.isArray(p.cards) ? p.cards : []).find(c => c && httpsImg(c.img)) || {}).img) }));

  return {
    weekKey: weekKey(now), at: now.toISOString(), since,
    campid: (D && D.ebayCampid) || '5339157397',
    lead, leadLast, topSales, records: records.slice(0, 3), ending, justListed, supply, news, blog,
    totals: { sales: week.length, volume: week.reduce((a, s) => a + s.price, 0), live: live.length },
    week, live, drivers: byId, lastCopy,   // lastCopy: the blog's sale articles (api/_blog.js)
    hasContent: !!(lead || ending.length || justListed.length),
  };
}

// ---------- subject + preview line ---------------------------------------------------
function kindOf(s) {
  const c = cardSpec({ card: s.card });
  const set = (c.line.match(/\b(Chrome Sapphire|Sapphire|Chrome|Dynasty|Finest|Carbon|Lights Out|Eccellenza|Futera|Turbo Attax|Paddock Pass)\b/i) || [''])[0];
  const what = isOne(s.card) ? '1/1' : c.auto ? 'auto' : c.patch ? 'patch' : /PSA 10/i.test(s.grade) ? 'PSA 10' : 'card';
  return (set ? set + ' ' : '') + what;
}
function subjectFor(issue) {
  const L = issue.lead;
  if (!L) return `This week in F1 cards: ${issue.ending.length} big lots ending this weekend`;
  const base = `${lastName(L.d.name)}’s ${kindOf(L)} sells for ${money(L.price)}`;
  return (base + ' — this week in F1 cards').length <= 78 ? base + ' — this week in F1 cards' : base;
}
function preheaderFor(issue) {
  const t = issue.totals, bits = [];
  if (t.sales) bits.push(`${t.sales} sales logged (${compact(t.volume)})`);
  if (issue.records.length) bits.push(`${issue.records.length} new record${issue.records.length === 1 ? '' : 's'}`);
  if (issue.ending.length) bits.push(`${issue.ending.length} big lots ending this weekend`);
  if (issue.justListed.length) bits.push('new 1/1s and autos on eBay');
  return bits.length ? bits.join(' · ') + '.' : 'The F1 card market this week.';
}

// ---------- rendering ---------------------------------------------------------------------
const BLOG_LABEL = { roundup: 'Weekly roundup', sale: 'Sale spotlight', just_listed: 'Just listed', release: 'New release' };   // as api/_blog.js LABEL
const C = { bg: '#0c0d0e', panel: '#15171a', panel2: '#1b1e22', line: '#2a2e33', txt: '#eef1f3', muted: '#9aa3a9', gold: '#d9b878', red: '#e10600', up: '#39e08a', down: '#ef6a6a', ink: '#9fb7ff' };
const F = { head: "'Saira Condensed','Arial Narrow','Helvetica Neue',Arial,sans-serif",
            body: "Sora,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif",
            mono: "'JetBrains Mono',Menlo,Consolas,'Courier New',monospace" };

function renderIssue(issue, opts = {}) {
  const web = !!opts.web;
  const tag = 'utm_source=newsletter&utm_medium=' + (web ? 'web' : 'email') + '&utm_campaign=' + issue.weekKey;
  const site = hash => `${SITE}/?${tag}${hash ? '#' + hash : ''}`;
  const page = path => `${SITE}${path}${path.includes('?') ? '&' : '?'}${tag}`;
  const ebay = (url, d) => String(url || '').split('?')[0] + `?customid=${encodeURIComponent('nl-' + d)}&mkevt=1&mkcid=1&mkrid=711-53200-19255-0&campid=${issue.campid}&toolid=10001`;
  const dateLine = new Date(issue.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const ends = ms => new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' ET';
  const dot = d => `<span style="color:${esc(d.color || C.gold)}">&#9679;</span>`;

  const thumb = (img, d, href, w) => {
    const inner = img
      ? `<img src="${esc(img)}" width="${w}" alt="" style="display:block;width:${w}px;max-width:${w}px;height:auto;border:1px solid ${C.line};border-radius:6px">`
      : `<div style="width:${w}px;height:${Math.round(w * 1.38)}px;line-height:${Math.round(w * 1.38)}px;border:1px solid ${C.line};border-radius:6px;background:${C.panel2};text-align:center;font:800 ${Math.round(w / 3.6)}px ${F.head};color:${esc(d.color || C.gold)}">${esc(d.abbr || lastName(d.name).slice(0, 3).toUpperCase())}</div>`;
    return `<a href="${esc(href)}" style="text-decoration:none">${inner}</a>`;
  };
  const section = (title, sub, body) => `
  <tr><td class="px" style="padding:30px 28px 8px">
    <div style="font:700 11px/1 ${F.mono};letter-spacing:.18em;text-transform:uppercase;color:${C.gold}">${esc(title)}</div>
    ${sub ? `<div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:7px">${sub}</div>` : ''}
  </td></tr>
  <tr><td class="px" style="padding:0 28px">${body}</td></tr>`;
  const row = ({ href, img, d, title, meta, label, price, priceColor, badge }) => `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr>
      <td width="60" valign="top" style="padding:12px 12px 12px 0">${thumb(img, d, href, 60)}</td>
      <td valign="top" style="padding:12px 0">
        <div style="font:600 12px/1.3 ${F.body};color:${C.muted}">${dot(d)} ${esc(d.name)}${badge || ''}</div>
        <a href="${esc(href)}" class="rt" style="display:block;font:600 15px/1.35 ${F.body};color:${C.txt};text-decoration:none;margin-top:3px">${esc(title)}</a>
        <div style="font:400 12px/1.45 ${F.body};color:${C.muted};margin-top:3px">${meta}</div>
      </td>
      <td width="96" class="pc" align="right" valign="top" style="padding:12px 0 12px 10px;white-space:nowrap">
        <div style="font:500 10px/1 ${F.mono};letter-spacing:.12em;text-transform:uppercase;color:${C.muted}">${label}</div>
        <div style="font:700 17px/1.3 ${F.mono};color:${priceColor || C.txt};margin-top:5px">${price}</div>
      </td>
    </tr></table>`;
  const badgeHtml = (text, col) => ` <span style="display:inline-block;margin-left:6px;padding:1px 6px;border:1px solid ${col};border-radius:4px;font:700 10px/1.5 ${F.mono};letter-spacing:.06em;color:${col}">${esc(text)}</span>`;
  const button = (href, text) => `<a href="${esc(href)}" style="display:inline-block;background:${C.gold};color:#1a1508;font:700 14px/1 ${F.body};text-decoration:none;padding:13px 20px;border-radius:9px">${esc(text)}</a>`;
  const pct = p => `<span style="color:${p >= 0 ? C.up : C.down};font-weight:700">${p >= 0 ? '&#9650;' : '&#9660;'} ${Math.abs(p)}%</span>`;

  const parts = [];

  // header
  parts.push(`
  <tr><td class="px" style="padding:26px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><a href="${esc(site(''))}" style="text-decoration:none;font:800 24px/1 ${F.head};letter-spacing:.01em"><img src="${SITE}/img/helmet-email.png" width="31" height="28" alt="" style="display:inline-block;vertical-align:-5px;margin-right:9px;border:0"><span style="color:${C.red}">F1</span> <span style="color:${C.txt}">CARD INDEX</span></a></td>
      <td align="right" style="font:600 10px/1.5 ${F.mono};letter-spacing:.16em;text-transform:uppercase;color:${C.muted}">The Weekly Index<br>${esc(dateLine)}</td>
    </tr></table>
    <div style="width:44px;height:3px;background:${C.red};border-radius:2px;margin-top:14px;font-size:0;line-height:0">&nbsp;</div>
  </td></tr>
  <tr><td class="px" style="padding:18px 28px 0">
    <div style="font:800 30px/1.08 ${F.head};text-transform:uppercase;color:${C.txt}">${esc(issue.lead ? `${lastName(issue.lead.d.name)}’s ${kindOf(issue.lead)} sells for ${money(issue.lead.price)}` : 'This week in F1 cards')}</div>
    <div style="font:400 14px/1.55 ${F.body};color:${C.muted};margin-top:8px">${esc(preheaderFor(issue))}</div>
  </td></tr>`);

  if (web) parts.push(`
  <tr><td class="px" style="padding:18px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.panel2};border:1px solid ${C.line};border-radius:12px"><tr>
      <td style="padding:14px 16px;font:400 13px/1.5 ${F.body};color:${C.muted}"><b style="color:${C.txt}">Get this every Friday.</b> The F1 card market in one email: sales, records and what's ending.</td>
      <td align="right" style="padding:14px 16px;white-space:nowrap">${button(`${SITE}/newsletter#subscribe`, 'Subscribe')}</td>
    </tr></table>
  </td></tr>`);

  // lead story
  const L = issue.lead;
  if (L) {
    const LL = issue.leadLast;
    const lastLine = LL ? `<div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:8px">The last copy sold for <b style="color:${C.txt}">${money(LL.price)}</b>${LL.grade && LL.grade !== 'Raw' ? ' (' + esc(LL.grade) + ')' : ''} in ${esc(fmtMonth(LL.date))} &nbsp;${pct(Math.round((L.price - LL.price) / LL.price * 100))}</div>` : '';
    const href = site('sale/' + L.id);
    parts.push(`
  <tr><td class="px" style="padding:22px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.panel2};border:1px solid ${C.line};border-top:3px solid ${esc(L.d.color || C.gold)};border-radius:14px">
      ${L.img ? `<tr><td align="center" style="padding:22px 22px 0"><a href="${esc(href)}" style="text-decoration:none"><img src="${esc(L.img)}" width="220" alt="${esc(L.d.name + ': ' + L.short)}" style="display:block;width:220px;max-width:100%;height:auto;border-radius:8px"></a></td></tr>` : ''}
      <tr><td style="padding:18px 22px 22px">
        <div style="font:700 11px/1 ${F.mono};letter-spacing:.18em;text-transform:uppercase;color:${C.gold}">Sale of the week</div>
        <div style="font:600 13px/1.3 ${F.body};color:${C.muted};margin-top:12px">${dot(L.d)} ${esc(L.d.name)}</div>
        <div style="font:700 19px/1.3 ${F.body};color:${C.txt};margin-top:4px">${esc(L.short)}</div>
        <div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:4px">${esc([L.grade, L.source, fmtDay(L.date)].filter(Boolean).join(' · '))}</div>
        <div style="font:700 34px/1.1 ${F.mono};color:${C.gold};margin-top:12px">${money(L.price)}</div>
        ${lastLine}
        <div style="margin-top:16px">${button(href, 'See the sale →')}</div>
      </td></tr>
    </table>
  </td></tr>`);
  }

  // your drivers (email only)
  if (!web) {
    const follow = (opts.follow || []).filter(id => issue.drivers.has(id)).slice(0, 3);
    if (follow.length) {
      const body = follow.map(id => {
        const d = issue.drivers.get(id);
        const sales = issue.week.filter(s => s.d.id === id), lot = issue.live.find(a => a.d.id === id);
        const best = sales[0];
        return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr><td style="padding:12px 0">
          <div style="font:700 15px/1.3 ${F.body};color:${C.txt}">${dot(d)} ${esc(d.name)} <span style="font-weight:400;color:${C.muted}">· ${sales.length ? sales.length + ' sale' + (sales.length === 1 ? '' : 's') + ' this week' : 'no sales logged this week'}</span></div>
          ${best ? `<div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:4px">Best: <a href="${esc(site('sale/' + best.id))}" style="color:${C.txt};text-decoration:none"><b>${money(best.price)}</b> · ${esc(best.short)}</a></div>` : ''}
          ${lot ? `<div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:2px">Live: <a href="${esc(site('lot/' + lot.id))}" style="color:${C.txt};text-decoration:none"><b>${money(lot.bid)}</b> · ${esc(lot.short)}</a> · ends ${esc(ends(lot.ends))}</div>` : ''}
          <div style="margin-top:6px"><a href="${esc(site(id))}" style="font:600 13px ${F.body};color:${C.gold};text-decoration:none">${esc(lastName(d.name))} board →</a></div>
        </td></tr></table>`;
      }).join('');
      parts.push(section('Your drivers', '', body));
    } else {
      parts.push(`
  <tr><td class="px" style="padding:22px 28px 0">
    <div style="border:1px dashed ${C.line};border-radius:12px;padding:14px 16px;font:400 13px/1.55 ${F.body};color:${C.muted}">
      <b style="color:${C.txt}">Make this email yours.</b> Follow your drivers and their sales and live lots show up here every week.
      <a href="${esc(site('drivers'))}" style="color:${C.gold};font-weight:600;text-decoration:none">Pick your drivers →</a>
    </div>
  </td></tr>`);
    }
  }

  // from the blog: this week's posts, each linking to /blog/<slug>
  if ((issue.blog || []).length) parts.push(section('From the blog', 'This week’s stories on the Index.',
    issue.blog.map(p => {
      const href = page('/blog/' + encodeURIComponent(p.slug));
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr>
      <td width="60" valign="top" style="padding:12px 12px 12px 0">${thumb(p.img, { color: C.gold, abbr: 'F1' }, href, 60)}</td>
      <td valign="top" style="padding:12px 0">
        <div style="font:500 10px/1.3 ${F.mono};letter-spacing:.12em;text-transform:uppercase;color:${C.muted}">${esc(BLOG_LABEL[p.kind] || 'Blog')} &middot; ${esc(fmtDay(String(p.at || '').slice(0, 10)))}</div>
        <a href="${esc(href)}" class="rt" style="display:block;font:600 15px/1.35 ${F.body};color:${C.txt};text-decoration:none;margin-top:5px">${esc(p.title)}</a>
        ${p.summary ? `<div style="font:400 13px/1.5 ${F.body};color:${C.muted};margin-top:4px">${esc(p.summary)}</div>` : ''}
      </td>
    </tr></table>`;
    }).join('') +
    `<div style="border-top:1px solid ${C.line};padding:14px 0 0"><a href="${esc(page('/blog'))}" style="font:600 13px ${F.body};color:${C.gold};text-decoration:none">All posts →</a></div>`));

  if (issue.records.length) parts.push(section('New records', 'Sales that beat everything on file for that driver.',
    issue.records.map(r => row({ href: site('sale/' + r.s.id), img: r.s.img, d: r.s.d, title: r.s.short,
      meta: `${esc([r.s.grade, r.s.source, fmtDay(r.s.date)].filter(Boolean).join(' · '))}<br>Previous best ${money(r.prev)} &nbsp;${pct(r.pct)}`,
      label: 'Sold', price: money(r.s.price), priceColor: C.gold })).join('')));

  if (issue.topSales.length) parts.push(section('Top sales this week', '',
    issue.topSales.map(s => row({ href: site('sale/' + s.id), img: s.img, d: s.d, title: s.short,
      meta: esc([s.grade, s.source, fmtDay(s.date)].filter(Boolean).join(' · ')),
      label: 'Sold', price: money(s.price), badge: isOne(s.card) ? badgeHtml('1/1', C.gold) : isAuto(s.card) ? badgeHtml('AUTO', C.ink) : '' })).join('') +
    `<div style="border-top:1px solid ${C.line};padding:14px 0 0"><a href="${esc(site('sales'))}" style="font:600 13px ${F.body};color:${C.gold};text-decoration:none">Every sale this week →</a></div>`));

  if (issue.ending.length) parts.push(section('Ending this weekend', 'The biggest live lots closing in the next few days.',
    issue.ending.map(a => row({ href: site('lot/' + a.id), img: a.img, d: a.d, title: a.short,
      meta: `${esc(a.source)} · ${a.bids != null ? a.bids + ' bid' + (a.bids === 1 ? '' : 's') + ' · ' : ''}ends ${esc(ends(a.ends))}`,
      label: 'Current bid', price: money(a.bid), priceColor: C.gold })).join('') +
    `<div style="border-top:1px solid ${C.line};padding:14px 0 0"><a href="${esc(site('auctions'))}" style="font:600 13px ${F.body};color:${C.gold};text-decoration:none">All ${issue.totals.live.toLocaleString('en-US')} live lots →</a></div>`));

  if (issue.justListed.length) parts.push(section('1/1s & autos just listed', 'New on eBay at $100 and up.',
    issue.justListed.map(it => row({ href: ebay(it.url, it.d.id), img: it.img, d: it.d, title: it.short,
      meta: `eBay · ${it.auction ? (it.bids || 0) + ' bids' : 'Buy It Now'}`, label: it.auction ? 'Current bid' : 'Price', price: money(it.price),
      badge: (it.kinds || []).includes('one') ? badgeHtml('1/1', C.gold) : badgeHtml('AUTO', C.ink) })).join('')));

  if (issue.supply.length) parts.push(section('Supply watch', 'eBay listings against a week ago.',
    issue.supply.map(x => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr>
      <td style="padding:11px 0;font:600 14px/1.3 ${F.body};color:${C.txt}">${dot(x.d)} ${esc(x.d.name)}</td>
      <td align="right" style="padding:11px 0;font:400 13px/1.3 ${F.mono};color:${C.muted};white-space:nowrap">${x.total.toLocaleString('en-US')} listed &nbsp;${pct(x.pct)}</td>
    </tr></table>`).join('')));

  if (issue.news.length) parts.push(section('What’s new on the Index', '',
    issue.news.map(n => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr><td style="padding:12px 0">
      <div style="font:700 15px/1.35 ${F.body};color:${C.txt}">${esc(n.title)}</div>
      <div style="font:400 13px/1.55 ${F.body};color:${C.muted};margin-top:4px">${esc(n.text)}</div>
      <div style="margin-top:6px"><a href="${esc(n.path ? page(n.path) : site(n.hash))}" style="font:600 13px ${F.body};color:${C.gold};text-decoration:none">${esc(n.label || 'Open')} →</a></div>
    </td></tr></table>`).join('')));

  // footer
  const viewUrl = `${SITE}/newsletter/${issue.weekKey}`;
  parts.push(`
  <tr><td class="px" style="padding:30px 28px 28px">
    <div style="border-top:1px solid ${C.line};padding-top:18px;font:400 12px/1.65 ${F.body};color:${C.muted}">
      ${web ? `<a href="${esc(SITE + '/newsletter')}" style="color:${C.gold};text-decoration:none">Past issues</a> · ` : `<a href="${esc(viewUrl)}" style="color:${C.gold};text-decoration:none">View in browser</a> · `}<a href="${esc(site(''))}" style="color:${C.gold};text-decoration:none">f1cardindex.com</a><br>
      ${web ? '' : 'You’re getting this because you subscribed at f1cardindex.com. '}Prices are recorded sales, not investment advice. eBay links are affiliate links; we may earn a commission.
      ${opts.unsubUrl ? `<br><a href="${esc(opts.unsubUrl)}" style="color:${C.muted};text-decoration:underline">Unsubscribe</a>` : ''}
    </div>
  </td></tr>`);

  const pre = preheaderFor(issue);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>${esc(subjectFor(issue))}</title>
<link href="https://fonts.googleapis.com/css2?family=Saira+Condensed:wght@700;800&amp;family=Sora:wght@400;600;700&amp;family=JetBrains+Mono:wght@500;700&amp;display=swap" rel="stylesheet">
<style>:root{color-scheme:dark}body{margin:0;padding:0;background:${C.bg}}a{color:${C.gold}}@media (max-width:620px){.wrap{border-radius:0!important;border-left:0!important;border-right:0!important}.px{padding-left:16px!important;padding-right:16px!important}.pc{width:78px!important}.pc div+div{font-size:15px!important}.rt{font-size:14px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${esc(pre)}${'&nbsp;&zwnj;'.repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${C.panel};border:1px solid ${C.line};border-radius:16px">
${parts.join('\n')}
</table>
</td></tr></table>
</body></html>`;
}

// ---------- list hygiene ---------------------------------------------------------------------
// Resend's recent sends: an address that bounced or is suppressed is paused (bounced_at); one that
// marked the email as spam is unsubscribed. Only this site's sends count (the account is shared).
async function pruneBounces(resendKey) {
  const r = await fetch('https://api.resend.com/emails?limit=100', { headers: { Authorization: 'Bearer ' + resendKey } });
  if (!r.ok) return { checked: false };
  const j = await r.json().catch(() => ({}));
  const bad = new Map();
  for (const e of j.data || []) {
    if (!/f1cardindex\.com/i.test(String(e.from || ''))) continue;
    const ev = String(e.last_event || '').toLowerCase();
    if (!['bounced', 'complained', 'suppressed'].includes(ev)) continue;
    for (const to of [].concat(e.to || [])) bad.set(String(to).trim().toLowerCase(), ev);
  }
  let paused = 0;
  for (const [email, ev] of bad) {
    const col = ev === 'complained' ? 'unsubscribed_at' : 'bounced_at';
    const rows = await sb(`subscribers?email=eq.${encodeURIComponent(email)}&unsubscribed_at=is.null&${col}=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ [col]: new Date().toISOString() }) }).catch(() => []);
    paused += Array.isArray(rows) ? rows.length : 0;
  }
  return { checked: true, flagged: bad.size, paused };
}

async function saveIssue(issue) {
  await sb('newsletter_issues?on_conflict=week_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ week_key: issue.weekKey, sent_at: new Date().toISOString(), subject: subjectFor(issue),
      preheader: preheaderFor(issue), html: renderIssue(issue, { web: true }) }) });
}

module.exports = { buildIssue, renderIssue, subjectFor, preheaderFor, pruneBounces, saveIssue, weekKey, sb, SITE, esc, isOtherSite,
  // shared with the blog (api/_blog.js)
  siteData, hash36, fixNames, cleanTitle, shortCard, gradeOf, normSource, compKey, isOne, isAuto, money, fmtDay };
