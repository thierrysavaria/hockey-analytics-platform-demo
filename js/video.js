// Video-clip integration, demo version: the button is inert and explains itself on hover.

const TIP_TEXT = 'Pulls up video on the real website';

export function teamSlug(name){
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function preloadClips(league, position, team, season, onReady){
  if(typeof onReady === 'function') onReady();
}

export function hasClips(league, position, team, season, playerId, metricCode){
  return true;
}

export function isComposite(league, position, team, season, metricCode){
  return false;
}

export function videoAffordance(league, position, team, season, playerId, code, name, shortName){
  return `<button type="button" class="clip-icon clip-demo" aria-label="Video: ${TIP_TEXT.toLowerCase()}">&#9654;</button>`;
}

export function openClipModal(league, position, team, season, playerId, metricCode, metricLabel, playerLabel){
}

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
