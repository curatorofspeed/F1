/* ============================================================================
   2026 Topps Chrome Formula 1 + 2026 Topps Chrome Sapphire F1 — card-level data.
   One source for the driver checklist pages (tools/generate_checklist_pages.js)
   and the counts quoted on the /sets pages.

   Compiled 2026-12-15 from the published checklists (checklistcenter.com and
   checklistinsider.com agree card-for-card; Sapphire from checklistinsider +
   diamondcardsonline). Hobby release Oct 15 2026; Sapphire Nov 12 2026.
   Known source disagreements are noted inline — verify against the Topps odds
   sheet before treating an odds figure as final.
   ========================================================================== */
'use strict';

/* Teams are not printed per driver on the checklist; they come from the F1 Duo
   cards (#168-178), which run in the same order as the Team Logo cards (#179-189). */
const TEAMS = [
  ['McLaren', 'Lando Norris', 'Oscar Piastri'],
  ['Mercedes', 'George Russell', 'Kimi Antonelli'],
  ['Red Bull', 'Max Verstappen', 'Isack Hadjar'],
  ['Ferrari', 'Charles Leclerc', 'Lewis Hamilton'],
  ['Williams', 'Alex Albon', 'Carlos Sainz'],
  ['Racing Bulls', 'Liam Lawson', 'Arvid Lindblad'],
  ['Aston Martin', 'Fernando Alonso', 'Lance Stroll'],
  ['Haas', 'Oliver Bearman', 'Esteban Ocon'],
  ['Audi', 'Nico Hulkenberg', 'Gabriel Bortoleto'],
  ['Alpine', 'Pierre Gasly', 'Franco Colapinto'],
  ['Cadillac', 'Sergio Perez', 'Valtteri Bottas'],
];
const TEAM_OF = {};
TEAMS.forEach(([t, a, b]) => { TEAM_OF[a] = t; TEAM_OF[b] = t; });

/* ---- base set: [no, name, flag]  flag: 'RC' | '1st' (Topps' "1st Topps" mark) ---- */
const SUBSETS = [
  [1, 22, 'F1 Drivers'], [23, 44, 'F2 Drivers'], [45, 71, 'F3 Drivers'], [72, 88, 'F1 Academy Drivers'],
  [89, 110, 'F1 Cars'], [111, 134, 'Grand Prix Winners'], [135, 149, 'Grand Prix Driver of the Day'],
  [150, 152, 'F1 Award Winners'], [153, 167, 'F1 Legends'], [168, 178, 'F1 Duo'],
  [179, 189, 'F1 Team Logo Boxes'], [190, 200, 'F1 Team Principals'],
];
const GRID = ['Lando Norris', 'Oscar Piastri', 'George Russell', 'Kimi Antonelli', 'Max Verstappen', 'Isack Hadjar',
  'Charles Leclerc', 'Lewis Hamilton', 'Alex Albon', 'Carlos Sainz', 'Liam Lawson', 'Arvid Lindblad', 'Fernando Alonso',
  'Lance Stroll', 'Oliver Bearman', 'Esteban Ocon', 'Nico Hulkenberg', 'Gabriel Bortoleto', 'Pierre Gasly',
  'Franco Colapinto', 'Sergio Perez', 'Valtteri Bottas'];
const F2 = ['Rafael Câmara', 'Joshua Dürksen', 'Noel León', 'Nikola Tsolov', 'Oliver Goethe', 'Gabriele Minì',
  'Colton Herta|1st', 'Ritomo Miyata', 'Mari Boya', 'Sebastián Montoya', 'Dino Beganovic', 'Roman Bilinski',
  'Tasanapol Inthraphuvasak', 'Kush Maini', 'Martinius Stenshorne', 'Alexander Dunne', 'Emerson Fittipaldi|1st',
  'Cian Shields', 'Laurens van Hoepen', 'John Bennett', 'Nico Varrone|1st', 'Rafael Villagómez'];
