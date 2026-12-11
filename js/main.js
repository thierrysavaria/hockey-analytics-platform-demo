// Board app entry point, loaded by board_app.html as an ES module.
import { STATE, DEFAULT_PLAYER } from './state.js?v=20261122a';
import { drawCard } from './cards.js?v=20261210a';
import { drawRankings } from './rankings.js?v=20261117a';
import { drawControls, updateFamilyShares, syncPair, downloadYAML } from './controls.js?v=20261117a';
import { savePreset, loadPreset, clearPreset } from './presets.js?v=20261019d';
import { preloadClips, openClipModal } from './video.js?v=20261112a';
import { esc } from './util.js?v=20261019d';

const $ = id => document.getElementById(id);

const LEAGUE_ORDER = ['NCAA', 'OHL', 'WHL', 'QMJHL', 'CHL', 'USHL'];
const leagueRank = lg => {
  const i = LEAGUE_ORDER.indexOf(lg);
  return i === -1 ? LEAGUE_ORDER.length : i;
};

function boardsInSeason(season){
  const s = season !== undefined ? season : STATE.season;
  if(s == null) return STATE.boards;
  const inSeason = STATE.boards.filter(b => b.season === s);
  return inSeason.length ? inSeason : STATE.boards.filter(b => b.season == null);
}

function pickDefaultBoard(boards){
  for(const lg of LEAGUE_ORDER){
    const b = boards.find(x => x.league === lg && x.position === 'F' && x.manpower === 'AS')
           || boards.find(x => x.league === lg && x.position === 'F')
           || boards.find(x => x.league === lg);
    if(b) return b;
  }
  return boards[0];
}

function parseDeepLink(){
  const q = new URLSearchParams(location.search);
  const get = (...names) => {
    for(const n of names){ const v = q.get(n); if(v) return v; }
    return null;
  };
  const playerRaw = get('player', 'playerId', 'player_key');
  const playerId = playerRaw != null && /^\d+$/.test(playerRaw) ? +playerRaw : null;
  const up = v => v ? v.toUpperCase() : null;
  const league = up(get('league')), pos = up(get('pos', 'position')),
        mp = up(get('mp', 'manpower')), season = get('season');
  if(!league && !pos && !mp && !season && playerId == null) return null;
  return {league, pos, mp, season, playerId, view: get('view')};
}

function draw(){ STATE.view === 'cards' ? drawCard() : drawRankings(); }

// ---- state transitions ----
function setView(v){
  STATE.view = v;
  $('vCards').setAttribute('aria-pressed', v === 'cards');
  $('vRank').setAttribute('aria-pressed', v === 'rankings');
  // show the controls that belong to each view
  $('playerSel').style.display = v === 'cards' ? '' : 'none';
  $('rankBy').style.display = v === 'rankings' ? '' : 'none';
  $('rankSearchBox').style.display = v === 'rankings' ? '' : 'none';
  $('rankFindBox').style.display = v === 'rankings' ? '' : 'none';
  draw();
}

const SELECT_GATES = new Set(['birthYear', 'classYear']);   // string-valued gates, no slider pair to sync
function setGate(k, v){
  if(SELECT_GATES.has(k)){ STATE.gates[k] = v; draw(); return; }
  let n = +v;
  if(k === 'minToi'){
    const floor = STATE.data?.weight_set?.gates?.min_toi_minutes_floor || 0;
    if(n < floor) n = floor;
  }
  STATE.gates[k] = n; syncPair('gn_' + k, 'gr_' + k, n); draw();
}
function setWeight(code, v){
  STATE.weights[code] = +v; syncPair('wn_' + code, 'wr_' + code, +v);
  updateFamilyShares(); draw();
}
function addMetric(code){ if(!code) return; STATE.weights[code] = 1.0; drawControls(); draw(); }

function addArea(fam){ if(!fam) return; STATE.extraFamilies.add(fam); drawControls(); draw(); }

function resetDefaults(){
  const d = STATE.data;
  d.metrics.forEach(m => { STATE.weights[m.code] = m.default_weight || 0; });
  const g = d.weight_set.gates;
  STATE.gates = {minToi:Math.round(g.min_toi_minutes), minGames:g.min_games, minCohort:g.min_cohort_size, birthYear:'all', classYear:'all',
    ppMinToi:g.pp_min_toi_minutes ?? 0, ppMinGames:g.pp_min_games ?? 0,
    shMinToi:g.sh_min_toi_minutes ?? 0, shMinGames:g.sh_min_games ?? 0};
  STATE.extraFamilies = new Set();
  drawControls(); draw();
}
function openCard(id){ STATE.playerId = id; $('playerSel').value = id; setView('cards'); preloadClipsForCurrentPlayer(); }

