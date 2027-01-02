// ══ PLAYOFF PICTURE — MLB and NFL (see the trophy button in the Games
// header, gated to both in _refreshPlayoffBtnVisibility). v7.134.0: college
// football's trophy opens the real playoff bracket once the committee has
// set it (js/games/cfp-bracket.js). An "if the season ended today" CFB picture is NOT
// included: its seeding comes from the CFP Selection Committee's
// rankings, not from computable win-loss standings the way MLB's and
// NFL's do, and those rankings don't even exist yet this early in the
// season (the first real CFP ranking doesn't publish until November).
// Building a bracket around a made-up ranking would be actively wrong,
// not just incomplete, so this stays MLB+NFL only for now.
//
// window._ppSport picks which of two genuinely different bracket
// engines apply: MLB's is fixed (2 byes, no reseeding — the whole
// bracket is knowable from seeding alone), NFL's reseeds after the
// Wild Card round (only 1 bye, and the Divisional round pairs whoever
// actually survives, so it can't be shown as a fixed diagram the way
// MLB's can — see _ppNflDivMatchups). window._ppPicks holds shared
// simulator state across both engines; window._ppData caches whichever
// sport's /mode=standings payload was last fetched.
window._ppSport = 'mlb';
window._ppData = null;
window._ppPicks = {};
window._ppTab = 'al';

function _ppLeagueKeys() { return window._ppSport === 'nfl' ? ['afc', 'nfc'] : ['al', 'nl']; }
function _ppLeagueLabel(key) { return key.toUpperCase(); }

function openPlayoffPicture(sport) {
  // v7.90.0: the NBA gets its standings (js/games/nba-standings.js)
  if (sport === 'nba') { openNbaStandings(); return; }
  if (sport === 'cbb') { openCbbRankings(); return; } // v7.91.0: the Top 25 (js/games/college-hoops.js)
  if (sport === 'cfb' && typeof openCfpBracket === 'function') { openCfpBracket(); return; } // v7.134.0: the playoff bracket (js/games/cfp-bracket.js)
  window._ppSport = (sport === 'nfl') ? 'nfl' : 'mlb';
  if (typeof ptopPlayoff === 'function') ptopPlayoff(window._ppSport); // v7.130.0: the top's league line + trophy
  window._ppData = null;
  window._ppPicks = {};
  window._ppTab = _ppLeagueKeys()[0];
  window._ppView = 'picture'; // v7.127.0: NFL opens on the picture; Divisions is its own page (nfl-playoff-picture.js)
  nav('playoff-picture');
  ppShowTab(window._ppTab);
  var contentEl = document.getElementById('pp-content');
  if (contentEl) contentEl.innerHTML = '<div style="text-align:center;padding:24px 0;font-size:13px;color:rgba(255,255,255,.4)">Loading standings…</div>';
  var asofEl = document.getElementById('pp-asof');
  if (asofEl) {
    var d = new Date(_todayLocal() + 'T12:00:00');
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    asofEl.textContent = 'If the season ended today, ' + months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }
  var url = window._ppSport === 'nfl' ? '/api/espn?league=nfl&mode=standings' : '/api/mlb?mode=standings';
  var keys = _ppLeagueKeys();
  fetch(url)
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (!data || data.error || !data[keys[0]] || !data[keys[1]]) {
        if (contentEl) contentEl.innerHTML = '<div style="text-align:center;padding:24px 0;font-size:13px;color:rgba(255,255,255,.4)">Standings aren\'t available right now.</div>';
        return;
      }
      window._ppData = data;
      if (typeof _nppChrome === 'function') _nppChrome();
      _ppRender();
    })
    .catch(function (err) {
      console.error('Load standings error:', err);
      if (contentEl) contentEl.innerHTML = '<div style="text-align:center;padding:24px 0;font-size:13px;color:rgba(255,255,255,.4)">Couldn\'t load standings.</div>';
    });
}

function _ppTabsHtml() {
  var keys = _ppLeagueKeys();
  var tabs = [
    { key: keys[0], label: _ppLeagueLabel(keys[0]) },
    { key: keys[1], label: _ppLeagueLabel(keys[1]) },
    { key: 'ws', label: '🏆 Finals' }
  ];
  if (window._ppSport === 'nfl' && window._ppView === 'div') tabs.pop(); // the NFL's Divisions page has no Finals
  return tabs.map(function (t) {
    var on = window._ppTab === t.key;
    return '<button onclick="ppShowTab(\'' + t.key + '\')" style="flex:1;text-align:center;padding:9px 4px;border-radius:12px;font-size:12.5px;font-weight:800;cursor:pointer;font-family:inherit;background:' +
      (on ? 'rgba(168,159,232,.2)' : 'rgba(255,255,255,.05)') + ';color:' + (on ? '#fff' : 'rgba(255,255,255,.45)') + ';border:1px solid ' + (on ? 'rgba(168,159,232,.4)' : 'transparent') + '">' + t.label + '</button>';
  }).join('');
}

function ppShowTab(key) {
  window._ppTab = key;
  var tabsEl = document.getElementById('pp-tabs');
  if (tabsEl) tabsEl.innerHTML = _ppTabsHtml();
  if (typeof _nppChrome === 'function') _nppChrome();
  if (window._ppData) _ppRender();
}

function _ppGb(leaderW, leaderL, w, l) {
  var diff = ((leaderW - leaderL) - (w - l)) / 2;
  return diff <= 0 ? '–' : (diff % 1 === 0 ? diff : diff.toFixed(1));
}

function _ppBySeed(league) {
  var m = {};
  ((window._ppData[league] || {}).seeds || []).forEach(function (s) { m[s.seed] = s; });
  return m;
}

// ── MLB matchup resolution — fixed bracket, no reseeding. Each round's
// participants come from fixed seeding or the previous round's pick;
// changing an earlier pick has to invalidate everything built on top
// of it (see _ppMlbClearDownstream) or the bracket could show a team
// who's already been eliminated one round back.
function _ppMlbMatchupTeams(league, id) {
  var s = _ppBySeed(league);
  if (id === 'wc1') return [s[4], s[5]];
  if (id === 'wc2') return [s[3], s[6]];
  if (id === 'ds1') return [s[1], window._ppPicks[league + '-wc1'] || null];
  if (id === 'ds2') return [s[2], window._ppPicks[league + '-wc2'] || null];
  if (id === 'cs') return [window._ppPicks[league + '-ds1'] || null, window._ppPicks[league + '-ds2'] || null];
  return [null, null];
}
function _ppMlbClearDownstream(league, id) {
  if (id === 'wc1') { delete window._ppPicks[league + '-ds1']; delete window._ppPicks[league + '-cs']; delete window._ppPicks.ws; }
  if (id === 'wc2') { delete window._ppPicks[league + '-ds2']; delete window._ppPicks[league + '-cs']; delete window._ppPicks.ws; }
  if (id === 'ds1' || id === 'ds2') { delete window._ppPicks[league + '-cs']; delete window._ppPicks.ws; }
  if (id === 'cs') { delete window._ppPicks.ws; }
}

