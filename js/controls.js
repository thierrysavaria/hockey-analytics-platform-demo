// Weight/gate controls: gate sliders (each paired with an editable number field),
// weight sliders grouped by area with a live % share, an "+ add metric" per area,
// and a Download-settings-as-YAML button. The handlers referenced by the inline
// oninput/onclick (setGate/setWeight/addMetric/downloadYAML) are exposed on window
// by main.js. drawControls/updateFamilyShares/syncPair only render + reconcile DOM.
import { STATE } from './state.js?v=20261122a';
import { weightedMetrics } from './model.js?v=20261022a';
import { renderPresets } from './presets.js?v=20261019d';
import { videoAffordance } from './video.js?v=20261112a';
import { esc } from './util.js?v=20261019d';

// Weight rows are board-wide config, but "does this player have clips" is
// necessarily per-player -- use the currently selected one.
const rowVideoAffordance = m => {
  const d = STATE.data, p = d.players.find(x => x.id === STATE.playerId);
  return videoAffordance(d.weight_set.league, d.weight_set.position, p?.team, d.season,
    STATE.playerId, m.code, m.name, m.short_name);
};

function gateSlider(key, label, min, max, val){
  return `<div class="gate"><label>${label}
      <input type="number" class="numin" id="gn_${key}" min="${min}" max="${max}" step="1"
        value="${val}" oninput="setGate('${key}',this.value)"></label>
    <input type="range" id="gr_${key}" min="${min}" max="${max}" step="1" value="${val}"
      oninput="setGate('${key}',this.value)"></div>`;
}

/** Birth-year cohort select: "All ages" plus every birth year present on the board,
 *  newest first. Picking one re-scopes the qualified pool (and so every percentile)
 *  to just that class, by design -- a raw/all-ages board rewards physical
 *  maturity, birth-year is what separates "good now" from "good for his age." */
function birthYearSelect(players, val){
  const years = [...new Set(players.map(p => p.birth_year).filter(y => y != null))].sort((a, b) => b - a);
  const opts = [`<option value="all"${val === 'all' ? ' selected' : ''}>All ages</option>`]
    .concat(years.map(y => `<option value="${y}"${+val === y ? ' selected' : ''}>${y}</option>`));
  return `<div class="gate gate-sel"><label>Birth year cohort</label>
      <select id="gs_birthYear" oninput="setGate('birthYear',this.value)">${opts.join('')}</select></div>`;
}

/** NCAA class-year cohort select (Fr/So/Jr/Sr/Gr, matched from the roster source --
 *  db/migrations/026_ncaa_rosters.sql). A different question from birth-year:
 *  class doesn't track age (redshirts, grad transfers), so this is a second,
 *  independent cohort filter, not a replacement. Fixed class order, not
 *  alphabetical; only classes actually present on this board are offered.
 *  Class year only exists for NCAA (one roster source only) -- junior
 *  leagues (OHL/WHL/QMJHL/...) never populate `class_year`, so this control
 *  is omitted entirely on those boards rather than shown with one dead
 *  "All classes" option. */
const CLASS_YEAR_ORDER = ['Fr', 'So', 'Jr', 'Sr', 'Gr'];
function classYearSelect(players, val){
  const present = new Set(players.map(p => p.class_year).filter(Boolean));
  if(!present.size) return '';
  const years = CLASS_YEAR_ORDER.filter(y => present.has(y));
  const opts = [`<option value="all"${val === 'all' ? ' selected' : ''}>All classes</option>`]
    .concat(years.map(y => `<option value="${y}"${val === y ? ' selected' : ''}>${y}</option>`));
  return `<div class="gate gate-sel"><label>Class year</label>
      <select id="gs_classYear" oninput="setGate('classYear',this.value)">${opts.join('')}</select></div>`;
}

/** The gate controls as standalone markup, with no surrounding <h3> or
 *  weights panel.
 *
 *  EXPORTED so rankings.js renders the SAME controls rather than growing its
 *  own copy -- they write to the same STATE.gates through the same window
 *  .setGate, so whichever view you adjust them in, the other is already in
 *  sync when you switch. Duplicating the markup would have meant two sets of
 *  element ids (gn_/gr_/gs_) fighting over syncPair()'s lookups. */