function syncUIFromState(){
  renderLeaguePosSel();
  $('vCards').setAttribute('aria-pressed', STATE.view === 'cards');
  $('vRank').setAttribute('aria-pressed', STATE.view === 'rankings');
  $('playerSel').style.display = STATE.view === 'cards' ? '' : 'none';
  $('rankBy').style.display = STATE.view === 'rankings' ? '' : 'none';
  $('rankSearchBox').style.display = STATE.view === 'rankings' ? '' : 'none';
  $('rankFindBox').style.display = STATE.view === 'rankings' ? '' : 'none';
  $('rankSearch').value = '';
  $('rankFind').value = '';
  renderRankByOptions('');
  if(STATE.playerId != null) $('playerSel').value = STATE.playerId;
  drawControls();
  draw();
}

function downloadCardPdf(){
  const btn = $('printBtn');
  if(typeof html2pdf === 'undefined'){
    alert('PDF export script did not load (needs internet access). Try again once you have a connection.');
    return;
  }
  const el = $('card');
  if(!el || !el.innerHTML.trim()) return;

  const d = STATE.data;
  let filename;
  if(STATE.view === 'cards'){
    const p = d.players.find(x => x.id === STATE.playerId);
    filename = `BU_${(p ? p.name : 'player').replace(/\s+/g, '_')}_card.pdf`;
  }else{
    filename = `BU_${d.weight_set.position}_rankings.pdf`;
  }

  btn.disabled = true; btn.textContent = 'Generating…';
  document.body.classList.add('pdf-export');
  const opt = {
    margin: 8,
    filename,
    image: {type: 'jpeg', quality: 0.98},
    html2canvas: {scale: 2, backgroundColor: '#ffffff'},
    jsPDF: {unit: 'mm', format: 'letter', orientation: STATE.view === 'cards' ? 'portrait' : 'landscape'},
    pagebreak: {mode: ['css', 'legacy']},
  };
  html2pdf().set(opt).from(el).save()
    .catch(err => alert('Could not generate the PDF: ' + err.message))
    .finally(() => {
      document.body.classList.remove('pdf-export');
      btn.disabled = false; btn.textContent = 'Download PDF';
    });
}

// handlers reachable from inline markup
window.setGate = setGate;
window.setRankGatesOpen = (open) => { STATE.rankGatesOpen = !!open; };
window.setWeight = setWeight;
window.addMetric = addMetric;
window.addArea = addArea;
window.resetDefaults = resetDefaults;
window.downloadYAML = downloadYAML;
window.openCard = openCard;
window.switchManpower = switchManpower;
window.savePresetSlot = (coach, slot) => savePreset(coach, slot);
window.loadPresetSlot = (coach, slot) => loadPreset(coach, slot, syncUIFromState);
window.clearPresetSlot = (coach, slot) => clearPreset(coach, slot);

async function fetchFirst(file){
  for(const p of ['data/exports/' + file, '../data/exports/' + file, '/' + file, file]){
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try{ const r = await fetch(p, {signal: ctrl.signal}); if(r.ok) return await r.json(); }
    catch(e){} finally{ clearTimeout(t); }
  }
  return null;
}

async function loadBoard(file, preferPlayerId){
  const data = await fetchFirst(file);
  if(!data) return false;
  initApp(data, preferPlayerId);
  return true;
}

function setSelectorsBusy(busy){
  const ls = $('leagueSel'), ps = $('posSel');
  if(ls) ls.disabled = busy;
  if(ps) ps.disabled = busy;
}

async function switchBoard(id, preferPlayerId){
  const b = boardsInSeason().find(x => x.id === +id) || STATE.boards.find(x => x.id === +id);
  if(!b) return;
  STATE.boardId = b.id;
  if(b.season) STATE.season = b.season;
  setSelectorsBusy(true);
  try{ await loadBoard(b.file, preferPlayerId); }
  finally{ setSelectorsBusy(false); }
}

async function switchSeason(season){
  if(!season || season === STATE.season) return;
  const cur = STATE.data.weight_set;
  const prevSeason = STATE.season;
  STATE.season = season;
  const pool = boardsInSeason();
  const target = pool.find(b => b.league === cur.league && b.position === cur.position
                                && b.manpower === cur.manpower)
              || pool.find(b => b.league === cur.league && b.position === cur.position)
              || pool.find(b => b.league === cur.league)
              || pickDefaultBoard(pool);
  if(!target){ STATE.season = prevSeason; return; }
  STATE.boardId = target.id;
  setSelectorsBusy(true);
  try{ await loadBoard(target.file, STATE.playerId); }
  finally{ setSelectorsBusy(false); }
  syncUIFromState();
}