const F3 = ['Théophile Naël', 'Ugo Ugochukwu', 'Matteo de Palo|1st', 'Freddie Slater|1st', 'Noah Strømsted',
  'Mattia Colnaghi|1st', 'Alessandro Giusti', 'Tuukka Taponen', 'Maciej Gładysz|1st', 'Kanato Le|1st', 'Taito Kato|1st',
  'Enzo Deligny|1st', 'Bruno del Pino', 'Hiyu Yamakoshi|1st', 'Brando Badoer', 'Pedro Clerot|1st', 'Christian Ho',
  'Louis Sharp', 'James Wharton', 'Fionn McLaughlin|1st', 'Jin Nakamura|1st', 'Fernando Barrichello|1st',
  'Brad Benavides', 'Yevan David|1st', 'Nandhavud Bhirombhakdi|1st', 'Nicola Lacorte', 'Gerrard Xie'];
const ACADEMY = ['Mathilda Paatz', 'Payton Westcott', 'Natalia Granada', 'Megan Bruce', 'Rafaela Ferreira',
  'Alisha Palmowski', 'Nina Gademan', 'Alba Larsen', 'Esmee Kosterman', 'Ella Lloyd', 'Ella Stevens',
  'Emma Felbermayr', 'Lisa Billard', 'Jade Jacquet', 'Kaylee Countryman', 'Rachel Robertson', 'Ava Dobson']
  .map(n => n + '|1st');
const GP_WINNERS = ['Lando Norris', 'Oscar Piastri', 'Max Verstappen', 'Oscar Piastri', 'Oscar Piastri', 'Oscar Piastri',
  'Max Verstappen', 'Lando Norris', 'Oscar Piastri', 'George Russell', 'Lando Norris', 'Lando Norris', 'Oscar Piastri',
  'Lando Norris', 'Oscar Piastri', 'Max Verstappen', 'Max Verstappen', 'George Russell', 'Max Verstappen',
  'Lando Norris', 'Lando Norris', 'Max Verstappen', 'Max Verstappen', 'Max Verstappen'];
const DOTD = ['Lando Norris', 'Oscar Piastri', 'Max Verstappen', 'Charles Leclerc', 'Kimi Antonelli', 'Nico Hulkenberg',
  'Lewis Hamilton', 'Gabriel Bortoleto', 'Isack Hadjar', 'Max Verstappen', 'Carlos Sainz', 'Fernando Alonso',
  'Oliver Bearman', 'Max Verstappen', 'Max Verstappen'];
const AWARDS = ['Scuderia Ferrari HP', 'Lando Norris', 'Lando Norris'];
const LEGENDS = ['Juan Manuel Fangio', 'Jack Brabham', 'Michael Schumacher', 'Mika Häkkinen', 'Alain Prost',
  'Mario Andretti', 'Jackie Stewart', 'Emerson Fittipaldi', 'Ayrton Senna', 'Damon Hill', 'Nigel Mansell',
  'Kimi Räikkönen', 'Jody Scheckter', 'James Hunt', 'Graham Hill'];
const LOGOS = ['McLaren Mastercard Formula 1 Team', 'Mercedes-AMG PETRONAS Formula One Team', 'Oracle Red Bull Racing',
  'Scuderia Ferrari HP', 'Atlassian Williams F1 Team', 'VISA Cash App Racing Bulls Formula One Team',
  'Aston Martin Aramco Formula One Team', 'TGR Haas F1 Team', 'Audi Revolut F1 Team', 'BWT Alpine Formula One Team',
  'Cadillac Formula 1 Team'];
const PRINCIPALS = ['Andrea Stella', 'Toto Wolff', 'Laurent Mekies', 'Frédéric Vasseur', 'James Vowles', 'Alan Permane',
  'Adrian Newey', 'Ayao Komatsu', 'Mattia Binotto', 'Steve Nielsen', 'Graeme Lowdon'];