export function gateControlsHTML(){
  const d = STATE.data, g = STATE.gates;
  const gmax = Math.ceil(Math.max(...d.players.map(p => p.toi_minutes || 0)));
  const gpmax = Math.max(...d.players.map(p => p.games_played || 0));
  const toiFloor = d.weight_set.gates.min_toi_minutes_floor || 0;
  return `<div class="gates">
    ${gateSlider('minToi', `Min TOI (min, ≥${toiFloor})`, toiFloor, gmax, g.minToi)}
    ${gateSlider('minGames', 'Min GP', 0, gpmax, g.minGames)}
    ${gateSlider('minCohort', 'Min cohort size', 0, 200, g.minCohort)}
    ${birthYearSelect(d.players, g.birthYear)}
    ${classYearSelect(d.players, g.classYear)}
  </div>`;
}

/** Render the whole gate + weights panel into #controls. */
export function drawControls(){
  const d = STATE.data, g = STATE.gates;
  const wm = weightedMetrics();
  const totW = d.metrics.reduce((s, m) => s + (STATE.weights[m.code] || 0), 0);

  const gatesHTML = `<h3>Gate</h3>${gateControlsHTML()}`;

  let wHTML = '<h3 style="margin-top:14px">Weights <span style="text-transform:none;font-weight:400">— live % share per area</span></h3>';
  // An area only renders by default if it already carries a weighted metric --
  // otherwise every board showed every one of the 8 fixed areas even when most were structurally empty for that manpower
  // (e.g. "Power play"/"Short-Handed" on a pure ES board, since no ES-sourced
  // candidate ever classifies into either -- see the export step's
  // _coach_family PP/SH-BLEND rule), rendering as a dead header + 0.0% with
  // nothing under it. An area
  // manually revealed via "+ Add area" (STATE.extraFamilies) stays visible
  // even at 0% so the coach can keep building it out.
  const hasCandidates = fam => d.metrics.some(m => m.family === fam && (STATE.weights[m.code] || 0) === 0);
  const visible = STATE.families.filter(fam =>
    wm.some(m => m.family === fam) || STATE.extraFamilies.has(fam));
  // Base/context (Overall Rating, Strength of Opposition, Strength of
  // Teammate) is never addable on a PP or SH board:
  // Overall Rating is an ES-only metric, and SOO/SOT are computed from a
  // mostly-ES sample -- meaningful for AS/ES, not for special teams. It's
  // still shown normally (as a visible, weighted area) on AS/ES boards,
  // this only blocks it from being manually revealed where it doesn't apply.
  const noBaseContext = ['PP', 'SH'].includes(d.weight_set.manpower);
  const dormant = STATE.families.filter(fam => !visible.includes(fam) && hasCandidates(fam)
    && !(fam === 'Base/context' && noBaseContext));

  for(const fam of visible){
    const fm = wm.filter(m => m.family === fam);
    const famW = fm.reduce((s, m) => s + STATE.weights[m.code], 0);
    const share = totW ? 100 * famW / totW : 0;
    const cand = d.metrics.filter(m => m.family === fam && (STATE.weights[m.code] || 0) === 0);
    wHTML += `<div class="wfam"><div class="fh"><span class="fn">${esc(fam)}</span>
      <span class="fs" id="fs_${STATE.families.indexOf(fam)}">${share.toFixed(1)}%</span></div>
      ${fm.map(m => `<div class="wrow">
        <span class="wn" title="${esc(m.name)}"><span class="wn-t">${esc(m.short_name || m.name)}</span>${rowVideoAffordance(m)}</span>
        <input type="range" id="wr_${m.code}" min="0" max="8" step="0.25" value="${STATE.weights[m.code]}"
          oninput="setWeight('${m.code}',this.value)">
        <input type="number" class="numin" id="wn_${m.code}" min="0" step="0.25" value="${STATE.weights[m.code]}"
          oninput="setWeight('${m.code}',this.value)">
      </div>`).join('')}
      ${cand.length ? `<div class="addrow"><select onchange="addMetric(this.value,'${fam}');this.selectedIndex=0">
        <option value="">+ add metric…</option>
        ${cand.map(m => `<option value="${m.code}" title="${esc(m.name)}">${esc(m.short_name || m.name)}</option>`).join('')}
      </select></div>` : ''}
    </div>`;
  }

  if(dormant.length){
    wHTML += `<div class="addrow addarea"><select onchange="addArea(this.value);this.selectedIndex=0">
      <option value="">+ Add area…</option>
      ${dormant.map(fam => `<option value="${esc(fam)}">${esc(fam)}</option>`).join('')}
    </select></div>`;
  }

  // League-equivalency notes belong to the production CHL boards and are not part of this demo.
  const ncaaeNote = '';
  const chlGoalieNote = '';

  const dl = `<div style="display:flex;gap:8px;flex-wrap:wrap">
    <button class="btn" onclick="downloadYAML()">Download these settings (YAML)</button>
    <button class="btn secondary" onclick="resetDefaults()">Reset to default</button>
    </div>
    <div class="note">Saves a <code>config/weights/</code>-shaped file. Send it back to be loaded into
    the database with <code>load_weight_set.py</code>, that round-trip keeps tuning reproducible.
    Percentiles here are recomputed in the browser from raw values, matching the database exactly at
    the configured gate.<br><b>How a percentile is scored:</b> a player's percentile is his value scaled
    against the <b>best qualified player in this cohort</b> (100 = the top guy), not his rank position in
    the list, e.g. 80 means "80% of the way to the pool leader," not "beat 80% of players."</div>
    ${ncaaeNote}
    ${chlGoalieNote}
    <div id="presets"></div>`;

  document.getElementById('controls').innerHTML = gatesHTML + wHTML + dl;
  renderPresets();
}

