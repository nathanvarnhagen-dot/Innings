// ══ NBA STANDINGS (v7.90.0, rebuilt v7.115.0) ═════════════════════════════
// The trophy at the top of the NBA Games page opens this screen: East, West
// and the six divisions.
// v7.115.0: every row is split on a diagonal in the team's colors. This
// season shows each team's last five games as opponent badges (tap the row
// for dates and scores). Any earlier season (last year, or Other years for
// every one back to 1946-47) shows how far each team got and its last series
// (tap the row for its whole playoff run). The Bracket button swaps the table
// for the play-in and playoff bracket: projected "if the season ended today"
// while the season's on, the real one once there are playoff games.
// Data: /api/espn?league=nba&mode=standings[&season=], mode=last5,
// mode=playoffs&season=. Each is best-effort: a feed that comes back empty
// just leaves its part of the row out (last ten as text, no finish tag).
// Depends on: nav, openTeamPage (team-page.js), _teamLook (team-colors.js),
// _ppGb (playoffs-and-favorite-teams.js), _escapeHtml.
window._ns = window._ns || {};
(function (N) {
  if (!N.tab) N.tab = 'east';
  N.view = N.view || 'table';
  N.season = N.season || null; // null = this season; otherwise the year it ended
  N.cache = N.cache || {};     // year → { data, at }
  N.po = N.po || {};           // year → { data, at }
  N.l5 = N.l5 || null; N.l5At = N.l5At || 0;
  N.busy = N.busy || {};
  N.open = null;
})(window._ns);
var NS_TTL = 5 * 60e3;
var NS_G = '#7CE0B5', NS_O = '#F0936B', NS_A = '#F2B866', NS_LV = '#D6D1FF', NS_GD = '#F5C84B', NS_GY = '#9A96BD', NS_DK = '#15112F';

function _nsCurYear() { var d = new Date(); return d.getMonth() >= 8 ? d.getFullYear() + 1 : d.getFullYear(); }
function _nsYear() { return window._ns.season || _nsCurYear(); }
function _nsIsCur() { return _nsYear() === _nsCurYear(); }
function _nsLabel(y) { return (y - 1) + '-' + ('0' + (y % 100)).slice(-2); }
function _nsData() { var c = window._ns.cache[_nsYear()]; return c ? c.data : null; }
function _nsPo() { var p = window._ns.po[_nsYear()]; return p && p.data && ((p.data.series || []).length || (p.data.playin || []).length) ? p.data : null; }

function openNbaStandings() {
  nav('nba-standings');
  nsShowTab(window._ns.tab);
  _nsLoad();
}
function _nsLoad() {
  var N = window._ns, y = _nsYear(), cur = _nsIsCur(), hit = N.cache[y];
  var fresh = hit && (!cur || Date.now() - hit.at < NS_TTL);
  if (!fresh && !N.busy['s' + y]) {
    N.busy['s' + y] = true;
    fetch('/api/espn?league=nba&mode=standings' + (cur ? '' : '&season=' + y))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        N.busy['s' + y] = false;
        if (!d || d.error || !d.east || !d.west) throw new Error((d && d.error) || 'empty standings');
        N.cache[y] = { data: d, at: Date.now() };
        if (_nsYear() === y) _nsRender();
      })
      .catch(function (err) {
        N.busy['s' + y] = false;
        console.error('[nba standings]', y, err);
        if (!N.cache[y] && _nsYear() === y) _nsMsg(cur ? 'Standings aren\'t available right now.' : 'The ' + _nsLabel(y) + ' standings aren\'t available.');
      });
  }
  if (cur && !N.busy.l5 && (!N.l5 || Date.now() - N.l5At > NS_TTL)) {
    N.busy.l5 = true;
    fetch('/api/espn?league=nba&mode=last5')
      .then(function (r) { return r.json(); })
      .then(function (d) { N.busy.l5 = false; N.l5 = (d && d.teams) || {}; N.l5At = Date.now(); if (_nsIsCur()) _nsRender(); })
      .catch(function (err) { N.busy.l5 = false; console.error('[nba standings] last five', err); });
  }
  // a past season always has its bracket; this one only once the play-in is near
  var mo = new Date().getMonth(), wantPo = !cur || (mo >= 3 && mo <= 7);
  var ph = N.po[y], poFresh = ph && (!cur || Date.now() - ph.at < NS_TTL);
  if (wantPo && !poFresh && !N.busy['p' + y]) {
    N.busy['p' + y] = true;
    fetch('/api/espn?league=nba&mode=playoffs&season=' + y)
      .then(function (r) { return r.json(); })
      .then(function (d) { N.busy['p' + y] = false; N.po[y] = { data: d || {}, at: Date.now() }; if (_nsYear() === y) _nsRender(); })
      .catch(function (err) { N.busy['p' + y] = false; console.error('[nba standings] playoffs', y, err); });
  }
}
function _nsMsg(text) {
  var el = document.getElementById('ns-content');
  if (el) el.innerHTML = '<div class="ns-msg">' + _escapeHtml(text) + '</div>';
}

