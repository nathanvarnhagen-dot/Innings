// ═══ PLAYER SHEET: STAT LINES + OPEN ANIMATION (v7.14.0) ══════════════
// The top of the player sheet is a small table: his postseason line (once
// he has one), the regular season, then the last 7, 14 and 30 days
// (/api/mlb?mode=splits — those windows add postseason games in).
// Opening the sheet: the name you tapped lifts off the page and flies into
// the sheet's title while the sheet springs up; the rows fall in under it.
// Depends on: openPlayerLinkSheet (games-list.js), _savGet,
// _savSeasonData (statcast.js), _escapeHtml.

window._sav = window._sav || { pending: {} };
window._sav.splits = window._sav.splits || {};

function _plsSplits(id, onArrive) {
  if (!id || typeof _savGet !== 'function') return null;
  return _savGet('splits', String(id), '/api/mlb?mode=splits&id=' + encodeURIComponent(id), 15 * 60e3, onArrive);
}
function _plsLinesHtml(id) {
  var want = String(id);
  var again = function () { if (window._savSheetId === want) _plsLinesFill(id); };
  var d = typeof _savSeasonData === 'function' ? _savSeasonData(id, again) : null;
  var sp = _plsSplits(id, again);
  var e = window._sav.season && window._sav.season[want];
  if (!d && !(e && e.failed)) return '<div class="pll pll-wait"><div class="pll-meta">&nbsp;</div>' + new Array(5).join('<div class="pll-r"><span></span></div>') + '</div>';
  if (!d || d.error) return '';
  var pitcher = !!(d.pitching && (d.pos === 'P' || !d.hitting));
  var role = pitcher ? 'pitching' : 'hitting';
  var cols = pitcher ? [['ERA', 'era'], ['IP', 'ip'], ['K', 'k'], ['BB', 'bb'], ['WHIP', 'whip']] : [['AVG', 'avg'], ['OBP', 'obp'], ['SLG', 'slg'], ['HR', 'hr'], ['RBI', 'rbi']];
  var rows = [];
  if (sp && sp.post && sp.post[role]) rows.push({ label: 'Postseason', v: sp.post[role], post: true });
  rows.push({ label: 'Regular season', v: d[role], season: true });
  [['last7', 'Last 7 days'], ['last14', 'Last 14 days'], ['last30', 'Last 30 days']].forEach(function (w) {
    rows.push({ label: w[1], v: sp ? (sp[w[0]] && sp[w[0]][role]) : undefined, wait: !sp });
  });
  var meta = [d.hand && d.pos === 'P' ? d.hand + 'HP' : d.pos, d.team].filter(Boolean).join(' · ');
  _plsHeadSet('mlb', d.hand && d.pos === 'P' ? d.hand + 'HP' : d.pos, d.team); // v7.133.0
  var h = '<div class="pll"><div class="pll-meta">' + _escapeHtml(meta) + '</div>';
  h += '<div class="pll-r pll-h"><span>' + _escapeHtml(String(d.season || '')) + '</span>' + cols.map(function (c) { return '<b>' + c[0] + '</b>'; }).join('') + '</div>';
  rows.forEach(function (r, i) {
    var cells = cols.map(function (c) {
      var x = r.v && r.v[c[1]];
      return '<b' + (r.season ? ' data-l="' + c[0] + '"' : '') + '>' + (r.wait ? '<i class="pll-dot"></i>' : (x == null || x === '' ? '—' : _escapeHtml(String(x)))) + '</b>';
    }).join('');
    var g = r.v && r.v.g != null ? '<small>' + r.v.g + ' G</small>' : (!r.wait && !r.v ? '<small>No games</small>' : '');
    h += '<div class="pll-r' + (r.post ? ' post' : '') + (r.season ? ' ssn' : '') + '" style="animation-delay:' + (0.12 + i * 0.04).toFixed(2) + 's"><span>' + _escapeHtml(r.label) + g + '</span>' + cells + '</div>';
  });
  return h + '</div>';
}
function _plsLinesFill(id) {
  var el = document.getElementById('player-lines');
  if (!el) return;
  el.innerHTML = _plsLinesHtml(id);
}