// ── NFL matchup resolution — only #1 has a bye; the NFL reseeds after
// the Wild Card round, so unlike MLB's ds1/ds2 the Divisional round
// isn't tied to one specific earlier matchup. It depends on all three
// Wild Card results together: once all three are in, the four
// survivors (the #1 seed plus the three winners) are sorted by seed
// and re-paired best-vs-worst, second-best-vs-second-worst — the
// actual NFL rule ("the #1 seed always plays the lowest remaining
// seed"). 'div1' is always the game that includes the #1 seed (since
// sorting a set that always contains seed 1 always puts it first);
// 'div2' is the other one.
function _ppNflWcTeams(conf, id) {
  var s = _ppBySeed(conf);
  if (id === 'wc1') return [s[2], s[7]];
  if (id === 'wc2') return [s[3], s[6]];
  if (id === 'wc3') return [s[4], s[5]];
  return [null, null];
}
function _ppNflDivMatchups(conf) {
  var s = _ppBySeed(conf);
  var w1 = window._ppPicks[conf + '-wc1'], w2 = window._ppPicks[conf + '-wc2'], w3 = window._ppPicks[conf + '-wc3'];
  if (!s[1] || !w1 || !w2 || !w3) return null;
  var survivors = [s[1], w1, w2, w3].slice().sort(function (a, b) { return a.seed - b.seed; });
  return [[survivors[0], survivors[3]], [survivors[1], survivors[2]]];
}
function _ppNflMatchupTeams(conf, id) {
  if (id === 'wc1' || id === 'wc2' || id === 'wc3') return _ppNflWcTeams(conf, id);
  if (id === 'div1' || id === 'div2') {
    var m = _ppNflDivMatchups(conf);
    if (!m) return [null, null];
    return id === 'div1' ? m[0] : m[1];
  }
  if (id === 'cc') return [window._ppPicks[conf + '-div1'] || null, window._ppPicks[conf + '-div2'] || null];
  return [null, null];
}
function _ppNflClearDownstream(conf, id) {
  if (id === 'wc1' || id === 'wc2' || id === 'wc3') { delete window._ppPicks[conf + '-div1']; delete window._ppPicks[conf + '-div2']; delete window._ppPicks[conf + '-cc']; delete window._ppPicks.ws; }
  if (id === 'div1' || id === 'div2') { delete window._ppPicks[conf + '-cc']; delete window._ppPicks.ws; }
  if (id === 'cc') { delete window._ppPicks.ws; }
}

function _ppMatchupTeams(league, id) { return window._ppSport === 'nfl' ? _ppNflMatchupTeams(league, id) : _ppMlbMatchupTeams(league, id); }
function _ppClearDownstream(league, id) { return window._ppSport === 'nfl' ? _ppNflClearDownstream(league, id) : _ppMlbClearDownstream(league, id); }
function _ppWsTeams() {
  var keys = _ppLeagueKeys();
  var champId = window._ppSport === 'nfl' ? '-cc' : '-cs';
  return [window._ppPicks[keys[0] + champId] || null, window._ppPicks[keys[1] + champId] || null];
}

function ppPickWinner(league, id, teamName) {
  var team = _ppMatchupTeams(league, id).filter(function (t) { return t && t.team === teamName; })[0];
  if (!team) return;
  _ppClearDownstream(league, id);
  window._ppPicks[league + '-' + id] = team;
  _ppRender();
}
function ppPickWs(teamName) {
  var team = _ppWsTeams().filter(function (t) { return t && t.team === teamName; })[0];
  if (!team) return;
  window._ppPicks.ws = team;
  _ppRender();
}
function ppResetPicks() { window._ppPicks = {}; _ppRender(); }

function _ppMiniBracketSvg(bye, wcA, wcB) {
  var lineColor = 'rgba(255,255,255,.28)';
  function box(x, y, w, h, cls, inner) {
    return '<foreignObject x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"><div xmlns="http://www.w3.org/1999/xhtml" class="pp-bx ' + cls + '">' + inner + '</div></foreignObject>';
  }
  // Seeds 1-3 are division winners, so the division is the more useful
  // thing to show next to the name; wild cards keep their record.
  var teamInner = function (t, extra) { return '<div class="pp-bx-seed">' + t.seed + '</div><div class="pp-bx-name">' + _escapeHtml(t.team) + '</div><div class="pp-bx-rec">' + _escapeHtml(t.division || t.rec) + '</div>' + (extra || ''); };
  var svg = '<svg viewBox="0 0 380 140" width="100%" height="140" style="display:block">';
  svg += '<path d="M200,20 H240 V58" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
  svg += '<path d="M200,70 H225 V95" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
  svg += '<path d="M200,120 H225 V95" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
  svg += '<path d="M225,95 H240 V58" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
  svg += '<path d="M240,58 H270" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
  svg += box(0, 2, 200, 36, 'bye', teamInner(bye, '<span class="pp-bx-tag">Bye</span>'));
  svg += box(0, 52, 200, 36, '', teamInner(wcA));
  svg += box(0, 102, 200, 36, '', teamInner(wcB));
  svg += box(270, 34, 110, 48, 'slot', '<div class="pp-bx-name">Winner faces #' + bye.seed + ' ' + _escapeHtml(bye.team) + '</div><div class="pp-bx-rec">Division Series</div>');
  svg += '</svg>';
  return svg;
}

// NFL's bracket isn't a fixed diagram the way MLB's is — only the Wild
// Card round is knowable in advance, since the Divisional round
// reseeds around whoever actually survives. So this shows the Wild
// Card matchups as plain rows plus a text explainer, rather than
// trying to draw a "winner faces X" slot that isn't actually true.
function _ppNflBracketHtml(conf) {
  var s = _ppBySeed(conf);
  if (!s[1] || !s[2] || !s[3] || !s[4] || !s[5] || !s[6] || !s[7]) return '';
  var html = '<div class="pp-section-title">Bracket</div>';
  html += '<div class="pp-bracket-sub">Only #1 gets a bye. #2 vs #7, #3 vs #6, #4 vs #5 in the Wild Card round — the NFL reseeds after, so the Divisional round isn\'t fixed: whoever survives, #1 always plays the lowest remaining seed. See Play It Out below.</div>';
  html += '<div class="pp-pair" style="margin-bottom:8px"><div class="pp-pick" style="cursor:default"><div class="pp-pick-name">#' + s[1].seed + ' ' + _escapeHtml(s[1].team) + '</div><div class="pp-pick-rec">' + _escapeHtml(s[1].rec) + '</div></div></div>';
  [['wc1', s[2], s[7]], ['wc2', s[3], s[6]], ['wc3', s[4], s[5]]].forEach(function (pair) {
    html += '<div class="pp-pair" style="margin-bottom:8px">' +
      '<div class="pp-pick" style="cursor:default"><div class="pp-pick-name">#' + pair[1].seed + ' ' + _escapeHtml(pair[1].team) + '</div><div class="pp-pick-rec">' + _escapeHtml(pair[1].rec) + '</div></div>' +
      '<div class="pp-pick" style="cursor:default"><div class="pp-pick-name">#' + pair[2].seed + ' ' + _escapeHtml(pair[2].team) + '</div><div class="pp-pick-rec">' + _escapeHtml(pair[2].rec) + '</div></div>' +
      '</div>';
  });
  return html;
}

