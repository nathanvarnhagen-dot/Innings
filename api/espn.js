// Vercel Serverless Function — GET /api/espn?league=nfl|cfb|nba|wnba|cbb|mls|nwsl&mode=schedule&date=YYYYMMDD
//                               GET /api/espn?league=...&mode=boxscore&eventId=<id>
//                               GET /api/espn?league=cfb&mode=bracket[&season=<year the season began>]
//                               GET /api/espn?mode=search&q=<name>[&debug=1]
//                               GET /api/espn?league=nfl&mode=player&id=<athleteId>[&debug=1]
//                               GET /api/espn?mode=bio&league=<mlb|nhl|nfl|cfb|nba|wnba|mls|nwsl>&id=<player id>&name=<name>
//                               GET /api/espn?mode=pstats&league=<nfl|cfb>&id=<athleteId>[&name=<name>]
// One shared file for five leagues, since they all run on the exact same
// underlying source: ESPN's hidden scoreboard API. This is NOT an official,
// documented, or supported API — it's the same undocumented endpoint every
// hobby score-tracker uses because there's no free official alternative
// for these five leagues (MLB and NHL both have real ones; these don't).
// It can change shape or start rate-limiting with zero notice, and nobody
// guarantees it'll keep working. Cache aggressively, don't treat it as
// load-bearing infrastructure, and expect to revisit this file if ESPN
// ever changes it.
//
// Confidence note: built from public documentation and community examples
// of this endpoint's shape, not from a live reference the way api/mlb.js
// was — that one already existed and worked. This is a first pass and
// should be tested against a real live game before being trusted. The
// least certain part specifically: quarter/period scores come from
// competitor.linescores, and brief highlights from scoringPlays or
// leaders — these are the fields most likely to be named differently or
// missing entirely if a real response doesn't match what's assumed here.
// Both fail gracefully to an empty array rather than breaking the whole
// response if that happens.

var LEAGUE_PATHS = {
  nfl: 'football/nfl',
  cfb: 'football/college-football',
  nba: 'basketball/nba',
  wnba: 'basketball/wnba',
  // v7.91.0: men's college basketball (Division I)
  cbb: 'basketball/mens-college-basketball',
  mls: 'soccer/usa.1',
  nwsl: 'soccer/usa.nwsl',
  // Team list only (team picker / favorites). NHL games themselves come
  // from api/nhl.js + api/nhlgame.js, which use NHL game ids.
  nhl: 'hockey/nhl'
};

module.exports = async function handler(req, res) {
  const league = req.query.league;
  const mode = req.query.mode;
  // Cross-sport player search needs no league (v5.67.0).
  if (mode === 'search') { await _playerSearch(req, res); return; }
  // Age, height and seasons in the league for any sport's player (v7.32.0).
  if (mode === 'bio') { try { await _playerBio(req, res); } catch (e) { res.status(200).json({ error: 'Bio lookup failed' }); } return; }
  // A football player's stat lines for the player card (v7.33.0).
  if (mode === 'pstats') { try { await _playerStats(req, res); } catch (e) { res.status(200).json({ error: 'Stats lookup failed' }); } return; }
  // Season scoring averages for a handful of basketball players at once (v7.117.0).
  if (mode === 'pavg') { try { await _playerAvgBk(req, res); } catch (e) { res.status(200).json({ avg: {} }); } return; }
  // Where each league's season stands right now, all leagues at once (v7.40.0).
  if (mode === 'phases') { try { await _leaguePhases(req, res); } catch (e) { res.status(200).json({ leagues: {} }); } return; }
  const path = LEAGUE_PATHS[league];
  if (!path) { res.status(400).json({ error: 'Unknown league — use nfl, cfb, nba, wnba, cbb, mls, nwsl (or nhl for teams)' }); return; }
  try {
    if (mode === 'schedule') {
      const date = req.query.date;
      if (!date) { res.status(400).json({ error: 'Missing date (YYYYMMDD)' }); return; }
      // v7.91.0: college basketball's scoreboard only sends ESPN's featured
      // games unless it's asked for all of Division I (group 50)
      const url = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?dates=' + encodeURIComponent(date) + (league === 'cbb' ? '&groups=50&limit=500' : '');
      const r = await fetch(url);
      const data = await r.json();
      const games = (data.events || []).map(summarizeEvent).filter(Boolean);
      // v7.16.0: a day with a game in progress refreshes every 20s, not 5 min
      const anyLive = games.some(function (g) { return g.state === 'in'; });
      res.setHeader('Cache-Control', anyLive ? 's-maxage=20, stale-while-revalidate' : 's-maxage=300, stale-while-revalidate');
      res.status(200).json({ games: games });
      return;
    }
    if (mode === 'boxscore') {
      const eventId = req.query.eventId;
      if (!eventId) { res.status(400).json({ error: 'Missing eventId' }); return; }
      const url = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/summary?event=' + encodeURIComponent(eventId);
      const r = await fetch(url);
      const data = await r.json();
      res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');
      res.status(200).json(summarizeSummary(data, eventId, league));
      return;
    }
    if (mode === 'gamecast') {
      const eventId = req.query.eventId;
      if (!eventId) { res.status(400).json({ error: 'Missing eventId' }); return; }
      if (league === 'nhl') { res.status(400).json({ error: 'NHL gamecast lives in /api/nhlgame' }); return; }
      const url = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/summary?event=' + encodeURIComponent(eventId);
      const r = await fetch(url);
      const data = await r.json();
      const model = summarizeGamecast(data, league, eventId, req.query.plays === 'all');
      // v7.2.1: ESPN's summary doesn't carry timeouts; the single-game
      // situation resource does. NFL only — ESPN reports a flat 3 for every
      // college game, which would be wrong. Fails soft (keeps nulls).
      if (model.phase === 'live' && league === 'nfl' && model.situation) {
        try {
          const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const tm = ctrl ? setTimeout(function () { ctrl.abort(); }, 2500) : null;
          const sr = await fetch('https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/' + encodeURIComponent(eventId) + '/competitions/' + encodeURIComponent(eventId) + '/situation', ctrl ? { signal: ctrl.signal } : undefined);
          if (tm) clearTimeout(tm);
          if (sr.ok) {
            const sj = await sr.json();
            if (sj && sj.awayTimeouts != null) model.situation.timeoutsA = sj.awayTimeouts;
            if (sj && sj.homeTimeouts != null) model.situation.timeoutsH = sj.homeTimeouts;
          }
        } catch (e) {}
      }
      if (model.phase === 'pre' && (model.form.away.length || model.form.home.length)) {
        model.teamColors = await _gcTeamColors(path, league);
      }
      // v7.91.0: not for college — its scoreboard is every Division I game (a
      // megabyte or two per look), too heavy to read on every 4-second poll
      if (model.phase === 'live' && BASKETBALL_LEAGUES[league] && league !== 'cbb') await _nbaLiveOverlay(model, path, eventId); // v7.50.0
      if (!req.query.debug) delete model._nbaDbg;
      if (req.query.debug) model.debug = { nba: model._nbaDbg, topLevelKeys: Object.keys(data || {}), playsCount: (data.plays || []).length, keyEvents: (data.keyEvents || []).length };
      // A live football score can change on one snap, so the edge holds it
      // for five seconds rather than ten. stale-while-revalidate still
      // serves instantly while the refresh happens behind it.
      // v7.50.0: a basketball score moves every few seconds, so its edge copy
      // lives two seconds and never goes out stale for long
      res.setHeader('Cache-Control', model.phase === 'live' ? (BASKETBALL_LEAGUES[league] ? 's-maxage=2, stale-while-revalidate=2' : 's-maxage=5, stale-while-revalidate') : 's-maxage=120, stale-while-revalidate');
      res.status(200).json(model);
      return;
    }
    // GET /api/espn?league=nba|wnba&mode=glance&ids=a,b  (v7.59.0)
    // Multi view's basketball tiles: who has the ball, the shot clock the
    // play-by-play implies, the run, team fouls and timeouts, and the last
    // play — from the same summary the court reads, cut down to a few lines.
    if (mode === 'glance') {
      const ids = String(req.query.ids || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return /^\d+$/.test(s); }).slice(0, 4);
      const games = {};
      await Promise.all(ids.map(async function (id) {
        try {
          const sr = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/summary?event=' + encodeURIComponent(id));
          const d = sr.ok ? await sr.json() : null;
          games[id] = d ? _bbGlance(d, league) : null;
        } catch (e) { games[id] = null; }
      }));
      res.setHeader('Cache-Control', 's-maxage=8, stale-while-revalidate=8');
      res.status(200).json({ games: games });
      return;
    }
    if (mode === 'pregame') {
      const eventId = req.query.eventId;
      if (!eventId) { res.status(400).json({ error: 'Missing eventId' }); return; }
      const url = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/summary?event=' + encodeURIComponent(eventId);
      const r = await fetch(url);
      const data = await r.json();
      const result = await summarizePregame(data, path);
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
      res.status(200).json(result);
      return;
    }
    // Team page (v5.65.0): header info, roster and the whole season's
    // schedule for one team, in one call. Each ESPN piece is fetched on its
    // own and fails soft to null, so a missing roster never costs the
    // schedule and vice versa.
    if (mode === 'team') {
      const teamId = req.query.teamId;
      if (!teamId) { res.status(400).json({ error: 'Missing teamId' }); return; }
      const base = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams/' + encodeURIComponent(teamId);
      const season = req.query.season ? '&season=' + encodeURIComponent(req.query.season) : '';
      const parts = await Promise.all([
        _tpGetJson(base),
        _tpGetJson(base + '/roster'),
        _tpGetJson(base + '/schedule?seasontype=2' + season),
        _tpGetJson(base + '/schedule?seasontype=3' + season),
        _gcTeamColors(path, league)
      ]);
      const result = summarizeTeamPage(parts, teamId, league);
      if (!result.team.name && !result.games.length) { res.status(502).json({ error: 'No team data from ESPN' }); return; }
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
      res.status(200).json(result);
      return;
    }
    // v7.91.0: college basketball's polls (AP Top 25, the coaches poll)
    if (mode === 'rankings' && league === 'cbb') {
      const data = await _tpGetJson('https://site.api.espn.com/apis/site/v2/sports/' + path + '/rankings');
      const polls = data ? summarizeCbbRankings(data) : [];
      if (!polls.length) { res.setHeader('Cache-Control', 's-maxage=120'); res.status(200).json({ error: 'Rankings unavailable', polls: [] }); return; }
      res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
      res.status(200).json({ polls: polls });
      return;
    }
    // v7.134.0: the College Football Playoff bracket (12 teams, four rounds)
    if (mode === 'bracket' && league === 'cfb') {
      const out = await _cfpBracket(path, req.query.season);
      const live = out.games.some(function (g) { return g.state === 'in'; });
      const done = !!(out.slots.final && out.slots.final.state === 'post');
      res.setHeader('Cache-Control', live ? 's-maxage=20, stale-while-revalidate' : (done || out.prior) ? 's-maxage=21600, stale-while-revalidate=86400' : !out.games.length ? 's-maxage=1800, stale-while-revalidate=3600' : 's-maxage=300, stale-while-revalidate=600');
      res.status(200).json(out);
      return;
    }
    // v7.115.0: the NBA standings page: each team's last five games, and a
    // season's play-in and playoff series (any year ESPN's scoreboard has)
    if (mode === 'last5' && league === 'nba') {
      const teams = await _nbaLast5(path);
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
      res.status(200).json({ teams: teams });
      return;
    }
    if (mode === 'playoffs' && league === 'nba') {
      const y = Number(req.query.season);
      if (!(y > 1946 && y < 2100)) { res.status(400).json({ error: 'Missing season (the year it ended, e.g. 2026 for 2025-26)' }); return; }
      const po = await _nbaPlayoffs(path, y);
      const past = y < new Date().getUTCFullYear();
      res.setHeader('Cache-Control', po && past ? 's-maxage=86400, stale-while-revalidate=604800' : 's-maxage=300, stale-while-revalidate=900');
      res.status(200).json(po || { season: y, error: 'Playoffs unavailable', playin: [], series: [], champion: null });
      return;
    }
    // v7.90.0: the NBA's two conference tables and its six divisions
    // v7.123.0: the Teams screen — every league's teams grouped the way the
    // league groups them (conference → division, or just conferences), each
    // with its record. Leagues ESPN can't group come back as { groups: [] } and
    // the screen falls back to one list.
    if (mode === 'divisions') {
      const q = req.query.season ? '&season=' + encodeURIComponent(req.query.season) : '';
      const data = await _tpGetJson('https://site.web.api.espn.com/apis/v2/sports/' + path + '/standings?level=3' + q);
      if (data && league === 'nfl' && !q) {
        try {
          if (_nflStandingsAllZero(data)) {
            const now = new Date(), yr = now.getUTCMonth() < 6 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
            const recs = await _nflRecordsFromScoreboards(path, yr);
            if (recs) _nflApplyRecords(data, recs);
          }
        } catch (e) { /* keep what ESPN sent */ }
      }
      let groups = [];
      try { groups = data ? summarizeDivisions(data, league) : []; } catch (e) { groups = []; }
      const soccer = path.indexOf('soccer/') === 0;
      res.setHeader('Cache-Control', groups.length ? 's-maxage=300, stale-while-revalidate=900' : 's-maxage=60');
      res.status(200).json({ groups: groups, recLabel: league === 'nhl' ? 'W-L-OTL' : soccer ? 'W-L-T' : 'W-L' });
      return;
    }
    if (mode === 'standings' && league === 'nba') {
      const q = req.query.season ? '&season=' + encodeURIComponent(req.query.season) : '';
      const data = await _tpGetJson('https://site.web.api.espn.com/apis/v2/sports/' + path + '/standings?level=3' + q);
      const result = data ? summarizeNbaStandings(data) : null;
      if (!result || !result.east.length || !result.west.length) {
        res.status(200).json({ error: 'Standings unavailable', debug: req.query.debug ? { topLevelKeys: Object.keys(data || {}) } : undefined });
        return;
      }
      // the feed carries no colors; every badge should have them on a first open
      result.teamColors = await _gcTeamColors(path, league);
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
      res.status(200).json(result);
      return;
    }
    if (mode === 'standings') {
      if (league !== 'nfl') { res.status(400).json({ error: 'Standings-based playoff seeding is only built for nfl right now — cfb seeding comes from the CFP committee, not computable win-loss standings' }); return; }
      const season = req.query.season || new Date().getFullYear();
      // level=3 is what makes ESPN nest conference -> division -> teams.
      // Without it each conference comes back as one flat 16-team table
      // with no division children, which parsed to nothing (v5.65.2 fix,
      // shape checked against a live response).
      const url = 'https://site.web.api.espn.com/apis/v2/sports/' + path + '/standings?level=3&season=' + encodeURIComponent(season);
      const r = await fetch(url);
      const data = await r.json();
      // ESPN's standings feed has been seen reporting 0-0 for every team
      // weeks into a season. When it does, records are rebuilt from that
      // season's weekly scoreboards instead.
      if (_nflStandingsAllZero(data)) {
        const recs = await _nflRecordsFromScoreboards(path, season);
        if (recs) _nflApplyRecords(data, recs);
      }
      // Diagnostic wrapper: if this comes back empty or throws, surface
      // what ESPN actually sent back instead of a generic failure — two
      // guesses at this endpoint's shape have already been wrong once
      // (the domain itself), so the fastest way to get the next one
      // right is seeing the real response instead of guessing a third
      // time. Hit this URL directly (add &debug=1) to see it.
      let result, parseError = null;
      try { result = summarizeNflStandings(data); }
      catch (e) { parseError = e.message; result = null; }
      const ok = result && result.afc && result.nfc;
      if (!ok || req.query.debug) {
        res.status(200).json({
          error: ok ? null : (parseError || 'Computed empty result — afc/nfc missing after parsing'),
          debug: {
            topLevelKeys: Object.keys(data || {}),
            hasChildren: Array.isArray(data.children),
            childrenCount: (data.children || []).length,
            firstChildKeys: data.children && data.children[0] ? Object.keys(data.children[0]) : null,
            firstChildSample: data.children && data.children[0] ? JSON.stringify(data.children[0]).slice(0, 1500) : null
          },
          result: result
        });
        return;
      }
      // v7.127.0: the feed carries no colors; the Playoff Picture rows need them
      try { result.teamColors = await _gcTeamColors(path, league); } catch (e) { result.teamColors = {}; }
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
      res.status(200).json(result);
      return;
    }
    // Player profile (v7.3.0) — NFL only for now.
    if (mode === 'player') {
      if (league !== 'nfl') { res.status(400).json({ error: 'Player profiles are only built for nfl right now' }); return; }
      await _playerProfile(req, res, path, league);
      return;
    }
    if (mode === 'teams') {
      // v7.5.5: college football. The conference view (FBS only, groups=80)
      // nests teams inside each conference — sports[0].leagues[0].groups[].teams[]
      // — not in leagues[0].teams, which is why this list came back empty.
      // Walk every group (and any sub-groups); if that still finds too few
      // teams, fall back to ESPN's full alphabetical list of every school.
      const collect = function (data) {
        const lg = (((data && data.sports) || [])[0] || {}).leagues || [];
        const out = [], seenIds = {};
        const take = function (t) {
          const tm = (t && t.team) || t || {};
          const name = tm.displayName || tm.name;
          if (!name || seenIds[tm.id || name]) return;
          seenIds[tm.id || name] = 1;
          // v7.35.0: abbreviation and colors too — the app keeps these as its
          // color table for every team in the league (js/core/team-colors.js)
          out.push({ id: tm.id, name: name, abbr: tm.abbreviation || null, color: tm.color || null, alt: tm.alternateColor || null });
        };
        const walk = function (g) { (g.teams || []).forEach(take); (g.groups || g.children || []).forEach(walk); };
        lg.forEach(walk);
        return out;
      };
      let teams = [];
      if (league === 'cfb') {
        const fbs = await fetch('https://site.web.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=500&groups=80&groupType=conference&enable=groups').then(function (r) { return r.json(); }).catch(function () { return null; });
        teams = collect(fbs);
        if (teams.length < 100) {
          const all = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=1000').then(function (r) { return r.json(); }).catch(function () { return null; });
          teams = collect(all);
        }
      } else if (league === 'cbb') {
        // v7.91.0: every Division I school (360-odd); the conference view if the flat list comes up short
        const all = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=1000').then(function (r) { return r.json(); }).catch(function () { return null; });
        teams = collect(all);
        if (teams.length < 300) {
          const d1 = await fetch('https://site.web.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=1000&groups=50&groupType=conference&enable=groups').then(function (r) { return r.json(); }).catch(function () { return null; });
          const more = collect(d1);
          if (more.length > teams.length) teams = more;
        }
      } else {
        const data = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=300').then(function (r) { return r.json(); });
        teams = collect(data);
      }
      teams.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      if (!teams.length) { res.setHeader('Cache-Control', 's-maxage=60'); res.status(200).json({ teams: [] }); return; }
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate');
      res.status(200).json({ teams: teams });
      return;
    }
    res.status(400).json({ error: 'Unknown mode — use schedule, boxscore, gamecast, pregame, team, standings, rankings, bracket, teams, or player' });
  } catch (err) {
    res.status(500).json({ error: league.toUpperCase() + ' lookup failed' });
  }
};

function competitorsOf(event) {
  var comp = (event.competitions && event.competitions[0]) || {};
  var competitors = comp.competitors || [];
  var away = competitors.filter(function (c) { return c.homeAway === 'away'; })[0] || {};
  var home = competitors.filter(function (c) { return c.homeAway === 'home'; })[0] || {};
  return { comp: comp, away: away, home: home };
}

function summarizeEvent(event) {
  if (!event) return null;
  var parts = competitorsOf(event);
  var status = event.status && event.status.type;
  return {
    gamePk: event.id,
    status: (status && status.description) || (status && status.detail) || null,
    away: (parts.away.team && parts.away.team.displayName) || null,
    home: (parts.home.team && parts.home.team.displayName) || null,
    awayScore: parts.away.score != null ? Number(parts.away.score) : null,
    homeScore: parts.home.score != null ? Number(parts.home.score) : null,
    venue: (parts.comp.venue && parts.comp.venue.fullName) || null,
    startTime: event.date || null,
    // v7.16.0: for the Home "Live now" list — clock text, live flag, colors
    state: (status && status.state) || null,
    statusDetail: (status && (status.shortDetail || status.detail)) || null,
    awayAbbr: (parts.away.team && parts.away.team.abbreviation) || null,
    homeAbbr: (parts.home.team && parts.home.team.abbreviation) || null,
    awayColor: (parts.away.team && parts.away.team.color) || null,
    homeColor: (parts.home.team && parts.home.team.color) || null,
    awayAlt: (parts.away.team && parts.away.team.alternateColor) || null,
    homeAlt: (parts.home.team && parts.home.team.alternateColor) || null,
    // v7.16.1: playoff games lead Home — season type 3 is the postseason
    seasonType: (event.season && event.season.type) || null,
    headline: (parts.comp.notes && parts.comp.notes[0] && parts.comp.notes[0].headline) || null,
    seriesSummary: (parts.comp.series && parts.comp.series.summary) || null,
    // v7.38.0: where a live game stands (down & distance, the spot, the last
    // play), for Multi view's tiles — null whenever ESPN doesn't send it
    sit: _eventSit(parts),
    goals: _eventGoals(parts), // v7.59.0: soccer only
    // v7.91.0: a Top 25 team's poll rank (college), null for everyone else
    awayRank: _eventRank(parts.away),
    homeRank: _eventRank(parts.home),
    // v7.93.0: where to watch, for Home's upcoming cards
    network: _eventNetwork(parts.comp),
    // v7.95.0: each side's points by period and, while ESPN sends it, the home
    // side's live win chance (0-100) — for the cards on the Games page
    per: _eventPer(parts),
    wp: _eventWp(parts)
  };
}
function _eventPer(parts) {
  try {
    var f = function (c) { return ((c && c.linescores) || []).map(function (l) { var v = l && (l.value != null ? l.value : l.displayValue); v = v == null || v === '' ? NaN : Number(v); return isFinite(v) ? v : null; }); };
    var a = f(parts.away), h = f(parts.home);
    return a.length || h.length ? { a: a, h: h } : null;
  } catch (e) { return null; }
}
function _eventWp(parts) {
  try {
    var p = parts.comp && parts.comp.situation && parts.comp.situation.lastPlay && parts.comp.situation.lastPlay.probability;
    if (!p || p.homeWinPercentage == null) return null;
    var v = Number(p.homeWinPercentage);
    return isFinite(v) && v >= 0 && v <= 1 ? Math.round(v * 100) : null;
  } catch (e) { return null; }
}
// v7.93.0: the TV / streaming channels ESPN lists for a game — national
// first, otherwise the local ones. US only; radio is left out.
function _eventNetwork(comp) {
  try {
    var nat = [], loc = [];
    var add = function (name, market) {
      name = String(name || '').trim(); if (!name) return;
      var arr = /home|away/i.test(String(market || '')) ? loc : nat;
      if (arr.indexOf(name) === -1) arr.push(name);
    };
    ((comp && comp.geoBroadcasts) || []).forEach(function (b) {
      if (!b || (b.region && String(b.region).toLowerCase() !== 'us')) return;
      if (String((b.type && b.type.shortName) || 'TV').toLowerCase() === 'radio') return;
      add(b.media && b.media.shortName, b.market && b.market.type);
    });
    if (!nat.length && !loc.length) ((comp && comp.broadcasts) || []).forEach(function (b) { ((b && b.names) || []).forEach(function (n) { add(n, b.market); }); });
    var pick = nat.length ? nat : loc;
    return pick.length ? pick.slice(0, 2).join(' · ') : null;
  } catch (e) { return null; }
}
function _eventRank(c) {
  var r = c && c.curatedRank && Number(c.curatedRank.current);
  return r && r >= 1 && r <= 25 ? r : null;
}
function _eventSit(parts) {
  try {
    var s = parts.comp && parts.comp.situation;
    if (!s) return null;
    var possId = s.possession != null ? String(s.possession) : null, poss = null;
    [parts.away, parts.home].forEach(function (c) {
      var t = c && c.team;
      if (possId && t && (String(t.id) === possId || String(c.id) === possId)) poss = t.abbreviation || null;
    });
    var out = {
      dd: s.shortDownDistanceText || null,
      spot: s.possessionText || null,
      poss: poss,
      last: (s.lastPlay && s.lastPlay.text) || null,
      // v7.59.0: the red zone and the timeouts left, for Multi view's football tiles
      rz: s.isRedZone === true ? true : null,
      toA: s.awayTimeouts != null ? Number(s.awayTimeouts) : null,
      toH: s.homeTimeouts != null ? Number(s.homeTimeouts) : null
    };
    return (out.dd || out.spot || out.poss || out.last) ? out : null;
  } catch (e) { return null; }
}
// v7.59.0: a soccer game's goals and cards straight off the scoreboard (the
// competition's `details`), newest last, for Multi view's tiles: who, when,
// which side. Null for every other sport.
function _eventGoals(parts) {
  try {
    var det = parts.comp && parts.comp.details;
    if (!det || !det.length) return null;
    var side = function (d) { var id = d.team && String(d.team.id); return id === String(parts.home.id) || id === String(parts.home.team && parts.home.team.id) ? 'h' : (id === String(parts.away.id) || id === String(parts.away.team && parts.away.team.id) ? 'a' : null); };
    var out = det.filter(function (d) { return d && (d.scoringPlay || d.redCard || d.yellowCard); }).map(function (d) {
      var who = d.athletesInvolved && d.athletesInvolved[0] && (d.athletesInvolved[0].displayName || d.athletesInvolved[0].shortName);
      return { k: d.scoringPlay ? (d.ownGoal ? 'og' : d.penaltyKick ? 'pk' : 'goal') : (d.redCard ? 'red' : 'yellow'),
        who: who ? _lastName(who) : null, t: (d.clock && d.clock.displayValue) || null, s: side(d) };
    });
    return out.length ? out : null;
  } catch (e) { return null; }
}

var SOCCER_LEAGUES = { mls: true, nwsl: true };

// Quarter/half labels differ by sport family — football and basketball both
// use quarters, soccer uses halves. Extra periods beyond the normal count
// are overtime, labeled generically rather than guessing a sport-specific
// OT naming convention.
function periodLabel(league, index, total) {
  var isSoccer = SOCCER_LEAGUES[league];
  var halves = league === 'cbb'; // v7.91.0: men's college plays two 20-minute halves
  var regulation = isSoccer || halves ? 2 : 4;
  if (index < regulation) return isSoccer ? (index === 0 ? '1st' : '2nd') : halves ? (index === 0 ? '1H' : '2H') : 'Q' + (index + 1);
  return total - regulation > 1 ? 'OT' + (index - regulation + 1) : 'OT';
}

// Best-effort period-by-period extraction from competitor.linescores, which
// is where ESPN's summary endpoint has historically put this — not
// confirmed against a live game, so if quarters don't show up for a
// particular sport, this is the first place to check.
function extractPeriods(league, awayComp, homeComp) {
  var awayLines = (awayComp && awayComp.linescores) || [];
  var homeLines = (homeComp && homeComp.linescores) || [];
  var count = Math.max(awayLines.length, homeLines.length);
  if (!count) return [];
  var periods = [];
  for (var i = 0; i < count; i++) {
    periods.push({
      label: periodLabel(league, i, count),
      away: awayLines[i] ? Number(awayLines[i].value != null ? awayLines[i].value : awayLines[i].displayValue) : null,
      home: homeLines[i] ? Number(homeLines[i].value != null ? homeLines[i].value : homeLines[i].displayValue) : null
    });
  }
  return periods;
}

// Brief descriptor line, sport-appropriate emoji — scoring plays for
// football/soccer, a leading scorer for basketball. Best-effort: if the
// expected field isn't where this looks, it just comes back empty rather
// than breaking anything, since the score card already renders fine
// without it.
function extractHighlights(league, data) {
  var emoji = { nfl: '🏈', cfb: '🏈', mls: '⚽', nwsl: '⚽', nba: '🏀', wnba: '🏀', cbb: '🏀' }[league] || '🏆';
  var highlights = [];
  try {
    if (league === 'nfl' || league === 'cfb' || SOCCER_LEAGUES[league]) {
      (data.scoringPlays || []).slice(-4).forEach(function (p) {
        if (p && p.text) highlights.push({ emoji: emoji, text: p.text });
      });
    } else if (BASKETBALL_LEAGUES[league]) {
      (data.leaders || []).forEach(function (teamLeaders) {
        var cat = (teamLeaders.leaders || [])[0];
        var top = cat && cat.leaders && cat.leaders[0];
        if (top && top.athlete) {
          highlights.push({ emoji: emoji, text: top.athlete.displayName + ' — ' + top.displayValue + ' pts' });
        }
      });
    }
  } catch (e) {
    // Swallow and return whatever was already collected — a malformed
    // highlight isn't worth failing the whole box score over.
  }
  return highlights.slice(0, 4);
}

var FOOTBALL_LEAGUES = { nfl: true, cfb: true };

