// ══ MULTI VIEW (v7.38.0) ══════════════════════════════════════════════
// Up to six live games on one board (four on its own; you can add two more) — any sport, side by side. Each tile
// is a game: the score, where it stands (count and runners, down and
// distance, who's ahead), who's up, and which friends are in its room. A
// tile turns gold for a minute and a half when that game scores. Tap a tile
// to open the game.
//
// Three ways in:
//   · Games (the league picker): the first tile, left of MLB
//   · inside a game: pull the scoreboard down, "Multi view" sits on top
//   · Home: if the app is reloaded while Multi view is up, the board is the
//     first thing on Home until it's closed or every game on it has ended
//
// The board fills itself with whatever's live (your friends' games first)
// until you edit it; from then on it's exactly the games you picked. It's
// saved on this device (localStorage), not in the cloud.
//
// Everything on a tile is real: it comes from the same schedule feeds Home's
// "Live now" list reads (js/core/glass.js), which carry the count, runners
// and batter for baseball (api/mlb.js) and down & distance + the last play
// for football (api/espn.js). Whatever a feed doesn't send is left off.

//
// v7.59.0: every tile carries a glance panel built for its sport — the live
// zone with the at-bat's pitches, count, outs and runners for baseball (a
// hit or a homer takes the tile over in the batting team's colors for a
// minute and a half); the field strip under the down & distance with the
// first-down line, red zone and timeouts for football; the shot clock dial,
// possession, run and fouls for basketball; the power play, shots on goal
// and last goal for hockey; the match clock, last goal and cards for
// soccer. Baseball and basketball need more than the schedule rows carry,
// so the board asks /api/mlb?mode=glance and /api/espn?mode=glance for the
// live games on it, on the same 20 s clock.

var MV_KEY = 'innings_multi_v1', MV_MAX = 6, MV_AUTO = 4, MV_FLAG_MS = 90000, MV_TICK_MS = 20000, MV_PA_MS = 90000;
window._mv = window._mv || { st: null, sched: null, at: 0, loaded: false, loading: null, edit: false, prev: {}, flags: {}, timer: null, shown: [], also: [], glance: {}, pa: {}, paSeen: {}, glanceAt: 0, glancing: null };

var MV_ICON = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2" y="2" width="6.5" height="6.5" rx="2"/><rect x="11.5" y="2" width="6.5" height="6.5" rx="2"/><rect x="2" y="11.5" width="6.5" height="6.5" rx="2"/><rect x="11.5" y="11.5" width="6.5" height="6.5" rx="2"/></svg>';
var MV_CHEV = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';
var MV_X = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/></svg>';

// ── small helpers ──
function _mv$(id) { return document.getElementById(id); }
function _mvEsc(s) {
  s = s == null ? '' : String(s);
  return typeof _escapeHtml === 'function' ? _escapeHtml(s) : s.replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}
function _mvToday() { return typeof _todayLocal === 'function' ? _todayLocal() : new Date().toISOString().slice(0, 10); }
function _mvKey(sport, gamePk) { return sport + ':' + gamePk; }
function _mvActive() { var el = _mv$('screen-multi'); return !!(el && el.classList.contains('active')); }
function _mvLook(sport, name, abbr, color, alt) {
  try { if (typeof _teamLook === 'function') return _teamLook(sport, name, abbr, color, alt); } catch (e) {}
  return { abbr: abbr || String(name || '').slice(0, 3).toUpperCase(), bg: '#3D3580', fg: '#FFFFFF', accent: '#A89FE8' };
}
function _mvLeague(sport) {
  var s = (typeof GAMES_SPORTS !== 'undefined' ? GAMES_SPORTS : []).filter(function (x) { return x.key === sport; })[0];
  return s ? (s.key === 'cfb' ? 'CFB' : s.key === 'cbb' ? 'CBB' : s.name) : String(sport || '').toUpperCase();
}
function _mvLast(full) {
  var p = String(full || '').trim().split(/\s+/);
  return p.length > 1 ? p.slice(1).join(' ') : p[0];
}
function _mvIsLive(sport, g) {
  if (!g) return false;
  if (g.state) return g.state === 'in';
  return typeof _isGameStatusLive === 'function' && !(typeof _isGameConcluded === 'function' && _isGameConcluded(g.status)) && _isGameStatusLive(g.status);
}
function _mvPhase(sport, g) {
  if (_mvIsLive(sport, g)) return 'live';
  if (g.state) return g.state === 'post' ? 'post' : 'pre';
  return typeof _isGameConcluded === 'function' && _isGameConcluded(g.status) ? 'post' : 'pre';
}
// Which friends are in a game's room (same lists Home reads)
function _mvFriends(gamePk) {
  var key = String(gamePk);
  var by = (window._friendsWatchingCache && window._friendsWatchingCache.byGame) || {};
  var uids = (by[key] && by[key].uids) || [];
  var mine = (window._watchingList || []).some(function (w) { return String(w.gamePk != null ? w.gamePk : w._id) === key; });
  return { names: uids.map(function (u) { return (window._friendNameCache || {})[u] || 'A friend'; }), mine: mine };
}

// ── what's saved: the board, and whether Multi view is up ──
//   ids   the games on the board, in order: [{ sport, gamePk, away, home }]
//   auto  true until the board is edited — it keeps itself full of live games
//   on    Multi view is open (cleared by its Back button)
//   home  show the board on Home (set when the app loads with `on` still set)
//   day   the day the board belongs to; a new day starts a fresh one
function _mvState() {
  var M = window._mv;
  if (M.st) return M.st;
  var st = null;
  try { st = JSON.parse(localStorage.getItem(MV_KEY) || 'null'); } catch (e) {}
  if (!st || typeof st !== 'object' || !Array.isArray(st.ids)) st = { ids: [], auto: true, on: false, home: false, day: null };
  st.ids = st.ids.filter(function (p) { return p && p.sport && p.gamePk != null; }).slice(0, MV_MAX);
  M.st = st;
  return st;
}
function _mvSave() { try { localStorage.setItem(MV_KEY, JSON.stringify(_mvState())); } catch (e) {} }
// The app just loaded. If Multi view was up when it went away, it comes back
// on Home.
(function () {
  var st = _mvState();
  if (st.on) { st.on = false; st.home = true; _mvSave(); }
})();

// ── today's games, every league ──
function _mvSource() {
  var M = window._mv;
  // Home loads the same lists on its own clock — use whichever is newer
  if (window._glSched && (window._glLiveAt || 0) > M.at) return window._glSched;
  return M.sched || window._glSched || [];
}
function _mvHasData() { return !!(window._mv.loaded || window._glLiveLoaded); }
function _mvAll() {
  var out = [];
  _mvSource().forEach(function (x) { (x.games || []).forEach(function (g) { if (g && g.gamePk != null) out.push({ sport: x.sport, g: g }); }); });
  return out;
}
function _mvLoad(force) {
  var M = window._mv;
  if (typeof _bsModalScheduleUrl !== 'function' || typeof GAMES_SPORTS === 'undefined' || !window.fetch) return Promise.resolve();
  _mvFavLoad();
  if (M.loading) return M.loading;
  if (!force && M.at && Date.now() - M.at < MV_TICK_MS) return Promise.resolve();
  var today = _mvToday();
  M.loading = Promise.all(GAMES_SPORTS.map(function (s) {
    return fetch(_bsModalScheduleUrl(s.key, today))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return { sport: s.key, games: (d && d.games) || [], ok: !!(d && d.games) }; })
      .catch(function () { return { sport: s.key, games: [], ok: false }; });
  })).then(function (res) {
    // a league whose request failed keeps what it had, so its games don't
    // blink off the board
    var old = {};
    (M.sched || []).forEach(function (x) { old[x.sport] = x; });
    M.sched = res.map(function (x) { return !x.ok && old[x.sport] ? old[x.sport] : x; });
    M.at = Date.now(); M.loaded = true; M.loading = null;
    multiIngest(M.sched);
    _mvRenderAll();
    _mvGlanceLoad();
  }).catch(function (err) { M.loading = null; console.error('[multi view] load failed:', err); });
  return M.loading;
}
// ── v7.59.0: the glance for the live baseball and basketball tiles ──
// Only for games on the board, only while the board is up (the screen or
// Home's copy). A hit or a homer on a newly finished plate appearance flags
// the tile for a takeover; the same at-bat never flags twice.
function _mvGlanceLoad() {
  var M = window._mv;
  if (!window.fetch || !_mvActive()) return;
  var board = _mvBoard().filter(function (e) { return e.g && e.phase === 'live'; });
  var mlb = board.filter(function (e) { return e.sport === 'mlb'; }).map(function (e) { return String(e.gamePk); });
  var bk = { nba: [], wnba: [], cbb: [] };
  board.forEach(function (e) { if (bk[e.sport]) bk[e.sport].push(String(e.gamePk)); });
  var calls = [];
  if (mlb.length) calls.push(fetch('/api/mlb?mode=glance&pks=' + mlb.join(',')).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { return { sport: 'mlb', games: (d && d.games) || {} }; }).catch(function () { return null; }));
  ['nba', 'wnba', 'cbb'].forEach(function (lg) {
    if (!bk[lg].length) return;
    calls.push(fetch('/api/espn?league=' + lg + '&mode=glance&ids=' + bk[lg].join(',')).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { return { sport: lg, games: (d && d.games) || {} }; }).catch(function () { return null; }));
  });
  if (!calls.length) return;
  if (M.glancing) return;
  M.glancing = Promise.all(calls).then(function (res) {
    M.glancing = null;
    var now = Date.now();
    res.forEach(function (x) {
      if (!x) return;
      Object.keys(x.games).forEach(function (pk) {
        var g = x.games[pk];
        if (!g) return;
        var key = _mvKey(x.sport, pk);
        M.glance[key] = { at: now, g: g };
        if (x.sport === 'mlb' && g.last && g.last.atBatIndex != null) {
          var abi = String(g.last.atBatIndex), seen = M.paSeen[key];
          // the first look at a game only notes where it stands — a hit from
          // ten minutes ago shouldn't take the tile over when it's added
          if (seen == null) M.paSeen[key] = abi;
          else if (seen !== abi) {
            M.paSeen[key] = abi;
            if (_mvPaKind(g.last)) M.pa[key] = { at: now, last: g.last };
          }
        }
      });
    });
    M.glanceAt = now;
    _mvRenderAll();
  }).catch(function () { M.glancing = null; });
}
function _mvGlance(key) { var x = window._mv.glance[key]; return x && Date.now() - x.at < 180000 ? x.g : null; }
function _mvPa(key) { var f = window._mv.pa[key]; return f && Date.now() - f.at < MV_PA_MS ? f : null; }
// hit, homer: the takeovers. (Outs, walks and strikeouts stay in the panel.)
function _mvPaKind(lp) {
  var t = (lp && lp.eventType) || '';
  return t === 'home_run' ? 'hr' : /^(single|double|triple)$/.test(t) ? 'hit' : null;
}
// Every fresh set of scores passes through here (ours and Home's): a score
// that went up since the last look flags that game for a minute and a half.
// Basketball is left out — it scores every few seconds.
function multiIngest(res) {
  var M = window._mv, now = Date.now();
  (res || []).forEach(function (x) {
    (x.games || []).forEach(function (g) {
      if (!g || g.gamePk == null || g.awayScore == null || g.homeScore == null) return;
      var k = _mvKey(x.sport, g.gamePk), a = Number(g.awayScore), h = Number(g.homeScore), p = M.prev[k];
      if (isNaN(a) || isNaN(h)) return;
      if (p && _mvIsLive(x.sport, g) && x.sport !== 'nba' && x.sport !== 'wnba' && x.sport !== 'cbb') {
        var da = a - p.a, dh = h - p.h;
        if (da > 0 || dh > 0) {
          var side = da >= dh ? 'away' : 'home', by = da >= dh ? da : dh, cur = M.flags[k];
          // football: the extra point right after a touchdown doesn't replace it
          var tail = (x.sport === 'nfl' || x.sport === 'cfb') && by <= 2 && cur && cur.side === side && now - cur.at < 240000;
          if (!tail) M.flags[k] = { at: now, side: side, by: by };
        }
      }
      // the high-water mark, so an older copy of the feed arriving late (or a
      // run taken off the board and put back) can't flag the same score twice
      M.prev[k] = p ? { a: Math.max(a, p.a), h: Math.max(h, p.h) } : { a: a, h: h };
    });
  });
}
function _mvFlag(key) {
  var f = window._mv.flags[key];
  return f && Date.now() - f.at < MV_FLAG_MS ? f : null;
}
// Only what the score itself proves: 6+ at once in football is a touchdown,
// 3 is a field goal; a hockey or soccer score is a goal.
function _mvFlagWord(sport, f) {
  if (sport === 'nhl' || sport === 'mls' || sport === 'nwsl') return 'GOAL';
  if (sport === 'nfl' || sport === 'cfb') return f.by >= 6 ? 'TOUCHDOWN' : f.by === 3 ? 'FIELD GOAL' : 'SCORE';
  if (sport === 'mlb') return f.by + (f.by === 1 ? ' RUN' : ' RUNS');
  return 'SCORE';
}
function _mvFlagText(sport, f, abbr) { return _mvFlagWord(sport, f) + ' · ' + abbr; }

