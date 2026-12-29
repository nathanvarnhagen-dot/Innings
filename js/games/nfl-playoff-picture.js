// ══ NFL PLAYOFF PICTURE + DIVISION STANDINGS (v7.127.0) ═══════════════════
// The trophy on the NFL Games page still opens the Playoff Picture screen
// (playoffs-and-favorite-teams.js). For the NFL that screen is now two pages
// with a switch at the top:
//   Playoff picture — AFC and NFC side by side, seeds 1-7 in each team's
//     colors (Bye / Div / WC, a check once a team has clinched), the cut
//     line, then who's still alive and how far back.
//   Play it out (v7.129.0, was First round) — both conferences side by side:
//     the bye, then Wild card, Divisional and Conference games you tap a
//     winner in, meeting at the Super Bowl. Picks run on the simulator's own
//     engine (ppPickWinner / ppPickWs / _ppMatchupTeams), which reseeds after
//     the wild card round. It replaces the simulator that sat under Picture.
//   Divisions — AFC / NFC tabs, the four divisions each, W-L(-T) and GB.
// MLB's Playoff Picture is untouched (the switch never shows for it).
// Data: /api/espn?league=nfl&mode=standings → { afc, nfc: { picture[],
// divisions[], seeds[], wildcardRace[] }, teamColors }. A payload without
// picture[] (an old cached copy) falls back to the screen as it was.
// Depends on: _teamLook (team-colors.js), _ppTabsHtml, _ppBracketHtml,
// _ppMatchupTeams, ppPickWinner, ppPickWs, ppResetPicks, _ppTeamTap, ppShowTab
// (playoffs-and-favorite-teams.js), _escapeHtml.
window._ppView = window._ppView || 'picture';
var NPP_DK = '#15112F', NPP_G = '#9BE8AC', NPP_LV = '#CECBF6', NPP_CO = '#F0936B';
var NPP_CHECK = '<svg class="npp-ck" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Clinched"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';

function _nppOn() {
  var D = window._ppData;
  return window._ppSport === 'nfl' && !!(D && D.afc && D.nfc && (D.afc.picture || []).length >= 7 && (D.nfc.picture || []).length >= 7);
}
function _nppLook(t) {
  var C = ((window._ppData || {}).teamColors || {})[t.abbr] || {};
  var L = typeof _teamLook === 'function' ? _teamLook('nfl', t.full || t.name || '', t.abbr, C.color, C.alt) : { bg: '#3D3580', fg: '#FFFFFF' };
  return { bg: L.bg, fg: L.fg, edge: L.ring || L.accent || '#A89FE8', abbr: L.abbr || t.abbr || String(t.name || '').slice(0, 3).toUpperCase() };
}
function _nppSplit(L, stop) {
  return 'background:linear-gradient(105deg,' + L.bg + ' 0%,' + L.bg + ' ' + stop + '%,' + L.edge + ' ' + stop + '%,' + L.edge + ' ' + (stop + 1.5) + '%,' + NPP_DK + ' ' + (stop + 1.5) + '%)';
}
function _nppRec(t) { return t.w + '-' + t.l + (t.t ? '-' + t.t : ''); }
// games back of a team, a tie counting as half a win and half a loss
function _nppBack(lead, t) {
  var lt = lead.t || 0, tt = t.t || 0;
  return ((lead.w + lt / 2) - (t.w + tt / 2) + (t.l + tt / 2) - (lead.l + lt / 2)) / 2;
}
function _nppGb(g) {
  if (g <= 0) return '–';
  var whole = Math.floor(g);
  return (whole ? whole : '') + (g % 1 ? '½' : '');
}
function _nppClinched(t) { return !!t.clinch && /[xyz*]/.test(t.clinch); }

// ── the switch (and which of the old header rows show under it) ──
function _nppChrome() {
  var sw = document.getElementById('pp-switch'), tabs = document.getElementById('pp-tabs'), asof = document.getElementById('pp-asof'), title = document.getElementById('pp-title');
  if (!sw) return;
  // MLB, or an NFL payload this page can't draw: the screen as it was
  var legacy = window._ppSport !== 'nfl' || (window._ppData && !_nppOn());
  if (legacy) {
    sw.style.display = 'none'; sw.innerHTML = '';
    if (tabs) tabs.style.display = 'flex';
    if (asof) asof.style.display = '';
    if (title) title.textContent = 'Playoff Picture';
    return;
  }
  var v = window._ppView === 'div' ? 'div' : window._ppView === 'wc' ? 'wc' : 'picture';
  sw.style.display = 'block';
  sw.className = v === 'div' ? '' : 'npp-solo';
  sw.innerHTML = '<div class="npp-sw" role="tablist" aria-label="Standings view">' + [['picture', 'Picture'], ['wc', 'Play it out'], ['div', 'Divisions']].map(function (b) {
    return '<button type="button" role="tab" aria-selected="' + (v === b[0]) + '" class="' + (v === b[0] ? 'on' : '') + '" onclick="nppView(\'' + b[0] + '\')">' + b[1] + '</button>';
  }).join('') + '</div>';
  if (tabs) tabs.style.display = v === 'div' ? 'flex' : 'none';
  if (asof) asof.style.display = v === 'div' ? 'none' : '';
  if (title) title.textContent = v === 'div' ? 'Division Standings' : v === 'wc' ? 'Play It Out' : 'Playoff Picture';
}
function nppView(v) {
  window._ppView = v === 'div' ? 'div' : v === 'wc' ? 'wc' : 'picture';
  if (window._ppTab !== 'nfc') window._ppTab = 'afc';
  ppShowTab(window._ppTab);
  var c = document.getElementById('pp-content');
  if (c && c.parentNode) c.parentNode.scrollTop = 0;
}