// ── v7.32.0: age · height · which season in the league this is for him,
// right under the name, for every sport (/api/espn?mode=bio — MLB and NHL
// players come from their own leagues' feeds, everyone else from ESPN).
// College players get their class (Junior…) in place of the season, and no
// age: ESPN doesn't carry one for them. Only what came back is shown, and
// nothing at all when the player couldn't be matched by name.
window._sav.bio = window._sav.bio || {};
var PLS_BIO_TTL = 6 * 3600e3;
var PLS_BIO_LG = { mlb: 'MLB', nhl: 'NHL', nfl: 'NFL', cfb: 'CFB', nba: 'NBA', wnba: 'WNBA', cbb: 'College', mls: 'MLS', nwsl: 'NWSL' };
function _plsBioKey(name, id, league) { return league + ':' + (id || '') + ':' + String(name || '').toLowerCase(); }
function _plsBioHtml(name, id, league) {
  if (!PLS_BIO_LG[league] || (!id && !name) || typeof _savGet !== 'function') return '';
  var key = _plsBioKey(name, id, league);
  var again = function () {
    // a lookup that failed is asked again in a couple of minutes, not in six hours
    var f = window._sav.bio[key];
    if (f && f.failed) f.at = Date.now() - PLS_BIO_TTL + 120000;
    if (window._plsBioCur === key) _plsBioFill(name, id, league);
  };
  var d = _savGet('bio', key, '/api/espn?mode=bio&league=' + encodeURIComponent(league) + (id ? '&id=' + encodeURIComponent(id) : '') + '&name=' + encodeURIComponent(name || ''), PLS_BIO_TTL, again);
  var e = window._sav.bio[key];
  if (!d) return (e && e.failed) ? '' : '<div class="plb plb-wait" aria-hidden="true"><span><i class="pll-dot"></i></span><span><i class="pll-dot"></i></span><span><i class="pll-dot"></i></span></div>';
  var cells = [];
  if (d.age != null) cells.push(['Age', String(d.age)]);
  if (d.height) cells.push(['Height', String(d.height)]);
  if (d.seasons != null && Number(d.seasons) > 0) cells.push([PLS_BIO_LG[league] + ' season', typeof _ordinalSuffix === 'function' ? _ordinalSuffix(Number(d.seasons)) : String(d.seasons)]);
  else if (d.cls) cells.push(['Class', String(d.cls).replace(/^redshirt\s+/i, 'RS ')]); // "Redshirt Sophomore" doesn't fit the tile
  _plsFullName(d.name);
  // v7.133.0: a first-year pro gets the Rookie chip; the bio's team and position fill the top when no stat table has
  var chip = document.getElementById('player-chip');
  if (chip) chip.textContent = (Number(d.seasons) === 1 && league !== 'mlb' && league !== 'cfb' && league !== 'cbb') ? 'Rookie' : '';
  if (d.team || d.pos) _plsHeadSet(league, d.pos, d.team, true);
  if (!cells.length) return '';
  return '<div class="plb">' + cells.map(function (c) { return '<span><small>' + _escapeHtml(c[0]) + '</small><b>' + _escapeHtml(c[1]) + '</b></span>'; }).join('') + '</div>';
}
// v7.87.0: a sheet opened from an abbreviated name ("G. Williams") takes
// the full name once the bio lookup has matched the player
function _plsFullName(full) {
  var nm = document.querySelector('#player-link-name .pls-nm') || document.getElementById('player-link-name');
  if (!nm || !full) return;
  var cur = String(nm.textContent || '').trim();
  if (!cur || cur === full) return;
  var a = cur.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(), b = String(full).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (a.split(' ').pop() === b.split(' ').pop() && a.charAt(0) === b.charAt(0) && a.length < b.length) nm.textContent = full;
}
function _plsBioFill(name, id, league) {
  var el = document.getElementById('player-bio');
  if (!el) return;
  window._plsBioCur = _plsBioKey(name, id, league);
  var h = _plsBioHtml(name, id, league);
  if (el.innerHTML !== h) el.innerHTML = h;
}

