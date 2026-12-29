// ══ PAGE TOPS (v7.130.0) ═══════════════════════════════════════════════════
// The top of every screen that still had the old flat title bar: color runs
// to the top edge, a small caps line over a big title, glass buttons. The
// markup is in index.html and the look in css/page-tops.css; this file only
// fills in what depends on the page being opened.
//   ptopPlayoff(sport) — Playoff Picture: the league line and which trophy
//     sits behind the title (called by openPlayoffPicture).
//   ptopGame(game) — game page: the away team's color on the left and the
//     home team's on the right (called by _showGameScreen). Team colors for
//     some leagues arrive after the page opens, so it looks again shortly.
// Depends on: _teamLook (team-colors.js).
function ptopPlayoff(sport) {
  var top = document.getElementById('pp-top'), eb = document.getElementById('pp-eb');
  if (top) top.setAttribute('data-sport', sport === 'nfl' ? 'nfl' : 'mlb');
  if (eb) eb.textContent = sport === 'nfl' ? 'NFL' : 'MLB';
}
function ptopGame(g) {
  var hd = document.getElementById('game-hd');
  if (!hd) return;
  var paint = function () {
    var cur = window._activeBrowseGame;
    if (!cur || !g || String(cur.gamePk) !== String(g.gamePk)) return true; // a different game is open now
    var a = null, b = null;
    if (typeof _teamLook === 'function' && g.away && g.home) {
      var la = _teamLook(g.sport || 'mlb', g.away), lb = _teamLook(g.sport || 'mlb', g.home);
      if (la && la.known) a = la.bg;
      if (lb && lb.known) b = lb.bg;
    }
    hd.style.setProperty('--pt-a', a || '#1A1640');
    hd.style.setProperty('--pt-b', b || '#1A1640');
    hd.classList.toggle('pt-split', !!(a && b));
    return !!(a && b);
  };
  if (!paint()) [700, 2000, 4500].forEach(function (ms) { setTimeout(paint, ms); });
}