async function switchManpower(mp){
  const curPos = STATE.data.weight_set.position, curLeague = STATE.data.weight_set.league;
  const target = boardsInSeason().find(b => b.position === curPos && b.league === curLeague && b.manpower === mp);
  if(!target || target.id === STATE.boardId) return;
  const keepPlayer = STATE.playerId;
  STATE.boardId = target.id;
  setSelectorsBusy(true);
  try{ await loadBoard(target.file, keepPlayer); }
  finally{ setSelectorsBusy(false); }
  syncUIFromState();
}

function renderLeaguePosSel(){
  const ls = $('leagueSel'), ps = $('posSel'), ss = $('seasonSel');
  if(!STATE.boards){ ls.style.display = 'none'; ps.style.display = 'none'; if(ss) ss.style.display = 'none'; return; }
  const curLeague = STATE.data.weight_set.league, curPos = STATE.data.weight_set.position;
  const pool = boardsInSeason();

  const leagues = [...new Set(pool.map(b => b.league))]
    .sort((a, b) => leagueRank(a) - leagueRank(b) || a.localeCompare(b));
  ls.style.display = leagues.length < 2 ? 'none' : '';
  ls.innerHTML = leagues.map(lg => `<option value="${esc(lg)}"${lg === curLeague ? ' selected' : ''}>${esc(lg)}</option>`).join('');

  const positions = [...new Map(pool.filter(b => b.league === curLeague).map(b => [b.position, b])).values()];
  ps.style.display = positions.length < 2 ? 'none' : '';
  ps.innerHTML = positions.map(b => `<option value="${b.position}"${b.position === curPos ? ' selected' : ''}>${esc(b.position_label || b.position)}</option>`).join('');

  if(ss){
    const seasons = STATE.seasons && STATE.seasons.length
      ? STATE.seasons
      : [...new Set(STATE.boards.map(b => b.season).filter(Boolean))].sort().reverse();
    ss.style.display = seasons.length < 2 ? 'none' : '';
    ss.innerHTML = seasons.map(s => `<option value="${esc(s)}"${s === STATE.season ? ' selected' : ''}>${esc(s)}</option>`).join('');
    ss.onchange = () => switchSeason(ss.value);

    const note = $('pastSeasonNote');
    if(note){
      if(seasons.length > 1 && STATE.season !== seasons[0]){
        note.style.display = '';
        note.textContent = `Viewing ${STATE.season}, a past season. Its own stats are final, `
          + `but percentile ranks here can still shift slightly over time as player records `
          + `get resolved and matched after the fact, that's a change in the comparison `
          + `population, not in anyone's performance.`;
      } else {
        note.style.display = 'none';
      }
    }
  }

  ls.onchange = () => {
    const newLeague = ls.value;
    const avail = boardsInSeason();
    const availPos = [...new Map(avail.filter(b => b.league === newLeague).map(b => [b.position, b])).values()];
    const pos = availPos.some(b => b.position === curPos) ? curPos : availPos[0].position;
    const target = avail.find(b => b.league === newLeague && b.position === pos && b.manpower === 'AS')
                || avail.find(b => b.league === newLeague && b.position === pos);
    if(target) switchBoard(target.id);
  };
  ps.onchange = () => {
    const pos = ps.value, avail = boardsInSeason();
    const target = avail.find(b => b.league === curLeague && b.position === pos && b.manpower === 'AS')
                || avail.find(b => b.league === curLeague && b.position === pos);
    if(target) switchBoard(target.id);
  };
}

function renderPlayerOptions(filter){
  const sel = $('playerSel');
  const q = (filter || '').trim().toLowerCase();
  const list = STATE.data.players.slice().sort((a, b) => a.name.localeCompare(b.name))
    .filter(p => !q || p.name.toLowerCase().includes(q));
  sel.innerHTML = '';
  list.forEach(p => {
    const o = document.createElement('option'); o.value = p.id; o.textContent = p.display || p.name; sel.appendChild(o);
  });
  if(list.some(p => p.id === STATE.playerId)){
    sel.value = STATE.playerId;
  } else if(list.length){
    STATE.playerId = list[0].id; sel.value = STATE.playerId;
    preloadClipsForCurrentPlayer();
  }
}

