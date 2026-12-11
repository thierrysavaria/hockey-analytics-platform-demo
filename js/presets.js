// Per-coach saved settings (gates/weights/layout/view) so the board doesn't
// reset to defaults on every refresh.
//
// DEMO BUILD: the production app persists these server-side (a small KV-backed
// API behind the same access control as the rest of the site) so a coach's
// settings survive a browser reset and follow them to a different device. This
// public demo has no backend, so the same interface is backed by localStorage
// instead -- per-browser, and cleared with the browser's site data. The calling
// contract is unchanged: every accessor stays async, so swapping the storage
// layer back out touches only this file.
import { STATE } from './state.js?v=20261122a';
import { esc } from './util.js?v=20261019d';

// Display order is deliberate, not alphabetical: coaches first, Thierry LAST
//. Each name gets its own pair of slots per
// position+manpower -- see the pmKey note below -- so adding one here can't
// disturb anyone else's saved settings.
export const COACHES = ['Coach A', 'Coach B', 'Coach C', 'Coach D', 'Coach E', 'Coach F', 'Thierry'];
const SLOTS = [1, 2];

/** Presets are scoped per POSITION+MANPOWER (e.g. "F_PP", "D_AS"), not just
 *  per coach+slot -- : saving while on the PP board must
 *  never touch/overwrite what's saved for SH (or AS, or ES). Each of the 4
 *  forward boards (and Defenseman's own) gets its own independent pair of
 *  slots, so a coach can have up to 2 saved setups PER manpower, not 2 total
 *  across all of them. Keyed on position+manpower rather than the numeric
 *  boardId so presets survive a weight-set version bump (e.g. Forward AS's
 *  id changed 10->27 in an earlier update) instead of being silently
 *  orphaned by an id that no longer resolves.
 *
 *  The server stores one JSON blob per pm (`"<coach>_<slot>"` -> snapshot),
 *  not one key per coach/slot -- a board's whole preset panel renders from a
 *  single read. This module caches that blob per-pm so the frequent
 *  re-renders (every gate/weight tweak, per renderPresets' own docstring)
 *  don't each round-trip the network -- only a pm switch, or this tab's own
 *  save/clear, refetches. */
const pmKey = () => `${STATE.data.weight_set.position}_${STATE.data.weight_set.manpower}`;

let cachePm = null;
let cache = {};   // "<coach>_<slot>" -> snapshot, for cachePm only

const storeKey = pm => `demo-presets:${pm}`;

/** Read this pm's blob out of localStorage into the module cache. Async to
 *  match the production (networked) implementation this stands in for. */
async function ensureLoaded(pm){
  if(pm === cachePm) return;
  try{
    cache = JSON.parse(localStorage.getItem(storeKey(pm)) || '{}');
    cachePm = pm;
  }catch(e){
    // Private-browsing, blocked site data, or a corrupt blob. Leave whatever's
    // cached rather than wiping the panel -- an empty "nothing saved" grid is
    // a worse answer than a possibly-stale one.
    console.warn('presets: could not read saved settings', e);
  }
}

function persist(pm){
  try{
    localStorage.setItem(storeKey(pm), JSON.stringify(cache));
    return true;
  }catch(e){
    console.warn('presets: could not write saved settings', e);
    return false;
  }
}

function read(coach, pm, slot){
  if(pm !== cachePm) return null;  // caller must ensureLoaded() first
  return cache[`${coach}_${slot}`] || null;
}

/** Snapshot the tunable parts of STATE into a coach's slot, scoped to the
 *  CURRENTLY shown board's position+manpower. Confirms before clobbering
 *  something already saved there. */