// ── the chrome: tabs, the season rail, the Bracket button ──
function nsShowTab(key) {
  window._ns.tab = key;
  window._ns.open = null;
  _nsChrome();
  _nsRender();
}
function _nsChrome() {
  var N = window._ns, y = _nsYear(), cur = _nsCurYear();
  var tabs = document.getElementById('ns-tabs');
  if (tabs) tabs.innerHTML = [['east', 'East'], ['west', 'West'], ['div', 'Divisions']].map(function (t) {
    return '<button class="ns3-tab' + (N.tab === t[0] ? ' on' : '') + '" onclick="nsShowTab(\'' + t[0] + '\')">' + t[1] + '</button>';
  }).join('');
  var rail = document.getElementById('ns-rail');
  if (rail) {
    var other = y !== cur && y !== cur - 1;
    rail.innerHTML = [cur, cur - 1].map(function (s) {
      return '<button class="ns3-chip' + (y === s ? ' on' : '') + '" onclick="nsPickYear(' + s + ')">' + _nsLabel(s) + '</button>';
    }).join('') + '<button class="ns3-chip' + (other ? ' on' : '') + '" onclick="nsOpenYears()">' + (other ? _nsLabel(y) : 'Other years') + '</button>';
  }
  var flip = document.getElementById('ns-flip');
  if (flip) flip.innerHTML = (N.view === 'bracket'
    ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Standings</span>'
    : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h6v6h6M3 19h6v-6M15 12h6"/></svg><span>Bracket</span>');
}
function nsFlip() {
  var N = window._ns;
  N.view = N.view === 'bracket' ? 'table' : 'bracket';
  N.open = null;
  _nsChrome();
  _nsRender();
  var sc = document.getElementById('ns-scroll');
  if (sc) sc.scrollTop = 0;
}
function nsPickYear(y) {
  var N = window._ns;
  N.season = y === _nsCurYear() ? null : y;
  N.open = null;
  nsCloseYears();
  _nsChrome();
  _nsRender();
  _nsLoad();
  var sc = document.getElementById('ns-scroll');
  if (sc) sc.scrollTop = 0;
}
function nsOpenYears() {
  var el = document.getElementById('ns-sheet');
  if (!el) return;
  var y = _nsYear(), html = '';
  for (var s = _nsCurYear(); s >= 1947; s--) html += '<button class="ns3-yr' + (s === y ? ' on' : '') + '" onclick="nsPickYear(' + s + ')">' + _nsLabel(s) + '</button>';
  el.innerHTML = '<button class="ns3-sheet-bg" aria-label="Close" onclick="nsCloseYears()"></button>' +
    '<div class="ns3-sheet"><div class="ns3-grab"></div><div class="ns3-sheet-t">Every season</div><div class="ns3-years">' + html + '</div></div>';
  el.classList.add('show');
}
function nsCloseYears() {
  var el = document.getElementById('ns-sheet');
  if (el) { el.classList.remove('show'); el.innerHTML = ''; }
}
function nsToggle(abbr) {
  var N = window._ns;
  N.open = N.open === abbr ? null : abbr;
  _nsRender();
}

// ── shared pieces ──
function _nsLook(t) {
  var D = _nsData() || {}, C = (D.teamColors || {})[t.abbr] || {};
  var L = _teamLook('nba', t.name || t.short || '', t.abbr, C.color, C.alt);
  return { bg: L.bg, fg: L.fg, edge: L.ring || L.accent || '#A89FE8', abbr: L.abbr || t.abbr || '' };
}
function _nsSplit(L, stop) {
  return 'background:linear-gradient(105deg,' + L.bg + ' 0%,' + L.bg + ' ' + stop + '%,' + L.edge + ' ' + stop + '%,' + L.edge + ' ' + (stop + 1.5) + '%,' + NS_DK + ' ' + (stop + 1.5) + '%)';
}
function _nsMini(t, cls, extra) {
  var L = _nsLook(t);
  return '<span class="' + cls + '" style="background:' + _escapeHtml(L.bg) + ';color:' + _escapeHtml(L.fg) + (extra || '') + '">' + _escapeHtml(L.abbr) + '</span>';
}
function _nsTeams() {
  var D = _nsData(), m = {};
  if (!D) return m;
  ['east', 'west'].forEach(function (conf) {
    (D[conf] || []).forEach(function (t, i) { if (t.abbr) m[t.abbr] = { t: t, conf: conf, rank: i + 1 }; });
  });
  return m;
}
function _nsMine(t) {
  var f = (window._favTeamsCache || {}).nba;
  return !!(f && t.name && (f.favorite === t.name || (f.following || []).indexOf(t.name) >= 0));
}
function _nsDay(iso) {
  var d = new Date(iso);
  return isFinite(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
}
var NS_ROUND_ORDER = { r1: 1, r2: 2, cf: 3, f: 4 };
var NS_ROUND_SHORT = { r1: 'Round 1', r2: 'Round 2', cf: 'Conf F', f: 'Finals' };
// one team's postseason, oldest first: play-in games, then each series
function _nsPath(abbr) {
  var P = _nsPo(), out = [];
  if (!P) return out;
  (P.playin || []).forEach(function (g) {
    var me = g.away.abbr === abbr ? g.away : g.home.abbr === abbr ? g.home : null;
    if (!me || !g.winner) return;
    var op = me === g.away ? g.home : g.away;
    out.push({ round: 'pi', label: 'Play-in', opp: op, sc: me.score + '-' + op.score, win: g.winner === abbr, done: true });
  });
  (P.series || []).slice().sort(function (a, b) { return (NS_ROUND_ORDER[a.round] || 0) - (NS_ROUND_ORDER[b.round] || 0) || a.t - b.t; }).forEach(function (s) {
    var me = s.a.abbr === abbr ? s.a : s.b.abbr === abbr ? s.b : null;
    if (!me) return;
    var op = me === s.a ? s.b : s.a;
    out.push({ round: s.round, label: NS_ROUND_SHORT[s.round] || s.name || '', opp: op, sc: me.wins + '-' + op.wins, win: s.winner === abbr, done: !!s.winner });
  });
  return out;
}
function _nsFinish(path, conf) {
  var last = path[path.length - 1];
  if (!last) return { text: 'Missed', cls: 'miss' };
  if (!last.done) return { text: 'In ' + last.label, cls: 'mid' };
  if (last.round === 'f') return last.win ? { text: 'Champion', cls: 'gold' } : { text: 'Lost Finals', cls: 'far' };
  if (last.win) return { text: 'Won ' + last.label, cls: 'mid' };
  if (last.round === 'cf') return { text: (conf === 'east' ? 'East' : 'West') + ' Finals', cls: 'far' };
  if (last.round === 'r2') return { text: 'Lost Round 2', cls: 'mid' };
  if (last.round === 'r1') return { text: 'Lost Round 1', cls: 'mid' };
  return { text: 'Lost play-in', cls: 'pi' };
}

// ── the table ──
function _nsRowHtml(t, rank, leader, conf) {
  var N = window._ns, cur = _nsIsCur(), L = _nsLook(t), open = N.open === t.abbr;
  var gb = _ppGb(leader.w, leader.l, t.w, t.l);
  var sub = gb === '–' ? (rank === 1 ? 'Leads the ' + (conf === 'east' ? 'East' : conf === 'west' ? 'West' : 'division') : 'Tied for 1st') : gb + ' GB';
  var right = '', more = '', subBadge = '';
  var strk = t.strk || '';
  if (cur) {
    var games = (N.l5 && N.l5[t.abbr]) || [];
    if (games.length) {
      right = '<span class="ns3-l5" aria-label="Last ' + games.length + ' games">' + games.map(function (g) {
        return _nsMini({ abbr: g.opp, name: g.oppName }, 'ns3-mini' + (g.w ? ' w' : ' l'));
      }).join('') + '</span>';
      more = games.slice().reverse().map(function (g) {
        return '<div class="ns3-gm"><span class="ns3-gm-d">' + _escapeHtml(_nsDay(g.iso)) + '</span>' + _nsMini({ abbr: g.opp, name: g.oppName }, 'ns3-mini sm') +
          '<span class="ns3-gm-n">' + (g.home ? 'vs ' : 'at ') + _escapeHtml(g.oppName || g.opp || '') + '</span>' +
          '<span class="ns3-res ' + (g.w ? 'w' : 'l') + '">' + (g.w ? 'W ' : 'L ') + g.pf + '-' + g.pa + '</span></div>';
      }).join('');
    } else if (t.l10) {
      right = '<span class="ns3-l10">Last 10: ' + _escapeHtml(t.l10) + '</span>';
    }
  } else {
    var path = _nsPo() ? _nsPath(t.abbr) : null;
    if (path) {
      var fin = _nsFinish(path, conf), last = path[path.length - 1];
      right = '<span class="ns3-tag ' + fin.cls + '">' + fin.text + '</span>';
      if (last && last.done) {
        sub = (last.win ? 'Beat ' + last.sc : 'Lost ' + last.sc + ' to');
        subBadge = _nsMini(last.opp, 'ns3-mini sm');
      }
      more = path.map(function (p) {
        return '<div class="ns3-gm"><span class="ns3-gm-d">' + _escapeHtml(p.label) + '</span>' + _nsMini(p.opp, 'ns3-mini sm') +
          '<span class="ns3-gm-n">vs ' + _escapeHtml(p.opp.short || p.opp.name || p.opp.abbr || '') + '</span>' +
          '<span class="ns3-res ' + (p.done ? (p.win ? 'w' : 'l') : '') + '">' + (p.done ? (p.win ? 'W ' : 'L ') : '') + p.sc + '</span></div>';
      }).join('');
    }
    strk = '';
  }
  var fg = _escapeHtml(L.fg);
  return '<div class="ns3-row' + (_nsMine(t) ? ' mine' : '') + (open ? ' open' : '') + '">' +
    '<button class="ns3-main" style="' + _nsSplit(L, 57) + '" onclick="nsToggle(\'' + _escapeHtml(t.abbr || '') + '\')">' +
    '<span class="ns3-rk" style="color:' + fg + '">' + rank + '</span>' +
    '<span class="ns3-bdg" style="box-shadow:0 0 0 2px ' + _escapeHtml(L.edge) + '">' + _escapeHtml(L.abbr) + '</span>' +
    '<span class="ns3-nmc"><span class="ns3-nm" style="color:' + fg + '">' + _escapeHtml(t.short || t.name) + '</span>' +
    '<span class="ns3-sub" style="color:' + fg + '">' + _escapeHtml(sub) + subBadge + '</span></span>' +
    '<span class="ns3-rt"><span class="ns3-top">' + (strk ? '<span class="ns3-stk ' + (/^W/.test(strk) ? 'w' : 'l') + '">' + _escapeHtml(strk) + '</span>' : '') +
    '<span class="ns3-rec">' + t.w + '-' + t.l + '</span></span>' + right + '</span>' +
    '</button>' +
    (open ? '<div class="ns3-more">' + more +
      '<button class="ns3-team" data-id="' + _escapeHtml(t.id || '') + '" data-name="' + _escapeHtml(t.name) + '" onclick="openTeamPage(\'nba\',this.dataset.id,this.dataset.name)">' + _escapeHtml(t.short || t.name) + ' team page ›</button></div>' : '') +
    '</div>';
}
function _nsCardHtml(label, color, body) {
  return '<div class="ns3-card"><div class="ns3-zone" style="color:' + color + '"><span>' + label + '</span><i></i></div>' + body + '</div>';
}
// which seeds are in: six plus a four-team play-in since 2020-21, eight a
// conference from 1983-84, six from 1976-77; before that, one plain table
function _nsZones(y, n) {
  if (y >= 2021) return [['Playoffs', NS_G, 0, 6], ['Play-in', NS_A, 6, 10], ['Out', NS_GY, 10, n]];
  if (y >= 1984) return [['Playoffs', NS_G, 0, 8], ['Out', NS_GY, 8, n]];
  if (y >= 1977) return [['Playoffs', NS_G, 0, 6], ['Out', NS_GY, 6, n]];
  return [['Standings', NS_LV, 0, n]];
}
function _nsConfHtml(list, conf) {
  return _nsZones(_nsYear(), list.length).map(function (z) {
    var rows = list.slice(z[2], z[3]);
    if (!rows.length) return '';
    return _nsCardHtml(z[0], z[1], rows.map(function (t, j) { return _nsRowHtml(t, z[2] + j + 1, list[0], conf); }).join(''));
  }).join('');
}
function _nsDivHtml(divs) {
  return ['east', 'west'].map(function (conf) {
    var mine = divs.filter(function (d) { return d.conf === conf; });
    if (!mine.length) return '';
    return '<div class="pp-section-title">' + (conf === 'east' ? 'Eastern' : 'Western') + ' Conference</div>' + mine.map(function (d) {
      return _nsCardHtml(_escapeHtml(d.name), NS_LV, d.teams.map(function (t, i) { return _nsRowHtml(t, i + 1, d.teams[0], 'div'); }).join(''));
    }).join('');
  }).join('');
}
function _nsChampHtml() {
  var P = _nsPo(), y = _nsYear();
  if (!P || !P.champion) return '';
  var fin = (P.series || []).filter(function (s) { return s.round === 'f'; })[0];
  if (!fin) return '';
  var w = fin.a.abbr === P.champion ? fin.a : fin.b, l = w === fin.a ? fin.b : fin.a;
  return '<div class="ns3-champ"><span class="ns3-champ-ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#F5C84B" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6"/></svg></span>' +
    '<span><small>' + y + ' NBA champions</small><b>' + _escapeHtml(w.name || w.short || w.abbr) + '</b><em>Beat ' + _escapeHtml(l.short || l.name || l.abbr) + ' ' + w.wins + '–' + l.wins + ' in the Finals</em></span></div>';
}

// ── the bracket ──
function _nsSideHtml(side) {
  if (typeof side === 'string') return '<div class="ns3-bt tbd"><i></i><span>' + _escapeHtml(side) + '</span></div>';
  var L = _nsLook(side), fg = _escapeHtml(L.fg);
  return '<div class="ns3-bt' + (side.lost ? ' lost' : '') + '" style="' + _nsSplit(L, 62) + '">' +
    '<span class="ns3-bt-sd" style="color:' + fg + '">' + (side.seed || '') + '</span>' +
    '<span class="ns3-bdg sm" style="box-shadow:0 0 0 2px ' + _escapeHtml(L.edge) + '">' + _escapeHtml(L.abbr) + '</span>' +
    '<span class="ns3-bt-nm" style="color:' + fg + '">' + _escapeHtml(side.short || side.name || side.abbr || '') + '</span>' +
    '<span class="ns3-bt-sc">' + (side.won ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#7CE0B5" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-label="Winner"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '') +
    (side.score != null ? '<b>' + side.score + '</b>' : '') + '</span></div>';
}
function _nsMatchHtml(a, b, cap) {
  return '<div class="ns3-match">' + _nsSideHtml(a) + _nsSideHtml(b) + (cap ? '<div class="ns3-cap">' + _escapeHtml(cap) + '</div>' : '') + '</div>';
}
function _nsRoundHtml(label, color, note, matches) {
  if (!matches.length) return '';
  return '<div class="ns3-card"><div class="ns3-zone" style="color:' + color + '"><span>' + label + '</span><i></i></div>' +
    (note ? '<div class="ns3-note">' + _escapeHtml(note) + '</div>' : '') + matches.join('') + '</div>';
}
function _nsSeedOf(abbr) {
  var m = _nsTeams()[abbr];
  return m ? (m.t.seed || m.rank) : '';
}
function _nsSideOf(x, score, won, lost) {
  return { abbr: x.abbr, name: x.name, short: x.short, seed: _nsSeedOf(x.abbr), score: score, won: won, lost: lost };
}
// the bracket there'd be if the season ended today
function _nsProjectedHtml(conf) {
  var D = _nsData(), list = (D && D[conf]) || [], C = conf === 'east' ? 'East' : 'West';
  if (list.length < 10) return '';
  var s = function (i) { var t = list[i]; return { abbr: t.abbr, name: t.name, short: t.short, seed: i + 1, score: null }; };
  return _nsRoundHtml(C + ' play-in', NS_A, 'If the season ended today. Seeds 7 through 10 play single games for the last two playoff spots.', [
      _nsMatchHtml(s(6), s(7), 'Winner takes the 7 seed'),
      _nsMatchHtml(s(8), s(9), 'Winner plays on, loser is out'),
      _nsMatchHtml('Loser of 7 vs 8', 'Winner of 9 vs 10', 'Winner takes the 8 seed, loser is out')]) +
    _nsRoundHtml(C + ' first round', NS_G, 'Best of seven. Seeds 1 through 6 are in, plus the two play-in winners.', [
      _nsMatchHtml(s(0), '8 seed from the play-in'), _nsMatchHtml(s(3), s(4)), _nsMatchHtml(s(2), s(5)), _nsMatchHtml(s(1), '7 seed from the play-in')]) +
    _nsRoundHtml(C + ' semifinals', NS_G, '', [_nsMatchHtml('Winner of 1 vs 8', 'Winner of 4 vs 5'), _nsMatchHtml('Winner of 3 vs 6', 'Winner of 2 vs 7')]) +
    _nsRoundHtml(C + ' finals', NS_LV, '', [_nsMatchHtml('Semifinal winner', 'Semifinal winner')]);
}
function _nsRealHtml(conf) {
  var P = _nsPo(), T = _nsTeams(), C = conf === 'east' ? 'East' : 'West';
  var inConf = function (abbr) { return T[abbr] && T[abbr].conf === conf; };
  var pi = (P.playin || []).filter(function (g) { return inConf(g.away.abbr) || inConf(g.home.abbr); });
  var last = pi.length >= 3 ? pi[pi.length - 1] : null;
  var piHtml = pi.map(function (g) {
    var w = g.winner ? (g.winner === g.away.abbr ? g.away : g.home) : null, l = w ? (w === g.away ? g.home : g.away) : null, cap = '';
    if (w) {
      var wn = w.short || w.name, ln = l.short || l.name;
      if (!last) cap = wn + ' advanced';
      else if (g === last) cap = wn + ' took the 8 seed';
      else if (last.away.abbr === l.abbr || last.home.abbr === l.abbr) cap = wn + ' took the 7 seed';
      else cap = ln + ' were out';
    }
    return _nsMatchHtml(_nsSideOf(g.home, g.home.score, !!w && w === g.home, !!w && w !== g.home), _nsSideOf(g.away, g.away.score, !!w && w === g.away, !!w && w !== g.away), cap);
  });
  var key = { 1: 0, 4: 1, 5: 1, 3: 2, 6: 2, 2: 3, 7: 3, 8: 0 };
  var rounds = [['r1', C + ' first round', NS_G], ['r2', C + ' semifinals', NS_G], ['cf', C + ' finals', NS_LV]].map(function (r) {
    var list = (P.series || []).filter(function (s) { return s.round === r[0] && (inConf(s.a.abbr) || inConf(s.b.abbr)); }).map(function (s) {
      var a = _nsSideOf(s.a, s.a.wins, s.winner === s.a.abbr, !!s.winner && s.winner !== s.a.abbr);
      var b = _nsSideOf(s.b, s.b.wins, s.winner === s.b.abbr, !!s.winner && s.winner !== s.b.abbr);
      var hi = (a.seed || 99) <= (b.seed || 99) ? a : b, lo = hi === a ? b : a;
      return { hi: hi, lo: lo, k: key[hi.seed] != null ? key[hi.seed] : 9, t: s.t };
    }).sort(function (x, y) { return x.k - y.k || x.t - y.t; });
    return _nsRoundHtml(r[1], r[2], r[0] === 'r1' ? 'Series wins shown.' : '', list.map(function (m) { return _nsMatchHtml(m.hi, m.lo); }));
  }).join('');
  return _nsRoundHtml(C + ' play-in', NS_A, 'Single games for the last two playoff spots.', piHtml) + rounds;
}
function _nsBracketHtml() {
  var N = window._ns, P = _nsPo(), cur = _nsIsCur();
  var confs = N.tab === 'div' ? ['east', 'west'] : [N.tab];
  if (!P) {
    if (!cur) return '<div class="ns-msg">' + (N.busy['p' + _nsYear()] ? 'Loading the bracket…' : 'The ' + _nsLabel(_nsYear()) + ' bracket isn\'t available.') + '</div>';
    return confs.map(_nsProjectedHtml).join('') + _nsRoundHtml('NBA Finals', NS_GD, 'Best of seven.', [_nsMatchHtml('West champion', 'East champion')]);
  }
  var fin = (P.series || []).filter(function (s) { return s.round === 'f'; }).map(function (s) {
    return _nsMatchHtml(_nsSideOf(s.a, s.a.wins, s.winner === s.a.abbr, !!s.winner && s.winner !== s.a.abbr), _nsSideOf(s.b, s.b.wins, s.winner === s.b.abbr, !!s.winner && s.winner !== s.b.abbr));
  });
  return confs.map(_nsRealHtml).join('') + _nsRoundHtml('NBA Finals', NS_GD, '', fin);
}

function _nsRender() {
  var el = document.getElementById('ns-content'), N = window._ns, D = _nsData(), y = _nsYear(), cur = _nsIsCur();
  if (!el) return;
  if (!D) { _nsMsg(cur ? 'Loading standings…' : 'Loading ' + _nsLabel(y) + '…'); return; }
  var left, right = '';
  if (N.view === 'bracket') left = _nsPo() ? (cur ? 'Playoff bracket' : 'Final bracket') : 'Projected bracket';
  else if (cur) { left = 'Tap a team for its last 5'; right = N.l5 && Object.keys(N.l5).length ? 'Last 5 · oldest to newest' : ''; }
  else left = _nsPo() ? 'Final · tap a team for its playoff run' : 'Final standings';
  var sub = '<div class="ns3-meta"><span>' + left + '</span><span>' + right + '</span></div>';
  var body = N.view === 'bracket' ? _nsBracketHtml() : (N.tab === 'div' ? _nsDivHtml(D.divisions || []) : _nsConfHtml(D[N.tab] || [], N.tab));
  el.innerHTML = sub + (cur ? '' : _nsChampHtml()) + body;
}