const BASE = [];
const push = list => list.forEach(s => { const [name, flag] = s.split('|'); BASE.push([BASE.length + 1, name, flag || '']); });
push(GRID); push(F2); push(F3); push(ACADEMY);
push(GRID.map(n => n === 'Arvid Lindblad' ? n + '|RC' : n));          // F1 Cars
BASE[11][2] = 'RC';                                                   // #12 Lindblad, F1 Drivers
push(GP_WINNERS); push(DOTD); push(AWARDS); push(LEGENDS);
push(TEAMS.map(t => t[1] + ' & ' + t[2])); push(LOGOS); push(PRINCIPALS);
if (BASE.length !== 200) throw new Error('2026 Chrome base should be 200 cards, got ' + BASE.length);

const subsetOf = no => SUBSETS.find(([a, b]) => no >= a && no <= b)[2];

/* ---- inserts: code prefix lists. GRID-shaped sets reuse the 22-car order ---- */
const gridSet = (prefix) => GRID.map((n, i) => [prefix + '-' + (i + 1), n]);
const INSERTS = [
  { set: 'Helmet Collection', ladder: 'INSERT', cards: gridSet('HC') },
  { set: 'Speed Wheels', ladder: 'INSERT', cards: gridSet('SW') },
  { set: 'Dancing in the Rain', ladder: 'INSERT', cards: gridSet('DITR') },
  { set: 'Austin to Mexico City', ladder: 'INSERT', cards: gridSet('ATM') },
  { set: 'Women of the Paddock', ladder: 'INSERT', cards: ['Hannah Schmitz', 'Laura Müller', 'Susie Wolff', 'Jessica Hawkins',
      'Jade Jacquet', 'Jamie Chadwick', 'Mathilda Paatz', 'Lisa Billard', 'Nina Gademan', 'Alba Larsen', 'Ella Lloyd']
      .map((n, i) => ['WOTP-' + (i + 1), n]) },
  { set: 'Helix', ladder: 'SSP', cards: gridSet('HLX') },
  { set: 'Abu Dhabi at Night', ladder: 'SSP', cards: gridSet('ABU') },
  { set: 'The Grid', ladder: 'SSP', cards: ['Lando Norris', 'Oscar Piastri', 'George Russell', 'Kimi Antonelli', 'Max Verstappen',
      'Isack Hadjar', 'Charles Leclerc', 'Lewis Hamilton', 'Alex Albon', 'Carlos Sainz', 'Liam Lawson', 'Arvid Lindblad',
      'Fernando Alonso', 'Oliver Bearman', 'Gabriel Bortoleto', 'Pierre Gasly', 'Franco Colapinto', 'Sergio Perez',
      'Valtteri Bottas'].map((n, i) => ['TG-' + (i + 1), n]) },
  { set: 'Helmet Collection Image Variation', ladder: 'IV', cards: [1, 2, 4, 5, 6, 7, 8, 9, 10, 16].map(i => ['HC-' + i + ' IV', GRID[i - 1]]) },
  { set: 'Anime', ladder: 'CASE', cards: ['Lando Norris', 'Oscar Piastri', 'George Russell', 'Kimi Antonelli', 'Carlos Sainz',
      'Arvid Lindblad', 'Fernando Alonso', 'Oliver Bearman', 'Franco Colapinto'].map((n, i) => ['F1-' + (i + 1), n]) },
  { set: 'Genesis', ladder: 'CASE', cards: ['Lando Norris', 'George Russell', 'Max Verstappen', 'Lewis Hamilton', 'Carlos Sainz',
      'Arvid Lindblad', 'Fernando Alonso', 'Oliver Bearman', 'Gabriel Bortoleto', 'Valtteri Bottas'].map((n, i) => ['GEN-' + (i + 1), n]) },
  { set: 'Futuro', ladder: 'CASE', cards: [['FUT-1', 'Arvid Lindblad'], ['FUT-2', 'Rafael Câmara'], ['FUT-3', 'Ugo Ugochukwu'], ['FUT-4', 'Kaylee Countryman']] },
  { set: 'The Grail', ladder: 'GRAIL', cards: [['G-1', 'Lando Norris'], ['G-4', 'Max Verstappen'], ['G-7', 'Oscar Piastri']] },
  { set: 'Home Straight', ladder: 'RETAIL150', cards: GRID.concat(['Kimi Räikkönen', 'Riccardo Patrese', 'David Coulthard']).map((n, i) => ['HS-' + (i + 1), n]) },
  { set: 'Suit Up', ladder: 'RETAIL99', cards: GRID.concat(['Ayrton Senna', 'Mika Häkkinen', 'Rubens Barrichello']).map((n, i) => ['SU-' + (i + 1), n]) },
];

