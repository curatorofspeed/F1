/* Card photos for drivers who have no sale with a photo on the Index yet.

   The /#drivers grid (and the driver cards elsewhere on the homepage) show each driver's
   most valuable sale that has a photo; a driver with none showed their initials. These
   fill the gap: a listing photo of one of the driver's own cards (picked by eye — clean,
   the right driver, no seller watermark), found on eBay's image CDN the same way the
   eBay sales' photos were — saved to /images/<id>-photo.jpg (metadata stripped) so they
   don't depend on eBay keeping the listing photo; `from` is where each copy came from.
   If one ever stops loading, the card falls back to the initials.

   tools/build_v2_data.js copies these into index-data.js as drivers[].photo.
   A driver's own sale photo always wins, so an entry can stay after their first sale is
   approved — drop it then to keep this list short. Found Dec 17 2026. */
module.exports = {
  herta:        { img: '/images/herta-photo.jpg', from: 'https://i.ebayimg.com/images/g/z3kAAeSwb1BrHsvw/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Green /99 #CAC-CH' },
  varrone:      { img: '/images/varrone-photo.jpg', from: 'https://i.ebayimg.com/images/g/lUwAAeSw8vRq6Pr2/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Checker Flag /10' },
  depalo:       { img: '/images/depalo-photo.jpg', from: 'https://i.ebayimg.com/images/g/bHkAAeSwWLBrHhxn/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Green /99 #CAC-MD' },
  slater:       { img: '/images/slater-photo.jpg', from: 'https://i.ebayimg.com/images/g/0foAAeSw3bZrG3kC/s-l500.jpg', card: '2026 Topps Chrome F1 #48 Black Refractor /10' },
  colnaghi:     { img: '/images/colnaghi-photo.jpg', from: 'https://i.ebayimg.com/images/g/Xe4AAeSw-YlrHf8f/s-l500.jpg', card: '2026 Topps Chrome Sapphire F1 Gold /50' },
  gladysz:      { img: '/images/gladysz-photo.jpg', from: 'https://i.ebayimg.com/images/g/3aMAAeSwdaZrHeZ2/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Green /99 #CAC-MG' },
  kanatole:     { img: '/images/kanatole-photo.jpg', from: 'https://i.ebayimg.com/images/g/e3UAAeSwt0hq9OXq/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Green /99 #CAC-KL' },
  kato:         { img: '/images/kato-photo.jpg', from: 'https://i.ebayimg.com/images/g/ylQAAeSwnfBrFzvS/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Green /99' },
  deligny:      { img: '/images/deligny-photo.jpg', from: 'https://i.ebayimg.com/images/g/ivYAAeSw9HxrIKbj/s-l500.jpg', card: '2026 Topps Chrome F1 #56 LogoFractor Black /10' },
  yevandavid:   { img: '/images/yevandavid-photo.jpg', from: 'https://i.ebayimg.com/images/g/P9MAAeSwFBZrHf5W/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Gold /50' },
  bhirombhakdi: { img: '/images/bhirombhakdi-photo.jpg', from: 'https://i.ebayimg.com/images/g/hkUAAeSw-E1rIKZd/s-l500.jpg', card: '2026 Topps Chrome F1 #69 Molten Mercury /15' },
  benavides:    { img: '/images/benavides-photo.jpg', from: 'https://i.ebayimg.com/images/g/BX8AAOSwyo1neFBa/s-l500.jpg', card: '2023 Topps Chrome F1 Autograph Orange #CAC-BB · PSA 10' },
  scheckter:    { img: '/images/scheckter-photo.jpg', from: 'https://i.ebayimg.com/images/g/XuMAAeSwuA1rHt6Y/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Blue /150' },
  fbarrichello: { img: '/images/fbarrichello-photo.jpg', from: 'https://i.ebayimg.com/images/g/pHgAAeSw57BrGreX/s-l500.jpg', card: '2026 Topps Chrome Sapphire F1 Autograph Orange /25' },
  fittipaldijr: { img: '/images/fittipaldijr-photo.jpg', from: 'https://i.ebayimg.com/images/g/PuAAAeSwGM1rBarE/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Blue /150 #CAC-EF' },
  yamakoshi:    { img: '/images/yamakoshi-photo.jpg', from: 'https://i.ebayimg.com/images/g/1eEAAeSwakhq68Aw/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Orange Checker Flag /25 #CAC-HY' },
  mclaughlin:   { img: '/images/mclaughlin-photo.jpg', from: 'https://i.ebayimg.com/images/g/QVgAAeSwZ5Rq9n-s/s-l500.jpg', card: '2026 Topps Chrome F1 Autograph Orange /25' },
  nakamura:     { img: '/images/nakamura-photo.jpg', from: 'https://i.ebayimg.com/images/g/nyAAAeSwAhZrD3s7/s-l500.jpg', card: '2026 Topps Chrome F1 #65 Gold Wave /50' }
};