// ── v7.33.0: football gets what baseball has — this season, last season
// and his career on one table, then every game this season, newest first
// (/api/espn?mode=pstats, NFL and college). The five columns depend on his
// position: a quarterback's passing line, a back's carries, a receiver's
// catches, tackles for a defender, kicks for a kicker. Linemen have no stat
// line, so their card stays as it was.
window._sav.fb = window._sav.fb || {};
var PLS_FB_TTL = 5 * 60e3;
function _plsFbOn(league) { return league === 'nfl' || league === 'cfb' || league === 'nba' || league === 'wnba' || league === 'cbb'; } // v7.87.0: basketball too (v7.91.0: college)
function _plsFbKey(name, id, league) { return league + ':' + (id || '') + ':' + String(name || '').toLowerCase(); }
// is this league between seasons? (the season line the Games page already keeps; baseball falls back to the calendar)
function _plsOff(league) {
  try {
    var P = typeof _gsPhaseState === 'function' ? _gsPhaseState() : null, p = P && P.by && P.by[league];
    if (p && p.phase) return p.phase === 'off';
  } catch (e) {}
  if (league === 'mlb') { var m = new Date().getMonth(); return m >= 10 || m <= 1; }
  return false;
}
function _plsFbRow(cls, label, small, v, n, i, cols, marks) {
  var cells = '';
  // v7.133.0: the season row's numbers are tiles that carry their own label (cols); a game row's first number can be marked hot or warm (marks)
  for (var k = 0; k < n; k++) cells += '<b' + (cols && cols[k] ? ' data-l="' + _escapeHtml(String(cols[k])) + '"' : '') + (marks && marks[k] ? ' class="' + marks[k] + '"' : '') + '>' + (v ? _escapeHtml(String(v[k] == null ? '—' : v[k])) : '—') + '</b>';
  return '<div class="pll-r' + (cls ? ' ' + cls : '') + '" style="animation-delay:' + Math.min(.6, .1 + i * .03).toFixed(2) + 's"><span>' + _escapeHtml(label) + (small ? '<small>' + small + '</small>' : '') + '</span>' + cells + '</div>';
}
function _plsFbHtml(name, id, league) {
  if (!_plsFbOn(league) || (!id && !name) || typeof _savGet !== 'function') return '';
  var key = _plsFbKey(name, id, league);
  var again = function () {
    var f = window._sav.fb[key];
    if (f && f.failed) f.at = Date.now() - PLS_FB_TTL + 60000; // a failed lookup is asked again in a minute
    if (window._plsFbCur === key) _plsFbFill(name, id, league);
  };
  var d = _savGet('fb', key, '/api/espn?mode=pstats&league=' + encodeURIComponent(league) + (id ? '&id=' + encodeURIComponent(id) : '') + '&name=' + encodeURIComponent(name || ''), PLS_FB_TTL, again);
  var e = window._sav.fb[key];
  if (!d) return (e && e.failed) ? '' : '<div class="pll pll-wait"><div class="pll-meta">&nbsp;</div>' + new Array(5).join('<div class="pll-r"><span></span></div>') + '</div>';
  var meta = [d.pos, d.team].filter(Boolean).join(' · ');
  _plsHeadSet(league, d.pos, d.team); // v7.133.0
  if (d.none || !d.cols || !d.cols.length) return meta ? '<div class="pll"><div class="pll-meta">' + _escapeHtml(meta) + '</div></div>' : '';
  var n = d.cols.length, grid = n === 5 ? '' : ' style="--plf-n:' + n + '"';
  var head = function (first, cols, cls) { return '<div class="pll-r pll-h' + (cls ? ' ' + cls : '') + '"><span>' + first + '</span>' + (cols || d.cols).map(function (c) { return '<b>' + _escapeHtml(c) + '</b>'; }).join('') + '</div>'; };
  var gp = function (r) { return _escapeHtml([r.g ? r.g + ' G' : '', r.team || ''].filter(Boolean).join(' · ')); };
  // a kicker's "251-284" needs a little more room than a number does
  var tight = [d.season, d.prev, d.career].some(function (r) { return r && (r.v || []).some(function (x) { return String(x).length > 6; }); });
  var h = '<div class="pll plf' + (tight ? ' tight' : '') + '"' + grid + '><div class="pll-meta">' + _escapeHtml(meta) + '</div>' + head(d.perGame ? 'Per game' : 'Season');
  var i = 0, yl = function (r) { return String(r.label || r.year); };
  // v7.107.0: in the league's offseason the card is his last five seasons and his career, nothing game by game
  if (_plsOff(league) && d.recent && d.recent.length) {
    d.recent.forEach(function (r, k) { h += _plsFbRow(k ? '' : 'ssn', yl(r), gp(r), r.v, n, i++, k ? null : d.cols); });
    if (d.career) h += _plsFbRow('car', 'Career', d.career.g ? _escapeHtml(d.career.g + ' G') : '', d.career.v, n, i++);
    return h + '</div>';
  }
  h += d.season ? _plsFbRow('ssn', yl(d.season) + (d.perGame ? ' per game' : ''), gp(d.season), d.season.v, n, i++, d.cols) : _plsFbRow('ssn', String(d.curLabel || d.cur || ''), 'No games yet', null, n, i++, d.cols);
  if (d.prev) h += _plsFbRow('', yl(d.prev), gp(d.prev), d.prev.v, n, i++);
  if (d.career) h += _plsFbRow('car', 'Career', d.career.g ? _escapeHtml(d.career.g + ' G') : '', d.career.v, n, i++);
  h += '<div class="plf-sub">' + _escapeHtml(String(d.curLabel || d.cur || '')) + ' game by game</div>';
  if (d.log && d.log.length) {
    h += head('Game', d.logCols, 'lgh');
    // v7.133.0: his first number each game against his own average over these games — at or above it is tinted, a big night (35% over) is filled
    var num = function (g) { var x = g && g.v ? parseFloat(String(g.v[0]).replace(/,/g, '')) : NaN; return /^[\d,.]+$/.test(String(g && g.v ? g.v[0] : '')) ? x : NaN; };
    var vals = d.log.map(num).filter(function (x) { return isFinite(x); });
    var avg = vals.length >= 3 ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0;
    d.log.forEach(function (g) {
      var where = (g.at === '@' ? '@ ' : 'vs ') + (g.opp || '');
      var tag = g.tag != null ? g.tag : g.post ? (league === 'cfb' ? 'Bowl' : league === 'cbb' ? 'NCAA' : 'Playoffs') : (g.wk != null ? 'Wk ' + g.wk : '');
      var res = g.res ? '<i class="' + (g.res === 'W' ? 'w' : g.res === 'L' ? 'l' : '') + '">' + _escapeHtml(g.res) + '</i>' + (g.score ? ' ' + _escapeHtml(g.score) : '') : '';
      var x = num(g), mark = avg > 0 && isFinite(x) ? (x >= avg * 1.35 ? 'hot' : x >= avg ? 'warm' : '') : '';
      h += _plsFbRow('lg' + (g.res ? (g.res === 'W' ? ' w' : g.res === 'L' ? ' l' : ' t') : ''), where, [_escapeHtml(tag), res].filter(Boolean).join(' · '), g.v, n, i++, null, mark ? [mark] : null);
    });
  } else h += '<div class="plf-none">No games yet this season.</div>';
  return h + '</div>';
}
function _plsFbFill(name, id, league) {
  var el = document.getElementById('player-lines');
  if (!el) return;
  window._plsFbCur = _plsFbKey(name, id, league);
  var h = _plsFbHtml(name, id, league);
  if (el.innerHTML !== h) el.innerHTML = h;
}