/* ---- autographs ---- */
const CAC = 'AA Alex Albon;AD Alexander Dunne;AK Ayao Komatsu;AL Arvid Lindblad;AN Adrian Newey;AP Alain Prost;APA Alisha Palmowski;APE Alan Permane;AS Andrea Stella;CH Colton Herta;CL Charles Leclerc;CS Carlos Sainz;CSH Cian Shields;DB Dino Beganovic;DC David Coulthard;DH Damon Hill;ED Enzo Deligny;EF Emerson Fittipaldi;EFE Emma Felbermayr;EFI Emerson Fittipaldi;EL Ella Lloyd;EO Esteban Ocon;FA Fernando Alonso;FBA Fernando Barrichello;FC Franco Colapinto;FM Fionn McLaughlin;FS Freddie Slater;FV Frédéric Vasseur;GB Gabriel Bortoleto;GBE Gerhard Berger;GF Giancarlo Fisichella;GL Graeme Lowdon;GM Gabriele Minì;GR George Russell;HY Hiyu Yamakoshi;IH Isack Hadjar;JA Jean Alesi;JB John Bennett;JD Joshua Dürksen;JJ Jade Jacquet;JM Juan Pablo Montoya;JN Jin Nakamura;JS Jody Scheckter;JST Jackie Stewart;JV Jacques Villeneuve;JVO James Vowles;KA Kimi Antonelli;KC Kaylee Countryman;KL Kanato Le;KM Kush Maini;KR Kimi Räikkönen;LH Lewis Hamilton;LL Liam Lawson;LM Laurent Mekies;LN Lando Norris;LS Lance Stroll;LSH Louis Sharp;LV Laurens van Hoepen;MA Mario Andretti;MB Mari Boya;MBI Mattia Binotto;MC Mattia Colnaghi;MD Matteo de Palo;MG Maciej Gładysz;MH Mika Häkkinen;MP Mathilda Paatz;MS Martinius Stenshorne;MV Max Verstappen;MW Mark Webber;NB Nandhavud Bhirombhakdi;NG Alba Larsen;NH Nico Hulkenberg;NL Noel León;NM Nigel Mansell;NT Nikola Tsolov;NV Nico Varrone;OB Oliver Bearman;OG Oliver Goethe;OP Oscar Piastri;PC Pedro Clerot;PG Pierre Gasly;PW Payton Westcott;RB Roman Bilinski;RBA Rubens Barrichello;RC Rafael Câmara;RF Rafaela Ferreira;RM Ritomo Miyata;RP Riccardo Patrese;RV Rafael Villagómez;SM Sebastián Montoya;SN Steve Nielsen;SP Sergio Perez;TI Tasanapol Inthraphuvasak;TK Taito Kato;TN Théophile Naël;TT Tuukka Taponen;TW Toto Wolff;UU Ugo Ugochukwu;VB Valtteri Bottas;YD Yevan David'
  .split(';').map(s => { const i = s.indexOf(' '); return ['CAC-' + s.slice(0, i), s.slice(i + 1)]; });
if (CAC.length !== 100) throw new Error('Chrome Autographs should be 100 cards, got ' + CAC.length);