// ── Playoff picture: one conference's column ──
function _nppInRow(t) {
  var L = _nppLook(t);
  var tag = t.seed === 1 ? 'Bye' : t.seed <= 4 ? 'Div' : 'WC';
  return '<div class="npp-row" style="' + _nppSplit(L, 54) + '"' + _ppTeamTap(t) + '>' +
    '<span class="npp-sd" style="color:' + _escapeHtml(L.fg) + '">' + t.seed + '</span>' +
    '<span class="npp-ab" style="color:' + _escapeHtml(L.fg) + '">' + _escapeHtml(L.abbr) + (_nppClinched(t) ? NPP_CHECK : '') + '</span>' +
    '<span class="npp-rt"><b>' + _nppRec(t) + '</b><i style="color:' + (t.seed <= 4 ? NPP_G : NPP_LV) + '">' + tag + '</i></span></div>';
}
function _nppHuntRow(t, seven) {
  var L = _nppLook(t), g = _nppBack(seven, t);
  return '<div class="npp-hunt" style="border-left-color:' + _escapeHtml(L.bg) + '"' + _ppTeamTap(t) + '>' +
    '<span class="npp-sd">' + t.seed + '</span><span class="npp-ab">' + _escapeHtml(L.abbr) + '</span>' +
    '<span class="npp-rt"><b>' + _nppRec(t) + '</b><i style="color:' + NPP_CO + '">' + (g <= 0 ? 'Tied for 7th' : _nppGb(g) + ' back') + '</i></span></div>';
}
function _nppColHtml(key) {
  var list = window._ppData[key].picture, seven = list[6], rest = list.slice(7);
  // ESPN marks eliminated teams once there are any; before that, just the nearest three
  var known = list.some(function (t) { return t.clinch === 'e'; });
  var alive = rest.filter(function (t) { return t.clinch !== 'e'; });
  var show = alive.slice(0, known ? 5 : 3);
  var foot = [];
  if (alive.length > show.length) foot.push((alive.length - show.length) + (known ? ' more in the hunt' : ' more below the line'));
  if (rest.length > alive.length) foot.push((rest.length - alive.length) + ' eliminated');
  return '<div class="ns3-card npp-col">' +
    '<div class="npp-hd"><span>' + key.toUpperCase() + '</span><i></i><em>In</em></div>' +
    list.slice(0, 7).map(_nppInRow).join('') +
    (show.length ? '<div class="npp-cut"><i></i><span>Cut line</span><i></i></div>' + show.map(function (t) { return _nppHuntRow(t, seven); }).join('') : '') +
    (foot.length ? '<div class="npp-foot">' + foot.join(' · ') + '</div>' : '') +
    '</div>';
}
function _nppPictureHtml() {
  return '<div class="npp-cols">' + _nppColHtml('afc') + _nppColHtml('nfc') + '</div>' +
    '<div class="npp-key"><span><b style="color:' + NPP_G + '">BYE · DIV</b> division leader</span><span><b style="color:' + NPP_LV + '">WC</b> wild card</span><span>' + NPP_CHECK + ' clinched</span></div>';
}
// ── Play it out: tap a winner in every round, through the Super Bowl ──
// s is one of the simulator's seed objects ({ seed, team, rec }); the
// picture's team at that seed carries the colors and the abbreviation.
function _nppHalf(conf, id, s, picked, right) {
  var t = (window._ppData[conf].picture || [])[s.seed - 1] || { name: s.team, full: s.team };
  var L = _nppLook(t), on = picked && picked.team === s.team, off = picked && !on;
  return '<button type="button" class="npp-h' + (right ? ' r' : '') + (on ? ' on' : '') + (off ? ' off' : '') + '" style="background:' + _escapeHtml(L.bg) + ';color:' + _escapeHtml(L.fg) + '"' +
    ' data-league="' + _escapeHtml(conf) + '" data-id="' + _escapeHtml(id) + '" data-team="' + _escapeHtml(s.team) + '" onclick="nppPick(this)" aria-pressed="' + !!on + '">' +
    (right ? '' : '<i>' + s.seed + '</i>') + '<b>' + _escapeHtml(L.abbr) + '</b>' + (right ? '<i>' + s.seed + '</i>' : '') + (on ? NPP_CHECK : '') + '</button>';
}
function nppPick(btn) {
  var d = btn.dataset;
  if (d.id === 'ws') ppPickWs(d.team); else ppPickWinner(d.league, d.id, d.team);
}
function _nppGameHtml(conf, id) {
  var teams = _ppMatchupTeams(conf, id);
  if (!teams[0] || !teams[1]) return '<div class="npp-tbd">Pick the round above</div>';
  // the better seed is at home, on the right
  var pair = teams.slice().sort(function (a, b) { return b.seed - a.seed; }), picked = window._ppPicks[conf + '-' + id];
  return '<div class="npp-g">' + _nppHalf(conf, id, pair[0], picked, false) + _nppHalf(conf, id, pair[1], picked, true) + '</div>';
}
function _nppPlayColHtml(conf) {
  var one = window._ppData[conf].picture[0], L = _nppLook(one);
  return '<div class="ns3-card npp-col">' +
    '<div class="npp-hd"><span>' + conf.toUpperCase() + '</span><i></i></div>' +
    '<div class="npp-by" style="background:' + _escapeHtml(L.bg) + ';color:' + _escapeHtml(L.fg) + '"><i>1</i><b>' + _escapeHtml(L.abbr) + '</b><em>Bye</em></div>' +
    [['Wild card', ['wc1', 'wc2', 'wc3']], ['Divisional', ['div1', 'div2']], ['Conference', ['cc']]].map(function (r) {
      return '<div class="npp-rd">' + r[0] + '</div>' + r[1].map(function (id) { return _nppGameHtml(conf, id); }).join('');
    }).join('') + '</div>';
}
function _nppPlayHtml() {
  var P = window._ppPicks || {}, a = P['afc-cc'], b = P['nfc-cc'], won = P.ws, any = Object.keys(P).length > 0;
  var sb;
  if (!a || !b) sb = '<div class="npp-tbd">Win each conference to set the Super Bowl</div>';
  else sb = '<div class="npp-g big">' + _nppHalf('afc', 'ws', a, won, false) + _nppHalf('nfc', 'ws', b, won, true) + '</div>' +
    (won ? '<div class="npp-champ"><small>Super Bowl champion</small><b>' + _escapeHtml(won.team) + '</b><span>over the ' + _escapeHtml((won.team === a.team ? b : a).team) + '</span></div>' : '');
  return '<div class="npp-play-top"><span>Tap a winner in each round. #1 always plays the lowest seed left.</span>' +
    (any ? '<button type="button" class="npp-reset" onclick="ppResetPicks()">Reset</button>' : '') + '</div>' +
    '<div class="npp-cols">' + _nppPlayColHtml('afc') + _nppPlayColHtml('nfc') + '</div>' +
    '<div class="ns3-card npp-sb"><div class="npp-hd"><span>Super Bowl</span><i></i></div>' + sb + '</div>';
}

