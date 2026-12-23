// ══ HOME · THE STACK (v7.93.0) ═════════════════════════════════════════
// Home's games are a pile of cards in team colors. The top card is the game
// that matters most to you right now, shown in full; the three behind it
// peek out with their score and clock.
//   · swipe UP on the pile: the top card lifts, folds to a strip and slips
//     in at the back; the next game comes forward. Swipe DOWN goes back.
//   · tap the top card to open the game; tap a card behind to bring it up.
//   · the order: your favorite teams, games you or a friend are in, teams
//     you follow, playoff games, then every other live game. On a day with
//     none of those it's the day's games by start time.
//   · "+ Follow" sits under any team you don't follow, and an "Add a team"
//     card waits at the back of the pile until your first swipe.
//   · tap "Tonight" for a drop-down: Yesterday / Tomorrow and a calendar (v7.97.0).
//   · "Guide" beside Add opens the TV guide: every game by channel (v7.98.0). Upcoming cards show the start
//     time and the network (js: g.network, sent by the schedule endpoints).
//
// Nothing was removed: the tiles this replaces (the friends' game, the live
// list, Tonight, Last night, Coming up) are still built by glass.js and are
// only hidden while the Stack is on. Multi view's board and On this day keep
// their tiles. Last night's recaps and your plans are rows under the pile.
//
// Turning it off: Profile › Home › Tiles (saved on this device), or open the
// app with ?home=tiles. ?home=stack turns it back on.

// v7.120.0 — Home, tied together:
//   · the top reads the day ("Monday Dec 14") and one line on your teams,
//     in place of the greeting.
//   · the rail is one glass bar: your teams playing first (badge + score,
//     result or start time; tap one and its card comes to the front), then
//     Multi view, each sport playing, and Add at the very end. "Yours" and
//     "All" are gone as tiles: tap a team for yours, tap the sport you're
//     on again to go back. With none of your teams playing the pile is
//     still every game, as before.
//   · Tonight ⌄ | This week sits on the line over the pile. This week is
//     your teams' games for the next seven days.
//   · the bar, the switch and Guide take the top card's team color.
//   · the top card carries the line score once a game has one.
//   · cards slide in from the side you tapped toward.
//   · the "Add a team" strip no longer rides the top of the pile.
// v7.121.0 — the pass: tap from one team or sport to another and, inside
// the bar, one player throws to another across it — in the sport you're
// going TO (a chest pass, a spiral, a puck along the ice, a throw to the
// glove, a ball along the grass) — then the pile slides in. College
// football and basketball wear a graduation cap on their own ball, in the
// bar and in the air. Reduced motion skips the pass.
// v7.125.1 — This week keeps the sports: tap a sport in the bar while on
// This week and the pile is that sport's games for the next seven days
// (it used to drop you back to today). Tap it again, or one of your
// teams, for your teams' week.

