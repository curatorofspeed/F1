// =============================================================================
//  api/update-results.js  —  pulls F1 race classifications from the free
//  Jolpica-F1 API (Ergast successor) and writes them to Supabase race_results,
//  which hub.html reads (calendar ticks, Trending strip, race pages).
//
//  Default (the Monday run): the latest race, plus any earlier rounds of that season
//  that aren't stored yet — so the first good run after an outage (Supabase paused,
//  schedule disabled) catches up on its own. Rounds before the season's first stored
//  result are left alone (the table started mid-2026, at Silverstone).
//  ?round=21 (optionally &season=2026): re-pull just that round.
//
//  Reuses existing Vercel env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET.
//  Trigger: GitHub Actions (Mondays) or manually. Idempotent — safe to re-run.
// =============================================================================

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET  = process.env.CRON_SECRET;
const JOLPICA      = 'https://api.jolpi.ca/ergast/f1';
const CATCH_UP_MAX = 6;   // missed rounds loaded per run (Jolpica rate limit); the next run takes the rest

// Ergast/Jolpica circuitId -> your site's 3-letter race_id.
// (If a race doesn't auto-update, its circuitId isn't here — add it and redeploy.)
const CIRCUIT_TO_RACE = {
  albert_park:'aus', shanghai:'chn', suzuka:'jpn', bahrain:'bhr', jeddah:'sau',
  miami:'mia', imola:'imo', villeneuve:'can', monaco:'mon', catalunya:'esp',
  red_bull_ring:'aut', silverstone:'gbr', spa:'bel', hungaroring:'hun',
  zandvoort:'ned', monza:'ita', madring:'mad', madrid:'mad', baku:'aze',
  marina_bay:'sgp', americas:'usa', rodriguez:'mex', interlagos:'bra',
  vegas:'lvg', losail:'qat', yas_marina:'abu',
};
const raceIdOf = race => CIRCUIT_TO_RACE[race && race.Circuit && race.Circuit.circuitId];