export async function savePreset(coach, slot){
  if(!STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  const label = `${coach}'s ${mp} settings ${slot}`;
  await ensureLoaded(pm);
  const existing = read(coach, pm, slot);
  if(existing && !confirm(`Overwrite "${label}"? (last saved ${new Date(existing.savedAt).toLocaleString()})`)) return;

  const snap = {
    savedAt: new Date().toISOString(),
    boardId: STATE.boardId,
    gates: {...STATE.gates},
    weights: {...STATE.weights},
    view: STATE.view,
    rankKey: STATE.rankKey,
    playerId: STATE.playerId,
  };
  cache = {...cache, [`${coach}_${slot}`]: snap};
  cachePm = pm;
  if(!persist(pm)){
    alert('Could not save settings, this browser is blocking site data.');
    return;
  }
  renderPresets();
}

/** Delete whatever's saved in a coach's slot (current board's position+
 *  manpower only) -- does NOT touch the currently displayed gates/weights,
 *  it only clears the saved slot so the next Save starts fresh instead of
 *  overwriting an old setup. */
export async function clearPreset(coach, slot){
  if(!STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  const label = `${coach}'s ${mp} settings ${slot}`;
  await ensureLoaded(pm);
  const existing = read(coach, pm, slot);
  if(!existing) return;
  if(!confirm(`Clear "${label}"? (saved ${new Date(existing.savedAt).toLocaleString()}) This can't be undone.`)) return;
  cache = {...cache};
  delete cache[`${coach}_${slot}`];
  cachePm = pm;
  if(!persist(pm)){
    alert('Could not clear settings, this browser is blocking site data.');
    return;
  }
  renderPresets();
}

/** Apply a saved snapshot -- always for the CURRENTLY shown board, since
 *  presets are scoped per position+manpower and the panel only ever offers
 *  the slots for the board you're already looking at (no board-switch step
 *  needed anymore now that PP/SH/etc. can't collide). `afterApply()` resyncs
 *  the on-screen controls + redraws. */
export async function loadPreset(coach, slot, afterApply){
  if(!STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  await ensureLoaded(pm);
  const p = read(coach, pm, slot);
  if(!p){ alert(`No settings saved yet for "${coach}'s ${mp} settings ${slot}".`); return; }

  // Merge, don't replace: a snapshot saved by an earlier version has no
  // pp/shMinToi keys, and a wholesale replace would drop the PP/SH
  // qualification floors back to 0 -- silently reinstating the "1st in SH xGA
  // on 53 seconds" bug (model.js clearsManpower) for anyone who loads an old
  // preset. Those floors mirror core.qualification_gate and are a property of
  // the BOARD, not of the coach's saved view, so they always come from the
  // currently-loaded board rather than from the snapshot.
  const mpFloors = {
    ppMinToi: STATE.gates.ppMinToi, ppMinGames: STATE.gates.ppMinGames,
    shMinToi: STATE.gates.shMinToi, shMinGames: STATE.gates.shMinGames,
  };
  STATE.gates = {...p.gates, ...mpFloors};
  // Only keep weights for metrics that still exist on this board (metric
  // catalog can drift season to season -- a missing metric just gets 0,
  // never an error, same principle as the design notes's cross-season rule).
  const w = {};
  STATE.data.metrics.forEach(m => { w[m.code] = (p.weights && p.weights[m.code] != null) ? p.weights[m.code] : 0; });
  STATE.weights = w;
  STATE.view = p.view || 'cards';
  STATE.rankKey = p.rankKey || '__rating';
  if(p.playerId != null && STATE.data.players.some(pl => pl.id === p.playerId)) STATE.playerId = p.playerId;

  afterApply();
}

/** Render the coach/slot pills into #presets, inside the gate/weights panel
 *  next to the YAML-download and reset buttons. Scoped to the CURRENTLY
 *  shown board's position+manpower -- switching the AS/ES/PP/SH pill shows
 *  that manpower's own pair of slots, never another manpower's. Called every
 *  time drawControls() rebuilds the panel, plus after every save, so state
 *  stays current even though the panel is fully re-rendered on each
 *  gate/weight tweak. */
export async function renderPresets(){
  const el = document.getElementById('presets');
  if(!el || !STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  if(pm !== cachePm){
    // Not yet cached for this pm (first draw, or just switched boards) --
    // show a brief loading state rather than a flash of "nothing saved"
    // buttons that would be wrong the instant the real data arrives.
    el.innerHTML = `<h3 style="margin-top:14px">Coach presets: ${esc(mp)}</h3><div class="preset-grid">Loading…</div>`;
    await ensureLoaded(pm);
    if(pmKey() !== pm) return;  // board changed again while we were fetching
  }
  const rows = COACHES.map(coach => {
    const slots = SLOTS.map(slot => {
      const p = read(coach, pm, slot);
      const label = `${coach} ${slot}`;
      const title = p ? `Load, saved ${new Date(p.savedAt).toLocaleString()}` : 'No settings saved here yet';
      return `<span class="preset-slot">
        <button class="preset-load" ${p ? '' : 'disabled'} title="${esc(title)}"
          onclick="loadPresetSlot('${coach}',${slot})">${esc(label)}</button>
        <button class="preset-save" title="Save current ${esc(mp)} settings to ${esc(label)}"
          onclick="savePresetSlot('${coach}',${slot})">save</button>
        <button class="preset-clear" ${p ? '' : 'disabled'} title="Clear ${esc(label)}"
          onclick="clearPresetSlot('${coach}',${slot})">&times;</button>
      </span>`;
    }).join('');
    return `<div class="preset-row"><span class="pname">${esc(coach)}</span>${slots}</div>`;
  }).join('');
  el.innerHTML = `<h3 style="margin-top:14px">Coach presets: ${esc(mp)}
      <span style="text-transform:none;font-weight:400">— saved in this browser only, per manpower (2 each)</span></h3>
    <div class="preset-grid">${rows}</div>`;
}
