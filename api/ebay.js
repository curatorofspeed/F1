// =============================================================================
//  api/ebay.js  —  every F1 eBay endpoint, in one function
// -----------------------------------------------------------------------------
//  Vercel's free (Hobby) plan deploys at most 12 functions, so the six eBay endpoints share this
//  one. vercel.json rewrites keep their own addresses (eBay's account-deletion notifications and
//  every page keep calling the same URLs):
//    /api/ebay-account-deletion → part=account-deletion  api/_ebay-account-deletion.js
//    /api/ebay-bin              → part=bin               api/_ebay-bin.js
//    /api/ebay-card             → part=card              api/_ebay-card.js
//    /api/ebay-live             → part=live              api/_ebay-live.js
//    /api/ebay-new              → part=new               api/_ebay-new.js
//    /api/ebay-set              → part=set               api/_ebay-set.js
// =============================================================================

const parts = {
  'account-deletion': require('./_ebay-account-deletion'),
  bin: require('./_ebay-bin'),
  card: require('./_ebay-card'),
  live: require('./_ebay-live'),
  new: require('./_ebay-new'),
  set: require('./_ebay-set'),
};

module.exports = async (req, res) => {
  const part = parts[String((req.query || {}).part || '')];
  if (!part) { res.setHeader('Cache-Control', 'no-store'); res.status(404).json({ error: 'unknown endpoint' }); return; }
  return part(req, res);
};
