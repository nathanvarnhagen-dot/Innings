// ══ COLLEGE FOOTBALL PLAYOFF BRACKET (v7.134.0) ═══════════════════════════
// The trophy on the college football Games page (and "Bracket" in its rail)
// opens this. All twelve teams on one screen with no sideways scrolling: the
// two halves of the bracket run in from the top and the bottom and meet at the
// National Championship in the middle.
//   top half     First round 8/9, 5/12 → Quarterfinals 1, 4 → Semifinal
//   bottom half  Semifinal ← Quarterfinals 2, 3 ← First round 7/10, 6/11
// Every team row wears its colors; a loser goes quiet. Tap a bowl's name to
// open that game. In a game that hasn't kicked off, tap a team to send it
// through — your picks ride forward (dashed, "Pick") until the real result
// replaces them, and they are kept on this phone for the season.
// Data: /api/espn?league=cfb&mode=bracket → { season, prior, games[],
// slots: { r1[4], qf[4], sf[2], final } } — ESPN's own playoff games, so the
// bracket only exists once the committee sets the field in December.
// Depends on: nav, _teamLook (team-colors.js), openGameScreen, _escapeHtml.
window._cfp = window._cfp || { data: null, at: 0, loading: false, picks: {}, timer: null };
var CFP_TTL = 5 * 60e3, CFP_DK = '#15112F';
// who feeds each game: a bye, or the winner of an earlier one
var CFP_FEED = {
  'qf-0': ['bye', 'r1-0'], 'qf-1': ['bye', 'r1-1'], 'qf-2': ['bye', 'r1-2'], 'qf-3': ['bye', 'r1-3'],
  'sf-0': ['qf-0', 'qf-1'], 'sf-1': ['qf-2', 'qf-3'], 'final': ['sf-0', 'sf-1']
};
var CFP_R1_SEEDS = [[8, 9], [5, 12], [7, 10], [6, 11]], CFP_BYE = [1, 4, 2, 3];
var CFP_CUP = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7l-1-3h-5z"/></svg>';

function openCfpBracket() {
  nav('cfp-bracket');
  _cfpLoadPicks();
  _cfpRender();
  _cfpLoad(false);
  _cfpTick();
}
function _cfpOnScreen() {
  var s = document.getElementById('screen-cfp-bracket');
  return !!(s && s.classList.contains('active'));
}
// while a playoff game is on, the bracket keeps itself current
function _cfpTick() {
  var C = window._cfp;
  if (C.timer) { clearInterval(C.timer); C.timer = null; }
  C.timer = setInterval(function () {
    if (!_cfpOnScreen()) { clearInterval(C.timer); C.timer = null; return; }
    var live = C.data && (C.data.games || []).some(function (g) { return g.state === 'in'; });
    if (live || Date.now() - C.at > CFP_TTL) _cfpLoad(true);
  }, 30e3);
}
function _cfpLoad(force) {
  var C = window._cfp;
  if (C.loading || (!force && C.data && Date.now() - C.at < CFP_TTL)) return;
  C.loading = true;
  fetch('/api/espn?league=cfb&mode=bracket')
    .then(function (r) { return r.json(); })
    .then(function (d) {
      C.loading = false;
      if (!d || d.error || !d.slots) throw new Error((d && d.error) || 'no bracket');
      var seasonWas = C.data && C.data.season;
      C.data = d; C.at = Date.now();
      if (seasonWas !== d.season) _cfpLoadPicks();
      if (_cfpOnScreen()) _cfpRender();
    })
    .catch(function (err) {
      C.loading = false;
      console.error('[cfp bracket]', err);
      if (!C.data && _cfpOnScreen()) _cfpMsg('The bracket isn’t available right now.');
    });
}
function _cfpMsg(text) {
  var el = document.getElementById('cfp-content');
  if (el) el.innerHTML = '<div class="ns-msg">' + _escapeHtml(text) + '</div>';
}

// ── picks (kept on this phone, per season) ──
function _cfpPickKey() { var D = window._cfp.data; return 'inn_cfp_picks_' + (D ? D.season : 'x'); }
function _cfpLoadPicks() {
  var p = {};
  try { p = JSON.parse(localStorage.getItem(_cfpPickKey()) || '{}') || {}; } catch (e) { p = {}; }
  window._cfp.picks = p && typeof p === 'object' ? p : {};
}
function _cfpSavePicks() {
  try { localStorage.setItem(_cfpPickKey(), JSON.stringify(window._cfp.picks)); } catch (e) {}
}

