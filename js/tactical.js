// Tactical analysis report (fake data). Classic script so it opens from disk.
(function(){
  'use strict';
  var D = window.DEMO_TACTICAL, $ = function(i){ return document.getElementById(i); };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var f = function(v, n){ return Number(v).toFixed(n == null ? 1 : n); };
  if(!D){ $('out').textContent = 'data/pages/tactical.js did not load.'; return; }
  var F = D.focus, A = D.league_avg, n = D.teams.length, h = '';
  $('sub').textContent = 'Season ' + D.season + ' · ' + n + ' teams · invented data';

  h += '<div class="callout"><b>What this says</b><ul>' + D.findings.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';

  h += '<h2 class="pg">League ranking by chance quality</h2><p class="help">Every team ranked by expected goals per shot (xG per shot). ' + esc(F) + ' is highlighted so you can see where it sits against the rest of the league.</p>';
  var mx = Math.max.apply(null, D.teams.map(function(r){ return r.xg_shot; }));
  h += '<div class="panel"><div class="bars">' + D.teams.map(function(r){
    return '<div class="bar"><span class="lab" style="' + (r.team === F ? 'font-weight:700;color:var(--ink)' : '') + '">' + r.rank + '. ' + esc(r.team) + '</span><span class="trk"><span class="fil" style="width:' + (100 * r.xg_shot / mx) + '%;' + (r.team === F ? 'background:var(--scarlet)' : '') + '"></span></span><span class="val">' + f(r.xg_shot, 3) + '</span></div>'; }).join('') + '</div></div>';

  h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Rank</th><th>Team</th><th class="num">xG/shot</th><th class="num">Rush xG/shot</th><th class="num">In-zone xG/shot</th><th class="num">Rush %</th><th class="num">In-zone %</th><th class="num">Att. shots/game</th></tr></thead><tbody>' +
    D.teams.map(function(r){ return '<tr class="' + (r.team === F ? 'focus-row' : '') + '"><td>' + r.rank + '</td><td>' + esc(r.team) + '</td><td class="num">' + f(r.xg_shot, 3) + '</td><td class="num">' + f(r.rush_xg, 3) + '</td><td class="num">' + f(r.izo_xg, 3) +
      '</td><td class="num">' + f(r.rush_pct) + '</td><td class="num">' + f(r.izo_pct) + '</td><td class="num">' + f(r.att_gm) + '</td></tr>'; }).join('') +
    '<tr><td></td><td><i>League average</i></td><td class="num">' + f(A.xg_shot, 3) + '</td><td class="num">' + f(A.rush_xg, 3) + '</td><td class="num">' + f(A.izo_xg, 3) + '</td><td class="num">' + f(A.rush_pct) + '</td><td class="num">' + f(A.izo_pct) + '</td><td class="num">' + f(A.att_gm) + '</td></tr>' +
    '</tbody></table></div>';

  h += '<h2 class="pg">Play types</h2><p class="help">The real report ranks the league\'s actual play types. Here they are three placeholders, so the layout is visible without the findings.</p>';
  h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Play</th><th class="num">League xG/shot</th><th class="num">League share of shots</th><th class="num">' + esc(F) + ' xG/shot</th><th class="num">' + esc(F) + ' league rank</th><th>Video</th></tr></thead><tbody>' +
    D.plays.map(function(p){ return '<tr><td>' + esc(p.play) + '</td><td class="num">' + f(p.league_xg_shot, 3) + '</td><td class="num">' + f(p.league_share, 0) + '%</td><td class="num">' + f(p.focus_xg_shot, 3) + '</td><td class="num">' + p.focus_rank + ' of ' + n +
      '</td><td><button type="button" class="clip-icon clip-demo" aria-label="Video: pulls up video on the real website">&#9654;</button></td></tr>'; }).join('') + '</tbody></table></div>';
  h += '<p class="note">Invented data. The real report tags every shot with the play that created it and scores chances with an expected-goals model.</p>';
  $('out').innerHTML = h;
})();
