// Video-clip integration — DEMO VERSION.
//
// In the production app this module turns any metric on a player card into a
// video playlist: it loads a per-team clip catalog, draws a ▶ button next to
// each metric that has clips behind it, and opens a dialog that assembles the
// selected events into a playlist in the data provider's own video tool.
//
// None of that can ship here. The clip catalogs are provider-licensed event
// data and the playlist dialog talks to authenticated provider endpoints. So
// this file keeps the module's public contract (same exports, same signatures,
// which lets cards.js, controls.js and main.js stay byte-for-byte identical to
// production) and replaces the behavior with a placeholder: the ▶ button is
// drawn exactly where production draws it, and hovering (or tapping, or
// keyboard-focusing) it explains that the real site would open the video.

const TIP_TEXT = 'Pulls up video on the real website';

/** Team name -> catalog slug. Pure string handling; callers' cache keys use it. */
export function teamSlug(name){
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Production: fetches the clip catalog slice for this team/season, then calls
 *  onReady() so the card can redraw with its ▶ buttons. Demo: there is no
 *  catalog, so report "ready" immediately. */
export function preloadClips(league, position, team, season, onReady){
  if(typeof onReady === 'function') onReady();
}

/** Demo: every metric is shown as if it had clips behind it. */
export function hasClips(league, position, team, season, playerId, metricCode){
  return true;
}

/** Demo: no composite metrics, so no composite-specific button style. */
export function isComposite(league, position, team, season, metricCode){
  return false;
}

/** The ▶ button. Same class and placement as production, so the existing
 *  .clip-icon styles (size, tap target, hover tint) apply unchanged. */
export function videoAffordance(league, position, team, season, playerId, code, name, shortName){
  return `<button type="button" class="clip-icon clip-demo" aria-label="Video: ${TIP_TEXT.toLowerCase()}">&#9654;</button>`;
}

/** Demo: the button only shows the note; nothing opens. */
export function openClipModal(league, position, team, season, playerId, metricCode, metricLabel, playerLabel){
}

// ---- hover / tap / focus note ------------------------------------------------
// One floating element shared by every button. It is positioned from the
// button's own bounding box and appended to <body>, rather than being a CSS
// pseudo-element on the button, because the metric rows clip their overflow
// (text-overflow: ellipsis) and would cut a pseudo-element tooltip off.
let tip = null, pinned = null;

function ensureTip(){
  if(tip) return tip;
  tip = document.createElement('div');
  tip.className = 'clip-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = TIP_TEXT;
  document.body.appendChild(tip);
  return tip;
}

function showTip(btn){
  const t = ensureTip();
  t.classList.add('on');
  const r = btn.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const above = r.top - h - 8 >= 8;                    // flip below if no room above
  t.style.left = left + 'px';
  t.style.top = (above ? r.top - h - 8 : r.bottom + 8) + 'px';
}

function hideTip(){ if(tip) tip.classList.remove('on'); pinned = null; }

if(typeof document !== 'undefined'){
  const target = e => e.target.closest && e.target.closest('.clip-demo');
  document.addEventListener('mouseover', e => { const b = target(e); if(b) showTip(b); });
  document.addEventListener('mouseout',  e => { if(target(e) && !pinned) hideTip(); });
  document.addEventListener('focusin',   e => { const b = target(e); if(b) showTip(b); });
  document.addEventListener('focusout',  e => { if(target(e)) hideTip(); });
  // Touch screens have no hover: a tap pins the note until the next tap elsewhere.
  document.addEventListener('click', e => {
    const b = target(e);
    if(b){ e.stopPropagation(); pinned = b; showTip(b); }
    else if(pinned) hideTip();
  }, true);
  window.addEventListener('scroll', hideTip, true);
}