// ── who is in each game ──
function _cfpGame(key) {
  var S = (window._cfp.data || {}).slots || {};
  if (key === 'final') return S.final || null;
  var p = key.split('-');
  return (S[p[0]] || [])[Number(p[1])] || null;
}
function _cfpDecided(g) { return !!(g && g.state === 'post' && (g.home.won || g.away.won)); }
// the two sides of a game, top then bottom: { t: team, pick: bool } or null
function _cfpSides(key) {
  var g = _cfpGame(key);
  var real = g ? [g.home, g.away].filter(function (t) { return t && !t.tbd; }) : [];
  if (key.indexOf('r1-') === 0) {
    // the host (the higher seed) on top
    var o = real.slice().sort(function (a, b) { return (a.seed || 99) - (b.seed || 99); });
    return [o[0] ? { t: o[0], pick: false } : null, o[1] ? { t: o[1], pick: false } : null];
  }
  var feed = CFP_FEED[key] || [null, null];
  var from = feed.map(function (f) { return f === 'bye' ? null : _cfpWinner(f); });
  var out = [null, null], used = {};
  // a team ESPN already lists goes where its earlier game puts it
  from.forEach(function (w, i) {
    if (!w) return;
    var hit = real.filter(function (t) { return t.id === w.t.id; })[0];
    if (hit) { out[i] = { t: hit, pick: false }; used[hit.id] = 1; }
  });
  var rest = real.filter(function (t) { return !used[t.id]; });
  // the bye first, then whatever place is still open (a real team outranks a pick)
  feed.forEach(function (f, i) { if (f === 'bye' && !out[i] && rest.length) out[i] = { t: rest.shift(), pick: false }; });
  [0, 1].forEach(function (i) { if (!out[i] && rest.length && !(from[i] && !from[i].pick)) out[i] = { t: rest.shift(), pick: false }; });
  [0, 1].forEach(function (i) { if (!out[i] && from[i]) out[i] = { t: from[i].t, pick: from[i].pick, fwd: true }; });
  return out;
}
function _cfpWinner(key) {
  var g = _cfpGame(key);
  if (_cfpDecided(g)) { var w = g.home.won ? g.home : g.away; return w.tbd ? null : { t: w, pick: false }; }
  if (g && g.state === 'in') return null; // a game in progress decides itself
  var id = window._cfp.picks[key];
  if (!id) return null;
  var s = _cfpSides(key).filter(function (x) { return x && x.t.id === id; })[0];
  return s ? { t: s.t, pick: true } : null;
}
function _cfpCanPick(key) {
  var g = _cfpGame(key);
  if (g && g.state !== 'pre') return false;
  var s = _cfpSides(key);
  return !!(s[0] && s[1]);
}
function cfpPick(key, id) {
  if (!_cfpCanPick(key)) return;
  var P = window._cfp.picks;
  if (P[key] === id) delete P[key]; else P[key] = id;
  _cfpSavePicks();
  _cfpRender();
}
function cfpResetPicks() { window._cfp.picks = {}; _cfpSavePicks(); _cfpRender(); }
function cfpOpen(key) {
  var g = _cfpGame(key);
  if (!g || typeof openGameScreen !== 'function') return;
  if (g.home.tbd && g.away.tbd) return;
  var d = g.start ? new Date(g.start) : new Date();
  var day = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  openGameScreen(g.id, g.away.name || 'TBD', g.home.name || 'TBD', 'cfb', day);
}

