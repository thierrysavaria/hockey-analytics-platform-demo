// Per-coach saved gates, weights, layout and view.
import { STATE } from './state.js?v=20261122a';
import { esc } from './util.js?v=20261019d';

export const COACHES = ['Coach A', 'Coach B', 'Coach C', 'Coach D', 'Coach E', 'Coach F', 'Thierry'];
const SLOTS = [1, 2];

const pmKey = () => `${STATE.data.weight_set.position}_${STATE.data.weight_set.manpower}`;

let cachePm = null;
let cache = {};   // "<coach>_<slot>" -> snapshot, for cachePm only

const storeKey = pm => `demo-presets:${pm}`;

async function ensureLoaded(pm){
  if(pm === cachePm) return;
  try{
    cache = JSON.parse(localStorage.getItem(storeKey(pm)) || '{}');
    cachePm = pm;
  }catch(e){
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

export async function loadPreset(coach, slot, afterApply){
  if(!STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  await ensureLoaded(pm);
  const p = read(coach, pm, slot);
  if(!p){ alert(`No settings saved yet for "${coach}'s ${mp} settings ${slot}".`); return; }

  const mpFloors = {
    ppMinToi: STATE.gates.ppMinToi, ppMinGames: STATE.gates.ppMinGames,
    shMinToi: STATE.gates.shMinToi, shMinGames: STATE.gates.shMinGames,
  };
  STATE.gates = {...p.gates, ...mpFloors};
  const w = {};
  STATE.data.metrics.forEach(m => { w[m.code] = (p.weights && p.weights[m.code] != null) ? p.weights[m.code] : 0; });
  STATE.weights = w;
  STATE.view = p.view || 'cards';
  STATE.rankKey = p.rankKey || '__rating';
  if(p.playerId != null && STATE.data.players.some(pl => pl.id === p.playerId)) STATE.playerId = p.playerId;

  afterApply();
}

export async function renderPresets(){
  const el = document.getElementById('presets');
  if(!el || !STATE.data) return;
  const pm = pmKey(), mp = STATE.data.weight_set.manpower;
  if(pm !== cachePm){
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