function summarizeSummary(data, eventId, league) {
  var header = data.header || {};
  var comp = (header.competitions && header.competitions[0]) || {};
  var competitors = comp.competitors || [];
  var awayComp = competitors.filter(function (c) { return c.homeAway === 'away'; })[0] || {};
  var homeComp = competitors.filter(function (c) { return c.homeAway === 'home'; })[0] || {};
  var event = { id: header.id || eventId, competitions: header.competitions, status: comp.status };
  var basic = summarizeEvent(event) || {};
  return {
    gamePk: basic.gamePk || eventId,
    away: basic.away,
    home: basic.home,
    awayScore: basic.awayScore,
    homeScore: basic.homeScore,
    innings: extractPeriods(league, awayComp, homeComp),
    venue: basic.venue,
    date: comp.date || null,
    status: basic.status,
    // v7.35.0: who the teams are, in their colors — this box score is what
    // Home's top card and the watch list draw from, and without these every
    // team showed as a purple circle with a made-up abbreviation ("49E")
    state: basic.state || null,
    statusDetail: basic.statusDetail || null,
    startTime: comp.date || null, // a game on your list that hasn't started can show as "Up next", as baseball's do
    awayAbbr: basic.awayAbbr || null,
    homeAbbr: basic.homeAbbr || null,
    awayColor: basic.awayColor || null,
    homeColor: basic.homeColor || null,
    awayAlt: basic.awayAlt || null,
    homeAlt: basic.homeAlt || null,
    winningPitcher: null,
    losingPitcher: null,
    savePitcher: null,
    homeRuns: [],
    highlights: extractHighlights(league, data),
    situation: FOOTBALL_LEAGUES[league] ? extractFootballSituation(data, awayComp, homeComp) : extractLiveSituation(league, comp),
    recentPlays: FOOTBALL_LEAGUES[league] ? extractFootballPlays(data) : []
  };
}

// ── BASKETBALL/SOCCER LIVE SITUATION (NBA, WNBA, MLS, NWSL) — much
// simpler than football's: just the game clock and which period it's
// in, since basketball and soccer don't have an equivalent to down/
// distance or ball/strike counts. Pulled from comp.status, the same
// object summarizeEvent already reads its status text from — moderate
// confidence in displayClock/period specifically (common, documented
// fields on this status object across ESPN's site API, but not tested
// against a live in-progress response in this session, unlike the
// status.type fields already proven by the existing status text).
var BASKETBALL_LEAGUES = { nba: true, wnba: true, cbb: true };
// v7.91.0: each basketball league's clock and shot-clock rules. Men's college
// plays two 20-minute halves on a 30-second shot clock (reset to 20 on an
// offensive rebound), and its team fouls run for the whole half, with
// overtime carrying on the second half's count. ESPN's summary names the
// game's format (format.regulation); when it disagrees with the table (the
// NCAA has been weighing quarters) the feed wins.
var BB_RULES = {
  nba: { reg: 4, per: 720, ot: 300, shot: 24, oreb: 14, carry: false, offFouls: false },
  wnba: { reg: 4, per: 600, ot: 300, shot: 24, oreb: 14, carry: false, offFouls: false },
  cbb: { reg: 2, per: 1200, ot: 300, shot: 30, oreb: 20, carry: true, offFouls: true }
};
function _bbRules(league, data) {
  var R = BB_RULES[league] || BB_RULES.nba;
  var f = data && data.format && data.format.regulation;
  var n = f ? Number(f.periods) : NaN;
  if (isFinite(n) && n > 0 && n !== R.reg && (n === 2 || n === 4)) {
    var secs = Number(f.clock);
    R = Object.assign({}, R, { reg: n, per: isFinite(secs) && secs > 0 ? secs : (n === 2 ? 1200 : 600), carry: n === 2 });
  }
  return R;
}
function extractLiveSituation(league, comp) {
  if (!BASKETBALL_LEAGUES[league] && !SOCCER_LEAGUES[league]) return null;
  var status = comp.status || {};
  var period = status.period || null;
  var clock = status.displayClock || null;
  if (!period && !clock) return null;
  var periodText;
  if (BASKETBALL_LEAGUES[league]) {
    periodText = period ? periodLabel(league, period - 1, period) : null;
  } else {
    periodText = period === 1 ? '1st Half' : period === 2 ? '2nd Half' : (period ? 'Period ' + period : null);
  }
  return { sportType: BASKETBALL_LEAGUES[league] ? 'basketball' : 'soccer', clock: clock, periodLabel: periodText };
}

// ── FOOTBALL FIELD POSITION + PLAY-BY-PLAY (NFL + CFB) — mirrors what
// mlb.js does with balls/strikes/bases/recentPlays for baseball, using
// whatever field-position data ESPN's summary endpoint carries for a
// live or recently-finished game.
// live or recently-finished game.
//
// Confidence note: this endpoint's `scoringPlays` (used by
// extractHighlights above) is confirmed working. The `drives` shape
// used here (current/previous drives, each with a team and a plays
// array; each play's start having down/distance/possessionText) is the
// standard, widely-documented shape for this API but has NOT been
// confirmed against a live response in this session. Two specific things
// to check first if this comes back empty: (1) whether `data.situation`
// or `data.drives.current` is actually where down/distance/yardLine
// live for an in-progress game, and (2) whether `yardLine` is already a
// plain 0–100 number (assumed here) or needs different normalization.
// Everything here degrades to null/empty rather than guessing wrong.
// ESPN reports down as 0 or -1 on anything that isn't a scrimmage down —
// kickoffs, extra points, the gap between drives. Those aren't downs, and
// formatting them produced "-1th & 0" on the game cards.
var _FB_DOWNS = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };
function _fbDown(down) {
  var n = Number(down);
  return (Number.isFinite(n) && n >= 1 && n <= 4) ? n : null;
}
function _fbDownText(down, dist) {
  var d = _fbDown(down);
  if (d == null) return null;
  return _FB_DOWNS[d] + ' & ' + (dist === 0 ? 'Goal' : (dist != null ? dist : '?'));
}

// What the last play was, so the field can draw it: a throw and a kick
// arc through the air, a run travels along the ground. ESPN gives the
// two yard lines but no air-yards or target point, so the height of an
// arc is presentation, not data — only its two ends are real.
function _fbPlayKind(typeText) {
  var t = String(typeText || '').toLowerCase();
  if (/timeout|end of|end period|penalty|coin toss|two-minute/.test(t)) return 'other';
  if (/punt|kickoff|field goal|extra point/.test(t)) return 'kick';
  if (/pass|sack|interception/.test(t)) return 'pass';
  if (/rush|run|scramble|fumble|kneel/.test(t)) return 'rush';
  return 'other';
}
function _fbPlayLabel(typeText, yards, kind) {
  var t = String(typeText || '');
  if (/incompletion/i.test(t)) return 'Incomplete';
  if (/interception/i.test(t)) return 'Intercepted';
  if (/touchdown/i.test(t)) return 'Touchdown';
  if (/sack/i.test(t)) return yards != null ? 'Sack ' + yards : 'Sack';
  if (kind === 'kick') return t || 'Kick';
  if (yards == null) return t || '';
  return (yards >= 0 ? '+' : '') + yards + ' ' + (kind === 'pass' ? 'pass' : kind === 'rush' ? 'run' : 'yds');
}
function _fbLastPlay(drive) {
  var plays = drive && drive.plays;
  if (!plays || !plays.length) return null;
  var p = plays[plays.length - 1];
  if (!p) return null;
  var typeText = (p.type && (p.type.text || p.type.type)) || '';
  var kind = _fbPlayKind(typeText || p.text);
  var yards = p.statYardage != null ? Number(p.statYardage) : null;
  if (!isFinite(yards)) yards = null;
  return { kind: kind, yards: yards, label: _fbPlayLabel(typeText, yards, kind), text: p.text || null };
}

// Every drive of the game, oldest first, each with all of its plays.
// Opt-in via &plays=all: a finished game is ~150 plays and the live
// gamecast is polled every ten seconds, so it isn't worth sending to a
// card that only shows the current drive.
function _fbAllDrives(data, homeId) {
  var list = [];
  try {
    if (data.drives) {
      if (Array.isArray(data.drives.previous)) list = data.drives.previous.slice();
      // v7.114.0: the drive in progress is often the last of `previous` too,
      // which listed it twice under Every play
      var cur = data.drives.current;
      var lastPrev = list[list.length - 1];
      if (cur && !(lastPrev && cur.id != null && lastPrev.id != null && String(cur.id) === String(lastPrev.id))) list.push(cur);
    }
  } catch (e) { return []; }
  var out = [];
  list.forEach(function (d) {
    var plays = (d.plays || []).filter(function (p) { return p && p.text; }).map(function (p) {
      var st = p.start || {};
      var dt = _fbDownText(st.down, st.distance);
      return {
        id: p.id != null ? String(p.id) : null,
        tag: dt ? dt.replace(' & ', ' & ') : ((p.period && p.period.number) ? 'Q' + p.period.number : ''),
        text: p.text,
        scoring: !!p.scoringPlay
      };
    });
    if (!plays.length) return;
    var teamId = d.team && d.team.id != null ? String(d.team.id) : null;
    out.push({
      team: (d.team && (d.team.abbreviation || d.team.shortDisplayName)) || null,
      side: teamId ? (teamId === String(homeId) ? 'h' : 'a') : null,
      summary: d.description || null,
      result: d.displayResult || d.result || null,
      period: (d.start && d.start.period && d.start.period.number) || null,
      plays: plays
    });
  });
  return out;
}

function extractFootballSituation(data, awayComp, homeComp) {
  var comp = null;
  try {
    var header = data.header || {};
    comp = (header.competitions && header.competitions[0]) || null;
  } catch (e) { comp = null; }
  var sit = (comp && comp.situation) || data.situation || null;
  var currentDrive = data.drives && data.drives.current;

  var down = sit && sit.down;
  var distance = sit && sit.distance;
  var possessionText = sit && sit.possessionText;
  var yardLine = sit && sit.yardLine;
  var possessionTeamAbbr = null;

  if (currentDrive) {
    var lastPlay = (currentDrive.plays && currentDrive.plays.length) ? currentDrive.plays[currentDrive.plays.length - 1] : null;
    if (lastPlay && lastPlay.start) {
      if (down == null) down = lastPlay.start.down;
      if (distance == null) distance = lastPlay.start.distance;
      if (!possessionText) possessionText = lastPlay.start.possessionText;
      if (yardLine == null) yardLine = lastPlay.start.yardLine;
    }
    if (currentDrive.team) possessionTeamAbbr = currentDrive.team.abbreviation || null;
  }

  down = _fbDown(down);
  if (down == null) distance = null; // a distance without a down means nothing

  if (down == null && !possessionText) return null;

  var homeAbbr = (homeComp.team && homeComp.team.abbreviation) || null;
  var isHomeBall = possessionTeamAbbr && homeAbbr && possessionTeamAbbr === homeAbbr;
  var hex = function (c) { var h = String(c || '').replace('#', ''); return /^[0-9a-fA-F]{6}$/.test(h) ? '#' + h : null; };

  // Where this drive began, so a card can draw how far it has come.
  var driveStart = null;
  if (currentDrive && currentDrive.plays && currentDrive.plays.length) {
    var first = currentDrive.plays[0];
    if (first && first.start && first.start.yardLine != null) driveStart = first.start.yardLine;
  }

  var status = null;
  try {
    var hdr = data.header || {};
    var c0 = (hdr.competitions && hdr.competitions[0]) || {};
    status = c0.status || null;
  } catch (e) { status = null; }

  return {
    down: down,
    distance: distance != null ? distance : null,
    downText: _fbDownText(down, distance),
    possessionText: possessionText || null,
    yardLine: yardLine != null ? yardLine : null,
    driveStart: driveStart,
    driveText: (currentDrive && currentDrive.description) || null,
    redZone: !!(sit && sit.isRedZone),
    period: status && status.period != null ? status.period : null,
    clock: (status && status.displayClock) || null,
    homeAway: possessionTeamAbbr ? (isHomeBall ? 'home' : 'away') : null,
    awayAbbr: (awayComp.team && awayComp.team.abbreviation) || null,
    homeAbbr: homeAbbr,
    awayColor: hex(awayComp.team && awayComp.team.color),
    homeColor: hex(homeComp.team && homeComp.team.color),
    awayLogo: (awayComp.team && awayComp.team.logo) || null,
    homeLogo: (homeComp.team && homeComp.team.logo) || null,
    lastPlay: _fbLastPlay(currentDrive),
    team: possessionTeamAbbr ? {
      abbreviation: possessionTeamAbbr,
      color: hex(currentDrive && currentDrive.team && currentDrive.team.color)
    } : null
  };
}

function extractFootballPlays(data) {
  var drives = [];
  try {
    if (data.drives) {
      if (data.drives.current) drives.push(data.drives.current);
      if (Array.isArray(data.drives.previous)) drives = drives.concat(data.drives.previous.slice().reverse());
    }
  } catch (e) { return []; }
  var plays = [];
  drives.forEach(function (drive) {
    if (plays.length >= 5) return;
    (drive.plays || []).slice().reverse().forEach(function (p) {
      if (plays.length >= 5 || !p || !p.text) return;
      var tag = '';
      if (p.period && p.period.number) tag += 'Q' + p.period.number + ' ';
      var dt = p.start ? _fbDownText(p.start.down, p.start.distance) : null;
      if (dt) tag += dt.replace(' & ', '&');
      plays.push({ tag: tag.trim(), text: p.text, playId: p.id || null });
    });
  });
  return plays.slice(0, 5);
}

// ── PREGAME CHEAT SHEET (NFL/CFB) — no "starting lineup" concept exists
// pregame for football the way it does for a batting order, so rather
// than guess one, this returns the WHOLE roster for both teams, ranked
// by position (skill/impact positions first) so the players worth
// watching surface at the top instead of needing to scroll a 53-90 man
// roster to find them.
//
// Confidence note: the schedule/boxscore endpoints above are already
// proven (used elsewhere in the app successfully), but this roster
// endpoint and its exact response shape have NOT been confirmed against
// a live fetch in this session — no network path to espn.com from this
// sandbox. Two specific things to check first if this comes back empty:
// (1) whether `athletes` is a flat list or grouped as
// `[{items:[...]}]` (handled defensively either way below), and
// (2) whether individual athlete objects actually carry
// `experience.years` / `college.name` — those are best-effort extras,
// not load-bearing, so their absence degrades gracefully to a blank
// second line rather than breaking anything.
var POSITION_PRIORITY = {
  QB: 1, RB: 2, HB: 2, WR: 3, TE: 4, FB: 5,
  T: 6, OT: 6, G: 6, OG: 6, C: 6, OL: 6, LT: 6, RT: 6, LG: 6, RG: 6,
  DE: 7, DT: 7, NT: 7, DL: 7, EDGE: 7,
  OLB: 8, ILB: 8, MLB: 8, LB: 8,
  CB: 9, S: 9, FS: 9, SS: 9, DB: 9,
  K: 10, P: 11, LS: 12
};
function _positionPriority(pos) {
  return (pos && POSITION_PRIORITY[pos] != null) ? POSITION_PRIORITY[pos] : 13;
}
function _ordinal(n) {
  var suf = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (suf[(v - 20) % 10] || suf[v] || suf[0]);
}

async function summarizePregame(data, path) {
  var header = data.header || {};
  var comp = (header.competitions && header.competitions[0]) || {};
  var competitors = comp.competitors || [];
  var awayComp = competitors.filter(function (c) { return c.homeAway === 'away'; })[0] || {};
  var homeComp = competitors.filter(function (c) { return c.homeAway === 'home'; })[0] || {};
  var awayTeamId = awayComp.team && awayComp.team.id;
  var homeTeamId = homeComp.team && homeComp.team.id;

  var rosters = await Promise.all([_fetchRoster(path, awayTeamId), _fetchRoster(path, homeTeamId)]);
  var away = { name: (awayComp.team && awayComp.team.displayName) || null, rows: rosters[0] };
  var home = { name: (homeComp.team && homeComp.team.displayName) || null, rows: rosters[1] };

  if (!away.name && !home.name) return { error: 'No pregame data available' };
  return { away: away, home: home };
}

async function _fetchRoster(path, teamId) {
  if (!teamId) return [];
  try {
    var url = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams/' + encodeURIComponent(teamId) + '/roster';
    var r = await fetch(url);
    var data = await r.json();
    var athletes = [];
    if (Array.isArray(data.athletes) && data.athletes.length && data.athletes[0] && data.athletes[0].items) {
      data.athletes.forEach(function (group) { athletes = athletes.concat(group.items || []); });
    } else {
      athletes = data.athletes || [];
    }
    var rows = athletes.map(function (item) {
      var a = item.athlete || item; // some hydrations nest one level deeper
      var pos = (a.position && a.position.abbreviation) || null;
      return {
        name: a.fullName || a.displayName || 'Unknown',
        pos: pos,
        id: a.id || null,
        age: a.age || null,
        jersey: a.jersey || null,
        experience: (a.experience && a.experience.years != null) ? a.experience.years : null,
        college: (a.college && a.college.name) || null,
        _priority: _positionPriority(pos)
      };
    });
    rows.sort(function (x, y) {
      if (x._priority !== y._priority) return x._priority - y._priority;
      return (Number(x.jersey) || 999) - (Number(y.jersey) || 999);
    });
    return rows.map(function (r) {
      var expLabel = r.experience == null ? '' : (r.experience === 0 ? 'Rookie' : _ordinal(r.experience + 1) + ' season');
      var jerseyLabel = r.jersey ? '#' + r.jersey : '';
      return {
        name: r.name,
        pos: r.pos,
        id: r.id,
        age: r.age,
        line: jerseyLabel + (expLabel ? (jerseyLabel ? ' · ' : '') + expLabel : ''),
        extra: r.college || null
      };
    });
  } catch (e) {
    return [];
  }
}

// ── NFL PLAYOFF PICTURE — division standings, wild card race, and
// bracket seeding, computed from raw win/loss records rather than any
// rank field the standings response might carry, same reasoning as
// mlb.js's summarizeStandings: more confident in wins/losses being
// present and correctly named than in the exact semantics of a
// division/wildcard rank field near the cutline.
//
// Confidence note: the endpoint itself was wrong in the first version
// of this — site.api.espn.com instead of site.web.api.espn.com (note
// the extra "web." — a real, documented difference between two
// separate ESPN API hosts, not a guess), missing the required season
// param. That's fixed now and is a high-confidence correction, sourced
// from public documentation of this specific endpoint rather than
// general pattern-matching. What's still NOT verified against a live
// response: whether `children` actually nests conference -> division
// -> team entries the way assumed below, and whether the win/loss stat
// names are really 'wins'/'losses'. If this is still empty after the
// domain fix, those are the two things to check next — ideally by
// hitting the URL directly (https://site.web.api.espn.com/apis/v2/
// sports/football/nfl/standings?season=2026) and sharing back what
// the actual shape looks like, the same way a Firestore console check
// resolved the watching-together bug earlier.
function _nflStatValue(entry, name) {
  var stat = ((entry.stats || []).filter(function (s) { return s.name === name; })[0]) || null;
  return stat && stat.value != null ? Number(stat.value) : 0;
}

// v7.127.0: ESPN's clinch letter for a team (z division, y wild card, x a
// playoff spot, * the top seed, e eliminated), or null when it has none.
function _nflClincher(entry) {
  var s = ((entry.stats || []).filter(function (x) { return x.name === 'clincher'; })[0]) || null;
  var v = s && (s.displayValue || s.shortDisplayValue || s.summary);
  v = v ? String(v).trim().toLowerCase() : '';
  return /^[a-z*]{1,2}$/.test(v) ? v : null;
}

function _nflEachEntry(data, fn) {
  (data.children || []).forEach(function (conf) {
    (conf.children || []).forEach(function (div) {
      ((div.standings && div.standings.entries) || []).forEach(fn);
    });
  });
}
function _nflStandingsAllZero(data) {
  var games = 0, teams = 0;
  _nflEachEntry(data, function (e) { teams++; games += _nflStatValue(e, 'wins') + _nflStatValue(e, 'losses') + _nflStatValue(e, 'ties'); });
  return teams > 0 && games === 0;
}
async function _nflRecordsFromScoreboards(path, season) {
  try {
    var weeks = [];
    for (var w = 1; w <= 18; w++) weeks.push(w);
    var boards = await Promise.all(weeks.map(function (w) {
      return _tpGetJson('https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?seasontype=2&week=' + w + '&dates=' + encodeURIComponent(season));
    }));
    var recs = {}, any = false;
    boards.forEach(function (b) {
      ((b && b.events) || []).forEach(function (ev) {
        var comp = (ev.competitions && ev.competitions[0]) || {};
        var st = (comp.status && comp.status.type) || (ev.status && ev.status.type) || {};
        if (!st.completed) return;
        var cs = comp.competitors || [];
        if (cs.length !== 2) return;
        var a = _num(cs[0].score), h = _num(cs[1].score);
        if (a == null || h == null) return;
        cs.forEach(function (c, i) {
          var id = c.team && c.team.id != null ? String(c.team.id) : null;
          if (!id) return;
          var us = i === 0 ? a : h, them = i === 0 ? h : a;
          var r = recs[id] = recs[id] || { w: 0, l: 0, t: 0 };
          if (us > them) r.w++; else if (us < them) r.l++; else r.t++;
          any = true;
        });
      });
    });
    return any ? recs : null;
  } catch (e) { return null; }
}
function _nflApplyRecords(data, recs) {
  _nflEachEntry(data, function (e) {
    var id = e.team && e.team.id != null ? String(e.team.id) : null;
    var r = id && recs[id];
    if (!r) return;
    (e.stats || []).forEach(function (s) {
      if (s.name === 'wins') s.value = r.w;
      if (s.name === 'losses') s.value = r.l;
      if (s.name === 'ties') s.value = r.t;
    });
  });
}

function summarizeNflStandings(data) {
  var conferences = data.children || [];
  var divisions = [];
  conferences.forEach(function (conf) {
    var confName = conf.name || conf.abbreviation || '';
    var confKey = /national/i.test(confName) ? 'nfc' : 'afc';
    var divGroups = conf.children || [];
    divGroups.forEach(function (div) {
      // Live division names already carry the conference ("NFC West"); it's
      // stripped here because the division label adds it back.
      var divName = (div.name || div.abbreviation || '').replace(/^((American|National) Football Conference|AFC|NFC)\s+/i, '');
      var entries = (div.standings && div.standings.entries) || [];
      var teams = entries.map(function (e) {
        return { name: (e.team && (e.team.displayName || e.team.name)) || '', id: (e.team && e.team.id) || null, w: _nflStatValue(e, 'wins'), l: _nflStatValue(e, 'losses'),
          t: _nflStatValue(e, 'ties'), abbr: (e.team && e.team.abbreviation) || null, seed: _nflStatValue(e, 'playoffSeed'), clinch: _nflClincher(e) }; // v7.127.0
      });
      teams.sort(function (a, b) { return _winPctNfl(b) - _winPctNfl(a); });
      divisions.push({ conf: confKey, name: divName, teams: teams });
    });
  });

  var result = {};
  ['afc', 'nfc'].forEach(function (confKey) {
    var confDivisions = divisions.filter(function (d) { return d.conf === confKey; });
    if (!confDivisions.length) return;

    var divWinners = confDivisions.map(function (d) { return Object.assign({}, d.teams[0], { division: d.name }); });
    divWinners.sort(function (a, b) { return _winPctNfl(b) - _winPctNfl(a); });

    var nonWinners = [];
    confDivisions.forEach(function (d) {
      d.teams.slice(1).forEach(function (t) { nonWinners.push(Object.assign({}, t, { division: d.name })); });
    });
    nonWinners.sort(function (a, b) { return _winPctNfl(b) - _winPctNfl(a); });
    // v7.127.0: ESPN's own playoff seed applies the NFL's tiebreakers, so when
    // every team in the conference has one (1-16, no repeats) it sets the
    // order. Otherwise the order worked out above from wins and losses stands.
    var all = divWinners.concat(nonWinners), seenSeed = {};
    var seeded = all.length > 0 && all.every(function (t) { var ok = t.seed > 0 && !seenSeed[t.seed]; seenSeed[t.seed] = 1; return ok; });
    if (seeded) {
      all.sort(function (a, b) { return a.seed - b.seed; });
      divWinners = all.slice(0, 4); nonWinners = all.slice(4);
    }
    var _rec = function (t) { return t.w + '-' + t.l + (t.t ? '-' + t.t : ''); };
    var wildCards = nonWinners.slice(0, 3);
    var chasers = nonWinners.slice(3, 5);
    var wcNames = {}; wildCards.forEach(function (t) { wcNames[t.name] = true; });

    var seeds = divWinners.map(function (t, i) { return { seed: i + 1, team: _nflTeamShortName(t.name), rec: _rec(t), bye: i === 0 }; })
      .concat(wildCards.map(function (t, i) { return { seed: i + 5, team: _nflTeamShortName(t.name), rec: _rec(t) }; }));

    result[confKey] = {
      seeds: seeds,
      // v7.127.0: the whole conference in seed order, for the Playoff Picture's
      // two-column view and the Division Standings page
      picture: all.map(function (t, i) {
        return { seed: i + 1, name: _nflTeamShortName(t.name), full: t.name, id: t.id, abbr: t.abbr, w: t.w, l: t.l, t: t.t || 0, clinch: t.clinch || null };
      }),
      wildcardRace: wildCards.map(function (t) { return { team: _nflTeamShortName(t.name), id: t.id, full: t.name, w: t.w, l: t.l, status: 'in' }; })
        .concat(chasers.map(function (t) { return { team: _nflTeamShortName(t.name), id: t.id, full: t.name, w: t.w, l: t.l, status: 'out' }; })),
      divisions: confDivisions.map(function (d) {
        return {
          name: (confKey === 'afc' ? 'AFC ' : 'NFC ') + d.name,
          teams: d.teams.map(function (t) {
            return { name: _nflTeamShortName(t.name), id: t.id, full: t.name, abbr: t.abbr, w: t.w, l: t.l, t: t.t || 0, tag: (t.name === d.teams[0].name) ? 'div' : (wcNames[t.name] ? 'wc' : null) };
          })
        };
      })
    };
  });
  return result;
}

// ── NBA STANDINGS (v7.90.0) ──
// Same feed and nesting as the NFL's (level=3: conference → division → teams).
// The order is worked out from wins and losses, with ESPN's playoff seed
// breaking ties, so it holds up even if ESPN changes a rank field. Home, road,
// last ten and streak are looked up loosely and simply stay blank if renamed.
function _nbaStat(e, re) {
  return ((e.stats || []).filter(function (s) { return re.test(String(s.name || '')) || re.test(String(s.type || '')) || re.test(String(s.abbreviation || '')); })[0]) || null;
}
function _nbaRec(e, re) {
  var s = _nbaStat(e, re);
  var v = s && String(s.summary || s.displayValue || '');
  return v && /^\d+-\d+$/.test(v) ? v : null;
}
function _nbaStreak(e) {
  var s = _nbaStat(e, /^streak$/i);
  if (!s) return null;
  var d = String(s.displayValue || '').trim();
  if (/^[WL]\d+$/i.test(d)) return d.toUpperCase();
  var n = Number(s.value);
  return isFinite(n) && n ? (n > 0 ? 'W' : 'L') + Math.abs(n) : null;
}
function _nbaPct(t) { return t.w + t.l > 0 ? t.w / (t.w + t.l) : 0.5; }
function _nbaOrder(a, b) {
  return (_nbaPct(b) - _nbaPct(a)) || (b.w - a.w) || ((a.seed || 99) - (b.seed || 99)) || String(a.name).localeCompare(String(b.name));
}
// ── EVERY LEAGUE'S GROUPS (v7.123.0, the Teams screen) ──
// Walks ESPN's standings tree to its leaves. A leaf under a conference is a
// division ({ conf: 'Western', name: 'Pacific' }); a conference with nothing
// under it is its own group ({ conf: null, name: 'Eastern' }). College
// conferences are kept whole even where ESPN splits one in two.
function _divRecord(e) {
  var w = _nflStatValue(e, 'wins'), l = _nflStatValue(e, 'losses'), t = _nflStatValue(e, 'ties');
  if (!(w + l + t)) {
    var st = (e.stats || []).filter(function (x) { return x && (x.name === 'overall' || x.type === 'total') && /^\d+-\d+(-\d+)?$/.test(String(x.summary || x.displayValue || '')); })[0];
    if (st) { var p = String(st.summary || st.displayValue).split('-').map(Number); w = p[0] || 0; l = p[1] || 0; t = p[2] || 0; }
  }
  return { w: w, l: l, t: t };
}
function summarizeDivisions(data, league) {
  var college = league === 'cfb' || league === 'cbb', hockey = league === 'nhl', soccer = league === 'mls' || league === 'nwsl';
  var out = [];
  var clean = function (s) { return String(s || '').replace(/\s+(Division|Conference)$/i, '').trim(); };
  var entries = function (node) {
    var es = ((node.standings && node.standings.entries) || []).slice();
    if (college) (node.children || []).forEach(function (c) { es = es.concat(entries(c)); });
    return es;
  };
  var team = function (e) {
    var t = e.team || {}, r = _divRecord(e), otl = _nflStatValue(e, 'otLosses'), seed = _nflStatValue(e, 'playoffSeed');
    var played = r.w + r.l + r.t + (hockey ? otl : 0);
    return { id: t.id != null ? String(t.id) : null, name: t.displayName || t.name || '', loc: t.location || null, nick: t.name || null, abbr: t.abbreviation || null,
      rec: hockey ? r.w + '-' + r.l + '-' + otl : (soccer || r.t > 0) ? r.w + '-' + r.l + '-' + r.t : r.w + '-' + r.l,
      seed: seed > 0 ? seed : null,
      _pts: (hockey || soccer) ? _nflStatValue(e, 'points') : 0, _pct: played ? (r.w + r.t / 2) / played : 0, _w: r.w };
  };
  var order = function (a, b) { return (b._pts - a._pts) || (b._pct - a._pct) || (b._w - a._w) || (a.name < b.name ? -1 : 1); };
  var leaf = function (node, parent, root) {
    var seen = {}, teams = entries(node).map(team).filter(function (t) { if (!t.name || seen[t.id || t.name]) return false; seen[t.id || t.name] = 1; return true; }).sort(order);
    if (!teams.length) return;
    teams.forEach(function (t) { delete t._pts; delete t._pct; delete t._w; });
    out.push({ conf: parent ? clean(parent.name || parent.abbreviation) : null, confFull: parent ? String(parent.name || parent.abbreviation || '') : null, confAbbr: parent ? (parent.abbreviation || null) : null,
      name: root ? 'League table' : clean(node.name || node.abbreviation), abbr: root ? null : (node.abbreviation || null), teams: teams });
  };
  var walk = function (node, parent, depth) {
    var kids = node.children || [];
    if (!kids.length || (college && depth >= 1)) { leaf(node, parent, depth === 0); return; }
    kids.forEach(function (k) { walk(k, depth >= 1 ? node : null, depth + 1); });
  };
  walk(data, null, 0);
  return out;
}