// ── v7.133.0: the top of the card wears his team's colors, every sport —
// the team's primary behind his name, its second color as the edge, the
// badge, the lead tile of his season line and a big night in his game log.
// Team and position come from whichever feed answers: his stat table
// (baseball, football, basketball) or the bio (hockey, soccer). No team
// known (a free agent, a retired player) → the card's own purple.
function _plsHeadReset(league) {
  window._plsHead = { league: league || '', pos: '', team: '', n: 0 };
  var sheet = document.querySelector('#player-link-backdrop > div');
  if (sheet) ['--pl-bg', '--pl-fg', '--pl-acc', '--pl-ink', '--pl-pop', '--pl-popink'].forEach(function (k) { sheet.style.removeProperty(k); });
  ['player-sub', 'player-badge', 'player-chip'].forEach(function (id) { var el = document.getElementById(id); if (el) el.textContent = ''; });
}
function _plsHeadSet(league, pos, team, weak) {
  var H = window._plsHead;
  if (!H || H.league !== league) return;
  // the bio only fills what the stat table didn't say
  if (weak) { if (!H.pos && pos) H.pos = String(pos); if (!H.team && team) H.team = String(team); }
  else { if (pos) H.pos = String(pos); if (team) H.team = String(team); }
  _plsHeadPaint();
}
function _plsHeadPaint() {
  var H = window._plsHead, sheet = document.querySelector('#player-link-backdrop > div');
  if (!H || !sheet) return;
  var sub = document.getElementById('player-sub'), badge = document.getElementById('player-badge');
  if (sub) sub.textContent = [H.pos, H.team].filter(Boolean).join(' · ');
  if (!H.team || typeof _teamLook !== 'function' || typeof _gxLum !== 'function') return;
  var L = _teamLook(H.league, H.team);
  if (!L || !L.known) {
    // the league's color list may still be on its way: look again, a few times
    if (H.n < 4) { H.n++; setTimeout(function () { if (window._plsHead === H) _plsHeadPaint(); }, 900); }
    return;
  }
  var hex = function (c) { return typeof _tcHex === 'function' ? _tcHex(c) : c; };
  var ink = function (c) { return _gxLum(c) > 0.36 ? '#14112E' : '#FFFFFF'; };
  var bg = hex(L.bg) || '#2A2560';
  var acc = hex(L.ring) || hex(L.accent) || '#A89FE8';
  if (Math.abs(_gxLum(acc) - _gxLum(bg)) < 0.08) acc = _gxLum(bg) > 0.4 ? '#14112E' : '#FFFFFF';
  // the same color where it sits on the dark card: lifted until it reads
  // (a near-black second color gives way to the team's own accent or primary first, so the tile stays a team color and not a grey)
  var pop = null, cands = [acc, hex(L.accent), bg];
  for (var j = 0; j < cands.length && !pop; j++) if (cands[j] && _gxLum(cands[j]) >= 0.2) pop = cands[j];
  if (!pop) { pop = hex(L.accent) || bg; for (var i = 0; i < 3 && _gxLum(pop) < 0.24; i++) pop = _gxMix(pop, 0.4); }
  sheet.style.setProperty('--pl-bg', bg);
  sheet.style.setProperty('--pl-fg', ink(bg));
  sheet.style.setProperty('--pl-acc', acc);
  sheet.style.setProperty('--pl-ink', ink(acc));
  sheet.style.setProperty('--pl-pop', pop);
  sheet.style.setProperty('--pl-popink', ink(pop));
  if (badge) { badge.textContent = L.abbr || ''; badge.classList.toggle('long', String(L.abbr || '').length > 3); }
}

