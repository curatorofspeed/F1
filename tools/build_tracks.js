#!/usr/bin/env node
/* =============================================================================
   tools/build_tracks.js — circuit outlines ("track ribbons") for the homepage calendar.

     node tools/build_tracks.js <f1-circuits.geojson> <LICENSE.md>

   Input: f1-circuits.geojson and LICENSE.md from github.com/bacinger/f1-circuits
   (MIT, © Tomislav Bacinger; unofficial, not endorsed by Formula 1). Each circuit is a
   closed LineString of [lon, lat]. The data doesn't say where a line starts or which way
   it runs, so the outlines carry no start/finish or direction marks.

   Output: tools/data/tracks.js — every circuit below drawn north-up, fitted into a
   100×64 box, simplified and written as an SVG path. tools/build_v2_data.js copies the
   ones the calendars use into index-data.js, keyed by the circuit name in RACES /
   seasons.js. A new venue on the calendar: add its circuit name → dataset id here,
   re-run this, then node tools/build_v2_data.js.
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

/* circuit name as our calendars write it → f1-circuits id */
const BY_CIRCUIT = {
  'Bahrain International Circuit': 'bh-2002',
  'Jeddah Corniche Circuit': 'sa-2021',
  'Albert Park': 'au-1953',
  'Suzuka Circuit': 'jp-1962',
  'Shanghai International': 'cn-2004',
  'Miami International Autodrome': 'us-2022',
  'Circuit Gilles Villeneuve': 'ca-1978',
  'Circuit de Monaco': 'mc-1929',
  'Algarve International Circuit': 'pt-2008',
  'Silverstone Circuit': 'gb-1948',
  'Red Bull Ring': 'at-1969',
  'Circuit de Spa-Francorchamps': 'be-1925',
  'Hungaroring': 'hu-1986',
  'Monza Circuit': 'it-1922',
  'Madring': 'es-2026',
  'Ifema Madrid Circuit': 'es-2026',
  'Baku City Circuit': 'az-2016',
  'Istanbul Park': 'tr-2005',
  'Marina Bay Street Circuit': 'sg-2008',
  'Circuit of the Americas': 'us-2012',
  'Autódromo Hermanos Rodríguez': 'mx-1962',
  'Autódromo José Carlos Pace': 'br-1940',
  'Las Vegas Strip Circuit': 'us-2023',
  'Lusail International Circuit': 'qa-2004',
  'Yas Marina Circuit': 'ae-2009',
  'Circuit de Barcelona-Catalunya': 'es-1991',
  'Circuit Zandvoort': 'nl-1948'
};
const W = 100, H = 64, PAD = 5;   /* box, and room inside it for the stroke */
const TOL = 0.3;                  /* simplification tolerance, in box units (100 = box width) */

const [src, lic] = process.argv.slice(2);
if (!src || !lic) { console.error('usage: node tools/build_tracks.js <f1-circuits.geojson> <LICENSE.md>'); process.exit(1); }
const geo = JSON.parse(fs.readFileSync(src, 'utf8'));
const license = fs.readFileSync(lic, 'utf8').trim();
if (!/^Copyright \(c\) [\d-]+ Tomislav Bacinger/.test(license) || !/Permission is hereby granted, free of charge/.test(license)) throw new Error('LICENSE.md is not the expected MIT notice');
const byId = Object.fromEntries(geo.features.map(f => [f.properties.id, f]));

/* Douglas–Peucker on an open polyline */
function dp(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > far) { far = d; at = i; }
  }
  if (far <= tol) return [a, b];
  return dp(pts.slice(0, at + 1), tol).slice(0, -1).concat(dp(pts.slice(at), tol));
}
/* a closed ring: split at the point farthest from the start so neither half is degenerate */
function simplifyRing(ring, tol) {
  const p0 = ring[0];
  let k = 1, far = 0;
  ring.forEach((p, i) => { const d = Math.hypot(p[0] - p0[0], p[1] - p0[1]); if (d > far) { far = d; k = i; } });
  return dp(ring.slice(0, k + 1), tol).slice(0, -1).concat(dp(ring.slice(k), tol));
}
const num = v => { const s = (Math.round(v * 10) / 10).toString(); return s.replace(/^(-?)0\./, '$1.'); };
function pathOf(coords) {
  const lat0 = coords.reduce((a, c) => a + c[1], 0) / coords.length * Math.PI / 180;
  const xy = coords.map(([lon, lat]) => [lon * Math.cos(lat0), -lat]);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0));
  const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
  let ring = xy.map(([x, y]) => [ox + (x - x0) * s, oy + (y - y0) * s]);
  if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 1e-6) ring.push(ring[0]);
  const pts = simplifyRing(ring, TOL).map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);   /* tenths */
  /* relative moves from the rounded points, so rounding never drifts */
  let d = 'M' + num(pts[0][0] / 10) + ' ' + num(pts[0][1] / 10) + 'l';
  const parts = [];
  for (let i = 1; i < pts.length - 1; i++) parts.push(num((pts[i][0] - pts[i - 1][0]) / 10), num((pts[i][1] - pts[i - 1][1]) / 10));
  d += parts.join(' ').replace(/ -/g, '-') + 'z';
  return { d, n: pts.length - 1 };
}

const outlines = {};
let bytes = 0;
for (const id of [...new Set(Object.values(BY_CIRCUIT))].sort()) {
  const f = byId[id];
  if (!f || !f.geometry || f.geometry.type !== 'LineString') throw new Error('f1-circuits: no LineString for ' + id);
  const { d, n } = pathOf(f.geometry.coordinates);
  outlines[id] = { name: f.properties.Name, d };
  bytes += d.length;
  console.log(id.padEnd(8), String(f.geometry.coordinates.length).padStart(4), '→', String(n).padStart(3), 'points,', String(d.length).padStart(4), 'chars ', f.properties.Name);
}
const target = path.join(__dirname, 'data', 'tracks.js');
fs.writeFileSync(target,
`/* GENERATED by tools/build_tracks.js — do not edit by hand.
   Circuit outlines for the homepage calendar, drawn from f1-circuits
   (https://github.com/bacinger/f1-circuits; unofficial, not endorsed by Formula 1):
   north-up, fitted into a ${W}×${H} box, simplified. Licence of the source data:

${license.split('\n').map(l => ('   ' + l).replace(/\s+$/, '')).join('\n')}
*/
module.exports = ${JSON.stringify({ source: 'https://github.com/bacinger/f1-circuits', box: [W, H], byCircuit: BY_CIRCUIT, outlines }, null, 1)};
`);
console.log(`\n${Object.keys(outlines).length} outlines, ${bytes} chars of path data → ${path.relative(path.join(__dirname, '..'), target)}`);