function _ppBracketHtml(league) {
  if (window._ppSport === 'nfl') return _ppNflBracketHtml(league);
  var s = _ppBySeed(league);
  if (!s[1] || !s[2] || !s[3] || !s[4] || !s[5] || !s[6]) return '';
  var html = '<div class="pp-section-title">Bracket</div>';
  html += '<div class="pp-bracket-sub">Top 2 seeds bye to the Division Series. #3 hosts #6, #4 hosts #5 (best-of-3). No reseeding after.</div>';
  html += _ppMiniBracketSvg(s[1], s[4], s[5]);
  html += '<div style="height:14px"></div>';
  html += _ppMiniBracketSvg(s[2], s[3], s[6]);
  return html;
}

// v7.103.0: every standings row opens that team's page. MLB can match a
// name if an id is missing (an old cached payload); the NFL needs the id.
function _ppTeamTap(t) {
  if (typeof _tmTapAttrs !== 'function') return '';
  var lg = window._ppSport === 'nfl' ? 'nfl' : 'mlb';
  if (lg === 'nfl' && !t.id) return '';
  return _tmTapAttrs(lg, t.id || null, t.full || t.name || t.team);
}

function _ppWildCardStandingsHtml(league) {
  var race = (window._ppData[league] || {}).wildcardRace || [];
  var cutIn = race.filter(function (t) { return t.status === 'in'; });
  var cutOut = race.filter(function (t) { return t.status === 'out'; });
  if (!cutIn.length) return '';
  var lastIn = cutIn[cutIn.length - 1];
  var html = '<div class="pp-section-title" style="margin-top:22px">Wild Card Standings</div>';
  cutIn.forEach(function (t, i) {
    var g = cutOut.length ? _ppGb(t.w, t.l, cutOut[0].w, cutOut[0].l) : '–';
    html += '<div class="pp-wc-row in"' + _ppTeamTap(t) + '><div class="rk">' + (i + 1) + '</div><div class="nm">' + _escapeHtml(t.team) + '</div><div class="wl">' + t.w + '-' + t.l + '</div><div class="gbv">' + (cutOut.length ? '+' + g : '+–') + '</div></div>';
  });
  if (cutOut.length) {
    html += '<div class="pp-wc-cutline"><span>Cut line</span></div>';
    cutOut.forEach(function (t, i) {
      html += '<div class="pp-wc-row out"' + _ppTeamTap(t) + '><div class="rk">' + (cutIn.length + i + 1) + '</div><div class="nm">' + _escapeHtml(t.team) + '</div><div class="wl">' + t.w + '-' + t.l + '</div><div class="gbv">' + _ppGb(lastIn.w, lastIn.l, t.w, t.l) + '</div></div>';
    });
  }
  return html;
}

// The rounds each sport actually plays, in order. MLB's bracket is
// fixed; the NFL reseeds, which _ppNflMatchupTeams already handles.
function _ppFinalsRounds() {
  return window._ppSport === 'nfl'
    ? [['wc1', 'Wild card'], ['wc2', 'Wild card'], ['wc3', 'Wild card'], ['div1', 'Divisional'], ['div2', 'Divisional'], ['cc', 'Conference']]
    : [['wc1', 'Wild card'], ['wc2', 'Wild card'], ['ds1', 'Division'], ['ds2', 'Division'], ['cs', 'Pennant']];
}

// A pick row narrow enough that two leagues fit side by side on a phone.
function _ppMiniRowHtml(league, id, t, picked, onclick) {
  var isPicked = picked && picked.team === t.team;
  var isElim = picked && !isPicked;
  return '<div class="pp-mini' + (isPicked ? ' picked' : '') + (isElim ? ' elim' : '') + '"' +
    ' data-league="' + _escapeHtml(league) + '" data-id="' + _escapeHtml(id) + '" data-team="' + _escapeHtml(t.team) + '"' +
    ' onclick="' + onclick + '">' +
    '<span class="sd">' + t.seed + '</span>' +
    '<span class="nm">' + _escapeHtml(t.team) + '</span>' +
    '<span class="mt">' + _escapeHtml(t.division || t.rec || '') + '</span></div>';
}

function _ppFinalsColumnHtml(league) {
  var html = '<div class="pp-col"><div class="pp-col-lg">' + _escapeHtml(_ppLeagueLabel(league)) + '</div>';
  _ppFinalsRounds().forEach(function (r) {
    var id = r[0];
    var teams = _ppMatchupTeams(league, id);
    html += '<div class="pp-rd">' + _escapeHtml(r[1]) + '</div>';
    if (!teams[0] || !teams[1]) {
      html += '<div class="pp-pending" style="margin-bottom:9px;padding:11px 8px">Decide the round above</div>';
      return;
    }
    var picked = window._ppPicks[league + '-' + id];
    html += '<div class="pp-pair" style="margin-bottom:9px">' + teams.map(function (t) {
      return _ppMiniRowHtml(league, id, t, picked, 'ppPickWinner(this.dataset.league,this.dataset.id,this.dataset.team)');
    }).join('') + '</div>';
  });
  return html + '</div>';
}