// ── the tapped name flies into the sheet's title
function _plsFlip(src, name) {
  var nameEl = document.getElementById('player-link-name');
  if (!nameEl) return;
  nameEl.innerHTML = '<span class="pls-nm">' + _escapeHtml(name || '') + '</span>';
  var tgt = nameEl.firstChild;
  var reduce = typeof _ghReducedMotion === 'function' && _ghReducedMotion();
  if (!src || reduce || !src.getBoundingClientRect || !tgt.animate) return;
  var sr = src.getBoundingClientRect();
  if (!sr.width || !sr.height || sr.bottom < 0 || sr.top > (window.innerHeight || 2000)) return;
  var sheet = document.querySelector('#player-link-backdrop > div');
  var dy0 = 0;
  try { var tf = sheet ? getComputedStyle(sheet).transform : 'none'; if (tf && tf !== 'none' && window.DOMMatrixReadOnly) dy0 = new DOMMatrixReadOnly(tf).m42; } catch (e) { dy0 = 0; }
  var tr = tgt.getBoundingClientRect();
  var tcs = getComputedStyle(tgt);
  var ghost = document.createElement('div');
  ghost.className = 'pls-ghost';
  ghost.textContent = name || '';
  ghost.style.fontSize = tcs.fontSize; ghost.style.fontWeight = tcs.fontWeight; ghost.style.fontFamily = tcs.fontFamily; ghost.style.letterSpacing = tcs.letterSpacing;
  document.body.appendChild(ghost);
  var W = ghost.offsetWidth || tr.width, H = ghost.offsetHeight || tr.height;
  var sx = sr.left + sr.width / 2 - W / 2, sy = sr.top + sr.height / 2 - H / 2;
  var ex = tr.left + tr.width / 2 - W / 2, ey = tr.top - dy0 + tr.height / 2 - H / 2;
  var k0 = Math.max(.35, Math.min(1.4, sr.height / H));
  tgt.style.opacity = '0';
  src.classList.add('pls-src');
  var a = ghost.animate([
    { transform: 'translate(' + sx + 'px,' + sy + 'px) scale(' + k0 + ')', opacity: .95, offset: 0 },
    { transform: 'translate(' + (sx + (ex - sx) * .55) + 'px,' + (sy + (ey - sy) * .5 - 26) + 'px) scale(' + (k0 + (1 - k0) * .7) + ')', opacity: 1, offset: .55 },
    { transform: 'translate(' + ex + 'px,' + ey + 'px) scale(1)', opacity: 1, offset: 1 }
  ], { duration: 520, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'forwards' });
  var done = function () { tgt.style.opacity = ''; if (ghost.parentNode) ghost.parentNode.removeChild(ghost); src.classList.remove('pls-src'); };
  a.onfinish = done;
  setTimeout(done, 900);
}

