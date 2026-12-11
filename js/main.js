// Board app entry point (loaded by board_app.html as an ES module).
// Owns app state transitions + data loading, delegates rendering to the view
// modules. Handlers referenced by inline oninput/onclick in generated markup
// (setGate/setWeight/addMetric/downloadYAML/openCard) are exposed on `window`.
import { STATE, DEFAULT_PLAYER } from './state.js?v=20261122a';
import { drawCard } from './cards.js?v=20261210a';
import { drawRankings } from './rankings.js?v=20261117a';
import { drawControls, updateFamilyShares, syncPair, downloadYAML } from './controls.js?v=20261117a';
import { savePreset, loadPreset, clearPreset } from './presets.js?v=20261019d';
import { preloadClips, openClipModal } from './video.js?v=20261112a';
import { esc } from './util.js?v=20261019d';

const $ = id => document.getElementById(id);

/** Coach-facing league order, for BOTH the league dropdown and
 *  which board opens on arrival. boards.json is ordered by the database's
 *  league_id (USHL=4 sorts before NCAA=6), which put USHL first on load --
 *  not what a Northgate staff opens the tool for. This is a pure display-layer
 *  ordering, so it needs no re-export. A league not listed here still shows,
 *  sorted after these and alphabetically, so a newly added league can never
 *  silently vanish from the picker. */
const LEAGUE_ORDER = ['NCAA', 'OHL', 'WHL', 'QMJHL', 'CHL', 'USHL'];
const leagueRank = lg => {
  const i = LEAGUE_ORDER.indexOf(lg);
  return i === -1 ? LEAGUE_ORDER.length : i;
};

/** Boards belonging to the active season. Every board lookup goes through this:
 *  the manifest now holds one entry per (weight set, SEASON), so a bare
 *  `STATE.boards.find(...)` would match whichever season happens to come first
 *  in the file and silently load the wrong year. A manifest without `season`
 *  (an older export) degrades to "all boards", so the app still works against
 *  one. */
function boardsInSeason(season){
  const s = season !== undefined ? season : STATE.season;
  if(s == null) return STATE.boards;
  const inSeason = STATE.boards.filter(b => b.season === s);
  return inSeason.length ? inSeason : STATE.boards.filter(b => b.season == null);
}

/** The board to open on a cold load: first league in LEAGUE_ORDER that has a
 *  board, preferring a Forwards / All-Situations one (the card view a coach
 *  lands on). Falls back through position and finally to the manifest's own
 *  first entry, so an unusual manifest still boots rather than showing the
 *  error panel. */
function pickDefaultBoard(boards){
  for(const lg of LEAGUE_ORDER){
    const b = boards.find(x => x.league === lg && x.position === 'F' && x.manpower === 'AS')
           || boards.find(x => x.league === lg && x.position === 'F')
           || boards.find(x => x.league === lg);
    if(b) return b;
  }
  return boards[0];
}

/** Resolve a deep link from the query string, e.g.
 *    board_app.html?league=NCAA&pos=F&mp=AS&season=2025-26&player=368
 *  This is the gateway the simplified pre-game reports link into: a "Player to
 *  Watch" in the PDF opens straight onto that player's card.
 *
 *  Deliberately forgiving in one direction only. Anything missing or unknown
 *  falls back to the normal cold-load default (never an error panel -- a coach
 *  following a link from a months-old report must still land on a working
 *  page). But `season` is NOT coerced to the newest season if it's absent from
 *  the manifest: the whole point of putting the season in the link is that the
 *  card shown is the one the report was built from, so a link to a season we no
 *  longer export gets the default board plus a visible notice (see boot()),
 *  never a different season's numbers presented as if they were that one. */
function parseDeepLink(){
  const q = new URLSearchParams(location.search);
  const get = (...names) => {
    for(const n of names){ const v = q.get(n); if(v) return v; }
    return null;
  };
  const playerRaw = get('player', 'playerId', 'player_key');
  const playerId = playerRaw != null && /^\d+$/.test(playerRaw) ? +playerRaw : null;
  // league / pos / mp are upper-cased: the report generator always emits them
  // that way, but a hand-typed or hand-edited link shouldn't silently miss the
  // board and fall back to the default with no explanation.
  const up = v => v ? v.toUpperCase() : null;
  const league = up(get('league')), pos = up(get('pos', 'position')),
        mp = up(get('mp', 'manpower')), season = get('season');
  if(!league && !pos && !mp && !season && playerId == null) return null;
  return {league, pos, mp, season, playerId, view: get('view')};
}