function summarizeNbaStandings(data) {
  var out = { season: null, east: [], west: [], divisions: [] };
  var team = function (e, div) {
    var t = e.team || {}, seed = _nflStatValue(e, 'playoffSeed');
    return { id: t.id != null ? String(t.id) : null, name: t.displayName || t.name || '', short: t.shortDisplayName || t.name || t.displayName || '', abbr: t.abbreviation || null,
      w: _nflStatValue(e, 'wins'), l: _nflStatValue(e, 'losses'), seed: seed > 0 ? seed : null, div: div || null,
      home: _nbaRec(e, /^home$/i), road: _nbaRec(e, /^(road|away)$/i), l10: _nbaRec(e, /^(last ?ten( ?games)?|lasttengames|l10)$/i), strk: _nbaStreak(e) };
  };
  (data.children || []).forEach(function (conf) {
    var key = /east/i.test(conf.name || conf.abbreviation || '') ? 'east' : /west/i.test(conf.name || conf.abbreviation || '') ? 'west' : null;
    if (!key) return;
    if (!out.season && conf.standings && conf.standings.seasonDisplayName) out.season = conf.standings.seasonDisplayName;
    var divs = conf.children || [];
    divs.forEach(function (div) {
      if (!out.season && div.standings && div.standings.seasonDisplayName) out.season = div.standings.seasonDisplayName;
      var name = String(div.name || div.abbreviation || '').replace(/\s+Division$/i, '');
      var teams = ((div.standings && div.standings.entries) || []).map(function (e) { return team(e, name); });
      out[key] = out[key].concat(teams);
      out.divisions.push({ conf: key, name: name, teams: teams.slice().sort(_nbaOrder) });
    });
    // a conference that comes back flat still gets its table
    if (!divs.length) out[key] = ((conf.standings && conf.standings.entries) || []).map(function (e) { return team(e, null); });
    out[key].sort(_nbaOrder);
  });
  return out;
}

// ── NBA STANDINGS EXTRAS (v7.115.0) ──
// Last five: one scoreboard call across the past 18 days, folded per team.
// Playoffs: one scoreboard call across the spring, kept to the play-in and
// postseason season types, then folded into series by the pair of teams.
// A series' round comes from ESPN's headline when it has one, otherwise from
// how many series each side had already played.
function _nsYmd(d) { return d.toISOString().slice(0, 10).replace(/-/g, ''); }
function _nsSide(x) { return { id: x.id, abbr: x.abbr, name: x.name, short: x.short || x.name }; }
async function _nbaLast5(path) {
  var now = new Date(), from = new Date(now.getTime() - 18 * 864e5);
  var sb = await _phGet('https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?dates=' + _nsYmd(from) + '-' + _nsYmd(now) + '&limit=400', 9000);
  var out = {};
  _phGames(sb).filter(function (g) { return g.state === 'post' && g.away.score != null && g.home.score != null && g.away.score !== g.home.score && _phTeamSet(g.away) && _phTeamSet(g.home); })
    .sort(function (a, b) { return a.t - b.t; })
    .forEach(function (g) {
      [[g.away, g.home, false], [g.home, g.away, true]].forEach(function (p) {
        var me = p[0], op = p[1];
        (out[me.abbr] = out[me.abbr] || []).push({ id: g.id, iso: g.iso, home: p[2], w: me.score > op.score, pf: me.score, pa: op.score, opp: op.abbr, oppId: op.id, oppName: op.short || op.name });
      });
    });
  Object.keys(out).forEach(function (k) { out[k] = out[k].slice(-5); });
  return out;
}
function _nsRoundKey(head) {
  var h = String(head || '');
  if (!h) return null;
  if (/play-?in/i.test(h)) return 'pi';
  if (/semi/i.test(h)) return 'r2';
  if (/(conf\w*\.?|east\w*|west\w*)\s+finals?/i.test(h)) return 'cf';
  if (/finals?/i.test(h)) return 'f';
  if (/(1st|first)\s+round|round\s+(1|one)\b|quarter/i.test(h)) return 'r1';
  if (/(2nd|second)\s+round|round\s+(2|two)\b/i.test(h)) return 'r2';
  return null;
}
async function _nbaPlayoffs(path, y) {
  var range = y === 2020 ? [y + '0810', y + '1015'] : y === 2021 ? [y + '0515', y + '0725'] : [y + '0408', y + '0705'];
  var sb = await _phGet('https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?dates=' + range[0] + '-' + range[1] + '&limit=500', 12000);
  if (!sb || !Array.isArray(sb.events)) return null;
  var evs = sb.events.filter(function (e) {
    var s = e.season || {}, ty = Number(s.type), slug = String(s.slug || '');
    return ty === 3 || ty === 5 || /post-?season|play-?in/i.test(slug);
  });
  var games = _phGames({ events: evs }).filter(function (g) { return _phTeamSet(g.away) && _phTeamSet(g.home); }).sort(function (a, b) { return a.t - b.t; });
  var isPi = function (g) { return /play-?in/i.test(g.slug + ' ' + g.head); };
  var done = function (g) { return g.state === 'post' && g.away.score != null && g.home.score != null && g.away.score !== g.home.score; };
  var playin = games.filter(isPi).map(function (g) {
    var a = _nsSide(g.away), h = _nsSide(g.home);
    a.score = g.away.score; h.score = g.home.score;
    return { id: g.id, iso: g.iso, away: a, home: h, winner: done(g) ? (g.away.score > g.home.score ? a.abbr : h.abbr) : null };
  });
  var map = {}, order = [];
  games.filter(function (g) { return !isPi(g); }).forEach(function (g) {
    var k = [g.away.id, g.home.id].sort().join('-');
    if (!map[k]) { map[k] = { a: _nsSide(g.home), b: _nsSide(g.away), wa: 0, wb: 0, t: g.t, head: g.head, pending: false, n: 0 }; order.push(k); }
    var S = map[k];
    if (!S.head && g.head) S.head = g.head;
    if (done(g)) { S.n++; var w = g.away.score > g.home.score ? g.away.id : g.home.id; if (w === S.a.id) S.wa++; else S.wb++; }
    else if (g.state !== 'post') S.pending = true;
  });
  var played = {}, top = 0, live = y >= new Date().getUTCFullYear();
  var list = order.map(function (k) {
    var S = map[k];
    S.idx = 1 + Math.max(played[S.a.id] || 0, played[S.b.id] || 0);
    played[S.a.id] = played[S.b.id] = S.idx;
    if (S.idx > top) top = S.idx;
    return S;
  });
  var NAMES = { r1: 'First round', r2: 'Conference semifinals', cf: 'Conference finals', f: 'NBA Finals' };
  var series = list.map(function (S) {
    var key = _nsRoundKey(S.head);
    if (!key || key === 'pi') {
      var back = top - S.idx; // 0 = the last round played
      key = live ? (['r1', 'r2', 'cf', 'f'][S.idx - 1] || 'r1') : back === 0 ? 'f' : back === 1 ? 'cf' : back === 2 ? 'r2' : 'r1';
    }
    var mx = Math.max(S.wa, S.wb);
    var won = !S.pending && S.wa !== S.wb && (live ? mx >= 4 : mx >= 1);
    var a = S.a, b = S.b;
    a.wins = S.wa; b.wins = S.wb;
    return { round: key, name: NAMES[key], a: a, b: b, winner: won ? (S.wa > S.wb ? a.abbr : b.abbr) : null, t: S.t };
  });
  var fin = series.filter(function (x) { return x.round === 'f'; })[0];
  return { season: y, playin: playin, series: series, champion: fin && fin.winner ? fin.winner : null };
}

function _winPctNfl(t) { return (t.w + t.l) > 0 ? t.w / (t.w + t.l) : 0; }

// Same last-word heuristic as mlb.js's _teamShortName, with the same
// kind of real collision to special-case: "New York Giants" and "New
// York Jets" don't collide (different last words), but two-word cities
// paired with common nicknames are worth a second look each season —
// none confirmed as of this writing, unlike MLB's Red Sox/White Sox.
function _nflTeamShortName(name) {
  if (!name) return '';
  var parts = name.trim().split(' ');
  return parts[parts.length - 1];
}

// ══════════════════════════════════════════════════════════════════════
// GAMECAST (v5.44.0) — one normalized model per game for the game-screen
// hero (pre / live / final) + detail cards + box score, for football,
// basketball and soccer. Same summary endpoint the boxscore mode already
// uses. Shape notes: header/competitors/linescores, boxscore.players and
// scoringPlays are the long-standing fields of this endpoint; plays
// (basketball), keyEvents + rosters (soccer), lastFiveGames, leaders and
// situation are standard but NOT confirmed against a live response in
// this session. Every section degrades to empty instead of throwing —
// hit this mode with &debug=1 to see the summary's top-level keys.
// ══════════════════════════════════════════════════════════════════════
function _num(v) {
  if (v == null || v === '') return null;
  var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}
