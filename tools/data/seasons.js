/* Season data the homepage needs beyond hub.html's RACES (the current season).
   tools/build_v2_data.js copies this into index-data.js as `nextSeason` and `champions`.

   2027 calendar: formula1.com/en/racing/2027 (24 rounds, dates as published).
   Sprint weekends: FIA announcement of 16 Sep 2026 (Bahrain, Australia, Japan,
   Monaco, Abu Dhabi first-time; Montréal, Silverstone, Monza, São Paulo, Lusail
   returning). `date` is race day, the last day of each weekend.
   Champion: 2026 final drivers' standings.
   Juniors: final F2 standings (racingnews365, 6 Dec 2026, Abu Dhabi finale) and F3
   (formula1.com, 13 Sep 2026, decided at the Madring). Rows are [driver id, points, team].
   `extra` rows show under the F2 list (the F3 champion, who also won the F2 finale).

   The homepage treats the gap between the current season's last race and the next
   season's testing as the off-season (season wrap + countdown). When the 2027
   season moves into hub.html's RACES, empty `next` and add 2027's champion here. */
module.exports = {
  champions: { 2026: 'antonelli' },
  juniors: {
    2026: {
      f2: {
        where: 'Abu Dhabi', date: '2026-12-06',
        standings: [['dunne', 237, 'Rodin'], ['tsolov', 220, 'Campos'], ['camara', 207, 'Invicta'],
                    ['mini', 183, 'MP'], ['leon', 166, 'Campos'], ['beganovic', 159, 'DAMS']],
        finaleWinner: 'ugochukwu'
      },
      f3: {
        where: 'the Madring', date: '2026-09-13',
        standings: [['ugochukwu', 159, 'Campos'], ['slater', 145, 'Trident']]
      }
    }
  },
  next: {
    year: 2027,
    testing: {
      name: 'Pre-season testing', circuit: 'Bahrain International Circuit', city: 'Sakhir',
      start: '2027-02-24', end: '2027-02-27', range: 'Feb 24–27'
    },
    races: [
      { id: 'bhr', name: 'Bahrain Grand Prix', short: 'Bahrain', circuit: 'Bahrain International Circuit', city: 'Sakhir', date: '2027-03-14', range: 'Mar 12–14', sprint: true },
      { id: 'ksa', name: 'Saudi Arabian Grand Prix', short: 'Saudi Arabia', circuit: 'Jeddah Corniche Circuit', city: 'Jeddah', date: '2027-03-21', range: 'Mar 19–21', sprint: false },
      { id: 'aus', name: 'Australian Grand Prix', short: 'Australia', circuit: 'Albert Park', city: 'Melbourne', date: '2027-04-04', range: 'Apr 2–4', sprint: true },
      { id: 'jpn', name: 'Japanese Grand Prix', short: 'Japan', circuit: 'Suzuka Circuit', city: 'Suzuka', date: '2027-04-11', range: 'Apr 9–11', sprint: true },
      { id: 'chn', name: 'Chinese Grand Prix', short: 'China', circuit: 'Shanghai International', city: 'Shanghai', date: '2027-04-18', range: 'Apr 16–18', sprint: false },
      { id: 'mia', name: 'Miami Grand Prix', short: 'Miami', circuit: 'Miami International Autodrome', city: 'Miami', date: '2027-05-02', range: 'Apr 30–May 2', sprint: false },
      { id: 'can', name: 'Canadian Grand Prix', short: 'Canada', circuit: 'Circuit Gilles Villeneuve', city: 'Montréal', date: '2027-05-23', range: 'May 21–23', sprint: true },
      { id: 'mon', name: 'Monaco Grand Prix', short: 'Monaco', circuit: 'Circuit de Monaco', city: 'Monte Carlo', date: '2027-06-06', range: 'Jun 4–6', sprint: true },
      { id: 'por', name: 'Portuguese Grand Prix', short: 'Portugal', circuit: 'Algarve International Circuit', city: 'Portimão', date: '2027-06-20', range: 'Jun 18–20', sprint: false },
      { id: 'gbr', name: 'British Grand Prix', short: 'Britain', circuit: 'Silverstone Circuit', city: 'Silverstone', date: '2027-07-04', range: 'Jul 2–4', sprint: true },
      { id: 'aut', name: 'Austrian Grand Prix', short: 'Austria', circuit: 'Red Bull Ring', city: 'Spielberg', date: '2027-07-11', range: 'Jul 9–11', sprint: false },
      { id: 'bel', name: 'Belgian Grand Prix', short: 'Belgium', circuit: 'Circuit de Spa-Francorchamps', city: 'Spa', date: '2027-07-25', range: 'Jul 23–25', sprint: false },
      { id: 'hun', name: 'Hungarian Grand Prix', short: 'Hungary', circuit: 'Hungaroring', city: 'Budapest', date: '2027-08-01', range: 'Jul 30–Aug 1', sprint: false },
      { id: 'ita', name: 'Italian Grand Prix', short: 'Italy', circuit: 'Monza Circuit', city: 'Monza', date: '2027-09-05', range: 'Sep 3–5', sprint: true },
      { id: 'esp', name: 'Spanish Grand Prix', short: 'Spain', circuit: 'Madring', city: 'Madrid', date: '2027-09-12', range: 'Sep 10–12', sprint: false },
      { id: 'aze', name: 'Azerbaijan Grand Prix', short: 'Azerbaijan', circuit: 'Baku City Circuit', city: 'Baku', date: '2027-09-26', range: 'Sep 24–26', sprint: false },
      { id: 'tur', name: 'Turkish Grand Prix', short: 'Türkiye', circuit: 'Istanbul Park', city: 'Istanbul', date: '2027-10-03', range: 'Oct 1–3', sprint: false },
      { id: 'sgp', name: 'Singapore Grand Prix', short: 'Singapore', circuit: 'Marina Bay Street Circuit', city: 'Singapore', date: '2027-10-10', range: 'Oct 8–10', sprint: false },
      { id: 'usa', name: 'United States Grand Prix', short: 'USA', circuit: 'Circuit of the Americas', city: 'Austin', date: '2027-10-24', range: 'Oct 22–24', sprint: false },
      { id: 'mex', name: 'Mexico City Grand Prix', short: 'Mexico', circuit: 'Autódromo Hermanos Rodríguez', city: 'Mexico City', date: '2027-10-31', range: 'Oct 29–31', sprint: false },
      { id: 'bra', name: 'São Paulo Grand Prix', short: 'Brazil', circuit: 'Autódromo José Carlos Pace', city: 'São Paulo', date: '2027-11-07', range: 'Nov 5–7', sprint: true },
      { id: 'lvg', name: 'Las Vegas Grand Prix', short: 'Las Vegas', circuit: 'Las Vegas Strip Circuit', city: 'Las Vegas', date: '2027-11-20', range: 'Nov 18–20', sprint: false },
      { id: 'qat', name: 'Qatar Grand Prix', short: 'Qatar', circuit: 'Lusail International Circuit', city: 'Lusail', date: '2027-12-05', range: 'Dec 3–5', sprint: true },
      { id: 'abu', name: 'Abu Dhabi Grand Prix', short: 'Abu Dhabi', circuit: 'Yas Marina Circuit', city: 'Abu Dhabi', date: '2027-12-12', range: 'Dec 10–12', sprint: true }
    ]
  }
};