/** render whichever view is active. */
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
/** Min TOI has a per-weight-set HARD FLOOR: a coach can
 *  raise the qualification bar but never drop it below what the model
 *  considers a meaningful sample for that manpower (e.g. PP/SH minutes are
 *  scarce, so their floor is much lower than AS/ES's). Clamped here, not just
 *  via the <input min> attribute, since a typed value can bypass that. */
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

/** Reveal an area that's currently dormant (no weighted metric, hidden by
 *  default -- see controls.js drawControls) so the coach can browse its own
 *  "+ add metric" candidate list, e.g. adding a Power play area to an ES
 *  board. Adds no weight by itself -- just makes the section visible. */
function addArea(fam){ if(!fam) return; STATE.extraFamilies.add(fam); drawControls(); draw(); }

/** Discard any weight/gate tuning and restore the weight set's shipped defaults. */
function resetDefaults(){
  const d = STATE.data;
  d.metrics.forEach(m => { STATE.weights[m.code] = m.default_weight || 0; });
  const g = d.weight_set.gates;
  STATE.gates = {minToi:Math.round(g.min_toi_minutes), minGames:g.min_games, minCohort:g.min_cohort_size, birthYear:'all', classYear:'all',
    // PP/SH floors for PP/SH-sourced metrics (model.js clearsManpower).
    // Fixed, not slider-driven: they mirror core.qualification_gate so the
    // client cannot drift from the DB's own percentile population.
    ppMinToi:g.pp_min_toi_minutes ?? 0, ppMinGames:g.pp_min_games ?? 0,
    shMinToi:g.sh_min_toi_minutes ?? 0, shMinGames:g.sh_min_games ?? 0};
  STATE.extraFamilies = new Set();
  drawControls(); draw();
}
function openCard(id){ STATE.playerId = id; $('playerSel').value = id; setView('cards'); preloadClipsForCurrentPlayer(); }

/** Resync the on-screen controls (view toggle, rank-by select, player select)
 *  from STATE and redraw. Used after loading a saved preset, which mutates
 *  STATE directly rather than going through setView/etc. */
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

/** Render the current card or rankings table to a PDF and download it
 *  (html2pdf.js, loaded via <script> in board_app.html -- global `html2pdf`).
 *  Swaps in the light print palette for the capture only (dark backgrounds
 *  waste ink and don't read well printed), via the same tokens @media print
 *  uses, then reverts once the file is saved. */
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
// Remembers whether the Rankings filter panel is expanded across the redraw
// that every gate change triggers. Deliberately does NOT call draw() -- it is
// pure UI state, and redrawing from inside the element's own ontoggle would
// destroy the element mid-event.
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