function _hex(c) { return c ? ('#' + String(c).replace('#', '')) : null; }
function _lastName(full) {
  if (!full) return '';
  var p = String(full).trim().split(/\s+/);
  if (p.length < 2) return p[0];
  var last = p[p.length - 1];
  if (/^(Jr\.?|Sr\.?|II|III|IV)$/i.test(last) && p.length > 2) return p[p.length - 2] + ' ' + last;
  return last;
}
// "5-12" → 41.7 · "28:14" → 1694 · "51.2" → 51.2 · "44%" → 44
function _statNum(txt) {
  if (txt == null) return null;
  var s = String(txt);
  var frac = s.match(/^(\d+)\s*[-\/]\s*(\d+)$/);
  if (frac) return Number(frac[2]) ? Math.round((Number(frac[1]) / Number(frac[2])) * 1000) / 10 : 0;
  var clock = s.match(/^(\d+):(\d{2})$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return _num(s);
}
function _gcSport(league) {
  if (FOOTBALL_LEAGUES[league]) return 'football';
  if (BASKETBALL_LEAGUES[league]) return 'basketball';
  if (SOCCER_LEAGUES[league]) return 'soccer';
  return 'other';
}
function _gcRecord(c) {
  var recs = c.record || c.records || [];
  if (!Array.isArray(recs)) return null;
  var total = recs.filter(function (r) { return r && /total|overall|ytd/i.test(r.type || r.name || ''); })[0] || recs[0];
  return total ? (total.summary || total.displayValue || null) : null;
}
function _gcSide(c) {
  var t = c.team || {};
  var rank = c.curatedRank && c.curatedRank.current;
  return {
    id: t.id || null,
    name: t.displayName || t.name || null,
    short: t.shortDisplayName || t.name || null,
    abbr: t.abbreviation || null,
    logo: t.logo || null,
    color: _hex(t.color),
    alt: _hex(t.alternateColor),
    score: _num(c.score),
    record: _gcRecord(c),
    standing: (rank && rank <= 25) ? 'No. ' + rank : null,
    rank: (rank && rank <= 25) ? Number(rank) : null, // v7.91.0: the poll rank beside the name
    linescores: (c.linescores || []).map(function (l) { return _num(l.displayValue != null ? l.displayValue : l.value); })
  };
}
function _gcPeriodTag(sport, n, reg) {
  if (!n) return '';
  if (sport === 'soccer') return n === 1 ? '1H' : n === 2 ? '2H' : 'ET';
  // v7.91.0: a game played in halves (men's college basketball)
  if (reg === 2) return n === 1 ? '1H' : n === 2 ? '2H' : n === 3 ? 'OT' : (n - 2) + 'OT';
  if (n <= 4) return 'Q' + n;
  return n === 5 ? 'OT' : (n - 4) + 'OT';
}
function _gcTeamStat(teamsArr, teamId, names) {
  var t = (teamsArr || []).filter(function (x) { return x.team && String(x.team.id) === String(teamId); })[0];
  if (!t) return null;
  var stats = t.statistics || [];
  for (var i = 0; i < names.length; i++) {
    var s = stats.filter(function (x) { return x.name === names[i] || x.abbreviation === names[i] || x.label === names[i]; })[0];
    if (s) {
      var txt = s.displayValue != null ? String(s.displayValue) : (s.value != null ? String(s.value) : null);
      if (txt != null) return txt;
    }
  }
  return null;
}
function _gcStatRows(data, away, home, defs) {
  var teams = (data.boxscore && data.boxscore.teams) || [];
  var rows = [];
  defs.forEach(function (d) {
    var a = _gcTeamStat(teams, away.id, d.names), h = _gcTeamStat(teams, home.id, d.names);
    if (a == null || h == null) return;
    var aTxt = d.fmt ? d.fmt(a) : a, hTxt = d.fmt ? d.fmt(h) : h;
    rows.push([d.label, aTxt, hTxt, _statNum(a), _statNum(h), d.lower ? 1 : 0]);
  });
  return rows;
}
function _gcLeaders(data, away, home, cats) {
  var out = [];
  var byTeam = {};
  (data.leaders || []).forEach(function (tl) {
    if (tl && tl.team) byTeam[String(tl.team.id)] = tl.leaders || [];
  });
  cats.forEach(function (c) {
    var pick = function (teamId) {
      var cat = (byTeam[String(teamId)] || []).filter(function (x) { return x.name === c.name; })[0];
      var top = cat && cat.leaders && cat.leaders[0];
      if (!top || !top.athlete) return null;
      return { name: top.athlete.displayName || top.athlete.shortName, id: top.athlete.id || null, line: top.displayValue || '', value: top.value != null ? Number(top.value) : _num(top.displayValue) };
    };
    var a = pick(away.id), h = pick(home.id);
    if (a || h) out.push({ label: c.label, a: a, h: h });
  });
  return out;
}
function _gcForm(data, away, home) {
  var out = { away: [], home: [] };
  (data.lastFiveGames || []).forEach(function (tf) {
    var key = tf.team && String(tf.team.id) === String(away.id) ? 'away' : (tf.team && String(tf.team.id) === String(home.id) ? 'home' : null);
    if (!key) return;
    var evs = (tf.events || []).slice();
    if (evs.length && evs[0].gameDate) evs.sort(function (x, y) { return x.gameDate < y.gameDate ? -1 : 1; });
    out[key] = evs.map(function (e) {
      var res = String(e.gameResult || '').toUpperCase();
      res = res === 'T' ? 'D' : res;
      var opp = e.opponent || {};
      return { id: e.id != null ? String(e.id) : null, opp: opp.abbreviation || '?', oppName: opp.displayName || null, res: res || '?', score: e.score || null, atVs: e.atVs || null, date: e.gameDate || null };
    }).filter(function (g) { return /^[WLD]$/.test(g.res); });
  });
  return out;
}
function _gcPlayer(a) {
  a = a || {};
  // v7.96.1: jersey number rides along for the Box tab
  return { name: a.displayName || a.shortName || '', id: a.id || null, pos: (a.position && a.position.abbreviation) || null, num: a.jersey != null && a.jersey !== '' ? String(a.jersey) : null };
}

// ── Football
function _fbHead(p) {
  var t = String(p.text || '');
  var m;
  if ((m = t.match(/^(.+?) (\d+) Ya?r?ds? Field Goal/i))) return _lastName(m[1]) + ' ' + m[2] + '-yd FG';
  if ((m = t.match(/^(.+?) (\d+) Ya?r?ds? pass from (.+?)(?:\s*\(|,|$)/i))) return _lastName(m[1]) + ' ' + m[2] + '-yd TD catch';
  if ((m = t.match(/^(.+?) (\d+) Ya?r?ds? (?:Run|Rush)/i))) return _lastName(m[1]) + ' ' + m[2] + '-yd TD run';
  if ((m = t.match(/^(.+?) (\d+) Ya?r?ds? Interception Return/i))) return _lastName(m[1]) + ' pick-six';
  if ((m = t.match(/^(.+?) (\d+) Ya?r?ds? Fumble Return/i))) return _lastName(m[1]) + ' fumble-return TD';
  if (/safety/i.test(t)) return 'Safety';
  return (p.type && p.type.text) || 'Score';
}
// v7.33.0: the down & distance stays up through a timeout. While the clock
// is stopped ESPN's situation often has no down at all (down 0 or -1, no
// texts), and the screen went blank until the next snap. When that happens
// the answer is read off the plays instead: a timeout's own start/end if it
// carries a down, otherwise where the last real play left the ball (a punt's
// or a kickoff's end is the other team's 1st & 10). After a score there is
// no down to show — `next` says what's coming (Kickoff, Extra point).
function _fbIsStop(p) {
  var t = String(((p && p.type && p.type.text) || '') + ' ' + ((p && p.text) || ''));
  return /timeout|two[- ]minute warning/i.test(t);
}
function _fbCleanDD(t) { t = String(t || '').trim(); return (!t || /^&/.test(t)) ? null : t; } // ESPN's "& Goal" for a timeout isn't a down
function _fbPendingSpot(drive) {
  var plays = (drive && drive.plays) || [];
  var ok = function (pt) { return !!(pt && _fbDown(pt.down) != null && pt.possessionText); };
  for (var i = plays.length - 1; i >= 0; i--) {
    var p = plays[i] || {}, e = p.end || p.start;
    if (_fbIsStop(p)) {
      if (ok(e)) return { pt: e, play: p };
      if (i === 0) {
        // a new drive that opens with a timeout: 1st & 10 where the drive starts
        var ds = drive.start && (drive.start.text || drive.start.possessionText);
        if (ds && /^([A-Z]{1,4}\s+\d{1,2}|50)$/.test(String(ds))) return { pt: { down: 1, distance: 10, possessionText: String(ds) }, play: null };
      }
      continue;
    }
    var txt = String(((p.type && p.type.text) || '') + ' ' + (p.text || ''));
    if (p.scoringPlay) {
      if (/safety/i.test(txt)) return { next: 'Free kick' };
      if (/touchdown/i.test(txt) && !/extra point|two-point|2-point|conversion|\(kick|kick\)|pat\b/i.test(txt)) return { next: 'Extra point' };
      return { next: 'Kickoff' };
    }
    return ok(p.end) ? { pt: p.end, play: p } : {};
  }
  return {};
}
function _fbSituation(data, comp, away, home) {
  var sit = (comp && comp.situation) || data.situation || null;
  var drive = data.drives && data.drives.current;
  var last = drive && drive.plays && drive.plays.length ? drive.plays[drive.plays.length - 1] : null;
  var start = (last && (last.end || last.start)) || {};
  var down = sit && sit.down != null ? sit.down : start.down;
  var dist = sit && sit.distance != null ? sit.distance : start.distance;
  var posText = (sit && sit.possessionText) || start.possessionText || null;
  var ddText = _fbCleanDD((sit && (sit.downDistanceText || sit.shortDownDistanceText)) || start.downDistanceText);
  var possId = sit && sit.possession ? String(sit.possession) : (drive && drive.team ? String(drive.team.id) : null);
  var possSide = possId ? (possId === String(home.id) ? 'h' : (possId === String(away.id) ? 'a' : null)) : null;
  if (!possSide && drive && drive.team && drive.team.abbreviation) possSide = drive.team.abbreviation === home.abbr ? 'h' : 'a';
  var held = false, next = null;
  if (_fbDown(down) == null && drive) {
    var pend = _fbPendingSpot(drive);
    if (pend.next) { next = pend.next; ddText = null; }
    else if (pend.pt) {
      down = pend.pt.down; dist = pend.pt.distance; posText = pend.pt.possessionText;
      ddText = _fbCleanDD(pend.pt.downDistanceText || pend.pt.shortDownDistanceText) || _fbDownText(down, dist);
      if (ddText && !/\sat\s/i.test(ddText) && posText) ddText += ' at ' + posText; // same shape as ESPN's own "3rd & 5 at SEA 25"
      held = true;
      // whose ball it is there: the spot says so when it can (after a punt it's the other team's)
      var tid = pend.pt.team && pend.pt.team.id != null ? String(pend.pt.team.id) : null;
      if (tid === String(home.id)) possSide = 'h';
      else if (tid === String(away.id)) possSide = 'a';
    } else ddText = null;
  }
  // After a punt, a pick or a missed kick ESPN keeps the old drive — and its
  // team — as the current one until the next snap, while the down already
  // reads the other team's 1st & 10 (seen live: "1st & 10 at SEA 9" with
  // San Francisco still shown holding the ball and the first-down line at
  // the goal line). The ball belongs to the other side there.
  var driveSide = drive && drive.team ? (String(drive.team.id) === String(home.id) ? 'h' : (String(drive.team.id) === String(away.id) ? 'a' : (drive.team.abbreviation === home.abbr ? 'h' : (drive.team.abbreviation === away.abbr ? 'a' : null)))) : null;
  if (driveSide && possSide === driveSide && _fbDown(down) === 1) {
    var dps = (drive && drive.plays) || [], li = dps.length - 1;
    while (li >= 0 && _fbIsStop(dps[li])) li--;
    var lr = li >= 0 ? dps[li] : null;
    var lrType = lr ? String((lr.type && lr.type.text) || '') : '';
    if (lr && /punt|field goal missed|missed field goal|blocked field goal|intercept|fumble recovery \(opponent\)/i.test(lrType) && !/muff/i.test(String(lr.text || ''))) possSide = driveSide === 'h' ? 'a' : 'h';
  }
  if (down == null && !posText && !next) return null;
  // Absolute ball spot, 0 = home goal line (left), 100 = away goal line (right)
  var spot = null;
  var pm = posText && String(posText).match(/^([A-Z]{1,4})\s+(\d{1,2})$/);
  if (pm && possSide) {
    var possAbbr = possSide === 'h' ? home.abbr : away.abbr;
    var fromOwn = pm[1] === possAbbr ? Number(pm[2]) : 100 - Number(pm[2]);
    spot = possSide === 'h' ? fromOwn : 100 - fromOwn;
  } else if (/^50$|midfield/i.test(String(posText || ''))) {
    spot = 50;
  }
  var driveStart = null;
  var fp = drive && drive.plays && drive.plays[0] && drive.plays[0].start;
  var dm = fp && fp.possessionText && String(fp.possessionText).match(/^([A-Z]{1,4})\s+(\d{1,2})$/);
  if (dm && possSide) {
    var pa = possSide === 'h' ? home.abbr : away.abbr;
    var own = dm[1] === pa ? Number(dm[2]) : 100 - Number(dm[2]);
    driveStart = possSide === 'h' ? own : 100 - own;
  }
  var dir = possSide === 'h' ? 1 : -1;
  var drivePlays = _fbDriveChart(drive, away, home, possSide);
  return {
    drivePlays: drivePlays,
    downText: ddText || _fbDownText(down, dist) || '',
    held: held,
    next: next,
    posText: posText,
    possSide: possSide,
    spot: spot,
    firstDown: (spot != null && dist != null && !/goal/i.test(ddText || '')) ? Math.max(0, Math.min(100, spot + dir * Number(dist))) : null,
    driveStart: driveStart,
    driveText: drive ? (drive.description || null) : null,
    lastPlay: _fbLastPlay(drive),
    timeoutsA: sit && sit.awayTimeouts != null ? sit.awayTimeouts : null,
    timeoutsH: sit && sit.homeTimeouts != null ? sit.homeTimeouts : null,
    redZone: !!(sit && sit.isRedZone)
  };
}
// Every play of the current drive as a bar on the field (v7.3.1): where it
// started and ended, in the same frame as `spot` (0 = home goal line), and
// whether it was a run, a pass, a kick or a penalty. Timeouts, kickoffs and
// period breaks don't move the ball and are left out.
function _fbSpotOf(pt, drive, away, home, possSide) {
  if (!pt) return null;
  var side = possSide;
  if (pt.team && pt.team.id != null && drive && drive.team && String(pt.team.id) !== String(drive.team.id)) {
    side = String(pt.team.id) === String(home.id) ? 'h' : (String(pt.team.id) === String(away.id) ? 'a' : side);
  }
  if (!side) return null;
  var fromOwn = null;
  if (pt.yardsToEndzone != null && isFinite(Number(pt.yardsToEndzone))) fromOwn = 100 - Number(pt.yardsToEndzone);
  else {
    var m = pt.possessionText && String(pt.possessionText).match(/^([A-Z]{1,4})\s+(\d{1,2})$/);
    if (m) { var ab = side === 'h' ? home.abbr : away.abbr; fromOwn = m[1] === ab ? Number(m[2]) : 100 - Number(m[2]); }
    else if (/^50$|midfield/i.test(String(pt.possessionText || ''))) fromOwn = 50;
  }
  if (fromOwn == null || fromOwn < 0 || fromOwn > 100) return null;
  return side === 'h' ? fromOwn : 100 - fromOwn;
}
function _fbDriveChart(drive, away, home, possSide) {
  if (!drive || !drive.plays || !possSide) return [];
  var out = [];
  drive.plays.forEach(function (p) {
    var t = String((p.type && p.type.text) || '') + ' ' + String(p.text || '');
    if (/timeout|end (of )?(period|quarter|half|game)|two-minute|kickoff/i.test(t)) return;
    var k = /penalty/i.test(String((p.type && p.type.text) || '')) ? 'pen'
      : /pass|sack|intercept/i.test(t) ? 'pass'
      : /punt|field goal|extra point/i.test(t) ? 'kick'
      : /rush|run|scramble|kneel/i.test(t) ? 'run' : null;
    if (!k) return;
    var s0 = _fbSpotOf(p.start, drive, away, home, possSide);
    var s1 = _fbSpotOf(p.end, drive, away, home, possSide);
    if (s0 == null) return;
    if (s1 == null) s1 = s0;
    var y = p.statYardage != null && isFinite(Number(p.statYardage)) ? Number(p.statYardage) : null;
    // v7.3.2: id + text so each play can be animated and replayed
    out.push({ id: p.id != null ? String(p.id) : null, s: s0, e: s1, k: k, y: y, inc: /incomplet/i.test(t), text: String(p.text || '').slice(0, 240) });
  });
  return out.slice(-12);
}
function _fbDrive(data, sport) {
  var drive = data.drives && data.drives.current;
  if (!drive) return null;
  var plays = (drive.plays || []).slice(-4).reverse().map(function (p) {
    var st = p.start || {};
    return { id: p.id != null ? String(p.id) : null, tag: _fbCleanDD(st.shortDownDistanceText || st.downDistanceText) || _gcPeriodTag(sport, p.period && p.period.number), text: p.text || '', scoring: !!p.scoringPlay };
  }).filter(function (p) { return p.text; });
  return { team: drive.team ? (drive.team.abbreviation || drive.team.shortDisplayName) : null, summary: drive.description || null, plays: plays };
}
// ── FOOTBALL AT A GLANCE (v7.34.0) ───────────────────────────────────────
// What the cards at the bottom of the live cheat sheet need and the trimmed
// box score can't give (it keeps eight rows and five columns a section):
// each side's quarterback, rushing yards, sacks, longest run or catch, top
// three tacklers and kicker — read off ESPN's full player box score, by
// column label (C/ATT, YDS, LONG, TOT, SACKS, TFL, PD, FG, XP, PTS; seen
// live 2026-10-11). Anything missing is left null and the card skips it.
function _fbGlance(data, away, home) {
  var out = { a: null, h: null };
  ((data.boxscore && data.boxscore.players) || []).forEach(function (tp) {
    var tid = tp.team && String(tp.team.id);
    var side = tid === String(home.id) ? 'h' : (tid === String(away.id) ? 'a' : null);
    if (!side) return;
    var cat = function (name) { return (tp.statistics || []).filter(function (x) { return x.name === name; })[0] || null; };
    var at = function (st, label) { return st ? (st.labels || []).indexOf(label) : -1; };
    var cell = function (st, row, label) { var i = at(st, label); return i === -1 || !row ? null : (row.stats || [])[i]; };
    var num = function (v) { var n = _num(v); return n == null || !isFinite(n) ? null : n; };
    var who = function (row) { var p = _gcPlayer(row && row.athlete); return { name: p.name, id: p.id }; };
    var S = { qb: null, rush: null, sacks: null, long: null, def: [], kick: null };
    var pass = cat('passing'), rush = cat('rushing'), rec = cat('receiving'), def = cat('defensive'), kick = cat('kicking');
    if (pass && (pass.athletes || []).length) {
      // the passer with the most attempts (a trick-play throw isn't the quarterback)
      var best = null;
      pass.athletes.forEach(function (r) {
        var ca = String(cell(pass, r, 'C/ATT') || '').match(/^(\d+)\s*\/\s*(\d+)$/);
        var att = ca ? Number(ca[2]) : 0;
        if (!best || att > best.att) best = { r: r, cmp: ca ? Number(ca[1]) : null, att: ca ? att : null };
      });
      if (best) S.qb = Object.assign(who(best.r), { cmp: best.cmp, att: best.att, yds: num(cell(pass, best.r, 'YDS')), avg: cell(pass, best.r, 'AVG') || null, td: num(cell(pass, best.r, 'TD')), int: num(cell(pass, best.r, 'INT')) });
    }
    if (rush) {
      var ti = at(rush, 'YDS');
      var tot = ti !== -1 && rush.totals ? num(rush.totals[ti]) : null;
      if (tot == null && (rush.athletes || []).length) { tot = 0; rush.athletes.forEach(function (r) { tot += num(cell(rush, r, 'YDS')) || 0; }); }
      S.rush = tot;
    }
    [[rush, 'run'], [rec, 'catch']].forEach(function (pair) {
      var st = pair[0];
      ((st && st.athletes) || []).forEach(function (r) {
        var lg = num(cell(st, r, 'LONG'));
        if (lg != null && lg > 0 && (!S.long || lg > S.long.yds)) S.long = Object.assign(who(r), { yds: lg, kind: pair[1] });
      });
    });
    if (def && (def.athletes || []).length) {
      var sk = 0, any = false;
      def.athletes.forEach(function (r) { var v = num(cell(def, r, 'SACKS')); if (v != null) { sk += v; any = true; } });
      if (any) S.sacks = Math.round(sk * 10) / 10;
      S.def = def.athletes.map(function (r) {
        return Object.assign(who(r), { tkl: num(cell(def, r, 'TOT')), solo: num(cell(def, r, 'SOLO')), sack: num(cell(def, r, 'SACKS')), tfl: num(cell(def, r, 'TFL')), pd: num(cell(def, r, 'PD')) });
      }).filter(function (d) { return d.name && d.tkl != null; }).sort(function (x, y) { return y.tkl - x.tkl || (y.sack || 0) - (x.sack || 0); }).slice(0, 3);
    }
    if (kick && (kick.athletes || []).length) {
      var k = kick.athletes[0];
      S.kick = Object.assign(who(k), { fg: cell(kick, k, 'FG') || null, long: num(cell(kick, k, 'LONG')), xp: cell(kick, k, 'XP') || null, pts: num(cell(kick, k, 'PTS')) });
    }
    out[side] = S;
  });
  return (out.a || out.h) ? out : null;
}
function _fbBox(data) {
  var groups = [['passing', 'Passing'], ['rushing', 'Rushing'], ['receiving', 'Receiving'], ['defensive', 'Defense'], ['kicking', 'Kicking']];
  var out = {};
  ((data.boxscore && data.boxscore.players) || []).forEach(function (tp) {
    var tid = tp.team && String(tp.team.id);
    var sections = [];
    groups.forEach(function (g) {
      var st = (tp.statistics || []).filter(function (s) { return s.name === g[0]; })[0];
      if (!st || !(st.athletes || []).length) return;
      var n = Math.min((st.labels || []).length, 5);
      sections.push({
        title: g[1],
        cols: (st.labels || []).slice(0, n),
        rows: st.athletes.slice(0, 8).map(function (a) {
          var p = _gcPlayer(a.athlete);
          return { name: p.name, id: p.id, num: p.num, pos: null, cells: (a.stats || []).slice(0, n), sub: false };
        })
      });
    });
    out[tid] = { sections: sections };
  });
  return out;
}

// ── Basketball
function _bbSecs(clock) {
  var s = String(clock || '');
  var m = s.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  var n = Number(s);
  return isNaN(n) ? null : n;
}
function _bbShot(text) {
  var t = String(text || '');
  if (/three point|3-pt|three-point/i.test(t)) return '3-pointer';
  if (/dunk/i.test(t)) return 'dunk';
  if (/layup/i.test(t)) return 'layup';
  if (/free throw/i.test(t)) return 'free throw';
  if (/hook/i.test(t)) return 'hook shot';
  if (/alley/i.test(t)) return 'alley-oop';
  return 'bucket';
}
// ── v7.46.0: the live court. Every shot's spot (ESPN's coordinate: x across the
// floor 0–50 ft, y = feet out from the basket; FTs and dead balls carry a
// sentinel), the newest play, and the possession/shot-clock reset worked out
// from the play-by-play — ESPN sends no shot clock, so the app counts down
// from the last reset (24 on a change of possession or a score, 14 after an
// offensive rebound) against the game clock.
// v7.91.0: college — 30 and 20, 20-minute halves (BB_RULES).
function _bbCoord(p) {
  var c = p && p.coordinate;
  if (!c || c.x == null || c.y == null) return null;
  var x = Number(c.x), y = Number(c.y);
  if (!isFinite(x) || !isFinite(y) || x < -5 || x > 55 || y < -10 || y > 60) return null;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}
function _bbPlayKind(p) {
  var t = String((p.type && p.type.text) || '') + ' ' + String(p.text || '');
  if (/free throw/i.test(t)) return 'ft';
  if (p.shootingPlay) return 'shot';
  if (/offensive rebound/i.test(t)) return 'oreb';
  if (/defensive rebound/i.test(t)) return 'dreb';
  if (/\brebound\b/i.test(t)) return 'reb';
  // a steal is logged on the team that lost the ball ("X bad pass turnover (Y steals)")
  if (/turnover|traveling|double dribble|out of bounds|\bsteals?\b/i.test(t)) return 'to';
  if (/\bblock/i.test(t)) return 'block';
  if (/timeout/i.test(t)) return 'timeout';
  if (/jump ?ball/i.test(t)) return 'jump';
  if (/\bfoul\b/i.test(t)) return 'foul';
  if (/end of|start of|end period|start period/i.test(t)) return 'period';
  return 'other';
}
function _bbCourt(data, away, home, league) {
  var R = _bbRules(league, data), SC = R.shot, OR = R.oreb;
  var raw = (data.plays || []).filter(function (p) { return p && p.text; });
  var sideOf = function (p) { var id = p.team && String(p.team.id); return id === String(home.id) ? 'h' : (id === String(away.id) ? 'a' : null); };
  var other = function (s) { return s === 'h' ? 'a' : (s === 'a' ? 'h' : null); };
  var shots = [];
  var poss = null, resetVal = SC, resetClock = null, resetPeriod = null;
  var last = null, lastShot = null, scLast = null, scLastShot = null;
  var periodSecs = R.per;
  // v7.55.0: timeouts used and team fouls this period (for the arena board),
  // plus the timeout in progress — the newest timeout play with nothing but
  // substitutions and the like logged after it
  // v7.91.0: college's team fouls run for the whole half, and overtime carries
  // on the second half's count; its player-control fouls count too
  var tmo = { a: 0, h: 0 }, fouls = { a: 0, h: 0 }, foulsPer = null, foulsGrp = null, curTmo = null;
  raw.forEach(function (p) {
    var kind = _bbPlayKind(p), side = sideOf(p), per = (p.period && p.period.number) || 0, clk = p.clock && p.clock.displayValue;
    var secs = _bbSecs(clk);
    if (per !== resetPeriod) { resetPeriod = per; resetVal = SC; resetClock = per > R.reg ? R.ot : periodSecs; }
    var grp = R.carry ? Math.min(per, R.reg) : per;
    if (grp !== foulsGrp) { foulsGrp = grp; fouls = { a: 0, h: 0 }; }
    foulsPer = per;
    if (kind === 'foul' && side && !(R.offFouls ? /technical/i : /offensive|technical|charge/i).test(String(p.text || ''))) fouls[side]++;
    if (kind === 'timeout') {
      if (side) tmo[side]++;
      var tt = String(p.text || '');
      curTmo = { side: side, text: tt, kind: /official|tv|media/i.test(tt) ? 'official' : /20|short/i.test(tt) ? 'short' : 'full', n: side ? tmo[side] : null,
        period: per, clock: clk || null, as: p.awayScore != null ? Number(p.awayScore) : null, hs: p.homeScore != null ? Number(p.homeScore) : null, id: String(p.id || '') };
    } else if (curTmo && !/enters the game|substitution|review|challenge|delay|instant replay/i.test(String(p.text || ''))) curTmo = null;
    // the shot clock as this play happened (before it resets anything)
    var scNow = (secs != null && resetClock != null) ? Math.max(0, Math.min(resetVal, resetVal - (resetClock - secs), secs)) : null;
    var reset = function (s, v) { poss = s; resetVal = v; resetClock = secs != null ? secs : resetClock; };
    if (kind === 'shot') {
      var c = _bbCoord(p);
      var made = !!p.scoringPlay;
      var pts = p.scoreValue != null ? Number(p.scoreValue) : (p.pointsAttempted != null ? Number(p.pointsAttempted) : (/three/i.test(p.text) ? 3 : 2));
      if (c) shots.push({ x: c.x, y: c.y, s: side, m: made ? 1 : 0, p: pts, q: per, id: String(p.id || '') });
      if (side) poss = side;
      if (made) reset(other(side), SC);
      lastShot = p; scLastShot = scNow;
    } else if (kind === 'ft') {
      // the last free throw of a trip: made → other team's ball; missed → live rebound
      var ofm = String(p.text || '').match(/(\d) of (\d)/);
      var lastOf = !ofm || ofm[1] === ofm[2];
      if (lastOf && p.scoringPlay) reset(other(side), SC);
      else if (side) poss = side;
    } else if (kind === 'dreb') reset(side, SC);
    else if (kind === 'oreb') reset(side, OR);
    else if (kind === 'reb') { if (side && side !== poss) reset(side, SC); else if (side) reset(side, OR); }
    else if (kind === 'to') reset(other(side), SC);
    else if (kind === 'jump' && side) reset(side, SC);
    last = p; scLast = scNow;
  });
  var mk = function (pl, sc) {
    if (!pl) return null;
    var k = _bbPlayKind(pl), c2 = _bbCoord(pl), t = String(pl.text || '');
    var dm = t.match(/(\d+)-foot/i);
    var as = t.match(/\(([^)]+?) assists\)/i);
    var who = t.match(/^(.+?) (makes|misses|made|missed|dunks|lays|hits|blocks|steals|offensive|defensive|bad|lost|traveling|out of)/i);
    var blk = t.match(/^(.+?) blocks (.+?) ?'s /i);
    var stl = t.match(/\(([^)]+?) steals\)/i);
    return {
      id: String(pl.id || ''), kind: k, text: t, type: (pl.type && pl.type.text) || '', side: sideOf(pl),
      made: !!pl.scoringPlay, pts: pl.scoreValue != null ? Number(pl.scoreValue) : 0,
      x: c2 ? c2.x : null, y: c2 ? c2.y : null, ft: dm ? Number(dm[1]) : null, sc: sc,
      who: who ? _lastName(who[1]) : '', whoId: (pl.participants && pl.participants[0] && pl.participants[0].athlete && pl.participants[0].athlete.id) || null,
      blocker: blk ? _lastName(blk[1]) : '', shooter: blk ? _lastName(blk[2]) : '', stealer: stl ? _lastName(stl[1]) : '',
      assist: as ? _lastName(as[1]) : '', period: (pl.period && pl.period.number) || null, clock: (pl.clock && pl.clock.displayValue) || null,
      as: pl.awayScore != null ? Number(pl.awayScore) : null, hs: pl.homeScore != null ? Number(pl.homeScore) : null
    };
  };
  return { shots: shots, last: mk(last, scLast), lastShot: mk(lastShot, scLastShot), poss: poss, sc: { reset: resetVal, at: resetClock, period: resetPeriod }, periodSecs: periodSecs, ft: _bbFtTrip(raw, sideOf),
    timeouts: tmo, fouls: fouls, foulsPeriod: foulsPer, timeout: curTmo, // v7.55.0
    reg: R.reg, shotSecs: SC, otSecs: R.ot }; // v7.91.0
}
// v7.50.0: the free-throw trip in progress (or just finished): who's at the
// line, how many he gets, and each one's result so far. Walked back from
// the newest play over the trip's free throws and whatever the log slips
// between them (substitutions, timeouts, the foul). "1 of 2" / "2 of 2"
// from ESPN's text; a technical or a flagrant with no "of" is one shot.
function _bbFtTrip(raw, sideOf) {
  var trip = [], i = raw.length - 1, shooter = null, total = null;
  var isFt = function (p) { return _bbPlayKind(p) === 'ft'; };
  var skip = function (p) { var k = _bbPlayKind(p); return k === 'timeout' || k === 'foul' || k === 'other' || /enters the game|substitution|review|challenge|delay|instant replay/i.test(String(p.text || '')); };
  // the newest play must be a free throw (allowing a sub or timeout after it)
  var j = i; while (j >= 0 && !isFt(raw[j]) && skip(raw[j])) j--;
  if (j < 0 || !isFt(raw[j])) return null;
  for (var k = j; k >= 0; k--) {
    var p = raw[k];
    if (isFt(p)) {
      var t = String(p.text || ''), who = (t.match(/^(.+?) (makes|misses|made|missed)/i) || [])[1] || '';
      var of = t.match(/(\d) of (\d)/);
      var n = of ? Number(of[2]) : 1, idx = of ? Number(of[1]) : 1;
      if (shooter == null) { shooter = who; total = n; }
      else if (who !== shooter || n !== total) break;
      trip.unshift({ idx: idx, made: !!p.scoringPlay, id: String(p.id || '') });
      if (idx === 1) break;
    } else if (!skip(p)) break;
  }
  if (!trip.length) return null;
  var first = raw[j];
  for (var q = j; q >= 0; q--) { if (isFt(raw[q]) && String(raw[q].id || '') === trip[0].id) { first = raw[q]; break; } }
  var last = raw[j], lt = String(last.text || '');
  var kind = /technical/i.test(lt) ? 'Technical' : /flagrant/i.test(lt) ? 'Flagrant' : /clear path/i.test(lt) ? 'Clear path' : /and one|and-one/i.test(lt) ? 'And one' : '';
  // "and one": a single free throw right after that shooter's made basket
  if (!kind && total === 1 && trip.length === 1) {
    for (var r = j - 1; r >= 0 && r >= j - 4; r--) { var pr = raw[r]; if (_bbPlayKind(pr) === 'shot') { if (pr.scoringPlay && new RegExp('^' + shooter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(String(pr.text || ''))) kind = 'And one'; break; } }
  }
  return { id: trip[0].id, who: _lastName(shooter), whoFull: shooter, whoId: (last.participants && last.participants[0] && last.participants[0].athlete && last.participants[0].athlete.id) || null,
    side: sideOf(last), n: total, results: trip.map(function (x) { return x.made; }), shot: trip[trip.length - 1].idx, done: trip[trip.length - 1].idx >= total, kind: kind,
    period: (last.period && last.period.number) || null, clock: (last.clock && last.clock.displayValue) || null,
    as: last.awayScore != null ? Number(last.awayScore) : null, hs: last.homeScore != null ? Number(last.homeScore) : null };
}

// v7.50.0: ESPN's scoreboard for the day refreshes a few seconds ahead of
// the summary the gamecast is built from (the NBA's own cdn.nba.com feed
// answers Vercel with a 403). For a live basketball game the score, period
// and clock come from the scoreboard's event when it answers in time.
// Fails soft: nothing changes.
var _sbLiveCache = {};
async function _nbaLiveOverlay(model, path, eventId) {
  model._nbaDbg = '';
  try {
    var now = Date.now();
    var day = new Date(now - 7 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
    var key = path + ':' + day, c = _sbLiveCache[key];
    if (!c || now - c.at > 1500) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, 1800) : null;
      var r = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?dates=' + day, ctrl ? { signal: ctrl.signal } : undefined);
      if (tm) clearTimeout(tm);
      if (!r.ok) { model._nbaDbg = 'http ' + r.status; return; }
      c = _sbLiveCache[key] = { at: now, data: await r.json() };
    }
    var ev = ((c.data && c.data.events) || []).filter(function (e) { return String(e.id) === String(eventId); })[0];
    var comp = ev && ev.competitions && ev.competitions[0];
    if (!comp) { model._nbaDbg = 'no event'; return; }
    var st = comp.status || ev.status || {};
    if (!st.type || st.type.state !== 'in') { model._nbaDbg = 'state ' + (st.type && st.type.state); return; }
    (comp.competitors || []).forEach(function (t) {
      var side = t.homeAway === 'home' ? 'home' : 'away';
      if (t.score != null && model[side]) model[side].score = Number(t.score);
    });
    if (st.period) model.period = st.period;
    if (st.displayClock) model.clock = st.displayClock;
    model.fast = { src: 'espn-sb', at: now };
  } catch (e) { model._nbaDbg = 'err ' + (e && e.message); }
}
function _bbShooter(text) {
  var m = String(text || '').match(/^(.+?) (makes|made|dunks|lays|hits)/i);
  return m ? _lastName(m[1]) : '';
}
function _bbAnalyze(data, away, home, league) {
  var R = _bbRules(league, data), REG = R.reg; // v7.91.0: "late" is the last period of regulation, whichever it is
  var raw = (data.plays || []).filter(function (p) { return p && p.text; });
  var scoring = raw.filter(function (p) { return p.scoringPlay && p.awayScore != null && p.homeScore != null; });
  var sideOf = function (p) { var id = p.team && String(p.team.id); return id === String(home.id) ? 'h' : (id === String(away.id) ? 'a' : null); };
  var moments = {};
  var add = function (p, reason, prio) {
    var key = p.id || p.sequenceNumber || (p.period && p.period.number) + '-' + (p.clock && p.clock.displayValue) + '-' + p.text;
    if (moments[key] && moments[key].prio >= prio) return;
    moments[key] = { p: p, reason: reason, prio: prio };
  };
  var prevA = 0, prevH = 0, leadChanges = 0, prevLeader = 0;
  var runSide = null, runPts = 0, runLast = null;
  var closeRun = function () {
    if (runLast && runPts >= 8) add(runLast, 'Caps a ' + runPts + '–0 run', 2);
  };
  scoring.forEach(function (p) {
    var a = Number(p.awayScore), h = Number(p.homeScore);
    var side = sideOf(p) || (a > prevA ? 'a' : 'h');
    var pts = side === 'a' ? a - prevA : h - prevH;
    var leader = a > h ? -1 : (h > a ? 1 : 0);
    var per = (p.period && p.period.number) || 0;
    var secs = _bbSecs(p.clock && p.clock.displayValue);
    if (leader !== 0 && prevLeader !== 0 && leader !== prevLeader) leadChanges++;
    var late = per >= REG && secs != null && secs <= 300;
    if (late && leader !== prevLeader) add(p, leader === 0 ? 'Ties it with ' + p.clock.displayValue + ' left' : 'Go-ahead with ' + p.clock.displayValue + ' left', 3);
    if (secs != null && secs <= 1.5 && pts > 0) add(p, 'Beats the buzzer', 4);
    if (pts === 3 && per >= REG && secs != null && secs <= 120 && Math.abs(a - h) <= 5) add(p, 'Clutch three with ' + p.clock.displayValue + ' left', 2);
    if (side === runSide) { runPts += pts; runLast = p; }
    else { closeRun(); runSide = side; runPts = pts; runLast = p; }
    if (leader !== 0) prevLeader = leader;
    prevA = a; prevH = h;
  });
  closeRun();
  var momentList = Object.keys(moments).map(function (k) { return moments[k]; })
    .sort(function (x, y) { return scoring.indexOf(x.p) - scoring.indexOf(y.p); })
    .slice(-10)
    .map(function (m) {
      var p = m.p;
      var shooter = _bbShooter(p.text);
      return {
        tag: _gcPeriodTag('basketball', p.period && p.period.number, REG), side: sideOf(p),
        time: (p.clock && p.clock.displayValue) || '', head: (shooter ? shooter + ' ' : '') + _bbShot(p.text),
        sub: m.reason, as: Number(p.awayScore), hs: Number(p.homeScore), id: String(p.id || ''), text: p.text || '' // v7.62.0
      };
    });
  // Every scoring play + block, newest first
  var feed = raw.filter(function (p) { return p.scoringPlay || /\bblocks?\b/i.test(p.text); }).slice(-150).reverse().map(function (p) {
    var isBlock = !p.scoringPlay;
    return {
      tag: _gcPeriodTag('basketball', p.period && p.period.number, REG), time: (p.clock && p.clock.displayValue) || '',
      side: sideOf(p), text: p.text, kind: isBlock ? 'block' : 'score',
      pts: p.scoreValue != null ? Number(p.scoreValue) : null,
      as: isBlock ? null : Number(p.awayScore), hs: isBlock ? null : Number(p.homeScore),
      id: String(p.id || '') // v7.55.3: keys the play's reactions
    };
  });
  // Momentum — points over the last 8 scoring plays
  var tail = scoring.slice(-9);
  var momA = 0, momH = 0;
  for (var i = 1; i < tail.length; i++) {
    momA += Number(tail[i].awayScore) - Number(tail[i - 1].awayScore);
    momH += Number(tail[i].homeScore) - Number(tail[i - 1].homeScore);
  }
  return { moments: momentList, feed: feed, leadChanges: leadChanges, momA: momA, momH: momH, hasPlays: raw.length > 0, run: _bbRun(scoring) };
}
// v7.53.0: the run in progress — unanswered points by one side since the
// other last scored (8+ counts), or a lopsided stretch (10+ while the other
// side scored once). `since` is the clock of the run's first basket.
// v7.59.0: one basketball game's glance for Multi view (see mode=glance)
function _bbGlance(data, league) {
  if (!BASKETBALL_LEAGUES[league]) return null;
  var header = data.header || {}, comp = (header.competitions && header.competitions[0]) || {};
  var cs = comp.competitors || [];
  var awayC = cs.filter(function (c) { return c.homeAway === 'away'; })[0] || {}, homeC = cs.filter(function (c) { return c.homeAway === 'home'; })[0] || {};
  var away = _gcSide(awayC), home = _gcSide(homeC);
  var court = _bbCourt(data, away, home, league);
  var raw = (data.plays || []).filter(function (p) { return p && p.text; });
  var scoring = raw.filter(function (p) { return p.scoringPlay && p.awayScore != null && p.homeScore != null; });
  var run = null;
  try { run = _bbRun(scoring); } catch (e) {}
  var st = comp.status || {};
  return { poss: court.poss, sc: court.sc, periodSecs: court.periodSecs, reg: court.reg, shotSecs: court.shotSecs, otSecs: court.otSecs, period: st.period || null, clock: st.displayClock || null, // v7.91.0
    last: court.last ? { text: court.last.text, side: court.last.side, made: court.last.made, pts: court.last.pts, ft: court.last.ft, who: court.last.who } : null,
    run: run ? { side: run.side, pts: run.pts, opp: run.opp } : null, fouls: court.fouls, timeouts: court.timeouts, ft: court.ft || null };
}
function _bbRun(scoring) {
  if (!scoring.length) return null;
  var n = scoring.length, last = scoring[n - 1];
  var dA = function (i) { return Number(scoring[i].awayScore) - (i ? Number(scoring[i - 1].awayScore) : 0); };
  var dH = function (i) { return Number(scoring[i].homeScore) - (i ? Number(scoring[i - 1].homeScore) : 0); };
  var side = dA(n - 1) > 0 ? 'a' : dH(n - 1) > 0 ? 'h' : null;
  if (!side) return null;
  var mine = side === 'a' ? dA : dH, theirs = side === 'a' ? dH : dA;
  // walk back: unanswered points first; then allow one answer and keep
  // going if the stretch beyond it reaches 10+
  var pts = 0, i = n - 1;
  while (i >= 0 && theirs(i) === 0) { pts += mine(i); i--; }
  var start = i + 1, opp = 0;
  if (i >= 0) {
    var j = i - 1, pts2 = pts, ans = theirs(i);
    while (j >= 0 && theirs(j) === 0) { pts2 += mine(j); j--; }
    if (pts2 >= 10 && pts2 - pts > 0) { pts = pts2; opp = ans; start = j + 1; }
  }
  if (pts < 8 || (opp > 0 && pts < 10)) return null;
  var first = scoring[start];
  return { side: side, pts: pts, opp: opp, since: (first.clock && first.clock.displayValue) || null, sincePeriod: (first.period && first.period.number) || null, period: (last.period && last.period.number) || null };
}
// v7.55.0: the team numbers the arena board shows (assists, boards, steals,
// blocks, turnovers, points off turnovers, points in the paint, the shooting
// splits) and the Four Factors computed from the raw makes and attempts:
// eFG% = (FGM + .5·3PM) / FGA · TO% = TO / (FGA + .44·FTA + TO) ·
// OREB% = OREB / (OREB + opponent DREB) · FT rate = FTA / FGA
function _bbBoard(data, away, home) {
  var teams = (data.boxscore && data.boxscore.teams) || [];
  var split = function (txt) { var m = String(txt || '').match(/^(\d+)\s*[-\/]\s*(\d+)$/); return m ? [Number(m[1]), Number(m[2])] : null; };
  var one = function (id) {
    var g = function (names) { return _gcTeamStat(teams, id, names); };
    var fg = split(g(['fieldGoalsMade-fieldGoalsAttempted', 'FG'])) || [null, null];
    var tp = split(g(['threePointFieldGoalsMade-threePointFieldGoalsAttempted', '3PT'])) || [null, null];
    var ft = split(g(['freeThrowsMade-freeThrowsAttempted', 'FT'])) || [null, null];
    var n = function (names) { return _num(g(names)); };
    var o = { fgm: fg[0], fga: fg[1], tpm: tp[0], tpa: tp[1], ftm: ft[0], fta: ft[1],
      ast: n(['assists', 'AST']), oreb: n(['offensiveRebounds', 'OREB']), dreb: n(['defensiveRebounds', 'DREB']), reb: n(['totalRebounds', 'REB']),
      stl: n(['steals', 'STL']), blk: n(['blocks', 'BLK']), to: n(['totalTurnovers', 'turnovers', 'TO']), pot: n(['turnoverPoints', 'Points Off Turnovers']),
      pitp: n(['pointsInPaint', 'Points in Paint']), fb: n(['fastBreakPoints', 'Fast Break Points']), fouls: n(['fouls', 'PF']), lead: n(['largestLead', 'Largest Lead']) };
    var pct = function (a, b) { return (a != null && b) ? Math.round(a / b * 1000) / 10 : null; };
    o.fgPct = pct(o.fgm, o.fga); o.tpPct = pct(o.tpm, o.tpa); o.ftPct = pct(o.ftm, o.fta);
    o.twoPct = (o.fgm != null && o.tpm != null) ? pct(o.fgm - o.tpm, o.fga - o.tpa) : null;
    o.efg = (o.fgm != null && o.tpm != null && o.fga) ? Math.round((o.fgm + .5 * o.tpm) / o.fga * 1000) / 10 : null;
    var possLike = (o.fga != null && o.fta != null && o.to != null) ? o.fga + .44 * o.fta + o.to : null;
    o.toPct = (possLike && o.to != null) ? Math.round(o.to / possLike * 1000) / 10 : null;
    o.ftRate = (o.fga && o.fta != null) ? Math.round(o.fta / o.fga * 1000) / 10 : null;
    return o;
  };
  var a = one(away.id), h = one(home.id);
  a.orebPct = (a.oreb != null && h.dreb != null && a.oreb + h.dreb) ? Math.round(a.oreb / (a.oreb + h.dreb) * 1000) / 10 : null;
  h.orebPct = (h.oreb != null && a.dreb != null && h.oreb + a.dreb) ? Math.round(h.oreb / (h.oreb + a.dreb) * 1000) / 10 : null;
  if (a.fga == null && h.fga == null && a.ast == null) return null;
  return { a: a, h: h };
}
function _bbBox(data, phase) {
  var want = ['MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG'];
  var out = {};
  ((data.boxscore && data.boxscore.players) || []).forEach(function (tp) {
    var tid = tp.team && String(tp.team.id);
    var st = (tp.statistics || [])[0];
    if (!st) return;
    var labels = st.labels || [];
    var idx = want.map(function (w) { return labels.indexOf(w); });
    var cols = want.filter(function (w, i) { return idx[i] !== -1; });
    var pfI = labels.indexOf('PF'), anyActive = (st.athletes || []).some(function (a) { return a.active === true; });
    var toRow = function (a) {
      var p = _gcPlayer(a.athlete);
      var dnp = a.didNotPlay || !(a.stats || []).length;
      // v7.96.1: before tip nobody has played yet, so no-stat rows stay blank instead of reading DNP
      var dnpTxt = (phase === 'pre' && !a.didNotPlay) ? '' : 'DNP';
      // v7.55.0: on the floor right now (ESPN's active flag; the starters when it isn't there) and personal fouls, for the arena board
      return { name: p.name, id: p.id, num: p.num || (a.jersey != null ? String(a.jersey) : null), pos: p.pos, cells: dnp ? cols.map(function (c, i) { return i === 0 ? dnpTxt : ''; }) : idx.filter(function (x) { return x !== -1; }).map(function (x) { return a.stats[x]; }), sub: false, dnp: dnp,
        on: anyActive ? (a.active === true ? 1 : 0) : null, pf: (!dnp && pfI >= 0) ? _num(a.stats[pfI]) : null };
    };
    var athletes = st.athletes || [];
    var starters = athletes.filter(function (a) { return a.starter; }).map(toRow);
    // v7.96.1: the whole bench — everyone who played, then everyone who hasn't (DNP)
    var benchAll = athletes.filter(function (a) { return !a.starter; }).map(toRow);
    var bench = benchAll.filter(function (r) { return !r.dnp; }).concat(benchAll.filter(function (r) { return r.dnp; }));
    var sections = [];
    if (starters.length) sections.push({ title: 'Starters', cols: cols, rows: starters });
    if (bench.length) sections.push({ title: 'Bench', cols: cols, rows: bench });
    if (!sections.length && athletes.length) sections.push({ title: 'Players', cols: cols, rows: athletes.map(toRow) });
    out[tid] = { sections: sections };
  });
  return out;
}

// ── Soccer
function _scStat(stats, names) {
  for (var i = 0; i < names.length; i++) {
    var s = (stats || []).filter(function (x) { return x.name === names[i] || x.abbreviation === names[i]; })[0];
    if (s) return s.displayValue != null ? String(s.displayValue) : (s.value != null ? String(s.value) : '');
  }
  return '0';
}
function _scEvents(data, away, home) {
  var goals = [], cards = [];
  var a = 0, h = 0;
  (data.keyEvents || []).forEach(function (e) {
    var type = String((e.type && (e.type.text || e.type.type)) || '');
    var side = e.team && (String(e.team.id) === String(home.id) || e.team.displayName === home.name) ? 'h' : 'a';
    var who = (e.participants && e.participants[0] && e.participants[0].athlete && e.participants[0].athlete.displayName) || '';
    var clock = (e.clock && e.clock.displayValue) || '';
    var isGoal = e.scoringPlay || (/goal/i.test(type) && !/disallow|no goal|kick/i.test(type));
    if (isGoal) {
      if (side === 'h') h++; else a++;
      var own = /own goal/i.test(type);
      var pen = /penalty/i.test(type);
      var assist = e.participants && e.participants[1] && e.participants[1].athlete ? 'Assist: ' + _lastName(e.participants[1].athlete.displayName) : '';
      goals.push({ tag: clock, side: side, time: '', head: (who ? _lastName(who) + ' ' : '') + (own ? 'own goal' : pen ? 'penalty' : 'goal'), sub: assist || e.text || '', as: a, hs: h, scorer: who, own: own });
    } else if (/red card/i.test(type)) {
      cards.push({ tag: clock, side: side, time: '', head: (who ? _lastName(who) + ' ' : '') + 'sent off', sub: 'Red card', as: a, hs: h, red: true });
    }
  });
  var all = goals.concat(cards).sort(function (x, y) { return (parseInt(x.tag, 10) || 0) - (parseInt(y.tag, 10) || 0); });
  return { goals: goals, highlights: all };
}
function _scBox(data) {
  var out = {};
  var cols = ['G', 'A', 'SH', 'ST', 'FC', 'YC'];
  (data.rosters || []).forEach(function (tr) {
    var tid = tr.team && String(tr.team.id);
    var toRow = function (r, isSub) {
      var p = _gcPlayer(r.athlete);
      var pos = (r.position && (r.position.abbreviation || r.position.displayName)) || p.pos;
      var s = r.stats || [];
      var gk = /^G(K)?$/.test(String(pos || ''));
      return {
        name: p.name, id: p.id, num: r.jersey != null && r.jersey !== '' ? String(r.jersey) : p.num, pos: pos, sub: isSub, gk: gk,
        cells: gk
          ? [_scStat(s, ['saves', 'SV']), _scStat(s, ['goalsConceded', 'GA']), '', '', _scStat(s, ['foulsCommitted', 'FC']), _scStat(s, ['yellowCards', 'YC'])]
          : [_scStat(s, ['totalGoals', 'G']), _scStat(s, ['goalAssists', 'A']), _scStat(s, ['totalShots', 'SH']), _scStat(s, ['shotsOnTarget', 'ST']), _scStat(s, ['foulsCommitted', 'FC']), _scStat(s, ['yellowCards', 'YC'])]
      };
    };
    var roster = tr.roster || [];
    var starters = roster.filter(function (r) { return r.starter; }).map(function (r) { return toRow(r, false); });
    var subs = roster.filter(function (r) { return !r.starter && r.subbedIn; }).map(function (r) { return toRow(r, true); });
    var sections = [];
    if (starters.length) sections.push({ title: 'Starters', cols: cols, rows: starters, note: 'Keepers: G = saves · A = goals allowed' });
    if (subs.length) sections.push({ title: 'Substitutes', cols: cols, rows: subs });
    out[tid] = { sections: sections };
  });
  return out;
}

// ── v7.124.0: football win probability, the line, who's out ─────────────
// ESPN's summary carries one win probability per play (home team's share,
// 0–1). Sent thinned to ~150 points as the home team's percentage, with the
// quarter each point falls in and where each scoring play sits on the line
// (and what it did to the number).
function _fbWpHist(data) {
  var wp = data.winprobability || [];
  if (!wp.length) return null;
  var per = {};
  var dr = data.drives || {};
  (dr.previous || []).concat(dr.current ? [dr.current] : []).forEach(function (d) {
    ((d && d.plays) || []).forEach(function (p) { if (p && p.id != null) per[String(p.id)] = _num(p.period && p.period.number); });
  });
  var scoring = {};
  (data.scoringPlays || []).forEach(function (p) { if (p && p.id != null) scoring[String(p.id)] = true; });
  var pts = [], q = 1;
  wp.forEach(function (w) {
    var v = Number(w && w.homeWinPercentage);
    if (!isFinite(v)) return;
    if (v <= 1) v *= 100;
    var id = w.playId != null ? String(w.playId) : '';
    if (per[id]) q = per[id];
    pts.push({ v: Math.max(0, Math.min(100, Math.round(v * 10) / 10)), id: id, q: q });
  });
  if (!pts.length) return null;
  var step = Math.max(1, Math.ceil(pts.length / 150));
  var v = [], qs = [], s = [], marked = {};
  pts.forEach(function (p, i) {
    var isScore = !!scoring[p.id];
    if (!(i % step === 0 || i === pts.length - 1 || isScore)) return;
    if (isScore && !marked[p.id]) { marked[p.id] = true; s.push({ id: p.id, i: v.length, from: i > 0 ? pts[i - 1].v : p.v, to: p.v }); }
    v.push(p.v); qs.push(p.q);
  });
  return { v: v, q: qs, s: s };
}
// The betting line from ESPN's pick center: who is favored, by how much,
// and the total. Favorite and total only; no prices, no sportsbook.
function _fbLine(data) {
  var pc = (data.pickcenter || [])[0];
  if (!pc) return null;
  var det = String(pc.details || '').trim();
  var mm = det.match(/^([A-Za-z&]{1,5})\s*([+-]?\d+(?:\.\d+)?)$/);
  var even = /^(even|pk|pick)/i.test(det);
  var total = _num(pc.overUnder);
  var fav = null, by = null;
  if (mm && Number(mm[2]) !== 0) { fav = mm[1].toUpperCase(); by = Math.abs(Number(mm[2])); }
  else if (mm) even = true;
  if (!fav && !even && total == null) return null;
  return { fav: fav, by: by, even: even, total: total };
}
// Who isn't playing: each side's out / inactive / doubtful / questionable
// players from ESPN's injury list (long-term lists like injured reserve are
// left off). hurt = there's an injury behind it; otherwise it reads as a
// healthy scratch. Hurt players first.
function _fbOuts(data, away, home) {
  var out = { a: [], h: [] }, seen = false;
  (data.injuries || []).forEach(function (t) {
    var id = t && t.team && String(t.team.id);
    var k = id === String(home.id) ? 'h' : (id === String(away.id) ? 'a' : null);
    if (!k) return;
    seen = true;
    (t.injuries || []).forEach(function (j) {
      var st = String((j && (j.status || (j.type && j.type.description))) || '');
      if (!/out|inactive|doubtful|questionable|suspen/i.test(st) || /reserve|\bIR\b|pup|nfi|practice squad/i.test(st)) return;
      var a = j.athlete || {};
      var name = a.displayName || a.fullName;
      if (!name) return;
      var d = j.details || {};
      var why = [d.type, d.detail].filter(function (x) { return x && !/not specified|undisclosed/i.test(String(x)); }).join(' · ') || null;
      var scratch = !why || /coach|decision|personal|rest\b|not injury/i.test(why);
      out[k].push({ name: name, id: a.id != null ? String(a.id) : '', pos: (a.position && a.position.abbreviation) || null,
        status: st, why: scratch ? null : why, hurt: !scratch });
    });
  });
  if (!seen) return null;
  ['a', 'h'].forEach(function (k) {
    var rank = function (p) { return (p.hurt ? 0 : 2) + (/questionable|doubtful/i.test(p.status) ? 1 : 0); };
    out[k] = out[k].map(function (p, i) { return { p: p, i: i }; }).sort(function (x, y) { return rank(x.p) - rank(y.p) || x.i - y.i; }).map(function (x) { return x.p; });
    out[k] = out[k].slice(0, 16);
  });
  return out;
}

function summarizeGamecast(data, league, eventId, wantAllPlays) {
  var sport = _gcSport(league);
  var header = data.header || {};
  var comp = (header.competitions && header.competitions[0]) || {};
  var competitors = comp.competitors || [];
  var awayC = competitors.filter(function (c) { return c.homeAway === 'away'; })[0] || {};
  var homeC = competitors.filter(function (c) { return c.homeAway === 'home'; })[0] || {};
  var away = _gcSide(awayC), home = _gcSide(homeC);
  var status = comp.status || {};
  var stype = status.type || {};
  var phase = stype.state === 'in' ? 'live' : (stype.state === 'post' ? 'final' : 'pre');
  if (/postpon|cancel|suspend|delay/i.test(stype.description || '') && phase !== 'live') phase = 'off';
  var model = {
    sport: sport, league: league, gameId: String(header.id || eventId), phase: phase,
    status: stype.description || null, statusDetail: stype.shortDetail || stype.detail || null,
    startTime: comp.date || null,
    venue: (data.gameInfo && data.gameInfo.venue && data.gameInfo.venue.fullName) || (comp.venue && comp.venue.fullName) || null,
    period: status.period || null, clock: status.displayClock || null,
    away: away, home: home,
    highlights: [], feed: [], leaders: [], teamStats: [], form: { away: [], home: [] },
    situation: null, drive: null, box: { away: { sections: [] }, home: { sections: [] } }, star: null, stars: null
  };
  // v7.84.0: the playoff series this game belongs to (title, wins, done),
  // so the page can tell a title-clinching final from any other
  try {
    var ser = comp.series;
    if (ser && (ser.competitors || []).length) {
      var wins = { a: null, h: null };
      ser.competitors.forEach(function (c) { var id = String(c.id); if (id === String(away.id)) wins.a = _num(c.wins); if (id === String(home.id)) wins.h = _num(c.wins); });
      model.series = { title: ser.title || null, summary: ser.summary || null, completed: !!ser.completed, games: _num(ser.totalCompetitions), wins: wins,
        note: (header.gameNote) || ((comp.notes && comp.notes[0] && comp.notes[0].headline) || null) };
    }
  } catch (e) { model.series = null; }
  var boxById = {};
  try {
    if (sport === 'football') {
      model.highlights = (data.scoringPlays || []).map(function (p) {
        var id = p.team && String(p.team.id);
        return {
          tag: _gcPeriodTag(sport, p.period && p.period.number), side: id === String(home.id) ? 'h' : 'a',
          time: (p.clock && p.clock.displayValue) || '', head: _fbHead(p), sub: p.text || '',
          as: _num(p.awayScore), hs: _num(p.homeScore),
          id: p.id != null ? String(p.id) : '', text: p.text || '' // v7.62.0: reply to it / react to it from Highlights
        };
      });
      model.leaders = _gcLeaders(data, away, home, [{ name: 'passingYards', label: 'PASS' }, { name: 'rushingYards', label: 'RUSH' }, { name: 'receivingYards', label: 'REC' }]);
      model.teamStats = _gcStatRows(data, away, home, [
        { label: 'Total yds', names: ['totalYards', 'Total Yards'] },
        { label: 'Turnovers', names: ['turnovers', 'Turnovers'], lower: true },
        { label: 'Possession', names: ['possessionTime', 'Possession'] },
        { label: '3rd down', names: ['thirdDownEff', '3rd down efficiency'] }
      ]);
      if (phase === 'live') { model.situation = _fbSituation(data, comp, away, home); model.drive = _fbDrive(data, sport); }
      model.possession = _fbPossession(data, away, home); // v7.2.1
      if (wantAllPlays) model.allDrives = _fbAllDrives(data, home.id);
      boxById = _fbBox(data);
      try { model.glance = _fbGlance(data, away, home); } catch (e) { model.glance = null; } // v7.34.0
      // v7.124.0: win probability (ESPN's, with the history for the chart), the
      // betting line and who isn't playing. Each fails soft to null.
      try { model.wpHist = _fbWpHist(data); model.wp = model.wpHist && model.wpHist.v.length ? model.wpHist.v[model.wpHist.v.length - 1] : null; } catch (e) { model.wpHist = null; model.wp = null; }
      try { model.line = _fbLine(data); } catch (e) { model.line = null; }
      try { model.outs = _fbOuts(data, away, home); } catch (e) { model.outs = null; }
    } else if (sport === 'basketball') {
      var bb = _bbAnalyze(data, away, home, league);
      model.reg = _bbRules(league, data).reg; // v7.91.0: 2 (halves) or 4 (quarters)
      model.highlights = bb.moments;
      model.feed = bb.feed;
      model.leadChanges = bb.leadChanges;
      model.leaders = _gcLeaders(data, away, home, [{ name: 'points', label: 'PTS' }, { name: 'rebounds', label: 'REB' }, { name: 'assists', label: 'AST' }]);
      model.teamStats = _gcStatRows(data, away, home, [
        { label: 'FG%', names: ['fieldGoalPct', 'FG%'] },
        { label: '3PT%', names: ['threePointFieldGoalPct', '3P%', 'threePointPct'] },
        { label: 'Rebounds', names: ['totalRebounds', 'REB', 'rebounds'] },
        { label: 'Turnovers', names: ['turnovers', 'totalTurnovers', 'TO'], lower: true }
      ]);
      if (phase === 'live') model.situation = { momA: bb.momA, momH: bb.momH, run: bb.run || null };
      if (phase !== 'pre') { try { model.court = _bbCourt(data, away, home, league); } catch (e) { model.court = null; } } // v7.46.0
      try { model.board = _bbBoard(data, away, home); } catch (e) { model.board = null; } // v7.55.0: the arena board's numbers
      boxById = _bbBox(data, phase);
    } else if (sport === 'soccer') {
      var sc = _scEvents(data, away, home);
      model.highlights = sc.highlights;
      model.teamStats = _gcStatRows(data, away, home, [
        { label: 'Possession', names: ['possessionPct', 'Possession'], fmt: function (v) { return /%$/.test(v) ? v : v + '%'; } },
        { label: 'Shots', names: ['totalShots', 'SHOTS'] },
        { label: 'On target', names: ['shotsOnTarget', 'ON GOAL'] },
        { label: 'Corners', names: ['wonCorners', 'Corner Kicks'] },
        { label: 'Fouls', names: ['foulsCommitted', 'Fouls'], lower: true },
        { label: 'Saves', names: ['saves', 'Saves'] }
      ]);
      if (phase === 'live') {
        var poss = model.teamStats.filter(function (r) { return r[0] === 'Possession'; })[0];
        model.situation = { possA: poss ? poss[3] : null, possH: poss ? poss[4] : null };
      }
      var goalsBy = {};
      sc.goals.forEach(function (g) {
        if (!g.scorer || g.own) return;
        if (!goalsBy[g.scorer]) goalsBy[g.scorer] = { n: 0, side: g.side };
        goalsBy[g.scorer].n++;
      });
      var topName = Object.keys(goalsBy).sort(function (x, y) { return goalsBy[y].n - goalsBy[x].n; })[0];
      if (topName && phase === 'final') {
        model.star = { title: 'Player of the match', name: topName, line: goalsBy[topName].n + (goalsBy[topName].n > 1 ? ' goals' : ' goal'), side: goalsBy[topName].side };
      }
      boxById = _scBox(data);
    }
    if (phase === 'pre') model.form = _gcForm(data, away, home);
  } catch (e) {
    model.parseError = String(e && e.message || e);
  }
  model.box = { away: boxById[String(away.id)] || { sections: [] }, home: boxById[String(home.id)] || { sections: [] } };

  // Star of the game (football: winning side's passing leader; basketball: top scorer)
  if (phase === 'final' && !model.star) {
    try {
      var winSide = (away.score || 0) > (home.score || 0) ? 'a' : 'h';
      if (sport === 'football') {
        var pass = model.leaders.filter(function (l) { return l.label === 'PASS'; })[0];
        var pick = pass && (winSide === 'a' ? pass.a : pass.h);
        if (pick) model.star = { title: 'Player of the game', name: pick.name, id: pick.id, line: pick.line, side: winSide };
      } else if (sport === 'basketball') {
        var best = null;
        ['away', 'home'].forEach(function (k) {
          (model.box[k].sections || []).forEach(function (sec) {
            var pi = sec.cols.indexOf('PTS'), ri = sec.cols.indexOf('REB'), ai = sec.cols.indexOf('AST');
            sec.rows.forEach(function (r) {
              var pts = _num(r.cells[pi]);
              if (pts != null && (!best || pts > best.pts)) best = { pts: pts, r: r, side: k === 'away' ? 'a' : 'h', reb: r.cells[ri], ast: r.cells[ai] };
            });
          });
        });
        if (best) model.star = { title: 'Top performer', name: best.r.name, id: best.r.id, line: best.pts + ' PTS · ' + (best.reb || 0) + ' REB · ' + (best.ast || 0) + ' AST', side: best.side };
      }
    } catch (e) { /* star is optional */ }
  }
  return model;
}

// Team colors by abbreviation for the pre-game form circles (opponents
// only come with an abbreviation). Same teams endpoint the team picker
// uses; failure just leaves the circles in the neutral fill.
async function _gcTeamColors(path, league) {
  try {
    var cfb = league === 'cfb';
    var url = 'https://' + (cfb ? 'site.web.api.espn.com' : 'site.api.espn.com') + '/apis/site/v2/sports/' + path + '/teams?limit=' + (league === 'cbb' ? 1000 : 400) + (cfb ? '&groups=80&groupType=conference&enable=groups' : '');
    var r = await fetch(url);
    var data = await r.json();
    var list = (((data.sports || [])[0] || {}).leagues || [])[0] || {};
    var map = {};
    (list.teams || []).forEach(function (t) {
      var tm = t.team || {};
      if (tm.abbreviation) map[tm.abbreviation] = { color: _hex(tm.color), alt: _hex(tm.alternateColor) };
    });
    return map;
  } catch (e) {
    return {};
  }
}

// ── TEAM PAGE (v5.65.0) ──────────────────────────────────────────────
async function _tpGetJson(url) {
  try { var r = await fetch(url); if (!r.ok) return null; return await r.json(); }
  catch (e) { return null; }
}
function _tpScore(s) {
  if (s == null) return null;
  if (typeof s === 'object') return s.value != null ? Number(s.value) : _num(s.displayValue);
  return _num(s);
}
var _TP_GROUP_LABELS = { offense: 'Offense', defense: 'Defense', specialteam: 'Special teams', specialteams: 'Special teams' };
function summarizeTeamPage(parts, teamId, league) {
  var info = (parts[0] && parts[0].team) || {};
  var items = (info.record && info.record.items) || [];
  var total = items.filter(function (r) { return /total|overall/i.test(r.type || r.description || ''); })[0] || items[0];
  var team = {
    id: String(info.id || teamId),
    name: info.displayName || null,
    short: info.shortDisplayName || info.name || null,
    abbr: info.abbreviation || null,
    location: info.location || null,
    color: _hex(info.color),
    alt: _hex(info.alternateColor),
    logo: (info.logos && info.logos[0] && info.logos[0].href) || null,
    record: total ? (total.summary || null) : null,
    standing: info.standingSummary || null
  };

  // Football rosters come grouped (offense / defense / special teams);
  // every other league is one flat list.
  var mapP = function (a) {
    a = a || {};
    var exp = a.experience && a.experience.years;
    return {
      id: a.id != null ? String(a.id) : null,
      name: a.displayName || a.fullName || '',
      jersey: a.jersey != null ? String(a.jersey) : null,
      pos: (a.position && a.position.abbreviation) || null,
      posName: (a.position && (a.position.displayName || a.position.name)) || null,
      exp: exp != null ? Number(exp) : null
    };
  };
  var groups = [];
  var ath = (parts[1] && parts[1].athletes) || [];
  if (ath.length && ath[0] && Array.isArray(ath[0].items)) {
    ath.forEach(function (g) {
      var key = String(g.position || '').toLowerCase().replace(/[^a-z]/g, '');
      var players = (g.items || []).map(mapP).filter(function (p) { return p.name; });
      if (players.length) groups.push({ label: _TP_GROUP_LABELS[key] || (g.position ? String(g.position).charAt(0).toUpperCase() + String(g.position).slice(1) : 'Roster'), players: players });
    });
  } else if (ath.length) {
    var flat = ath.map(mapP).filter(function (p) { return p.name; });
    if (flat.length) groups.push({ label: 'Roster', players: flat });
  }

  var seen = {}, games = [];
  [parts[2], parts[3]].forEach(function (sched, si) {
    ((sched && sched.events) || []).forEach(function (ev) {
      if (!ev || ev.id == null || seen[ev.id]) return;
      seen[ev.id] = true;
      var comp = (ev.competitions && ev.competitions[0]) || {};
      var cs = comp.competitors || [];
      var me = cs.filter(function (c) { return String(c.id || (c.team && c.team.id)) === team.id; })[0];
      var opp = cs.filter(function (c) { return c !== me; })[0];
      if (!me || !opp) return;
      var ot = opp.team || {};
      var st = (comp.status && comp.status.type) || (ev.status && ev.status.type) || {};
      var state = st.state || (st.completed ? 'post' : 'pre');
      var us = _tpScore(me.score), them = _tpScore(opp.score);
      var res = null;
      if (state === 'post') {
        if (us != null && them != null && (us || them)) res = us > them ? 'W' : (us < them ? 'L' : 'T');
        else if (me.winner === true) res = 'W';
        else if (opp.winner === true) res = 'L';
      }
      var week = ev.week || {};
      games.push({
        id: String(ev.id),
        date: ev.date || comp.date || null,
        timeTbd: comp.timeValid === false || ev.timeValid === false,
        week: week.number != null ? Number(week.number) : null,
        label: week.text || (si === 1 ? 'Postseason' : null),
        post: si === 1,
        home: me.homeAway === 'home',
        neutral: !!comp.neutralSite,
        opp: ot.abbreviation || '?',
        oppName: ot.displayName || ot.name || null,
        oppShort: ot.shortDisplayName || null,
        state: state,
        status: st.shortDetail || st.detail || null,
        us: res ? us : null,
        them: res ? them : null,
        res: res,
        venue: (comp.venue && comp.venue.fullName) || null
      });
    });
  });
  games.sort(function (a, b) { return String(a.date || '') < String(b.date || '') ? -1 : 1; });
  return { league: league, team: team, groups: groups, games: games, teamColors: parts[4] || {} };
}

// ── COLLEGE FOOTBALL PLAYOFF BRACKET (v7.134.0) ──────────────────────────
// GET /api/espn?league=cfb&mode=bracket[&season=2026]
// → { season, prior, games[], slots: { r1[4], qf[4], sf[2], final } }
// The field is the committee's, so nothing here is worked out from records:
// the bracket is read off ESPN's own playoff games (their note says which
// round), and it only exists once the committee has set it in December.
// Before then the season that just ended is sent instead (prior: true).
// The bracket is fixed and never reseeds: 8/9 → 1, 5/12 → 4 on one side,
// 7/10 → 2, 6/11 → 3 on the other. In a playoff game ESPN's rank is the seed;
// a first-round away team's seed is read off its host's (5 hosts 12, …) in
// case a low-ranked conference champion carries its poll rank instead.
var _CFP_QUAD = { 1: 0, 8: 0, 9: 0, 4: 1, 5: 1, 12: 1, 2: 2, 7: 2, 10: 2, 3: 3, 6: 3, 11: 3 };
function _cfpRound(h) {
  h = String(h || '');
  if (!/college football playoff|\bcfp\b/i.test(h)) return null;
  if (/first.round/i.test(h)) return 'r1';
  if (/quarter.?final/i.test(h)) return 'qf';
  if (/semi.?final/i.test(h)) return 'sf';
  if (/championship|title/i.test(h)) return 'final';
  return null;
}
function _cfpBowl(round, h) {
  if (round === 'r1') return 'First round';
  if (round === 'final') return 'National Championship';
  var m = /\b(Rose|Sugar|Orange|Cotton|Peach|Fiesta)\b/i.exec(String(h || ''));
  if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + ' Bowl';
  return round === 'qf' ? 'Quarterfinal' : 'Semifinal';
}
function _cfpTeam(c, post) {
  var t = (c && c.team) || {};
  var name = t.displayName || null;
  var tbd = !name || /^tbd$/i.test(name) || /^tbd$/i.test(t.abbreviation || '');
  var r = c && c.curatedRank && Number(c.curatedRank.current);
  var sc = c && c.score != null && c.score !== '' ? Number(typeof c.score === 'object' ? (c.score.value != null ? c.score.value : c.score.displayValue) : c.score) : null;
  return {
    id: tbd ? null : String(t.id || name), tbd: tbd,
    name: tbd ? null : name, short: tbd ? null : (t.shortDisplayName || t.location || name), abbr: tbd ? null : (t.abbreviation || null),
    color: tbd ? null : (t.color || null), alt: tbd ? null : (t.alternateColor || null),
    rank: r && r >= 1 && r <= 25 ? r : null, seed: null,
    score: isFinite(sc) ? sc : null, won: post ? (c && c.winner === true) : false
  };
}
function _cfpGame(e) {
  var parts = competitorsOf(e);
  var note = (parts.comp.notes || []).filter(function (n) { return n && n.headline; })[0];
  var round = _cfpRound(note && note.headline);
  if (!round) return null;
  var st = (e.status && e.status.type) || {};
  var post = st.state === 'post';
  var g = {
    id: String(e.id), round: round, bowl: _cfpBowl(round, note.headline),
    venue: (parts.comp.venue && parts.comp.venue.fullName) || null,
    city: (parts.comp.venue && parts.comp.venue.address && parts.comp.venue.address.city) || null,
    start: e.date || null, state: st.state || 'pre', detail: st.shortDetail || st.detail || null,
    off: /postpon|cancel|delay|suspend/i.test(String(st.name || '') + ' ' + String(st.description || '')) ? (st.description || null) : null,
    network: _eventNetwork(parts.comp),
    home: _cfpTeam(parts.home, post), away: _cfpTeam(parts.away, post)
  };
  // a final with no winner flag: the higher score
  if (post && !g.home.won && !g.away.won && g.home.score != null && g.away.score != null && g.home.score !== g.away.score) {
    if (g.home.score > g.away.score) g.home.won = true; else g.away.won = true;
  }
  return g;
}
async function _cfpSeason(path, season) {
  var base = 'https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?';
  var seen = {}, games = [];
  var take = function (data) {
    ((data && data.events) || []).forEach(function (e) {
      var g = null;
      try { g = _cfpGame(e); } catch (err) { g = null; }
      if (g && !seen[g.id]) { seen[g.id] = 1; games.push(g); }
    });
  };
  // every bowl is "week 1" of the postseason; if that one call has all eleven
  // playoff games it is enough, otherwise read the bowl season a day at a time
  take(await _tpGetJson(base + 'seasontype=3&week=1&dates=' + season + '&groups=80&limit=300'));
  if (games.length < 11) {
    var days = [], d = new Date(Date.UTC(season, 11, 16)), end = Date.UTC(season + 1, 0, 28);
    for (; d.getTime() <= end; d = new Date(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10).replace(/-/g, ''));
    var all = await Promise.all(days.map(function (day) { return _tpGetJson(base + 'dates=' + day); }));
    all.forEach(take);
  }
  return games;
}
function _cfpSlots(games) {
  var by = { r1: [], qf: [], sf: [], final: [] };
  games.forEach(function (g) { if (by[g.round]) by[g.round].push(g); });
  Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); }); });
  // seeds: the first round's hosts are 5-8 and their guests 12-9; the byes are 1-4
  var seed = {};
  by.r1.forEach(function (g) {
    var h = g.home.rank, a = g.away.rank;
    if (h >= 5 && h <= 8) { if (g.home.id) seed[g.home.id] = h; if (g.away.id) seed[g.away.id] = 17 - h; }
    else if (a >= 9 && a <= 12) { if (g.away.id) seed[g.away.id] = a; if (g.home.id) seed[g.home.id] = 17 - a; }
  });
  by.qf.forEach(function (g) {
    [g.home, g.away].forEach(function (t) { if (t.id && !seed[t.id] && t.rank >= 1 && t.rank <= 4) seed[t.id] = t.rank; });
  });
  // a playoff with no first round on the board yet (or a rank ESPN left off): the rank is the seed
  games.forEach(function (g) {
    [g.home, g.away].forEach(function (t) {
      if (!t.id) return;
      if (!seed[t.id] && t.rank >= 1 && t.rank <= 12) {
        var taken = Object.keys(seed).some(function (k) { return seed[k] === t.rank; });
        if (!taken) seed[t.id] = t.rank;
      }
    });
  });
  games.forEach(function (g) { [g.home, g.away].forEach(function (t) { if (t.id && seed[t.id]) t.seed = seed[t.id]; }); });
  var quad = function (g) {
    var q = null;
    [g.home, g.away].forEach(function (t) { if (q == null && t.seed && _CFP_QUAD[t.seed] != null) q = _CFP_QUAD[t.seed]; });
    return q;
  };
  var place = function (list, n, at) {
    var out = [], left = [];
    for (var i = 0; i < n; i++) out.push(null);
    list.forEach(function (g) { var i = at(g); if (i != null && i >= 0 && i < n && !out[i]) out[i] = g; else left.push(g); });
    left.forEach(function (g) { var i = out.indexOf(null); if (i !== -1) out[i] = g; });
    return out;
  };
  var r1 = place(by.r1, 4, quad), qf = place(by.qf, 4, quad);
  var sf = place(by.sf, 2, function (g) { var q = quad(g); return q == null ? null : Math.floor(q / 2); });
  return { r1: r1, qf: qf, sf: sf, final: by.final[0] || null };
}
async function _cfpBracket(path, seasonParam) {
  var now = new Date();
  var cur = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  var asked = Number(seasonParam);
  var season = asked >= 2024 && asked <= cur ? asked : cur; // the 12-team playoff began with the 2024 season
  var games = await _cfpSeason(path, season), prior = false;
  if (!games.length && !(asked >= 2024) && season > 2024) {
    var last = await _cfpSeason(path, season - 1);
    if (last.length) { games = last; season = season - 1; prior = true; }
  }
  return { season: season, prior: prior, games: games, slots: _cfpSlots(games) };
}

