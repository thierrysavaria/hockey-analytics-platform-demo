// Post-game reports (fake data). One page: a sidebar of games and the selected report on the right.
// A report can be linked directly with postgame.html#game=<n>.
(function(){
  'use strict';
  var D = window.DEMO_POSTGAME, $ = function(i){ return document.getElementById(i); };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var f = function(v, n){ return Number(v).toFixed(n == null ? 1 : n); };
  if(!D){ $('view').textContent = 'data/pages/postgame.js did not load.'; return; }
  var S = {sel: null, filter: 'all', q: ''}, G = D.games;
  var US = D.team.split(' ').pop();
  var MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var pd = function(s){ var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]); };
  var clip = '<button type="button" class="clip-icon clip-demo" aria-label="Video: pulls up video on the real website">&#9654;</button>';
  var gsStyle = function(v){ return v >= 65 ? 'background:var(--good-bg);color:var(--good)' : v <= 35 ? 'background:rgba(233,72,74,.15);color:var(--scarlet)' : 'background:var(--surface-2);color:var(--ink-2)'; };
  var clock = function(t){ var m = Math.floor(t % 20), s = Math.floor((t % 20 - m) * 60); var per = t < 20 ? 1 : t < 40 ? 2 : t < 60 ? 3 : 'OT'; return (per === 'OT' ? 'OT ' : 'P' + per + ' ') + m + ':' + (s < 10 ? '0' : '') + s; };
  var nm = function(id){ var n = D.names[id]; return n ? n[0] : '?'; };

  var rec = (function(){ var w = 0, l = 0, o = 0; G.forEach(function(g){ if(g.gf > g.ga) w++; else if(g.ot) o++; else l++; }); return w + '-' + l + '-' + o; })();
  $('sub').textContent = D.team + ' · ' + D.season + ' · record ' + rec + ' (W-L-OTL) · ' + G.length + ' reports';

  function chips(){
    $('chips').innerHTML = ['all', 'W', 'L'].map(function(k){ return '<button class="pill" aria-pressed="' + (S.filter === k) + '" data-k="' + k + '">' + (k === 'all' ? 'All' : k === 'W' ? 'Wins' : 'Losses') + '</button>'; }).join('');
    Array.prototype.forEach.call($('chips').querySelectorAll('button'), function(b){ b.onclick = function(){ S.filter = b.dataset.k; chips(); list(); }; });
  }
  function trend(){
    var n = G.length, w = 280, h = 70, pts = G.map(function(g, i){ return [10 + i * (w - 20) / (n - 1), h - 6 - (g.es_xg_pct - 30) / 40 * (h - 12), g]; });
    var s = '<line x1="0" x2="' + w + '" y1="' + (h - 6 - 20 / 40 * (h - 12)) + '" y2="' + (h - 6 - 20 / 40 * (h - 12)) + '" stroke="var(--rule)" stroke-dasharray="3 3"/>';
    s += '<polyline fill="none" stroke="var(--ink-3)" stroke-width="1" points="' + pts.map(function(p){ return p[0] + ',' + p[1]; }).join(' ') + '"/>';
    pts.forEach(function(p){ s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (p[2].n === S.sel ? 4.5 : 3) + '" fill="' + (p[2].gf > p[2].ga ? 'var(--good)' : 'var(--scarlet)') + '"><title>' + pd(p[2].date) + ' vs ' + esc(p[2].opp) + ': ' + f(p[2].es_xg_pct) + '%</title></circle>'; });
    $('trend').innerHTML = s;
  }
  function list(){
    var q = S.q.toLowerCase();
    var rows = G.filter(function(g){ return (S.filter === 'all' || g.result === S.filter) && (!q || (g.opp + ' ' + g.date + ' ' + pd(g.date)).toLowerCase().indexOf(q) >= 0); }).sort(function(a, b){ return b.date.localeCompare(a.date); });
    $('list').innerHTML = rows.length ? rows.map(function(g){
      return '<button class="gitem" data-n="' + g.n + '" aria-current="' + (g.n === S.sel) + '"><div class="t"><span>' + (g.home ? 'vs' : 'at') + ' ' + esc(g.opp) + '</span><span><span class="badge ' + g.result + '">' + g.result + '</span> ' + g.gf + '-' + g.ga + (g.ot ? ' OT' : '') + '</span></div>' +
        '<div class="d">' + pd(g.date) + ' · ES xG share ' + f(g.es_xg_pct) + '% · ' + esc(g.luck) + '</div></button>'; }).join('') : '<div class="note">No games match.</div>';
    Array.prototype.forEach.call($('list').querySelectorAll('.gitem'), function(b){ b.onclick = function(){ select(+b.dataset.n, true); }; });
  }

  function rinkSvg(shots, label){
    var R = window.DemoRink, s = R.open(label);
    shots.slice().sort(function(a, b){ return b.xg - a.xg; }).forEach(function(p){
      var x = R.X(p.x), y = R.Y(p.y);
      if(p.goal) return;
      if(p.kind === 'blocked') s += '<path d="M' + (x - 3) + ' ' + (y - 3) + ' l6 6 m0 -6 l-6 6" stroke="var(--rk-board)" stroke-width="1.3" fill="none"/>';
      else s += '<circle cx="' + x + '" cy="' + y + '" r="' + (2.6 + Math.sqrt(p.xg) * 15).toFixed(1) + '" fill="' + (p.kind === 'sog' ? '#0E7C7B' : 'none') + '" fill-opacity=".5" stroke="#0E7C7B" stroke-width="1.1"><title>' + (p.kind === 'sog' ? 'On goal' : 'Missed') + ', xG ' + f(p.xg, 2) + '</title></circle>';
    });
    shots.forEach(function(p){
      if(p.goal) s += '<circle cx="' + R.X(p.x) + '" cy="' + R.Y(p.y) + '" r="' + (4.5 + Math.sqrt(p.xg) * 12).toFixed(1) + '" fill="#B5532E" stroke="#fff" stroke-width="1.5"><title>Goal, xG ' + f(p.xg, 2) + '</title></circle>';
    });
    return s + R.close();
  }
  function flowSvg(g){
    var W = 640, H = 190, L = 34, B = 22, maxT = g.ot ? 65 : 60, mx = 0, cum = {us: 0, them: 0}, pts = {us: [[0, 0]], them: [[0, 0]]};
    g.shots.forEach(function(s){ cum[s.side] += s.xg; pts[s.side].push([s.t, cum[s.side]]); });
    mx = Math.max(cum.us, cum.them, 1) * 1.1;
    var X = function(t){ return L + t / maxT * (W - L - 8); }, Y = function(v){ return H - B - v / mx * (H - B - 10); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto" role="img" aria-label="Cumulative expected goals over the game">';
    [20, 40, 60].forEach(function(t){ s += '<line x1="' + X(t) + '" x2="' + X(t) + '" y1="8" y2="' + (H - B) + '" stroke="var(--rule)"/><text x="' + X(t) + '" y="' + (H - 6) + '" font-size="10" fill="var(--ink-3)" text-anchor="' + (t === 60 ? 'end' : 'middle') + '">' + (t / 20 === 3 ? 'end of P3' : 'end of P' + (t / 20)) + '</text>'; });
    for(var v = 0; v <= mx; v += 1) s += '<text x="' + (L - 6) + '" y="' + (Y(v) + 3) + '" font-size="10" fill="var(--ink-3)" text-anchor="end">' + v + '</text><line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="var(--rule)" stroke-dasharray="2 4"/>';
    ['them', 'us'].forEach(function(k){
      var p = pts[k].concat([[maxT, cum[k]]]);
      s += '<polyline fill="none" stroke="' + (k === 'us' ? 'var(--scarlet)' : '#0E7C7B') + '" stroke-width="2" points="' + p.map(function(q){ return X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1); }).join(' ') + '"/>';
    });
    var run = {us: 0, them: 0};
    g.shots.forEach(function(sh){ run[sh.side] += sh.xg; if(sh.goal) s += '<circle cx="' + X(sh.t).toFixed(1) + '" cy="' + Y(run[sh.side]).toFixed(1) + '" r="4.5" fill="' + (sh.side === 'us' ? 'var(--scarlet)' : '#0E7C7B') + '" stroke="var(--paper)" stroke-width="1.5"><title>Goal ' + clock(sh.t) + '</title></circle>'; });
    return s + '</svg><div class="legendrow"><span><i class="swatch" style="background:var(--scarlet)"></i>' + esc(US) + '</span><span><i class="swatch" style="background:#0E7C7B"></i>' + esc(g.opp.split(' ').pop()) + '</span><span>Dots mark goals</span></div>';
  }
  function cmp(m, a, b){ return '<div class="cmp"><span class="a">' + a + '</span><span class="m">' + m + '</span><span class="b">' + b + '</span></div>'; }
  function skaters(g, side){
    var ps = g.players[side].slice().sort(function(a, b){ return b.gs - a.gs; });
    return '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Player</th><th>Pos</th><th class="num">TOI</th><th class="num">G</th><th class="num">A</th><th class="num">SOG</th><th class="num">Att.</th><th class="num">xG</th><th class="num">Game score</th></tr></thead><tbody>' +
      ps.map(function(p){ return '<tr><td>' + p.num + ' ' + esc(p.name) + '</td><td>' + p.pos + '</td><td class="num">' + f(p.toi) + '</td><td class="num">' + p.g + '</td><td class="num">' + p.a + '</td><td class="num">' + p.sog + '</td><td class="num">' + p.att + '</td><td class="num">' + f(p.xg, 2) + '</td><td class="num"><span class="gscore" style="' + gsStyle(p.gs) + '">' + p.gs + '</span></td></tr>'; }).join('') + '</tbody></table></div>';
  }

  function view(g){
    var win = g.gf > g.ga, opp = g.opp.split(' ').pop(), h = '';
    h += '<div class="scoreline"><span class="big">' + esc(US) + ' ' + g.gf + '</span><span class="big mut">' + g.ga + ' ' + esc(opp) + '</span><span class="badge ' + g.result + '">' + (win ? 'WIN' : 'LOSS') + (g.ot ? ' (OT)' : '') + '</span></div>';
    h += '<div class="sub">' + pd(g.date) + ', 2026 · ' + (g.home ? 'Home' : 'Away') + ' · ' + esc(g.luck) + '</div>';
    h += '<div class="callout"><b>Coach\'s summary</b><ul>' + g.summary.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    h += '<h2 class="pg">Box score</h2><div class="pg-wrap"><table class="pg-table"><thead><tr><th>Team</th>' + g.periods.map(function(p){ return '<th class="num">' + p.per + '</th>'; }).join('') + '<th class="num">Final</th></tr></thead><tbody>' +
      ['us', 'them'].map(function(k){ return '<tr><td>' + esc(k === 'us' ? D.team : g.opp) + '</td>' + g.periods.map(function(p){ return '<td class="num">' + p[k].g + '</td>'; }).join('') + '<td class="num"><b>' + (k === 'us' ? g.gf : g.ga) + '</b></td></tr>'; }).join('') + '</tbody></table></div>';
    h += '<h2 class="pg">Video to review</h2><p class="help">The seven chances that mattered most, by expected goals. Clips open on the real website.</p><div class="panel" style="padding:6px 14px">' +
      g.video.map(function(v){ return '<div class="vid">' + clip + '<span class="when">' + clock(v.t) + '</span><span>' + (v.goal ? '<b>Goal</b>, ' : '') + esc(nm(v.p)) + ' (' + (v.side === 'us' ? esc(US) : esc(opp)) + '), ' + esc(v.play.toLowerCase()) + ', ' + f(v.xg, 2) + ' xG</span></div>'; }).join('') + '</div>';
    h += '<h2 class="pg">Players who stood out</h2><p class="help">Game score runs 0 to 100, and 50 is an average skater for this game. Top three on each team.</p><div class="twocol">' +
      ['us', 'them'].map(function(k){ var ps = g.players[k].slice().sort(function(a, b){ return b.gs - a.gs; }).slice(0, 3);
        return '<div class="panel"><h3>' + esc(k === 'us' ? D.team : g.opp) + '</h3>' + ps.map(function(p){ return '<div class="vid"><span class="gscore" style="' + gsStyle(p.gs) + '">' + p.gs + '</span><span>' + esc(p.name) + ' <span class="mut">' + p.pos + ', ' + p.g + 'G ' + p.a + 'A, ' + f(p.xg, 2) + ' xG</span></span></div>'; }).join('') + '</div>'; }).join('') + '</div>';
    h += '<h2 class="pg">Team comparison</h2><div class="panel"><div class="cmp" style="border-top:none"><span class="a">' + esc(US) + '</span><span class="m"></span><span class="b">' + esc(opp) + '</span></div>' +
      cmp('Goals', g.gf, g.ga) + cmp('xG', f(g.us.xg, 2), f(g.them.xg, 2)) + cmp('ES xG', f(g.us.xg_es, 2), f(g.them.xg_es, 2)) + cmp('Shot attempts', g.us.att, g.them.att) + cmp('Shots on goal', g.us.sog, g.them.sog) +
      cmp('Blocked', g.us.blocked, g.them.blocked) + cmp('High-danger shots', g.us.hd, g.them.hd) + cmp('Faceoffs won', g.faceoff.won + ' of ' + g.faceoff.total, (g.faceoff.total - g.faceoff.won) + ' of ' + g.faceoff.total) + cmp('Penalty minutes', g.pim.us, g.pim.them) + '</div>';
    var fam = function(side){ var m = {}; g.shots.forEach(function(s){ if(s.side === side && s.kind !== 'blocked'){ var a = m[s.play] || (m[s.play] = {n: 0, x: 0}); a.n++; a.x += s.xg; } }); return Object.keys(m).map(function(k){ return {k: k, n: m[k].n, x: m[k].x}; }).sort(function(a, b){ return b.x - a.x; }); };
    h += '<h2 class="pg">How chances were created</h2><p class="help">The three ways each team created the most expected goals (unblocked attempts), by how the chance started.</p><div class="twocol">' +
      ['us', 'them'].map(function(k){ var r = fam(k).slice(0, 3), mx = Math.max.apply(null, r.map(function(a){ return a.x; })) || 1;
        return '<div class="panel"><h3>' + esc(k === 'us' ? D.team : g.opp) + '</h3><div class="bars">' + r.map(function(a){ return '<div class="bar" style="grid-template-columns:130px 1fr 78px"><span class="lab">' + esc(a.k) + '</span><span class="trk"><span class="fil" style="width:' + 100 * a.x / mx + '%"></span></span><span class="val">' + a.n + ' · ' + f(a.x, 2) + '</span></div>'; }).join('') + '</div></div>'; }).join('') + '</div>';
    h += '<h2 class="pg">Game flow</h2><p class="help">Cumulative expected goals through the game. A gap that opens early and stays open means one team controlled play.</p><div class="panel">' + flowSvg(g) + '</div>';
    h += '<h2 class="pg">Shot maps</h2><p class="help">Offensive zone, blue line on the left and goal line on the right. Rust dot = goal, filled circle = on goal, hollow = missed, cross = blocked. Circle size grows with xG.</p><div class="twocol"><div><div class="sec" style="margin-top:0">' + esc(D.team) + '</div>' + rinkSvg(g.shots.filter(function(s){ return s.side === 'us'; }), 'Shot map for ' + D.team) + '</div><div><div class="sec" style="margin-top:0">' + esc(g.opp) + '</div>' + rinkSvg(g.shots.filter(function(s){ return s.side === 'them'; }), 'Shot map for ' + g.opp) + '</div></div>';
    h += '<h2 class="pg">Special teams</h2><div class="pg-wrap"><table class="pg-table"><thead><tr><th></th><th class="num">Opportunities</th><th class="num">Goals</th><th class="num">Shots</th><th class="num">xG</th><th class="num">Minutes</th></tr></thead><tbody>' +
      '<tr><td>' + esc(US) + ' power play</td><td class="num">' + g.sp.us.opps + '</td><td class="num">' + g.sp.us.goals + '</td><td class="num">' + g.sp.us.shots + '</td><td class="num">' + f(g.sp.us.xg, 2) + '</td><td class="num">' + f(g.sp.us.toi) + '</td></tr>' +
      '<tr><td>' + esc(US) + ' penalty kill</td><td class="num">' + g.sp.them.opps + '</td><td class="num">' + g.sp.them.goals + ' against</td><td class="num">' + g.sp.them.shots + ' against</td><td class="num">' + f(g.sp.them.xg, 2) + ' against</td><td class="num">' + f(g.sp.them.toi) + '</td></tr></tbody></table></div>';
    h += '<h2 class="pg">Goaltending</h2><div class="pg-wrap"><table class="pg-table"><thead><tr><th>Goalie</th><th class="num">Shots against</th><th class="num">Goals against</th><th class="num">Save %</th><th class="num">xG against</th><th class="num">Goals saved above expected</th></tr></thead><tbody>' +
      ['us', 'them'].map(function(k){ var q = g.goalies[k]; return '<tr><td>' + esc(q.name) + ' <span class="mut">(' + esc(k === 'us' ? US : opp) + ')</span></td><td class="num">' + q.sa + '</td><td class="num">' + q.ga + '</td><td class="num">' + (q.sv_pct == null ? '·' : f(q.sv_pct) + '%') + '</td><td class="num">' + f(q.xga, 2) + '</td><td class="num ' + (q.gsax >= 0 ? 'good' : 'bad') + '">' + (q.gsax >= 0 ? '+' : '−') + Math.abs(q.gsax).toFixed(2) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    h += '<h2 class="pg">Scoring summary</h2><div class="pg-wrap"><table class="pg-table"><thead><tr><th>Time</th><th>Team</th><th>Scorer</th><th>Assists</th><th>Strength</th><th class="num">xG</th><th>Video</th></tr></thead><tbody>' +
      (g.scoring.length ? g.scoring.map(function(s){ return '<tr><td>' + clock(s.t) + '</td><td>' + esc(s.side === 'us' ? US : opp) + '</td><td>' + esc(nm(s.p)) + '</td><td>' + (s.ast.length ? s.ast.map(function(a){ return esc(nm(a)); }).join(', ') : 'unassisted') + '</td><td>' + s.str + '</td><td class="num">' + f(s.xg, 2) + '</td><td>' + clip + '</td></tr>'; }).join('') : '<tr><td colspan="7">No goals.</td></tr>') + '</tbody></table></div>';
    h += '<h2 class="pg">By period</h2><div class="pg-wrap"><table class="pg-table"><thead><tr><th>Period</th><th class="num">' + esc(US) + ' attempts</th><th class="num">goals</th><th class="num">xG</th><th class="num">' + esc(opp) + ' attempts</th><th class="num">goals</th><th class="num">xG</th></tr></thead><tbody>' +
      g.periods.map(function(p){ return '<tr><td>' + p.per + '</td><td class="num">' + p.us.att + '</td><td class="num">' + p.us.g + '</td><td class="num">' + f(p.us.xg, 2) + '</td><td class="num">' + p.them.att + '</td><td class="num">' + p.them.g + '</td><td class="num">' + f(p.them.xg, 2) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    h += '<h2 class="pg">Skaters</h2><div class="sec" style="margin-top:6px">' + esc(D.team) + '</div>' + skaters(g, 'us') + '<div class="sec">' + esc(g.opp) + '</div>' + skaters(g, 'them');
    h += '<p class="note">Invented game. In the real system the shot data comes from the league tracking vendor; xG comes from a location-based model; game score blends goals, assists, shots, xG and ice time, standardised so 50 is average.</p>';
    return h;
  }

  function select(n, push){
    S.sel = n; var g = G.filter(function(x){ return x.n === n; })[0] || G[G.length - 1];
    S.sel = g.n; $('view').innerHTML = view(g); list(); trend();
    if(push){ try{ history.replaceState(null, '', '#game=' + g.n); }catch(e){} window.scrollTo(0, 0); }
  }
  $('q').oninput = function(e){ S.q = e.target.value; list(); };
  chips();
  var m = /game=(\d+)/.exec(location.hash);
  select(m ? +m[1] : G[G.length - 1].n, false);
})();