// ── drawing ──
function _cfpLook(t) {
  var L = typeof _teamLook === 'function' ? _teamLook('cfb', t.name || '', t.abbr, t.color, t.alt) : { bg: '#3D3580', fg: '#FFFFFF' };
  return { bg: L.bg, fg: L.fg, edge: L.ring || L.accent || '#A89FE8', abbr: t.abbr || L.abbr || String(t.name || '').slice(0, 4).toUpperCase() };
}
function _cfpWhen(g) {
  if (!g) return '';
  if (g.state === 'post') return 'Final';
  if (g.state === 'in') return '<i class="cfp-live"></i>' + _escapeHtml(g.detail || 'Live');
  if (g.off) return _escapeHtml(g.off);
  if (!g.start) return '';
  var d = new Date(g.start), n = new Date();
  var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  if (same) return _escapeHtml(d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
  return _escapeHtml(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
}
function _cfpRoundTag(key) { return key === 'final' ? '' : key.indexOf('qf') === 0 ? 'QF' : key.indexOf('sf') === 0 ? 'SF' : ''; }
function _cfpBowlName(key) {
  var g = _cfpGame(key);
  if (g && g.bowl) return g.bowl;
  return key === 'final' ? 'National Championship' : key.indexOf('r1') === 0 ? 'First round' : key.indexOf('qf') === 0 ? 'Quarterfinal' : 'Semifinal';
}
// what to say in an empty place: who the winner will come from
function _cfpWaiting(key, i) {
  var f = (CFP_FEED[key] || [])[i];
  if (!f) return 'To be decided';
  if (f === 'bye') return 'No. ' + CFP_BYE[Number(key.split('-')[1])] + ' seed';
  if (f.indexOf('r1-') === 0) { var s = CFP_R1_SEEDS[Number(f.split('-')[1])]; return 'Winner ' + s[0] + ' / ' + s[1]; }
  return _cfpBowlName(f).replace(/ Bowl$/, '') + ' winner';
}
function _cfpTeamRow(key, side, i, big) {
  var g = _cfpGame(key);
  if (!side) return '<div class="cfp-t tbd"><span class="sd"></span><span class="ab">' + _escapeHtml(_cfpWaiting(key, i)) + '</span></div>';
  var t = side.t, L = _cfpLook(t), done = _cfpDecided(g), live = g && g.state === 'in';
  // the score belongs to this game only — a team riding forward from an earlier round has none here
  var inGame = g && !side.fwd && [g.home, g.away].some(function (x) { return x.id === t.id; });
  var sc = inGame && (done || live) && t.score != null ? t.score : null;
  var lost = done && inGame && !t.won, won = done && inGame && t.won;
  var picked = !done && !live && window._cfp.picks[key] === t.id;
  var can = _cfpCanPick(key);
  var cls = 'cfp-t' + (lost ? ' lost' : '') + (won ? ' won' : '') + (side.pick ? ' fwd' : '') + (picked ? ' picked' : '');
  var bg = lost ? '' : 'background:linear-gradient(105deg,' + L.bg + ' 0%,' + L.bg + ' 66%,' + L.edge + ' 66%,' + L.edge + ' 68%,' + CFP_DK + ' 68%);color:' + L.fg;
  var right = sc != null ? '<b class="sc">' + sc + '</b>' : picked ? '<b class="pk">Pick</b>' : side.pick ? '<b class="pk dim">Pick</b>' : '';
  var name = big ? (t.short || t.name || L.abbr) : L.abbr;
  var label = (t.seed ? 'No. ' + t.seed + ' ' : '') + (t.name || L.abbr) + (sc != null ? ', ' + sc : '') + (won ? ', won' : lost ? ', lost' : picked ? ', your pick' : '');
  var tag = can ? 'button type="button" onclick="cfpPick(\'' + key + '\',\'' + _escapeHtml(String(t.id)).replace(/'/g, '') + '\')" aria-pressed="' + picked + '"' : 'div';
  return '<' + tag + ' class="' + cls + '" style="' + bg + '" aria-label="' + _escapeHtml(label) + '">' +
    '<span class="sd">' + (t.seed || '') + '</span><span class="ab">' + _escapeHtml(name) + '</span>' + right + '</' + (can ? 'button' : 'div') + '>';
}
function _cfpCard(key, big) {
  var g = _cfpGame(key), s = _cfpSides(key);
  var tag = _cfpRoundTag(key), bowl = _cfpBowlName(key);
  var openable = g && !(g.home.tbd && g.away.tbd);
  // a half-width card has room for "Peach", not "Peach Bowl"; a first-round game is named for its host's campus
  var shown = big ? bowl : bowl.replace(/ Bowl$/, '');
  if (key.indexOf('r1-') === 0 && s[0]) shown = 'At ' + _cfpLook(s[0].t).abbr;
  var head = (tag ? '<i>' + tag + '</i>' : '') + '<span>' + _escapeHtml(shown) + '</span><em>' + _cfpWhen(g) + '</em>';
  return '<div class="cfp-g' + (big ? ' big' : '') + (g && g.state === 'in' ? ' live' : '') + '">' +
    (openable ? '<button type="button" class="cfp-gh" onclick="cfpOpen(\'' + key + '\')" aria-label="Open ' + _escapeHtml(bowl) + '">' + head + '</button>' : '<div class="cfp-gh">' + head + '</div>') +
    _cfpTeamRow(key, s[0], 0, big) + _cfpTeamRow(key, s[1], 1, big) + '</div>';
}
function _cfpLines(kind) {
  var d = { straight: 'M25 0V20M75 0V20', merge: 'M25 0V10H75V0M50 10V20', one: 'M50 0V20', split: 'M50 0V10M25 20V10H75V20' }[kind];
  return '<svg class="cfp-ln" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" vector-effect="non-scaling-stroke"/></svg>';
}
function _cfpFinalCard() {
  var g = _cfpGame('final'), s = _cfpSides('final'), w = _cfpWinner('final');
  var where = g ? [g.venue, g.city].filter(Boolean).join(' · ') : '';
  var when = '';
  if (g && g.start && g.state === 'pre') {
    var d = new Date(g.start);
    when = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (g.network ? ' · ' + g.network : '');
  }
  var champ = '';
  if (w) {
    var L = _cfpLook(w.t);
    champ = '<div class="cfp-champ" style="background:linear-gradient(105deg,' + L.bg + ' 0%,' + L.bg + ' 72%,' + L.edge + ' 72%,' + L.edge + ' 74%,' + CFP_DK + ' 74%);color:' + L.fg + '">' + CFP_CUP +
      '<div><small>' + (w.pick ? 'Your champion' : 'National champions') + '</small><b>' + _escapeHtml(w.t.short || w.t.name || L.abbr) + '</b></div></div>';
  }
  var openable = g && !(g.home.tbd && g.away.tbd);
  var head = '<span>National Championship</span><em>' + _cfpWhen(g) + '</em>';
  return '<div class="cfp-g big fin' + (g && g.state === 'in' ? ' live' : '') + '">' +
    (openable ? '<button type="button" class="cfp-gh" onclick="cfpOpen(\'final\')" aria-label="Open the National Championship">' + head + '</button>' : '<div class="cfp-gh">' + head + '</div>') +
    _cfpTeamRow('final', s[0], 0, true) + _cfpTeamRow('final', s[1], 1, true) +
    (where || when ? '<div class="cfp-ft">' + _escapeHtml([when, where].filter(Boolean).join(' — ')) + '</div>' : '') + champ + '</div>';
}
function _cfpSub() {
  var D = window._cfp.data, el = document.getElementById('cfp-sub');
  if (!el) return;
  if (!D) { el.textContent = ''; return; }
  var yr = D.season + '–' + String(D.season + 1).slice(-2);
  var games = D.games || [], txt = yr + ' season';
  var w = _cfpWinner('final');
  var live = games.filter(function (g) { return g.state === 'in'; })[0];
  var next = games.filter(function (g) { return g.state === 'pre' && g.start; }).sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); })[0];
  if (w && !w.pick) txt = yr + ' · ' + (w.t.short || w.t.name) + ' won it all';
  else if (live) txt = yr + ' · ' + live.bowl + ' is on now';
  else if (next) {
    var d = new Date(next.start);
    txt = yr + ' · Next: ' + next.bowl + ', ' + d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  el.textContent = txt;
}
function _cfpRender() {
  var el = document.getElementById('cfp-content'), D = window._cfp.data;
  if (!el) return;
  _cfpSub();
  if (!D) { _cfpMsg('Loading the bracket…'); return; }
  if (!(D.games || []).length) {
    el.innerHTML = '<div class="cfp-empty">' + CFP_CUP + '<b>The field isn’t set yet</b><span>The committee names the twelve teams in early December. The bracket shows up here the moment it does.</span></div>';
    return;
  }
  var picks = Object.keys(window._cfp.picks).some(function (k) { return !!_cfpWinner(k) && _cfpWinner(k).pick; });
  var open = ['r1-0', 'r1-1', 'r1-2', 'r1-3', 'qf-0', 'qf-1', 'qf-2', 'qf-3', 'sf-0', 'sf-1', 'final'].some(_cfpCanPick);
  var html = '';
  if (D.prior) html += '<div class="cfp-note">Last season’s bracket. This season’s field is set in early December.</div>';
  if (open || picks) html += '<div class="cfp-hint"><span>' + (open ? 'Tap a team to send it through. Tap a bowl’s name to open the game.' : 'Your picks are in.') + '</span>' +
    (picks ? '<button type="button" onclick="cfpResetPicks()">Clear picks</button>' : '') + '</div>';
  html += '<div class="cfp-b">' +
    '<div class="cfp-rd">First round</div>' +
    '<div class="cfp-two">' + _cfpCard('r1-0') + _cfpCard('r1-1') + '</div>' + _cfpLines('straight') +
    '<div class="cfp-two">' + _cfpCard('qf-0') + _cfpCard('qf-1') + '</div>' + _cfpLines('merge') +
    '<div class="cfp-one">' + _cfpCard('sf-0', true) + '</div>' + _cfpLines('one') +
    _cfpFinalCard() + _cfpLines('one') +
    '<div class="cfp-one">' + _cfpCard('sf-1', true) + '</div>' + _cfpLines('split') +
    '<div class="cfp-two">' + _cfpCard('qf-2') + _cfpCard('qf-3') + '</div>' + _cfpLines('straight') +
    '<div class="cfp-two">' + _cfpCard('r1-2') + _cfpCard('r1-3') + '</div>' +
    '<div class="cfp-rd">First round</div>' +
    '</div>';
  el.innerHTML = html;
}