// ── PLAYER SEARCH (v5.67.0) — GET /api/espn?mode=search&q=<name>
// ESPN's site-wide search, which spans every league in one call. Same
// caveat as the rest of this file: undocumented, best-effort. Two known
// endpoint shapes are tried in order (common/v3 "items", then search/v2
// "results[].contents"), and each item is read defensively. If results
// ever come back empty for a name that should match, hit this with
// &debug=1 to see what ESPN actually returned instead of guessing.
var _SEARCH_LEAGUE = {
  'nfl': 'nfl', 'college-football': 'cfb', 'nba': 'nba', 'wnba': 'wnba', 'nhl': 'nhl', 'mlb': 'mlb', 'mens-college-basketball': 'cbb',
  'usa.1': 'mls', 'mls': 'mls', 'usa.nwsl': 'nwsl', 'nwsl': 'nwsl'
};
// ESPN numeric league ids, for items that only carry a uid like
// "s:20~l:28~a:3139477".
var _SEARCH_LEAGUE_ID = { '28': 'nfl', '23': 'cfb', '46': 'nba', '59': 'wnba', '90': 'nhl', '10': 'mlb', '770': 'mls', '41': 'cbb' };
function _searchItemToPlayer(it) {
  if (!it || typeof it !== 'object') return null;
  var type = String(it.type || '').toLowerCase();
  if (type && type !== 'player' && type !== 'athlete') return null;
  var name = it.displayName || it.name || it.fullName || null;
  if (!name) return null;
  var uid = String(it.uid || '');
  var idMatch = uid.match(/a:(\d+)/);
  var id = it.id || (idMatch ? idMatch[1] : null);
  var slug = String(it.league || it.defaultLeagueSlug || (it.leagues && it.leagues[0] && (it.leagues[0].slug || it.leagues[0].abbreviation)) || '').toLowerCase();
  var league = _SEARCH_LEAGUE[slug] || null;
  if (!league) { var lm = uid.match(/l:(\d+)/); if (lm) league = _SEARCH_LEAGUE_ID[lm[1]] || null; }
  if (!league) return null; // a sport Innings doesn't cover
  var rel = (it.teamRelationships && it.teamRelationships[0]) || null;
  var team = (rel && (rel.displayName || (rel.core && rel.core.displayName))) || (it.team && it.team.displayName) || it.subtitle || null;
  var pos = (it.position && (it.position.abbreviation || it.position.displayName)) || null;
  return { id: id != null ? String(id) : null, name: name, pos: pos, team: team, league: league };
}
// ── PLAYER BIO (v7.32.0) ─────────────────────────────────────────────────
// The line at the top of the player sheet, for every sport: age, height and
// which season in the league this is for him.
//   · MLB ids → MLB's own people feed (age, height) + his year-by-year
//     lines (how many MLB seasons he has played in, this one included).
//   · NHL ids → the NHL's player feed (birth date, height in inches, the
//     NHL seasons in his season totals).
//   · Everyone else → ESPN's athlete feed (age, displayHeight,
//     displayExperience: "10th Season", or the class for college —
//     "Junior"). Soccer has no experience field; the seasons ESPN lists him
//     in that league are counted instead.
// The app hands over whatever id it has, and that isn't always the
// league's own (search results and NHL team pages carry ESPN ids), so every
// answer is checked against the player's name; when it's somebody else the
// ESPN feed for that league is tried, and with no id at all the player is
// looked up by exact name. Nothing is returned rather than the wrong man.
// Field names confirmed against live responses on 2026-10-11.
var _BIO_PATHS = { mlb: 'baseball/mlb', nhl: 'hockey/nhl', nfl: 'football/nfl', cfb: 'football/college-football', nba: 'basketball/nba', wnba: 'basketball/wnba', cbb: 'basketball/mens-college-basketball', mls: 'soccer/usa.1', nwsl: 'soccer/usa.nwsl' };
function _bioNorm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\b(jr|sr|ii|iii|iv)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
// Same player? Exact once accents, punctuation and Jr./III are gone — or the
// same last name and first initial ("T. Skubal" / "Tarik Skubal").
function _bioSameName(a, b) {
  var x = _bioNorm(a), y = _bioNorm(b);
  if (!x || !y) return true; // nothing to check against
  if (x === y) return true;
  return x.split(' ').pop() === y.split(' ').pop() && x.charAt(0) === y.charAt(0);
}
function _bioHeight(s) { var m = String(s || '').match(/(\d+)\s*'\s*(\d+)?/); return m ? m[1] + "'" + (m[2] || '0') + '"' : null; }
function _bioInches(n) { n = Math.round(Number(n)); return n > 0 ? Math.floor(n / 12) + "'" + (n % 12) + '"' : null; }
function _bioAge(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  var now = new Date(), age = now.getUTCFullYear() - Number(m[1]);
  if (now.getUTCMonth() + 1 < Number(m[2]) || (now.getUTCMonth() + 1 === Number(m[2]) && now.getUTCDate() < Number(m[3]))) age--;
  return age > 0 && age < 80 ? age : null;
}
async function _bioMlb(id) {
  var parts = await Promise.all([
    _tpGetJson('https://statsapi.mlb.com/api/v1/people/' + id),
    _tpGetJson('https://statsapi.mlb.com/api/v1/people/' + id + '/stats?stats=yearByYear&group=hitting,pitching,fielding&sportId=1')
  ]);
  var p = parts[0] && parts[0].people && parts[0].people[0];
  if (!p || !p.fullName) return null;
  var seen = {};
  ((parts[1] && parts[1].stats) || []).forEach(function (g) {
    (g.splits || []).forEach(function (sp) { if (sp && sp.season && (!sp.sport || sp.sport.id === 1)) seen[sp.season] = 1; });
  });
  var n = Object.keys(seen).length;
  // the year-by-year feed didn't answer: seasons since his debut instead
  if (!n && !parts[1] && p.mlbDebutDate) { var dy = parseInt(String(p.mlbDebutDate).slice(0, 4), 10); if (dy) n = Math.max(1, new Date().getUTCFullYear() - dy + 1); }
  return { name: p.fullName, age: p.currentAge != null ? Number(p.currentAge) : _bioAge(p.birthDate), height: _bioHeight(p.height), seasons: n || null, cls: null, src: 'mlb' };
}
async function _bioNhl(id) {
  var d = await _tpGetJson('https://api-web.nhle.com/v1/player/' + id + '/landing');
  if (!d || !d.lastName) return null;
  var txt = function (x) { return x && typeof x === 'object' ? (x.default || '') : (x || ''); };
  var seen = {};
  (d.seasonTotals || []).forEach(function (st) { if (st && st.leagueAbbrev === 'NHL' && (st.gameTypeId === 2 || st.gameTypeId === 3) && st.season) seen[st.season] = 1; });
  var n = Object.keys(seen).length;
  // v7.133.0: his team and position too — the top of the player card wears the team's colors
  return { name: (txt(d.firstName) + ' ' + txt(d.lastName)).trim(), age: _bioAge(d.birthDate), height: _bioInches(d.heightInInches), seasons: n || null, cls: null, team: txt(d.fullTeamName) || null, pos: d.position ? String(d.position) : null, src: 'nhl' };
}
async function _bioEspn(league, id) {
  var path = _BIO_PATHS[league];
  if (!path) return null;
  var soccer = path.indexOf('soccer/') === 0;
  var parts = await Promise.all([
    _tpGetJson('https://site.web.api.espn.com/apis/common/v3/sports/' + path + '/athletes/' + id),
    soccer ? _tpGetJson('https://sports.core.api.espn.com/v2/sports/soccer/leagues/' + path.split('/')[1] + '/athletes/' + id + '/seasons?lang=en&region=us') : null
  ]);
  var a = parts[0] && (parts[0].athlete || parts[0]);
  if (!a || !(a.displayName || a.fullName)) return null;
  var dx = String(a.displayExperience || (a.experience && a.experience.displayValue) || '').trim();
  var m = dx.match(/(\d+)/), seasons = null, cls = null;
  if (m) seasons = Number(m[1]);
  else if (/rookie/i.test(dx)) seasons = 1;
  else if ((league === 'cfb' || league === 'cbb') && dx) cls = dx; // college: his class ("Junior", "Redshirt Sophomore")
  else if (a.experience && a.experience.years != null && isFinite(Number(a.experience.years))) seasons = Number(a.experience.years) + 1;
  if (seasons == null && !cls && soccer && parts[1]) {
    var c = Number(parts[1].count) || (parts[1].items || []).length;
    if (c > 0) seasons = c;
  }
  var age = a.age != null && isFinite(Number(a.age)) ? Number(a.age) : null;
  return { name: a.displayName || a.fullName, age: age, height: _bioHeight(a.displayHeight), seasons: seasons, cls: cls, team: (a.team && (a.team.displayName || a.team.name)) || null, pos: (a.position && (a.position.abbreviation || a.position.displayName)) || null, src: 'espn' };
}
// ESPN ids of the players in one league with exactly this name
async function _bioIdsByName(league, name) {
  const v3 = await _tpGetJson('https://site.web.api.espn.com/apis/common/v3/search?region=us&lang=en&query=' + encodeURIComponent(name) + '&limit=25&mode=prefix&type=player');
  const want = _bioNorm(name);
  return ((v3 && Array.isArray(v3.items)) ? v3.items : []).map(_searchItemToPlayer).filter(function (p) { return p && p.id && p.league === league && _bioNorm(p.name) === want; }).map(function (p) { return p.id; });
}
async function _playerBio(req, res) {
  const league = String(req.query.league || '').toLowerCase();
  const id = String(req.query.id || '').replace(/[^0-9]/g, '');
  const name = String(req.query.name || '').trim().slice(0, 80);
  if (!_BIO_PATHS[league]) { res.status(400).json({ error: 'Unknown league' }); return; }
  if (!id && !name) { res.status(400).json({ error: 'Missing id or name' }); return; }
  const good = function (b) { return !!b && _bioSameName(b.name, name) && (b.age != null || !!b.height || b.seasons != null || !!b.cls); };
  const tried = [];
  let out = null;
  if (id) {
    if (league === 'mlb' || league === 'nhl') {
      const own = league === 'mlb' ? await _bioMlb(id) : await _bioNhl(id);
      tried.push({ src: league, name: own && own.name });
      if (good(own)) out = own;
    }
    if (!out) {
      const es = await _bioEspn(league, id);
      tried.push({ src: 'espn', name: es && es.name });
      if (good(es)) out = es;
    }
  }
  // No id (or it was somebody else's): the one player in this league with exactly this name
  if (!out && name) {
    const hits = await _bioIdsByName(league, name);
    tried.push({ src: 'search', hits: hits.length });
    if (hits.length === 1 && hits[0] !== id) {
      const byName = await _bioEspn(league, hits[0]);
      if (good(byName)) out = byName;
    }
  }
  if (!out) {
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate');
    res.status(200).json(req.query.debug ? { error: 'No bio', tried: tried } : { error: 'No bio' });
    return;
  }
  const result = { league: league, name: out.name, age: out.age, height: out.height, seasons: out.seasons, cls: out.cls, team: out.team || null, pos: out.pos || null, src: out.src };
  if (req.query.debug) result.tried = tried;
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate');
  res.status(200).json(result);
}

// ── FOOTBALL STAT LINES FOR THE PLAYER CARD (v7.33.0) ────────────────────
// What baseball's card has, for NFL and college football: this season, last
// season and his career on one small table, then every game this season.
// Two ESPN feeds, both confirmed against live responses on 2026-10-11:
//   …/athletes/{id}/stats    categories[] { name, names[], totals[],
//                            statistics[] { season.year, teamSlug, position,
//                            stats[] } } — one row per season (two when he
//                            changed teams mid-season), values as display
//                            strings ("3,928", "67.5", "33-38", "-")
//   …/athletes/{id}/gamelog?season=YYYY
//                            names[] (flat, in column order), events{ id: {
//                            week, atVs, gameDate, score, gameResult,
//                            opponent.abbreviation } }, seasonTypes[] {
//                            displayName, categories[] { events[] { eventId,
//                            stats[] } } }
// Five columns per position; each list holds spares, and the first five the
// feed actually carries are used (college has no targets, so receivers get
// their long instead).
var _PS_COLS = {
  qb: [['YDS', 'passing', 'passingYards'], ['TD', 'passing', 'passingTouchdowns'], ['INT', 'passing', 'interceptions'], ['CMP%', 'passing', 'completionPct'], ['RTG', 'passing', 'QBRating'], ['AVG', 'passing', 'yardsPerPassAttempt']],
  rb: [['CAR', 'rushing', 'rushingAttempts'], ['YDS', 'rushing', 'rushingYards'], ['AVG', 'rushing', 'yardsPerRushAttempt'], ['TD', 'rushing', 'rushingTouchdowns'], ['REC', 'receiving', 'receptions'], ['LNG', 'rushing', 'longRushing']],
  rec: [['REC', 'receiving', 'receptions'], ['TGT', 'receiving', 'receivingTargets'], ['YDS', 'receiving', 'receivingYards'], ['AVG', 'receiving', 'yardsPerReception'], ['TD', 'receiving', 'receivingTouchdowns'], ['LNG', 'receiving', 'longReception']],
  def: [['TKL', 'defensive', 'totalTackles'], ['SACK', 'defensive', 'sacks'], ['INT', 'defensive', 'interceptions'], ['FF', 'defensive', 'fumblesForced'], ['PD', 'defensive', 'passesDefended'], ['SOLO', 'defensive', 'soloTackles']],
  k: [['FG', 'kicking', 'fieldGoalsMade-fieldGoalAttempts'], ['FG%', 'kicking', 'fieldGoalPct'], ['LNG', 'kicking', 'longFieldGoalMade'], ['XP', 'kicking', 'extraPointsMade-extraPointAttempts'], ['PTS', 'kicking', 'totalKickingPoints']],
  p: [['PUNTS', 'punting', 'punts'], ['AVG', 'punting', 'grossAvgPuntYards'], ['NET', 'punting', 'netAvgPuntYards'], ['IN20', 'punting', 'puntsInside20'], ['LNG', 'punting', 'longPunt'], ['TB', 'punting', 'touchbacks']]
};
function _psHas(v) { return v != null && v !== '' && v !== '-' && v !== '--'; }
function _psShow(v) { return _psHas(v) ? String(v).trim() : '—'; }
function _psFmt(n, dec) {
  if (n == null || !isFinite(n)) return '—';
  if (dec) return n.toFixed(dec);
  return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Math.round(n));
}
// One value out of a row of display strings. "a-b" names the feed doesn't
// carry as one stat (extra points, in the season feed) are put together
// from their two halves.
function _psCell(names, row, name) {
  if (!names || !row) return null;
  var i = names.indexOf(name);
  if (i !== -1) return row[i];
  var parts = name.split('-');
  if (parts.length === 2) {
    var a = names.indexOf(parts[0]), b = names.indexOf(parts[1]);
    if (a !== -1 && b !== -1 && _psHas(row[a]) && _psHas(row[b])) return row[a] + '-' + row[b];
  }
  return null;
}
function _psCarries(names, name) {
  if (!names) return false;
  if (names.indexOf(name) !== -1) return true;
  var parts = name.split('-');
  return parts.length === 2 && names.indexOf(parts[0]) !== -1 && names.indexOf(parts[1]) !== -1;
}
// A season split between two teams comes as two rows. Counts add up, longs
// take the bigger, and the rates are worked out again from the counts
// (passer rating by the NFL's formula; anything else that can't be rebuilt
// shows a dash rather than a wrong number).
function _psMerge(names, rows, name, league) {
  if (rows.length === 1) return _psCell(names, rows[0], name);
  var sum = function (n) { var t = 0, any = false; rows.forEach(function (r) { var v = _plNum(_psCell(names, r, n)); if (v != null) { t += v; any = true; } }); return any ? t : null; };
  var pair = function (n) { var a = 0, b = 0, any = false; rows.forEach(function (r) { var m = String(_psCell(names, r, n) || '').match(/^(\d+)-(\d+)$/); if (m) { a += Number(m[1]); b += Number(m[2]); any = true; } }); return any ? [a, b] : null; };
  var ratio = function (x, y, mult, dec) { var a = sum(x), b = sum(y); return a != null && b ? _psFmt(a / b * (mult || 1), dec == null ? 1 : dec) : null; };
  if (/^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/.test(name)) { var pr = pair(name); return pr ? pr[0] + '-' + pr[1] : null; }
  if (name === 'completionPct') return ratio('completions', 'passingAttempts', 100);
  if (name === 'yardsPerPassAttempt') return ratio('passingYards', 'passingAttempts');
  if (name === 'yardsPerRushAttempt') return ratio('rushingYards', 'rushingAttempts');
  if (name === 'yardsPerReception') return ratio('receivingYards', 'receptions');
  if (name === 'grossAvgPuntYards') return ratio('puntYards', 'punts');
  if (name === 'fieldGoalPct') { var fg = pair('fieldGoalsMade-fieldGoalAttempts'); return fg && fg[1] ? _psFmt(fg[0] / fg[1] * 100, 1) : null; }
  if (name === 'QBRating') {
    var att = sum('passingAttempts'), cmp = sum('completions'), yds = sum('passingYards'), td = sum('passingTouchdowns'), it = sum('interceptions');
    if (league !== 'nfl' || !att || cmp == null || yds == null || td == null || it == null) return null;
    var cl = function (x) { return Math.max(0, Math.min(2.375, x)); };
    return _psFmt((cl((cmp / att - .3) * 5) + cl((yds / att - 3) * .25) + cl(td / att * 20) + cl(2.375 - it / att * 25)) / 6 * 100, 1);
  }
  if (/^long/i.test(name)) { var mx = null; rows.forEach(function (r) { var v = _plNum(_psCell(names, r, name)); if (v != null && (mx == null || v > mx)) mx = v; }); return mx == null ? null : _psFmt(mx); }
  if (/pct|avg|rating|qbr|per/i.test(name)) return null;
  var t = sum(name);
  if (t == null) return null;
  return t % 1 ? _psFmt(t, 1) : _psFmt(t);
}
// No listed position (college "ATH"), or one with no table of its own:
// go by what he has actually done.
function _psGuessGroup(F) {
  var tot = function (cat, name) { var n = F.names[cat], t = F.totals[cat]; return (n && t && _plNum(_psCell(n, t, name))) || 0; };
  var fg = String((F.names.kicking && F.totals.kicking && _psCell(F.names.kicking, F.totals.kicking, 'fieldGoalsMade-fieldGoalAttempts')) || '').match(/-(\d+)$/);
  var c = [['qb', tot('passing', 'passingAttempts')], ['rb', tot('rushing', 'rushingAttempts')], ['rec', tot('receiving', 'receptions') * 1.5], ['def', tot('defensive', 'totalTackles')], ['p', tot('punting', 'punts') * 3], ['k', (fg ? Number(fg[1]) : 0) * 3]];
  c.sort(function (x, y) { return y[1] - x[1]; });
  return c[0][1] > 0 ? c[0][0] : null;
}
async function _playerStats(req, res) {
  const league = String(req.query.league || '').toLowerCase();
  if (league === 'nba' || league === 'wnba' || league === 'cbb') { await _playerStatsBk(req, res, league); return; }
  if (league !== 'nfl' && league !== 'cfb') { res.status(400).json({ error: 'Stat lines are built for nfl, cfb, nba, wnba and cbb' }); return; }
  let id = String(req.query.id || '').replace(/[^0-9]/g, '');
  const name = String(req.query.name || '').trim().slice(0, 80);
  if (!id && name) { const hits = await _bioIdsByName(league, name); if (hits.length === 1) id = hits[0]; }
  if (!id) { res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate'); res.status(200).json({ error: 'No player' }); return; }
  const base = 'https://site.web.api.espn.com/apis/common/v3/sports/' + LEAGUE_PATHS[league] + '/athletes/' + id;
  const cur = _plSeasonYear();
  const parts = await Promise.all([_tpGetJson(base + '/stats'), _tpGetJson(base + '/gamelog?season=' + cur)]);
  const raw = parts[0], gl = parts[1];
  if (!raw || !Array.isArray(raw.categories)) { res.status(200).json({ error: 'No stats from ESPN' }); return; }

  // Season feed, kept as display strings: F.years[2025].passing = [row, row?]
  const F = { names: {}, totals: {}, years: {}, pos: null, posYear: 0 };
  const teamBySlug = {};
  Object.keys(raw.teams || {}).forEach(function (k) { const t = raw.teams[k] || {}; teamBySlug[k] = { abbr: t.abbreviation || null, name: t.displayName || t.name || null }; });
  raw.categories.forEach(function (cat) {
    if (!cat || !cat.name || !Array.isArray(cat.names)) return;
    F.names[cat.name] = cat.names;
    F.totals[cat.name] = cat.totals || [];
    (cat.statistics || []).forEach(function (row) {
      const yr = row && row.season && Number(row.season.year);
      if (!yr) return;
      const Y = F.years[yr] || (F.years[yr] = { cats: {}, slugs: [] });
      (Y.cats[cat.name] || (Y.cats[cat.name] = [])).push(row.stats || []);
      if (row.teamSlug && Y.slugs.indexOf(row.teamSlug) === -1) Y.slugs.push(row.teamSlug);
      if (row.position && yr >= F.posYear) { F.pos = row.position; F.posYear = yr; }
    });
  });
  let group = _plGroup(F.pos);
  if (group === 'other') group = _psGuessGroup(F); // linemen and long snappers stay without a table
  const years = Object.keys(F.years).map(Number).sort(function (a, b) { return b - a; });
  const latest = years.length ? F.years[years[0]] : null;
  const slug = latest && latest.slugs[latest.slugs.length - 1];
  const team = slug && teamBySlug[slug] ? teamBySlug[slug].name : null;
  const cols = group && _PS_COLS[group] ? _PS_COLS[group].filter(function (c) { return _psCarries(F.names[c[1]], c[2]); }).slice(0, 5) : [];
  if (cols.length < 3 || !years.length) {
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate');
    res.status(200).json({ league: league, id: id, pos: F.pos, team: team, none: true });
    return;
  }
  const mainCat = cols[0][1];
  const seasonRow = function (yr) {
    const Y = F.years[yr];
    if (!Y) return null;
    const g = Y.cats[mainCat] ? _psMerge(F.names[mainCat], Y.cats[mainCat], 'gamesPlayed', league) : null;
    return {
      year: yr,
      g: _psHas(g) ? String(g) : null,
      team: Y.slugs.map(function (sl) { return (teamBySlug[sl] && teamBySlug[sl].abbr) || null; }).filter(Boolean).join('/') || null,
      v: cols.map(function (c) { return _psShow(Y.cats[c[1]] ? _psMerge(F.names[c[1]], Y.cats[c[1]], c[2], league) : null); })
    };
  };
  const prevYear = years.filter(function (y) { return y < cur; })[0];
  const cg = _psCell(F.names[mainCat], F.totals[mainCat], 'gamesPlayed');
  const career = { g: _psHas(cg) ? String(cg) : null, seasons: years.length, v: cols.map(function (c) { return _psShow(_psCell(F.names[c[1]], F.totals[c[1]], c[2])); }) };

  // Every game this season, newest first (playoff and bowl games included)
  const log = [];
  if (gl && Array.isArray(gl.names) && Array.isArray(gl.seasonTypes)) {
    const ev = gl.events || {};
    gl.seasonTypes.forEach(function (st) {
      const post = /post/i.test(String(st && st.displayName || ''));
      ((st && st.categories) || []).forEach(function (cat) {
        ((cat && cat.events) || []).forEach(function (e) {
          const info = ev[e.eventId] || {};
          log.push({
            wk: post ? null : (info.week != null ? info.week : null),
            post: post,
            date: info.gameDate || null,
            at: info.atVs || null,
            opp: (info.opponent && (info.opponent.abbreviation || info.opponent.displayName)) || null,
            res: info.gameResult || null,
            score: info.score || null,
            v: cols.map(function (c) { return _psShow(_psCell(gl.names, e.stats || [], c[2])); })
          });
        });
      });
    });
    log.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
  }
  const result = { league: league, id: id, pos: F.pos, group: group, team: team, cols: cols.map(function (c) { return c[0]; }), cur: cur, season: seasonRow(cur), prev: prevYear ? seasonRow(prevYear) : null, career: career, log: log,
    // v7.107.0: his last five seasons, newest first, for the card in the offseason
    recent: years.slice(0, 5).map(seasonRow).filter(Boolean) };
  if (req.query.debug) result.debug = { cats: Object.keys(F.names), years: years, logFeed: gl ? { names: gl.names, types: (gl.seasonTypes || []).map(function (st) { return st.displayName; }), events: Object.keys(gl.events || {}).length } : null };
  // in season the lines move every week (and during games); otherwise they sit
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
  res.status(200).json(result);
}

// ── BASKETBALL STAT LINES FOR THE PLAYER CARD (v7.87.0) ──────────────────
// What football's card has, for the NBA and WNBA: this season, last season
// and his career as per-game averages (PTS REB AST FG% 3P%), then every
// game this season, newest first, as box-score lines (PTS REB AST FG 3PT).
// Same two ESPN feeds as football (…/athletes/{id}/stats and /gamelog).
// Each column lists a few names because ESPN's basketball names drift
// between feeds; the first one the feed carries is used. ?debug=1 returns
// the category and column names the feeds actually sent.
// Seasons: the NBA's 2026-27 season is ESPN year 2027 (labelled "2026-27");
// the WNBA's season is its calendar year. College basketball counts like the
// NBA (2026-27 is ESPN year 2027; it tips off in November).
var _BK_SEASON_COLS = [
  ['PTS', ['avgPoints']],
  ['REB', ['avgRebounds', 'avgTotalRebounds']],
  ['AST', ['avgAssists']],
  ['FG%', ['fieldGoalPct']],
  ['3P%', ['threePointFieldGoalPct', 'threePointPct']]
];
var _BK_LOG_COLS = [
  ['PTS', ['points']],
  ['REB', ['totalRebounds', 'rebounds']],
  ['AST', ['assists']],
  ['FG', ['fieldGoalsMade-fieldGoalsAttempted']],
  ['3PT', ['threePointFieldGoalsMade-threePointFieldGoalsAttempted']]
];
function _bkCurYear(league, now) {
  var d = now || new Date();
  if (league === 'nba' || league === 'cbb') return d.getMonth() >= 9 ? d.getFullYear() + 1 : d.getFullYear(); // Oct onward is next year's season
  return d.getFullYear();
}
function _bkLabel(league, yr) { return league === 'nba' || league === 'cbb' ? (yr - 1) + '-' + String(yr).slice(2) : String(yr); }
// the first category + name the feed carries for one column
function _bkFind(F, cands) {
  for (var i = 0; i < cands.length; i++) for (var c in F.names) if (F.names[c].indexOf(cands[i]) !== -1) return { cat: c, name: cands[i] };
  return null;
}
function _bkFmt(n, name) {
  if (n == null || !isFinite(n)) return '—';
  return /pct/i.test(name) ? n.toFixed(1) : (Math.round(n * 10) / 10).toFixed(1);
}
// one season's value; two teams' rows (a traded player) are combined —
// averages weighted by games, percentages from made/attempted when the
// feed's totals category has them
function _bkSeasonVal(F, Y, loc) {
  var rows = Y.cats[loc.cat];
  if (!rows || !rows.length) return null;
  var names = F.names[loc.cat];
  if (rows.length === 1) return _psCell(names, rows[0], loc.name);
  var gi = names.indexOf('gamesPlayed');
  if (/pct/i.test(loc.name)) {
    var key = loc.name === 'fieldGoalPct' ? 'fieldGoalsMade-fieldGoalsAttempted' : 'threePointFieldGoalsMade-threePointFieldGoalsAttempted';
    var tl = null;
    for (var c in F.names) if (F.names[c].indexOf(key) !== -1 && Y.cats[c]) tl = c;
    if (tl) {
      var a = 0, b = 0;
      Y.cats[tl].forEach(function (r) { var m = String(_psCell(F.names[tl], r, key) || '').match(/^([\d.]+)-([\d.]+)$/); if (m) { a += Number(m[1]); b += Number(m[2]); } });
      if (b) return _bkFmt(a / b * 100, loc.name);
    }
  }
  if (gi === -1) return null;
  var t = 0, g = 0;
  rows.forEach(function (r) { var v = _plNum(r[names.indexOf(loc.name)]), n = _plNum(r[gi]); if (v != null && n) { t += v * n; g += n; } });
  return g ? _bkFmt(t / g, loc.name) : null;
}
// ── SEASON SCORING AVERAGES, SEVERAL PLAYERS AT ONCE (v7.117.0) ─────────
// The live basketball Cheat Sheet prints each player's season points per
// game in small type beside tonight's points. One call carries up to 16
// ids (?mode=pavg&league=nba&ids=1,2,3); each is read from the same ESPN
// season feed the player card uses (…/athletes/{id}/stats), this season
// only. A player with no line this season comes back null.
async function _playerAvgBk(req, res) {
  const league = String(req.query.league || '').toLowerCase();
  if (league !== 'nba' && league !== 'wnba' && league !== 'cbb') { res.status(400).json({ error: 'Averages are built for nba, wnba and cbb' }); return; }
  const ids = String(req.query.ids || '').split(',').map(function (x) { return x.replace(/[^0-9]/g, ''); }).filter(Boolean).slice(0, 16);
  const cur = _bkCurYear(league);
  const one = async function (id) {
    const raw = await _tpGetJson('https://site.web.api.espn.com/apis/common/v3/sports/' + LEAGUE_PATHS[league] + '/athletes/' + id + '/stats');
    if (!raw || !Array.isArray(raw.categories)) return undefined; // ESPN didn't answer — not the same as "no line"
    const F = { names: {}, years: {} };
    raw.categories.forEach(function (cat) {
      if (!cat || !cat.name || !Array.isArray(cat.names)) return;
      F.names[cat.name] = cat.names;
      (cat.statistics || []).forEach(function (row) {
        const yr = row && row.season && Number(row.season.year);
        if (!yr) return;
        const Y = F.years[yr] || (F.years[yr] = { cats: {} });
        (Y.cats[cat.name] || (Y.cats[cat.name] = [])).push(row.stats || []);
      });
    });
    const loc = _bkFind(F, ['avgPoints']), Y = F.years[cur];
    if (!loc || !Y) return null;
    const v = _bkSeasonVal(F, Y, loc);
    return _psHas(v) ? String(v).trim() : null;
  };
  const vals = await Promise.all(ids.map(one));
  const avg = {}, missed = [];
  ids.forEach(function (id, i) { if (vals[i] === undefined) missed.push(id); else avg[id] = vals[i]; });
  // averages move once a game; a call ESPN half-answered is asked again sooner
  res.setHeader('Cache-Control', missed.length ? 's-maxage=60' : 's-maxage=3600, stale-while-revalidate');
  res.status(200).json({ league: league, season: cur, avg: avg, missed: missed });
}

async function _playerStatsBk(req, res, league) {
  let id = String(req.query.id || '').replace(/[^0-9]/g, '');
  const name = String(req.query.name || '').trim().slice(0, 80);
  if (!id && name) { const hits = await _bioIdsByName(league, name); if (hits.length === 1) id = hits[0]; }
  if (!id) { res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate'); res.status(200).json({ error: 'No player' }); return; }
  const base = 'https://site.web.api.espn.com/apis/common/v3/sports/' + LEAGUE_PATHS[league] + '/athletes/' + id;
  const cur = _bkCurYear(league);
  const parts = await Promise.all([_tpGetJson(base + '/stats'), _tpGetJson(base + '/gamelog?season=' + cur)]);
  const raw = parts[0], gl = parts[1];
  if (!raw || !Array.isArray(raw.categories)) { res.status(200).json({ error: 'No stats from ESPN' }); return; }
  const F = { names: {}, totals: {}, years: {}, pos: null, posYear: 0 };
  const teamBySlug = {};
  Object.keys(raw.teams || {}).forEach(function (k) { const t = raw.teams[k] || {}; teamBySlug[k] = { abbr: t.abbreviation || null, name: t.displayName || t.name || null }; });
  raw.categories.forEach(function (cat) {
    if (!cat || !cat.name || !Array.isArray(cat.names)) return;
    F.names[cat.name] = cat.names;
    F.totals[cat.name] = cat.totals || [];
    (cat.statistics || []).forEach(function (row) {
      const yr = row && row.season && Number(row.season.year);
      if (!yr) return;
      const Y = F.years[yr] || (F.years[yr] = { cats: {}, slugs: [] });
      (Y.cats[cat.name] || (Y.cats[cat.name] = [])).push(row.stats || []);
      if (row.teamSlug && Y.slugs.indexOf(row.teamSlug) === -1) Y.slugs.push(row.teamSlug);
      if (row.position && yr >= F.posYear) { F.pos = row.position; F.posYear = yr; }
    });
  });
  const locs = _BK_SEASON_COLS.map(function (c) { return _bkFind(F, c[1]); });
  const gLoc = _bkFind(F, ['gamesPlayed']);
  const years = Object.keys(F.years).map(Number).sort(function (a, b) { return b - a; });
  const latest = years.length ? F.years[years[0]] : null;
  const slug = latest && latest.slugs[latest.slugs.length - 1];
  const team = slug && teamBySlug[slug] ? teamBySlug[slug].name : null;
  const debug = req.query.debug ? { cats: F.names, years: years, logNames: gl && gl.names, logTypes: gl && (gl.seasonTypes || []).map(function (st) { return st.displayName; }) } : undefined;
  if (locs.filter(Boolean).length < 3 || !years.length) {
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate');
    res.status(200).json({ league: league, id: id, pos: F.pos, team: team, none: true, debug: debug });
    return;
  }
  const seasonRow = function (yr) {
    const Y = F.years[yr];
    if (!Y) return null;
    const g = gLoc && Y.cats[gLoc.cat] ? (Y.cats[gLoc.cat].length === 1 ? _psCell(F.names[gLoc.cat], Y.cats[gLoc.cat][0], 'gamesPlayed') : _psMerge(F.names[gLoc.cat], Y.cats[gLoc.cat], 'gamesPlayed', league)) : null;
    return {
      year: yr, label: _bkLabel(league, yr),
      g: _psHas(g) ? String(g) : null,
      team: Y.slugs.map(function (sl) { return (teamBySlug[sl] && teamBySlug[sl].abbr) || null; }).filter(Boolean).join('/') || null,
      v: locs.map(function (l) { return l ? _psShow(_bkSeasonVal(F, Y, l)) : '—'; })
    };
  };
  const prevYear = years.filter(function (y) { return y < cur; })[0];
  const cg = gLoc ? _psCell(F.names[gLoc.cat], F.totals[gLoc.cat], 'gamesPlayed') : null;
  const career = { g: _psHas(cg) ? String(cg) : null, seasons: years.length, v: locs.map(function (l) { return l ? _psShow(_psCell(F.names[l.cat], F.totals[l.cat], l.name)) : '—'; }) };

  const log = [];
  let logCols = _BK_LOG_COLS.map(function (c) { return c[0]; });
  if (gl && Array.isArray(gl.names) && Array.isArray(gl.seasonTypes)) {
    const pick = _BK_LOG_COLS.map(function (c) { for (var i = 0; i < c[1].length; i++) if (_psCarries(gl.names, c[1][i])) return c[1][i]; return null; });
    const ev = gl.events || {};
    gl.seasonTypes.forEach(function (st) {
      const tn = String(st && st.displayName || '');
      if (/pre/i.test(tn)) return; // preseason games aren't his line
      const post = /post|playoff/i.test(tn), cup = /cup|in-season/i.test(tn);
      ((st && st.categories) || []).forEach(function (cat) {
        ((cat && cat.events) || []).forEach(function (e) {
          const info = ev[e.eventId] || {};
          const dt = info.gameDate ? new Date(info.gameDate) : null;
          log.push({
            post: post,
            tag: post ? (league === 'cbb' ? 'NCAA' : 'Playoffs') : cup ? 'Cup' : (dt && !isNaN(dt) ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }) : ''),
            date: info.gameDate || null,
            at: info.atVs || null,
            opp: (info.opponent && (info.opponent.abbreviation || info.opponent.displayName)) || null,
            res: info.gameResult || null,
            score: info.score || null,
            v: pick.map(function (n) { return n ? _psShow(_psCell(gl.names, e.stats || [], n)) : '—'; })
          });
        });
      });
    });
    log.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
  }
  const result = { league: league, id: id, pos: F.pos, group: 'bk', team: team, cols: _BK_SEASON_COLS.map(function (c) { return c[0]; }), logCols: logCols, perGame: true, cur: cur, curLabel: _bkLabel(league, cur), season: seasonRow(cur), prev: prevYear ? seasonRow(prevYear) : null, career: career, log: log,
    // v7.107.0: his last five seasons, newest first, for the card in the offseason
    recent: years.slice(0, 5).map(seasonRow).filter(Boolean) };
  if (debug) result.debug = debug;
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
  res.status(200).json(result);
}

async function _playerSearch(req, res) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) { res.status(200).json({ players: [] }); return; }
  const enc = encodeURIComponent(q);
  const v3 = await _tpGetJson('https://site.web.api.espn.com/apis/common/v3/search?region=us&lang=en&query=' + enc + '&limit=25&mode=prefix&type=player');
  let items = (v3 && Array.isArray(v3.items)) ? v3.items : [];
  let players = items.map(_searchItemToPlayer).filter(Boolean);
  let v2 = null;
  if (!players.length) {
    v2 = await _tpGetJson('https://site.web.api.espn.com/apis/search/v2?region=us&lang=en&limit=25&query=' + enc);
    const groups = (v2 && Array.isArray(v2.results)) ? v2.results : [];
    items = [];
    groups.forEach(function (g) {
      if (!g || !/player|athlete/i.test(String(g.type || ''))) return;
      (g.contents || []).forEach(function (c) { items.push(Object.assign({ type: 'player' }, c)); });
    });
    players = items.map(_searchItemToPlayer).filter(Boolean);
  }
  if (req.query.debug) {
    res.status(200).json({
      players: players,
      debug: {
        v3Keys: v3 ? Object.keys(v3) : null,
        v3Sample: (v3 && v3.items || []).slice(0, 2),
        v2Keys: v2 ? Object.keys(v2) : null,
        v2Types: v2 && v2.results ? v2.results.map(function (g) { return g && g.type; }) : null,
        v2Sample: items.slice(0, 2)
      }
    });
    return;
  }
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  res.status(200).json({ players: players.slice(0, 20) });
}