function renderRankByOptions(filter){
  const rb = $('rankBy'), data = STATE.data;
  const q = (filter || '').trim().toLowerCase();
  const matches = s => !q || s.toLowerCase().includes(q);

  const famsWithMetrics = STATE.families.filter(f => data.metrics.some(m => m.family === f));
  const areaOpts = famsWithMetrics.filter(matches);
  const metricGroups = famsWithMetrics
    .map(f => ({
      fam: f,
      ms: data.metrics.filter(m => m.family === f)
            .filter(m => matches(m.name) || matches(m.short_name || ''))
            .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter(g => g.ms.length);

  rb.innerHTML = (matches('overall rating') ? `<option value="__rating">Rank by: Overall rating</option>` : '')
    + (areaOpts.length ? `<optgroup label="Areas">${areaOpts.map(f => `<option value="__area:${f}">${esc(f)}</option>`).join('')}</optgroup>` : '')
    + metricGroups.map(({fam, ms}) => `<optgroup label="${esc(fam)} metrics">`
        + ms.map(m => `<option value="${m.code}" title="${esc(m.name)}">${esc(m.short_name || m.name)}</option>`).join('')
        + `</optgroup>`).join('');

  const opts = [...rb.options].map(o => o.value);
  if(opts.includes(STATE.rankKey)){
    rb.value = STATE.rankKey;
  }else if(opts.length){
    STATE.rankKey = opts[0]; rb.value = opts[0];
    if(STATE.view === 'rankings') draw();
  }
}

let rankFindTimer = null;
function findPlayerInRankings(q){
  const table = document.querySelector('table.rank');
  if(!table) return;
  [...table.querySelectorAll('tr.found')].forEach(tr => tr.classList.remove('found'));
  const query = q.trim().toLowerCase();
  if(!query) return;
  const match = [...table.querySelectorAll('tbody tr, tr')]
    .find(tr => (tr.dataset.pname || '').includes(query));
  if(!match) return;
  match.classList.add('found');
  match.scrollIntoView({behavior: 'smooth', block: 'center'});
  clearTimeout(rankFindTimer);
  rankFindTimer = setTimeout(() => match.classList.remove('found'), 4000);
}

function decodeArrayRaw(data){
  if(data.raw_encoding !== 'array') return;
  const codes = data.metrics.map(m => m.code);
  const decode = arr => {
    const o = {};
    codes.forEach((c, i) => { if(arr[i] != null) o[c] = arr[i]; });
    return o;
  };
  data.players.forEach(p => {
    p.raw = decode(p.raw);
    if(p.prior_season) p.prior_season.raw = decode(p.prior_season.raw);
  });
}

function initApp(data, preferPlayerId){
  decodeArrayRaw(data);
  STATE.data = data; STATE.byCode = {}; STATE.weights = {}; STATE.rankKey = '__rating';
  const nameCounts = {};
  data.players.forEach(p => { nameCounts[p.name] = (nameCounts[p.name] || 0) + 1; });
  data.players.forEach(p => {
    p.display = nameCounts[p.name] > 1 && p.team ? `${p.name} (${p.team})` : p.name;
  });
  STATE.families = data.families || [...new Set(data.metrics.map(m => m.family))];
  STATE.extraFamilies = new Set();
  data.metrics.forEach(m => { STATE.byCode[m.code] = m; STATE.weights[m.code] = m.default_weight || 0; });
  const g = data.weight_set.gates;
  STATE.gates = {minToi:Math.round(g.min_toi_minutes), minGames:g.min_games, minCohort:g.min_cohort_size, birthYear:'all', classYear:'all',
    ppMinToi:g.pp_min_toi_minutes ?? 0, ppMinGames:g.pp_min_games ?? 0,
    shMinToi:g.sh_min_toi_minutes ?? 0, shMinGames:g.sh_min_games ?? 0};

  const preferred = preferPlayerId != null && data.players.some(p => p.id === preferPlayerId);
  if(preferred){
    STATE.playerId = preferPlayerId;
  }else{
    const leagueOverride = DEFAULT_PLAYER[data.weight_set.league];
    const defName = (leagueOverride && leagueOverride[data.weight_set.position])
      || DEFAULT_PLAYER[data.weight_set.position];
    const defP = defName && data.players.find(p => p.name === defName);
    STATE.playerId = defP ? defP.id : (data.players.length ? data.players[0].id : null);
  }

  $('playerSel').onchange = () => {
    STATE.playerId = +$('playerSel').value; draw();
    preloadClipsForCurrentPlayer();
  };
  $('playerSearch').value = '';
  $('playerSearch').oninput = () => renderPlayerOptions($('playerSearch').value);
  renderPlayerOptions('');

  const rb = $('rankBy');
  rb.onchange = () => { STATE.rankKey = rb.value; draw(); };
  $('rankSearch').value = '';
  $('rankSearch').oninput = () => renderRankByOptions($('rankSearch').value);
  renderRankByOptions('');
  $('rankFind').value = '';
  $('rankFind').oninput = () => findPlayerInRankings($('rankFind').value);
  $('vCards').onclick = () => setView('cards');
  $('vRank').onclick = () => setView('rankings');
  $('printBtn').onclick = downloadCardPdf;
  renderLeaguePosSel();

  const cov = data.coverage;
  const fmtD = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}) : null;
  const covTxt = (cov && cov.start && cov.through) ? `data from ${fmtD(cov.start)} to ${fmtD(cov.through)}` : '';
  $('sub').textContent =
    `${data.season}${covTxt ? ' · ' + covTxt : ''} · ${data.weight_set.name} · ${data.players.length} players × ${data.metrics.length} metrics`;
  $('sub').title = `exported ${data.generated_at}`;
  $('app').style.display = '';
  drawControls(); draw();

  preloadClipsForCurrentPlayer();
}

function preloadClipsForCurrentPlayer(){
  const d = STATE.data;
  const p = d.players.find(x => x.id === STATE.playerId);
  preloadClips(d.weight_set.league, d.weight_set.position, p?.team, d.season,
    () => { drawControls(); draw(); });
}

window.openClip = (playerId, metricCode, metricLabel) => {
  const d = STATE.data;
  const p = d.players.find(x => x.id === playerId);
  const label = p ? `${p.num != null ? '#' + p.num + ' ' : ''}${p.name}` : '';
  openClipModal(d.weight_set.league, d.weight_set.position, p?.team, d.season, playerId, metricCode, metricLabel, label);
};

function showError(triedPaths){
  $('sub').textContent = 'no data loaded';
  const el = $('err');
  el.style.display = '';
  el.innerHTML = `<b>Couldn't load the board export.</b> Tried: ${triedPaths.map(esc).join(', ')}.<br>
    This page needs <code>boards.json</code> + <code>board_&lt;id&gt;_&lt;season&gt;.json</code> from <code>deliver/the export step</code>.
    On a static host it loads automatically; opening the file directly, your browser may block reading a
    local file, pick it manually below.
    <input type="file" accept="application/json" id="fileIn">`;
  $('fileIn').onchange = (e) => {
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = () => { try{ el.style.display = 'none'; initApp(JSON.parse(r.result)); }
                       catch(err){ el.innerHTML = '<b>That file is not valid board JSON.</b> ' + esc(err.message); } };
    r.readAsText(f);
  };
}

function showNotice(html){
  const el = $('deepNotice');
  if(!el) return;
  el.innerHTML = html + ' <button class="btn" style="padding:1px 7px;margin-left:6px">Dismiss</button>';
  el.style.display = '';
  el.querySelector('button').onclick = () => { el.style.display = 'none'; };
}

async function boot(){
  const manifest = await fetchFirst('boards.json');
  if(manifest && manifest.boards && manifest.boards.length){
    STATE.boards = manifest.boards;
    STATE.seasons = manifest.seasons
      || [...new Set(manifest.boards.map(b => b.season).filter(Boolean))].sort().reverse();

    const link = parseDeepLink();
    let seasonNotice = null;
    STATE.season = STATE.seasons[0] || null;
    if(link && link.season){
      if(STATE.seasons.includes(link.season)) STATE.season = link.season;
      else seasonNotice = `No ${esc(link.season)} board is published, showing ${esc(STATE.season)} instead.`;
    }

    const pool = boardsInSeason();
    let target = null;
    if(link && (link.league || link.pos || link.mp)){
      const league = link.league || (pool[0] && pool[0].league);
      const pos = link.pos || 'F';
      target = pool.find(b => b.league === league && b.position === pos && b.manpower === (link.mp || 'AS'))
            || pool.find(b => b.league === league && b.position === pos && b.manpower === 'AS')
            || pool.find(b => b.league === league && b.position === pos)
            || pool.find(b => b.league === league);
    }
    if(!target) target = pickDefaultBoard(pool);

    if(target){
      STATE.boardId = target.id;
      if(target.season) STATE.season = target.season;
      if(await loadBoard(target.file, link ? link.playerId : undefined)){
        if(link && link.view === 'rankings') setView('rankings');
        if(seasonNotice) showNotice(seasonNotice);
        else if(link && link.playerId != null && STATE.playerId !== link.playerId){
          showNotice('That player has no card on this board, showing the default player instead.');
        }
        return;
      }
    }
  }
  showError(['boards.json']);
}

boot();
