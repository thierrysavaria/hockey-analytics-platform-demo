// Player-card view: header (team badge + one-line bio), horizontal stat strip,
// the "areas of the game" donuts, standouts, and guardrail chips. No player
// photo, no generated text.
import { STATE } from './state.js?v=20261122a';
import { computeBoard, areaValues, standouts, allMetrics } from './model.js?v=20261022a';
import { videoAffordance } from './video.js?v=20261112a';
import { esc, fmtTOI, teamColor } from './util.js?v=20261019d';

/** "overall rating difference... a chart with the
 *  percentile progression over the season for the ones that have 2 or 3
 *  seasons of data. Eventually 4." p.rating_history (the export step)
 *  is this player's `rating` under the SAME weight_set, one entry per loaded
 *  season, oldest first, current season last -- EVERY loaded season,
 *  regardless of which board/season the coach is currently viewing.
 *
 *  FIXED:
 *  `ratingDelta`/`ratingSparkline` used to take the history array's last two
 *  entries positionally -- which are always the two MOST RECENTLY LOADED
 *  seasons (today, 2024-25 vs 2025-26), no matter which season's board is
 *  actually on screen. Looking at the 2023-24 card still showed a "vs
 *  2025-26" delta -- a future season relative to what's being viewed, and
 *  the reason it read as "stuck." `historyThroughSeason()` caps the array at
 *  the CURRENTLY VIEWED season_id first; both functions take that capped
 *  list, so the delta is always "this viewed season vs whichever loaded
 *  season immediately precedes it," and the chart never shows a season
 *  later than the one on screen. This is also why the delta was "absent for
 *  some players" even when they plainly had 2+ qualified seasons: the
 *  mis-paired comparison could land on a null (not-yet-loaded or
 *  not-qualified) season that had nothing to do with the one in view.
 *
 *  `rating` is itself a percentile-weighted average, so a season-over-season
 *  reading carries the SAME caveat as the per-metric raw deltas above except
 *  in the opposite direction: those are raw-only BECAUSE a percentile delta
 *  compares two different population-relative scores. This
 *  ships anyway -- it's the one number coaches already compare across years
 *  in their heads -- but both the delta and the chart carry a visible note
 *  saying so, never silently implied as a fixed scale.
 */
function historyThroughSeason(history, seasonId){
  return (history || []).filter(h => h.season_id <= seasonId);
}

function ratingDelta(historyThroughNow){
  if(!historyThroughNow || historyThroughNow.length < 2) return '';
  const cur = historyThroughNow[historyThroughNow.length - 1];
  const prev = historyThroughNow[historyThroughNow.length - 2];
  if(cur.rating == null || prev.rating == null) return '';
  const diff = cur.rating - prev.rating;
  if(Math.abs(diff) < 0.05) return `<span class="mdelta" title="unchanged vs ${esc(prev.season)} (${prev.rating.toFixed(1)})">·</span>`;
  const up = diff > 0;
  return `<span class="mdelta ${up ? 'g' : 'b'}" title="${esc(prev.season)}: ${prev.rating.toFixed(1)} -> ${esc(cur.season)}: ${cur.rating.toFixed(1)} (rating points, each season scaled against its OWN player pool, not a fixed scale)">${up?'▲':'▼'} ${Math.abs(diff).toFixed(1)} vs ${esc(prev.season)}</span>`;
}

/** Visible season:rating pairs under the sparkline -- not hover-only, since a
 *  PDF export (the pre-game/card print path) can't render a <title> tooltip.
 *  Small/mono so it reads as a caption, not a second stat.
 *
 *  Redesigned. Bigger canvas, a Catmull-
 *  Rom-smoothed line (gentle curve rather than a jagged polyline -- still just
 *  connecting the same discrete season values, not implying in-between data),
 *  a soft trend-colored area fill, and each dot gets a much bigger invisible
 *  hover ring around a modestly-sized visible mark -- the hit target is
 *  larger than the dot itself, not just a bigger dot. */