// ── the board ──
// v7.104.3: your teams. 0 = your favorite team is in this game, 1 = a team
// you follow is, 9 = neither. Read from the per-league cache the rest of the
// app fills (_loadFavTeams); _mvFavLoad asks for any league not in it yet.
function _mvMine(sport, g) {
  var f = (window._favTeamsCache || {})[sport];
  if (!f || !g) return 9;
  if (f.favorite && (g.away === f.favorite || g.home === f.favorite)) return 0;
  var fo = f.following || [];
  return fo.indexOf(g.away) >= 0 || fo.indexOf(g.home) >= 0 ? 1 : 9;
}
function _mvFavLoad() {
  var M = window._mv;
  if (M.favLoading || typeof _loadFavTeams !== 'function' || typeof GAMES_SPORTS === 'undefined') return;
  var need = GAMES_SPORTS.map(function (s) { return s.key; }).filter(function (k) { return !(window._favTeamsCache || {})[k]; });
  if (!need.length) return;
  M.favLoading = true;
  Promise.all(need.map(function (k) { return _loadFavTeams(k).catch(function () { return null; }); })).then(function (res) {
    M.favLoading = false;
    if (res.some(function (f) { return f && (f.favorite || (f.following || []).length); })) _mvRenderAll();
  }, function () { M.favLoading = false; });
}
function _mvRank(a, b) {
  var ma = _mvMine(a.sport, a.g), mb = _mvMine(b.sport, b.g);
  if (ma !== mb) return ma - mb;
  var fa = _mvFriends(a.g.gamePk), fb = _mvFriends(b.g.gamePk);
  var ra = fa.names.length || fa.mine ? 0 : 1, rb = fb.names.length || fb.mine ? 0 : 1;
  if (ra !== rb) return ra - rb;
  var order = (typeof GAMES_SPORTS !== 'undefined' ? GAMES_SPORTS : []).map(function (s) { return s.key; });
  var oa = order.indexOf(a.sport), ob = order.indexOf(b.sport);
  if (oa !== ob) return oa - ob;
  return (Date.parse(a.g.startTime || '') || 0) - (Date.parse(b.g.startTime || '') || 0);
}
function _mvEntry(x) { return { sport: x.sport, gamePk: x.g.gamePk, away: x.g.away || null, home: x.g.home || null }; }
// → [{ sport, gamePk, away, home, g, phase }] — g is null until its league has loaded
function _mvBoard() {
  var st = _mvState(), today = _mvToday();
  if (st.day && st.day !== today) { st.ids = []; st.auto = true; st.home = false; st.day = today; _mvSave(); }
  var all = _mvAll(), by = {}, have = {};
  all.forEach(function (x) { by[_mvKey(x.sport, x.g.gamePk)] = x; have[x.sport] = true; });
  var ids = st.ids.slice(), changed = false;
  if (_mvHasData()) {
    // a game that's off today's slate comes off the board (only when its
    // league's list actually arrived)
    var kept = ids.filter(function (p) { return !have[p.sport] || !!by[_mvKey(p.sport, p.gamePk)]; });
    if (kept.length !== ids.length) { ids = kept; changed = true; }
    var sig0 = JSON.stringify(ids);
    if (st.auto) {
      // v7.122.0: a big game standing in gives its spot back unless it has started
      ids = ids.filter(function (p) {
        if (!p.soft) return true;
        var sx = by[_mvKey(p.sport, p.gamePk)];
        if (sx && _mvIsLive(sx.sport, sx.g)) { delete p.soft; return true; }
        return false;
      });
      // v7.104.3: the day's board starts with your teams on top — your
      // favorite first, then the teams you follow — whenever they play today
      // and aren't finished. Stays that way until you change the board yourself.
      var mine = all.filter(function (x) { return _mvMine(x.sport, x.g) < 9 && _mvPhase(x.sport, x.g) !== 'post'; })
        .sort(function (a, b) { return (_mvMine(a.sport, a.g) - _mvMine(b.sport, b.g)) || ((_mvIsLive(a.sport, a.g) ? 0 : 1) - (_mvIsLive(b.sport, b.g) ? 0 : 1)) || _mvRank(a, b); })
        .slice(0, MV_AUTO);
      if (mine.length) {
        var mk = {};
        mine.forEach(function (x) { mk[_mvKey(x.sport, x.g.gamePk)] = true; });
        var next = mine.map(_mvEntry).concat(ids.filter(function (p) { return !mk[_mvKey(p.sport, p.gamePk)]; })).slice(0, Math.max(MV_AUTO, 0));
        var sig = function (l) { return l.map(function (p) { return _mvKey(p.sport, p.gamePk); }).join('|'); };
        if (sig(next) !== sig(ids)) { ids = next; changed = true; }
      }
      var on = {};
      ids.forEach(function (p) { on[_mvKey(p.sport, p.gamePk)] = true; });
      // v7.91.0: a college basketball game joins on its own only if it's ranked, your team's or a friend's
      var cands = all.filter(function (x) { return _mvIsLive(x.sport, x.g) && !on[_mvKey(x.sport, x.g.gamePk)] && (typeof _cbbWorthy !== 'function' || _cbbWorthy(x.sport, x.g)); }).sort(_mvRank);
      while (ids.length < MV_AUTO && cands.length) { ids.push(_mvEntry(cands.shift())); changed = true; }
      // a finished game gives its spot to one that's live
      for (var i = 0; i < ids.length && cands.length; i++) {
        var cur = by[_mvKey(ids[i].sport, ids[i].gamePk)];
        if (cur && _mvPhase(cur.sport, cur.g) === 'post') { ids[i] = _mvEntry(cands.shift()); changed = true; }
      }
      // v7.122.0: whatever room is left goes to the day's big games that haven't started
      if (ids.length < MV_AUTO) {
        var on2 = {};
        ids.forEach(function (p) { on2[_mvKey(p.sport, p.gamePk)] = true; });
        var pre = all.filter(function (x) { return _mvPhase(x.sport, x.g) === 'pre' && !on2[_mvKey(x.sport, x.g.gamePk)] && !_mvOff(x.g); });
        var big = pre.filter(function (x) { return _mvBig(x.sport, x.g) > 0; }).sort(_mvPreRank);
        // a day with nothing marked big: the soonest games stand in, so the board is never bare
        if (!big.length && !ids.length) big = pre.filter(function (x) { return typeof _cbbWorthy !== 'function' || _cbbWorthy(x.sport, x.g); }).sort(_mvPreRank);
        while (ids.length < MV_AUTO && big.length) { var en = _mvEntry(big.shift()); en.soft = 1; ids.push(en); }
      }
      if (JSON.stringify(ids) !== sig0) changed = true;
    }
  }
  if (changed) { st.ids = ids; st.day = today; _mvSave(); }
  return ids.map(function (p) {
    var x = by[_mvKey(p.sport, p.gamePk)];
    return { sport: p.sport, gamePk: p.gamePk, away: (x && x.g.away) || p.away, home: (x && x.g.home) || p.home, g: x ? x.g : null, phase: x ? _mvPhase(p.sport, x.g) : null };
  });
}
// ── v7.122.0: before anything starts — the marquee ──────────────────────
// With nothing live, the board no longer sits empty: the day's big games
// stand on it, counting down. Big means a playoff or headline game (the
// feed's own note: a cup final, a classic, a series), then national TV.
// Your teams still lead, as before. A big game holds its spot only until
// a live game wants it ("soft"), and none of this runs once you've set the
// board yourself.
var MV_NAT_A = /^(ABC|NBC|CBS|FOX|ESPN|TNT|Peacock|Prime Video|Amazon Prime Video|Amazon|Netflix|Apple TV\+?)$/i;
var MV_NAT_B = /^(ESPN2|FS1|TBS|truTV|NBA TV|NFL Network|NFLN|MLB Network|MLBN|NHL Network|NHLN|USA|USA Network|The CW|CW)$/i;
function _mvNational(g) {
  var n = String((g && g.network) || '').split(/\s*[·,\/]\s*/).map(function (x) { return x.trim(); });
  return n.some(function (x) { return MV_NAT_A.test(x); }) ? 2 : n.some(function (x) { return MV_NAT_B.test(x); }) ? 1 : 0;
}
// the feed's own words for why a game matters ("NBA Cup - Championship", "ALCS Game 3")
function _mvHead(g) { return String((g && (g.headline || g.seriesDescription || g.seriesSummary)) || '').trim(); }
function _mvBig(sport, g) {
  if (!g) return 0;
  var post = Number(g.seasonType) === 3 || /^[FDLW]$/.test(g.gameType || '');
  return (post || _mvHead(g) ? 4 : 0) + _mvNational(g);
}
function _mvOff(g) { return !!(g && (g.postponed || /postponed|suspended|cancel/i.test(g.status || ''))); }
// the bigger game first; between equals the earlier start, then the league order
function _mvPreRank(a, b) {
  var ba = _mvBig(a.sport, a.g), bb = _mvBig(b.sport, b.g);
  if (ba !== bb) return bb - ba;
  var ta = Date.parse(a.g.startTime || '') || 0, tb = Date.parse(b.g.startTime || '') || 0;
  if (ta !== tb) return ta - tb;
  var order = (typeof GAMES_SPORTS !== 'undefined' ? GAMES_SPORTS : []).map(function (s) { return s.key; });
  return order.indexOf(a.sport) - order.indexOf(b.sport);
}
// "2H 16M" until it starts; '' when there's no clock to count to
function _mvCd(g) {
  if (!g || g.startTimeTBD || _mvOff(g) || /\bTBD\b/i.test(g.statusDetail || '')) return '';
  var t = Date.parse(g.startTime || '');
  if (!t) return '';
  var m = Math.round((t - Date.now()) / 60000);
  if (m <= 0) return 'STARTING';
  var h = Math.floor(m / 60), r = m % 60;
  return h ? h + 'H ' + (r < 10 ? '0' : '') + r + 'M' : r + 'M';
}
function _mvVerb(sport) {
  return sport === 'nba' || sport === 'wnba' || sport === 'cbb' ? 'TIPS IN' : sport === 'nhl' ? 'PUCK DROPS IN' : sport === 'mlb' ? 'FIRST PITCH IN' :
    sport === 'nfl' || sport === 'cfb' || sport === 'mls' || sport === 'nwsl' ? 'KICKOFF IN' : 'STARTS IN';
}
// Live games that aren't on the board
function _mvAlso(board) {
  var on = {};
  board.forEach(function (e) { on[_mvKey(e.sport, e.gamePk)] = true; });
  var live = _mvAll().filter(function (x) { return _mvIsLive(x.sport, x.g) && !on[_mvKey(x.sport, x.g.gamePk)] && (typeof _cbbWorthy !== 'function' || _cbbWorthy(x.sport, x.g)); }).sort(_mvRank);
  window._mv.alsoKind = 'live';
  if (live.length) return live;
  // v7.122.0: nothing else is live — what's still to come today takes the rail
  var next = _mvAll().filter(function (x) {
    return _mvPhase(x.sport, x.g) === 'pre' && !on[_mvKey(x.sport, x.g.gamePk)] && !_mvOff(x.g) && (_mvBig(x.sport, x.g) > 0 || typeof _cbbWorthy !== 'function' || _cbbWorthy(x.sport, x.g));
  }).sort(_mvPreRank).slice(0, 16);
  if (next.length) window._mv.alsoKind = 'next';
  return next;
}
function _mvLiveCount() { return _mvAll().filter(function (x) { return _mvIsLive(x.sport, x.g); }).length; }

