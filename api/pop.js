// =============================================================================
//  api/pop.js  —  every Pop Card Index endpoint, in one function
// -----------------------------------------------------------------------------
//  Vercel's Hobby plan deploys at most 12 functions, so Pop's three share this one. vercel.json
//  rewrites keep their own addresses:
//    /api/ebay-pop?key=...   → part=ebay       api/_pop-ebay.js       live eBay auctions + just listed for Pop
//    /api/pop-subscribe      → part=subscribe  api/_pop-subscribe.js  newsletter signup (Resend list)
//    /api/pop-daily?...      → part=daily      api/_pop-daily.js      Goldin results, signups, Friday issue
//    /api/ebay-pro?key=...   → part=ebay-pro   api/_pro-ebay.js       live eBay auctions for Pro Card Index (procardindex.com)
//    /api/ebay-holo?key=...  → part=ebay-holo  api/_holo-ebay.js      live eBay auctions for Holo Card Index (holocardindex.com)
// =============================================================================

const parts = {
  ebay: require('./_pop-ebay'),
  subscribe: require('./_pop-subscribe'),
  daily: require('./_pop-daily'),
  'ebay-pro': require('./_pro-ebay'),
  'ebay-holo': require('./_holo-ebay'),
};

module.exports = async (req, res) => {
  const part = parts[String((req.query || {}).part || '')];
  if (!part) { res.setHeader('Cache-Control', 'no-store'); res.status(404).json({ error: 'unknown endpoint' }); return; }
  return part(req, res);
};
