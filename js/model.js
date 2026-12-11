// The scoring model: qualification, per-player percentiles + rating, area values,
// standouts. Pure computation over STATE (no DOM). The rating is a weight-weighted
// AVERAGE over covered weight (a player with no PP TOI isn't penalised for it).
import { STATE } from './state.js?v=20261122a';
import { pctVP } from './percentile.js?v=20261019d';

/** metrics currently carrying weight > 0 (only these enter rating + areas). */
export function weightedMetrics(){
  return STATE.data.metrics.filter(m => (STATE.weights[m.code] || 0) > 0);
}

/** clears the current gate (TOI + games + birth-year cohort + class year). */
export function isQualified(p){
  const by = STATE.gates.birthYear, cy = STATE.gates.classYear;
  return (p.toi_minutes || 0) >= STATE.gates.minToi
      && (p.games_played || 0) >= STATE.gates.minGames
      && (by === 'all' || by == null || p.birth_year === +by)
      && (cy === 'all' || cy == null || p.class_year === cy);
}

/**
 * Compute the whole board at the current gate + weights.
 * @returns {{rows:Object, bounds:Object, n:number, reliable:boolean}}
 *   rows[playerId] = {qualified, pct{code->pctile}, rating, coverage, rank?}
 */
// Per-manpower floor for PP/SH-SOURCED metrics. The board's own gate is on the BOARD's manpower -- on the AS
// board that is AS TOI -- so a full-time even-strength player cleared it
// and then entered the qualified pool for EVERY metric, including SH ones,
// on 53 seconds of actual SH time. The DB never had this bug
// (mart.v_player_metric_percentile joins core.qualification_gate on the
// METRIC's manpower), so board and card disagreed; this closes that gap
// using the very same floors, shipped in gates by the export step.
//
// Module-level (not a computeBoard-local closure) so allMetrics() can reuse
// the exact same test when explaining WHY a metric has no percentile --
// added after the owner caught the "all metrics" card list
// silently dropping to 28 of 32 for a player below the SH floor.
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

  // Applies to the POOL as well as to the player: a 53-second sample must not
  // set the cohort max either, or it rescales everyone else's percentile.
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

  // A PP/SH-sourced metric only counts as "bonus" (excluded from coverage)
  // on a board that ISN'T itself PP/SH -- on the PP or SH board itself,
  // every weighted metric is naturally PP/SH-sourced, so the old
  // unconditional exclusion made coreTot always 0 and coverage always null
  // (caught live: every PP/SH board showed no coverage chip at
  // all). Mirrors the server-side fix in migration 048.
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
      // clearsManpower: a player below the PP/SH floor gets NO percentile for
      // that metric, exactly as the DB does -- his raw value is still in the
      // export and still shown on the card, he simply cannot be RANKED on a 53-second sample.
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

/** area percentile = weight-weighted mean of that area's weighted metrics' pctiles. */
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

/** True top-3 (dir 'hi', "Stands out") / bottom-3 (dir 'lo', "Needs work")
 *  weighted+verified metrics by percentile, across the WHOLE board -- not one
 *  per area. The old "best-of-each-area, then top/bottom 3 of those" version
 *  could surface a family's only candidate metric as a "needs work" entry even
 *  when its percentile was high (caught in testing: a forward showed
 *  Goal Scoring at 100 under "Needs Work" on the SH card, where Goal Scoring
 *  has exactly one weighted metric -- it was never actually his worst stat,
 *  it was just the only one competing in its bucket). */
export function standouts(pctForPlayer, dir){
  const wm = weightedMetrics();
  const cand = wm.filter(m => m.direction_verified && pctForPlayer[m.code] != null)
                 .map(m => ({m, v: pctForPlayer[m.code], fam: m.family}));
  cand.sort((a, b) => dir === 'hi' ? b.v - a.v : a.v - b.v);
  return cand.slice(0, 3);
}

/** EVERY weighted, direction-verified metric -- always the full weighted
 *  count (e.g. 32), never fewer. Ranked ones (has a percentile) come first,
 *  best to worst; a metric this player can't be RANKED on (PP/SH floor not
 *  cleared, or no raw value at all) is still LISTED, with v=null and a
 *  gateNote explaining why, grouped at the end -- same "structurally
 *  missing, not zero, never hidden" rule as everywhere else on the card
 *. Fixed: this used to filter out any
 *  null-percentile metric entirely, so the card's own "All N metrics" count
 *  silently drifted below the real weighted total (28 shown vs 32 weighted)
 *  for any player below a PP/SH-specific floor -- invisible unless you
 *  happened to compare two players' cards side by side. */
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