(function () {
  if (typeof openPlayerLinkSheet !== 'function') return;
  var orig = openPlayerLinkSheet;
  openPlayerLinkSheet = function (name, id, league) {
    var ev = window.event, src = null;
    if (ev) {
      src = ev.currentTarget && ev.currentTarget.getBoundingClientRect ? ev.currentTarget : null;
      if (!src && ev.target && ev.target.closest) src = ev.target.closest('[data-name]');
    }
    if (src && src.closest && src.closest('#player-link-backdrop')) src = null; // tapped from inside the sheet
    var r = orig.apply(this, arguments);
    _plsHeadReset(league); // v7.133.0
    var lines = document.getElementById('player-lines');
    window._plsFbCur = null;
    if (lines) { if (league === 'mlb' && id) _plsLinesFill(id); else if (_plsFbOn(league)) _plsFbFill(name, id, league); else lines.innerHTML = ''; }
    window._plsSrc = src; window._plsSrcId = id != null ? String(id) : null;
    try { _plsFlip(src, name); } catch (e) { console.error('[player sheet]', e); }
    // after the flip, so a cached bio's full name isn't overwritten by the tapped one
    try { _plsBioFill(name, id, league); } catch (e) { console.error('[player bio]', e); }
    return r;
  };
})();

// ── v7.14.2: closing is the open in reverse — the sheet slides away and
// the name flies back to where it was tapped (or the same player's name if
// the page re-rendered meanwhile). Drag the sheet down to close it too.
function _plsBackTarget() {
  var src = window._plsSrc;
  if (src && document.body.contains(src)) return src;
  var id = window._plsSrcId;
  if (!id) return null;
  var list = document.querySelectorAll('.screen.active [data-id="' + id.replace(/"/g, '') + '"]');
  for (var i = 0; i < list.length; i++) { var r = list[i].getBoundingClientRect(); if (r.width && r.bottom > 0 && r.top < (window.innerHeight || 2000)) return list[i]; }
  return null;
}
function _plsFlyBack() {
  var nm = document.querySelector('#player-link-name .pls-nm'), dst = _plsBackTarget();
  if (!nm || !dst || !nm.animate) return;
  var a = nm.getBoundingClientRect(), b = dst.getBoundingClientRect();
  if (!a.width || !b.width) return;
  var cs = getComputedStyle(nm);
  var ghost = document.createElement('div');
  ghost.className = 'pls-ghost';
  ghost.textContent = nm.textContent;
  ghost.style.fontSize = cs.fontSize; ghost.style.fontWeight = cs.fontWeight; ghost.style.fontFamily = cs.fontFamily; ghost.style.letterSpacing = cs.letterSpacing;
  document.body.appendChild(ghost);
  var W = ghost.offsetWidth || a.width, H = ghost.offsetHeight || a.height;
  var sx = a.left + a.width / 2 - W / 2, sy = a.top + a.height / 2 - H / 2;
  var ex = b.left + b.width / 2 - W / 2, ey = b.top + b.height / 2 - H / 2;
  var k1 = Math.max(.35, Math.min(1.4, b.height / H));
  nm.style.opacity = '0';
  dst.classList.add('pls-src');
  var an = ghost.animate([
    { transform: 'translate(' + sx + 'px,' + sy + 'px) scale(1)', opacity: 1 },
    { transform: 'translate(' + (sx + (ex - sx) * .45) + 'px,' + (sy + (ey - sy) * .5 - 22) + 'px) scale(' + (1 + (k1 - 1) * .4) + ')', opacity: 1, offset: .45 },
    { transform: 'translate(' + ex + 'px,' + ey + 'px) scale(' + k1 + ')', opacity: .9 }
  ], { duration: 400, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  var done = function () {
    if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
    dst.classList.remove('pls-src');
  };
  an.onfinish = function () {
    // the real name fades back in under the ghost
    dst.style.transition = 'opacity .18s'; dst.classList.remove('pls-src');
    ghost.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = done;
  };
  setTimeout(done, 900);
}
(function () {
  if (typeof closePlayerLinkSheet !== 'function') return;
  closePlayerLinkSheet = function () {
    var backdrop = document.getElementById('player-link-backdrop');
    if (!backdrop || backdrop.style.display === 'none' || backdrop.classList.contains('pls-out')) return;
    window._savSheetId = null;
    var sheet = backdrop.firstElementChild;
    var reduce = typeof _ghReducedMotion === 'function' && _ghReducedMotion();
    if (reduce) { backdrop.style.display = 'none'; if (sheet) sheet.style.transform = ''; return; }
    try { _plsFlyBack(); } catch (e) { console.error('[player sheet]', e); }
    // a drag may have left the sheet part-way down: slide on from there
    var from = sheet && sheet.style.transform ? sheet.style.transform : 'translateY(0px)';
    if (sheet && sheet.animate) {
      sheet.style.transition = '';
      sheet.animate([{ transform: from }, { transform: 'translateY(105%)' }], { duration: 360, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
    }
    clearTimeout(window._plsCloseT);
    backdrop.classList.remove('pls-in'); backdrop.classList.add('pls-out');
    window._plsCloseT = setTimeout(function () {
      backdrop.style.display = 'none'; backdrop.classList.remove('pls-out');
      if (sheet) { sheet.style.transform = ''; if (sheet.getAnimations) sheet.getAnimations().forEach(function (x) { x.cancel(); }); }
      var nm = document.querySelector('#player-link-name .pls-nm'); if (nm) nm.style.opacity = '';
    }, 380);
  };
})();
// drag down from the top of the sheet to close it
(function () {
  var backdrop = document.getElementById('player-link-backdrop');
  var sheet = backdrop && backdrop.firstElementChild;
  if (!sheet) return;
  var y0 = null, dy = 0, t0 = 0;
  sheet.addEventListener('touchstart', function (e) {
    if (sheet.scrollTop > 0 || !e.touches || e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); sheet.style.transition = 'none';
  }, { passive: true });
  sheet.addEventListener('touchmove', function (e) {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0 && sheet.scrollTop <= 0) sheet.style.transform = 'translateY(' + dy + 'px)';
    else if (dy === 0) sheet.style.transform = '';
  }, { passive: true });
  sheet.addEventListener('touchend', function () {
    if (y0 == null) return;
    var fast = dy > 40 && Date.now() - t0 < 250;
    y0 = null;
    if (dy > 110 || fast) { closePlayerLinkSheet(); return; }
    sheet.style.transition = 'transform .3s cubic-bezier(.2,.8,.2,1)';
    sheet.style.transform = '';
    setTimeout(function () { sheet.style.transition = ''; }, 320);
  });
})();