// Ergast driverId -> your driver_id, only for cases the family-name rule misses.
const DRIVER_OVERRIDE = {
  // e.g. some_ergast_id: 'your_site_id'
};
// Your driver IDs are lowercased family names; normalize accents & punctuation.
function toDriverId(driver){
  if(!driver) return '';
  if(DRIVER_OVERRIDE[driver.driverId]) return DRIVER_OVERRIDE[driver.driverId];
  return String(driver.familyName || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')  // strip accents (Hülkenberg->Hulkenberg)
    .toLowerCase().replace(/[^a-z]/g,'');             // -> hulkenberg / perez / verstappen
}

async function sb(path, opts){
  const r = await fetch(`${SUPABASE_URL.replace(/\/+$/,'')}/rest/v1/${path}`, {
    ...opts,
    headers:{ apikey:SERVICE_KEY, Authorization:'Bearer '+SERVICE_KEY,
      'Content-Type':'application/json', ...((opts && opts.headers) || {}) },
  });
  if(!r.ok && r.status !== 404) throw new Error(`Supabase ${path} -> ${r.status} ${await r.text()}`);
  return r;
}

// Jolpica's Cloudflare front answers 403 to Node's default User-Agent ("node"): seen Dec 2026,
// while the Nov 16 run still got through. So name the client.
async function jolpica(path){
  const r = await fetch(`${JOLPICA}/${path}`, { signal: AbortSignal.timeout(15000),
    headers:{ accept:'application/json', 'user-agent':'race-results/1.0' } });
  if(!r.ok) throw new Error(`jolpica ${path} -> ${r.status}`);
  return r.json();
}
const racesOf = data => (data && data.MRData && data.MRData.RaceTable && data.MRData.RaceTable.Races) || [];
const hasResults = race => !!(race && (race.Results || []).length);

// one classified race -> a race_results row with {raceLabel, pos:{driverId:place}, dnf:[driverId]};
// a numeric positionText is a classified place, anything else (R, W, D…) goes to dnf
function toRow(race){
  const pos = {}, dnf = [];
  (race.Results || []).forEach(r => {
    const id = toDriverId(r.Driver);
    if(!id) return;
    if(/^\d+$/.test(String(r.positionText || ''))) pos[id] = Number(r.positionText);
    else dnf.push(id);
  });
  const raceLabel = String(race.raceName || '').replace(/Grand Prix/i, 'GP').trim();
  return { race_id: raceIdOf(race), race_date: race.date, results: { raceLabel, pos, dnf } };
}

// Rounds of last's season, before it, that have no stored result: the ones the weekly run
// missed. Only from the season's first stored F1 result on; F2/F3 rows (f2-…, f3-…) share
// the table and don't count. Oldest first, straight from the season schedule.
async function missedRounds(last){
  const f1Ids = new Set(Object.values(CIRCUIT_TO_RACE));
  const rows = await (await sb('race_results?select=race_id,race_date')).json();
  if(!Array.isArray(rows)) throw new Error('could not read race_results');
  const stored = rows.filter(r => f1Ids.has(r.race_id) && String(r.race_date || '').startsWith(last.season + '-'));
  const have = new Set(stored.map(r => r.race_id));
  const first = stored.reduce((m, r) => !m || r.race_date < m ? r.race_date : m, '');
  return racesOf(await jolpica(`${last.season}/races/?limit=40`))
    .filter(r => Number(r.round) < Number(last.round) && r.date > first && !have.has(raceIdOf(r)));
}

const unmapped = race => ({ skipped:'unmapped circuit', circuitId: race.Circuit && race.Circuit.circuitId,
  raceName: race.raceName, round: race.round });

module.exports = async (req, res) => {
  if(!CRON_SECRET || req.headers.authorization !== 'Bearer ' + CRON_SECRET){
    res.status(401).json({ error:'unauthorized' }); return;
  }
  if(!SUPABASE_URL || !SERVICE_KEY){
    res.status(500).json({ error:'missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY' }); return;
  }
  const q = req.query || {};
  const round = String(q.round || ''), season = String(q.season || 'current');
  if((round && !/^\d{1,2}$/.test(round)) || !/^(current|\d{4})$/.test(season)){
    res.status(400).json({ error:'round must be a round number, season a year' }); return;
  }

  try{
    const races = [], skipped = [];
    let remaining = 0;
    if(round){
      const race = racesOf(await jolpica(`${season}/${round}/results/?limit=40`))[0];
      if(!hasResults(race)){
        res.status(200).json({ skipped:'no results for that round yet', season, round }); return;
      }
      races.push(race);
    }else{
      // latest completed race of the current season
      const last = racesOf(await jolpica('current/last/results/?limit=40'))[0];
      if(!hasResults(last)){
        res.status(200).json({ skipped:'no race data yet' }); return;
      }
      const missed = await missedRounds(last);
      missed.filter(r => !raceIdOf(r)).forEach(r => skipped.push(unmapped(r)));
      const toLoad = missed.filter(raceIdOf);
      remaining = Math.max(0, toLoad.length - CATCH_UP_MAX);
      for(const r of toLoad.slice(0, CATCH_UP_MAX)){          // one at a time: Jolpica rate-limits bursts
        const race = racesOf(await jolpica(`${last.season}/${r.round}/results/?limit=40`))[0];
        if(hasResults(race)) races.push(race);
      }
      races.push(last);
    }

    const rows = [];
    races.forEach(race => { if(raceIdOf(race)) rows.push(toRow(race)); else skipped.push(unmapped(race)); });

    // upsert on the unique race_id: one atomic write; an existing row keeps its id and created_at
    if(rows.length){
      const now = new Date().toISOString();
      await sb('race_results?on_conflict=race_id', { method:'POST',
        headers:{ Prefer:'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows.map(r => ({ ...r, updated_at: now }))) });
    }

    const loaded = rows.map(r => {
      const pos = r.results.pos;
      return { raceId: r.race_id, raceLabel: r.results.raceLabel, date: r.race_date,
        finishers: Object.keys(pos).length, dnf: r.results.dnf.length,
        winner: Object.keys(pos).find(k => pos[k] === 1) };
    });
    res.status(200).json({ ok:true, loaded, ...(skipped.length ? { skipped } : {}),
      ...(remaining ? { remaining } : {}) });
  }catch(err){
    res.status(500).json({ error: String(err && err.message || err) });
  }
};
