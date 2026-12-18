// =============================================================================
//  api/_pop-subscribe.js (served at /api/pop-subscribe)  —  sign up for Pop Card Index's newsletter, The Weekly Index
// -----------------------------------------------------------------------------
//  POST /api/pop-subscribe  { email, hp }      (from popcardindex.com, cross-origin)
//    → 200 { ok: true } | 400 { error } | 403 | 429 | 502 { error }
//
//  Records the address in the shared subscribers table, tagged source 'pop' (F1's Friday email leaves
//  those out), then adds it to Pop's list in Resend (api/_pop.js), which sends the issue and handles
//  unsubscribes and bounces. Signing up again lifts an earlier unsubscribe. If Resend can't be reached,
//  the signup still counts: the daily job (api/_pop-daily.js) adds it to the list later.
//  Guards: popcardindex.com origins only, a honeypot field, the address's shape, and 5 signups an
//  hour per IP address on each server instance.
// =============================================================================

const P = require('./_pop');

const ORIGINS = new Set(['https://www.popcardindex.com', 'https://popcardindex.com', 'http://localhost:8143']);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/;
const recent = new Map();

module.exports = async (req, res) => {
  const origin = String((req.headers && req.headers.origin) || '');
  if (ORIGINS.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  if (!ORIGINS.has(origin)) { res.status(403).json({ error: 'not allowed' }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  if (body.hp) { res.status(200).json({ ok: true }); return; }              // a bot filled the hidden field
  const email = String(body.email || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) { res.status(400).json({ error: 'invalid email' }); return; }

  const ip = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim() || 'unknown';
  const now = Date.now(), mine = (recent.get(ip) || []).filter(t => now - t < 36e5);
  if (mine.length >= 5) { res.status(429).json({ error: 'too many signups, try again later' }); return; }
  mine.push(now); recent.set(ip, mine);

  const missing = P.missingEnv();
  if (missing.length) { res.status(503).json({ error: 'not configured', missing }); return; }
  // our own record first (an address already in the table keeps its row), then the Resend list
  const saved = await P.sb('rpc/subscribe', { method: 'POST', body: JSON.stringify({ subscriber_email: email, signup_source: 'pop' }) })
    .then(() => true, () => false);
  const listed = await P.addToPopList(email, { resubscribe: true }).then(() => true, () => false);
  if (saved || listed) res.status(200).json({ ok: true, queued: !listed });
  else res.status(502).json({ error: 'could not save the signup' });
};