const PODIUM = [
  ['R1-NVR', 'Lando Norris|Max Verstappen|George Russell'], ['R2-PNR', 'Oscar Piastri|Lando Norris|George Russell'],
  ['R3-VNP', 'Max Verstappen|Lando Norris|Oscar Piastri'], ['R4-PRN', 'Oscar Piastri|George Russell|Lando Norris'],
  ['R5-PVL', 'Oscar Piastri|Max Verstappen|Charles Leclerc'], ['R6-PNR', 'Oscar Piastri|Lando Norris|George Russell'],
  ['R7-VNP', 'Max Verstappen|Lando Norris|Oscar Piastri'], ['R8-NLP', 'Lando Norris|Charles Leclerc|Oscar Piastri'],
  ['R9-PNL', 'Oscar Piastri|Lando Norris|Charles Leclerc'], ['R10-RVA', 'George Russell|Max Verstappen|Kimi Antonelli'],
  ['R11-NPL', 'Lando Norris|Oscar Piastri|Charles Leclerc'], ['R12-NPH', 'Lando Norris|Oscar Piastri|Nico Hulkenberg'],
  ['R13-PNL', 'Oscar Piastri|Lando Norris|Charles Leclerc'], ['R14-NPR', 'Lando Norris|Oscar Piastri|George Russell'],
  ['R15-PVH', 'Oscar Piastri|Max Verstappen|Isack Hadjar'], ['R16-VNP', 'Max Verstappen|Lando Norris|Oscar Piastri'],
  ['R17-VRS', 'Max Verstappen|George Russell|Carlos Sainz'], ['R18-RVN', 'George Russell|Max Verstappen|Lando Norris'],
  ['R19-VNL', 'Max Verstappen|Lando Norris|Charles Leclerc'], ['R20-NLV', 'Lando Norris|Charles Leclerc|Max Verstappen'],
  ['R21-NAV', 'Lando Norris|Kimi Antonelli|Max Verstappen'], ['R22-VRA', 'Max Verstappen|George Russell|Kimi Antonelli'],
  ['R23-VPS', 'Max Verstappen|Oscar Piastri|Carlos Sainz'], ['R24-VPN', 'Max Verstappen|Oscar Piastri|Lando Norris'],
].map(([c, n]) => [c, n.split('|')]);

const VUELTA = GRID.map(n => {
  const [f, ...l] = n.split(' ');
  return ['VUE-' + f[0] + l.join(' ')[0], n];
});

const FUTURO_AUTO = [['FUT-1', 'Arvid Lindblad'], ['FUT-2', 'Rafael Câmara'], ['FUT-3', 'Ugo Ugochukwu'], ['FUT-4', 'Kaylee Countryman']];
const DEBUT_PATCH = [['DPA-AL', 'Arvid Lindblad']];

/* ---- Sapphire-only ---- */
const SAPP_SELECTIONS = [['SSA-AA', 'Alex Albon'], ['SSA-AL', 'Arvid Lindblad'], ['SSA-CL', 'Charles Leclerc'],
  ['SSA-FA', 'Fernando Alonso'], ['SSA-FC', 'Franco Colapinto'], ['SSA-KA', 'Kimi Antonelli'], ['SSA-LN', 'Lando Norris'],
  ['SSA-MV', 'Max Verstappen'], ['SSA-NH', 'Nico Hulkenberg'], ['SSA-OB', 'Oliver Bearman'], ['SSA-SP', 'Sergio Perez']];
const INFINITE = ['Oscar Piastri', 'George Russell', 'Isack Hadjar', 'Lewis Hamilton', 'Carlos Sainz', 'Liam Lawson',
  'Lance Stroll', 'Esteban Ocon', 'Gabriel Bortoleto', 'Pierre Gasly', 'Valtteri Bottas'].map((n, i) => ['INF-' + (i + 1), n]);

module.exports = { TEAMS, TEAM_OF, SUBSETS, BASE, subsetOf, INSERTS, CAC, PODIUM, VUELTA, FUTURO_AUTO, DEBUT_PATCH,
  SAPP_SELECTIONS, INFINITE };
