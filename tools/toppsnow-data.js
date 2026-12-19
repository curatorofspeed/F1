/* =============================================================================
   tools/toppsnow-data.js — reads and writes tools/data/toppsnow.js (the F1 Topps NOW card list)
   for the two refresh tools, without touching the file's header:

     tools/toppsnow-spot.js   weekly, GitHub: new cards spotted in eBay presale listings
     tools/toppsnow-topps.js  monthly, with Drew: print runs and details from Topps' own pages

   Rows stay one per line, newest season first, then by card number (pre-season P cards last).
   A row's 12th field says where it came from: absent for Topps' archive and the published
   checklists, "ebay" for a card spotted in eBay presales that still needs Topps' details.
   ============================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'data', 'toppsnow.js');
const F = { y: 0, n: 1, who: 2, team: 3, moment: 4, pr: 5, out: 6, closes: 7, flags: 8, par: 9, handle: 10, src: 11 };
const START = '  cards: [\n', END = '\n  ]\n};';

/* card numbers: 1, 2 … then the pre-season P cards (as on the page) */
const cmpNum = (a, b) => {
  const pa = /^P/.test(a), pb = /^P/.test(b);
  return pa !== pb ? (pa ? 1 : -1) : parseInt(String(a).replace(/^P/, ''), 10) - parseInt(String(b).replace(/^P/, ''), 10);
};

function load() {
  const text = fs.readFileSync(FILE, 'utf8');
  if (!text.includes(START) || !text.endsWith(END + '\n') && !text.endsWith(END)) throw new Error('toppsnow.js: unexpected layout');
  delete require.cache[require.resolve(FILE)];
  const data = require(FILE);
  return { text, data, rows: data.cards.map(r => r.slice()) };
}

const line = r => {
  const out = r.slice(0, 11).map(v => (v === undefined ? '' : v));
  while (out.length < 11) out.push('');
  if (r[F.src]) out.push(r[F.src]);
  return '  [' + out.map(v => JSON.stringify(v)).join(', ') + ']';
};

/* where a new card goes: before the first row of an older season or a later number */
function insert(rows, r) {
  let i = rows.findIndex(x => x[F.y] < r[F.y] || (x[F.y] === r[F.y] && cmpNum(x[F.n], r[F.n]) > 0));
  if (i < 0) i = rows.length;
  rows.splice(i, 0, r);
  return rows;
}

const find = (rows, y, n) => rows.find(r => r[F.y] === y && String(r[F.n]) === String(n));

function render(text, rows, updated) {
  const a = text.indexOf(START) + START.length, b = text.lastIndexOf(END);
  let out = text.slice(0, a) + rows.map(line).join(',\n') + text.slice(b);
  if (updated) out = out.replace(/\n  updated: '\d{4}-\d{2}-\d{2}',\n/, `\n  updated: '${updated}',\n`);
  return out;
}

function save(text, rows, updated) {
  const out = render(text, rows, updated);
  if (out !== text) fs.writeFileSync(FILE, out);
  return out !== text;
}

module.exports = { FILE, F, cmpNum, load, insert, find, render, save };