// ── TIME OF POSSESSION FROM THE DRIVES (v7.2.1) ─────────────────────────
// Each finished drive (and the one in progress) says how long it took and
// whose it was; adding those up gives time of possession even when the box
// score's team stats don't include it yet.
function _fbPossession(data, away, home) {
  var d = data && data.drives;
  if (!d) return null;
  var list = (d.previous || []).slice();
  if (d.current && list.indexOf(d.current) === -1 && !list.some(function (x) { return x.id != null && x.id === d.current.id; })) list.push(d.current);
  var secs = function (v) { var m = String(v || '').match(/^(\d+):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
  var a = 0, h = 0;
  list.forEach(function (dr) {
    var t = secs(dr.timeElapsed && (dr.timeElapsed.displayValue || dr.timeElapsed.value));
    var id = dr.team && String(dr.team.id);
    if (id === String(home.id)) h += t; else if (id === String(away.id)) a += t;
  });
  return a + h > 0 ? { a: a, h: h } : null;
}

// ── PLAYER PROFILE (v7.3.0) ─────────────────────────────────────────────
// GET /api/espn?league=nfl&mode=player&id=<espn athlete id>[&debug=1]
// A "get to know the player" page, not a stats source of truth: who he
// is, where he stands this season, his career arc and a few derived
// notables. Five ESPN pieces are fetched side by side and each fails soft
// to null, so a missing depth chart never costs the bio, and so on.
// Untested against live responses — add &debug=1 to see which pieces came
// back and their top-level shape.
function _plNum(v) {
  if (v == null || v === '') return null;
  var n = Number(String(v).replace(/,/g, ''));
  return isFinite(n) ? n : null;
}
function _plSeasonYear(now) {
  var d = now || new Date();
  // NFL seasons run Sep–Feb: January/February games belong to last year's season.
  return d.getMonth() < 2 ? d.getFullYear() - 1 : (d.getMonth() < 7 ? d.getFullYear() - 1 : d.getFullYear());
}
function _plGroup(pos) {
  var p = String(pos || '').toUpperCase();
  if (p === 'QB') return 'qb';
  if (p === 'RB' || p === 'FB' || p === 'HB') return 'rb';
  if (p === 'WR' || p === 'TE') return 'rec';
  if (p === 'PK' || p === 'K') return 'k';
  if (p === 'P') return 'p';
  if (/^(DE|DT|NT|DL|LB|ILB|OLB|MLB|CB|S|FS|SS|DB|EDGE)$/.test(p)) return 'def';
  if (/^(OT|OG|G|T|C|OL|LS)$/.test(p)) return 'ol';
  return 'other';
}
// What each position group shows. `cat` is the ESPN stat category, `names`
// the stat keys to try in order (the career and core feeds don't always
// agree on a name). `min` is the volume a season needs before it's the
// season worth showing (a backup's two mop-up snaps aren't "where he stands").
var _PL_DEFS = {
  qb: {
    tiles: [
      { label: 'Pass yds', cat: 'passing', names: ['passingYards'] },
      { label: 'Comp %', cat: 'passing', names: ['completionPct', 'completionPercentage'], pct: true },
      { label: 'TD–INT', pair: [{ cat: 'passing', names: ['passingTouchdowns'] }, { cat: 'passing', names: ['interceptions'] }] },
      { label: 'Rating', cat: 'passing', names: ['QBRating', 'quarterbackRating', 'passerRating'] }
    ],
    volume: { cat: 'passing', names: ['passingAttempts'], min: 40 },
    arc: { label: 'Passing yards by season', cat: 'passing', names: ['passingYards'], short: 'pass yds' },
    extra: { cat: 'passing', names: ['passingTouchdowns'], short: 'TD' },
    totals: [
      { label: 'Pass yds', cat: 'passing', names: ['passingYards'] },
      { label: 'TD–INT', pair: [{ cat: 'passing', names: ['passingTouchdowns'] }, { cat: 'passing', names: ['interceptions'] }] },
      { label: 'Comp %', cat: 'passing', names: ['completionPct', 'completionPercentage'], pct: true }
    ]
  },
  rb: {
    tiles: [
      { label: 'Rush yds', cat: 'rushing', names: ['rushingYards'] },
      { label: 'Yds / carry', cat: 'rushing', names: ['yardsPerRushAttempt', 'rushingYardsPerAttempt'] },
      { label: 'Rush TD', cat: 'rushing', names: ['rushingTouchdowns'] },
      { label: 'Rec yds', cat: 'receiving', names: ['receivingYards'] }
    ],
    volume: { cat: 'rushing', names: ['rushingAttempts'], min: 25 },
    arc: { label: 'Rushing yards by season', cat: 'rushing', names: ['rushingYards'], short: 'rush yds' },
    extra: { cat: 'rushing', names: ['rushingTouchdowns'], short: 'TD' },
    totals: [
      { label: 'Rush yds', cat: 'rushing', names: ['rushingYards'] },
      { label: 'Rush TD', cat: 'rushing', names: ['rushingTouchdowns'] },
      { label: 'Rec yds', cat: 'receiving', names: ['receivingYards'] }
    ]
  },
  rec: {
    tiles: [
      { label: 'Rec yds', cat: 'receiving', names: ['receivingYards'] },
      { label: 'Catches', cat: 'receiving', names: ['receptions'] },
      { label: 'Rec TD', cat: 'receiving', names: ['receivingTouchdowns'] },
      { label: 'Yds / catch', cat: 'receiving', names: ['yardsPerReception'] }
    ],
    volume: { cat: 'receiving', names: ['receptions'], min: 8 },
    arc: { label: 'Receiving yards by season', cat: 'receiving', names: ['receivingYards'], short: 'rec yds' },
    extra: { cat: 'receiving', names: ['receivingTouchdowns'], short: 'TD' },
    totals: [
      { label: 'Catches', cat: 'receiving', names: ['receptions'] },
      { label: 'Rec yds', cat: 'receiving', names: ['receivingYards'] },
      { label: 'Rec TD', cat: 'receiving', names: ['receivingTouchdowns'] }
    ]
  },
  def: {
    tiles: [
      { label: 'Tackles', cat: 'defensive', names: ['totalTackles'] },
      { label: 'Sacks', cat: 'defensive', names: ['sacks'] },
      { label: 'INT', cat: 'defensiveInterceptions', names: ['interceptions'] },
      { label: 'Passes def.', cat: 'defensive', names: ['passesDefended'] }
    ],
    volume: { cat: 'defensive', names: ['totalTackles'], min: 10 },
    arc: { label: 'Tackles by season', cat: 'defensive', names: ['totalTackles'], short: 'tackles' },
    extra: { cat: 'defensive', names: ['sacks'], short: 'sacks' },
    totals: [
      { label: 'Tackles', cat: 'defensive', names: ['totalTackles'] },
      { label: 'Sacks', cat: 'defensive', names: ['sacks'] },
      { label: 'INT', cat: 'defensiveInterceptions', names: ['interceptions'] }
    ]
  },
  k: {
    tiles: [
      { label: 'FG made', cat: 'kicking', names: ['fieldGoalsMade'] },
      { label: 'FG %', cat: 'kicking', names: ['fieldGoalPct'], pct: true },
      { label: 'Long', cat: 'kicking', names: ['longFieldGoalMade', 'longFieldGoal'] },
      { label: 'XP made', cat: 'kicking', names: ['extraPointsMade'] }
    ],
    volume: { cat: 'kicking', names: ['fieldGoalAttempts'], min: 5 },
    arc: { label: 'Field goals by season', cat: 'kicking', names: ['fieldGoalsMade'], short: 'FG' },
    totals: [
      { label: 'FG made', cat: 'kicking', names: ['fieldGoalsMade'] },
      { label: 'FG %', cat: 'kicking', names: ['fieldGoalPct'], pct: true },
      { label: 'XP made', cat: 'kicking', names: ['extraPointsMade'] }
    ]
  },
  p: {
    tiles: [
      { label: 'Punts', cat: 'punting', names: ['punts'] },
      { label: 'Avg', cat: 'punting', names: ['grossAvgPuntYards', 'puntAverage'] },
      { label: 'Net avg', cat: 'punting', names: ['netAvgPuntYards'] },
      { label: 'Inside 20', cat: 'punting', names: ['puntsInside20'] }
    ],
    volume: { cat: 'punting', names: ['punts'], min: 10 },
    arc: { label: 'Punts by season', cat: 'punting', names: ['punts'], short: 'punts' },
    totals: [
      { label: 'Punts', cat: 'punting', names: ['punts'] },
      { label: 'Avg', cat: 'punting', names: ['grossAvgPuntYards', 'puntAverage'] }
    ]
  }
};

// Career feed (common/v3 …/athletes/{id}/stats): categories with parallel
// names[] and per-season rows of stats[] strings. Flattened here to
// { byYear: { 2023: { teamId, passing: { passingYards: 4280, … } } }, totals }.
function _plCareer(data) {
  var out = { byYear: {}, totals: {}, teams: {} };
  if (!data) return out;
  if (data.teams && typeof data.teams === 'object') {
    Object.keys(data.teams).forEach(function (k) {
      var t = data.teams[k] || {};
      out.teams[String(t.id || k)] = { name: t.displayName || t.name || null, abbr: t.abbreviation || null };
    });
  }
  (data.categories || []).forEach(function (cat) {
    var names = cat.names || [];
    var cname = cat.name;
    if (!cname || !names.length) return;
    (cat.statistics || []).forEach(function (row) {
      var yr = row.season && (row.season.year || _plNum(row.season.displayName));
      if (!yr) return;
      var y = out.byYear[yr] || (out.byYear[yr] = { teamIds: [] });
      if (row.teamId != null && y.teamIds.indexOf(String(row.teamId)) === -1) y.teamIds.push(String(row.teamId));
      if (row.teamSlug && !y.teamSlug) y.teamSlug = row.teamSlug;
      var c = y[cname] || (y[cname] = {});
      names.forEach(function (n, i) {
        var v = _plNum((row.stats || [])[i]);
        if (v == null) return;
        // A season split across two teams comes as two rows — add counts up.
        c[n] = (c[n] != null && !/pct|avg|per|rating|long/i.test(n)) ? c[n] + v : v;
      });
    });
    var tot = (cat.totals || []);
    if (tot.length) {
      var tc = out.totals[cname] || (out.totals[cname] = {});
      names.forEach(function (n, i) { var v = _plNum(tot[i]); if (v != null) tc[n] = v; });
    }
  });
  return out;
}
function _plPick(bag, cat, names) {
  var c = bag && bag[cat];
  if (!c) return null;
  for (var i = 0; i < names.length; i++) if (c[names[i]] != null) return c[names[i]];
  return null;
}
function _plFmt(v, pct) {
  if (v == null) return '—';
  if (pct) return (Math.round(v * 10) / 10) + '%';
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString('en-US');
  return String(Math.round(v * 10) / 10);
}
// Core feed (sports.core.api …/seasons/{y}/types/2/athletes/{id}/statistics)
// carries league ranks next to each value; flattened to cat → name → entry.
function _plCore(data) {
  var out = {};
  var cats = data && data.splits && data.splits.categories;
  (cats || []).forEach(function (c) {
    var m = out[c.name] || (out[c.name] = {});
    (c.stats || []).forEach(function (s) {
      if (!s || !s.name) return;
      m[s.name] = { value: _plNum(s.value), display: s.displayValue || null, rank: _plNum(s.rank), rankDisplay: s.rankDisplayValue || null };
    });
  });
  return out;
}
function _plCorePick(core, cat, names) {
  var c = core && core[cat];
  if (!c) return null;
  for (var i = 0; i < names.length; i++) if (c[names[i]]) return c[names[i]];
  return null;
}
function _plRoleFromDepth(depth, athleteId) {
  var best = null;
  (depth && (depth.depthchart || depth.items) || []).forEach(function (form) {
    var pos = form && form.positions;
    if (!pos) return;
    Object.keys(pos).forEach(function (k) {
      var slot = pos[k] || {};
      var list = slot.athletes || [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i] || {};
        var aid = a.id != null ? String(a.id) : String((a.athlete && a.athlete.id) || '');
        if (aid !== String(athleteId)) continue;
        if (!best || i < best.idx) {
          var top = list[0] || {};
          best = { idx: i, pos: (slot.position && (slot.position.abbreviation || slot.position.name)) || k.toUpperCase(), ahead: i > 0 ? (top.displayName || top.fullName || (top.athlete && top.athlete.displayName) || null) : null };
        }
        break;
      }
    });
  });
  return best;
}
function _plOrdinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

async function _playerProfile(req, res, path, league) {
  const id = String(req.query.id || '').replace(/[^0-9]/g, '');
  if (!id) { res.status(400).json({ error: 'Missing id' }); return; }
  const common = 'https://site.web.api.espn.com/apis/common/v3/sports/' + path + '/athletes/' + id;
  const nowYear = _plSeasonYear();
  const first = await Promise.all([
    _tpGetJson(common),
    _tpGetJson(common + '/stats'),
    _tpGetJson('https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams?limit=400')
  ]);
  const bioRaw = first[0], careerRaw = first[1], teamsRaw = first[2];
  const a = (bioRaw && (bioRaw.athlete || bioRaw)) || {};
  if (!a.displayName && !a.fullName) { res.status(502).json({ error: 'No player data from ESPN' }); return; }

  // Team lookup by id, from the league team list (names + colors).
  const teamById = {};
  const tl = (((teamsRaw && teamsRaw.sports) || [])[0] || {}).leagues;
  (((tl || [])[0] || {}).teams || []).forEach(function (t) {
    const tm = t.team || {};
    if (tm.id != null) teamById[String(tm.id)] = { id: String(tm.id), name: tm.displayName || tm.name, short: tm.shortDisplayName || tm.name, abbr: tm.abbreviation, color: _hex(tm.color), alt: _hex(tm.alternateColor) };
  });
  const career = _plCareer(careerRaw);
  Object.keys(career.teams).forEach(function (k) { if (!teamById[k]) teamById[k] = { id: k, name: career.teams[k].name, short: career.teams[k].name, abbr: career.teams[k].abbr }; });

  const pos = (a.position && (a.position.abbreviation || a.position.name)) || null;
  const group = _plGroup(pos);
  const def = _PL_DEFS[group] || null;
  const tm = a.team || {};
  const teamId = tm.id != null ? String(tm.id) : null;
  const team = teamId ? Object.assign({}, teamById[teamId] || {}, { id: teamId, name: tm.displayName || (teamById[teamId] || {}).name || null, abbr: tm.abbreviation || (teamById[teamId] || {}).abbr || null, color: _hex(tm.color) || (teamById[teamId] || {}).color || null }) : null;

  // Which season is "where he stands": this one once he has real volume in
  // it, otherwise the latest season where he did.
  const years = Object.keys(career.byYear).map(Number).sort(function (x, y) { return x - y; });
  let standYear = null;
  if (def) {
    for (let i = years.length - 1; i >= 0; i--) {
      const v = _plPick(career.byYear[years[i]], def.volume.cat, def.volume.names);
      if (v != null && v >= def.volume.min) { standYear = years[i]; break; }
    }
  }
  const second = await Promise.all([
    standYear ? _tpGetJson('https://sports.core.api.espn.com/v2/sports/' + path.replace('football/', 'football/leagues/') + '/seasons/' + standYear + '/types/2/athletes/' + id + '/statistics') : null,
    teamId ? _tpGetJson('https://site.api.espn.com/apis/site/v2/sports/' + path + '/teams/' + teamId + '/depthcharts') : null
  ]);
  const core = _plCore(second[0]);
  const depth = _plRoleFromDepth(second[1], id);

  // Where he stands: four tiles, value + league rank when the core feed has it.
  let stand = null;
  if (def && standYear) {
    const row = career.byYear[standYear];
    const tile = function (t) {
      if (t.pair) {
        const a1 = _plCorePick(core, t.pair[0].cat, t.pair[0].names), b1 = _plCorePick(core, t.pair[1].cat, t.pair[1].names);
        const av = a1 && a1.value != null ? a1.value : _plPick(row, t.pair[0].cat, t.pair[0].names);
        const bv = b1 && b1.value != null ? b1.value : _plPick(row, t.pair[1].cat, t.pair[1].names);
        return { label: t.label, value: (av == null ? '—' : Math.round(av)) + '–' + (bv == null ? '—' : Math.round(bv)), rank: a1 && a1.rank ? a1.rank : null, rankDisplay: a1 && a1.rankDisplay ? a1.rankDisplay : null };
      }
      const c = _plCorePick(core, t.cat, t.names);
      const v = c && c.value != null ? c.value : _plPick(row, t.cat, t.names);
      return { label: t.label, value: _plFmt(v, t.pct), rank: c && c.rank ? c.rank : null, rankDisplay: c && c.rankDisplay ? c.rankDisplay : null };
    };
    stand = { year: standYear, current: standYear === nowYear, tiles: def.tiles.map(tile) };
  }

  // Career arc: one headline number per season, plus the team timeline.
  let arc = null;
  if (def) {
    const seasons = years.map(function (y) {
      const r = career.byYear[y];
      const tid = r.teamIds[r.teamIds.length - 1] || null;
      return { year: y, value: _plPick(r, def.arc.cat, def.arc.names), extra: def.extra ? _plPick(r, def.extra.cat, def.extra.names) : null, teamId: tid, teamAbbr: tid && teamById[tid] ? teamById[tid].abbr : null, partial: y === nowYear };
    }).filter(function (s) { return s.value != null; });
    const stints = [];
    years.forEach(function (y) {
      const r = career.byYear[y];
      r.teamIds.forEach(function (tid) {
        const last = stints[stints.length - 1];
        if (last && last.teamId === tid) { last.to = y; return; }
        const t = teamById[tid] || {};
        stints.push({ teamId: tid, name: t.name || null, short: t.short || t.name || null, abbr: t.abbr || null, from: y, to: y });
      });
    });
    const totals = def.totals.map(function (t) {
      if (t.pair) {
        const x = _plPick(career.totals, t.pair[0].cat, t.pair[0].names), z = _plPick(career.totals, t.pair[1].cat, t.pair[1].names);
        return { label: t.label, value: (x == null ? '—' : Math.round(x)) + '–' + (z == null ? '—' : Math.round(z)) };
      }
      return { label: t.label, value: _plFmt(_plPick(career.totals, t.cat, t.names), t.pct) };
    });
    arc = { label: def.arc.label, short: def.arc.short, extraShort: def.extra ? def.extra.short : null, seasons: seasons, stints: stints, totals: totals };
  }

  // Draft: the structured object when present, else ESPN's display string
  // ("2022: Rd 7, Pk 262 (SF)").
  let draft = null;
  if (a.draft && (a.draft.year || a.draft.round)) {
    draft = { year: _plNum(a.draft.year), round: _plNum(a.draft.round), pick: _plNum(a.draft.selection || a.draft.pick), team: a.draft.team ? (a.draft.team.displayName || a.draft.team.abbreviation || null) : null };
  } else if (a.displayDraft) {
    const m = String(a.displayDraft).match(/(\d{4}).*?Rd\s*(\d+).*?Pk\s*(\d+)(?:\s*\(([^)]+)\))?/i);
    if (m) draft = { year: _plNum(m[1]), round: _plNum(m[2]), pick: _plNum(m[3]), team: m[4] || null };
  }
  if (draft && draft.team && teamById) {
    const hit = Object.keys(teamById).map(function (k) { return teamById[k]; }).filter(function (t) { return t.abbr === draft.team; })[0];
    if (hit) draft.team = hit.name;
  }

  // Experience: ESPN's own label, else seasons since the draft, else seasons played.
  let season = null;
  const dx = a.displayExperience || (a.experience && a.experience.displayValue) || null;
  const dxm = dx ? String(dx).match(/(\d+)/) : null;
  if (dxm) season = _plOrdinal(Number(dxm[1]));
  else if (a.experience && a.experience.years != null) season = _plOrdinal(Number(a.experience.years) + 1);
  else if (draft && draft.year) season = _plOrdinal(nowYear - draft.year + 1);
  else if (years.length) season = _plOrdinal(years.length);

  // Notables, all derived from the data above — no invented facts.
  const notable = [];
  if (draft && draft.pick) {
    notable.push({ title: draft.round === 1 ? 'First-round pick' : 'Pick ' + draft.pick + ' of the ' + draft.year + ' draft', detail: (draft.round === 1 ? 'No. ' + draft.pick + ' overall in ' + draft.year : 'Round ' + draft.round) + (draft.team ? ' · ' + draft.team : '') });
  } else if (years.length) {
    notable.push({ title: 'Went undrafted', detail: 'Made it to the NFL without being drafted' });
  }
  if (arc && arc.seasons.length > 1) {
    const done = arc.seasons.filter(function (s) { return !s.partial; });
    const bestS = (done.length ? done : arc.seasons).slice().sort(function (x, y) { return y.value - x.value; })[0];
    if (bestS) notable.push({ title: 'Best season · ' + bestS.year, detail: _plFmt(bestS.value) + ' ' + arc.short + (bestS.extra != null ? ' · ' + _plFmt(bestS.extra) + ' ' + arc.extraShort : '') + (bestS.teamAbbr ? ' · ' + bestS.teamAbbr : '') });
  }
  if (arc && arc.stints.length) {
    const names = [];
    arc.stints.forEach(function (s) { if (s.short && names.indexOf(s.short) === -1) names.push(s.short); });
    if (names.length === 1) notable.push({ title: 'One-team career', detail: 'With ' + (arc.stints[0].name || names[0]) + ' since ' + arc.stints[0].from });
    else if (names.length > 1) notable.push({ title: names.length + ' teams', detail: names.join(' → ') });
  }

  const inj = (a.injuries || [])[0];
  const status = inj && (inj.status || (inj.type && inj.type.description)) ? String(inj.status || inj.type.description) : null;
  const college = a.college ? (a.college.shortName || a.college.name || null) : null;

  const result = {
    id: id,
    name: a.displayName || a.fullName,
    first: a.firstName || null,
    last: a.lastName || null,
    jersey: a.jersey || null,
    pos: pos,
    posName: (a.position && a.position.displayName) || null,
    group: group,
    team: team,
    headshot: (a.headshot && a.headshot.href) || null,
    age: a.age != null ? a.age : null,
    height: a.displayHeight || null,
    weight: a.displayWeight || null,
    college: college,
    draft: draft,
    season: season,
    status: status,
    role: depth ? { pos: depth.pos, depth: depth.idx + 1, ahead: depth.ahead } : null,
    stand: stand,
    arc: arc,
    notable: notable
  };
  if (req.query.debug) {
    result.debug = {
      bioKeys: bioRaw ? Object.keys(a) : null,
      careerCats: careerRaw ? (careerRaw.categories || []).map(function (c) { return { name: c.name, names: c.names, rows: (c.statistics || []).length }; }) : null,
      careerTopKeys: careerRaw ? Object.keys(careerRaw) : null,
      coreCats: second[0] && second[0].splits ? (second[0].splits.categories || []).map(function (c) { return c.name; }) : null,
      coreSample: second[0] && second[0].splits && second[0].splits.categories && second[0].splits.categories[0] ? JSON.stringify(second[0].splits.categories[0].stats && second[0].splits.categories[0].stats[0]) : null,
      depthKeys: second[1] ? Object.keys(second[1]) : null,
      standYear: standYear, nowYear: nowYear
    };
  }
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  res.status(200).json(result);
}


