// Shared offensive-zone rink for the pre-scout and post-game pages (fake data).
// Classic script so the pages still open from disk.
//
// Coordinates: x is distance in feet out from the goal line (0 = goal line,
// 64 = blue line), y is lateral (-42.5..42.5). The net is on the right, the
// blue line and a strip of neutral ice on the left, so both lines read at a
// glance. Callers draw their own markers between open() and close().
(function(){
  'use strict';
  var S = 5, M = 8, FAR = 76, BOARD_END = -11, R = 28;           // px per foot, margin, left edge, end boards, corner radius
  var W = (FAR - BOARD_END) * S + 2 * M, H = 85 * S + 2 * M;
  var uid = 0;
  function X(d){ return +(M + (FAR - d) * S).toFixed(1); }
  function Y(y){ return +(M + (42.5 + y) * S).toFixed(1); }
  function pt(d, y){ return X(d).toFixed(1) + ',' + Y(y).toFixed(1); }

  // Board outline. The left end is open (ice continues toward center), so the
  // stroked path has no left edge; the filled path closes it.
  var edge = 'M' + pt(FAR, -42.5) + ' H' + X(BOARD_END + R) +
    ' A' + R * S + ',' + R * S + ' 0 0 1 ' + pt(BOARD_END, -14.5) +
    ' V' + Y(14.5) +
    ' A' + R * S + ',' + R * S + ' 0 0 1 ' + pt(BOARD_END + R, 42.5) +
    ' H' + X(FAR);

  function open(label){
    var id = 'rk' + (++uid), s = '';
    s += '<svg class="rink" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + String(label).replace(/"/g, '&quot;') + '">';
    s += '<defs><clipPath id="' + id + '"><path d="' + edge + ' Z"/></clipPath></defs>';
    s += '<path class="rk-ice" d="' + edge + ' Z"/>';
    s += '<g clip-path="url(#' + id + ')">';
    // neutral-zone strip, blue line, goal line
    s += '<rect class="rk-neutral" x="0" y="0" width="' + X(64) + '" height="' + H + '"/>';
    s += '<line class="rk-blue" x1="' + X(64) + '" x2="' + X(64) + '" y1="0" y2="' + H + '"/>';
    s += '<line class="rk-red" x1="' + X(0) + '" x2="' + X(0) + '" y1="0" y2="' + H + '"/>';
    // high-danger "home plate"
    s += '<path class="rk-hd" d="M' + pt(0, -4) + ' L' + pt(20, -9) + ' L' + pt(20, 9) + ' L' + pt(0, 4) + ' Z"/>';
    // faceoff circles and dots
    [-22, 22].forEach(function(y){
      s += '<circle class="rk-fo" cx="' + X(20) + '" cy="' + Y(y) + '" r="' + 15 * S + '"/><circle class="rk-dot" cx="' + X(20) + '" cy="' + Y(y) + '" r="' + (1.1 * S).toFixed(1) + '"/>';
      s += '<circle class="rk-dot" cx="' + X(69) + '" cy="' + Y(y) + '" r="' + (1.1 * S).toFixed(1) + '"/>';
    });
    // crease and net
    s += '<path class="rk-crease" d="M' + pt(0, -4) + ' A' + 6 * S + ',' + 6 * S + ' 0 0 0 ' + pt(0, 4) + ' Z"/>';
    s += '<rect class="rk-net" x="' + X(0) + '" y="' + Y(-3) + '" width="' + (3.3 * S).toFixed(1) + '" height="' + 6 * S + '"/>';
    s += '</g>';
    s += '<path class="rk-boards" d="' + edge + '"/>';
    // two small labels so the lines never need a legend
    s += '<text class="rk-lab" x="' + (X(64) - 9) + '" y="' + (Y(-31) + 3) + '" text-anchor="end">blue line</text>';
    s += '<text class="rk-lab" x="' + (X(0) - 5) + '" y="' + (Y(-31) + 3) + '" text-anchor="end">goal line</text>';
    s += '<g clip-path="url(#' + id + ')">';
    return s;
  }
  function close(){ return '</g></svg>'; }

  window.DemoRink = { open: open, close: close, X: X, Y: Y, S: S };
})();
