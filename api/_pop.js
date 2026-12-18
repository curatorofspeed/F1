// =============================================================================
//  api/_pop.js  —  shared helpers for Pop Card Index's newsletter and sales jobs (not a route)
// -----------------------------------------------------------------------------
//  Pop Card Index (popcardindex.com) has no keys of its own: its newsletter list lives in this
//  account's Resend (segment POP_SEGMENT) and its sales in the shared Supabase project, both reached
//  with keys this project already holds. Used by api/pop-subscribe.js and api/pop-daily.js.
// =============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Contacts and broadcasts need a full-access Resend key; F1's own RESEND_API_KEY may be send-only, so a
// separate RESEND_FULL_API_KEY wins when it's set
const RESEND_KEY   = process.env.RESEND_FULL_API_KEY || process.env.RESEND_API_KEY;

const POP_SITE    = 'https://www.popcardindex.com';
const POP_SEGMENT = 'a317bf48-d3b1-4739-9914-65e298fc90d9';   // Resend: "Pop Card Index · The Weekly Index"
const POP_FROM    = 'Pop Card Index <weekly@popcardindex.com>';
const POP_DOMAIN  = '1e7ac5c5-d568-42c9-8af2-0f96a842b05e';   // Resend: popcardindex.com

const sleep = ms => new Promise(r => setTimeout(r, ms));

function missingEnv() {
  return [['SUPABASE_URL', SUPABASE_URL], ['SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY], ['RESEND_API_KEY', RESEND_KEY]].filter(x => !x[1]).map(x => x[0]);
}

// Resend allows a couple of requests a second: space calls out and retry once on 429
async function resend(path, opts = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch('https://api.resend.com' + path, { ...opts, signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const text = await r.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
    if (r.status === 429 && attempt === 0) { await sleep(1200); continue; }
    await sleep(550);
    return { ok: r.ok, status: r.status, body };
  }
}

// Put an address on Pop's list. A new contact is created in the segment; an existing one is added to it.
// resubscribe: the person just signed up again on the site, so an earlier unsubscribe is lifted. The
// daily catch-up passes false: it never undoes an unsubscribe.
async function addToPopList(email, { resubscribe }) {
  const e = encodeURIComponent(email);
  const c = await resend('/contacts', { method: 'POST', body: JSON.stringify({ email, unsubscribed: false, segments: [{ id: POP_SEGMENT }] }) });
  const s = await resend(`/contacts/${e}/segments/${POP_SEGMENT}`, { method: 'POST' });
  if (!c.ok && !s.ok) throw new Error(`Resend contact ${c.status}, segment ${s.status}`);
  if (resubscribe && !c.ok) await resend(`/contacts/${e}`, { method: 'PATCH', body: JSON.stringify({ unsubscribed: false }) });
  return { created: c.ok };
}

async function sb(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts, signal: AbortSignal.timeout(20000),
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${path.split('?')[0]} → ${r.status} ${(await r.text()).slice(0, 160)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

module.exports = { POP_SITE, POP_SEGMENT, POP_FROM, POP_DOMAIN, sleep, missingEnv, resend, addToPopList, sb };