// Both leagues on one screen, each running down its own column, meeting
// at the final. Picking a winner anywhere clears whatever downstream of
// it that pick invalidated — _ppClearDownstream already owns that rule.
function _ppFinalsHtml() {
  var keys = _ppLeagueKeys();
  var champId = window._ppSport === 'nfl' ? '-cc' : '-cs';
  var finalName = window._ppSport === 'nfl' ? 'Super Bowl' : 'World Series';
  var html = '<div class="pp-section-title">Play It Out <span class="pp-reset" onclick="ppResetPicks()">Reset</span></div>';
  html += '<div class="pp-bracket-sub">Tap a winner in each round. ' +
    (window._ppSport === 'nfl' ? 'Only the top seed sits out the Wild Card round.' : 'The top two seeds are already through to the Division Series.') + '</div>';
  html += '<div class="pp-cols">' + _ppFinalsColumnHtml(keys[0]) + _ppFinalsColumnHtml(keys[1]) + '</div>';
  html += '<div class="pp-conv"><svg viewBox="0 0 344 26" width="100%" height="26" style="display:block" aria-hidden="true">' +
    '<path d="M86,0 V13 H172 V26" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/>' +
    '<path d="M258,0 V13 H172 V26" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/></svg></div>';

  var a = window._ppPicks[keys[0] + champId], b = window._ppPicks[keys[1] + champId];
  var won = window._ppPicks.ws;
  if (won && a && b) {
    var lost = (won.team === a.team) ? b : a;
    html += '<div class="pp-champ" style="margin-top:10px"><div class="lbl">' + _escapeHtml(finalName) + ' champion</div>' +
      '<div class="nm">' + _escapeHtml(won.team) + '</div>' +
      '<div style="font-size:11px;color:rgba(255,255,255,.5);margin-top:3px">over the ' + _escapeHtml(lost.team) + '</div></div>';
    return html;
  }
  if (!a || !b) {
    html += '<div class="pp-pending" style="margin-top:10px">Win ' + (window._ppSport === 'nfl' ? 'a conference' : 'a pennant') + ' on each side to set the ' + _escapeHtml(finalName) + '</div>';
    return html;
  }
  html += '<div class="pp-ws-pair"><div class="pp-ws-hdr">' + _escapeHtml(finalName) + '</div>' +
    _ppMiniRowHtml(keys[0], 'ws', a, null, 'ppPickWs(this.dataset.team)') +
    _ppMiniRowHtml(keys[1], 'ws', b, null, 'ppPickWs(this.dataset.team)') + '</div>';
  return html;
}

function _ppStandingsHtml(league) {
  var divisions = (window._ppData[league] || {}).divisions || [];
  var html = '<div class="pp-section-title" style="margin-top:22px">Standings</div>';
  divisions.forEach(function (div) {
    var leader = div.teams[0];
    html += '<div class="pp-div-table"><div class="pp-div-name">' + _escapeHtml(div.name) + '</div>';
    html += '<div class="pp-col-hdr"><span class="sp"></span><span class="w1">W-L</span><span class="w2">GB</span></div>';
    div.teams.forEach(function (t, i) {
      var tagHtml = t.tag ? '<span class="pp-tag ' + t.tag + '">' + (t.tag === 'div' ? 'Div' : 'WC') + '</span>' : '';
      html += '<div class="pp-row' + (i === 0 ? ' leader' : '') + '"' + _ppTeamTap(t) + '><div class="pp-rank">' + (i + 1) + '</div><div class="pp-name">' + _escapeHtml(t.name) + tagHtml + '</div><div class="pp-wl">' + t.w + '-' + t.l + '</div><div class="pp-gb">' + _ppGb(leader.w, leader.l, t.w, t.l) + '</div></div>';
    });
    html += '</div>';
  });
  return html;
}

function _ppRender() {
  var el = document.getElementById('pp-content');
  if (!el || !window._ppData) return;
  if (typeof _nppRender === 'function' && _nppRender(el)) return; // v7.127.0: the NFL's picture and Divisions pages
  if (window._ppTab === 'ws') { el.innerHTML = _ppFinalsHtml(); return; }
  var league = window._ppTab;
  el.innerHTML = _ppBracketHtml(league) + _ppWildCardStandingsHtml(league) + _ppStandingsHtml(league);
}

// ══ TEAM PREFERENCES — favorite team (one) + any number of followed
// teams, per sport. Stored at users/{uid}/teamPrefs/{sport} as
// {favorite, following, updatedAt}, written in full on every toggle
// (simplest — these are small documents, no need for incremental
// updates). window._tpTeams caches the fetched team list per visit;
// window._tpPrefs holds the current {favorite, following} state.
function _tpTeamsUrl(sport) {
  if (sport === 'mlb') return '/api/mlb?mode=teams';
  return '/api/espn?league=' + encodeURIComponent(sport) + '&mode=teams';
}

window._tpSport = null;
window._tpTeams = [];
window._tpPrefs = { favorite: null, following: [], rivals: [] };