// ── Divisions: its own page ──
function _nppDivHtml(key) {
  var conf = window._ppData[key] || {}, seedOf = {};
  (conf.picture || []).forEach(function (t) { seedOf[t.id || t.full] = t; });
  var pct = function (t) { var g = t.w + t.l + (t.t || 0); return g ? (t.w + (t.t || 0) / 2) / g : 0; };
  return (conf.divisions || []).map(function (d) {
    var teams = d.teams.slice().sort(function (a, b) { return pct(b) - pct(a); }), lead = teams[0];
    return '<div class="ns3-card"><div class="ns3-zone npp-dhd" style="color:#D6D1FF"><span>' + _escapeHtml(d.name) + '</span><i></i><em>W-L</em><em class="gb">GB</em></div>' +
      teams.map(function (t, i) {
        var p = seedOf[t.id || t.full] || {}, L = _nppLook(t);
        var tag = p.seed ? (p.seed <= 4 ? 'Div' : p.seed <= 7 ? 'WC' : '') : '';
        return '<div class="npp-drow" style="' + _nppSplit(L, 50) + '"' + _ppTeamTap(t) + '>' +
          '<span class="npp-rk" style="color:' + _escapeHtml(L.fg) + '">' + (i + 1) + '</span>' +
          '<span class="npp-nm" style="color:' + _escapeHtml(L.fg) + '">' + _escapeHtml(t.name) + (_nppClinched(p) ? NPP_CHECK : '') + '</span>' +
          (tag ? '<i class="npp-tg" style="color:' + (tag === 'Div' ? NPP_G : NPP_LV) + '">' + tag + '</i>' : '') +
          '<b class="npp-wl">' + _nppRec(t) + '</b><span class="npp-gb">' + _nppGb(_nppBack(lead, t)) + '</span></div>';
      }).join('') + '</div>';
  }).join('');
}

// Called first by _ppRender: true when it drew the page itself.
function _nppRender(el) {
  if (!_nppOn()) return false;
  try {
    if (window._ppView === 'div') {
      var key = window._ppTab === 'nfc' ? 'nfc' : 'afc';
      el.innerHTML = _nppDivHtml(key);
    } else if (window._ppView === 'wc') {
      el.innerHTML = _nppPlayHtml();
    } else {
      el.innerHTML = _nppPictureHtml();
    }
    return true;
  } catch (err) {
    console.error('[nfl playoff picture]', err);
    return false; // the screen as it was
  }
}
