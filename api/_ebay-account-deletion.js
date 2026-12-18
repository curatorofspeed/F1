// =============================================================================
//  api/_ebay-account-deletion.js (served at /api/ebay-account-deletion)  —  eBay Marketplace Account Deletion endpoint
// -----------------------------------------------------------------------------
//  eBay requires every API app that stores eBay data to subscribe to account
//  deletion/closure notifications (opting out is only for apps that store none).
//  The radar stores eBay *listing* data (title, price, photo, link, end time) but
//  no eBay user data: no usernames, user IDs, or buyer/seller details. There is
//  never anything of a user's to delete, so notifications are acknowledged and
//  dropped.
//
//  GET  ?challenge_code=…  → {"challengeResponse": sha256(code + token + endpoint)}
//                            eBay's ownership check when the endpoint is saved
//                            in the developer portal.
//  POST (notification)      → 204 straight away. The payload is never logged or
//                            stored (it carries the user's identifiers).
//
//  Required env: EBAY_VERIFICATION_TOKEN — 32–80 characters (A–Z a–z 0–9 _ -),
//  the same value entered in the eBay developer portal. ENDPOINT below must match
//  the URL saved in the portal exactly (the bare domain redirects, so it's www).
// =============================================================================

const crypto = require('crypto');

const ENDPOINT = 'https://www.f1cardindex.com/api/ebay-account-deletion';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    // `openssl rand -hex 32 | pbcopy` copies a trailing newline, and a pasted value keeps it
    const raw = process.env.EBAY_VERIFICATION_TOKEN;
    const token = (raw || '').trim();
    const code = req.query && req.query.challenge_code ? String(req.query.challenge_code) : '';
    if (!raw) {
      res.status(503).json({ error: 'verification token not configured' });
      return;
    }
    if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) {
      // which kinds of characters are wrong, never the value itself
      const bad = [...new Set(token.replace(/[A-Za-z0-9_-]/g, ''))];
      const kinds = [];
      if (bad.some(c => /\s/.test(c))) kinds.push('spaces or line breaks');
      if (bad.some(c => '"\'`'.includes(c))) kinds.push('quotes');
      if (bad.some(c => '+/='.includes(c))) kinds.push('+ / = (base64)');
      if (bad.some(c => !/\s/.test(c) && !'"\'`+/='.includes(c))) kinds.push('other symbols');
      res.status(503).json({ error: 'verification token must be 32-80 characters of A-Z a-z 0-9 _ -', length: token.length, contains: kinds });
      return;
    }
    if (!code) {
      res.status(400).json({ error: 'missing challenge_code' });
      return;
    }
    const challengeResponse = crypto.createHash('sha256')
      .update(code).update(token).update(ENDPOINT)
      .digest('hex');
    res.setHeader('Content-Type', 'application/json');
    res.status(200).send(JSON.stringify({ challengeResponse }));   // a JSON library, no BOM
    return;
  }

  if (req.method === 'POST') {
    res.status(204).end();
    return;
  }

  res.setHeader('Allow', 'GET, POST');
  res.status(405).end();
};
