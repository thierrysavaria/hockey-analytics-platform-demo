// Player-card view: bio header, stat strip, area donuts, standouts and guardrail chips.
import { STATE } from './state.js?v=20261122a';
import { computeBoard, areaValues, standouts, allMetrics } from './model.js?v=20261022a';
import { videoAffordance } from './video.js?v=20261112a';
import { esc, fmtTOI, teamColor } from './util.js?v=20261019d';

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

function renderAreasDonut(areas){
  const shown = areas.filter(a => a.share > 0);
  return `<div class="dgrid">${shown.map(a => `<div class="dcell">
      <div class="dn">${esc(a.fam)}</div>
      ${a.v == null ? `<div style="height:46px;display:grid;place-items:center" class="muted">—</div>`
                    : donutSVG(a.v)}
      <div class="dw">${a.share.toFixed(0)}%</div></div>`).join('')}</div>`;
}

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
  const xgRatio = pick(`s_${mp}_xg_share`,
                        's_es_xg_share');
  return tile('xG', xg, '', 2, 'Expected Goals, per 20 minutes') +
         tile('xG%', xgRatio == null ? null : xgRatio * 100, '%', 1,
           'Expected goals share, the share of on-ice expected goals that are FOR his team');
}

export function drawCard(targetId = 'card'){
  const d = STATE.data, p = d.players.find(x => x.id === STATE.playerId);
  const board = computeBoard();
  const row = board.rows[p.id];
  const pct = row.pct;
  const areas = areaValues(pct);
  const gate = STATE.gates;

  const bioLine = `${p.num != null ? `#${esc(p.num)} · ` : ''}${esc(p.position || '')}${p.class_year ? ` · ${esc(p.class_year)}` : ''}${p.birth_year ? ` · b.${p.birth_year}` : ''}`;
  const hd = `<div class="hd">
    <div class="logo" style="background:${teamColor(p.team)}">${esc(p.team || '—')}</div>
    <div class="nm"><span class="no">${p.num != null ? ('#' + p.num) : ''}</span>${esc(p.name)}${p.committed ? '<span class="commit-badge" title="Northgate verbal commit">★ Northgate commit</span>' : ''}</div>
    <div class="bio">${bioLine}</div>
    ${manpowerPills()}</div>`;

  const rk = (row.rank != null) ? `${row.rank}<small>of ${board.n}</small>` : '—';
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

  const monthBlock = '';

  const areaViz = renderAreasDonut(areas);

  const hi = standouts(pct, 'hi'), lo = standouts(pct, 'lo');
  const soRow = (x, cls) => `<div class="sitem"><span class="mn" title="${esc(x.m.name)}"><span class="fam">${esc(x.fam)}</span>${esc(x.m.short_name || x.m.name)}${videoAffordance(d.weight_set.league, d.weight_set.position, p.team, d.season, p.id, x.m.code, x.m.name, x.m.short_name)}</span><span class="mv ${cls}">${x.v.toFixed(0)}</span></div>`;
  const so = row.qualified ? `<div class="so">
      <div><h4 class="g">Stands out</h4>${hi.length ? hi.map(x => soRow(x, 'g')).join('') : '<div class="sitem">—</div>'}</div>
      <div><h4 class="b">Needs work</h4>${lo.length ? lo.map(x => soRow(x, 'b')).join('') : '<div class="sitem">—</div>'}</div>
    </div>` : '';

  const all = row.qualified ? allMetrics(p, pct) : [];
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