/** Recompute each area's live % share in place (no full re-render, keeps focus). */
export function updateFamilyShares(){
  const wm = weightedMetrics();
  const tot = STATE.data.metrics.reduce((s, m) => s + (STATE.weights[m.code] || 0), 0);
  STATE.families.forEach((fam, i) => {
    const fw = wm.filter(m => m.family === fam).reduce((s, m) => s + STATE.weights[m.code], 0);
    const el = document.getElementById('fs_' + i);
    if(el) el.textContent = (tot ? 100 * fw / tot : 0).toFixed(1) + '%';
  });
}

/** Keep a slider and its number field in step without stealing focus from either. */
export function syncPair(a, b, val){
  for(const id of [a, b]){
    const el = document.getElementById(id);
    if(el && el !== document.activeElement) el.value = val;
  }
}

/** Export the current weights + gates as a config/weights/-shaped YAML download. */
export function downloadYAML(){
  const d = STATE.data, g = STATE.gates;
  const rows = d.metrics.filter(m => (STATE.weights[m.code] || 0) > 0)
    .sort((a, b) => STATE.weights[b.code] - STATE.weights[a.code]);
  const pad = (s, n) => String(s) + ' '.repeat(Math.max(0, n - String(s).length));
  let y = `# Tuned in the card app ${new Date().toISOString().slice(0, 10)} from `
        + `"${d.weight_set.name}". Load with load_weight_set.py.\n`;
  y += `name: "${d.weight_set.name} (tuned)"\nversion: 1\n`;
  y += `position_group: ${d.weight_set.position}\nmanpower: ${d.weight_set.manpower}\n`;
  y += `min_toi_minutes: ${g.minToi}\nmin_games: ${g.minGames}\nmin_cohort_size: ${g.minCohort}\n\n`;
  y += `weights:\n`;
  for(const m of rows){
    y += `  - { metric: ${pad(m.code + ',', 48)} source: ${pad(m.source_manpower + ',', 4)} weight: ${STATE.weights[m.code]} }\n`;
  }
  const blob = new Blob([y], {type:'text/yaml'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `weights_${d.weight_set.position}_${d.weight_set.manpower}_tuned.yaml`;
  a.click(); URL.revokeObjectURL(a.href);
}
