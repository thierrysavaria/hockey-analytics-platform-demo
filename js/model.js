// Scoring model: qualification, percentiles, rating and area values.
import { STATE } from './state.js?v=20261122a';
import { pctVP } from './percentile.js?v=20261019d';

export function weightedMetrics(){
  return STATE.data.metrics.filter(m => (STATE.weights[m.code] || 0) > 0);
}

export function isQualified(p){
  const by = STATE.gates.birthYear, cy = STATE.gates.classYear;
  return (p.toi_minutes || 0) >= STATE.gates.minToi
      && (p.games_played || 0) >= STATE.gates.minGames
      && (by === 'all' || by == null || p.birth_year === +by)
      && (cy === 'all' || cy == null || p.class_year === cy);
}

export function clearsManpowerFloor(p, srcMp){
  const G = STATE.gates;
  if(srcMp === 'PP'){
    return (p.pp_toi_minutes ?? 0) >= (G.ppMinToi ?? 0)
        && (p.games_played || 0) >= (G.ppMinGames ?? 0);
  }
  if(srcMp === 'SH'){
    return (p.sh_toi_minutes ?? 0) >= (G.shMinToi ?? 0)
        && (p.games_played || 0) >= (G.shMinGames ?? 0);
  }
  return true;
}

export function computeBoard(){
  const players = STATE.data.players;
  const qual = players.filter(isQualified);
  const wm = weightedMetrics();

  const clearsManpower = clearsManpowerFloor;

  // per-metric cohort bounds over the QUALIFIED pool (only players who have it)
  const bounds = {};
  for(const m of STATE.data.metrics){
    let mx = null, mn = null, n = 0;
    for(const p of qual){
      const v = p.raw[m.code];
      if(v == null) continue;
      if(!clearsManpower(p, m.source_manpower)) continue;
      n++; if(mx === null || v > mx) mx = v; if(mn === null || v < mn) mn = v;
    }
    bounds[m.code] = {max:mx, min:mn, n};
  }

  const boardManpower = STATE.data.weight_set.manpower;
  const boardIsPpSh = boardManpower === 'PP' || boardManpower === 'SH';

  const rows = {};
  for(const p of players){
    const q = isQualified(p);
    const pct = {};
    let pts = 0, wcov = 0, coreCov = 0, coreTot = 0;
    for(const m of wm){
      const b = bounds[m.code];
      const raw = p.raw[m.code];
      const isCore = boardIsPpSh || (m.source_manpower !== 'PP' && m.source_manpower !== 'SH');
      if(isCore) coreTot += STATE.weights[m.code];
      let v = null;
      if(q && raw != null && b.max != null && clearsManpower(p, m.source_manpower)){
        v = pctVP(raw, b.max, b.min, m.higher_is_better);
      }
      pct[m.code] = v;
      if(v != null){
        pts += v * STATE.weights[m.code]; wcov += STATE.weights[m.code];
        if(isCore) coreCov += STATE.weights[m.code];
      }
    }
    rows[p.id] = {
      qualified: q, pct,
      rating: wcov ? pts / wcov : null,
      coverage: coreTot ? 100 * coreCov / coreTot : null,
    };
  }

  // rank among qualified players that have a rating
  const ranked = qual.filter(p => rows[p.id].rating != null)
                     .sort((a, b) => rows[b.id].rating - rows[a.id].rating);
  ranked.forEach((p, i) => { rows[p.id].rank = i + 1; });
  const n = ranked.length;
  return {rows, bounds, n, reliable: n >= STATE.gates.minCohort};
}

export function areaValues(pctForPlayer){
  const wm = weightedMetrics();
  const tot = STATE.data.metrics.reduce((s, m) => s + (STATE.weights[m.code] || 0), 0);
  return STATE.families.map(fam => {
    let pts = 0, w = 0, share = 0;
    for(const m of wm){
      if(m.family !== fam) continue;
      share += STATE.weights[m.code];
      const v = pctForPlayer[m.code];
      if(v == null) continue;
      pts += v * STATE.weights[m.code]; w += STATE.weights[m.code];
    }
    return {fam, v: w ? pts / w : null, share: tot ? 100 * share / tot : 0};
  });
}

export function standouts(pctForPlayer, dir){
  const wm = weightedMetrics();
  const cand = wm.filter(m => m.direction_verified && pctForPlayer[m.code] != null)
                 .map(m => ({m, v: pctForPlayer[m.code], fam: m.family}));
  cand.sort((a, b) => dir === 'hi' ? b.v - a.v : a.v - b.v);
  return cand.slice(0, 3);
}

export function allMetrics(p, pctForPlayer){
  const wm = weightedMetrics();
  const cand = wm.filter(m => m.direction_verified).map(m => {
    const v = pctForPlayer[m.code];
    let gateNote = null;
    if(v == null){
      if(!clearsManpowerFloor(p, m.source_manpower)){
        const mp = m.source_manpower;
        const toi = mp === 'PP' ? p.pp_toi_minutes : p.sh_toi_minutes;
        gateNote = `not enough ${mp} TOI to rank (${(toi ?? 0).toFixed(1)} min)`;
      } else if(p.raw[m.code] == null){
        gateNote = `no ${m.source_manpower !== 'AS' ? m.source_manpower + ' ' : ''}data this season`;
      } else {
        gateNote = 'not enough qualified players to rank this metric';
      }
    }
    return {m, v, fam: m.family, gateNote};
  });
  const ranked = cand.filter(x => x.v != null).sort((a, b) => b.v - a.v);
  const gated = cand.filter(x => x.v == null)
                     .sort((a, b) => a.fam.localeCompare(b.fam) || a.m.name.localeCompare(b.m.name));
  return [...ranked, ...gated];
}
