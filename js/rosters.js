// Rosters & Movement page. Classic script (not a module) so the page also opens from disk.
// Same behavior as the production page: season + league pills, team filter, name search,
// a sortable roster table, a "recently added / traded" panel, and a searchable season history.
(function(){
  'use strict';
  var D = window.DEMO_ROSTERS;
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var $ = function(id){ return document.getElementById(id); };
  var S = {league: null, season: null, team: '', q: '', sort: 'pts', dir: -1, moveQ: ''};
  var BASE = [{k:'name',t:'Player'},{k:'team',t:'Team'},{k:'prior_team',t:'Prior'},{k:'pos',t:'Pos'}];
  var YR = {k:'yr',t:'Yr'};
  var STATS = [{k:'birth_year',t:'Born',num:1},{k:'gp',t:'GP',num:1},{k:'g',t:'G',num:1},{k:'a',t:'A',num:1},
               {k:'pts',t:'PTS',num:1,strong:1},{k:'pim',t:'PIM',num:1},{k:'pm',t:'+/-',num:1}];
  function cols(){ return S.league === 'ACH' ? BASE.concat([YR], STATS) : BASE.concat(STATS); }

  function rows(){
    var r = D.players.filter(function(p){ return p.league === S.league && p.season === S.season; });
    if(S.team) r = r.filter(function(p){ return p.team === S.team; });
    if(S.q){ var q = S.q.toLowerCase(); r = r.filter(function(p){ return (p.name || '').toLowerCase().indexOf(q) >= 0; }); }
    var k = S.sort, d = S.dir;
    return r.sort(function(a, b){
      var x = a[k], y = b[k];
      if(x == null && y == null) return 0;
      if(x == null) return 1;
      if(y == null) return -1;
      if(typeof x === 'string') return d * x.localeCompare(y);
      return d * (x - y);
    });
  }

  function draw(){
    var r = rows(), C = cols();
    var head = '<tr>' + C.map(function(c){
      return '<th class="' + (c.num ? 'num' : '') + '" onclick="sortBy(\'' + c.k + '\')">' + c.t +
        (S.sort === c.k ? ' <span class="ar">' + (S.dir < 0 ? '▼' : '▲') + '</span>' : '') + '</th>'; }).join('') + '</tr>';
    var body = r.length ? r.map(function(p){
      return '<tr>' + C.map(function(c){
        var v = p[c.k]; if(v == null) v = '—';
        if(c.k === 'name'){
          var nm = p.card ? '<a class="cardlink" href="' + esc(p.card) + '" title="Open ' + esc(v) + '\'s player card">' + esc(v) + '</a>' : esc(v);
          return '<td class="nm">' + nm + (p.on_roster ? '' : '<span class="tag" title="in stats, not on the current roster">stat</span>') + '</td>';
        }
        return '<td class="' + (c.num ? 'num' : '') + ' ' + (c.strong ? 'strong' : '') + '">' + esc(v) + '</td>';
      }).join('') + '</tr>'; }).join('')
      : '<tr><td colspan="' + C.length + '" style="text-align:center;color:var(--ink-3);padding:16px">No players match.</td></tr>';
    $('tbl').innerHTML = head + body;
    var asOf = (D.as_of[S.league] || {})[S.season];
    var linked = r.filter(function(p){ return p.card; }).length;
    $('asof').textContent = (asOf ? 'Roster as of ' + asOf + ' · ' : '') + r.length + ' shown' + (linked ? ' · ' + linked + ' link to player cards' : '');
  }

  function label(m){
    return m.type === 'new' ? 'joined ' + esc(m.team) : m.type === 'departed' ? 'left ' + esc(m.team)
      : esc(m.prior_team || '?') + ' → ' + esc(m.team);
  }
  function tag(m){ return '<span class="mv-tag ' + esc(m.type) + '">' + (m.type === 'new' ? 'new' : m.type === 'departed' ? 'departed' : 'traded') + '</span>'; }
  function moveRow(m, withDate){
    return '<div class="moverow"><span class="mv-name">' + esc(m.name) + '</span><span class="mv-detail">' + label(m) + '</span>' +
      (withDate && m.as_of ? '<span class="mv-when">' + esc(m.as_of.slice(0, 10)) + '</span>' : '') + tag(m) + '</div>';
  }
  function candRow(c){
    return '<div class="moverow"><span class="mv-name">' + esc(c.name) + '</span><span class="mv-detail">possibly ' + esc(c.from_league) +
      ' (' + esc(c.from_team) + ') → ' + esc(c.to_league) + ' (' + esc(c.to_team) + ')</span>' +
      '<span class="mv-tag candidate" title="Name match only, never a verified identity join. Always a suggestion.">' +
      (c.confidence_pct != null ? c.confidence_pct + '% sure' : 'unverified') + '</span></div>';
  }

  function drawMovement(){
    var mv = D.movement.filter(function(m){ return m.league === S.league && m.season === S.season; });
    var cand = D.cross_league_candidates.filter(function(c){ return c.to_league === S.league || c.from_league === S.league; });
    var hist = D.movement_history.filter(function(m){ return m.league === S.league && m.season === S.season; });
    if(S.moveQ){
      var q = S.moveQ.toLowerCase();
      var mh = hist.filter(function(m){ return (m.name || '').toLowerCase().indexOf(q) >= 0; });
      var mc = cand.filter(function(c){ return (c.name || '').toLowerCase().indexOf(q) >= 0; });
      var n = mh.length + mc.length;
      $('moveBody').innerHTML = n ? mh.map(function(m){ return moveRow(m, true); }).join('') + mc.map(candRow).join('')
        : '<div class="moveempty">No adds or trades matching "' + esc(S.moveQ) + '" this season in ' + esc(S.league) + '.</div>';
      $('moveAsof').textContent = n + ' match' + (n === 1 ? '' : 'es') + ' for "' + S.moveQ + '" · full ' + S.season + ' season';
      return;
    }
    var quiet = !mv.length && !cand.length;
    var html = quiet ? '<div class="moveempty">No moves in the last 7 days in ' + esc(S.league) + '.</div>' : '';
    html += mv.map(function(m){ return moveRow(m, false); }).join('') + cand.map(candRow).join('');
    if(hist.length) html += '<details class="movehist"><summary>View full history of trades and adds, ' + hist.length +
      ' this season</summary><div class="movehist-body">' + hist.map(function(m){ return moveRow(m, true); }).join('') + '</div></details>';
    $('moveBody').innerHTML = html;
    $('moveAsof').textContent = mv.length + ' in-league · ' + cand.length + ' cross-league (name match)';
  }

  function refreshTeams(){
    var teams = Array.from(new Set(D.players.filter(function(p){ return p.league === S.league && p.season === S.season; })
      .map(function(p){ return p.team; }))).sort();
    $('teamSel').innerHTML = '<option value="">All teams (' + teams.length + ')</option>' +
      teams.map(function(t){ return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
  }
  function refresh(){ refreshTeams(); drawMovement(); draw(); }
  window.sortBy = function(k){
    if(S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = (k === 'name' || k === 'team' || k === 'pos') ? 1 : -1; }
    draw();
  };
  window.setLeague = function(lg){
    S.league = lg; S.team = '';
    Array.prototype.forEach.call(document.querySelectorAll('#leaguePills .pill'), function(b){ b.setAttribute('aria-pressed', b.dataset.lg === lg); });
    refresh();
  };
  window.setSeason = function(s){
    S.season = s; S.team = '';
    Array.prototype.forEach.call(document.querySelectorAll('#seasonPills .pill'), function(b){ b.setAttribute('aria-pressed', b.dataset.season === s); });
    refresh();
  };

  if(!D){ $('sub').textContent = 'no data loaded'; $('err').style.display = ''; $('err').textContent = 'data/pages/rosters.js did not load.'; return; }
  S.league = D.leagues[0]; S.season = D.default_season;
  $('seasonPills').innerHTML = D.seasons.map(function(s){
    return '<button class="pill" data-season="' + esc(s) + '" aria-pressed="' + (s === S.season) + '" onclick="setSeason(\'' + s + '\')">' + esc(s) + '</button>'; }).join('');
  $('leaguePills').innerHTML = D.leagues.map(function(lg){
    return '<button class="pill" data-lg="' + lg + '" title="' + esc(D.league_names[lg]) + '" onclick="setLeague(\'' + lg + '\')">' + lg + '</button>'; }).join('');
  $('teamSel').onchange = function(e){ S.team = e.target.value; draw(); };
  $('search').oninput = function(e){ S.q = e.target.value; draw(); };
  $('moveSearch').oninput = function(e){ S.moveQ = e.target.value; drawMovement(); };
  $('sub').textContent = D.players.length + ' players · ' + D.leagues.length + ' leagues · generated ' + D.generated_at;
  $('app').style.display = '';
  window.setLeague(S.league);
})();