// ── what a tile says ──
function _mvStatus(sport, g, phase) {
  if (!g) return '';
  if (phase === 'post') { var fd = String(g.statusDetail || g.status || ''); return /^final/i.test(fd) ? fd.toUpperCase() : 'FINAL'; }
  if (phase === 'pre') {
    if (/postponed|suspended|delayed/i.test(g.status || '')) return String(g.status).toUpperCase();
    if (g.startTimeTBD || /\bTBD\b/i.test(g.statusDetail || '')) return 'TBD';
    return String((typeof _formatGameTime === 'function' && _formatGameTime(g.startTime)) || 'Today').toUpperCase();
  }
  if (sport === 'mlb') {
    var half = { Top: 'TOP', Bottom: 'BOT', Middle: 'MID', End: 'END' }[g.inningState || g.inningHalf] || '';
    return half && g.inning ? half + ' ' + g.inning : String(g.status || 'Live').toUpperCase();
  }
  var d = String(g.statusDetail || g.status || 'Live');
  // "8:42 - 3rd" → "Q3 8:42"
  var m = d.match(/^(\d{1,2}:\d{2}(?:\.\d)?)\s*-\s*(\d)(?:st|nd|rd|th)\b/i);
  if (m && sport === 'cbb') return (Number(m[2]) <= 2 ? m[2] + 'H' : 'OT') + ' ' + m[1]; // v7.91.0: "8:42 - 2nd Half" → "2H 8:42"
  if (m && /^(nfl|cfb|nba|wnba)$/.test(sport)) return 'Q' + m[2] + ' ' + m[1];
  var ot = d.match(/^(\d{1,2}:\d{2}(?:\.\d)?)\s*-\s*(\d?OT)\b/i);
  if (ot) return ot[2].toUpperCase() + ' ' + ot[1];
  return d.toUpperCase();
}
function _mvBases(b, w, h) {
  b = b || {};
  var d = function (x, y, cx, cy, on) {
    return '<rect x="' + x + '" y="' + y + '" width="11" height="11" transform="rotate(45 ' + cx + ' ' + cy + ')" fill="' + (on ? '#E8C766' : 'none') + '" stroke="' + (on ? '#E8C766' : 'rgba(255,255,255,.5)') + '" stroke-width="1.4"/>';
  };
  var who = [b.first ? 'first' : '', b.second ? 'second' : '', b.third ? 'third' : ''].filter(Boolean);
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 46 34" role="img" aria-label="' + (who.length ? 'Runners on ' + who.join(' and ') : 'Bases empty') + '">' +
    d(17.5, 2.5, 23, 8, b.second) + d(30.5, 15.5, 36, 21, b.first) + d(4.5, 15.5, 10, 21, b.third) + '</svg>';
}
function _mvLead(as, hs, ca, ch) {
  var d = Number(as) - Number(hs);
  if (isNaN(d)) return '';
  return d === 0 ? 'TIED' : (d > 0 ? ca.abbr : ch.abbr) + ' BY ' + Math.abs(d);
}
// How far down the field the offense is, 0–100, and where the first-down
// marker sits — only when the spot and who has the ball both came through
function _mvField(sit) {
  if (!sit || !sit.poss || !sit.spot) return null;
  var spot = String(sit.spot).trim(), pct = null;
  if (spot === '50') pct = 50;
  else {
    var m = spot.match(/^([A-Z]{1,4})\s+(\d{1,2})$/);
    if (!m) return null;
    pct = m[1] === sit.poss ? Number(m[2]) : 100 - Number(m[2]);
  }
  var tg = String(sit.dd || '').match(/&\s*(\d{1,2})\b/);
  return { pct: Math.max(0, Math.min(100, pct)), mark: tg ? Math.max(0, Math.min(100, pct + Number(tg[1]))) : (/goal/i.test(sit.dd || '') ? 100 : null) };
}
function _mvSitHtml(e, ca, ch, flag) {
  var sport = e.sport, g = e.g, ph = e.phase;
  if (!g) return '<span class="mv-sit tx"><small>LOADING</small></span>';
  var key = _mvKey(sport, e.gamePk), lead = g.awayScore != null && g.homeScore != null ? _mvLead(g.awayScore, g.homeScore, ca, ch) : '';
  if (ph === 'pre') { var cd = _mvCd(g); return cd && cd !== 'STARTING' ? '<span class="mv-sit tx"><small>' + _mvVerb(sport) + '</small><b>' + cd + '</b></span>' : '<span class="mv-sit tx"><b>' + _mvEsc(_mvStatus(sport, g, ph)) + '</b><small>' + (cd ? 'ABOUT TO START' : 'NOT STARTED') + '</small></span>'; }
  if (ph === 'post') return '<span class="mv-sit tx"><b>FINAL</b>' + (lead ? '<small>' + _mvEsc(lead) + '</small>' : '') + '</span>';
  // baseball: a hit's takeover beats the run flag (it's the same moment)
  if (sport === 'mlb') { var pa = _mvPa(key); if (pa) return _mvPaTakeoverHtml(e, pa.last, ca, ch); }
  if (flag) return '<span class="mv-sit gold"><b>' + _mvEsc(_mvFlagWord(sport, flag)) + '</b><small>' + _mvEsc((flag.side === 'away' ? ca : ch).abbr) + ' · JUST NOW</small></span>';
  if (sport === 'mlb') return _mvBaseballHtml(e, ca, ch, lead);
  if (sport === 'nfl' || sport === 'cfb') return _mvFootballHtml(e, ca, ch, lead);
  if (sport === 'nba' || sport === 'wnba' || sport === 'cbb') return _mvHoopsHtml(e, ca, ch, lead);
  if (sport === 'nhl') return _mvHockeyHtml(e, ca, ch, lead);
  if (sport === 'mls' || sport === 'nwsl') return _mvSoccerHtml(e, ca, ch, lead);
  var sit = g.sit;
  return '<span class="mv-sit tx"><b>' + _mvEsc(lead || 'LIVE') + '</b>' + (sit && sit.poss ? '<small>' + _mvEsc(sit.poss) + ' BALL</small>' : '') + '</span>';
}
function _mvPips(cls, n, of) { var o = '<span class="' + cls + '">'; for (var i = 0; i < of; i++) o += '<i' + (i < n ? ' class="on"' : '') + '></i>'; return o + '</span>'; }
// the little zone: the at-bat's pitches on a 52×68 plot, the last one ringed
function _mvZoneSvg(ab) {
  var top = ab.zoneTop || 3.5, bot = ab.zoneBottom || 1.5, zh = top - bot || 2;
  // plate x: −0.83…0.83 ft is the zone → 12…40; pz: bot…top → 54…14
  var X = function (px) { return 26 + (px / 0.83) * 14; }, Y = function (pz) { return 54 - ((pz - bot) / zh) * 40; };
  var cls = function (call) {
    var c = String(call || '').toLowerCase();
    if (/in play/.test(c)) return 'ip'; if (/foul/.test(c)) return 'fl'; if (/swinging|tip/.test(c)) return 'sw'; if (/called/.test(c)) return 'ck'; if (/ball/.test(c)) return 'bl'; return 'ck';
  };
  var dots = (ab.pitches || []).map(function (p, i, arr) {
    var x = Math.max(3, Math.min(49, X(p.px))), y = Math.max(3, Math.min(65, Y(p.pz))), last = i === arr.length - 1;
    return '<circle class="' + cls(p.call) + (last ? ' last' : '') + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (last ? 4.2 : 3.2) + '"/>';
  }).join('');
  return '<svg class="mvz" viewBox="0 0 52 68" role="img" aria-label="' + (ab.pitches || []).length + ' pitches this at-bat"><rect x="12" y="14" width="28" height="40" rx="2"/><path d="M12 27.3h28M12 40.6h28M21.3 14v40M30.6 14v40"/>' + dots + '</svg>';
}
function _mvPitchWord(p) {
  var t = String((p && p.type) || '').toLowerCase();
  return { 'four-seam fastball': '4-seam', 'two-seam fastball': '2-seam', 'knuckle curve': 'knuckle curve' }[t] || t;
}
function _mvCallWord(call) {
  var c = String(call || '').toLowerCase();
  if (/in play/.test(c)) return 'in play'; if (/foul tip/.test(c)) return 'foul tip'; if (/foul/.test(c)) return 'foul'; if (/swinging/.test(c)) return 'swinging'; if (/called/.test(c)) return 'called'; if (/ball/.test(c)) return 'ball'; return '';
}
function _mvBaseballHtml(e, ca, ch, lead) {
  var g = e.g, gl = _mvGlance(_mvKey('mlb', e.gamePk));
  if (g.inningState === 'Middle' || g.inningState === 'End') return '<span class="mv-sit tx"><b class="sm">BETWEEN INNINGS</b>' + (lead ? '<small>' + _mvEsc(lead) + '</small>' : '') + '</span>';
  var balls = gl && gl.balls != null ? gl.balls : g.balls, strikes = gl && gl.strikes != null ? gl.strikes : g.strikes, outs = gl && gl.outs != null ? gl.outs : g.outs;
  var bases = (gl && gl.bases) || g.bases, ab = gl && gl.ab;
  if (balls == null && strikes == null && !bases && !ab) return '<span class="mv-sit tx"><b>' + _mvEsc(lead || 'LIVE') + '</b></span>';
  var who = ab ? [ab.batter ? _mvLast(ab.batter) : '', ab.pitcher ? _mvLast(ab.pitcher) : ''] : [g.batter ? _mvLast(g.batter) : '', g.pitcher ? _mvLast(g.pitcher) : ''];
  var lp = ab && ab.pitches && ab.pitches.length ? ab.pitches[ab.pitches.length - 1] : null;
  var pitchLine = lp && lp.mph != null ? '<span class="mvp"><b>' + _mvEsc(lp.mph.toFixed(0)) + '<small>MPH</small></b><span>' + _mvEsc([_mvPitchWord(lp), _mvCallWord(lp.call)].filter(Boolean).join(' · ')) + '</span></span>' : '';
  return '<span class="mv-sit pn bb2">' + (ab ? _mvZoneSvg(ab) : _mvBases(bases, 52, 40)) +
    '<span class="col">' +
      '<span class="mvc">' + (balls != null ? '<em>B</em>' + _mvPips('b', Number(balls), 3) : '') + (strikes != null ? '<em>S</em>' + _mvPips('s', Number(strikes), 2) : '') + '</span>' +
      '<span class="mvc">' + (outs != null ? '<em>OUT</em>' + _mvPips('o', Number(outs), 2) : '') + (ab && bases ? '<span class="mvbs">' + _mvBases(bases, 28, 21) + '</span>' : '') + '</span>' +
      (who[0] || who[1] ? '<span class="mvw">' + _mvEsc(who[0]) + (who[0] && who[1] ? ' <small>vs</small> ' : '') + _mvEsc(who[1]) + '</span>' : '') +
      pitchLine +
    '</span></span>';
}
// the takeover: team colors, the result, who, the Statcast line and a
// spray chart when the ball's landing spot is known
function _mvPaTakeoverHtml(e, lp, ca, ch) {
  var kind = _mvPaKind(lp), bat = lp.half === 'top' ? ca : ch;
  var bg = bat.bg || '#3D3580', t2 = (bat.accent && typeof _gxLum === 'function' && Math.abs(_gxLum(bat.accent) - _gxLum(bg)) > .25) ? bat.accent : '#FFFFFF';
  var title = typeof _paTitle === 'function' ? _paTitle(lp) : String(lp.event || '').toUpperCase();
  var who = _mvLast(lp.batter);
  var land = (typeof _paLanding === 'function' && lp.hit) ? (function () { try { return _paLanding(lp); } catch (x) { return null; } })() : null;
  if (kind === 'hr') { var rbi = lp.rbi || 1; who += ' · ' + (rbi >= 4 ? 'Grand slam' : rbi === 1 ? 'Solo shot' : rbi + '-run shot'); }
  else who += (lp.rbi ? ' · ' + lp.rbi + ' RBI' : '') + (land && typeof _paDir === 'function' ? ' · to ' + _paDir(land.ang) : '');
  var h = lp.hit || {}, stx = [h.speed != null ? Math.round(h.speed) + '<small>MPH</small>' : null, h.angle != null ? h.angle + '<small>°</small>' : null, kind === 'hr' && h.distance != null ? h.distance + '<small>FT</small>' : null].filter(Boolean);
  var spray = land ? '<svg class="mvsp" viewBox="30 0 440 386" aria-hidden="true"><path d="M 250 366 L 58 174 Q 250 20 442 174 Z" fill="rgba(0,0,0,.18)" stroke="rgba(255,255,255,.55)" stroke-width="6" stroke-linejoin="round"/><path d="M 250 366 L 330 286 L 250 206 L 170 286 Z" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.6)" stroke-width="4"/><line x1="250" y1="366" x2="' + land.x.toFixed(1) + '" y2="' + land.y.toFixed(1) + '" stroke="#fff" stroke-width="6" stroke-dasharray="12 12" opacity=".75"/><circle cx="' + land.x.toFixed(1) + '" cy="' + land.y.toFixed(1) + '" r="18" fill="#fff"/></svg>' : '';
  var dark = typeof _fbxDark === 'function' ? _fbxDark(bg, .5) : '#1A1640';
  return '<span class="mv-sit pn mvto' + (spray ? ' sp' : '') + '" style="--t1:' + bg + ';--t2:' + t2 + ';--tdark:' + dark + '"><span class="bgd"></span><span class="st"></span>' +
    '<span class="ct"><span class="sm">' + _mvEsc(title) + '</span><span class="big">' + _mvEsc(String(bat.abbr || '')) + '</span><span class="who">' + _mvEsc(who) + '</span>' +
    (stx.length ? '<span class="stx">' + stx.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</span>' : '') + '</span>' + spray + '<span class="ln"></span></span>';
}
function _mvFootballHtml(e, ca, ch, lead) {
  var g = e.g, sit = g.sit;
  if (!sit || !sit.dd) return '<span class="mv-sit tx"><b>' + _mvEsc(lead || 'LIVE') + '</b>' + (sit && sit.poss ? '<small>' + _mvEsc(sit.poss) + ' BALL</small>' : '') + '</span>';
  var f = _mvField(sit), pc = sit.poss ? (sit.poss === ca.abbr ? ca : sit.poss === ch.abbr ? ch : null) : null;
  var where = [sit.poss, sit.spot].filter(Boolean).join(' · ');
  var to = e.sport === 'nfl' && sit.toA != null && sit.toH != null ? _mvEsc(ca.abbr) + ' ' + sit.toA + ' · ' + _mvEsc(ch.abbr) + ' ' + sit.toH + ' TO' : '';
  var foot = [sit.rz ? '<u class="rz">RED ZONE</u>' : '', to].filter(Boolean).join(' <s></s> ');
  // the strip: the offense drives left → right; its own end zone on the left
  var strip = f ? '<span class="fld" role="img" aria-label="Ball on the ' + _mvEsc(sit.spot) + '"><i class="ez l" style="background:' + ((pc && pc.accent) || '#A89FE8') + '"></i><i class="ez r" style="background:' + (((pc === ca ? ch : ca).accent) || '#A89FE8') + '"></i><i class="mid"></i>' +
    (f.mark != null ? '<u style="left:' + (9 + f.mark * .82).toFixed(1) + '%"></u>' : '') + '<b style="left:' + (9 + f.pct * .82).toFixed(1) + '%;background:' + ((pc && pc.accent) || '#E8C766') + '"></b></span>' : '';
  return '<span class="mv-sit pn fb2"><span class="dd"><b>' + _mvEsc(String(sit.dd).toUpperCase()) + '</b>' + (where ? '<small>' + _mvEsc(where) + '</small>' : '') + '</span>' + strip + (foot ? '<span class="ft">' + foot + '</span>' : '') + '</span>';
}
// the shot clock right now, from the glance's last implied reset and the
// schedule row's clock (the same math the court uses)
function _mvShotClock(gl, g, sport) {
  var sc = gl && gl.sc;
  if (!sc || sc.at == null) return null;
  var m = String(g.statusDetail || '').match(/^(\d{1,2}:\d{2}(?:\.\d)?|\d{1,2}(?:\.\d)?)\s*-\s*(\d)/i);
  if (!m) return null;
  var secs = /:/.test(m[1]) ? Number(m[1].split(':')[0]) * 60 + Number(m[1].split(':')[1]) : Number(m[1]);
  var R = typeof _bkR === 'function' ? _bkR(gl, sport) : { shot: 24, reg: 4, ot: 300, per: 720 };
  var per = Number(m[2]), reset = sc.reset || R.shot, at = sc.at;
  if (sc.period !== per) { reset = R.shot; at = per > R.reg ? R.ot : (gl.periodSecs || R.per); }
  var v = reset - (at - secs);
  if (v > reset) v = reset; if (v > secs) v = secs; if (v < 0) v = 0;
  return { v: v, reset: reset };
}
function _mvHoopsHtml(e, ca, ch, lead) {
  var g = e.g, gl = _mvGlance(_mvKey(e.sport, e.gamePk));
  if (!gl) return '<span class="mv-sit tx"><b>' + _mvEsc(lead || 'LIVE') + '</b>' + (g.sit && g.sit.poss ? '<small>' + _mvEsc(g.sit.poss) + ' BALL</small>' : '') + '</span>';
  var pt = gl.poss === 'a' ? ca : gl.poss === 'h' ? ch : null, sc = _mvShotClock(gl, g, e.sport);
  var dial = '';
  if (sc) {
    var r = 21, C = 2 * Math.PI * r, frac = sc.reset ? sc.v / sc.reset : 0, hot = sc.v < 5;
    dial = '<span class="dial' + (hot ? ' hot' : '') + '"><svg viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="' + r + '"/><circle class="arc" cx="25" cy="25" r="' + r + '" style="stroke:' + ((pt && pt.accent) || '#A89FE8') + ';stroke-dasharray:' + C.toFixed(1) + ';stroke-dashoffset:' + (C * (1 - frac)).toFixed(1) + '"/></svg><b>' + (hot ? sc.v.toFixed(1) : Math.ceil(sc.v)) + '<small>SHOT</small></b></span>';
  }
  var run = gl.run && gl.run.pts >= 8 ? (gl.run.side === 'a' ? ca : ch).abbr + ' ' + gl.run.pts + '–' + (gl.run.opp || 0) + ' run' : '';
  // v7.104.0: short rows that fit the tile — the bands above carry the score,
  // and "a · h" follows the bands' order (away, then home)
  if (run) run = (gl.run.side === 'a' ? ca : ch).abbr + ' ' + gl.run.pts + '–' + (gl.run.opp || 0);
  var rows = [];
  rows.push('<span><em>Ball</em><b>' + _mvEsc(pt ? pt.abbr : '—') + '</b></span>');
  if (run) rows.push('<span><em>Run</em><b class="run">' + _mvEsc(run) + '</b></span>');
  else if (gl.fouls) rows.push('<span><em>Fouls</em><b>' + gl.fouls.a + ' · ' + gl.fouls.h + '</b></span>');
  if (gl.timeouts) rows.push('<span><em>TO used</em><b>' + gl.timeouts.a + ' · ' + gl.timeouts.h + '</b></span>');
  return '<span class="mv-sit pn hp2">' + dial + '<span class="kv">' + rows.slice(0, 3).join('') + '</span></span>';
}
function _mvHockeyHtml(e, ca, ch, lead) {
  var g = e.g, sit = g.sit;
  if (!sit) return '<span class="mv-sit tx"><b>' + _mvEsc(lead || 'LIVE') + '</b></span>';
  var pp = sit.pp ? '<span class="ppb"><i></i>' + _mvEsc((sit.pp.abbr || (sit.pp.side === 'a' ? ca.abbr : ch.abbr)) + (sit.pp.clock ? ' · ' + sit.pp.clock : '')) + '</span>' : (sit.en ? '<span class="ppb en">EMPTY NET · ' + _mvEsc(sit.en === 'a' ? ca.abbr : ch.abbr) + '</span>' : '');
  var sogA = sit.sogA, sogH = sit.sogH, tot = (sogA || 0) + (sogH || 0);
  var sog = sogA != null && sogH != null ? '<span class="sog"><em>SHOTS</em><span class="row"><span>' + sogA + '</span><span class="bar"><i style="width:' + (tot ? (sogA / tot * 100).toFixed(0) : 50) + '%;background:' + ca.accent + '"></i><i class="r" style="width:' + (tot ? (sogH / tot * 100).toFixed(0) : 50) + '%;background:' + ch.accent + '"></i></span><span>' + sogH + '</span></span></span>' : '';
  return '<span class="mv-sit pn hk2"><span class="dd"><b>' + _mvEsc(sit.pp ? 'POWER PLAY' : lead || 'TIED') + '</b>' + pp + '</span>' + sog + '</span>';
}
function _mvSoccerHtml(e, ca, ch, lead) {
  var g = e.g, d = String(g.statusDetail || g.status || ''), m = d.match(/^(\d{1,3})'(?:\s*\+\s*(\d+))?/) || d.match(/^(\d{1,3})\+(\d+)'/);
  var clock = m ? '<b>' + m[1] + '<small>′' + (m[2] ? ' +' + m[2] : '') + '</small></b>' : '<b class="sm">' + _mvEsc(/half/i.test(d) ? 'HALFTIME' : d.toUpperCase() || 'LIVE') + '</b>';
  var half = /half/i.test(d) && !m ? '' : (m && Number(m[1]) > 45 ? '2ND HALF' : m ? '1ST HALF' : '');
  var evs = (g.goals || []).slice(-2).reverse().map(function (x) {
    var t = x.k === 'yellow' ? '<i class="cd y"></i>' : x.k === 'red' ? '<i class="cd r"></i>' : '<i class="gl">⚽</i>';
    return '<span class="ev">' + t + '<span>' + _mvEsc([x.who, x.s === 'a' ? ca.abbr : x.s === 'h' ? ch.abbr : '', x.t, x.k === 'pk' ? 'PK' : x.k === 'og' ? 'OG' : ''].filter(Boolean).join(' · ')) + '</span></span>';
  });
  return '<span class="mv-sit pn sc2"><span class="dd">' + clock + '<small>' + _mvEsc(half || lead) + '</small></span>' + (evs.length ? '<span class="evs">' + evs.join('') + '</span>' : (lead ? '<small class="ld">' + _mvEsc(lead) + '</small>' : '')) + '</span>';
}
// The one-line version, for the small tiles on Home
function _mvSitLine(e, ca, ch, flag) {
  var sport = e.sport, g = e.g, ph = e.phase;
  if (!g) return '';
  if (flag) return _mvFlagText(sport, flag, (flag.side === 'away' ? ca : ch).abbr) + ' · JUST NOW';
  if (ph === 'pre') { var cdl = _mvCd(g); return cdl === 'STARTING' ? 'ABOUT TO START' : cdl ? _mvVerb(sport) + ' ' + cdl : 'NOT STARTED'; }
  var lead = g.awayScore != null && g.homeScore != null ? _mvLead(g.awayScore, g.homeScore, ca, ch) : '';
  if (ph === 'post') return lead || 'FINAL';
  if (sport === 'mlb') {
    if (g.inningState === 'Middle' || g.inningState === 'End') return 'BETWEEN INNINGS';
    // the runners are drawn beside this (a small diamond), not spelled out
    var bits = [];
    if (g.balls != null && g.strikes != null) bits.push(g.balls + '-' + g.strikes);
    if (g.outs != null) bits.push(g.outs + (Number(g.outs) === 1 ? ' OUT' : ' OUTS'));
    return bits.join(' · ') || lead;
  }
  var sit = g.sit;
  if ((sport === 'nfl' || sport === 'cfb') && sit && sit.dd) return [String(sit.dd).toUpperCase(), sit.spot].filter(Boolean).join(' · ');
  return lead || 'LIVE';
}
function _mvNoteText(e) {
  var g = e.g;
  if (!g) return '';
  if (e.phase === 'live') {
    if (e.sport === 'mlb' && (g.batter || g.pitcher) && g.inningState !== 'Middle' && g.inningState !== 'End') {
      return [g.batter ? _mvLast(g.batter) + ' at bat' : '', g.pitcher ? _mvLast(g.pitcher) + ' pitching' : ''].filter(Boolean).join(' · ');
    }
    if (g.sit && g.sit.last) return g.sit.last;
    var gl = _mvGlance(_mvKey(e.sport, e.gamePk)); // v7.59.0: basketball's last play
    if (gl && gl.last && gl.last.text) return gl.last.text;
  }
  return g.venue || '';
}
function _mvFriendsHtml(gamePk) {
  var fw = _mvFriends(gamePk), n = fw.names.length;
  if (!n) return '<span class="mv-fr">' + (fw.mine ? 'You’re watching' : 'No friends in yet') + '</span>';
  var ini = function (name) { return String(name || '?').trim().charAt(0).toUpperCase(); }; // one letter: these are 18px
  var avs = fw.names.slice(0, 2).map(function (nm) { return '<i>' + _mvEsc(ini(nm)) + '</i>'; }).join('');
  return '<span class="mv-fr on"><span class="avs">' + avs + '</span>' + _mvEsc(n === 1 ? String(fw.names[0]).split(/\s+/)[0] + ' is here' : n + ' friends here') + '</span>';
}
function _mvTeams(e, cls) {
  var g = e.g || {}, ph = e.phase;
  var ca = _mvLook(e.sport, e.away, g.awayAbbr, g.awayColor, g.awayAlt), ch = _mvLook(e.sport, e.home, g.homeAbbr, g.homeColor, g.homeAlt);
  var as = g.awayScore, hs = g.homeScore, scored = !!ph && ph !== 'pre' && as != null && hs != null;
  var row = function (c, sc, lo) {
    return '<span class="' + cls + '-row' + (lo ? ' lo' : '') + '"><i style="background:' + c.accent + '"></i><span class="ab">' + _mvEsc(c.abbr) + '</span><span class="sc">' + (scored ? _mvEsc(sc) : '') + '</span></span>';
  };
  return { ca: ca, ch: ch, html: row(ca, as, scored && Number(as) < Number(hs)) + row(ch, hs, scored && Number(hs) < Number(as)) };
}
// v7.104.0: a team's band color — its main color, unless that's too dark to
// read as a color on the glass, then its second one
function _mvBand(c) {
  var lum = typeof _gxLum === 'function' ? _gxLum : null;
  if (!lum) return c.bg || '#3D3580';
  return lum(c.bg) < 0.035 && c.accent && lum(c.accent) > lum(c.bg) ? c.accent : (c.bg || '#3D3580');
}
// v7.104.0 (mock BE1): the two teams as frosted bands in their colors across
// the top of the tile, the trailing team stepped back
function _mvBandsHtml(e) {
  var g = e.g || {}, ph = e.phase;
  var ca = _mvLook(e.sport, e.away, g.awayAbbr, g.awayColor, g.awayAlt), ch = _mvLook(e.sport, e.home, g.homeAbbr, g.homeColor, g.homeAlt);
  var as = g.awayScore, hs = g.homeScore, scored = !!ph && ph !== 'pre' && as != null && hs != null;
  var band = function (c, sc, lo) {
    return '<span class="mvb' + (lo ? ' lo' : '') + '" style="--tc:' + _mvBand(c) + '"><span class="ab">' + _mvEsc(c.abbr) + '</span><span class="sc">' + (scored ? _mvEsc(sc) : '') + '</span></span>';
  };
  return { ca: ca, ch: ch, html: band(ca, as, scored && Number(as) < Number(hs)) + band(ch, hs, scored && Number(hs) < Number(as)) };
}
function _mvTileHtml(e, i) {
  var M = window._mv, key = _mvKey(e.sport, e.gamePk), t = _mvBandsHtml(e), flag = e.phase === 'live' ? _mvFlag(key) : null;
  var label = (e.away || 'Away') + ' at ' + (e.home || 'Home');
  return '<div class="mv-tile be' + (flag ? ' scored' : '') + '" data-i="' + i + '" data-k="' + _mvEsc(key) + '">' +
    '<button class="mv-open" onclick="multiOpenGame(' + i + ')" aria-label="' + _mvEsc(label) + '">' +
      '<span class="mv-bands">' + t.html + '</span>' +
      '<span class="mv-in">' +
      '<span class="mv-top"><span class="lg">' + _mvEsc(_mvLeague(e.sport)) + '</span><span class="st' + (e.phase === 'live' ? ' live' : '') + '">' + (e.phase === 'live' ? '<i></i>' : '') + _mvEsc(_mvStatus(e.sport, e.g, e.phase)) + '</span></span>' +
      _mvSitHtml(e, t.ca, t.ch, flag) +
      '<span class="mv-line">' + _mvEsc(_mvSitLine(e, t.ca, t.ch, flag)) + '</span>' +
      '<span class="mv-note">' + _mvEsc(_mvNoteText(e)) + '</span>' +
      _mvFriendsHtml(e.gamePk) +
      '</span>' +
    '</button>' +
    '<button class="mv-x" onclick="multiRemove(' + i + ')" aria-label="Take ' + _mvEsc(label) + ' off the board">' + MV_X + '</button>' +
  '</div>';
}

// v7.122.0 (mock B): a game on the marquee. The same tile underneath (bands,
// body, the way off the board), so every swipe works on it — the first one
// stands tall, the rest are rows under it.
function _mvEvening(g) { var t = g && Date.parse(g.startTime || ''); return t ? new Date(t).getHours() >= 17 : new Date().getHours() >= 16; }
function _mvMqTileHtml(e, i, hero) {
  var g = e.g || {}, t = _mvBandsHtml(e), pre = e.phase === 'pre', cd = pre ? _mvCd(g) : '';
  var label = (e.away || 'Away') + ' at ' + (e.home || 'Home');
  var when = _mvStatus(e.sport, e.g, e.phase), head = _mvHead(g), net = String(g.network || '');
  var big = pre ? (cd || when) : 'FINAL', small = pre && cd && cd !== 'STARTING' ? _mvVerb(e.sport) : pre && cd ? 'ANY MINUTE' : '';
  return '<div class="mv-tile be mq ' + (hero ? 'mq-hero' : 'mq-row') + '" data-i="' + i + '" data-k="' + _mvEsc(_mvKey(e.sport, e.gamePk)) + '">' +
    '<button class="mv-open" onclick="multiOpenGame(' + i + ')" aria-label="' + _mvEsc(label + ', ' + when) + '">' +
      '<span class="mv-bands">' + t.html + '</span>' +
      '<span class="mv-in">' +
        '<span class="mq-meta"><span class="lg">' + _mvEsc(_mvLeague(e.sport) + (pre && cd ? ' · ' + when : '')) + '</span>' +
          (head ? '<span class="mq-tag">' + _mvEsc(head) + '</span>' : net ? '<span class="mq-net">' + _mvEsc(net) + '</span>' : '') + '</span>' +
        '<span class="mq-main"><span class="mq-cd">' + (small ? '<small>' + small + '</small>' : '') + '<b>' + _mvEsc(big) + '</b></span>' +
          '<span class="mq-side">' + (head && net ? '<span>' + _mvEsc(net) + '</span>' : '') + (g.venue ? '<span>' + _mvEsc(g.venue) + '</span>' : '') + _mvFriendsHtml(e.gamePk) + '</span></span>' +
      '</span>' +
    '</button>' +
    '<button class="mv-x" onclick="multiRemove(' + i + ')" aria-label="Take ' + _mvEsc(label) + ' off the board">' + MV_X + '</button>' +
  '</div>';
}
function _mvMqHeadHtml(shown) {
  var first = shown.filter(function (e) { return e.phase === 'pre' && e.g && _mvCd(e.g); })
    .sort(function (a, b) { return (Date.parse(a.g.startTime || '') || 0) - (Date.parse(b.g.startTime || '') || 0); })[0];
  var day = '';
  try { day = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(/,/g, '').toUpperCase(); } catch (x) {}
  var cd = first ? _mvCd(first.g) : '';
  return '<div class="mq-hd"><span class="mq-hd-t"><small>' + _mvEsc(day) + '</small><b>' + (_mvEvening(shown[0] && shown[0].g) ? 'TONIGHT’S' : 'TODAY’S') + ' MARQUEE</b></span>' +
    (cd ? '<span class="mq-first">' + (cd === 'STARTING' ? 'STARTING NOW' : 'FIRST UP ' + cd) + '</span>' : '') + '</div>';
}

// ── the screen ──
function _mvRender() {
  var body = _mv$('mv-body');
  if (!body) return;
  if (window._mv.drag || window._mv.hold) { window._mv.renderPending = true; return; } // never under a finger, or mid-flight
  _mvSwipeInit(body);
  var M = window._mv, board = _mvBoard(), also = _mvAlso(board), loaded = _mvHasData();
  // v7.104.1: games you just took off the board lead the rail, newest first
  if (M.benched && M.benched.length) {
    var bo = function (x) { var n = M.benched.indexOf(_mvKey(x.sport, x.g.gamePk)); return n < 0 ? 99 : n; };
    also = also.map(function (x, n) { return { x: x, n: n }; }).sort(function (a, b) { return (bo(a.x) - bo(b.x)) || (a.n - b.n); }).map(function (o) { return o.x; });
  }
  var liveN = board.filter(function (e) { return e.phase === 'live'; }).length;
  // v7.122.0: nothing on the board has started and something is still to come — the marquee
  var mq = board.length > 0 && !liveN && board.some(function (e) { return e.phase === 'pre'; });
  if (mq) board = board.filter(function (e) { return e.phase === 'pre'; }).concat(board.filter(function (e) { return e.phase !== 'pre'; }));
  var next = M.alsoKind === 'next';
  M.shown = board; M.also = also; M.mq = mq;
  var lv = _mv$('mv-live');
  if (lv) { lv.style.display = liveN ? '' : 'none'; lv.innerHTML = '<i></i>' + liveN + ' LIVE'; }
  if (!board.length) M.edit = false;
  var eb = _mv$('mv-edit');
  if (eb) { eb.style.display = board.length ? '' : 'none'; eb.textContent = M.edit ? 'Done' : 'Edit'; eb.setAttribute('aria-pressed', M.edit ? 'true' : 'false'); }
  body.classList.toggle('mv-editing', !!M.edit);
  var h = '';
  if (mq) {
    h += _mvMqHeadHtml(board) +
      '<div class="mv-grid mvq n' + board.length + '">' + board.map(function (e, i) { return _mvMqTileHtml(e, i, i === 0); }).join('') + '</div>';
  }
  else if (board.length) {
    h += '<div class="mv-grid r' + Math.ceil(board.length / 2) + '">' + board.map(_mvTileHtml).join('') + '</div>';
    if (!M.edit && !_mvSwiped()) h += '<div class="mv-tip">Swipe a game away to move it off the board</div>';
  }
  else if (!loaded) h += '<div class="mv-empty"><b>Loading today’s games…</b></div>';
  else if (!also.length) h += '<div class="mv-empty"><b>Nothing’s live right now</b><span>When games are on, up to six of them show here side by side.</span><button class="mv-cta" onclick="multiTodaysGames()">Today’s games</button></div>';
  else h += '<div class="mv-empty"><b>Your board’s empty</b><span>' + (next ? 'Add a game from the list below.' : 'Add a live game from the list below.') + '</span></div>';
  if (also.length) {
    // v7.104.0: a rail of cards — swipe one up onto the board (or tap +)
    var full = board.length >= MV_MAX;
    h += '<div class="mv-sec"><div class="mv-lab">' + (next ? (_mvEvening(also[0].g) ? 'LATER TONIGHT' : 'LATER TODAY') : 'ALSO LIVE') + '<small>' + (full ? 'The board holds six. Swipe one off to make room.' : 'Swipe a game up onto the board') + '</small></div>' +
      '<div class="mv-rail scroll-bare' + (full ? ' full' : '') + '">' +
      also.map(function (x, i) {
        var g = x.g, ca = _mvLook(x.sport, g.away, g.awayAbbr, g.awayColor, g.awayAlt), ch = _mvLook(x.sport, g.home, g.homeAbbr, g.homeColor, g.homeAlt);
        var sc = g.awayScore != null && g.homeScore != null, lo = function (a, b) { return sc && Number(a) < Number(b) ? ' lo' : ''; };
        var row = function (c, s, l) { return '<span class="mvb' + l + '" style="--tc:' + _mvBand(c) + '"><span class="ab">' + _mvEsc(c.abbr) + '</span><span class="sc">' + (sc ? _mvEsc(s) : '') + '</span></span>'; };
        return '<div class="mv-ac" data-i="' + i + '" data-k="' + _mvEsc(_mvKey(x.sport, g.gamePk)) + '"><span class="mv-bands">' + row(ca, g.awayScore, lo(g.awayScore, g.homeScore)) + row(ch, g.homeScore, lo(g.homeScore, g.awayScore)) + '</span>' +
          '<span class="mv-ac-ft"><span class="lg">' + _mvEsc(_mvLeague(x.sport)) + '</span><span class="st' + (next ? ' pre' : '') + '">' + _mvEsc(_mvStatus(x.sport, g, next ? 'pre' : 'live')) + '</span>' +
          (full ? '' : '<button class="mv-ac-add" onclick="multiAdd(' + i + ')" aria-label="Add ' + _mvEsc((g.away || '') + ' at ' + (g.home || '')) + ' to the board"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="8" y1="2.5" x2="8" y2="13.5"/><line x1="2.5" y1="8" x2="13.5" y2="8"/></svg></button>') +
          '</span></div>';
      }).join('') + '</div></div>';
  }
  var rail = body.querySelector('.mv-rail'), railX = rail ? rail.scrollLeft : 0;
  body.innerHTML = h;
  if (railX) { var r2 = body.querySelector('.mv-rail'); if (r2) r2.scrollLeft = railX; }
}
function _mvRenderAll() {
  try { if (_mvActive()) _mvRender(); } catch (e) { console.error('[multi view] render', e); }
  try { multiHomeRender(); } catch (e2) { console.error('[multi view] home', e2); }
  try { _mvPickPill(); _mvDropText(); } catch (e3) {}
}
// Runs every time the screen comes up (opened, or come back to from a game)
function _mvShown() {
  var M = window._mv, body = _mv$('mv-body');
  if (body && typeof _ptrAttach === 'function') _ptrAttach(body, function () { return _mvLoad(true); });
  if (typeof startWatchingList === 'function' && !window._watchingStarted) { try { startWatchingList(); } catch (e) {} }
  _mvRender();
  _mvLoad(M.at > 0);
  _mvGlanceLoad();
  if (!M.timer) M.timer = setInterval(function () { if (!document.hidden && _mvActive()) _mvLoad(true); }, MV_TICK_MS);
  // v7.59.0: a hit's takeover ends on its own clock, not the next poll
  if (!M.paTimer) M.paTimer = setInterval(function () { var P = window._mv; if (!_mvActive() || document.hidden) return; var due = Object.keys(P.pa).some(function (k) { return P.pa[k] && Date.now() - P.pa[k].at >= MV_PA_MS && Date.now() - P.pa[k].at < MV_PA_MS + 5000; }); if (due) _mvRender(); }, 2000);
}

// ── opening and closing ──
function multiOpen() {
  var st = _mvState();
  st.on = true;
  if (!st.ids.length) st.auto = true; // an emptied board goes back to "whatever's live"
  _mvSave();
  window._mv.edit = false;
  nav('multi');
}
// From a game's pull-down scoreboard: that game goes on the board first
function multiOpenFromGame() {
  var g = window._activeBrowseGame;
  if (typeof gshCloseDrop === 'function') gshCloseDrop();
  if (g && g.gamePk != null) {
    var st = _mvState(), key = _mvKey(g.sport || 'mlb', g.gamePk);
    var rest = st.ids.filter(function (p) { return _mvKey(p.sport, p.gamePk) !== key; });
    st.ids = [{ sport: g.sport || 'mlb', gamePk: g.gamePk, away: g.away || null, home: g.home || null }].concat(rest).slice(0, MV_MAX);
    st.day = _mvToday();
    _mvSave();
  }
  multiOpen();
}
function multiBack() {
  _mvToastHide();
  var st = _mvState();
  st.on = false; _mvSave();
  window._mv.edit = false;
  navBack('feed');
}
function multiOpenGame(i) {
  var M = window._mv, e = M.shown[i];
  if (!e || M.edit || typeof openGameScreen !== 'function') return;
  openGameScreen(e.gamePk, e.away, e.home, e.sport, _mvToday());
}
function multiTodaysGames() { if (typeof glassLeagues === 'function') glassLeagues(); else nav('games-picker'); }

// ── editing the board ──
function multiToggleEdit() {
  var M = window._mv, st = _mvState();
  M.edit = !M.edit;
  // finishing with nothing on it hands the board back to "whatever's live"
  if (!M.edit && !st.ids.length) { st.auto = true; _mvSave(); }
  _mvRender();
}

// ── v7.104.1: moving a game between the board and Also live ──────────────
// Taking a game off the board and putting one on are the same move run in
// opposite directions. A copy of the tile or card (the "flyer") rides under
// the finger, above everything; on release it springs to the game's new
// home, its team bands and scores growing or shrinking to fit on the way,
// while everything else on the screen glides to make room.
var MV_FLY_MS = 560, MV_TOSS_AT = 110, MV_LIFT_AT = 90, MV_PROMO_AT = 56;
var MV_PILL = '<span class="mv-bp" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M6 13l6 6 6-6"/></svg>BENCHED</span>';
function _mvCalm() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
function _mvElFor(sel, key) {
  var body = _mv$('mv-body'), els = body ? body.querySelectorAll(sel) : [];
  for (var i = 0; i < els.length; i++) if (els[i].getAttribute('data-k') === key) return els[i];
  return null;
}
// where every tile and card is right now, by game
function _mvRects() {
  var out = {}, body = _mv$('mv-body');
  if (!body) return out;
  [].forEach.call(body.querySelectorAll('.mv-tile[data-k],.mv-ac[data-k]'), function (el) { out[el.getAttribute('data-k')] = el.getBoundingClientRect(); });
  return out;
}
// after a redraw: everything that moved glides from where it was
function _mvGlide(before, skip) {
  var body = _mv$('mv-body');
  if (!body || _mvCalm()) return;
  var moved = [];
  [].forEach.call(body.querySelectorAll('.mv-tile[data-k],.mv-ac[data-k]'), function (el) {
    var k = el.getAttribute('data-k'), a = before[k];
    if (!a || k === skip) return;
    var b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    // one that changed size (the board went from two rows to three) fades in at its new size
    if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) { el.classList.remove('mv-resized'); void el.offsetWidth; el.classList.add('mv-resized'); }
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.style.transition = 'none';
    el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    moved.push(el);
  });
  if (!moved.length) return;
  void body.offsetWidth;
  moved.forEach(function (el) {
    el.classList.add('mv-glide');
    el.style.transition = ''; el.style.transform = '';
    setTimeout(function () { el.classList.remove('mv-glide'); }, 520);
  });
}
// a copy of a tile or a card, fixed right over the original
function _mvFlyer(src, kind) {
  var r = src.getBoundingClientRect(), f = src.cloneNode(true);
  f.removeAttribute('data-i'); f.removeAttribute('data-k');
  f.classList.remove('mv-new', 'mv-land', 'mv-glide', 'mv-drag', 'mv-snap', 'mv-fly');
  f.classList.add('mv-flyer', 'fl-' + kind);
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
  [].forEach.call(f.querySelectorAll('button'), function (b) { b.tabIndex = -1; });
  if (kind === 'tile') f.insertAdjacentHTML('beforeend', MV_PILL);
  _mvFlyerFit(f, src);
  document.body.appendChild(f);
  return f;
}
// the flyer's bands and scores take the size of `like`'s (a tile's change
// with how many games are on the board)
function _mvFlyerFit(f, like) {
  var b = like && like.querySelector('.mvb'), ab = b && b.querySelector('.ab'), sc = b && b.querySelector('.sc');
  if (!b || !ab || !sc) return;
  var cs = getComputedStyle(b);
  f.style.setProperty('--bh', cs.height); f.style.setProperty('--bp', cs.paddingLeft);
  f.style.setProperty('--af', getComputedStyle(ab).fontSize); f.style.setProperty('--sf', getComputedStyle(sc).fontSize);
}
// the flyer springs to `to` (a rect), turning into a tile or a card on the way
function _mvFly(f, to, kind, done, dst) {
  void f.offsetWidth;
  f.classList.remove('armed');
  f.classList.add('go');
  f.style.boxShadow = '';
  var inn = f.querySelector('.mv-in');
  if (inn) inn.style.opacity = '';
  var pill = f.querySelector('.mv-bp');
  if (pill) pill.style.opacity = '';
  if (!to) {
    // nowhere to land (a game that's no longer live): it sinks away
    f.style.transform = 'translateY(70px) scale(.6)'; f.style.opacity = '0';
    setTimeout(function () { f.remove(); if (done) done(); }, 320);
    return;
  }
  f.classList.remove('fl-tile', 'fl-card');
  f.classList.add('fl-' + kind, 'to-' + kind);
  if (dst) _mvFlyerFit(f, dst);
  f.style.left = to.left + 'px'; f.style.top = to.top + 'px'; f.style.width = to.width + 'px'; f.style.height = to.height + 'px';
  f.style.transform = 'none';
  setTimeout(function () { f.remove(); if (done) done(); }, MV_FLY_MS);
}
// the flyer goes back where it came from
function _mvFlyBack(f, src, done) {
  f.classList.remove('armed');
  f.classList.add('back');
  f.style.transform = 'none'; f.style.boxShadow = '';
  var inn = f.querySelector('.mv-in'), pill = f.querySelector('.mv-bp');
  if (inn) inn.style.opacity = '';
  if (pill) pill.style.opacity = '';
  setTimeout(function () { f.remove(); if (src) src.style.visibility = ''; if (done) done(); }, _mvCalm() ? 0 : 440);
}
// draws again once a flight is over, if anything came in meanwhile
function _mvRelease(after) {
  var M = window._mv;
  setTimeout(function () {
    M.hold = false;
    if (M.renderPending && !M.drag) { M.renderPending = false; _mvRender(); }
  }, after || 0);
}
// the game `key` now has a new element (a tile or a card): the flyer lands on it
function _mvSettle(key, sel, kind, f, before) {
  var M = window._mv, dst = _mvElFor(sel, key);
  if (kind === 'card') { var rail = dst && dst.parentNode; if (rail && rail.scrollLeft) rail.scrollLeft = 0; }
  if (!f) { _mvGlide(before, key); if (dst) dst.classList.add('mv-land'); return; }
  var to = dst ? dst.getBoundingClientRect() : null;
  _mvGlide(before, key);
  if (dst) dst.style.visibility = 'hidden';
  M.hold = true; M.fly = true;
  _mvFly(f, to, kind, function () {
    M.fly = false;
    if (dst) { dst.style.visibility = ''; dst.classList.add('mv-land'); }
    _mvRelease(900);
  }, dst);
}
// `f` (optional) is the flyer already under the finger
function multiRemove(i, f) {
  var M = window._mv, st = _mvState(), e = M.shown[i];
  var key = e ? _mvKey(e.sport, e.gamePk) : '', at = -1;
  st.ids.forEach(function (p, j) { if (_mvKey(p.sport, p.gamePk) === key) at = j; });
  if (!e || at < 0) { if (f && f.remove) f.remove(); return; }
  if (!(f && f.nodeType === 1)) {
    var src = _mvElFor('.mv-tile', key);
    f = src && !_mvCalm() ? _mvFlyer(src, 'tile') : null;
  }
  var before = _mvRects();
  // v7.104.0: a few seconds to take it back
  M.undo = { entry: st.ids[at], at: at, auto: st.auto };
  st.ids.splice(at, 1);
  st.auto = false; st.day = _mvToday();
  // the game just benched leads Also live, so it lands where the slot opened
  M.benched = [key].concat((M.benched || []).filter(function (k) { return k !== key; })).slice(0, 12);
  _mvSave();
  M.hold = false;
  _mvRender();
  _mvSettle(key, '.mv-ac', 'card', f, before);
  var g = e.g || {}, live = e.phase === 'live';
  _mvToast((_mvLook(e.sport, e.away, g.awayAbbr).abbr + ' – ' + _mvLook(e.sport, e.home, g.homeAbbr).abbr) + (live ? ' moved to Also live' : ' off the board'), 'Undo', multiUndo);
}
function multiUndo() {
  var M = window._mv, st = _mvState(), u = M.undo;
  M.undo = null; _mvToastHide();
  if (!u || st.ids.length >= MV_MAX || M.fly || M.drag) return;
  var key = _mvKey(u.entry.sport, u.entry.gamePk);
  if (st.ids.some(function (p) { return _mvKey(p.sport, p.gamePk) === key; })) return;
  var src = _mvElFor('.mv-ac', key), f = src && !_mvCalm() ? _mvFlyer(src, 'card') : null, before = _mvRects();
  st.ids.splice(Math.min(u.at, st.ids.length), 0, u.entry);
  st.auto = u.auto; st.day = _mvToday();
  M.benched = (M.benched || []).filter(function (k) { return k !== key; });
  _mvSave();
  M.hold = false;
  _mvRender();
  _mvSettle(key, '.mv-tile', 'tile', f, before);
}
function multiAdd(i, f) {
  var M = window._mv, st = _mvState(), x = M.also[i];
  if (!x || st.ids.length >= MV_MAX) { if (f && f.remove) f.remove(); return; }
  var key = _mvKey(x.sport, x.g.gamePk);
  if (!(f && f.nodeType === 1)) {
    var src = _mvElFor('.mv-ac', key);
    f = src && !_mvCalm() ? _mvFlyer(src, 'card') : null;
  }
  var before = _mvRects();
  st.ids.push(_mvEntry(x));
  st.auto = false; st.day = _mvToday();
  M.benched = (M.benched || []).filter(function (k) { return k !== key; });
  _mvToastHide();
  _mvSave();
  M.hold = false;
  _mvRender();
  _mvSettle(key, '.mv-tile', 'tile', f, before);
}