// ── SEASON PHASE (v7.40.0) ───────────────────────────────────────────────
// GET /api/espn?mode=phases → { leagues: { nfl: { phase, label }, … } }
// One line per league for the Games page's tiles: "Week 6", "Preseason",
// "Regular season", the playoff round ("Semifinals", "Finals"), "Offseason".
// phase is 'pre' | 'reg' | 'post' | 'off'.
//   · football: ESPN's scoreboard carries the season calendar (every week
//     with its dates and name — "Week 6", "Wild Card", "Super Bowl"), so the
//     label is whichever entry today falls in
//   · everything else: the league's scoreboard carries the season's type,
//     and a playoff game's note names the round ("West Semifinals - Game 3").
//     The game that counts is one in progress, else the next one up, else
//     the last one played; on a playoff off-day the nearest game day is
//     looked up from the season calendar.
// Any league that fails to load is simply left out; the app keeps what it had.
var PHASE_LEAGUES = ['nfl', 'cfb', 'nba', 'wnba', 'cbb', 'nhl', 'mls', 'nwsl'];
var PHASE_WORDS = { pre: 'Preseason', reg: 'Regular season', post: 'Playoffs', off: 'Offseason' };
async function _phGet(url, ms, why) {
  var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 8000) : null;
  try {
    var r = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!r.ok) { if (why) why.push('HTTP ' + r.status + ' ' + url.split('/sports/')[1]); return null; }
    return await r.json();
  } catch (e) { if (why) why.push(String(e && e.name || e) + ' ' + url.split('/sports/')[1]); return null; } finally { if (tm) clearTimeout(tm); }
}
// A season type's name or slug → 'pre' | 'reg' | 'post' | 'off' | null
function _phKind(text) {
  var t = String(text || '').toLowerCase();
  if (!t) return null;
  if (/off[- ]?season/.test(t)) return 'off';
  if (/pre[- ]?season|exhibition/.test(t)) return 'pre';
  if (/regular/.test(t)) return 'reg';
  if (/post[- ]?season|play[- ]?off|play[- ]?in|final|championship|round|bowl|mls[- ]cup/.test(t)) return 'post';
  return null;
}
// "West Semifinals - Game 3" → "Semifinals"; "East Finals - Game 1" →
// "Conference finals"; "WNBA Finals - Game 2" → "Finals"
function _phRound(headline) {
  var t = String(headline || '').replace(/\s*[-–,]\s*Game\s*\d+.*$/i, '').replace(/\s*[-–,]\s*(?:Leg|Match)\s*\d+.*$/i, '').trim();
  if (!t) return '';
  var confRe = /^(?:east(?:ern)?|west(?:ern)?)(?:\s+conf(?:erence)?\.?)?\s+/i;
  var conf = confRe.test(t);
  t = t.replace(confRe, '').replace(/^(?:nba|wnba|nhl|mls|nwsl)\s+/i, '').replace(/^(?:(?:audi\s+)?mls cup|stanley cup|nwsl)\s+playoffs\s*[-–:·]?\s*/i, '').trim();
  if (conf && /^finals?$/i.test(t)) return 'Conference finals';
  if (/^cup$/i.test(t)) return 'MLS Cup';
  return t.length > 28 ? '' : t;
}
function _phFromSlug(slug) {
  var s = String(slug || '').toLowerCase();
  if (!s || /^(post-?season|playoffs?|regular-season|pre-?season|off-?season)$/.test(s)) return '';
  if (/play-?in/.test(s)) return 'Play-In';
  return s.split('-').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' ');
}
function _phFootball(league, sb, now) {
  var lg = (sb && sb.leagues && sb.leagues[0]) || {};
  var cal = Array.isArray(lg.calendar) ? lg.calendar : [];
  var t = now.getTime(), sect = null, hit = null;
  cal.forEach(function (c) {
    if (!c || typeof c !== 'object') return;
    var cs = Date.parse(c.startDate), ce = Date.parse(c.endDate);
    if (!(t >= cs && t < ce)) return;
    sect = c;
    (c.entries || []).forEach(function (e) {
      var es = Date.parse(e && e.startDate), ee = Date.parse(e && e.endDate);
      if (t >= es && t < ee) hit = e;
    });
  });
  var seas = lg.season || {};
  var kind = sect ? _phKind(sect.label) : null;
  if (!kind) {
    var s0 = Date.parse(seas.startDate), s1 = Date.parse(seas.endDate);
    kind = (s1 && t > s1) || (s0 && t < s0) ? 'off' : _phKind(seas.type && seas.type.name);
  }
  if (!kind) return null;
  var label = PHASE_WORDS[kind];
  if (kind === 'post' && league === 'cfb') label = 'Bowl season';
  if (kind !== 'off') {
    if (hit && hit.label) label = String(hit.label);
    else if (kind === 'reg' && sb.week && sb.week.number != null) label = 'Week ' + sb.week.number;
  }
  return { phase: kind, label: label };
}
function _phEvents(sb) {
  return ((sb && sb.events) || []).map(function (e) {
    var comp = (e.competitions && e.competitions[0]) || {};
    var st = (e.status && e.status.type) || {};
    var note = (comp.notes || []).filter(function (n) { return n && n.headline; })[0];
    return { t: Date.parse(e.date), state: st.state || '', slug: (e.season && e.season.slug) || '', head: note ? note.headline : '' };
  }).filter(function (e) { return isFinite(e.t); });
}
// The league's "now" scoreboard gives today's games, the season's type and
// (calendar) every day of the season that has games. In the playoffs, when
// today has no game naming the round, the nearest game day is looked up:
// the next one within 8 days, else the last one within 3.
async function _phDaily(league, base, now, why) {
  var sb = await _phGet(base, 0, why);
  if (!sb) return null;
  var lg = (sb.leagues && sb.leagues[0]) || {}, seas = lg.season || {}, t = now.getTime();
  var evs = _phEvents(sb);
  var pick = function (list) {
    var live = list.filter(function (e) { return e.state === 'in'; });
    var next = list.filter(function (e) { return e.state === 'pre'; }).sort(function (a, b) { return a.t - b.t; });
    var last = list.filter(function (e) { return e.state === 'post'; }).sort(function (a, b) { return b.t - a.t; });
    return live[0] || next[0] || last[0] || list[0] || null;
  };
  var ref = pick(evs);
  var kind = (ref && _phKind(ref.slug)) || _phKind(seas.type && seas.type.name);
  var s0 = Date.parse(seas.startDate), s1 = Date.parse(seas.endDate);
  if (!ref && ((s1 && t > s1) || (s0 && t < s0))) kind = 'off';
  if (!kind) return null;
  var label = PHASE_WORDS[kind];
  if (kind === 'post') {
    var typeName = String((seas.type && seas.type.name) || '');
    var round = ref ? (_phRound(ref.head) || _phFromSlug(ref.slug)) : '';
    var going = evs.some(function (e) { return e.state !== 'post'; });
    if (!round || !going) {
      // game days on the calendar, as YYYY-MM-DD (they're stamped at midnight Pacific)
      var today = new Date(t - 7 * 3600e3).toISOString().slice(0, 10);
      var days = (Array.isArray(lg.calendar) ? lg.calendar : []).filter(function (d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d); }).map(function (d) { return d.slice(0, 10); }).sort();
      var plus = function (n) { return new Date(Date.parse(today + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
      var ahead = days.filter(function (d) { return d > today && d <= plus(8); })[0] || null;
      var back = days.filter(function (d) { return d < today && d >= plus(-3); }).pop() || null;
      // nothing on today, nothing ahead, nothing just played: the playoffs are over
      // (v7.90.0: ESPN's scoreboard goes on showing the last game long after it,
      // so a last game more than three days old counts as nothing just played)
      var stale = evs.length > 0 && t - Math.max.apply(null, evs.map(function (e) { return e.t; })) > 3 * 864e5;
      if (!going && !ahead && !back && (!evs.length || stale)) return { phase: 'off', label: PHASE_WORDS.off };
      if (!round) {
        var tries = [ahead, back].filter(Boolean);
        for (var i = 0; i < tries.length && !round; i++) {
          var day = await _phGet(base + '?dates=' + tries[i].replace(/-/g, ''));
          var r2 = pick(_phEvents(day));
          if (r2) round = _phRound(r2.head) || _phFromSlug(r2.slug);
        }
      }
    }
    // soccer names the stage in the season type itself ("Conference Semifinals")
    if (!round && typeName && !/^(post-?season|playoffs?)$/i.test(typeName)) round = _phRound(typeName);
    label = round || label;
    // v7.41.0: the round's series, for the Games page's playoff card
    try {
      var list = await _phSeries(league, base, sb, lg, now, label, why);
      // v7.90.0: the title series is decided: the season's over, whatever ESPN's season type still says
      if (list && list.length === 1 && list[0].final && list[0].over) return { phase: 'off', label: PHASE_WORDS.off };
      if (list && list.length) return { phase: kind, label: label, series: list };
    } catch (e) { if (why) why.push(league + ' series: ' + String(e && e.message || e)); }
  }
  return { phase: kind, label: label };
}

// ── COLLEGE BASKETBALL'S SEASON (v7.91.0) ─────────────────────────────────
// "Regular season" from November, "Conference tournaments" once today's
// games are conference tournament games, then the NCAA tournament by round
// ("March Madness · Sweet 16") — from the round ESPN writes in each game's
// note ("Men's Basketball Championship - East Region - Sweet 16"). No series
// cards: the bracket is its own screen, later.
var CBB_ROUNDS = [[/first four/i, 'First Four'], [/1st round|first round/i, 'First round'], [/2nd round|second round/i, 'Second round'], [/sweet 16|regional semi/i, 'Sweet 16'], [/elite (8|eight)|regional final/i, 'Elite Eight'], [/final four|national semi/i, 'Final Four'], [/national championship|championship game/i, 'Title game']];
function _phCbb(sb, now) {
  var lg = (sb && sb.leagues && sb.leagues[0]) || {}, seas = lg.season || {}, t = now.getTime();
  var evs = _phEvents(sb);
  var kind = _phKind(seas.type && seas.type.name) || (evs[0] && _phKind(evs[0].slug));
  var s0 = Date.parse(seas.startDate), s1 = Date.parse(seas.endDate);
  if (!evs.length && ((s1 && t > s1) || (s0 && t < s0))) kind = 'off';
  if (!kind) return null;
  var heads = evs.map(function (e) { return String(e.head || ''); });
  var ncaa = heads.filter(function (h) { return /men's basketball championship|ncaa/i.test(h); });
  if (ncaa.length) {
    var round = '';
    for (var i = 0; i < CBB_ROUNDS.length && !round; i++) if (ncaa.some(function (h) { return CBB_ROUNDS[i][0].test(h); })) round = CBB_ROUNDS[i][1];
    return { phase: 'post', label: 'March Madness' + (round ? ' \u00b7 ' + round : '') };
  }
  // (only late in the season: November's events are "tournaments" too)
  var mo = new Date(t - 5 * 3600e3).getUTCMonth();
  if ((mo === 1 || mo === 2) && heads.some(function (h) { return /tournament|championship/i.test(h) && !/invitational|classic|showcase|nit\b|cbi\b|crown/i.test(h); })) return { phase: 'post', label: 'Conference tournaments' };
  if (kind === 'post') return { phase: 'post', label: 'Postseason' };
  return { phase: kind, label: PHASE_WORDS[kind] };
}

// ── COLLEGE BASKETBALL POLLS (v7.91.0) ───────────────────────────────────
// /rankings → rankings[] { name, shortName, type, occurrence.displayValue,
// date, ranks[] { current, previous, points, firstPlaceVotes, trend,
// recordSummary, team { id, location, name, abbreviation, color,
// alternateColor, logos } }, others[] (also receiving votes) }. Read
// defensively: whatever's missing is left off the row.
function summarizeCbbRankings(data) {
  var row = function (r) {
    var t = (r && r.team) || {};
    var name = t.displayName || ((t.location || '') + ' ' + (t.name || '')).trim() || t.nickname || null;
    var logo = t.logo || (t.logos && t.logos[0] && t.logos[0].href) || null;
    return { rank: _num(r.current), prev: _num(r.previous), pts: _num(r.points), fpv: _num(r.firstPlaceVotes), trend: r.trend != null ? String(r.trend) : null,
      rec: r.recordSummary || null, id: t.id != null ? String(t.id) : null, name: name, short: t.shortDisplayName || t.location || t.nickname || name,
      abbr: t.abbreviation || null, color: _hex(t.color), alt: _hex(t.alternateColor), logo: logo };
  };
  return ((data && data.rankings) || []).map(function (p) {
    var ranks = (p.ranks || []).map(row).filter(function (r) { return r.rank && r.name; }).sort(function (a, b) { return a.rank - b.rank; });
    var others = (p.others || []).map(row).filter(function (r) { return r.name; }).sort(function (a, b) { return (b.pts || 0) - (a.pts || 0); });
    return { name: p.name || p.shortName || 'Poll', short: p.shortName || p.name || 'Poll', type: p.type || null,
      week: (p.occurrence && p.occurrence.displayValue) || null, date: p.date || null, ranks: ranks, others: others };
  }).filter(function (p) { return p.ranks.length; });
}

// ── THE ROUND'S SERIES (v7.41.0) ─────────────────────────────────────────
// Every series (or single game) of the playoff round being played, for the
// Games page's playoff card: the two teams, how many each has won, and the
// game to open — the one in progress or next up, else the last one played.
//   · the league's scoreboard for its next game day, plus the game days
//     around today from the season calendar (up to four more), so a series
//     that's off today is still found
//   · a game's note names the round and the conference ("East Semifinals -
//     Game 3"); its `series` block carries the wins
//   · `pair` + `to` say which two series meet next (the two East semifinals →
//     the East finals; the two semifinals of a league without conferences →
//     the finals); `final` marks the title series
// A matchup whose teams aren't set yet is left out.
var PH_TITLE = { nba: 'NBA Finals', wnba: 'WNBA Finals', nhl: 'Stanley Cup', mls: 'MLS Cup', nwsl: 'Championship' };
function _phConf(head) {
  var m = /^\s*(east|west)(?:ern)?\b/i.exec(String(head || ''));
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : null;
}
function _phIsTitle(head) {
  var h = String(head || '');
  return !_phConf(h) && /final|cup|championship/i.test(h) && !/semi|quarter|conference|round|play-?in/i.test(h);
}
function _phShortRound(round) {
  var r = String(round || '');
  if (/conference finals?/i.test(r)) return 'CONF FINALS';
  if (/semi/i.test(r)) return 'SEMIS';
  if (/quarter/i.test(r)) return 'QUARTERS';
  if (/(first|1st) round|round (one|1)\b/i.test(r)) return 'ROUND 1';
  if (/(second|2nd) round|round (two|2)\b/i.test(r)) return 'ROUND 2';
  if (/play-?in/i.test(r)) return 'PLAY-IN';
  return r.toUpperCase().slice(0, 18);
}
function _phGames(sb) {
  return ((sb && sb.events) || []).map(function (e) {
    var p = competitorsOf(e), st = (e.status && e.status.type) || {};
    var note = (p.comp.notes || []).filter(function (n) { return n && n.headline; })[0];
    var head = note ? String(note.headline) : '', slug = (e.season && e.season.slug) || '';
    var team = function (c) {
      var t = (c && c.team) || {};
      return { id: t.id != null ? String(t.id) : '', abbr: t.abbreviation || null, name: t.displayName || null, short: t.shortDisplayName || t.name || null,
        color: t.color || null, alt: t.alternateColor || null, score: c && c.score != null && c.score !== '' && isFinite(Number(c.score)) ? Number(c.score) : null };
    };
    var gm = /\bGame\s*(\d+)/i.exec(head);
    return { id: String(e.id), t: Date.parse(e.date), iso: e.date || null, state: st.state || '', head: head, slug: slug, conf: _phConf(head),
      round: _phRound(head) || _phFromSlug(slug), n: gm ? Number(gm[1]) : null, ser: p.comp.series || null, away: team(p.away), home: team(p.home) };
  }).filter(function (e) { return isFinite(e.t); });
}
function _phTeamSet(x) { return !!(x && x.abbr && !/^TBD$/i.test(x.abbr) && Number(x.id) > 0); }
async function _phSeries(league, base, sb, lg, now, label, why) {
  var t = now.getTime();
  var games = _phGames(sb);
  var set = games.filter(function (g) { return _phTeamSet(g.away) && _phTeamSet(g.home); });
  // the title series is the only one there is: no need to look around
  var titleOnly = set.length > 0 && set.every(function (g) { return _phIsTitle(g.head); });
  if (!titleOnly) {
    var today = new Date(t - 7 * 3600e3).toISOString().slice(0, 10);
    var plus = function (n) { return new Date(Date.parse(today + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
    var shown = sb && sb.day && sb.day.date ? String(sb.day.date).slice(0, 10) : null;
    var lo = plus(-3), hi = plus(8);
    var days = (Array.isArray(lg.calendar) ? lg.calendar : []).filter(function (d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d); })
      .map(function (d) { return d.slice(0, 10); }).filter(function (d, i, a) { return d >= lo && d <= hi && d !== shown && a.indexOf(d) === i; });
    var far = function (d) { return Math.abs(Date.parse(d + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')); };
    days.sort(function (a, b) { return far(a) - far(b); });
    var more = await Promise.all(days.slice(0, 4).map(function (d) { return _phGet(base + '?dates=' + d.replace(/-/g, ''), 0, why); }));
    var have = {};
    games.forEach(function (g) { have[g.id] = true; });
    more.forEach(function (day) { _phGames(day).forEach(function (g) { if (!have[g.id]) { have[g.id] = true; games.push(g); } }); });
  }
  // group into matchups
  var by = {};
  games.forEach(function (g) {
    if (!_phTeamSet(g.away) || !_phTeamSet(g.home)) return;
    if (_phKind(g.slug) !== 'post' && !(g.ser && /playoff/i.test(g.ser.type || ''))) return;
    var key = [Number(g.away.id), Number(g.home.id)].sort(function (a, b) { return a - b; }).join('-');
    (by[key] || (by[key] = [])).push(g);
  });
  var list = Object.keys(by).map(function (key) {
    var gs = by[key].sort(function (a, b) { return a.t - b.t; });
    var live = gs.filter(function (g) { return g.state === 'in'; })[0] || null;
    var pre = gs.filter(function (g) { return g.state === 'pre'; })[0] || null;
    var posts = gs.filter(function (g) { return g.state === 'post'; });
    var last = posts[posts.length - 1] || null;
    var ref = live || pre || last || gs[0];
    var ser = ref.ser && !/^season$/i.test(ref.ser.type || '') && Number(ref.ser.totalCompetitions) > 1 ? ref.ser : null;
    var wins = {};
    ((ser && ser.competitors) || []).forEach(function (c) { if (c && c.id != null) wins[String(c.id)] = Number(c.wins) || 0; });
    var total = ser ? Number(ser.totalCompetitions) : 1;
    var mk = function (x) { return { id: x.id, abbr: x.abbr, name: x.name, short: x.short, color: x.color, alt: x.alt, wins: wins[x.id] || 0 }; };
    var A = mk(ref.away), B = mk(ref.home);
    var over, g;
    if (ser) {
      over = !!ser.completed || Math.max(A.wins, B.wins) >= Math.ceil(total / 2);
      g = (over ? null : (live || pre)) || last || ref;
      // the leader on the left; level: a fixed order, so the tile doesn't flip from game to game
      if (B.wins > A.wins || (B.wins === A.wins && Number(B.id) < Number(A.id))) { var sw = A; A = B; B = sw; }
    } else {
      // one game decides it: away on the left, the score once it's under way
      over = !live && !pre && !!last;
      g = live || pre || last || ref;
      if (g.state !== 'pre') { A.score = g.away.score; B.score = g.home.score; }
    }
    return { round: ref.round, conf: ref.conf, head: ref.head, best: total, single: !ser, over: over, a: A, b: B,
      g: { id: g.id, n: g.n, t: g.iso, state: g.state, away: g.away.name, home: g.home.name }, at: g.t };
  });
  if (!list.length) return [];
  // the round being played: the one the tile is labelled with, else the round of the next game up
  var want = list.filter(function (s) { return s.round === label; });
  // (a round that's all finished isn't shown in its place: the next one's teams just aren't set yet)
  if (!want.length) {
    var up = list.filter(function (s) { return !s.over; }).sort(function (a, b) { return a.at - b.at; })[0];
    if (!up) return [];
    want = list.filter(function (s) { return s.round === up.round; });
  }
  var ord = function (s) { return s.conf === 'East' ? 0 : s.conf === 'West' ? 1 : 2; };
  want.sort(function (a, b) { return (ord(a) - ord(b)) || (a.at - b.at); });
  var buckets = {};
  want.forEach(function (s) { var k = s.conf || ''; (buckets[k] || (buckets[k] = [])).push(s); });
  return want.map(function (s) {
    var out = { name: s.conf ? s.conf.toUpperCase() : _phShortRound(s.round), best: s.best, over: s.over, a: s.a, b: s.b, g: s.g };
    if (s.single) out.single = true;
    if (want.length === 1 && _phIsTitle(s.head)) { out.final = true; return out; }
    var mates = buckets[s.conf || ''];
    if (want.length === 2 && (/conference finals?/i.test(s.round) || (!s.conf && /semi/i.test(s.round)))) {
      // the last two series: the winners play for the title
      out.pair = 'all'; out.to = PH_TITLE[league] || 'Finals'; out.toFinal = true;
    } else if (s.conf && mates.length === 2 && /semi|(second|2nd) round/i.test(s.round)) {
      out.pair = s.conf; out.to = s.conf + (league === 'nhl' ? ' Final' : ' Finals');
    }
    return out;
  });
}
async function _leaguePhases(req, res) {
  var now = new Date();
  var out = {}, why = [];
  await Promise.all(PHASE_LEAGUES.map(async function (league) {
    var football = league === 'nfl' || league === 'cfb';
    var base = 'https://site.api.espn.com/apis/site/v2/sports/' + LEAGUE_PATHS[league] + '/scoreboard';
    try {
      var p = null;
      if (football) { var sb = await _phGet(base, 0, why); p = sb ? _phFootball(league, sb, now) : null; }
      else if (league === 'cbb') { var sbc = await _phGet(base, 0, why); p = sbc ? _phCbb(sbc, now) : null; } // v7.91.0
      else p = await _phDaily(league, base, now, why);
      if (p && p.label) out[league] = p;
      else why.push(league + ': no answer');
    } catch (e) { why.push(league + ': ' + String(e && e.message || e)); }
  }));
  // every league answered: keep it ten minutes; some missing: ask again soon
  // (v7.41.0: with series scores in the answer it keeps for two minutes)
  var withSeries = Object.keys(out).some(function (k) { return out[k].series; });
  res.setHeader('Cache-Control', Object.keys(out).length !== PHASE_LEAGUES.length ? 's-maxage=45' : withSeries ? 's-maxage=120, stale-while-revalidate=120' : 's-maxage=600, stale-while-revalidate=3600');
  // &debug=1 says why a league is missing
  res.status(200).json(req.query.debug ? { leagues: out, why: why } : { leagues: out });
}
