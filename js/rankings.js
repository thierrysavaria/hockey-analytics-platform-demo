// Rankings view: a leaderboard by overall rating, by an area, or by any single
// weighted metric. Respects the live gate + weights. Rows call window.openCard()
// (defined in main) to jump to that player's card.
import { STATE } from './state.js?v=20261122a';
import { computeBoard, areaValues } from './model.js?v=20261022a';
import { esc, teamColor } from './util.js?v=20261019d';
import { manpowerPills } from './cards.js?v=20261117a';
import { gateControlsHTML } from './controls.js?v=20261117a';

export function drawRankings(){
  const d = STATE.data, board = computeBoard(), key = STATE.rankKey;
  const isMetric = key !== '__rating' && !key.startsWith('__area:');

  // A single metric can only be ranked if it's IN the weighted model -- percentiles
  // are only computed for weighted metrics. If it isn't, tell the coach to add it
  // rather than showing an empty table.
  if(isMetric && !(STATE.weights[key] > 0)){
    const nm = STATE.byCode[key] ? STATE.byCode[key].name : key;
    document.getElementById('card').innerHTML =
      `<div class="rank-toolbar">${manpowerPills()}</div>
       <div class="rankwrap"><div class="rankmsg">
         <b>“${esc(nm)}” isn’t in the weighted model yet.</b>
         <p>Add it to the model to rank players by it, switch to <b>Cards</b>, find it under its area,
         and drag its weight above 0 (or use “+ add metric…”). It’ll then appear here.</p></div></div>`;
    document.getElementById('cohortHint').textContent = 'metric not in the model';
    return;
  }

  const areaByFam = {};   // memoise per-player area values when ranking by an area
  const label = key === '__rating' ? 'Rating'
    : key.startsWith('__area:') ? key.slice(7)
    : (STATE.byCode[key] ? (STATE.byCode[key].short_name || STATE.byCode[key].name) : key);

  function valFor(p, row){
    if(key === '__rating') return row.rating;
    if(key.startsWith('__area:')){
      const fam = key.slice(7);
      const a = (areaByFam[p.id] || (areaByFam[p.id] = areaValues(row.pct))).find(x => x.fam === fam);
      return a ? a.v : null;
    }
    return row.pct[key];   // metric percentile
  }

  const rows = d.players
    .filter(p => board.rows[p.id].qualified && board.rows[p.id].rating != null)
    .map(p => ({p, row:board.rows[p.id], v:valFor(p, board.rows[p.id])}))
    .filter(x => x.v != null)
    .sort((a, b) => b.v - a.v);

  const fullLabel = key === '__rating' ? 'Rating'
    : key.startsWith('__area:') ? key.slice(7)
    : (STATE.byCode[key] ? STATE.byCode[key].name : key);
  const head = `<tr><th>#</th><th>Player</th><th>Team</th><th class="num" title="${esc(fullLabel)}">${esc(label)}</th>${
     key !== '__rating' ? '<th class="num">Rating</th>' : ''}${
     isMetric ? '<th class="num">Raw</th>' : ''}</tr>`;
  const body = board.n === 0
    ? `<tr><td colspan="6" style="text-align:center;color:var(--ink-3);padding:18px">Nobody qualifies at this gate. Lower the gate.</td></tr>`
    : rows.map((x, i) => {
        const focus = /northgate/i.test(x.p.team || '');
        const committed = !!x.p.committed;
        const raw = isMetric ? (x.p.raw[key] != null ? (+x.p.raw[key]).toFixed(2) : '—') : '';
        const val = key === '__rating' ? x.v.toFixed(1) : x.v.toFixed(0);
        return `<tr class="${focus ? 'focus-team' : ''} ${committed ? 'committed' : ''}" onclick="openCard(${x.p.id})"
          data-pid="${x.p.id}" data-pname="${esc(x.p.name.toLowerCase())}">
          <td class="num">${i + 1}</td><td class="pl">${esc(x.p.name)}${committed ? ' <span class="commit-badge" title="Northgate verbal commit">★ Northgate commit</span>' : ''}</td>
          <td><span class="tdot" style="background:${teamColor(x.p.team)}"></span>${esc(x.p.team || '—')}</td>
          <td class="num strong">${val}</td>
          ${key !== '__rating' ? `<td class="num">${x.row.rating.toFixed(1)}</td>` : ''}
          ${isMetric ? `<td class="num">${raw}</td>` : ''}</tr>`;
      }).join('');

  document.getElementById('card').innerHTML =
    `<div class="rank-toolbar">${manpowerPills()}</div>
     <details class="rank-gates"${STATE.rankGatesOpen ? ' open' : ''}
              ontoggle="window.setRankGatesOpen(this.open)">
       <summary>Filters: TOI, GP, cohort, age, class year</summary>
       ${gateControlsHTML()}</details>
     <div class="rankwrap"><table class="rank">${head}${body}</table></div>`;
  const hint = document.getElementById('cohortHint');
  hint.textContent = `${rows.length} qualified · click a row to open the card`;
  hint.title = 'Percentiles/Rating are scaled to the best qualified player in this pool (100 = the pool leader), not a rank position.';
}
