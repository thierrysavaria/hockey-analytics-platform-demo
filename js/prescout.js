// Pre-scout dashboard (fake data). Classic script so it opens from disk.
(function(){
  'use strict';
  var D = window.DEMO_PRESCOUT, $ = function(i){ return document.getElementById(i); };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var f = function(v, n){ return Number(v).toFixed(n == null ? 1 : n); };

  function bars(rows, maxv){
    return '<div class="bars">' + rows.map(function(r){
      return '<div class="bar"><span class="lab">' + esc(r.lab) + '</span><span class="trk"><span class="fil" style="width:' +
        Math.min(100, 100 * r.v / maxv) + '%"></span></span><span class="val">' + esc(r.txt) + '</span></div>'; }).join('') + '</div>';
  }
  // Offensive-zone rink (shared drawing in rink.js): goal line on the right, blue line on the left.
  function rink(shots){
    var R = window.DemoRink, s = R.open('Shot map, offensive zone');
    shots.slice().sort(function(p, q){ return q[2] - p[2]; }).forEach(function(p){
      var col = p[2] >= .15 ? '#B5532E' : p[2] >= .07 ? '#D9A441' : '#0E7C7B';
      s += '<circle cx="' + R.X(p[0]) + '" cy="' + R.Y(p[1]) + '" r="' + (2.6 + Math.sqrt(p[2]) * 15).toFixed(1) + '" fill="' + col + '" fill-opacity=".5" stroke="' + col + '" stroke-width="1"/>';
    });
    return s + R.close() + '<div class="legendrow"><span><i class="swatch" style="background:#B5532E"></i>xG 0.15 or more</span>' +
      '<span><i class="swatch" style="background:#D9A441"></i>0.07 to 0.15</span><span><i class="swatch" style="background:#0E7C7B"></i>under 0.07</span>' +
      '<span>Circle size grows with xG. Dashed area = high-danger zone.</span></div>';
  }

  function render(name){
    var t = D.teams.filter(function(x){ return x.team === name; })[0], focus = name === D.focus;
    var h = '<div class="stats">' +
      kpi('Record', t.record, 'W-L-OTL, ' + t.gp + ' GP') + kpi('xG for per 60', f(t.xgf60, 2), 'even strength') +
      kpi('xG against per 60', f(t.xga60, 2), 'even strength') + kpi('ES xG share', f(t.xg_share) + '%', 'above 50 is better') +
      kpi('xG per shot', f(t.xg_shot, 3), 'all attempts') + kpi('Attempts per game', f(t.att_gm), 'even strength') + '</div>';

    h += '<h2 class="pg">Chance sources: off the rush vs in-zone</h2><p class="help">How many of each team\'s shot attempts start off the rush and how many come from sustained play in the offensive zone, and how dangerous each type of chance is.</p>';
    h += '<div class="grid2"><div class="panel"><h3>Share of shot attempts</h3>' + bars(t.structure.map(function(s){ return {lab: s.label, v: s.shot_pct, txt: f(s.shot_pct) + '%'}; }), 100) + '</div>' +
         '<div class="panel"><h3>xG per shot</h3>' + bars(t.structure.map(function(s){ return {lab: s.label, v: s.xg_shot, txt: f(s.xg_shot, 3)}; }), 0.14) + '</div></div>';

    h += '<h2 class="pg">Where the shots come from</h2><p class="help">Every attempt this season mapped to the offensive zone. The table puts numbers on the same picture.</p>';
    h += '<div class="grid2"><div>' + rink(t.shots) + '</div><div class="pg-wrap"><table class="pg-table"><thead><tr><th>Zone</th><th class="num">Share of shots</th><th class="num">xG per shot</th></tr></thead><tbody>' +
      t.zones.map(function(z){ return '<tr><td>' + esc(z.zone) + '</td><td class="num">' + f(z.shot_pct) + '%</td><td class="num">' + f(z.xg_shot, 3) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';

    h += '<h2 class="pg">Signature plays</h2><p class="help">The three plays this team gets the most expected goals from. Video clips open on the real website.</p>';
    h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Play</th><th class="num">Shots</th><th class="num">xG</th><th class="num">Goals</th><th class="num">xG per shot</th><th class="num">Share of xG</th><th>Video</th></tr></thead><tbody>' +
      t.signature.slice(0, 3).map(function(s, i){ return '<tr><td>Play type ' + (i + 1) + '</td><td class="num">' + s.shots + '</td><td class="num">' + f(s.xg, 1) + '</td><td class="num">' + s.goals +
        '</td><td class="num">' + f(s.xg_shot, 3) + '</td><td class="num">' + f(s.xg_pct, 0) + '%</td><td><button type="button" class="clip-icon clip-demo" aria-label="Video: pulls up video on the real website">&#9654;</button></td></tr>'; }).join('') + '</tbody></table></div>';

    h += '<h2 class="pg">Last five head-to-head vs ' + esc(D.focus) + '</h2>';
    if(focus){ h += '<p class="help">This is our own team, so there is no head-to-head to show. Pick an opponent above.</p>'; }
    else if(!t.h2h_ok){
      h += '<p class="help">Not enough meetings. A window of fewer than ' + D.min_meetings + ' games is not shown, so a coach never reads a two-game sample as a trend (' + t.h2h.length + ' meeting' + (t.h2h.length === 1 ? '' : 's') + ' so far).</p>';
    } else {
      var w = t.h2h.filter(function(g){ return g.gf > g.ga; }).length;
      var sf = 0, sa = 0; t.h2h.forEach(function(g){ sf += g.xgf; sa += g.xga; });
      h += '<p class="help">' + esc(D.focus) + ' went ' + w + '-' + (t.h2h.length - w) + ' in the last five. Combined xG ' + f(sf, 1) + ' to ' + f(sa, 1) + '.</p>';
      h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Date</th><th>Result</th><th class="num">xG for</th><th class="num">xG against</th><th class="num">ES xG share</th></tr></thead><tbody>' +
        t.h2h.map(function(g){ return '<tr><td>' + esc(g.date) + '</td><td><span class="badge ' + (g.gf > g.ga ? 'W' : 'L') + '">' + (g.gf > g.ga ? 'W' : 'L') + '</span> ' + g.gf + '-' + g.ga + (g.ot ? ' (OT)' : '') +
          '</td><td class="num">' + f(g.xgf, 2) + '</td><td class="num">' + f(g.xga, 2) + '</td><td class="num">' + f(g.share) + '%</td></tr>'; }).join('') + '</tbody></table></div>';
    }

    h += '<h2 class="pg">Players to watch</h2><p class="help">Top five skaters on the current roster by points. Names open the player card.</p>';
    h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>#</th><th>Player</th><th>Pos</th><th>Yr</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th></tr></thead><tbody>' +
      t.watch.map(function(p){ return '<tr><td>' + esc(p.num) + '</td><td class="nm"><a class="cardlink" href="../' + esc(p.card) + '">' + esc(p.name) + '</a></td><td>' + esc(p.pos) + '</td><td>' + esc(p.yr || '') + '</td><td class="num">' + p.gp + '</td><td class="num">' + p.g + '</td><td class="num">' + p.a + '</td></tr>'; }).join('') + '</tbody></table></div>';
    $('out').innerHTML = h;
  }
  function kpi(l, v, s){ return '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>'; }

  if(!D){ $('out').textContent = 'data/pages/prescout.js did not load.'; return; }
  $('sub').textContent = 'Season ' + D.season + ' · ' + D.teams.length + ' teams · invented data';
  var opps = D.teams.filter(function(t){ return t.team !== D.focus; }).sort(function(a, b){ return a.team.localeCompare(b.team); });
  $('teamSel').innerHTML = opps.map(function(t){ return '<option>' + esc(t.team) + '</option>'; }).join('') + '<option>' + esc(D.focus) + ' (our team)</option>';
  var q = (location.hash || '').slice(1); if(q) { var m = opps.filter(function(t){ return t.team === decodeURIComponent(q); })[0]; if(m) $('teamSel').value = m.team; }
  $('teamSel').onchange = function(e){ render(e.target.value.replace(' (our team)', '')); };
  render($('teamSel').value.replace(' (our team)', ''));
})();