(function () {
  if (!window.INNINGS_GLASS) return;
  var KEY = 'innings_home';
  function wanted() {
    try {
      var q = new URLSearchParams(location.search).get('home');
      if (q === 'stack' || q === 'tiles') localStorage.setItem(KEY, q);
      return localStorage.getItem(KEY) !== 'tiles';
    } catch (e) { return true; }
  }
  var ON = wanted();
  window.stkSetHome = function (mode) {
    if ((mode === 'stack') === ON) return;
    try { localStorage.setItem(KEY, mode); } catch (e) {}
    try { var u = new URL(location.href); u.searchParams.set('home', mode); location.replace(u.toString()); }
    catch (e) { location.reload(); }
  };
  // Profile › Home (shows either way, so you can always flip back)
  try {
    var rows = document.getElementById('gl-prows');
    if (rows && !document.getElementById('stk-prow')) {
      rows.insertAdjacentHTML('beforeend', '<div class="gl-prow" id="stk-prow" style="cursor:default"><span class="ic">' + GL_ICON.home + '</span>' +
        '<span class="tx"><b>Home</b><small>' + (ON ? 'Your games as a pile of cards.' : 'The tiles. The pile is one tap away.') + '</small></span>' +
        '<span class="gl-seg2" role="group" aria-label="Home layout"><button class="' + (ON ? 'on' : '') + '" aria-pressed="' + ON + '" onclick="stkSetHome(\'stack\')">Stack</button>' +
        '<button class="' + (ON ? '' : 'on') + '" aria-pressed="' + !ON + '" onclick="stkSetHome(\'tiles\')">Tiles</button></span></div>');
    }
  } catch (e) { console.error('[stack] profile row', e); }
  if (!ON) return;

  var bento = document.querySelector('#gl-home-body .gl-bento');
  if (!bento) return;
  document.documentElement.classList.add('stk-on');
  var wrap = document.createElement('div');
  wrap.className = 'gl-c2 stk-v2'; wrap.id = 'stk-wrap';
  wrap.innerHTML = '<div id="stk-rail" class="stk-bar" role="group" aria-label="Your teams and the sports playing"></div><div id="stk-phd"></div><div id="stk-head"></div><div id="stk-deck"></div><div id="stk-rows"></div>';
  var multi = document.getElementById('gl-multi');
  if (multi && multi.nextSibling) bento.insertBefore(wrap, multi.nextSibling); else bento.insertBefore(wrap, bento.firstChild);
  var railEl = wrap.children[0], phdEl = wrap.children[1], head = wrap.children[2], deck = wrap.children[3], rowsEl = wrap.children[4];

  var esc = _glEsc;
  var S = { day: 0, week: false, wf: null, wkSp: {}, wkMine: [], dir: 1, f: null, fUser: false, all: [], ids: [], res: null, open: false, order: [], items: {}, els: {}, touched: false, anim: null, busy: 0, swiped: 0,
    prefs: {}, prefsAt: 0, prefsReady: false, prefsDirty: false, cache: {}, loaded: {}, sig: '' };
  var MAX = 24, WMAX = 60, PEEK = 54, FRONT = 316, STRIP = 120;
  // v7.94.1: the pile sits in from the edges, leaving a gutter on each side to scroll Home with
  var SIDE = 14;
  var EASE = 'cubic-bezier(.22,1,.36,1)';
  var T_MOVE = 'top .32s ' + EASE + ',left .32s ' + EASE + ',right .32s ' + EASE + ',height .32s ' + EASE + ',opacity .26s ease,box-shadow .26s ease';
  var T_LIFT = 'top .15s cubic-bezier(.3,.7,.3,1),left .15s ease,right .15s ease,height .15s cubic-bezier(.3,.7,.3,1),opacity .12s ease,box-shadow .12s ease';
  var T_TUCK = 'top .24s ' + EASE + ',left .24s ' + EASE + ',right .24s ' + EASE + ',opacity .24s ease,box-shadow .2s ease';
  var IC = {
    down: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="6" x2="12" y2="18"/><line x1="6" y1="12" x2="18" y2="12"/></svg>',
    tv: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2.5"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    star: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l2.8 5.9 6.2.8-4.6 4.3 1.2 6.3L12 17.3 6.4 20.3l1.2-6.3L3 9.7l6.2-.8z"/></svg>',
    chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>'
  };

  // ── dates ──
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function dateFor(off) { var d = new Date(); d.setDate(d.getDate() + off); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  // v7.97.0: any day can be picked from the calendar, so past ±1 a day is named by its weekday (this week) or its date
  function dayWord(off) {
    if (off === 0) return new Date().getHours() >= 17 ? 'Tonight' : 'Today';
    if (off === -1) return 'Yesterday';
    if (off === 1) return 'Tomorrow';
    var d = new Date(); d.setDate(d.getDate() + off);
    if (off > 1 && off < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  }
  function relWord(off) { return off >= -1 && off <= 1 ? dayWord(off).toLowerCase() : dayWord(off); }
  function shortDate(off) { var d = new Date(); d.setDate(d.getDate() + off); return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); }

  // ── colors: a card is its team's color, deep enough for white type ──
  function rgb(c) {
    c = String(c || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(c)) c = c.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}$/i.test(c)) return null;
    return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
  }
  function mix(a, b, t) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * t); }); }
  function lum(c) { var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
  function css(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function cardBg(hex) {
    var c = rgb(hex) || [61, 53, 128];
    for (var i = 0; i < 8 && lum(c) > 0.13; i++) c = mix(c, [0, 0, 0], 0.16);
    if (lum(c) < 0.012) c = mix(c, [120, 110, 190], 0.16); // a black team still reads as a card
    return 'linear-gradient(165deg,' + css(mix(c, [255, 255, 255], 0.1)) + ' 0%,' + css(mix(c, [0, 0, 0], 0.22)) + ' 55%,' + css(mix(c, [11, 8, 32], 0.74)) + ' 100%)';
  }

  // ── your teams (favorite, following, rivals) for every league ──
  function user() { return window.currentUser || (window.auth && window.auth.currentUser) || null; }
  function loadPrefs(force) {
    var u = user();
    if (!u || !window.db || typeof GAMES_SPORTS === 'undefined') { S.prefsReady = true; return Promise.resolve(); }
    if (!force && S.prefsAt && Date.now() - S.prefsAt < 60000) return Promise.resolve();
    S.prefsAt = Date.now();
    return Promise.all(GAMES_SPORTS.map(function (s) {
      return window.db.collection('users').doc(u.uid).collection('teamPrefs').doc(s.key).get()
        .then(function (doc) { var d = doc.exists ? doc.data() : {}; S.prefs[s.key] = { favorite: d.favorite || null, following: d.following || [], rivals: d.rivals || [] }; })
        .catch(function (e) { console.error('[stack] team prefs', s.key, e); });
    })).then(function () { S.prefsReady = true; S.prefsDirty = false; });
  }
  function tag(sport, team) {
    var p = S.prefs[sport] || {};
    if (p.favorite === team) return 'fav';
    if ((p.rivals || []).indexOf(team) !== -1) return 'rival';
    if ((p.following || []).indexOf(team) !== -1) return 'fol';
    return '';
  }

  // ── the day's games, ranked ──
  function allItems(res, off) {
    var out = [];
    (res || []).forEach(function (x) {
      (x.games || []).forEach(function (g) {
        if (!g || g.gamePk == null || !g.away || !g.home) return;
        var ta = tag(x.sport, g.away), th = tag(x.sport, g.home);
        var fav = ta === 'fav' || th === 'fav', fol = ta === 'fol' || th === 'fol';
        var fw = off === 0 ? _glFriendsOn(g.gamePk) : { names: [], mine: false };
        var ph = _glPhase(x.sport, g), po = _glIsPost(x.sport, g);
        var worthy = typeof _cbbWorthy !== 'function' || _cbbWorthy(x.sport, g);
        var tier = fav ? 0 : (fw.names.length || fw.mine) ? 1 : fol ? 2 : (po && worthy) ? 3 : (off === 0 && ph === 'live' && worthy) ? 4 : 9;
        out.push({ id: x.sport + ':' + g.gamePk, sport: x.sport, g: g, ph: ph, ta: ta, th: th, fw: fw, tier: tier, worthy: worthy, t: Date.parse(g.startTime || '') || 0 });
      });
    });
    return out;
  }
  // v7.99.0: the rail picks what's in the pile.
  //   Yours — your favorite teams, games you or a friend are in, teams you follow
  //   All   — the pile as before (yours, playoffs, everything live), then the rest of the day
  //   a sport — that sport's games (college basketball: the Top 25 ones and yours)
  function pick(all, f) {
    if (f === 'Yours') return all.filter(function (it) { return it.tier <= 2; });
    if (f && f !== 'All') return all.filter(function (it) { return it.sport === f && (it.worthy || it.tier <= 2); });
    var top = all.filter(function (it) { return it.tier < 9; });
    var rest = all.filter(function (it) { return it.tier === 9 && it.worthy; });
    return top.concat(rest);
  }
  var PHR = { live: 0, pre: 1, post: 2 };
  function cmp(a, b) { return (Math.min(a.tier, 5) - Math.min(b.tier, 5)) || (PHR[a.ph] - PHR[b.ph]) || (b.fw.names.length - a.fw.names.length) || (a.t - b.t); }
  function rank(res, off) {
    var all = allItems(res, off);
    S.all = all;
    if (!S.fUser || !S.f) S.f = all.some(function (it) { return it.tier <= 2; }) ? 'Yours' : 'All';
    if (S.f !== 'Yours' && S.f !== 'All' && !all.some(function (it) { return it.sport === S.f; })) S.f = 'All';
    return pick(all, S.f).sort(cmp).slice(0, MAX);
  }
  function ingest(res) {
    if (!S.prefsReady) return;
    S.res = res;
    if (S.week) { S.all = allItems(res, S.day); S.loaded[S.day] = true; if (S.wkRes) weekIngest(); else { renderRail(); renderTop(); } return; }
    var list = rank(res, S.day), items = {}, ids = [];
    list.forEach(function (it) { items[it.id] = it; ids.push(it.id); });
    // keep the pile in the order you left it; new games join by rank
    var keep = S.order.filter(function (id) { return items[id]; });
    var order = keep.length ? keep.concat(ids.filter(function (id) { return keep.indexOf(id) === -1; })) : ids;
    S.items = items; S.order = order; S.ids = ids; S.loaded[S.day] = true;
    render();
  }
  function fetchDay(off) {
    var date = dateFor(off), c = S.cache[date];
    if (c && Date.now() - c.at < 120000) return Promise.resolve(c.res);
    return Promise.all(GAMES_SPORTS.map(function (s) {
      return fetch(_bsModalScheduleUrl(s.key, date))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return { sport: s.key, games: (d && d.games) || [] }; })
        .catch(function () { return { sport: s.key, games: [] }; });
    })).then(function (res) { S.cache[date] = { at: Date.now(), res: res }; return res; });
  }
  function refresh() {
    var off = S.day;
    if (off === 0) {
      if (window._glSched) ingest(window._glSched);
      else if (typeof _glLoadLive === 'function') _glLoadLive(false);
      return;
    }
    fetchDay(off).then(function (res) { if (S.day === off) ingest(res); });
  }

  // ── one card ──
  function when(it) { return (typeof _formatGameTime === 'function' && _formatGameTime(it.g.startTime)) || ''; }
  function names(n) { return n.length === 1 ? n[0] + ' is' : n.length === 2 ? n[0] + ' and ' + n[1] + ' are' : n[0] + ', ' + n[1] + ' and ' + (n.length === 3 ? n[2] : (n.length - 2) + ' others') + ' are'; }
  function teamHtml(it, side) {
    var g = it.g, nm = side === 'a' ? g.away : g.home, tg = side === 'a' ? it.ta : it.th;
    var t = _glTeam(it.sport, nm, side === 'a' ? g.awayAbbr : g.homeAbbr, side === 'a' ? g.awayColor : g.homeColor, side === 'a' ? g.awayAlt : g.homeAlt);
    var rk = side === 'a' ? g.awayRank : g.homeRank;
    var sub = tg === 'fav' ? '<span class="sub fav">' + IC.star + 'Your team</span>'
      : tg === 'rival' ? '<span class="sub">Rival</span>'
      : tg === 'fol' ? '<span class="sub">Following</span>'
      : '<button class="stk-fol" data-sport="' + esc(it.sport) + '" data-team="' + esc(nm) + '" onclick="event.stopPropagation();stkFollow(this.dataset.sport,this.dataset.team)" aria-label="Follow the ' + esc(_glShort(nm)) + '">+ Follow</button>';
    return '<span class="stk-tm"><span class="stk-d" style="' + _glBadgeStyle(t) + '">' + esc(t.abbr) + '</span><b>' + (rk ? '<i>' + esc(rk) + '</i> ' : '') + esc(_glShort(nm)) + '</b>' + sub + '</span>';
  }
  function dayAb(off) {
    if (off === 0) return dayWord(0);
    var d = new Date(); d.setDate(d.getDate() + off);
    return d.toLocaleDateString(undefined, { weekday: 'short' });
  }
  // the line score (schedule: g.per = { a: [...], h: [...] }), same columns as the Games deck
  function perOk(it) { var per = it && it.g && it.g.per; return !!(per && it.ph !== 'pre' && Math.max((per.a || []).length, (per.h || []).length)); }
  function perHtml(it) {
    if (!perOk(it)) return '';
    var g = it.g, sp = it.sport, a = g.per.a || [], h = g.per.h || [], n = Math.max(a.length, h.length);
    var reg = sp === 'mlb' ? 9 : sp === 'nhl' ? 3 : (sp === 'mls' || sp === 'nwsl' || sp === 'cbb') ? 2 : 4;
    var cols = Math.max(reg, n), start = cols > 10 ? cols - 9 : 0, hd = '', ra = '', rh = '';
    var cell = function (v) { return '<span class="c">' + (v == null ? '–' : esc(v)) + '</span>'; };
    for (var i = start; i < cols; i++) {
      var lb = sp === 'mlb' || i < reg ? String(i + 1) : (cols - reg > 1 ? 'OT' + (i - reg + 1) : 'OT');
      hd += '<span class="c">' + lb + '</span>'; ra += cell(a[i]); rh += cell(h[i]);
    }
    var la = _glTeam(sp, g.away, g.awayAbbr, g.awayColor, g.awayAlt), lh = _glTeam(sp, g.home, g.homeAbbr, g.homeColor, g.homeAlt);
    var tot = function (v) { return '<span class="tot">' + (v == null ? '' : esc(v)) + '</span>'; };
    return '<span class="stk-ls"><span class="r hd"><span class="t"></span>' + hd + '<span class="tot">T</span></span>' +
      '<span class="r"><span class="t">' + esc(la.abbr) + '</span>' + ra + tot(g.awayScore) + '</span>' +
      '<span class="r"><span class="t">' + esc(lh.abbr) + '</span>' + rh + tot(g.homeScore) + '</span></span>';
  }
  function frontH(it) { return FRONT + (perOk(it) ? 78 : 0); }
  function cardHtml(it) {
    var g = it.g, sp = it.sport, ph = it.ph, off = _glOff(g);
    var day = it.off != null ? it.off : S.day;
    var lg = _glLeagueName(sp);
    var scored = ph !== 'pre' && g.awayScore != null && g.homeScore != null;
    var aLo = scored && Number(g.awayScore) < Number(g.homeScore), hLo = scored && Number(g.homeScore) < Number(g.awayScore);
    var tm = when(it), status = _glRowStatus(sp, g, ph);
    var title = _glShort(g.away) + ' at ' + _glShort(g.home);
    // the strip a card shows while it's behind the top one
    var pkSt = ph === 'live' ? status : ph === 'post' ? status : off ? status : (g.network || lg);
    if (S.week && ph === 'pre' && !off) pkSt = dayAb(day) + (g.network ? ' · ' + g.network : '');
    var pkSc = scored ? esc(g.awayScore) + '–' + esc(g.homeScore) : (ph === 'pre' && !off && !_glTbd(g) ? esc(tm.replace(/\s?(AM|PM)$/, '')) : '');
    var peek = '<span class="stk-pk"><span class="nm">' + esc(title) + '</span><span class="st' + (ph === 'live' ? ' live' : '') + '">' + esc(pkSt) + '</span><span class="sc gl-num">' + pkSc + '</span></span>';
    // the full card
    var capL = ph === 'live' ? '<span class="gl-ldot"></span>Live · ' + esc(lg) : ph === 'post' ? 'Final · ' + esc(lg) : (day >= -1 && day < 7 ? esc(dayWord(day)) + ' · ' : '') + esc(lg);
    var capR = ph === 'live' ? esc(status) : ph === 'post' ? (/^final$/i.test(status) ? (day !== 0 ? esc(shortDate(day)) : '') : esc(status)) : (day !== 0 ? esc(shortDate(day)) : '');
    var mid;
    if (scored) {
      var big = String(g.awayScore).length > 2 || String(g.homeScore).length > 2;
      mid = '<span class="stk-sc gl-num' + (big ? ' big3' : '') + '"><span class="' + (aLo ? 'dim' : '') + '">' + esc(g.awayScore) + '</span><i></i><span class="' + (hLo ? 'dim' : '') + '">' + esc(g.homeScore) + '</span></span>';
    } else if (off || _glTbd(g) || !tm) {
      mid = '<span class="stk-sc gl-num sm">' + esc(off ? status : _glTbd(g) ? 'TBD' : 'VS') + '</span>';
    } else {
      var m = tm.match(/^(\S+)\s*(AM|PM)?$/) || [0, tm, ''];
      mid = '<span class="stk-sc gl-num">' + esc(m[1]) + '<small>' + esc(m[2] || '') + '</small></span>';
    }
    var extra = '';
    if (ph === 'pre' && g.network) extra = '<span class="stk-chip">' + IC.tv + esc(g.network) + '</span>';
    else if (ph === 'live' && g.sit && g.sit.dd) extra = '<span class="stk-chip">' + esc((g.sit.poss ? g.sit.poss + ' ball · ' : '') + g.sit.dd + (g.sit.spot ? ' at ' + g.sit.spot : '')) + '</span>';
    else if (g.headline && _glIsPost(sp, g)) extra = '<span class="stk-chip">' + esc(String(g.headline).replace(/\s+-\s+/g, ' · ')) + '</span>';
    else if (sp === 'mlb' && typeof _psName === 'function' && g.gameType && /^[FDLW]$/.test(g.gameType)) extra = '<span class="stk-chip">' + esc(_psName(g) + (g.seriesGameNumber ? ' · Game ' + (typeof _psSeq === 'function' ? _psSeq(g) : g.seriesGameNumber) : '')) + '</span>';
    var fn = it.fw.names, label, cta;
    if (ph === 'live') {
      label = fn.length ? names(fn) + ' in the room' : it.fw.mine ? 'You’re watching' : 'No one’s in yet. Start the room.';
      cta = fn.length ? 'Join' : 'Watch';
    } else if (ph === 'post') {
      label = 'See how it happened'; cta = 'Open';
    } else {
      label = fn.length ? names(fn) + ' watching' : it.fw.mine ? 'You’re in for this one' : (g.venue || 'Lineups, matchups and the room');
      cta = 'Open';
    }
    var avs = fn.slice(0, 3).map(function (n) { return '<span class="gl-av">' + esc(_glInitials(n)) + '</span>'; }).join('');
    return peek + '<span class="stk-full">' +
      '<span class="stk-top"><span class="stk-cap' + (ph === 'live' ? ' live' : '') + '">' + capL + '</span><span class="stk-cap r">' + capR + '</span></span>' +
      '<span class="stk-board">' + teamHtml(it, 'a') + mid + teamHtml(it, 'h') + '</span>' +
      perHtml(it) +
      (extra ? '<span class="stk-x">' + extra + '</span>' : '') +
      '<span class="stk-ft">' + (avs ? '<span class="gl-avs">' + avs + '</span>' : '') + '<span class="tx">' + esc(label) + '</span><span class="gl-join">' + cta + '</span></span></span>';
  }
  function featured(it) {
    var g = it.g, away = it.ta === 'fav' || (it.ta === 'fol' && it.th !== 'fav');
    var t = away ? _glTeam(it.sport, g.away, g.awayAbbr, g.awayColor, g.awayAlt) : _glTeam(it.sport, g.home, g.homeAbbr, g.homeColor, g.homeAlt);
    return t.bg;
  }

  // ── the label row: Tonight ⌄ · Add ──
  // v7.97.0: tapping the day opens a drop-down — Yesterday / Today / Tomorrow
  // up top, then a two-week calendar (Sun–Sat) with a dot in a team's colors
  // on every day one of your teams plays. ‹ › pages two weeks at a time.
  function renderHead() {
    head.innerHTML = S.open ? popHtml() : '';
    head.classList.toggle('open', !!S.open); wrap.classList.toggle('pop', !!S.open);
    if (S.open) loadDots();
    renderPhd(); renderTop();
  }
  var DAY = 86400000;
  function mid0(d) { var x = new Date(d); x.setHours(12, 0, 0, 0); return x; }
  function offOf(d) { return Math.round((mid0(d) - mid0(new Date())) / DAY); }
  function weekStart(page) { var d = mid0(new Date()); d.setDate(d.getDate() - d.getDay() + page * 14); return d; }
  function popHtml() {
    var q = [[-1, 'Yesterday'], [0, dayWord(0)], [1, 'Tomorrow']].map(function (d) {
      return '<button class="stk-q' + (d[0] === S.day ? ' on' : '') + '" aria-pressed="' + (d[0] === S.day) + '" onclick="stkDay(' + d[0] + ')">' + d[1] + '</button>';
    }).join('');
    var st = weekStart(S.page || 0), end = new Date(st); end.setDate(end.getDate() + 13);
    var m1 = st.toLocaleDateString(undefined, { month: 'long' }), m2 = end.toLocaleDateString(undefined, { month: 'long' });
    var mon = m1 === m2 ? m1 + ' ' + st.getFullYear() : st.toLocaleDateString(undefined, { month: 'short' }) + ' – ' + end.toLocaleDateString(undefined, { month: 'short' }) + ' ' + end.getFullYear();
    var dow = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (x) { return '<span>' + x + '</span>'; }).join('');
    var cells = '';
    for (var i = 0; i < 14; i++) {
      var d = new Date(st); d.setDate(st.getDate() + i);
      var o = offOf(d), key = dateFor(o);
      var full = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
      cells += '<button class="stk-cd' + (o === 0 ? ' now' : '') + (o === S.day ? ' on' : '') + (o < 0 ? ' past' : '') + '" data-date="' + key + '" onclick="stkDay(' + o + ')" aria-label="' + esc(full) + '" aria-pressed="' + (o === S.day) + '">' +
        '<b class="gl-num">' + d.getDate() + '</b><span class="dots">' + dotsHtml(key) + '</span></button>';
    }
    var any = mySports().length, a = S.popAnim; S.popAnim = false;
    return '<div class="stk-pop-shade' + (a ? ' anim' : '') + '"></div>' +
      '<div class="stk-pop' + (a ? ' anim' : '') + '" role="dialog" aria-label="Pick a day">' +
        '<div class="stk-qs">' + q + '</div>' +
        '<div class="stk-cal-hd"><button class="ar" onclick="stkPage(-1)" aria-label="Earlier two weeks">‹</button><b>' + esc(mon) + '</b><button class="ar" onclick="stkPage(1)" aria-label="Next two weeks">›</button></div>' +
        '<div class="stk-dow">' + dow + '</div>' +
        '<div class="stk-cal">' + cells + '</div>' +
        '<div class="stk-cal-ft">' + (any ? '<span class="dot"></span>Your teams play' : 'Follow a team to see its games here') +
          ((S.page || 0) !== 0 || S.day !== 0 ? '<button onclick="stkDay(0)">Back to today</button>' : '') + '</div>' +
      '</div>';
  }

  // the dots: your favorite and followed teams' games on each day showing
  var DOTS = {}, DQ = [], DRUN = 0;
  function mySports() { return GAMES_SPORTS.filter(function (s) { var p = S.prefs[s.key]; return p && (p.favorite || (p.following || []).length); }); }
  function dotsHtml(date) {
    var list = [], seen = {};
    mySports().forEach(function (s) {
      var c = S.cache[date], games = null;
      if (c) c.res.forEach(function (x) { if (x.sport === s.key) games = x.games; });
      if (!games && DOTS[date + '|' + s.key]) games = DOTS[date + '|' + s.key].games;
      (games || []).forEach(function (g) {
        if (!g || !g.away || !g.home) return;
        [['a', g.away, g.awayAbbr, g.awayColor, g.awayAlt], ['h', g.home, g.homeAbbr, g.homeColor, g.homeAlt]].forEach(function (t) {
          var tg = tag(s.key, t[1]);
          if ((tg !== 'fav' && tg !== 'fol') || seen[s.key + t[1]]) return;
          seen[s.key + t[1]] = 1;
          var lk = _glTeam(s.key, t[1], t[2], t[3], t[4]);
          list.push({ fav: tg === 'fav', bg: lk.bg, ab: lk.abbr });
        });
      });
    });
    list.sort(function (a, b) { return (b.fav ? 1 : 0) - (a.fav ? 1 : 0); });
    var h = list.slice(0, 3).map(function (x) { return '<i class="' + (x.fav ? 'fav' : '') + '" style="background:' + x.bg + '" title="' + esc(x.ab) + '"></i>'; }).join('');
    return h + (list.length > 3 ? '<em>+' + (list.length - 3) + '</em>' : '');
  }
  function loadDots() {
    if (!S.prefsReady) return;
    var st = weekStart(S.page || 0), sp = mySports();
    for (var i = 0; i < 14; i++) {
      var d = new Date(st); d.setDate(st.getDate() + i);
      var date = dateFor(offOf(d));
      if (S.cache[date]) continue;
      sp.forEach(function (s) {
        var k = date + '|' + s.key, c = DOTS[k];
        if (c && (c.busy || Date.now() - c.at < 600000)) return;
        DOTS[k] = { busy: true, at: 0, games: c ? c.games : [] };
        DQ.push([date, s.key]);
      });
    }
    pump();
  }
  function pump() {
    while (DRUN < 4 && DQ.length) (function (job) {
      DRUN++;
      fetch(_bsModalScheduleUrl(job[1], job[0]))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { DOTS[job[0] + '|' + job[1]] = { at: Date.now(), games: (d && d.games) || [] }; })
        .catch(function () { DOTS[job[0] + '|' + job[1]] = { at: Date.now() - 540000, games: [] }; })
        .then(function () {
          DRUN--;
          var cell = S.open && head.querySelector('.stk-cd[data-date="' + job[0] + '"] .dots');
          if (cell) cell.innerHTML = dotsHtml(job[0]);
          pump();
        });
    })(DQ.shift());
  }

  // ── v7.99.0: the rail (Yours · All · each sport playing) and the line over the pile ──
  var SHORT = { cfb: 'CFB', cbb: 'CBB' }, COLLEGE = { cfb: '🏈', cbb: '🏀' };
  function sportEmo(sp) { return COLLEGE[sp.key] ? '<span class="emo col">' + COLLEGE[sp.key] + '<i>🎓</i></span>' : '<span class="emo">' + sp.emoji + '</span>'; }
  var GRID = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>';
  function lgName(k) { var s = GAMES_SPORTS.filter(function (x) { return x.key === k; })[0]; return s ? s.name : k.toUpperCase(); }
  function lgShort(k) { var s = GAMES_SPORTS.filter(function (x) { return x.key === k; })[0]; return SHORT[k] || (s && s.name.length <= 5 ? s.name : k.toUpperCase()); }
  function myTeams() { // distinct favorite / followed teams playing on the day showing
    var seen = {}, out = [];
    S.all.forEach(function (it) {
      [['a', it.g.away, it.ta], ['h', it.g.home, it.th]].forEach(function (t) {
        if ((t[2] !== 'fav' && t[2] !== 'fol') || seen[it.sport + t[1]]) return;
        seen[it.sport + t[1]] = 1;
        var g = it.g, lk = t[0] === 'a' ? _glTeam(it.sport, g.away, g.awayAbbr, g.awayColor, g.awayAlt) : _glTeam(it.sport, g.home, g.homeAbbr, g.homeColor, g.homeAlt);
        out.push({ fav: t[2] === 'fav', bg: lk.bg });
      });
    });
    return out.sort(function (a, b) { return (b.fav ? 1 : 0) - (a.fav ? 1 : 0); });
  }
  // v7.120.0: one glass bar — your teams playing (badge + score, result or
  // start time), then Multi view, each sport playing, and Add last.
  function badgeLabel(it, aw) {
    var g = it.g, ph = it.ph;
    if (_glOff(g)) return { tx: 'PPD', cls: '' };
    if (ph !== 'pre' && g.awayScore != null && g.homeScore != null) {
      var me = Number(aw ? g.awayScore : g.homeScore), th = Number(aw ? g.homeScore : g.awayScore);
      if (ph === 'live') return { tx: me + '–' + th, cls: ' live', say: 'live, ' + me + ' to ' + th };
      return { tx: (me > th ? 'W ' : me < th ? 'L ' : 'T ') + me + '–' + th, cls: me > th ? ' w' : '', say: (me > th ? 'won ' : me < th ? 'lost ' : 'tied ') + me + ' to ' + th };
    }
    var tm = _glTbd(g) ? 'TBD' : when(it).replace(/\s?(AM|PM)$/, ''), day = it.off != null ? it.off : S.day;
    return { tx: (S.week && day !== 0 ? dayAb(day) + ' ' : '') + (tm || 'TBD'), cls: '' };
  }
  function barTeams() {
    var src = S.week ? S.wkMine : S.all, seen = {}, out = [];
    src.forEach(function (it) {
      if (!it) return;
      [['a', it.g.away, it.ta], ['h', it.g.home, it.th]].forEach(function (t) {
        if ((t[2] !== 'fav' && t[2] !== 'fol') || seen[it.sport + t[1]]) return;
        seen[it.sport + t[1]] = 1;
        var g = it.g, aw = t[0] === 'a';
        var lk = aw ? _glTeam(it.sport, g.away, g.awayAbbr, g.awayColor, g.awayAlt) : _glTeam(it.sport, g.home, g.homeAbbr, g.homeColor, g.homeAlt);
        out.push({ id: it.id, it: it, aw: aw, lk: lk, nm: t[1], fav: t[2] === 'fav', lab: badgeLabel(it, aw) });
      });
    });
    return out.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return ((b.fav ? 1 : 0) - (a.fav ? 1 : 0)) || (a.i - b.i); });
  }
  function renderRail() {
    if (!S.loaded[S.day]) { railEl.innerHTML = ''; S.railSig = ''; return; }
    var all = S.all, liveOf = function (L) { return L.filter(function (it) { return it.ph === 'live'; }).length; };
    var mine = S.week ? !S.wf : S.f === 'Yours', front = S.order[0];
    var html = barTeams().map(function (t) {
      var on = mine && front === t.id;
      return '<button class="stk-bt' + (on ? ' on' : '') + '" data-id="' + esc(t.id) + '" onclick="stkTeam(this.dataset.id)" aria-pressed="' + on + '" aria-label="' + esc(_glShort(t.nm) + (t.lab.say ? ', ' + t.lab.say : ', ' + t.lab.tx)) + '">' +
        '<span class="stk-d" style="' + _glBadgeStyle(t.lk) + '">' + esc(t.lk.abbr) + '</span><span class="rs' + t.lab.cls + '">' + esc(t.lab.tx) + '</span></button>';
    }).join('');
    if (html) html += '<i class="dv" aria-hidden="true"></i>';
    if (typeof multiOpen === 'function') {
      var lvAll = liveOf(all);
      html += '<button class="stk-bs" onclick="stkMulti()" aria-label="Multi view' + (lvAll ? ', ' + lvAll + ' live' : '') + '"><span class="em">' + GRID + '</span><span class="nm">Multi</span>' + (lvAll ? '<span class="lv">' + lvAll + '</span>' : '') + '</button>';
    }
    GAMES_SPORTS.forEach(function (sp) {
      var L = pick(all, sp.key);
      // This week: a sport stays in the bar if it plays today or one of your teams there plays this week
      if (!L.length && !(S.week && (S.wf === sp.key || S.wkMine.some(function (it) { return it.sport === sp.key; })))) return;
      var on = S.week ? sp.key === S.wf : sp.key === S.f, lv = liveOf(L);
      html += '<button class="stk-bs' + (on ? ' on' : '') + '" data-k="' + esc(sp.key) + '" onclick="stkFilter(this.dataset.k)" aria-pressed="' + on + '" aria-label="' + esc(sp.name + (S.week ? ', this week' : ', ' + L.length + (L.length === 1 ? ' game' : ' games')) + (lv ? ', ' + lv + ' live' : '')) + '">' +
        '<span class="em">' + sportEmo(sp) + '</span><span class="nm">' + esc(lgShort(sp.key)) + '</span>' + (lv ? '<span class="lv">' + lv + '</span>' : '') + '</button>';
    });
    html += '<button class="stk-bs add" onclick="stkAdd()" aria-label="Add a team"><span class="em">' + IC.plus + '</span><span class="nm">Add</span></button>';
    if (S.railSig === html) return;
    S.railSig = html;
    var left = railEl.scrollLeft;
    railEl.innerHTML = html;
    railEl.scrollLeft = left;
  }
  // Tonight ⌄ | This week ......... Guide · 1 of 3
  function renderPhd() {
    if (!S.loaded[S.day] && !S.week) { phdEl.innerHTML = ''; S.phdSig = ''; return; }
    var at = S.ids.indexOf(S.order[0]) + 1, N = S.ids.length;
    // the TV guide lives here only when two or more of your teams play that day
    var guide = !S.week && S.f === 'Yours' && myTeams().length >= 2 && typeof innGuide === 'function';
    var html = '<span class="stk-tg" role="group" aria-label="Which days">' +
      '<button class="' + (S.week ? '' : 'on') + (S.open ? ' open' : '') + '" onclick="stkDayBtn()" aria-label="' + esc(dayWord(S.day)) + ', change the day" aria-haspopup="dialog" aria-expanded="' + !!S.open + '">' + esc(dayWord(S.day)) + IC.down + '</button>' +
      '<button class="' + (S.week ? 'on' : '') + '" onclick="stkWeek()" aria-pressed="' + !!S.week + '">This week</button></span><span class="r">' +
      (guide ? '<button class="stk-gb" onclick="stkGuide()" aria-label="TV guide for your teams">' + IC.tv + 'Guide</button>' : '') +
      (N > 1 && at > 0 ? '<span class="cnt">' + at + ' of ' + N + '</span>' : '') + '</span>';
    if (S.phdSig !== html) { S.phdSig = html; phdEl.innerHTML = html; }
  }
  // ── v7.121.0: the pass ──
  // Drawn like the Games-page rail scenes (same figures, same balls). It
  // lives in a layer laid exactly over the bar and clipped to it, so
  // nothing is ever drawn above the bar.
  var PC = '#F3F1FF', PG = '#F2C869';
  var PASS = (function () {
    var arm = function (d) { return '<path d="' + d + '" stroke="' + PC + '" stroke-width="3" stroke-linecap="round"/>'; };
    var fig = function (parts) { return '<svg width="38" height="50" viewBox="0 0 30 40" fill="none" style="overflow:visible;display:block">' + parts + '</svg>'; };
    var ball = function (inner) { return '<svg width="18" height="18" viewBox="0 0 26 26" style="display:block">' + inner + '</svg>'; };
    var LEGS = '<path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + PC + '" stroke-width="3.6" stroke-linecap="round"/>';
    var TORSO = '<path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + PG + '"/>';
    var HEAD = '<circle cx="15" cy="6.5" r="5" fill="' + PC + '"/>';
    var PADS = '<path d="M9 13.5q0-2 2.5-2h7q2.5 0 2.5 2l-1.2 5v7h-9.6v-7z" fill="' + PC + '"/><path d="M10.4 23h9.2" stroke="' + PG + '" stroke-width="2"/>';
    var HELMET = '<circle cx="15" cy="6.5" r="5.3" fill="' + PG + '"/><path d="M12 1.9q3-1 6 .2" stroke="#1A1640"/><path d="M10.2 7.3h-2.5v2.6" stroke="' + PC + '" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
    var JERSEY = '<path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2l-.8 5v7h-9.4v-7z" fill="' + PC + '"/><path d="M10.6 23h8.8" stroke="#1A1640" stroke-width="1.6"/>';
    var CAP = '<circle cx="15" cy="7" r="4.8" fill="' + PC + '"/><path d="M10.2 6.2a4.8 4.8 0 0 1 9.6 0z" fill="' + PG + '"/><path d="M10.6 6.2h-3.4" stroke="' + PG + '" stroke-width="2" stroke-linecap="round"/>';
    var STICK = '<path d="M7 19L1 37" stroke="#D8B27A" stroke-width="2.6" stroke-linecap="round"/><path d="M1 37L-5 38.5" stroke="' + PC + '" stroke-width="3.2" stroke-linecap="round"/>';
    var CIRC = 'M13 3.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 0 0 0-19Z';
    return {
      // [thrower, catcher] — both drawn facing left; the thrower is mirrored by its wrapper
      fig: {
        bb: [fig(LEGS + TORSO + HEAD + arm('M12 15.5L5.5 16.5M18 16L7 18')), fig(LEGS + TORSO + HEAD + arm('M11.5 15L4.5 15M18 15.5L7 18'))],
        fb: [fig(LEGS + PADS + HELMET + arm('M11.5 15L4.5 19.5') + arm('M19 14.5L22 5')), fig(LEGS + PADS + HELMET + arm('M12 15L5 8.5M17 15L8 9.5'))],
        hk: [fig(LEGS + JERSEY + HELMET + arm('M12 15L7 19') + STICK), fig(LEGS + JERSEY + HELMET + arm('M12 15L7 19') + STICK)],
        bs: [fig(LEGS + JERSEY + CAP + arm('M11.5 15L5 18.5') + arm('M19 14.5L22 5')), fig(LEGS + JERSEY + CAP + arm('M18.5 15L21 21') + arm('M11.5 15L4.5 13.8') + '<circle cx="3.4" cy="13.5" r="4.4" fill="#9A552F" stroke="#5B2E18"/>')],
        sc: [fig(LEGS + TORSO + HEAD + arm('M12 15L7 20M18 15L22.5 19')), fig(LEGS + TORSO + HEAD + arm('M12 15L7 20M18 15L22.5 19'))]
      },
      ball: {
        bb: ball('<path d="' + CIRC + '" fill="#E9772B" stroke="#B4541A"/><path d="M3.5 13h19M13 3.5v19M6.3 6.3c3.2 3.4 3.2 10 0 13.4M19.7 6.3c-3.2 3.4-3.2 10 0 13.4" fill="none" stroke="#2A1608" stroke-width="1.3" stroke-linecap="round"/>'),
        fb: ball('<path d="M2 13C6.5 5.5 19.5 5.5 24 13C19.5 20.5 6.5 20.5 2 13Z" fill="#9A552F" stroke="#5B2E18"/><path d="M7 8.7V17.3M19 8.7V17.3" fill="none" stroke="' + PC + '" stroke-width="1.3" stroke-linecap="round"/><path d="M10 13h6M11.5 11.6v2.8M13 11.6v2.8M14.5 11.6v2.8" fill="none" stroke="' + PC + '" stroke-width="1.2" stroke-linecap="round"/>'),
        hk: ball('<path d="M3 10.5a10 4.5 0 0 1 20 0v5a10 4.5 0 0 1-20 0z" fill="#0B0718" stroke="#A89FE8"/><path d="M3 10.5a10 4.5 0 0 0 20 0" fill="none" stroke="#A89FE8" stroke-width="1.3" stroke-linecap="round"/>'),
        bs: ball('<path d="' + CIRC + '" fill="#F6F2E8" stroke="#CFC7B4"/><path d="M7.6 5.4c2.8 3.9 2.8 11.3 0 15.2M18.4 5.4c-2.8 3.9-2.8 11.3 0 15.2" fill="none" stroke="#D2342B" stroke-width="1.3" stroke-linecap="round"/>'),
        sc: ball('<path d="' + CIRC + '" fill="#FAFAFA" stroke="#C9C9D6"/><path d="M13 9.2l3.6 2.6-1.4 4.2h-4.4l-1.4-4.2Z" fill="#1A1640"/><path d="M13 9.2V4M16.6 11.8l4.8-1.6M15.2 16l3 4M10.8 16l-3 4M9.4 11.8l-4.8-1.6" fill="none" stroke="#1A1640" stroke-width="1.3" stroke-linecap="round"/>')
      },
      // the graduation cap a college ball wears
      cap: '<svg class="cap" width="16" height="11" viewBox="0 0 20 14" fill="none"><path d="M5 7v3.6c3 2 7 2 10 0V7" fill="#1A1640" stroke="' + PC + '" stroke-width="1"/><path d="M10 1L19 5L10 9L1 5Z" fill="#1A1640" stroke="' + PC + '" stroke-width="1" stroke-linejoin="round"/><path d="M19 5v5" stroke="' + PG + '" stroke-width="1.4" stroke-linecap="round"/></svg>',
      kind: { nba: 'bb', wnba: 'bb', cbb: 'bb', nfl: 'fb', cfb: 'fb', nhl: 'hk', mlb: 'bs', mls: 'sc', nwsl: 'sc' }
    };
  })();
  function barBtn(attr, val) {
    var hit = null;
    Array.prototype.forEach.call(railEl.children, function (el) { if (!hit && el.dataset && el.dataset[attr] === val) hit = el; });
    return hit;
  }
  function pass(fromEl, toEl, sport) {
    var kind = PASS.kind[sport];
    if (!kind || !fromEl || !toEl || fromEl === toEl) return false;
    try { if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (e) {}
    var br = railEl.getBoundingClientRect(), a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    var x1 = a.left + a.width / 2 - br.left, x2 = b.left + b.width / 2 - br.left;
    if (Math.abs(x2 - x1) < 40) return false;
    var el = S.passEl;
    if (!el) { el = S.passEl = document.createElement('div'); el.id = 'stk-pass'; el.setAttribute('aria-hidden', 'true'); wrap.appendChild(el); }
    el.style.left = railEl.offsetLeft + 'px'; el.style.top = railEl.offsetTop + 'px'; el.style.width = railEl.offsetWidth + 'px'; el.style.height = railEl.offsetHeight + 'px';
    var f = PASS.fig[kind], low = kind === 'hk' || kind === 'sc';
    el.innerHTML = '<div class="sx" style="left:' + Math.round(Math.min(x1, x2)) + 'px;width:' + Math.round(Math.abs(x2 - x1)) + 'px' + (x2 < x1 ? ';transform:scaleX(-1)' : '') + '">' +
      '<span class="p"><span>' + f[0] + '</span></span><span class="c"><span>' + f[1] + '</span></span>' +
      '<span class="bx' + (low ? ' low' : '') + '"><span class="by ' + kind + '"><span class="bz">' + PASS.ball[kind] + '</span>' + (COLLEGE[sport] ? PASS.cap : '') + '</span></span></div>';
    railEl.classList.add('passing'); deck.classList.add('late');
    clearTimeout(S.passT);
    S.passT = setTimeout(function () { el.innerHTML = ''; railEl.classList.remove('passing'); deck.classList.remove('late'); }, 880);
    return true;
  }
  // which way the pile comes in: from the side of the bar you tapped toward
  function aim(sel) {
    var cur = railEl.querySelector('.on'), nx = null;
    try { nx = sel && railEl.querySelector(sel); } catch (e) {}
    S.dir = (cur && nx && nx.offsetLeft < cur.offsetLeft) ? -1 : 1;
  }
  function slide() {
    deck.classList.remove('in-r', 'in-l'); void deck.offsetWidth;
    deck.classList.add(S.dir < 0 ? 'in-l' : 'in-r');
    clearTimeout(S.slideT); S.slideT = setTimeout(function () { deck.classList.remove('in-r', 'in-l'); }, deck.classList.contains('late') ? 1000 : 600);
  }
  function resetPile() { clearTimeout(S.t1); clearTimeout(S.t2); S.pend = null; S.order = []; S.sig = ''; S.anim = null; S.busy = 0; }
  window.stkFilter = function (k) {
    aim('[data-k="' + k + '"]');
    if (S.week && k !== 'All' && k !== 'Yours') { // v7.125.1: on This week a sport shows its week, and you stay on the week
      if (k === S.wf) S.wf = null; // tap the sport you're on to go back to your teams' week
      else { pass(railEl.querySelector('.on'), barBtn('k', k), k); S.wf = k; if (!sportWeek(k)) loadSportWeek(k); }
      resetPile(); S.railSig = '';
      weekIngest();
      slide();
      return;
    }
    var wasWeek = S.week; S.week = false; S.wf = null;
    if (k === S.f && S.fUser && !wasWeek) { S.f = null; S.fUser = false; } // tap the sport you're on to go back to your games
    else { pass(railEl.querySelector('.on'), barBtn('k', k), k); S.f = k; S.fUser = true; }
    resetPile();
    if (S.res) ingest(S.res); else { render(); refresh(); }
    slide();
  };
  // a team's badge: its game comes to the front of your pile
  window.stkTeam = function (id) {
    aim('[data-id="' + id + '"]');
    pass(railEl.querySelector('.on'), barBtn('id', id), String(id).split(':')[0]);
    if (!S.week && S.f !== 'Yours') { S.f = 'Yours'; S.fUser = true; resetPile(); if (S.res) ingest(S.res); }
    if (S.week && S.wf) { S.wf = null; resetPile(); S.railSig = ''; weekIngest(); }
    var i = S.order.indexOf(id);
    if (i > 0) { settle(); S.touched = true; S.order = S.order.slice(i).concat(S.order.slice(0, i)); layout(true); }
    slide();
  };
  window.stkMulti = function () { if (typeof multiOpen === 'function') multiOpen(); };
  window.stkDayBtn = function () { if (S.week) { S.dir = -1; leaveWeek(); slide(); } else stkDays(); };
  window.stkGuide = function () {
    if (typeof innGuide !== 'function') return;
    innGuide({ date: dateFor(S.day), label: 'Your teams', filter: function (it) { return it.mine > 0; } });
  };

  // ── the pile ──
  function render() {
    if (Date.now() < S.busy) { clearTimeout(S.later); S.later = setTimeout(render, S.busy - Date.now() + 30); return; }
    renderHead();
    renderRail();
    var sig = (S.week ? 'w' + (S.wf || '') : S.day) + '|' + S.f + '|' + S.order.map(function (id) { return id + JSON.stringify([S.items[id].ph, S.items[id].g.awayScore, S.items[id].g.homeScore, S.items[id].g.statusDetail || S.items[id].g.status, S.items[id].g.inning, S.items[id].g.inningHalf, S.items[id].ta, S.items[id].th, S.items[id].fw.names, S.items[id].fw.mine, S.items[id].g.network, S.items[id].g.sit && S.items[id].g.sit.dd]); }).join('|');
    if (sig === S.sig && deck.firstChild) { layout(); return; }
    S.sig = sig;
    if (!S.order.length) {
      S.els = {};
      deck.style.height = '';
      var w = relWord(S.day);
      deck.innerHTML = '<div class="stk-empty">' + (S.week && S.wf
        ? (sportWeek(S.wf) ? '<b>No ' + esc(lgShort(S.wf)) + ' games this week</b><small>Nothing in the next seven days.</small><span class="bt"><button data-k="' + esc(S.wf) + '" onclick="stkFilter(this.dataset.k)">Your teams</button><button onclick="stkDayBtn()">Back to ' + esc(relWord(S.day)) + '</button></span>' : '<small>Loading the week…</small>')
        : S.week
        ? (S.wkLoaded ? '<b>None of your teams play this week</b><small>Nothing in the next seven days.</small><span class="bt"><button onclick="stkDayBtn()">Back to ' + esc(relWord(S.day)) + '</button><button onclick="stkAdd()">Add a team</button></span>' : '<small>Loading the week…</small>')
        : S.loaded[S.day] && S.f === 'Yours' && S.all.length
        ? '<b>None of your teams play ' + esc(w) + '</b><small>No games for your teams or your friends.</small>' +
          '<span class="bt"><button onclick="stkFilter(\'All\')">Every game</button><button onclick="stkAdd()">Add a team</button></span>'
        : S.loaded[S.day]
        ? '<b>Nothing on ' + esc(w) + '</b><small>No games for your teams, your friends or anyone else' + (S.day === 0 ? ' right now' : '') + '.</small>' +
          '<span class="bt">' + (S.day < 1 ? '<button onclick="stkDay(1)">See tomorrow</button>' : '<button onclick="stkDays()">Pick a day</button>') + '<button onclick="glassGames()">All leagues</button><button onclick="stkAdd()">Add a team</button></span>'
        : '<small>Loading games…</small>') + '</div>';
      amb(null);
      return;
    }
    var html = S.order.map(function (id) {
      var it = S.items[id];
      return '<div class="stk-card" role="button" tabindex="0" data-id="' + esc(id) + '" aria-label="' + esc(it.g.away + ' at ' + it.g.home) + '" style="background:' + cardBg(featured(it)) + '">' + cardHtml(it) + '</div>';
    }).join('');
    deck.innerHTML = html;
    S.els = {};
    Array.prototype.forEach.call(deck.querySelectorAll('.stk-card'), function (el) { S.els[el.dataset.id] = el; });
    S.strip = deck.querySelector('.stk-strip');
    layout(true);
  }
  // the bar, the switch and Guide take the top card's team color
  function tint(it) {
    var c = it ? rgb(featured(it)) : null;
    if (!c) { wrap.style.removeProperty('--stk-t'); wrap.style.removeProperty('--stk-tl'); return; }
    for (var i = 0; i < 8 && lum(c) > 0.13; i++) c = mix(c, [0, 0, 0], 0.16);
    if (lum(c) < 0.012) c = mix(c, [120, 110, 190], 0.16);
    wrap.style.setProperty('--stk-t', mix(c, [255, 255, 255], 0.08).join(','));
    wrap.style.setProperty('--stk-tl', mix(c, [255, 255, 255], 0.6).join(','));
  }
  function amb(it) {
    tint(it);
    if (!S.amb) return;
    if (!it) { S.amb(null); return; }
    var g = it.g;
    S.amb([_glTeam(it.sport, g.away, g.awayAbbr, g.awayColor, g.awayAlt).bg, _glTeam(it.sport, g.home, g.homeAbbr, g.homeColor, g.homeAlt).bg]);
  }
  function layout(instant) {
    var N = S.order.length; if (!N) return;
    renderPhd(); renderRail();
    var vis = Math.min(N - 1, 2), strip = false, R = vis; // two peek out now: the bar already shows the rest of your teams
    var a = S.anim, FH = frontH(S.items[S.order[0]]);
    deck.style.height = (R * PEEK + FH) + 'px';
    var set = function (el, st, tr, front) {
      el.style.transition = instant ? 'none' : tr;
      el.style.top = st.top + 'px'; el.style.left = st.m + 'px'; el.style.right = st.m + 'px'; el.style.height = st.h + 'px';
      el.style.opacity = st.op; el.style.zIndex = st.z; el.style.pointerEvents = st.op === 0 ? 'none' : '';
      el.classList.toggle('front', !!front); el.classList.toggle('up', !!st.up);
      if (st.op === 0) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
    };
    var backM = SIDE + 8 * Math.max(R, 1);
    S.order.forEach(function (id, pos) {
      var el = S.els[id]; if (!el) return;
      var st, tr = T_MOVE, front = pos === 0;
      if (pos === 0) st = { top: R * PEEK, h: FH, m: SIDE, op: 1, z: 40 };
      else if (pos <= R && !(strip && pos === R)) st = { top: (R - pos) * PEEK, h: STRIP, m: SIDE + 8 * pos, op: [1, 1, 0.85, 0.7][pos], z: 40 - pos * 10 };
      else st = { top: 0, h: STRIP, m: backM, op: 0, z: 1 };
      if (a && a.id === id) {
        if (a.kind === 'lift') { st = { top: -78, h: STRIP, m: backM - 4, op: 1, z: 50, up: true }; tr = T_LIFT; front = false; }
        else if (a.kind === 'tuck') { st.z = 1; tr = T_TUCK; }
        else if (a.kind === 'rise') { st = { top: -78, h: STRIP, m: backM - 4, op: 1, z: st.op === 0 ? 1 : st.z }; tr = T_LIFT; }
        else if (a.kind === 'land') { st.z = 50; st.up = true; }
      }
      set(el, st, tr, front);
    });
    if (S.strip) {
      var s = S.strip.style;
      s.transition = instant ? 'none' : 'opacity .38s ease,transform .55s ' + EASE + ',top .5s ' + EASE;
      s.left = s.right = (SIDE + 8 * R) + 'px'; s.top = '0px';
      s.opacity = strip ? 1 : 0; s.transform = strip ? 'none' : 'translateY(-16px) scale(.96)'; s.pointerEvents = strip ? '' : 'none';
      if (strip) S.strip.removeAttribute('aria-hidden'); else S.strip.setAttribute('aria-hidden', 'true');
    }
    if (!a) amb(S.items[S.order[0]]);
  }
  // v7.94.2: a flip starts the moment your finger moves, takes about a third
  // of a second, and never blocks the next one — a new swipe cuts the last
  // animation short instead of waiting for it
  function settle() {
    clearTimeout(S.t1); clearTimeout(S.t2);
    if (S.pend) { var p = S.pend; S.pend = null; p(); }
    S.anim = null;
  }
  function next() {
    var N = S.order.length; if (N < 2) return;
    settle();
    S.busy = Date.now() + 400; S.touched = true; deck.classList.add('flip');
    var f = S.order[0];
    S.order = S.order.slice(1).concat(f);
    S.anim = { id: f, kind: 'lift' }; layout();
    S.t1 = setTimeout(function () { S.anim = { id: f, kind: 'tuck' }; layout(); }, 140);
    S.t2 = setTimeout(function () { S.anim = null; deck.classList.remove('flip'); layout(); }, 390);
  }
  function prev() {
    var N = S.order.length; if (N < 2) return;
    settle();
    S.busy = Date.now() + 400; S.touched = true; deck.classList.add('flip');
    var b = S.order[N - 1];
    S.anim = { id: b, kind: 'rise' }; layout();
    S.pend = function () { S.order = [b].concat(S.order.filter(function (id) { return id !== b; })); };
    S.t1 = setTimeout(function () { var p = S.pend; S.pend = null; if (p) p(); S.anim = { id: b, kind: 'land' }; layout(); }, 120);
    S.t2 = setTimeout(function () { S.anim = null; deck.classList.remove('flip'); layout(); }, 390);
  }
  function bring(id) {
    settle();
    var i = S.order.indexOf(id); if (i < 1) return;
    S.busy = Date.now() + 340; S.touched = true;
    S.order = S.order.slice(i).concat(S.order.slice(0, i));
    layout();
  }
  function openGame(id) {
    var it = S.items[id];
    if (it && typeof openGameScreen === 'function') openGameScreen(it.g.gamePk, it.g.away, it.g.home, it.sport, dateFor(it.off != null ? it.off : S.day));
  }

  // ── touch: up for the next game, down for the last one ──
  var startY = null, startX = null;
  function down(y, x) { startY = y; startX = x; }
  function move(y, x) {
    if (startY == null) return;
    var dy = y - startY, dx = x - startX;
    if (Math.abs(dy) < 16 || Math.abs(dy) < Math.abs(dx)) return;
    startY = null; // one flip per swipe
    S.swiped = Date.now();
    if (dy < 0) next(); else prev();
  }
  function up(y, x) { move(y, x); startY = null; }
  var grab = function (el) { return el.closest(S.anim ? '.stk-card' : '.stk-card.front'); }; // mid-flip, whichever card is under your finger takes the next swipe
  deck.addEventListener('pointerdown', function (e) { if (grab(e.target)) down(e.clientY, e.clientX); });
  deck.addEventListener('pointermove', function (e) { move(e.clientY, e.clientX); });
  deck.addEventListener('pointerup', function (e) { up(e.clientY, e.clientX); });
  deck.addEventListener('pointercancel', function () { startY = null; });
  deck.addEventListener('touchstart', function (e) { var t = e.touches[0]; if (t && grab(e.target)) down(t.clientY, t.clientX); }, { passive: true });
  deck.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t) move(t.clientY, t.clientX); }, { passive: true });
  deck.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; if (t) up(t.clientY, t.clientX); }, { passive: true });
  function tap(e) {
    if (Date.now() - S.swiped < 450) return;
    var c = e.target.closest('.stk-card'); if (!c) return;
    if (S.order[0] === c.dataset.id) openGame(c.dataset.id); else bring(c.dataset.id);
  }
  deck.addEventListener('click', tap);
  deck.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { if (e.target.classList && e.target.classList.contains('stk-card')) { e.preventDefault(); tap(e); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); prev(); }
  });

  // ── v7.120.0: This week — your teams' games for the next seven days ──
  function weekGames(date, key) {
    var c = S.cache[date], hit = null;
    if (c && Date.now() - c.at < 120000) c.res.forEach(function (x) { if (x.sport === key) hit = x.games; });
    if (hit) return Promise.resolve(hit);
    var k = date + '|' + key, d = DOTS[k];
    if (d && !d.busy && Date.now() - d.at < 600000) return Promise.resolve(d.games);
    return fetch(_bsModalScheduleUrl(key, date))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var g = (j && j.games) || []; DOTS[k] = { at: Date.now(), games: g }; return g; })
      .catch(function () { return []; });
  }
  function loadWeek() {
    var sp = mySports(), jobs = [];
    for (var off = 0; off < 7; off++) sp.forEach(function (s) {
      var o = off;
      jobs.push(weekGames(dateFor(o), s.key).then(function (games) { return { off: o, sport: s.key, games: games }; }));
    });
    Promise.all(jobs).then(function (rs) { if (!S.week) return; S.wkRes = rs; S.wkLoaded = true; weekIngest(); });
  }
  // v7.125.1: one sport's week — from your teams' week if you follow a team there, else fetched on the tap
  function sportWeek(k) {
    if (S.wkSp[k]) return S.wkSp[k];
    if (S.wkLoaded && mySports().some(function (s) { return s.key === k; })) return (S.wkRes || []).filter(function (r) { return r.sport === k; });
    return null;
  }
  function loadSportWeek(k) {
    var jobs = [];
    for (var off = 0; off < 7; off++) (function (o) {
      jobs.push(weekGames(dateFor(o), k).then(function (games) { return { off: o, sport: k, games: games }; }));
    })(off);
    Promise.all(jobs).then(function (rs) { if (!S.week) return; S.wkSp[k] = rs; if (S.wf === k) weekIngest(); });
  }
  function weekItems(rows, keep) {
    var seen = {}, list = [];
    (rows || []).forEach(function (r) {
      var games = r.games;
      if (r.off === 0 && window._glSched) window._glSched.forEach(function (x) { if (x.sport === r.sport && x.games) games = x.games; }); // today stays live
      allItems([{ sport: r.sport, games: games }], r.off).forEach(function (it) {
        var mine = it.ta === 'fav' || it.ta === 'fol' || it.th === 'fav' || it.th === 'fol';
        if (seen[it.id] || !keep(it, mine)) return;
        it.off = r.off; seen[it.id] = 1; list.push(it);
      });
    });
    return list.sort(function (a, b) { return (a.off - b.off) || (a.off === 0 ? PHR[a.ph] - PHR[b.ph] : 0) || (a.t - b.t); });
  }
  function weekIngest() {
    S.wkMine = weekItems(S.wkRes, function (it, mine) { return mine; }).slice(0, MAX);
    var list = S.wkMine;
    if (S.wf) { var rows = sportWeek(S.wf); list = rows ? weekItems(rows, function (it, mine) { return mine || it.worthy; }).slice(0, WMAX) : []; }
    var items = {}, ids = list.map(function (it) { items[it.id] = it; return it.id; });
    var keep = S.order.filter(function (id) { return ids.indexOf(id) !== -1; });
    S.items = items; S.ids = ids; S.order = keep.length ? keep.concat(ids.filter(function (id) { return keep.indexOf(id) === -1; })) : ids;
    render();
  }
  window.stkWeek = function () {
    if (S.week) return;
    S.dir = 1; S.week = true; S.wf = null; S.wkSp = {}; S.wkMine = []; S.open = false; S.wkLoaded = false; S.wkRes = null; S.items = {}; S.ids = [];
    resetPile(); S.railSig = '';
    if (!S.prefsReady) { loadPrefs().then(function () { if (S.week) loadWeek(); }); render(); return; }
    render(); loadWeek(); slide();
  };
  function leaveWeek() {
    S.week = false; S.wf = null; S.wkMine = []; S.wkRes = null; S.items = {}; S.ids = [];
    resetPile(); S.railSig = '';
    if (S.res) ingest(S.res); else { render(); refresh(); }
  }

  // ── v7.120.0: the top of Home — the day, then one line on your teams ──
  function joinNames(n) { return n.length < 2 ? (n[0] || '') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; }
  function summary() {
    if (!S.prefsReady) return '';
    if (S.week) {
      if (S.wf) {
        if (!sportWeek(S.wf)) return '';
        var c = S.ids.length, lv = S.ids.filter(function (id) { return S.items[id] && S.items[id].ph === 'live'; }).length;
        if (!c) return 'No ' + lgShort(S.wf) + ' games this week.';
        return (c >= WMAX ? 'The next ' + c : c) + ' ' + lgShort(S.wf) + (c === 1 ? ' game' : ' games') + ' this week.' + (lv ? ' ' + lv + ' live now.' : '');
      }
      if (!S.wkLoaded) return '';
      var n = S.ids.length; if (!n) return 'None of your teams play this week.';
      var nx = null; S.ids.forEach(function (id) { var it = S.items[id]; if (!nx && it && it.ph === 'pre' && !_glOff(it.g)) nx = it; });
      var out = n + (n === 1 ? ' game' : ' games') + ' this week.';
      if (nx) { var fa = nx.ta === 'fav' || nx.ta === 'fol'; out += ' ' + _glShort(fa ? nx.g.away : nx.g.home) + ' next, ' + dayAb(nx.off) + (when(nx) ? ' ' + when(nx).replace(/\s?(AM|PM)$/, '') : '') + '.'; }
      return out;
    }
    if (!S.loaded[S.day]) return '';
    var T = barTeams();
    if (!T.length) return mySports().length ? 'None of your teams play ' + relWord(S.day) + '.' : 'Add a team to see its games here.';
    var won = [], lost = [], tied = [], live = [], pre = [];
    T.forEach(function (t) {
      var g = t.it.g, nm = _glShort(t.nm);
      if (_glOff(g)) return;
      if (t.it.ph !== 'pre' && g.awayScore != null && g.homeScore != null) {
        var me = Number(t.aw ? g.awayScore : g.homeScore), th = Number(t.aw ? g.homeScore : g.awayScore);
        if (t.it.ph === 'live') live.push(nm + (me > th ? ' up ' : me < th ? ' down ' : ' tied ') + Math.max(me, th) + '–' + Math.min(me, th));
        else (me > th ? won : me < th ? lost : tied).push(nm);
      } else pre.push({ nm: nm, tm: _glTbd(g) ? '' : when(t.it) });
    });
    var parts = [];
    live.forEach(function (x) { parts.push(x + '.'); });
    if (won.length) parts.push(joinNames(won) + ' won.');
    if (lost.length) parts.push(joinNames(lost) + ' lost.');
    if (tied.length) parts.push(joinNames(tied) + ' tied.');
    if (pre.length === 1) parts.push(pre[0].nm + (pre[0].tm ? ' at ' + pre[0].tm : ' to come') + '.');
    else if (pre.length) parts.push(joinNames(pre.map(function (x) { return x.nm; })) + ' still to come.');
    return parts.slice(0, 3).join(' ');
  }
  function renderTop() {
    var hey = document.getElementById('gl-hey'), sub = document.getElementById('gl-date');
    if (!hey || !sub) return;
    var d = new Date(), big, small;
    if (S.week) {
      big = 'This week';
      small = ''; // the range would not fit beside the bell and your photo
    } else {
      d.setDate(d.getDate() + S.day);
      big = d.toLocaleDateString(undefined, { weekday: 'long' });
      small = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
    var html = esc(big) + (small ? '<i>' + esc(small) + '</i>' : ''), line = summary();
    if (S.topSig === html + '|' + line) return;
    S.topSig = html + '|' + line;
    hey.innerHTML = html; sub.textContent = line;
  }

  // ── the day ──
  window.stkDays = function () {
    S.open = !S.open;
    if (S.open) { S.popAnim = true; S.page = Math.floor((S.day + new Date().getDay()) / 14); } // open on the two weeks holding the day you're on
    renderHead();
  };
  window.stkDaysClose = function () { if (!S.open) return; S.open = false; renderHead(); };
  window.stkPage = function (n) { S.page = (S.page || 0) + n; renderHead(); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.open) stkDaysClose(); });
  // a tap anywhere outside the drop-down closes it (and only closes it)
  var swallow = false;
  document.addEventListener('pointerdown', function (e) {
    if (!S.open || e.target.closest('.stk-pop') || e.target.closest('.stk-tg')) return;
    swallow = true; stkDaysClose();
  }, true);
  document.addEventListener('click', function (e) { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  window.stkDay = function (off) {
    S.open = false;
    if (off !== S.day || S.week) { clearTimeout(S.t1); clearTimeout(S.t2); S.pend = null; S.week = false; S.wf = null; S.wkMine = []; S.wkRes = null; S.day = off; S.order = []; S.items = {}; S.ids = []; S.all = []; S.res = null; S.f = null; S.fUser = false; S.sig = ''; S.anim = null; S.busy = 0; }
    render();
    refresh();
  };

  // ── following a team from its card ──
  window.stkFollow = function (sport, team) {
    var u = user();
    if (!u || !window.db || !team) return;
    var p = S.prefs[sport] || (S.prefs[sport] = { favorite: null, following: [], rivals: [] });
    if (p.following.indexOf(team) === -1) p.following.push(team);
    Object.keys(S.items).forEach(function (id) { var it = S.items[id]; if (it.sport === sport) { it.ta = tag(sport, it.g.away); it.th = tag(sport, it.g.home); } });
    render();
    // arrayUnion + merge: this can only ever add the team, never touch your favorite or rivals
    window.db.collection('users').doc(u.uid).collection('teamPrefs').doc(sport)
      .set({ following: firebase.firestore.FieldValue.arrayUnion(team), updatedAt: Date.now() }, { merge: true })
      .then(function () {
        if (typeof _invalidateFavTeamsCache === 'function') _invalidateFavTeamsCache(sport);
        if (window._yw && window._yw.prefs) delete window._yw.prefs[sport];
        if (typeof ib_toast === 'function') ib_toast('Following the ' + _glShort(team));
      })
      .catch(function (err) {
        console.error('[stack] follow', err);
        var i = p.following.indexOf(team); if (i !== -1) p.following.splice(i, 1);
        S.prefsAt = 0; S.sig = ''; refresh();
        if (typeof ib_toast === 'function') ib_toast('Could not follow — ' + (err && err.message ? err.message : 'try again'));
      });
  };

  // ── Add a team (v7.93.1): a glass sheet of league tiles, each showing the
  // teams you already have there. It slides up, follows your finger when you
  // drag it down, and slides away (or tap Done / outside it). ──
  function leagueTile(s) {
    var p = S.prefs[s.key] || {}, fav = p.favorite, n = (p.following || []).filter(function (t) { return t !== fav; }).length;
    var dot = fav ? _glTeam(s.key, fav).bg : null;
    var sub = fav ? '<span class="fav">' + IC.star + esc(_glShort(fav)) + '</span>' + (n ? '<span> +' + n + '</span>' : '')
      : n ? '<span>' + n + (n === 1 ? ' team' : ' teams') + '</span>' : '<span class="none">None yet</span>';
    return '<button class="stk-lg" onclick="stkAddLeague(\'' + s.key + '\')"><i style="background:' + (dot || 'rgba(207,199,255,.22)') + '"></i>' +
      '<span class="tx"><b>' + esc(s.key === 'cfb' ? 'College FB' : s.key === 'cbb' ? 'College BB' : s.name) + '</b><small>' + sub + '</small></span>' + IC.plus + '</button>';
  }
  function sheetEl() {
    var sh = document.getElementById('stk-sheet');
    if (sh) return sh;
    sh = document.createElement('div'); sh.id = 'stk-sheet';
    sh.innerHTML = '<div class="stk-shade"></div><div class="stk-panel" role="dialog" aria-modal="true" aria-label="Add a team">' +
      '<div class="stk-grabz"><div class="grab"></div></div>' +
      '<div class="hd"><span><b>Add a team</b><small>Pick a league</small></span><button class="done" onclick="stkAddClose()">Done</button></div>' +
      '<div class="grid"></div></div>';
    (document.querySelector('.app') || document.body).appendChild(sh);
    var panel = sh.querySelector('.stk-panel'), shade = sh.querySelector('.stk-shade');
    shade.addEventListener('click', function () { stkAddClose(); });
    // drag the sheet down to put it away
    var y0 = null, t0 = 0, dy = 0;
    var start = function (y) { y0 = y; t0 = Date.now(); dy = 0; panel.style.transition = 'none'; shade.style.transition = 'none'; };
    var move = function (y) {
      if (y0 == null) return;
      dy = Math.max(0, y - y0);
      panel.style.transform = 'translateY(' + dy + 'px)';
      shade.style.opacity = Math.max(0, 1 - dy / (panel.offsetHeight || 400));
    };
    var end = function () {
      if (y0 == null) return;
      var v = dy / Math.max(1, Date.now() - t0); y0 = null;
      panel.style.transition = ''; shade.style.transition = '';
      if (dy > 90 || (dy > 24 && v > 0.5)) { S.sheetDrag = Date.now(); stkAddClose(); }
      else { panel.style.transform = ''; shade.style.opacity = ''; }
    };
    panel.addEventListener('touchstart', function (e) { var t = e.touches[0]; if (t) start(t.clientY); }, { passive: true });
    panel.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t) { move(t.clientY); if (dy > 0 && e.cancelable) e.preventDefault(); } }, { passive: false });
    panel.addEventListener('touchend', end);
    panel.addEventListener('touchcancel', end);
    panel.addEventListener('mousedown', function (e) { start(e.clientY); var mm = function (ev) { move(ev.clientY); }, mu = function () { document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); end(); }; document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu); });
    return sh;
  }
  window.stkAdd = function () {
    var sh = sheetEl(), panel = sh.querySelector('.stk-panel'), shade = sh.querySelector('.stk-shade');
    sh.querySelector('.grid').innerHTML = GAMES_SPORTS.map(leagueTile).join('');
    clearTimeout(S.sheetT);
    panel.style.transform = ''; shade.style.opacity = '';
    sh.classList.add('on');
    void sh.offsetHeight; // start from below the screen, then slide up
    sh.classList.add('show');
  };
  window.stkAddClose = function (then) {
    var sh = document.getElementById('stk-sheet'); if (!sh) return;
    var panel = sh.querySelector('.stk-panel'), shade = sh.querySelector('.stk-shade');
    panel.style.transform = ''; shade.style.opacity = '';
    sh.classList.remove('show');
    clearTimeout(S.sheetT);
    S.sheetT = setTimeout(function () { sh.classList.remove('on'); if (typeof then === 'function') then(); }, 340);
  };
  window.stkTeamsChanged = function () { S.prefsDirty = true; };
  window.stkAddLeague = function (key) {
    if (S.sheetDrag && Date.now() - S.sheetDrag < 400) return; // that was a drag, not a tap
    S.prefsDirty = true;
    stkAddClose(function () { if (typeof openTeamPrefs === 'function') openTeamPrefs(key); });
  };

  // ── under the pile: last night's recaps, your plans ──
  function row(cap, text, right, attrs) {
    return '<button class="stk-row" ' + attrs + '><span class="k">' + esc(cap) + '</span><span class="t">' + text + '</span>' + (right || IC.chev) + '</button>';
  }
  function renderRows() {
    var out = '';
    try {
      var rc = (window._rcOrders && window._rcOrders.p) || [];
      if (rc.length && typeof recapsOpen === 'function') out += row('Last night', rc.length + (rc.length === 1 ? ' recap' : ' recaps') + ' for you', '', 'onclick="recapsOpen(0,\'p\')"');
      var cache = window._feedMomentsCache, me = user();
      var arr = cache ? Object.keys(cache).map(function (k) { return cache[k]; }).sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); }) : [];
      arr.slice(0, 2).forEach(function (m) {
        var wd = 'Soon';
        if (m.date) { var d = new Date(m.date + 'T12:00:00'); if (!isNaN(d.getTime())) wd = d.toLocaleDateString(undefined, { weekday: 'long' }); }
        var by = me && m.ownerUid === me.uid ? 'your plan' : (String(m.ownerName || 'A friend').split(' ')[0] + ' is going');
        out += row(wd, esc(m.title || 'Untitled plan') + '<i> · ' + esc(by) + '</i>', '', 'data-id="' + esc(m._id) + '" onclick="openFutureDetail(this.dataset.id)"');
      });
      if (arr.length > 2) out += row('Plans', 'All ' + arr.length + ' coming up', '', 'onclick="nav(\'friends\')"');
      out += row('Coming up', arr.length ? 'Plan something' : 'Post what’s coming up', '', 'onclick="startFuturePlan()"');
    } catch (e) { console.error('[stack] rows', e); }
    rowsEl.innerHTML = out;
  }

  // ── wiring into Home ──
  function wrapFn(name, after) {
    var prev = window[name];
    if (typeof prev !== 'function') return;
    window[name] = function () { var o = prev.apply(this, arguments); try { after(); } catch (e) { console.error('[stack] ' + name, e); } return o; };
  }
  // the ambient glow follows the top card, not the (hidden) friends' tile
  if (typeof _glAmbient === 'function') { S.amb = _glAmbient; window._glAmbient = function () {}; }
  wrapFn('_glRenderLive', function () { if (S.day === 0) { if (S.prefsReady) ingest(window._glSched || []); else loadPrefs().then(refresh); } });
  wrapFn('_glRenderRecaps', renderRows);
  wrapFn('_glRenderComing', renderRows);
  wrapFn('_glHeader', function () { S.topSig = ''; renderTop(); });
  wrapFn('_glHomeOpen', function () {
    S.touched = false; S.open = false;
    if (S.week) { S.week = false; S.wf = null; S.wkMine = []; S.wkRes = null; S.items = {}; S.ids = []; S.order = []; }
    loadPrefs(S.prefsDirty).then(function () { S.sig = ''; render(); refresh(); });
    renderRows();
  });
  renderHead();
  render();
  renderRows();
})();