// ---- data loading ----
// Try a filename at the site root first (Worker), then dev locations. Each
// attempt is capped (AbortController) so a stalled connection -- a real
// possibility on a coach's phone at a rink -- can't hang the fetch forever;
// without this, switchBoard's setSelectorsBusy(true) would never reach its
// `finally`, leaving the league/position selects permanently disabled.
async function fetchFirst(file){
  for(const p of ['/' + file, '../data/exports/' + file, 'data/exports/' + file, file]){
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

// Guards against a real race: the league/position <select>s bind onchange
// closures over the CURRENT board's league/position (renderLeaguePosSel),
// refreshed only once the next board finishes loading. Firing a second
// change (e.g. league, then position) before that fetch resolves would fire
// against the STALE closure and silently load the wrong league's board.
// Disabling the selects for the duration of any in-flight load closes that
// window -- caught in testing the league/position split.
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

/** Switch season, holding league / position / manpower / player steady where
 *  the target season has them. A season change is "same lens, different year":
 *  the roster differs (graduations, transfers), so the player is kept only if
 *  he actually has data that season -- initApp's preferPlayerId already handles
 *  that, falling back to the default player when he doesn't. */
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

/** Switch manpower (AS/ES/PP/SH) for the CURRENT position, keeping the same
 *  player selected -- the card's AS/ES/PP/SH pills (cards.js) call this, not
 *  switchBoard, because a manpower change is "same player, different lens,"
 *  not "different roster" the way a position change is. player_key (the
 *  export's player `id`) is stable across every board for a position, so the
 *  lookup in initApp's preferPlayerId just works when the player has data at
 *  the target manpower; if he doesn't (e.g. never played PP), initApp falls
 *  back to its normal default-player logic. */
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

/** League and position are two independent selects (split out --
 *  previously one dropdown listing every (league, position) combo, e.g. "OHL
 *  Defensemen", which got unwieldy as leagues were added and doesn't scale to
 *  the coming CHL merge). Manpower (AS/ES/PP/SH) is still chosen via the
 *  card's pills (switchManpower), not either of these. Changing league keeps
 *  the current position if that league has it, else falls back to its first
 *  available position; either change then loads that combo's AS board (the
 *  composite/default view), or its first board if no AS board exists. Only
 *  Forwards/Defensemen exist today (goalies not yet built, the design notes) --
 *  the position list is driven entirely by what boards.json actually has, so
 *  goalies will appear here automatically once that board ships, no code
 *  change needed. */
function renderLeaguePosSel(){
  const ls = $('leagueSel'), ps = $('posSel'), ss = $('seasonSel');
  if(!STATE.boards){ ls.style.display = 'none'; ps.style.display = 'none'; if(ss) ss.style.display = 'none'; return; }
  const curLeague = STATE.data.weight_set.league, curPos = STATE.data.weight_set.position;
  // League and position are offered from THIS season's boards only -- a league
  // we ingested in 2025-26 but not yet in 2026-27 must not appear on the
  // 2026-27 season and then fail to load.
  const pool = boardsInSeason();

  const leagues = [...new Set(pool.map(b => b.league))]
    .sort((a, b) => leagueRank(a) - leagueRank(b) || a.localeCompare(b));
  ls.style.display = leagues.length < 2 ? 'none' : '';
  ls.innerHTML = leagues.map(lg => `<option value="${esc(lg)}"${lg === curLeague ? ' selected' : ''}>${esc(lg)}</option>`).join('');

  const positions = [...new Map(pool.filter(b => b.league === curLeague).map(b => [b.position, b])).values()];
  ps.style.display = positions.length < 2 ? 'none' : '';
  ps.innerHTML = positions.map(b => `<option value="${b.position}"${b.position === curPos ? ' selected' : ''}>${esc(b.position_label || b.position)}</option>`).join('');

  // Season select. Hidden while only one season is exported (true through the
  // only 2025-26 is loaded) and appears on its own the day a second season's boards
  // land -- same self-populating pattern as junior.html's season pills.
  if(ss){
    const seasons = STATE.seasons && STATE.seasons.length
      ? STATE.seasons
      : [...new Set(STATE.boards.map(b => b.season).filter(Boolean))].sort().reverse();
    ss.style.display = seasons.length < 2 ? 'none' : '';
    ss.innerHTML = seasons.map(s => `<option value="${esc(s)}"${s === STATE.season ? ' selected' : ''}>${esc(s)}</option>`).join('');
    ss.onchange = () => switchSeason(ss.value);

    // A past season's own stats never change, but the POPULATION it's ranked
    // against can still grow as player-identity resolution keeps running
    // league-wide -- a newly-matched player can land in an older season too.
    // So a rank here can move slightly over time with no change in anyone's
    // actual play. Shown only when viewing a season other than the latest.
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

/** Rebuild the #playerSel option list, filtered by a case-insensitive substring
 *  match on name (from the search box). Keeps the current selection if it's
 *  still in the filtered list; otherwise falls to the first match and redraws
 *  the card, so typing a name jumps straight to it. */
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
    // preloadClipsForCurrentPlayer(), NOT a bare draw(). Two reasons, both of
    // which produced a real bug:
    //   1. draw() only repaints the CARD. The weight rows in the controls
    //      panel carry their own play buttons (controls.js rowVideoAffordance)
    //      and bake the player id into onclick at render time, so leaving them
    //      unrepainted keeps firing openClip() with the OLD player id.
    //   2. The newly-matched player may be on a different TEAM, and clip
    //      catalogs are cached per (league, position, team) -- without the
    //      preload his slice may not be loaded at all, so hasClips() is false
    //      and the icons silently disappear.
    // preloadClipsForCurrentPlayer() fixes both: it loads the right slice and
    // its callback runs drawControls() + draw(). The callback fires
    // synchronously when the slice is already cached, so this is not a
    // regression in responsiveness. Matches what #playerSel.onchange already
    // does -- which is exactly why picking from the dropdown worked while
    // typing in the search box did not.
    preloadClipsForCurrentPlayer();
  }
}

/** Rebuild the #rankBy option list (overall rating, each area, then every
 *  metric), filtered by a case-insensitive substring match on the search box
 *  (against area names and metric names/short names) -- same pattern as
 *  renderPlayerOptions above. Added: with 180+ metrics on some
 *  boards now (the AS candidate sweep), scrolling one long native <select>
 *  to find a specific ranking stopped being practical. Only areas that
 *  actually have a metric on THIS board are offered -- e.g. a pure ES board
 *  has no metric that ever classifies as "Power play" (see _coach_family's
 *  PP/SH-blend rule in the export step), so offering it here would rank
 *  by an empty, meaningless area. Keeps the current selection if it's still
 *  in the filtered list; otherwise falls to the first match and redraws. */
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

/** Find a player's row in the CURRENT rankings table and scroll to it,
 *  pulsing a highlight -- separate from #rankSearch above, which filters
 *  which METRIC to rank by, not which player's row to find. Added
 *  after that distinction wasn't obvious at a glance: typing a name into the
 *  metric-search box does nothing, because it isn't matching against names.
 *  Case-insensitive substring match on data-pname (set in rankings.js); the
 *  table itself is never filtered or re-sorted by this, only scrolled to. */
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
  // Fades on its own after a few seconds so it doesn't stay stuck looking
  // "selected" if the coach then scrolls away or clicks elsewhere.
  clearTimeout(rankFindTimer);
  rankFindTimer = setTimeout(() => match.classList.remove('found'), 4000);
}

// Board JSON ships `raw` as a POSITIONAL array aligned to data.metrics[],
// not a {code: value} dict (added to shrink the export --
// board_30 2024-25 went 13.36 MB -> 2.83 MB; most of that 10.64 MB was the
// same ~219 metric-code strings re-spelled once per player). Decoded back
// to a dict in exactly this one place so every downstream read
// (model.js, cards.js, rankings.js) keeps using p.raw[code] unchanged --
// see the "RESOLVE BY METRIC CODE, NEVER BY INDEX" note in
// deliver/the export step for why the positional form is only ever
// safe within the one file it came from. `raw_encoding` guards a stale or
// old-shaped cached board from being silently misread as an array.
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

/** (Re)initialize the app for a freshly loaded board. Resets per-board state so
 *  switching Forwards <-> Defensemen never mixes metric sets. */
function initApp(data, preferPlayerId){
  decodeArrayRaw(data);
  STATE.data = data; STATE.byCode = {}; STATE.weights = {}; STATE.rankKey = '__rating';
  // Two different players can share a name (e.g. two "Cole Miller"s on
  // different teams) -- disambiguate with the team in parens wherever a
  // name collides within this board's own player list. `name` itself is
  // left untouched since lookups (default-player match, PDF filename) key
  // off it; `display` is render-only.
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
    // PP/SH floors for PP/SH-sourced metrics (model.js clearsManpower).
    // Fixed, not slider-driven: they mirror core.qualification_gate so the
    // client cannot drift from the DB's own percentile population.
    ppMinToi:g.pp_min_toi_minutes ?? 0, ppMinGames:g.pp_min_games ?? 0,
    shMinToi:g.sh_min_toi_minutes ?? 0, shMinGames:g.sh_min_games ?? 0};

  // A manpower-pill switch (switchManpower) passes the CURRENT player's id so
  // the card stays on the same guy across AS/ES/PP/SH -- player_key is stable
  // across boards. Only honored if he actually has data at this manpower
  // (e.g. not every forward plays PP); otherwise fall back to the normal
  // default-player pick, same as a fresh board load.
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

/** Clip catalog is split by (league, position, team) and lazy-loaded per
 *  player (see video.js) -- video icons only exist once THIS player's slice
 *  lands, so re-render once it's in rather than silently waiting for the
 *  next board/player switch. league+position are stable for the whole
 *  board; only team varies as the coach switches players. */
function preloadClipsForCurrentPlayer(){
  const d = STATE.data;
  const p = d.players.find(x => x.id === STATE.playerId);
  preloadClips(d.weight_set.league, d.weight_set.position, p?.team, d.season,
    () => { drawControls(); draw(); });
}

window.openClip = (playerId, metricCode, metricLabel) => {
  const d = STATE.data;
  const p = d.players.find(x => x.id === playerId);
  // Jersey number + name in the modal header so a coach watching the clip
  // knows which player to actually look for on the ice.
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

/** Show a dismissible notice above the board. Used when a deep link couldn't be
 *  honored exactly, so the coach is told rather than shown a different card
 *  than the one he clicked through to. */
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
    // Default season: newest exported. A deep link's season wins when we still
    // export it (that's the point of carrying it); when we don't, fall back and
    // SAY SO -- silently showing another season under a link that named one is
    // exactly the "precise-looking but not real" failure we're guarding against.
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
        // A link naming a player we couldn't find on the resolved board (he
        // graduated, changed position group, or has no data that season) lands
        // on the default player -- flag it rather than quietly showing the
        // wrong man's card under his teammate's link.
        else if(link && link.playerId != null && STATE.playerId !== link.playerId){
          showNotice('That player has no card on this board, showing the default player instead.');
        }
        return;
      }
    }
  }
  // No manifest -> the error panel's manual file picker. There used to be a
  // `loadBoard('board_10.json')` attempt here; weight set 10 was superseded
  // long ago (ids moved 10 -> 27/30) so it could never succeed, and board files
  // are now named per season anyway, which makes guessing a filename pointless.
  // boards.json is required: the season dimension only exists there.
  showError(['boards.json']);
}

boot();