// v7.122.0: on the marquee, a row swiped up takes the top spot. From then on
// the board is yours (it stops filling itself), like any other change to it.
function multiPromote(i, f) {
  var M = window._mv, st = _mvState(), e = M.shown[i];
  var key = e ? _mvKey(e.sport, e.gamePk) : '', at = -1;
  st.ids.forEach(function (p, j) { if (_mvKey(p.sport, p.gamePk) === key) at = j; });
  if (!e || at < 0) { if (f && f.remove) f.remove(); return; }
  var before = _mvRects();
  st.ids.unshift(st.ids.splice(at, 1)[0]);
  st.ids.forEach(function (p) { delete p.soft; });
  st.auto = false; st.day = _mvToday();
  try { localStorage.setItem(MV_SWIPED_KEY, '1'); } catch (x) {}
  _mvToastHide();
  _mvSave();
  if (f && f.classList) { f.classList.remove('mq-row'); f.classList.add('mq-hero'); }
  M.hold = false;
  _mvRender();
  _mvSettle(key, '.mv-tile', 'tile', f, before);
}

// ── swiping (v7.104.2). The board fits the screen now, so nothing on it
// scrolls: put a finger on a tile and it comes up and goes wherever you take
// it — any direction; far enough, or a quick flick, and it moves down to
// Also live. An Also live card: swipe it up and it joins the board; sideways
// still scrolls the row. Touches are read as touch events (and claimed with
// preventDefault the moment a swipe is ours), a mouse as pointer events.
// A tap still opens a game. ──
var MV_SWIPED_KEY = 'innings_mv_swiped';
function _mvSwiped() { try { return localStorage.getItem(MV_SWIPED_KEY) === '1'; } catch (e) { return true; } }
function _mvGridRows(grid) {
  if (!grid) return;
  var n = grid.querySelectorAll('.mv-tile').length;
  grid.className = grid.className.replace(/\br\d\b/g, '').trim() + ' r' + Math.max(1, Math.ceil(n / 2));
}
function _mvSlotOff(body) {
  var any = body.querySelector('.mv-slot');
  if (any) {
    var before = _mvRects();
    [].forEach.call(body.querySelectorAll('.mv-slot'), function (s) { s.remove(); });
    _mvGridRows(body.querySelector('.mv-grid'));
    _mvGlide(before);
  }
  var lab = body.querySelector('.mv-lab small');
  if (lab && lab._was != null) { lab.textContent = lab._was; lab._was = null; }
}
function _mvLabel(body, text) {
  var lab = body.querySelector('.mv-lab small');
  if (lab) { if (lab._was == null) lab._was = lab.textContent; lab.textContent = text; }
}
// while a tile is far enough to go: a place opens at the front of Also live
function _mvRailSlot(body, on) {
  if (!on) { _mvSlotOff(body); return; }
  var rail = body.querySelector('.mv-rail');
  if (!rail || body.querySelector('.mv-ac.mv-slot')) return;
  rail.insertAdjacentHTML('afterbegin', '<div class="mv-ac mv-slot" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M6 13l6 6 6-6"/></svg><span>Drop here</span></div>');
  try { rail.scrollTo({ left: 0, behavior: 'smooth' }); } catch (e) { rail.scrollLeft = 0; }
  _mvLabel(body, 'Let go to move it here');
}
// while a card is far enough to go: its place opens on the board, and the
// tiles make room for it
function _mvGridSlot(body, on) {
  if (!on) { _mvSlotOff(body); return; }
  var grid = body.querySelector('.mv-grid');
  if (!grid || body.querySelector('.mv-tile.mv-slot')) return;
  var before = _mvRects();
  grid.insertAdjacentHTML('beforeend', '<div class="mv-tile mv-slot" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg><span>Drop to add</span></div>');
  _mvGridRows(grid);
  _mvGlide(before);
  _mvLabel(body, 'Let go to add it');
}
// one swipe, from the first touch to letting go
function _mvGesture(body, target, x, y) {
  var M = window._mv;
  if (M.edit || M.drag || M.fly || M.g) return null;
  if (target.closest('.mv-x,.mv-ac-add,.mv-slot')) return null;
  var tile = target.closest('.mv-tile'), card = tile ? null : target.closest('.mv-ac');
  var el = tile || card;
  if (!el || !body.contains(el)) return null;
  var r0 = el.getBoundingClientRect();
  // grab a tile near its top and it leans one way, near its bottom the other
  var lean = -2 * ((y - r0.top) / (r0.height || 1) - .5);
  if (Math.abs(lean) < .4) lean = lean < 0 ? -.4 : .4;
  var hero = body.querySelector('.mq-hero');
  var d = { el: el, tile: !!tile, row: !!(tile && tile.classList.contains('mq-row')), promo: false, i: Number(el.getAttribute('data-i')), x0: x, y0: y, on: false, dead: false, dx: 0, dy: 0, lx: x, ly: y, lt: Date.now(), vx: 0, vy: 0, f: null, armed: false, lean: lean };
  var full = _mvState().ids.length >= MV_MAX;
  var grid = body.querySelector('.mv-grid');
  var arm = function (on) {
    if (on === d.armed) return;
    d.armed = on;
    d.f.classList.toggle('armed', on);
    if (d.tile) _mvRailSlot(body, on); else _mvGridSlot(body, on);
  };
  var stop = function () { d.dead = true; if (M.g === d) M.g = null; M.drag = false; if (hero) hero.classList.remove('mq-target'); };
  var back = function () {
    if (grid) grid.classList.remove('mv-focus');
    _mvSlotOff(body);
    M.fly = true;
    _mvFlyBack(d.f, el, function () { M.fly = false; _mvRelease(0); });
  };
  // → true once the swipe is ours (the caller then keeps the page still)
  d.move = function (cx, cy) {
    if (d.dead) return false;
    d.dx = cx - d.x0; d.dy = cy - d.y0;
    var now = Date.now(), dt = Math.max(1, now - d.lt);
    d.vx = d.vx * .5 + ((cx - d.lx) / dt) * .5; d.vy = d.vy * .5 + ((cy - d.ly) / dt) * .5;
    d.lx = cx; d.ly = cy; d.lt = now;
    if (!d.on) {
      if (Math.max(Math.abs(d.dx), Math.abs(d.dy)) < 8) return false;
      // a card only comes up; anything else is the row scrolling sideways
      if (!d.tile && !(-d.dy > Math.abs(d.dx) * .9)) { stop(); return false; }
      d.on = true; M.drag = true;
      d.f = _mvFlyer(el, d.tile ? 'tile' : 'card');
      el.style.visibility = 'hidden';
      if (grid && d.tile) grid.classList.add('mv-focus');
    }
    var f = d.f, p;
    if (d.tile) {
      var dist = Math.sqrt(d.dx * d.dx + d.dy * d.dy);
      p = Math.min(1, dist / MV_TOSS_AT);
      f.style.transform = 'translate(' + d.dx + 'px,' + d.dy + 'px) rotate(' + (d.dx * .05 * d.lean).toFixed(2) + 'deg) scale(' + (1 - .12 * p).toFixed(3) + ')';
      var inn = f.querySelector('.mv-in'), pill = f.querySelector('.mv-bp');
      if (inn) inn.style.opacity = (1 - .85 * p).toFixed(2);
      // v7.122.0: a marquee row going up is headed for the top spot, not off the board
      var upw = d.row && d.dy < 0 && -d.dy > Math.abs(d.dx) * 1.2;
      d.promo = upw && -d.dy >= MV_PROMO_AT;
      if (hero) hero.classList.toggle('mq-target', d.promo);
      if (upw) { if (pill) pill.style.opacity = '0'; if (inn) inn.style.opacity = '1'; arm(false); }
      else { if (pill) pill.style.opacity = Math.max(0, (p - .25) / .75).toFixed(2); arm(dist >= MV_TOSS_AT); }
    } else {
      var k = full ? .3 : 1, tx = d.dx * k, ty = Math.min(0, d.dy) * k;
      p = Math.min(1, -ty / 120);
      f.style.transform = 'translate(' + tx + 'px,' + ty + 'px) rotate(' + (tx * .05).toFixed(2) + 'deg) scale(' + (1 + .14 * p).toFixed(3) + ')';
      arm(!full && -ty >= MV_LIFT_AT);
    }
    f.style.boxShadow = '0 ' + Math.round(10 + 26 * p) + 'px ' + Math.round(24 + 40 * p) + 'px rgba(0,0,0,.6),0 0 0 ' + (d.armed ? 2 : 0) + 'px rgba(201,184,255,.85)';
    return true;
  };
  d.up = function () {
    if (d.dead) return;
    var was = d.on, promo = d.promo;
    stop();
    if (!was) return;
    M.noClick = Date.now();
    if (Date.now() - d.lt > 90) { d.vx = 0; d.vy = 0; } // held still before letting go: no flick
    if (d.tile) {
      var dist = Math.sqrt(d.dx * d.dx + d.dy * d.dy), sp = Math.sqrt(d.vx * d.vx + d.vy * d.vy);
      if (d.row && d.dy < 0 && -d.dy > Math.abs(d.dx) * 1.2) {
        if (promo || (d.vy < -.6 && -d.dy > 24)) { multiPromote(d.i, d.f); return; }
        back(); return;
      }
      if (dist >= MV_TOSS_AT || (sp > .6 && dist > 24 && d.vx * d.dx + d.vy * d.dy > 0)) {
        try { localStorage.setItem(MV_SWIPED_KEY, '1'); } catch (x) {}
        multiRemove(d.i, d.f);
        return;
      }
    } else {
      if (!full && (d.armed || (-d.dy > 30 && d.vy < -.5))) { multiAdd(d.i, d.f); return; }
      if (full && -d.dy > 40) _mvToast('The board holds six. Swipe a game off it first.');
    }
    back();
  };
  d.cancel = function () {
    if (d.dead) return;
    var was = d.on;
    stop();
    if (was) back();
  };
  M.g = d;
  return d;
}
function _mvSwipeInit(body) {
  if (body._mvSw) return;
  body._mvSw = true;
  // the click that ends a drag never opens the game under it
  body.addEventListener('click', function (ev) {
    if (Date.now() - (window._mv.noClick || 0) < 450) { ev.stopPropagation(); ev.preventDefault(); }
  }, true);
  // ── fingers ──
  var tid = null;
  var touchOf = function (ev) { for (var i = 0; i < ev.changedTouches.length; i++) if (ev.changedTouches[i].identifier === tid) return ev.changedTouches[i]; return null; };
  body.addEventListener('touchstart', function (ev) {
    var M = window._mv;
    if (ev.touches.length !== 1) { if (M.g) { M.g.cancel(); tid = null; } return; }
    var t = ev.changedTouches[0], g = _mvGesture(body, ev.target, t.clientX, t.clientY);
    if (!g) return;
    tid = t.identifier;
    // a swipe that starts on a tile or a card is never a pull-to-refresh
    ev.stopPropagation();
  }, { capture: true, passive: true });
  window.addEventListener('touchmove', function (ev) {
    var g = window._mv.g;
    if (!g || tid == null) return;
    var t = touchOf(ev);
    if (!t) return;
    if (g.move(t.clientX, t.clientY) && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  var touchDone = function (ev) {
    var g = window._mv.g;
    if (!g || tid == null || !touchOf(ev)) return;
    tid = null;
    if (ev.type === 'touchcancel') g.cancel(); else g.up();
  };
  window.addEventListener('touchend', touchDone);
  window.addEventListener('touchcancel', touchDone);
  // ── a mouse ──
  var mouse = false;
  body.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
    mouse = !!_mvGesture(body, ev.target, ev.clientX, ev.clientY);
  });
  window.addEventListener('pointermove', function (ev) {
    var g = window._mv.g;
    if (!mouse || !g || ev.pointerType !== 'mouse') return;
    if (g.move(ev.clientX, ev.clientY)) ev.preventDefault();
  });
  window.addEventListener('pointerup', function (ev) {
    var g = window._mv.g;
    if (!mouse || ev.pointerType !== 'mouse') return;
    mouse = false;
    if (g) g.up();
  });
}
// a small glass note at the bottom of the board, with one action at most
function _mvToast(text, act, fn) {
  var scr = _mv$('screen-multi');
  if (!scr) return;
  var t = _mv$('mv-toast');
  if (!t) { t = document.createElement('div'); t.id = 'mv-toast'; t.className = 'mv-toast'; t.setAttribute('role', 'status'); scr.appendChild(t); }
  t.innerHTML = '<span>' + _mvEsc(text) + '</span>' + (act ? '<button type="button">' + _mvEsc(act) + '</button>' : '');
  if (act && fn) t.querySelector('button').onclick = fn;
  t.classList.add('on');
  clearTimeout(window._mv.toastT);
  window._mv.toastT = setTimeout(_mvToastHide, act ? 4500 : 2600);
}
function _mvToastHide() { var t = _mv$('mv-toast'); if (t) t.classList.remove('on'); }

// ── Games (the league picker): the first tile ──
function multiPickTileHtml() {
  return '<button class="mv-pick" onclick="multiOpen()">' +
    '<svg width="34" height="36" viewBox="0 0 34 36" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="3" y="4" width="12" height="12" rx="3.5"/><rect x="19" y="4" width="12" height="12" rx="3.5"/><rect x="3" y="20" width="12" height="12" rx="3.5"/><rect x="19" y="20" width="12" height="12" rx="3.5"/></svg>' +
    '<span class="nm">Multi view</span><span class="pill">Up to 6 at once</span>' +
    '<span class="gsp-lv" id="mv-pick-lv" style="display:none"></span></button>';
}
// v7.40.0: like the league tiles beside it — a green count, top right, while
// anything is live; and each league's own count is brought up to date too
function _mvPickPill() {
  var el = _mv$('mv-pick-lv');
  if (el) {
    var n = _mvLiveCount();
    el.style.display = n ? '' : 'none';
    el.innerHTML = n ? '<i></i>' + n + ' live' : '';
    if (n) el.setAttribute('aria-label', n + (n === 1 ? ' game live' : ' games live')); else el.removeAttribute('aria-label');
  }
  if (typeof gamesPickerLiveSync === 'function') gamesPickerLiveSync();
}
function multiPickSync() { _mvPickPill(); _mvLoad(false); }

// ── inside a game: the row in the pull-down scoreboard ──
function multiDropRowHtml() {
  return '<button class="gsbd-multi" onclick="multiOpenFromGame()"><span class="ic">' + MV_ICON + '</span>' +
    '<span class="tx"><b>Multi view</b><small id="gsbd-multi-sub">Watch this game next to up to five more</small></span>' + MV_CHEV + '</button>';
}
function _mvDropText() {
  var el = _mv$('gsbd-multi-sub');
  if (!el || !_mvHasData()) return;
  var g = window._activeBrowseGame, me = g ? _mvKey(g.sport || 'mlb', g.gamePk) : '';
  var others = _mvAll().filter(function (x) { return _mvIsLive(x.sport, x.g) && _mvKey(x.sport, x.g.gamePk) !== me; });
  var txt = others.length ? 'This game + ' + others.length + ' more live' : 'Nothing else is live right now';
  var hot = others.filter(function (x) { return !!_mvFlag(_mvKey(x.sport, x.g.gamePk)); })[0];
  if (hot) {
    var f = _mvFlag(_mvKey(hot.sport, hot.g.gamePk)), away = f.side === 'away';
    txt += ' · ' + _mvLook(hot.sport, away ? hot.g.away : hot.g.home, away ? hot.g.awayAbbr : hot.g.homeAbbr).abbr + ' just scored';
  }
  el.textContent = txt;
}
function multiDropSync() { _mvDropText(); _mvLoad(false); }

// ── Home: the board, after a reload ──
function multiHomeClose() {
  var st = _mvState();
  st.home = false; _mvSave();
  multiHomeRender();
}
function multiHomeOpenGame(i) {
  var e = (window._mv.homeShown || [])[i];
  if (!e || typeof openGameScreen !== 'function') return;
  openGameScreen(e.gamePk, e.away, e.home, e.sport, _mvToday());
}
function multiHomeRender() {
  var el = _mv$('gl-multi');
  if (!el) return;
  var st = _mvState(), hide = function () { if (el.style.display !== 'none') { el.style.display = 'none'; el.innerHTML = ''; } };
  if (!st.home || !_mvHasData()) { hide(); return; }
  var board = _mvBoard().filter(function (e) { return !!e.g; });
  // closed for you once there's nothing left to watch on it
  if (!board.some(function (e) { return e.phase !== 'post'; })) {
    if (!_mvAll().length) { hide(); return; } // lists not in yet — wait
    st.home = false; _mvSave(); hide(); return;
  }
  window._mv.homeShown = board;
  var liveN = board.filter(function (e) { return e.phase === 'live'; }).length;
  el.innerHTML = '<div class="gl-g mvh"><div class="gl-lh"><span class="gl-lab">' + (liveN ? '<span class="gl-ldot"></span>' : '') + 'Your multi view' + (liveN ? ' · ' + liveN + ' live' : '') + '</span>' +
    '<button class="mvh-x" onclick="multiHomeClose()" aria-label="Close multi view">' + MV_X + '</button></div>' +
    '<div class="mvh-grid">' + board.map(function (e, i) {
      var t = _mvTeams(e, 'mvh'), flag = e.phase === 'live' ? _mvFlag(_mvKey(e.sport, e.gamePk)) : null;
      var atBat = e.sport === 'mlb' && e.phase === 'live' && !flag && e.g.bases && e.g.inningState !== 'Middle' && e.g.inningState !== 'End';
      return '<button class="mvh-t' + (flag ? ' scored' : '') + '" onclick="multiHomeOpenGame(' + i + ')" aria-label="' + _mvEsc((e.away || 'Away') + ' at ' + (e.home || 'Home')) + '">' +
        '<span class="mvh-top"><span>' + _mvEsc(_mvLeague(e.sport)) + '</span><span class="st' + (e.phase === 'live' ? ' live' : '') + '">' + _mvEsc(_mvStatus(e.sport, e.g, e.phase)) + '</span></span>' +
        '<span class="mvh-tm">' + t.html + '</span>' +
        '<span class="mvh-sit' + (flag ? ' gold' : '') + '">' + (atBat ? _mvBases(e.g.bases, 24, 18) : '') + '<span>' + _mvEsc(_mvSitLine(e, t.ca, t.ch, flag)) + '</span></span></button>';
    }).join('') + '</div>' +
    '<div class="gl-lf"><p>Right where you left it</p><button class="gl-join mvh-open" onclick="multiOpen()">Open multi view</button></div></div>';
  el.style.display = '';
}

// ── wiring ──
// The screen has no loader of its own in navigation.js, so it hooks the
// screen switch (the same way js/core/glass.js does)
(function () {
  if (typeof _navApplyScreen !== 'function') return;
  var prev = _navApplyScreen;
  window._navApplyScreen = function (id) {
    var out = prev.apply(this, arguments);
    try { if (id === 'multi') _mvShown(); } catch (e) { console.error('[multi view] open', e); }
    return out;
  };
})();
// Coming back to the app catches the board up right away
document.addEventListener('visibilitychange', function () { if (!document.hidden && _mvActive()) _mvLoad(true); });
