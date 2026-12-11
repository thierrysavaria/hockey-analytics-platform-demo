// Classic-script copy of the video-button note from js/video.js, for pages that are not ES modules
// (so they also open from disk). The button only shows a note; no video exists in the demo.
(function(){
  var TEXT = 'Pulls up video on the real website', tip = null, pinned = null;
  function ensure(){ if(tip) return tip; tip = document.createElement('div'); tip.className = 'clip-tip';
    tip.setAttribute('role', 'tooltip'); tip.textContent = TEXT; document.body.appendChild(tip); return tip; }
  function show(b){ var t = ensure(); t.classList.add('on'); var r = b.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    t.style.top = (r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8) + 'px'; }
  function hide(){ if(tip) tip.classList.remove('on'); pinned = null; }
  function tgt(e){ return e.target.closest && e.target.closest('.clip-demo'); }
  document.addEventListener('mouseover', function(e){ var b = tgt(e); if(b) show(b); });
  document.addEventListener('mouseout', function(e){ if(tgt(e) && !pinned) hide(); });
  document.addEventListener('focusin', function(e){ var b = tgt(e); if(b) show(b); });
  document.addEventListener('focusout', function(e){ if(tgt(e)) hide(); });
  document.addEventListener('click', function(e){ var b = tgt(e); if(b){ e.stopPropagation(); pinned = b; show(b); } else if(pinned) hide(); }, true);
  window.addEventListener('scroll', hide, true);
})();