/** A season with no real `rating` (failed this weight set's own TOI/games/shots
 *  gate -- e.g. an injury-shortened season, ) still gets a
 *  point IF the export step could compute a `rating_shadow`: the same
 *  player's raw values scored against that season's QUALIFIED population's own
 *  bounds, without changing who's in that population. Falls back to `rating`
 *  itself (undefined `est` = a real, gate-passing number) so the rest of this
 *  function doesn't need to care which kind of value it's drawing. */
function sparkVal(h){
  const v = h.rating != null ? h.rating : h.rating_shadow;
  return v == null ? null : { v, est: h.rating == null };
}

function ratingSparkline(historyThroughNow){
  const have = (historyThroughNow || []).map(h => ({ h, s: sparkVal(h) })).filter(x => x.s != null);
  if(have.length < 2) return '';
  const w = 200, h = 56, padX = 14, padY = 12;
  const vals = have.map(x => x.s.v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = (max - min) || 1;
  const n = have.length;
  const xAt = i => padX + i * (w - 2 * padX) / (n - 1);
  const yAt = v => (h - padY) - ((v - min) / span) * (h - 2 * padY);
  const pts = have.map((pt, i) => [xAt(i), yAt(pt.s.v)]);

  // Catmull-Rom -> cubic Bezier: smooths the polyline through the SAME
  // points (no data invented), using each point's neighbors as tangent
  // guides -- standard technique, avoids the overshoot a naive spline gives
  // on as few as 2-3 points.
  let path = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for(let i = 0; i < pts.length - 1; i++){
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[i + 1];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    path += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const areaPath = `${path} L${pts[n-1][0].toFixed(1)},${(h - padY/2).toFixed(1)} L${pts[0][0].toFixed(1)},${(h - padY/2).toFixed(1)} Z`;

  const trendUp = have[n - 1].s.v >= have[0].s.v;
  const trendCol = Math.abs(have[n-1].s.v - have[0].s.v) < 0.05 ? 'var(--ink-3)' : (trendUp ? 'var(--good)' : 'var(--warn)');

  const dots = pts.map((pt, i) => {
    const isLast = i === n - 1, est = have[i].s.est;
    const label = `${esc(have[i].h.season)}: ${have[i].s.v.toFixed(1)}${est ? ' (estimate, below this board\'s qualification floor that season, scored against that season\'s qualified pool for trend only)' : ''}`;
    // Invisible larger ring first (the real hover/tap target), visible dot on top.
    // Estimated points are hollow (fill: paper, same as an unselected real
    // point) AND smaller, so a glance distinguishes them without reading text.
    return `<circle cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="9" fill="transparent"><title>${label}</title></circle>
      <circle cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="${est ? 3 : (isLast ? 5 : 4)}"
        fill="${est ? 'var(--paper)' : (isLast ? 'var(--scarlet)' : 'var(--paper)')}"
        stroke="${isLast && !est ? 'var(--scarlet)' : 'var(--ink-2)'}" stroke-width="1.6"
        ${est ? 'stroke-dasharray="2,1.5"' : ''}><title>${label}</title></circle>`;
  }).join('');

  const caption = have.map(x => `<span class="rs-pt">${esc(x.h.season.replace('20', ''))} <b class="mono">${x.s.v.toFixed(1)}</b>${x.s.est ? '~' : (x.h.qualified ? '' : '*')}</span>`).join('');
  const anyUnqualified = have.some(x => !x.h.qualified && !x.s.est);
  const anyEstimate = have.some(x => x.s.est);
  const gid = 'rsGrad';
  return `<div class="ratespark" title="Rating by season, each season's rating is scaled against that season's OWN player pool, not a fixed scale across years">
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${trendCol}" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="${trendCol}" stop-opacity="0"/>
      </linearGradient></defs>
      <path d="${areaPath}" fill="url(#${gid})" stroke="none"/>
      <path d="${path}" fill="none" stroke="${trendCol}" stroke-width="2" stroke-linecap="round"/>
      ${dots}
    </svg>
    <div class="ratespark-x">${caption}${anyUnqualified ? ' <span class="rs-note">*below gate</span>' : ''}${anyEstimate ? ' <span class="rs-note">~estimate (below gate that season)</span>' : ''}</div>
  </div>`;
}

const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function monthShort(monthLabel){
  const n = parseInt((monthLabel || '').slice(5, 7), 10);
  return MONTH_NAMES[n - 1] || monthLabel;
}

/** Within-season monthly rating trend. Reads
 *  p.monthly_history (the export step), which reuses the capture that
 *  already runs from daily_refresh.py (config/card_checkpoints.yaml's
 *  monthly_rankings, core.monthly_ranking_snapshot) -- no new data source.
 *
 *  Deliberately a SEPARATE function from ratingSparkline above, not a
 *  reuse of it with relabeled text: ratingSparkline's caveat ("each season
 *  is scaled against that season's OWN pool") describes a genuinely
 *  different population each point. A month-to-month read within ONE
 *  season is the opposite shape -- same weight set, same season, but the
 *  qualified pool can still be growing as more players clear the TOI/games
 *  gate -- so it needs its own, accurate caption rather than borrowed text
 *  that would misdescribe what changed between two points. */
function monthlySparkline(monthlyHistory){
  const have = (monthlyHistory || []).filter(m => m.rating != null);
  if(have.length < 2) return '';
  const w = 200, h = 40, padX = 14, padY = 10;
  const vals = have.map(m => m.rating);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = (max - min) || 1;
  const n = have.length;
  const xAt = i => padX + i * (w - 2 * padX) / (n - 1);
  const yAt = v => (h - padY) - ((v - min) / span) * (h - 2 * padY);
  const pts = have.map((m, i) => [xAt(i), yAt(m.rating)]);

  let path = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for(let i = 0; i < pts.length - 1; i++){
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[i + 1];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    path += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const trendUp = have[n - 1].rating >= have[0].rating;
  const trendCol = Math.abs(have[n - 1].rating - have[0].rating) < 0.05 ? 'var(--ink-3)' : (trendUp ? 'var(--good)' : 'var(--warn)');

  const dots = pts.map((pt, i) => {
    const isLast = i === n - 1;
    const label = `${esc(monthShort(have[i].month))}: ${have[i].rating.toFixed(1)}`
      + (have[i].qualified ? '' : ' (below this board\'s qualification floor that month)');
    return `<circle cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="8" fill="transparent"><title>${label}</title></circle>
      <circle cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="${isLast ? 4 : 3}"
        fill="${isLast ? 'var(--scarlet)' : 'var(--paper)'}"
        stroke="${isLast ? 'var(--scarlet)' : 'var(--ink-2)'}" stroke-width="1.4"><title>${label}</title></circle>`;
  }).join('');

  const caption = have.map(m => `<span class="rs-pt">${esc(monthShort(m.month))} <b class="mono">${m.rating.toFixed(1)}</b>${m.qualified ? '' : '*'}</span>`).join('');
  const anyUnqualified = have.some(m => !m.qualified);
  const gid = 'rsGradMonth';
  return `<div class="ratespark ratespark-month" title="Rating by month, this season only, same weight set, read once each month closes; the qualified pool can still grow as more players clear this board's TOI/games gate as the season goes on">
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${trendCol}" stop-opacity="0.3"/>
        <stop offset="100%" stop-color="${trendCol}" stop-opacity="0"/>
      </linearGradient></defs>
      <path d="${path}" fill="none" stroke="${trendCol}" stroke-width="2" stroke-linecap="round"/>
      ${dots}
    </svg>
    <div class="ratespark-x">${caption}${anyUnqualified ? ' <span class="rs-note">*below gate</span>' : ''}</div>
  </div>`;
}

function donutSVG(v){
  const box = 46, cx = 23, r = 19, c = 2 * Math.PI * r, off = c * (1 - v / 100);
  const col = v >= 60 ? 'var(--scarlet)' : v >= 40 ? 'var(--blueline)' : 'var(--slate)';
  return `<svg width="${box}" height="${box}" viewBox="0 0 ${box} ${box}">
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--rule)" stroke-width="7"/>
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${col}" stroke-width="7"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 ${cx} ${cx})"/>
    <text x="${cx}" y="${cx+4}" text-anchor="middle" style="font:600 11px 'IBM Plex Sans';fill:var(--ink)">${v.toFixed(0)}</text>
  </svg>`;
}

/** Drop areas with NO weighted metric on this board at all (share === 0) --
 *  e.g. "Power play" on the Forward ES card, which has no PP-sourced metric
 *  to begin with. A player who simply has no DATA in an area that otherwise
 *  exists on the board (e.g. zero PP TOI) still gets a cell, showing "—"
 *  same as before -- that's a real, board-relevant gap, not a nonexistent
 *  area. */
function renderAreasDonut(areas){
  const shown = areas.filter(a => a.share > 0);
  return `<div class="dgrid">${shown.map(a => `<div class="dcell">
      <div class="dn">${esc(a.fam)}</div>
      ${a.v == null ? `<div style="height:46px;display:grid;place-items:center" class="muted">—</div>`
                    : donutSVG(a.v)}
      <div class="dw">${a.share.toFixed(0)}%</div></div>`).join('')}</div>`;
}

/** AS/ES/PP/SH pills: switch manpower for the CURRENT position via
 *  window.switchManpower (main.js), keeping the same player selected. A
 *  manpower with no board for this position (e.g. Defensemen has only AS
 *  today) renders disabled, same as before these were wired up. Exported so
 *  rankings.js can show the same toggle -- a coach ranking the SH board
 *  shouldn't have to jump back to Cards to switch manpower. */
export function manpowerPills(){
  const curPos = STATE.data.weight_set.position, curMp = STATE.data.weight_set.manpower;
  const curLeague = STATE.data.weight_set.league;
  const boardsForPos = new Map((STATE.boards || [])
    .filter(b => b.position === curPos && b.league === curLeague).map(b => [b.manpower, b]));
  return `<div class="mp">${['AS', 'ES', 'PP', 'SH'].map(mp => {
    if(mp === curMp) return `<button aria-pressed="true">${mp}</button>`;
    if(!boardsForPos.has(mp)) return `<button disabled title="no ${mp} weight set yet">${mp}</button>`;
    return `<button onclick="switchManpower('${mp}')">${mp}</button>`;
  }).join('')}</div>`;
}

// SOO/SOT live in raw metrics (soo_/sot_ codes); show as % if present.
function fmtRaw(p, which){
  const code = Object.keys(p.raw).find(k => k.startsWith(which + '_') || k === which
     || k.includes(which === 'soo' ? 'strength_of_opposition' : 'strength_of_teammate'));
  const v = code ? p.raw[code] : null;
  return v == null ? '—' : v.toFixed(1) + '%';
}

/** RAW headline-stat tiles: goalies get GSAX, skaters
 *  get xG and xG%. These are the numbers a coach quotes out loud, and until
 *  now the card only ever showed their PERCENTILE (inside the donuts /
 *  standouts rows) -- useful for ranking, useless for "how many goals above
 *  expected is he actually at".
 *
 *  Metric codes are resolved per BOARD MANPOWER, not hardcoded to AS: the
 *  same card renders for AS/ES/PP/SH, and e.g. `s_es_xg` is a
 *  different column from `s_as_xg`. Falls back to the AS code
 *  when this board's own manpower has no such column (PP/SH boards don't
 *  carry every family), then renders '—' rather than a wrong number.
 *
 *  GSAX = "Actual to Expected Goals Against" (the GSAX column) -- the
 *  same definition the export step's goalie-family rule already singles
 *  out as the goalie headline stat rather than a generic Shots-bucket
 *  counting metric. */
function rawStatTiles(p, position, manpower){
  const mp = (manpower || 'AS').toLowerCase();
  const pick = (...candidates) => {
    for(const c of candidates){
      if(c && p.raw[c] != null) return p.raw[c];
    }
    return null;
  };
  const tile = (label, val, suffix, dp, title) =>
    `<div class="stat" title="${esc(title)}"><div class="l">${esc(label)}</div>` +
    `<div class="v mono" style="font-size:15px">${val == null ? '—' : val.toFixed(dp) + suffix}</div></div>`;

  if(position === 'G'){
    const gsax = pick(`g_${mp}_gsax`,
                       'g_as_gsax');
    return tile('GSAX', gsax, '', 2,
      'Actual to Expected Goals Against (season total). Negative = allowed fewer goals than expected, i.e. better.');
  }
  const xg = pick(`s_${mp}_xg`, 's_as_xg');
  // Stored as a FRACTION (0.44), not a percent (44) -- verified against the
  // real export, despite the metric's `unit: "percentage"` label. Scaling
  // here rather than trusting the unit field, because appending '%' to the
  // raw value would render a 44% xG share as "0.4%".
  const xgRatio = pick(`s_${mp}_xg_share`,
                        's_es_xg_share');
  return tile('xG', xg, '', 2, 'Expected Goals, per 20 minutes') +
         tile('xG%', xgRatio == null ? null : xgRatio * 100, '%', 1,
           'Expected goals share, the share of on-ice expected goals that are FOR his team');
}

/** Render the current player's card into #<targetId> (default 'card') and
 *  update #cohortHint if present. `targetId` lets a page other than
 *  board_app.html (e.g. committed.html's inline card expansion) reuse this
 *  same renderer against its own container instead of #card -- the whole
 *  point being there is only ever ONE card renderer in this app, not two. */
export function drawCard(targetId = 'card'){
  const d = STATE.data, p = d.players.find(x => x.id === STATE.playerId);
  const board = computeBoard();
  const row = board.rows[p.id];
  const pct = row.pct;
  const areas = areaValues(pct);
  const gate = STATE.gates;

  // Jersey leads the bio line -- a coach reads the card, then watches a clip
  // and needs to know which number to follow.
  const bioLine = `${p.num != null ? `#${esc(p.num)} · ` : ''}${esc(p.position || '')}${p.class_year ? ` · ${esc(p.class_year)}` : ''}${p.birth_year ? ` · b.${p.birth_year}` : ''}`;
  const hd = `<div class="hd">
    <div class="logo" style="background:${teamColor(p.team)}">${esc(p.team || '—')}</div>
    <div class="nm"><span class="no">${p.num != null ? ('#' + p.num) : ''}</span>${esc(p.name)}${p.committed ? '<span class="commit-badge" title="Northgate verbal commit">★ Northgate commit</span>' : ''}</div>
    <div class="bio">${bioLine}</div>
    ${manpowerPills()}</div>`;

  const rk = (row.rank != null) ? `${row.rank}<small>of ${board.n}</small>` : '—';
  // Capped at the CURRENTLY VIEWED season (d.season_id) -- see the long
  // comment on ratingDelta/ratingSparkline for why this matters: without the
  // cap, the delta/chart silently pulled in later seasons no matter which
  // season's board was on screen.
  const histThroughNow = historyThroughSeason(p.rating_history, d.season_id);
  const spark = ratingSparkline(histThroughNow);
  const strip = `<div class="strip">
    <div class="stat rating-stat"><div class="l">Rating</div><div class="v big mono">${row.rating != null ? row.rating.toFixed(1) : '—'}${ratingDelta(histThroughNow)}</div>${spark}</div>
    <div class="stat"><div class="l">Rank</div><div class="v mono">${row.qualified ? rk : '—'}</div></div>
    <div class="stat"><div class="l">TOI/gm</div><div class="v mono" style="font-size:15px">${p.games_played ? fmtTOI(p.toi_minutes / p.games_played) : '—'}</div></div>
    <div class="stat"><div class="l">TOI tot</div><div class="v mono" style="font-size:15px">${p.toi_minutes != null ? p.toi_minutes.toFixed(0) : '—'}</div></div>
    <div class="stat"><div class="l">GP</div><div class="v mono" style="font-size:15px">${p.games_played ?? '—'}</div></div>
    <div class="stat"><div class="l">SOO</div><div class="v mono" style="font-size:15px">${fmtRaw(p, 'soo')}</div></div>
    <div class="stat"><div class="l">SOT</div><div class="v mono" style="font-size:15px">${fmtRaw(p, 'sot')}</div></div>
    ${rawStatTiles(p, d.weight_set.position, d.weight_set.manpower)}
  </div>`;
  const ratingNote = histThroughNow.filter(h => h.rating != null || h.rating_shadow != null).length >= 2
    ? `<div class="note" style="padding:0 14px 8px">Rating trend/delta: each season's rating is scaled against that season's OWN qualified player pool, not a fixed scale, "up" means relatively stronger within that year's own competition, not a bigger raw number on a shared axis. A "~" point is an estimate for a season this player didn't meet this board's own TOI/games floor (e.g. an injury-shortened season), his raw numbers scored against that season's qualified pool for trend only, not a real qualifying rating.</div>` : '';

  // Disabled: tracking only started end of November,
  // so there's no real month-over-month movement yet to show. Re-enable by
  // restoring the monthSpark-based monthBlock once there's 2+ captured
  // months with a real gap between them.
  const monthBlock = '';

  const areaViz = renderAreasDonut(areas);

  const hi = standouts(pct, 'hi'), lo = standouts(pct, 'lo');
  const soRow = (x, cls) => `<div class="sitem"><span class="mn" title="${esc(x.m.name)}"><span class="fam">${esc(x.fam)}</span>${esc(x.m.short_name || x.m.name)}${videoAffordance(d.weight_set.league, d.weight_set.position, p.team, d.season, p.id, x.m.code, x.m.name, x.m.short_name)}</span><span class="mv ${cls}">${x.v.toFixed(0)}</span></div>`;
  const so = row.qualified ? `<div class="so">
      <div><h4 class="g">Stands out</h4>${hi.length ? hi.map(x => soRow(x, 'g')).join('') : '<div class="sitem">—</div>'}</div>
      <div><h4 class="b">Needs work</h4>${lo.length ? lo.map(x => soRow(x, 'b')).join('') : '<div class="sitem">—</div>'}</div>
    </div>` : '';

  // Expansion of "Stands out"/"Needs work" into every weighted metric,
  // collapsed by default (available to extend only if
  // the coach wants it). Same tier coloring convention as soRow (good/warn),
  // with a neutral middle band since most metrics aren't a standout either way.
  const all = row.qualified ? allMetrics(p, pct) : [];
  // "a small graph that shows the
  // player evolution from one season to another... so we can see which
  // specific micro-stats a player got better or worse at." RAW delta only,
  // never a percentile delta -- the design notesS4: last season's
  // percentile was scaled against a different cohort, so diffing two
  // percentiles compares two populations and produces a number that looks
  // precise but isn't real. p.prior_season is null unless this player has a
  // raw value for this exact metric in the immediately-prior loaded season
  // (the export step) -- no separate eligibility check needed here.
  const priorRaw = x => p.prior_season?.raw ? p.prior_season.raw[x.m.code] : null;
  const seasonDelta = x => {
    const prior = priorRaw(x);
    const cur = p.raw[x.m.code];
    if (prior == null || cur == null) return '';
    const diff = cur - prior;
    if (Math.abs(diff) < 1e-6) return `<span class="mdelta" title="unchanged vs ${d.prior_season?.label || 'last season'}">·</span>`;
    const up = diff > 0;
    const good = x.m.higher_is_better == null ? null : (up === !!x.m.higher_is_better);
    const cls = good == null ? '' : (good ? 'g' : 'b');
    const sign = up ? '▲' : '▼';
    return `<span class="mdelta ${cls}" title="${prior.toFixed(2)} -> ${cur.toFixed(2)} vs ${d.prior_season?.label || 'last season'}">${sign} ${Math.abs(diff).toFixed(2)}</span>`;
  };
  const allRow = x => {
    const label = `<span class="mn" title="${esc(x.m.name)}"><span class="fam">${esc(x.fam)}</span>${esc(x.m.short_name || x.m.name)}${videoAffordance(d.weight_set.league, d.weight_set.position, p.team, d.season, p.id, x.m.code, x.m.name, x.m.short_name)}</span>`;
    if(x.v == null){
      return `<div class="sitem gated">${label}${seasonDelta(x)}<span class="mv gate-note" title="${esc(x.gateNote)}">— <small>(${esc(x.gateNote)})</small></span></div>`;
    }
    return `<div class="sitem">${label}${seasonDelta(x)}<span class="mv ${x.v >= 67 ? 'g' : x.v <= 33 ? 'b' : ''}">${x.v.toFixed(0)}</span></div>`;
  };
  const allSection = all.length ? `<details class="allmetrics">
      <summary>All ${all.length} metrics, best to worst</summary>
      ${p.prior_season ? `<div class="note">▲/▼ shows the RAW VALUE change vs ${d.prior_season?.label || 'last season'} (e.g. "▲ 1.44" = 1.44 more of that metric's own unit), never a percentile change, since last season's percentile was scaled against a different player pool and the two numbers aren't comparable.</div>` : ''}
      <div class="allm">${all.map(allRow).join('')}</div>
    </details>` : '';

  const covTxt = row.coverage != null ? row.coverage.toFixed(0) + '%' : 'n/a';
  const foot = `<div class="foot">
    ${row.qualified ? `<span class="chip good">Qualified</span>`
                    : `<span class="chip bad">Below gate (min ${gate.minToi} TOI, ${gate.minGames} GP)</span>`}
    <span class="chip ${row.coverage != null && row.coverage < 50 ? 'bad' : ''}">Coverage ${covTxt}</span>
    <span class="chip">cohort: ${gate.birthYear === 'all' ? 'all ages' : 'b.' + gate.birthYear}
      · ${gate.classYear === 'all' ? 'all classes' : gate.classYear} · n=${board.n}</span>
    <span class="chip ${!board.reliable ? 'bad' : ''}">${board.reliable ? 'reliable pool' : `pool &lt; min ${gate.minCohort}`}</span>
    <span class="chip">${esc(d.weight_set.name)}</span>
  </div>`;

  const why = `<div class="why">
    <h3>What this card is demonstrating</h3>
    <p>Four decisions do most of the work, and all four are visible on any card.</p>
    <ul>
      <li><strong>Percentiles need a population.</strong> The pipeline ingests a whole league and narrows to one team only at the final step. Ranking a player against his own teammates tells you nothing.</li>
      <li><strong>Missing is not zero.</strong> A forward who never kills penalties has no short-handed numbers, not bad ones. Those cells stay empty all the way to the card, and he is left out of that comparison instead of being ranked last in it.</li>
      <li><strong>Small samples do not get ranked.</strong> A player with forty seconds of power-play time would top a per-20 leaderboard. Qualification gates run <em>before</em> percentiles are computed, so an unqualified player cannot distort everyone else's score either.</li>
      <li><strong>Direction is explicit per metric.</strong> Some statistics are better when they go down. Nothing infers that from a metric's name; each one carries a flag, and a metric whose direction has not been confirmed is kept off the board entirely.</li>
    </ul>
  </div>`;

  const body = board.n === 0
    ? `<div class="body"><div style="text-align:center;color:var(--ink-3);padding:18px 0">
         Nobody qualifies at this gate (min ${gate.minToi} TOI, ${gate.minGames} GP). Lower the gate.</div></div>`
    : `<div class="body"><div class="areas-hd" title="Percentiles are scaled to the best qualified player in this pool (100 = the pool leader), not a rank position.">Areas of the game</div>${areaViz}</div>${so}${allSection}`;

  document.getElementById(targetId).innerHTML = `<div class="card">${hd}${strip}${ratingNote}${monthBlock}${body}${foot}${why}</div>`;
  const hint = document.getElementById('cohortHint');  // doesn't exist outside board_app.html
  if (hint) hint.textContent = `${board.n} qualified of ${d.players.length} ${d.weight_set.position}`;
}
