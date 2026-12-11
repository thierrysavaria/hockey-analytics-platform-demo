// Transfer portal dashboard (fake data). Classic script; no CDN, so it opens from disk.
(function(){
  'use strict';
  var $ = function(i){ return document.getElementById(i); };
  var esc = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var CONF = ['Coastal', 'Lakes', 'Metro', 'North', 'Prairie', 'Ridge', 'Indep.'];
  var flowF = [['Lakes', 24], ['Indep.', 19], ['Ridge', 5], ['Metro', -2], ['North', -5], ['Prairie', -13], ['Coastal', -28]];
  var flowD = [['Ridge', 20], ['Lakes', 12], ['Prairie', 0], ['Metro', -1], ['Indep.', -3], ['Coastal', -10], ['North', -18]];
  var routesF = [['Prairie', 'Lakes', 22, 1], ['Coastal', 'North', 19, 1], ['North', 'Prairie', 14, 0], ['North', 'Ridge', 12, 0], ['Ridge', 'North', 11, 0]];
  var routesD = [['North', 'Ridge', 16, 1], ['Prairie', 'Metro', 8, 1], ['Prairie', 'Lakes', 7, 0], ['Prairie', 'Coastal', 6, 0], ['North', 'Prairie', 6, 0]];
  var inflF = [['Redfield', '-27.4%'], ['Linden', '-25.9%'], ['Ashby', '-21.3%'], ['Greywater', '-18.8%'], ['Dunmore', '-17.2%']];
  var inflD = [['Haverly', '-14.1%'], ['Redfield', '-12.2%'], ['Marlow', '-3.1%']];
  var arche = [['Coastal', 'Junior', 6, '83.5%', 66.7], ['North (internal)', 'Junior', 8, '88.9%', 62.5], ['Prairie', 'Senior', 5, '85.8%', 60.0], ['North (internal)', 'Senior', 12, '72.3%', 50.0],
    ['Coastal', 'Senior', 18, '58.4%', 33.3], ['Lakes', 'Senior', 5, '54.9%', 40.0], ['Ridge', 'Junior', 5, '55.2%', 40.0], ['Ridge', 'Senior', 9, '45.6%', 0.0]];
  var multF = {Ridge: {Lakes: .77, Coastal: .65, North: .6, 'Indep.': 1.74}, Metro: {Lakes: 2.8, North: 1.25, Prairie: 1.6}, Lakes: {Ridge: 1.73, Metro: 1.05, 'Indep.': 2.6},
    Coastal: {Ridge: 3.5, Metro: .9, Lakes: 1.3, North: .8, 'Indep.': 2.7, Prairie: 1.15}, North: {Ridge: 3.1, Metro: 1.15, Lakes: 1.9, Coastal: 4.3, Prairie: 1.7}, 'Indep.': {Lakes: .72, Prairie: .8}, Prairie: {Ridge: 1.8, Metro: 1.4, Lakes: 1.7, North: 1.1}};
  var multD = {Ridge: {North: .6, 'Indep.': 1.3}, Metro: {Lakes: 1.6, Prairie: 1.25}, Lakes: {Ridge: 1.1}, Coastal: {Ridge: 1.4, Metro: .85, Lakes: 1.5, North: .75, Prairie: 1.7}, North: {Ridge: 1.9, Prairie: 4.2}, 'Indep.': {Lakes: 1.5}, Prairie: {Metro: 1.3, Lakes: 1.2, Coastal: 5.1}};
  var S = {tab: 'o', pos: 'F', ppg: .5, from: 'Coastal', to: 'North'};
  var TABS = [['o', 'Overview'], ['r', 'Routes and translator'], ['c', 'Conference intel']];
  function tabs(){ $('tabs').innerHTML = TABS.map(function(t){ return '<button class="pill" aria-pressed="' + (S.tab === t[0]) + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('');
    Array.prototype.forEach.call($('tabs').children, function(b){ b.onclick = function(){ S.tab = b.dataset.t; tabs(); render(); }; }); }
  function flow(rows){ return '<div class="stats" style="grid-template-columns:repeat(4,1fr)">' + rows.map(function(r){ return '<div class="kpi"><div class="l">' + r[0] + '</div><div class="v ' + (r[1] > 0 ? 'good' : r[1] < 0 ? 'bad' : '') + '">' + (r[1] > 0 ? '+' : '') + r[1] + '</div></div>'; }).join('') + '</div>'; }
  function list(rows){ return '<div class="bars" style="gap:6px">' + rows.map(function(r){ return '<div class="moverow" style="padding:6px 8px"><span class="mv-name" style="min-width:0">' + esc(r[0]) + '</span><span class="bad" style="margin-left:auto;font-weight:700">' + r[1] + '</span></div>'; }).join('') + '</div>'; }
  function routes(rows, c){ return rows.map(function(r, i){ return '<div class="moverow" style="padding:10px 4px"><span class="mut" style="width:16px">' + (i + 1) + '</span><span class="mv-name" style="min-width:0">' + r[0] + ' → ' + r[1] + '</span><span style="margin-left:auto;text-align:right"><b>' + r[2] + '</b> <span class="mut" style="font-size:11px">players</span></span><span style="width:4px;height:26px;border-radius:2px;background:' + (r[3] ? c : 'var(--rule)') + '"></span></div>'; }).join(''); }
  function calc(){ var m = (S.pos === 'F' ? multF : multD), x = m[S.from] && m[S.from][S.to]; return x ? (S.ppg * x) : null; }
  function render(){
    var h = '';
    if(S.tab === 'o'){
      h += '<div class="grid2"><div class="panel"><h3>Forward net talent flow</h3>' + flow(flowF) + '</div><div class="panel"><h3>Defense net talent flow</h3>' + flow(flowD) + '</div></div>';
      h += '<p class="help">Net flow is players received minus players lost through the portal over four seasons. A conference that keeps taking in more than it sends out is where transfers want to go.</p>';
      h += '<div class="grid2"><div class="panel"><h3>Forward "stat inflators"</h3><p class="help">Programs where offensive production regresses most after a transfer.</p>' + list(inflF) + '</div><div class="panel"><h3>Defense "stat inflators"</h3><p class="help">Programs where scoring is least likely to survive a move.</p>' + list(inflD) + '</div></div>';
      h += '<div class="callout" style="margin-top:14px"><b>The developmental delta</b><br>Sophomore-year transfers are the most reliable, with a <b>68.9% success rate</b>*. Production changes after the move: sophomores <b class="good">+35.3%</b>, juniors <b class="good">+20.8%</b>, seniors <b>0.0%</b>.<div class="note">* Success means the player kept at least 75% of his prior production. All numbers on this page are invented.</div></div>';
    } else if(S.tab === 'r'){
      h += '<div class="grid2" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)"><div class="panel"><h3>Top recruitment routes</h3><div class="grid2"><div><div class="sec" style="margin-top:0">Forward corridors</div>' + routes(routesF, '#0E7C7B') + '</div><div><div class="sec" style="margin-top:0">Defense corridors</div>' + routes(routesD, '#8F7AE6') + '</div></div><div class="note">Routes are based on the last four seasons.</div></div>';
      var m = (S.pos === 'F' ? multF : multD), froms = Object.keys(m), tos = S.from && m[S.from] ? Object.keys(m[S.from]) : [];
      if(tos.indexOf(S.to) < 0) S.to = tos[0];
      var r = calc();
      h += '<div class="panel"><h3>Production translator</h3><div class="ctl"><button class="pill" data-p="F" aria-pressed="' + (S.pos === 'F') + '">F</button><button class="pill" data-p="D" aria-pressed="' + (S.pos === 'D') + '">D</button></div>' +
        '<label class="help">Current points per game<input id="ppg" type="number" step="0.05" min="0" value="' + S.ppg + '" style="width:100%;margin-top:4px"></label>' +
        '<label class="help">From<select id="from" style="width:100%;margin-top:4px">' + froms.map(function(c){ return '<option' + (c === S.from ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
        '<label class="help">To<select id="to" style="width:100%;margin-top:4px">' + tos.map(function(c){ return '<option' + (c === S.to ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
        '<div class="kpi" style="text-align:center"><div class="l">Projected PPG</div><div class="v" style="font-size:38px">' + (r == null ? '·' : r.toFixed(2)) + '</div></div></div></div>';
    } else {
      h += '<div class="panel"><h3>Target success index</h3><div class="grid3"><div class="kpi"><div class="l good">Reliable (Prairie)</div><div class="v">77.8%</div><div class="s">Consistent production transition.</div></div><div class="kpi"><div class="l" style="color:#8FB3F5">Steady (Lakes)</div><div class="v">71.4%</div><div class="s">1.24x production increase on average.</div></div><div class="kpi"><div class="l bad">High risk (Ridge)</div><div class="v">17.7%</div><div class="s">Substantial regression risk found.</div></div></div></div>';
      h += '<div class="pg-wrap"><table class="pg-table"><thead><tr><th>Origin conference</th><th>Year</th><th>Sample</th><th class="num">Median retention</th><th class="num">Success rate</th></tr></thead><tbody>' + arche.map(function(a){ return '<tr><td>' + a[0] + '</td><td>' + a[1] + '</td><td class="mut">' + a[2] + ' players</td><td class="num good">' + a[3] + '</td><td class="num"><b>' + a[4].toFixed(1) + '%</b></td></tr>'; }).join('') + '</tbody></table></div>';
    }
    $('out').innerHTML = h;
    Array.prototype.forEach.call($('out').querySelectorAll('[data-p]'), function(b){ b.onclick = function(){ S.pos = b.dataset.p; var m = S.pos === 'F' ? multF : multD; if(!m[S.from]) S.from = Object.keys(m)[0]; render(); }; });
    if($('ppg')) $('ppg').oninput = function(){ S.ppg = +this.value || 0; render(); var e = $('ppg'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); };
    if($('from')) $('from').onchange = function(){ S.from = this.value; render(); };
    if($('to')) $('to').onchange = function(){ S.to = this.value; render(); };
  }
  tabs(); render();
})();