function openTeamPrefs(sport) {
  window._tpSport = sport;
  var sportMeta = GAMES_SPORTS.filter(function (s) { return s.key === sport; })[0];
  var titleEl = document.getElementById('tp-title');
  if (titleEl) titleEl.textContent = 'Teams';
  var lgEl = document.getElementById('tp-league');
  if (lgEl) lgEl.textContent = sportMeta ? sportMeta.name : sport.toUpperCase();
  window._tpOpen = null;
  var searchEl = document.getElementById('tp-search');
  if (searchEl) searchEl.value = '';
  var listEl = document.getElementById('tp-list');
  if (listEl) listEl.innerHTML = '<div class="tpf-none">Loading teams…</div>';
  nav('team-prefs');

  var user = window.currentUser || (window.auth && window.auth.currentUser);
  var prefsPromise = (user && window.db)
    ? window.db.collection('users').doc(user.uid).collection('teamPrefs').doc(sport).get()
      .then(function (doc) { return doc.exists ? doc.data() : { favorite: null, following: [] }; })
      .catch(function (err) { console.error('Load team prefs error:', err); return { favorite: null, following: [] }; })
    : Promise.resolve({ favorite: null, following: [] });

  // v7.123.0: the league's divisions and records ride along; a slow or missing
  // answer never holds the screen (it waits 4s at most, and a late one redraws)
  window._tpDiv = null; window._tpInfo = {}; window._tpConf = null; window._tpOpenAt = null;
  var divDone = false, divLate = null;
  var divFetch = fetch(_tpDivUrl(sport)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  var divPromise = Promise.race([divFetch, new Promise(function (res) { setTimeout(function () { res(null); }, 4000); })]);
  divFetch.then(function (d) {
    if (!d || window._tpSport !== sport) return;
    if (!divDone) { divLate = d; return; }
    if (!window._tpDiv && window._tpTeams.length) { _tpSetDivisions(d); if (window._tpDiv) _tpRenderList(); }
  });
  Promise.all([
    fetch(_tpTeamsUrl(sport)).then(function (r) { return r.json(); }).catch(function () { return { teams: [] }; }),
    prefsPromise,
    divPromise
  ]).then(function (results) {
    if (window._tpSport !== sport) return; // superseded by a later visit
    window._tpTeams = (results[0] && results[0].teams) || [];
    window._tpPrefs = { favorite: results[1].favorite || null, following: results[1].following || [], rivals: results[1].rivals || [] };
    // v7.94.0: "Yours" is who you had when the screen opened, so a team you follow now stays put under your finger
    window._tpSnap = { favorite: window._tpPrefs.favorite, following: window._tpPrefs.following.slice(), rivals: window._tpPrefs.rivals.slice() };
    if (!window._tpTeams.length) {
      if (listEl) listEl.innerHTML = '<div class="tpf-none">Couldn\'t load the team list right now.</div>';
      return;
    }
    divDone = true;
    try { _tpSetDivisions(results[2] || divLate); } catch (e) { console.error('[teams] divisions', e); window._tpDiv = null; }
    _tpRenderList();
  });
}

function _tpFilterList() { _tpRenderList(); }

// v7.94.0: one Follow button per team. Following a team (or tapping its
// name) opens the row with the two rarer choices, Favorite and Rival, and
// Unfollow. Your teams — favorite first, then followed, then rivals — sit in
// "Yours" above everyone else. Same screen for every league.
var TPF_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 12.5 10 17 19 7"/></svg>';
var TPF_STAR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l2.8 5.9 6.2.8-4.6 4.3 1.2 6.3L12 17.3 6.4 20.3l1.2-6.3L3 9.7l6.2-.8z"/></svg>';
function _tpState(name) {
  var p = window._tpPrefs || {};
  return { fav: p.favorite === name, fol: (p.following || []).indexOf(name) !== -1, rival: (p.rivals || []).indexOf(name) !== -1 };
}
// v7.123.0: the Teams screen, redrawn for every league. Your teams lead as
// cards in their own colors (record, place in the division). Under them the
// league the way it is really split — conference switch, then one glass card
// per division, each team a bar in its colors with its rank and record.
// Leagues with no divisions show their conferences; college shows one
// conference at a time. + follows; tapping a bar or one of your cards opens
// Favorite, Rival and Unfollow, as before. If the grouped table can't be had
// the same bars come in one "All teams" card.
var TPX_PLUS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
var TPX_CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.500 4.500L19 7.500"/></svg>';
var TPX_STAR = '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l2.8 5.9 6.2.8-4.6 4.3 1.2 6.3L12 17.3 6.4 20.3l1.2-6.3L3 9.7l6.2-.8z"/></svg>';
function _tpDivUrl(sport) {
  if (sport === 'mlb') return '/api/mlb?mode=divisions';
  return '/api/espn?league=' + encodeURIComponent(sport) + '&mode=divisions';
}
function _tpOrd(n) { n = Number(n) || 0; var v = n % 100, s = ['th', 'st', 'nd', 'rd']; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function _tpNorm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
// Ties the grouped table to the team list: a team keeps the name the list
// gave it (that name is what's saved when you follow it).
function _tpSetDivisions(d) {
  var groups = (d && d.groups) || [];
  window._tpDiv = null; window._tpInfo = {};
  if (!groups.length) return;
  var byId = {}, byName = {};
  (window._tpTeams || []).forEach(function (t) { if (t.id != null) byId[String(t.id)] = t; byName[_tpNorm(t.name)] = t; });
  var out = [], placed = {};
  groups.forEach(function (g) {
    var names = [];
    (g.teams || []).forEach(function (x, i) {
      var m = (x.id != null && byId[String(x.id)]) || byName[_tpNorm(x.name)];
      if (m && x.id != null && _tpNorm(m.name) !== _tpNorm(x.name) && byName[_tpNorm(x.name)]) m = byName[_tpNorm(x.name)];
      if (!m) { m = { id: x.id, name: x.name, abbr: x.abbr || null, color: null, alt: null }; window._tpTeams.push(m); byName[_tpNorm(m.name)] = m; }
      if (placed[m.name]) return;
      placed[m.name] = 1;
      names.push(m.name);
      window._tpInfo[m.name] = { rec: x.rec || '', rank: i + 1, seed: x.seed || null, loc: x.loc || null, nick: x.nick || null, group: g.name || '', conf: g.conf || null, confAbbr: g.confAbbr || null };
    });
    if (names.length) out.push({ conf: g.conf || null, confFull: g.confFull || g.conf || null, confAbbr: g.confAbbr || null, name: g.name || '', names: names });
  });
  if (!out.length) return;
  var confs = [];
  out.forEach(function (g) { if (g.conf && confs.indexOf(g.conf) === -1) confs.push(g.conf); });
  // conference → divisions switches by conference; a long flat list (college) by group; two or three flat groups all show
  var mode = confs.length >= 2 ? 'conf' : out.length > 3 ? 'group' : 'all';
  window._tpDiv = { groups: out, mode: mode, confs: confs, recLabel: (d && d.recLabel) || 'W-L', rest: (window._tpTeams || []).filter(function (t) { return !placed[t.name]; }).map(function (t) { return t.name; }) };
  if (mode !== 'all') {
    var p = window._tpPrefs || {}, mine = [p.favorite].concat(p.following || []).filter(Boolean), pick = null;
    for (var i = 0; i < mine.length && !pick; i++) { var inf = window._tpInfo[mine[i]]; if (inf) pick = mode === 'conf' ? inf.conf : inf.group; }
    window._tpConf = pick || (mode === 'conf' ? confs[0] : out[0].name);
  }
}
function _tpTeamByName(name) {
  var ts = window._tpTeams || [];
  for (var i = 0; i < ts.length; i++) if (ts[i].name === name) return ts[i];
  return { name: name };
}
function _tpLook(t) {
  var look = null;
  try { if (typeof _teamLook === 'function') look = _teamLook(window._tpSport, t.name, t.abbr, t.color, t.alt); } catch (e) {}
  var abbr = (look && look.abbr) || t.abbr || String(t.name).replace(/[^A-Za-z ]/g, '').split(' ').map(function (w) { return w.charAt(0); }).join('').slice(0, 3).toUpperCase();
  return { abbr: abbr, bg: (look && look.bg) || '#3D3580', fg: (look && look.fg) || '#FFFFFF' };
}
function _tpConfShort(inf) {
  if (!inf || !inf.conf) return '';
  if (/^(East|West)ern$/i.test(inf.conf)) return inf.conf.replace(/ern$/i, '');
  return inf.conf.length > 10 && inf.confAbbr ? inf.confAbbr : inf.conf;
}
function _tpMoreHtml(name, cls) {
  var st = _tpState(name), mine = st.fav || st.fol, nm = _escapeHtml(name);
  return '<div class="tpf-more ' + cls + '">' +
    '<button class="tpf-chip' + (st.fav ? ' gold on' : ' gold') + '" data-team="' + nm + '" aria-pressed="' + st.fav + '" onclick="tpToggleFavorite(this.dataset.team)">' + TPF_STAR + (st.fav ? 'Favorite' : 'Make favorite') + '</button>' +
    '<button class="tpf-chip' + (st.rival ? ' riv on' : '') + '" data-team="' + nm + '" aria-pressed="' + st.rival + '" onclick="tpToggleRival(this.dataset.team)">Rival</button>' +
    (mine ? '<button class="tpf-chip quiet" data-team="' + nm + '" onclick="tpfUnfollow(this.dataset.team)">Unfollow</button>' : '') +
  '</div>';
}
// One of your teams: a card in its colors
function _tpYouHtml(name) {
  var t = _tpTeamByName(name), L = _tpLook(t), st = _tpState(name), inf = (window._tpInfo || {})[name], nm = _escapeHtml(name);
  var open = window._tpOpen === name && window._tpOpenAt === 'yours';
  var place = inf ? _tpOrd(inf.rank) + ' ' + _escapeHtml(inf.group) + (inf.seed && inf.conf ? ' · ' + _tpOrd(inf.seed) + ' ' + _escapeHtml(_tpConfShort(inf)) : '') : '';
  var tag = st.fav ? '<span class="tg">' + TPF_STAR + 'Favorite</span>' : st.rival ? '<span class="tg">Rival</span>' : '';
  return '<div class="tpx-you' + (open ? ' open' : '') + '" style="background:' + L.bg + ';color:' + L.fg + '" role="button" tabindex="0" data-team="' + nm + '" onclick="tpfToggleOpen(this.dataset.team,\'yours\')" aria-expanded="' + open + '" aria-label="' + nm + ', more choices">' +
    '<span class="hd"><b class="ab">' + _escapeHtml(L.abbr) + '</b>' + ((st.fav || st.fol) ? '<i class="ck" style="background:' + L.fg + ';color:' + L.bg + '">' + TPX_CHECK + '</i>' : '') + '</span>' +
    '<span class="nm">' + _escapeHtml((inf && inf.nick) || name) + '</span>' +
    (inf && inf.rec ? '<span class="rc' + (inf.rec.length > 5 ? ' long' : '') + '">' + _escapeHtml(inf.rec) + '</span>' : '') +
    (place ? '<span class="st">' + place + '</span>' : '') + tag + '</div>';
}
// A team in a division card: its rank, then a bar in its colors
function _tpBarHtml(name, rank) {
  var t = _tpTeamByName(name), L = _tpLook(t), st = _tpState(name), mine = st.fav || st.fol, inf = (window._tpInfo || {})[name], nm = _escapeHtml(name);
  var open = window._tpOpen === name && window._tpOpenAt !== 'yours';
  var split = inf && inf.nick && inf.loc && inf.nick !== inf.loc;
  var small = st.rival ? 'Rival' : split ? inf.loc : '';
  var rec = (inf && inf.rec) || '';
  var btn = mine
    ? '<button class="tpx-btn on" style="background:' + L.fg + ';color:' + L.bg + '" data-team="' + nm + '" onclick="event.stopPropagation();tpfToggleOpen(this.dataset.team,\'list\')" aria-expanded="' + open + '" aria-label="Following the ' + nm + ', more choices">' + (st.fav ? TPX_STAR : TPX_CHECK) + '</button>'
    : '<button class="tpx-btn" data-team="' + nm + '" onclick="event.stopPropagation();tpfFollow(this.dataset.team)" aria-label="Follow the ' + nm + '">' + TPX_PLUS + '</button>';
  return '<div class="tpx-row">' + (rank ? '<span class="rk">' + rank + '</span>' : '') +
    '<div class="tpx-bar" style="background:' + L.bg + ';color:' + L.fg + '" role="button" tabindex="0" data-team="' + nm + '" onclick="tpfToggleOpen(this.dataset.team,\'list\')" aria-label="' + nm + (rec ? ', ' + rec : '') + ', more choices">' +
      '<b class="ab' + (String(L.abbr).length > 3 ? ' long' : '') + '">' + _escapeHtml(L.abbr) + '</b>' +
      '<span class="tx">' + (small ? '<small>' + _escapeHtml(small) + '</small>' : '') + '<b>' + _escapeHtml(split ? inf.nick : name) + '</b></span>' +
      (rec ? '<span class="rc' + (rec.length > 5 ? ' long' : '') + '">' + _escapeHtml(rec) + '</span>' : '') + btn +
    '</div></div>' + (open ? _tpMoreHtml(name, 'tpx-more' + (rank ? '' : ' flat')) : '');
}
function _tpCardHtml(cap, title, names, ranked, recLabel) {
  return '<section class="tpx-div"><div class="tpx-div-hd"><div>' + (cap ? '<small>' + _escapeHtml(cap) + '</small>' : '') + '<h3>' + _escapeHtml(title) + '</h3></div>' +
    (recLabel ? '<span class="wl">' + _escapeHtml(recLabel) + '</span>' : '') + '</div>' +
    names.map(function (n, i) { return _tpBarHtml(n, ranked ? i + 1 : 0); }).join('') + '</section>';
}
function _tpSegHtml(D) {
  if (D.mode === 'all') return '';
  var keys = D.mode === 'conf' ? D.confs : D.groups.map(function (g) { return g.name; });
  var label = function (k) {
    if (D.mode !== 'conf') return k;
    var g = D.groups.filter(function (x) { return x.conf === k; })[0] || {};
    return k.length > 10 && g.confAbbr ? g.confAbbr : k;
  };
  return '<div class="tpx-seg' + (keys.length > 2 ? ' many' : '') + '" role="tablist">' + keys.map(function (k) {
    var on = k === window._tpConf;
    return '<button role="tab" aria-selected="' + on + '" class="' + (on ? 'on' : '') + '" data-k="' + _escapeHtml(k) + '" onclick="tpfConf(this.dataset.k)">' + _escapeHtml(label(k)) + '</button>';
  }).join('') + '</div>';
}
function _tpRenderList() {
  var listEl = document.getElementById('tp-list');
  if (!listEl) return;
  var query = ((document.getElementById('tp-search') || {}).value || '').trim().toLowerCase();
  var D = window._tpDiv, P = window._tpPrefs || {};
  var names = (window._tpTeams || []).map(function (t) { return t.name; });
  if (query) {
    var hits = names.filter(function (n) { return n.toLowerCase().indexOf(query) !== -1; });
    listEl.innerHTML = hits.length ? _tpCardHtml('', hits.length === 1 ? '1 team' : hits.length + ' teams', hits.slice(0, 60), false, D ? D.recLabel : '')
      : '<div class="tpf-none">No teams match “' + _escapeHtml(query) + '”.</div>';
    return;
  }
  var mine = [];
  [P.favorite].concat(P.following || [], P.rivals || []).forEach(function (n) { if (n && mine.indexOf(n) === -1 && names.indexOf(n) !== -1) mine.push(n); });
  var html = mine.length ? '<div class="tpf-cap">Yours</div><div class="tpx-yours">' + mine.map(_tpYouHtml).join('') + '</div>' +
    (window._tpOpen && window._tpOpenAt === 'yours' && mine.indexOf(window._tpOpen) !== -1 ? '<div class="tpx-you-more"><b>' + _escapeHtml(window._tpOpen) + '</b>' + _tpMoreHtml(window._tpOpen, 'tpx-more flat') + '</div>' : '')
    : '<div class="tpf-cap">Pick your teams</div>';
  if (D) {
    var show = D.mode === 'conf' ? D.groups.filter(function (g) { return g.conf === window._tpConf; })
      : D.mode === 'group' ? D.groups.filter(function (g) { return g.name === window._tpConf; }) : D.groups;
    if (!show.length) show = D.groups.slice(0, 1);
    html += _tpSegHtml(D) + show.map(function (g) {
      var cap = g.confFull || '';
      return _tpCardHtml(cap, g.name, g.names, true, D.recLabel);
    }).join('');
    if (D.rest.length) html += _tpCardHtml('', 'More teams', D.rest, false, '');
  } else {
    html += _tpCardHtml('', 'All teams', names, false, '');
  }
  listEl.innerHTML = html;
  // a long conference bar (college) keeps the one you're on in view, without moving the page
  var on = listEl.querySelector('.tpx-seg.many button.on');
  if (on && on.parentNode) on.parentNode.scrollLeft = Math.max(0, on.offsetLeft - (on.parentNode.clientWidth - on.offsetWidth) / 2);
}
function tpfConf(k) {
  window._tpConf = k; window._tpOpen = null;
  _tpRenderList();
}
function tpfToggleOpen(teamName, at) {
  at = at || 'list';
  var same = window._tpOpen === teamName && (window._tpOpenAt || 'list') === at;
  window._tpOpen = same ? null : teamName;
  window._tpOpenAt = at;
  _tpRenderList();
}
function tpfFollow(teamName) {
  window._tpOpen = teamName; window._tpOpenAt = 'list'; // the bar opens with Favorite and Rival once you follow
  if (window._tpPrefs.following.indexOf(teamName) === -1) { tpToggleFollow(teamName); return; }
  _tpRenderList();
}
function tpfUnfollow(teamName) {
  var p = window._tpPrefs, i = p.following.indexOf(teamName);
  if (i !== -1) p.following.splice(i, 1);
  if (p.favorite === teamName) p.favorite = null;
  window._tpOpen = null;
  _tpRenderList();
  _tpSavePrefs();
}

function _tpSavePrefs() {
  var user = window.currentUser || (window.auth && window.auth.currentUser);
  if (!user || !window.db || !window._tpSport) return;
  window.db.collection('users').doc(user.uid).collection('teamPrefs').doc(window._tpSport)
    .set({ favorite: window._tpPrefs.favorite, following: window._tpPrefs.following, rivals: window._tpPrefs.rivals || [], updatedAt: Date.now() })
    .then(function () {
      if (typeof _invalidateFavTeamsCache === 'function') _invalidateFavTeamsCache(window._tpSport);
      if (window._yw && window._yw.prefs) delete window._yw.prefs[window._tpSport]; // the fan angle reads these
      if (typeof window.stkTeamsChanged === 'function') window.stkTeamsChanged(); // v7.94.0: Home's pile re-ranks next time it opens
    })
    .catch(function (err) {
      console.error('Save team prefs error:', err);
      if (typeof ib_toast === 'function') ib_toast('Could not save — ' + (err && err.message ? err.message : 'check Firestore rules'));
    });
}

function tpToggleFavorite(teamName) {
  window._tpPrefs.favorite = (window._tpPrefs.favorite === teamName) ? null : teamName;
  if (window._tpPrefs.favorite && window._tpPrefs.rivals) { // a team can't be both your favorite and your rival
    var ri = window._tpPrefs.rivals.indexOf(teamName);
    if (ri !== -1) window._tpPrefs.rivals.splice(ri, 1);
  }
  _tpRenderList();
  _tpSavePrefs();
}

function tpToggleRival(teamName) {
  if (window._tpPrefs.favorite === teamName) { if (typeof ib_toast === 'function') ib_toast('That\u2019s your favorite team'); return; }
  if (!window._tpPrefs.rivals) window._tpPrefs.rivals = [];
  var idx = window._tpPrefs.rivals.indexOf(teamName);
  if (idx === -1) window._tpPrefs.rivals.push(teamName);
  else window._tpPrefs.rivals.splice(idx, 1);
  _tpRenderList();
  _tpSavePrefs();
}

function tpToggleFollow(teamName) {
  var idx = window._tpPrefs.following.indexOf(teamName);
  if (idx === -1) window._tpPrefs.following.push(teamName);
  else window._tpPrefs.following.splice(idx, 1);
  _tpRenderList();
  _tpSavePrefs();
}

function openGameScreen(gamePk, away, home, sport, date) {
  // Opening a different game from the game screen itself (a Last 5 circle)
  // keeps the one being left on the back stack.
  var cur = document.querySelector('.screen.active');
  if (cur && cur.id === 'screen-game' && window._activeBrowseGame && String(window._activeBrowseGame.gamePk) !== String(gamePk)) {
    window._navStack.push('game');
    window._gameBackStack.push(Object.assign({}, window._activeBrowseGame));
  }
  _showGameScreen({ gamePk: gamePk, away: away, home: home, sport: sport, date: date }, true);
}
function _showGameScreen(g, doNav) {
  var gamePk = g.gamePk, away = g.away, home = g.home;
  window._activeBrowseGame = { gamePk: gamePk, away: away || null, home: home || null, sport: g.sport || 'mlb', date: g.date || null };
  var titleEl = document.getElementById('game-detail-title');
  if (titleEl) {
    var tFull = (away && home) ? (away + ' @ ' + home) : 'Game';
    var tShort = (away && home) ? (_teamShortName(away) + ' @ ' + _teamShortName(home)) : 'Game';
    titleEl.innerHTML = '<span class="gd-t-full">' + _escapeHtml(tFull) + '</span><span class="gd-t-short" id="game-detail-title-short">' + _escapeHtml(tShort) + '</span>';
  }
  if (typeof ptopGame === 'function') ptopGame(window._activeBrowseGame); // v7.130.0: both teams' colors across the top
  var rowEl = document.getElementById('game-watching-with-row');
  if (rowEl) rowEl.style.display = 'none'; // hide until (if) this game's watchers resolve, rather than show stale data from the last game
  window._gameWatchers = { gamePk: gamePk, people: [] };
  _renderChatTabCount(0);
  var stripEl = document.getElementById('game-chat-watchers');
  if (stripEl) stripEl.style.display = 'none';
  if (typeof skipGameRecap === 'function') skipGameRecap(); // don't let a still-playing recap from the last game bleed into this one
  if (doNav) nav('game');
  _ptrAttach(document.getElementById('game-sheet-panel'), gameRefreshNow);
  gameDetailTab('sheet');
  loadGameCheatSheet(gamePk);
  _refreshGameWatchButton(gamePk);
  _loadWatchingWithRow(gamePk);
}

function gameDetailTab(key) {
  var sheetBtn = document.getElementById('game-tab-sheet');
  var chatBtn = document.getElementById('game-tab-chat');
  var rulesBtn = document.getElementById('game-tab-rules');
  var sheetPanel = document.getElementById('game-sheet-panel');
  var chatPanel = document.getElementById('game-chat-panel');
  var rulesPanel = document.getElementById('game-rules-panel');
  var inputZone = document.getElementById('game-chat-input-zone');
  if (!sheetBtn || !chatBtn) return;
  var onStyle = 'background:rgba(255,255,255,.14);color:#fff;border:none;border-radius:20px;padding:6px 14px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit';
  var offStyle = 'background:transparent;color:rgba(255,255,255,.5);border:none;border-radius:20px;padding:6px 14px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit';
  // Desktop (v5.69.0): chat is always open in its own column, so asking
  // for it just keeps the left side as it was and puts the cursor there.
  var desk = typeof _isDesk === 'function' && _isDesk();
  if (desk && key === 'chat') {
    key = window._gdLeftTab || 'sheet';
    setTimeout(function () { var f = document.getElementById('game-chat-field'); if (f) f.focus(); }, 0);
  }
  if (key !== 'chat' && key !== 'rules') key = 'sheet';
  if (key !== 'chat') window._gdLeftTab = key;
  sheetBtn.style.cssText = key === 'sheet' ? onStyle : offStyle;
  chatBtn.style.cssText = key === 'chat' ? onStyle : offStyle;
  if (rulesBtn) rulesBtn.style.cssText = key === 'rules' ? onStyle : offStyle;
  if (sheetPanel) sheetPanel.style.display = key === 'sheet' ? 'block' : 'none';
  if (chatPanel) chatPanel.style.display = key === 'chat' ? 'flex' : 'none';
  if (rulesPanel) rulesPanel.style.display = key === 'rules' ? 'block' : 'none';
  if (typeof _gshSetup === 'function') setTimeout(_gshSetup, 0); // v6.5.0
  if (inputZone) inputZone.style.display = key === 'chat' ? 'flex' : 'none';
  if (key === 'chat') {
    var gamePk = window._activeBrowseGame && window._activeBrowseGame.gamePk;
    if (gamePk) {
      startGameChat(gamePk);
      _loadWatchingWithRow(gamePk); // friends come and go; re-check on open
    }
  } else if (key === 'rules' && typeof renderGameRules === 'function') {
    renderGameRules();
  }
  if (desk && key !== 'chat') {
    var pk = window._activeBrowseGame && window._activeBrowseGame.gamePk;
    if (pk) { startGameChat(pk); _loadWatchingWithRow(pk); }
  }
}

// ── LAST 5 (ESPN leagues) — tap a circle for the score, then open that
// game (v5.65.0). Same interaction as MLB's Last 10. The gamecast payload
// carries each game's ESPN event id; if it's missing (older cached
// response) the game is found on that day's scoreboard by team names.
function _gxFormDay(iso) { return _tmLocalDay(iso); }
function _gxFormDetailInner(m, key, i) {
  var g = m.form && m.form[key] && m.form[key][i];
  if (!g) return '';
  var tone = g.res === 'W' ? 'background:rgba(124,242,156,.16);color:#9be8ac' : (g.res === 'L' ? 'background:rgba(255,122,107,.16);color:#FFC2BA' : 'background:rgba(255,255,255,.08);color:#D9D4FA');
  var home = String(g.atVs || '').indexOf('@') === -1;
  var day = _gxFormDay(g.date);
  var line = '<div class="gh-l10-line">' +
    '<span class="gh-tag" style="font-size:11px;' + tone + '">' + _escapeHtml(g.res + (g.score ? ' ' + g.score : '')) + '</span>' +
    '<span style="font-weight:700">' + (home ? 'vs ' : 'at ') + _escapeHtml(_teamShortName(g.oppName || '') || g.opp || '') + '</span>' +
    '<span style="color:#9C95D0;margin-left:auto">' + _escapeHtml(day ? _ghL10DateLabel(day) : '') + '</span></div>';
  if (m.league === 'nhl' || (!g.id && !day)) return line;
  return line + '<button class="gh-l10-open" onclick="gxFormOpen(\'' + key + '\',' + i + ',this)">' +
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 5 16 12 9 19"/></svg>Open this game</button>';
}
function gxFormPick(btn) {
  var st = window._ghState;
  var m = window._gdPregame && window._gdPregame.gx;
  if (!st || !m || !m.form) return;
  var key = btn.getAttribute('data-side'), i = Number(btn.getAttribute('data-i'));
  if (!m.form[key] || !m.form[key][i]) return;
  var same = st.formSel && st.formSel.side === key && st.formSel.i === i;
  st.formSel = same ? null : { side: key, i: i };
  // Update in place — no re-render, so nothing re-animates
  document.querySelectorAll('#game-sheet-panel .gh-l10-dot.sel').forEach(function (b) { b.classList.remove('sel'); b.setAttribute('aria-pressed', 'false'); });
  ['away', 'home'].forEach(function (k) {
    var d = document.getElementById('gx-form-detail-' + k);
    if (!d) return;
    var show = st.formSel && st.formSel.side === k;
    d.className = 'gh-l10-detail' + (show ? ' on' : '');
    d.innerHTML = show ? _gxFormDetailInner(m, k, st.formSel.i) : '';
  });
  if (!same) { btn.classList.add('sel'); btn.setAttribute('aria-pressed', 'true'); }
}
function gxFormOpen(key, i, btn) {
  var m = window._gdPregame && window._gdPregame.gx;
  var g = m && m.form && m.form[key] && m.form[key][i];
  if (!g) return;
  var side = m[key] || {};
  var teamName = side.name || side.short || '';
  var oppName = g.oppName || g.opp || '';
  var isHome = String(g.atVs || '').indexOf('@') === -1;
  var away = isHome ? oppName : teamName, home = isHome ? teamName : oppName;
  var day = _gxFormDay(g.date);
  var league = m.league;
  var go = function (id) { openGameScreen(String(id), away, home, league, day); };
  if (g.id) { go(g.id); return; }
  if (!day) { _ghL10OpenFailed(btn); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Finding that game…'; }
  // A night game can sit on the next UTC day, so the UTC day is a second try.
  var days = [day];
  var utc = String(g.date || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(utc) && utc !== day) days.push(utc);
  var tryDay = function (k) {
    if (k >= days.length) { _ghL10OpenFailed(btn); return; }
    fetch('/api/espn?league=' + encodeURIComponent(league) + '&mode=schedule&date=' + encodeURIComponent(_toEspnDate(days[k])))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var hit = ((d && d.games) || []).filter(function (x) { return _ghSameTeamName(x.away, away) && _ghSameTeamName(x.home, home); })[0];
        if (hit && hit.gamePk != null) go(hit.gamePk); else tryDay(k + 1);
      })
      .catch(function (err) { console.error('Open past game error:', err); tryDay(k + 1); });
  };
  tryDay(0);
}
