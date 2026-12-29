// ══ THE PASS (v7.131.0) ══════════════════════════════════════════════════
// Opening a game plays the sport you're going to: the ball leaves the spot
// you tapped, flies to the top of the game page, and the page opens out
// from where it lands. Back sends the ball home to the same spot.
//   basketball (NBA, WNBA, CBB) → a shot      football (NFL, CFB) → a spiral
//   baseball → a home run                     hockey → a slap shot + goal light
//   soccer (MLS, NWSL) → a curler             tennis → one bounce
//   golf → a putt that drops                  F1 → the car, flat out
// College balls wear the cap, as on Home. It only wraps openGameScreen,
// fsOpenEvent (tennis, golf, F1) and navBack — the game still opens the instant you tap, underneath — and it
// stands down on desktop, with Reduce Motion on, from one game to another,
// or when there was no tap (a reload that reopens a game).
(function () {
  if (typeof window.openGameScreen !== 'function' || typeof window.navBack !== 'function') return;

  var KIND = { mlb: 'bs', nfl: 'fb', cfb: 'fb', nba: 'bb', wnba: 'bb', cbb: 'bb', nhl: 'hk', mls: 'sc', nwsl: 'sc', tennis: 'tn', golf: 'gf', f1: 'f1' };
  var COLLEGE = { cfb: 1, cbb: 1 };
  var FAST = 'cubic-bezier(.1,.8,.2,1)', UP = 'cubic-bezier(.2,.7,.4,1)', DOWN = 'cubic-bezier(.6,0,.9,.5)';
  var SVG = {
    bb: '<circle cx="22" cy="22" r="21" fill="#E8742A"/><path d="M1 22h42M22 1v42M7.5 7.5c6.5 6 6.5 23 0 29M36.5 7.5c-6.5 6-6.5 23 0 29" fill="none" stroke="#5A2408" stroke-width="1.8"/>',
    fb: '<path d="M3 22C10 8 34 8 41 22C34 36 10 36 3 22Z" fill="#8A4B25" stroke="#4A2410" stroke-width="1.2"/><path d="M15 22h14M18 19v6M22 19v6M26 19v6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    bs: '<circle cx="22" cy="22" r="20" fill="#F7F4EC" stroke="#CFC9BA" stroke-width="1"/><path d="M9 8c7 8 7 20 0 28M35 8c-7 8-7 20 0 28" fill="none" stroke="#D0312D" stroke-width="2" stroke-dasharray="2 2.5"/>',
    hk: '<ellipse cx="22" cy="26" rx="19" ry="10" fill="#0B0B10" stroke="#6F6F82" stroke-width="1"/><ellipse cx="22" cy="20" rx="19" ry="10" fill="#2A2A33" stroke="#9A9AAE" stroke-width="1.2"/>',
    sc: '<circle cx="22" cy="22" r="20" fill="#fff" stroke="#111" stroke-width="1.5"/><path d="M22 13l8 6-3 9H17l-3-9z" fill="#111"/><path d="M22 13V3M30 19l10-3M27 28l6 9M17 28l-6 9M14 19L4 16" stroke="#111" stroke-width="1.5"/>',
    tn: '<circle cx="22" cy="22" r="20" fill="#D8F03C"/><path d="M6 10c9 6 9 18 0 24M38 10c-9 6-9 18 0 24" fill="none" stroke="#fff" stroke-width="2"/>',
    gf: '<circle cx="22" cy="22" r="14" fill="#fff" stroke="#C9D2DB" stroke-width="1"/><path d="M17 18h.1M23 16h.1M27 21h.1M19 24h.1M24 27h.1" stroke="#AEB8C2" stroke-width="2.4" stroke-linecap="round"/>',
    f1: '<rect x="6" y="3" width="32" height="5" rx="1.5" fill="#E10600"/><rect x="8" y="36" width="28" height="5" rx="1.5" fill="#E10600"/><path d="M22 4c3 6 5 14 5 24v10H17V28c0-10 2-18 5-24z" fill="#E10600" stroke="#7A0300" stroke-width="1"/><rect x="5" y="11" width="7" height="10" rx="2" fill="#23232D" stroke="#8D8DA0" stroke-width="1"/><rect x="32" y="11" width="7" height="10" rx="2" fill="#23232D" stroke="#8D8DA0" stroke-width="1"/><rect x="4" y="27" width="8" height="11" rx="2" fill="#23232D" stroke="#8D8DA0" stroke-width="1"/><rect x="32" y="27" width="8" height="11" rx="2" fill="#23232D" stroke="#8D8DA0" stroke-width="1"/><circle cx="22" cy="24" r="3" fill="#15151E"/>'
  };
  var CAP = '<svg class="pp-cap" width="22" height="15" viewBox="0 0 20 14" fill="none" aria-hidden="true"><path d="M5 7v3.6c3 2 7 2 10 0V7" fill="#1A1640" stroke="#A89FE8" stroke-width="1"/><path d="M10 1L19 5L10 9L1 5Z" fill="#1A1640" stroke="#A89FE8" stroke-width="1" stroke-linejoin="round"/></svg>';

  // how each sport's ball moves: dx/dy = where it starts, measured from where it lands
  function motion(kind, dx, dy) {
    var Y = function (px, sc) { return 'translateY(' + px + 'px) scale(' + sc + ')'; };
    var ang = Math.atan2(-dy, -dx) * 180 / Math.PI; // direction of travel
    switch (kind) {
      case 'fb': return { dur: 500, xe: 'linear', ye: 'linear', r: [ang - 2, ang + 66], flash: '#fff',
        y: [{ transform: Y(dy, .7), easing: UP }, { offset: .55, transform: Y(-16, 1.1), easing: DOWN }, { transform: Y(0, 1) }] };
      case 'bs': return { dur: 660, xe: 'linear', ye: 'linear', r: [-720, 0], flash: '#fff',
        y: [{ transform: Y(dy, .35), easing: 'cubic-bezier(.15,.8,.3,1)' }, { offset: .62, transform: Y(-62, 1.5), easing: DOWN }, { transform: Y(0, 1) }] };
      case 'hk': return { dur: 420, xe: FAST, ye: FAST, r: [0, 0], flash: '#FF3B30',
        y: [{ transform: Y(dy, .8) }, { transform: Y(0, 1) }] };
      case 'sc': return { dur: 620, xe: 'cubic-bezier(.65,0,.95,.6)', ye: 'cubic-bezier(.1,.7,.3,1)', r: [-540, 0], flash: '#fff',
        y: [{ transform: Y(dy, .7) }, { offset: .6, transform: Y(8, 1.12) }, { transform: Y(0, 1) }] };
      case 'tn': return { dur: 740, xe: 'linear', ye: 'linear', r: [-200, 0], flash: '#D8F03C',
        y: [{ transform: Y(dy, .7), easing: UP }, { offset: .26, transform: Y(dy * .41, .85), easing: DOWN }, { offset: .44, transform: Y(dy * .74, .9), easing: 'cubic-bezier(.15,.8,.3,1)' }, { offset: .78, transform: Y(-22, 1.1), easing: DOWN }, { transform: Y(0, 1) }] };
      case 'gf': return { dur: 950, xe: 'cubic-bezier(.15,.7,.3,1)', ye: 'cubic-bezier(.3,.6,.3,1)', r: [-420, 0], flash: '#E8D9AE',
        y: [{ transform: Y(dy, 1) }, { offset: .84, transform: Y(0, 1) }, { transform: Y(3, .55) }] };
      case 'f1': return { dur: 500, xe: 'cubic-bezier(.5,0,.9,.6)', ye: 'cubic-bezier(.5,0,.9,.6)', r: [ang + 90, ang + 90], flash: '#fff',
        y: [{ transform: Y(dy, .8) }, { transform: Y(0, 1) }] };
      default: return { dur: 560, xe: 'linear', ye: 'linear', r: [-300, 0], flash: '#FFC72C',
        y: [{ transform: Y(dy, .6), easing: UP }, { offset: .58, transform: Y(-36, 1.15), easing: DOWN }, { transform: Y(0, 1) }] };
    }
  }

  var tap = null, origin = null, busy = false, timers = [];
  document.addEventListener('pointerdown', function (e) { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);

  function reduced() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function able() {
    if (busy || reduced()) return false;
    if (typeof _isDesk === 'function' && _isDesk()) return false;
    if (!document.body.animate) return false;
    try { if (!(window.CSS && CSS.supports && (CSS.supports('clip-path', 'circle(10px at 1px 1px)') || CSS.supports('-webkit-clip-path', 'circle(10px at 1px 1px)')))) return false; } catch (e) { return false; }
    return true;
  }
  function active() { return document.querySelector('.screen.active'); }
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function clip(el, v) { el.style.webkitClipPath = v; el.style.clipPath = v; }
  // where the ball lands: the middle of the game page, just under its top
  function landing(gs) {
    var r = gs.getBoundingClientRect(), hd = gs.id === 'screen-game' ? document.getElementById('game-hd') : gs.firstElementChild, h = hd ? hd.getBoundingClientRect() : null;
    var y = h && h.height && h.height < 320 ? h.bottom + 56 : r.top + 220;
    return { x: r.left + r.width / 2, y: Math.min(y, r.top + r.height * .45), lx: r.width / 2, ly: Math.min(y, r.top + r.height * .45) - r.top, R: Math.ceil(Math.sqrt(r.width * r.width + r.height * r.height)) + 20 };
  }
  function ballEl(kind, college, at) {
    var b = document.createElement('div');
    b.className = 'pp-ball'; b.setAttribute('aria-hidden', 'true');
    b.style.left = (at.x - 22) + 'px'; b.style.top = (at.y - 22) + 'px';
    b.innerHTML = '<span class="pp-x"><span class="pp-y"><svg class="pp-s" width="44" height="44" viewBox="0 0 44 44">' + SVG[kind] + '</svg>' + (college ? CAP : '') + '</span></span>';
    document.body.appendChild(b);
    return b;
  }
  // forward = to the landing spot; back = the same flight, run in reverse
  function fly(kind, college, end, start, back, delay) {
    var dx = start.x - end.x, dy = start.y - end.y, m = motion(kind, dx, dy);
    var b = ballEl(kind, college, end), T = { duration: m.dur, delay: delay || 0, fill: 'both', direction: back ? 'reverse' : 'normal' };
    var opt = function (easing) { return { duration: T.duration, delay: T.delay, fill: T.fill, direction: T.direction, easing: easing }; };
    b.querySelector('.pp-x').animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'translateX(0px)' }], opt(m.xe));
    b.querySelector('.pp-y').animate(m.y, opt(m.ye));
    b.querySelector('.pp-s').animate([{ transform: 'rotate(' + m.r[0] + 'deg)' }, { transform: 'rotate(' + m.r[1] + 'deg)' }], opt('linear'));
    b.animate(back ? [{ opacity: 0 }, { opacity: 1, offset: .08 }, { opacity: 1, offset: .88 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 1, offset: .92 }, { opacity: 0 }],
      { duration: m.dur, delay: delay || 0, fill: 'both' });
    later(function () { if (b.parentNode) b.parentNode.removeChild(b); }, (delay || 0) + m.dur + 60);
    return m;
  }
  function flash(end, color, delay) {
    var f = document.createElement('div');
    f.className = 'pp-flash'; f.setAttribute('aria-hidden', 'true');
    f.style.left = (end.x - 32) + 'px'; f.style.top = (end.y - 32) + 'px'; f.style.borderColor = color;
    document.body.appendChild(f);
    f.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: .9, transform: 'scale(.7)', offset: .12 }, { opacity: 0, transform: 'scale(3.4)' }], { duration: 600, delay: delay, easing: 'ease-out', fill: 'both' });
    later(function () { if (f.parentNode) f.parentNode.removeChild(f); }, delay + 660);
  }
  function tidy() {
    timers.forEach(clearTimeout); timers = [];
    Array.prototype.forEach.call(document.querySelectorAll('.pp-hold,.pp-top'), function (s) {
      // no fade on the way out: the screen that was held must not reappear for a beat
      s.style.transition = 'none';
      s.classList.remove('pp-hold'); s.classList.remove('pp-top');
      clip(s, '');
      void s.offsetWidth;
      s.style.transition = '';
    });
    Array.prototype.forEach.call(document.querySelectorAll('.pp-ball,.pp-flash'), function (n) { n.parentNode.removeChild(n); });
    busy = false;
  }

  // wraps an opener: `screen` is the page it opens, sportOf reads the sport from its arguments
  function wrapOpen(open0, screen, sportOf) { return function () {
    var sport = sportOf.apply(null, arguments);
    var from = active(), t = tap, kind = KIND[sport || 'mlb'];
    var go = kind && t && Date.now() - t.t < 900 && from && from.id !== screen && able();
    var out = open0.apply(this, arguments);
    if (!go) { if (!from || from.id !== screen) origin = null; return out; }
    try {
      var gs = document.getElementById(screen);
      if (!gs || !gs.classList.contains('active')) { origin = null; return out; }
      busy = true;
      var end = landing(gs), start = { x: t.x, y: t.y }, college = !!COLLEGE[sport];
      origin = { x: t.x, y: t.y, kind: kind, college: college, screen: screen, depth: (window._navStack || []).length };
      from.classList.add('pp-hold');
      gs.classList.add('pp-top');
      gs.style.transition = 'none';
      clip(gs, 'circle(0px at ' + end.lx + 'px ' + end.ly + 'px)');
      var m = fly(kind, college, end, start, false, 0);
      flash(end, m.flash, m.dur - 80);
      later(function () {
        gs.style.transition = 'clip-path .5s cubic-bezier(.3,0,.2,1), -webkit-clip-path .5s cubic-bezier(.3,0,.2,1)';
        void gs.offsetWidth;
        clip(gs, 'circle(' + end.R + 'px at ' + end.lx + 'px ' + end.ly + 'px)');
      }, Math.max(0, m.dur - 120));
      later(tidy, m.dur + 460);
    } catch (e) { console.error('[pass] open', e); tidy(); }
    return out;
  }; }
  window.openGameScreen = wrapOpen(window.openGameScreen, 'screen-game', function (gamePk, away, home, sport) { return sport || 'mlb'; });
  // tennis, golf and F1 open their own event page (js/games/field-sports.js)
  if (typeof window.fsOpenEvent === 'function') window.fsOpenEvent = wrapOpen(window.fsOpenEvent, 'screen-ev', function (ev) { return ev && ev.sport; });

  var back0 = window.navBack;
  window.navBack = function () {
    var gs = active(), o = origin;
    var go = o && gs && gs.id === o.screen && (window._navStack || []).length === o.depth && able();
    if (o && gs && gs.id === o.screen && (window._navStack || []).length <= o.depth) origin = null;
    if (!go) return back0.apply(this, arguments);
    var end;
    try {
      busy = true;
      end = landing(gs);
      gs.classList.add('pp-top');
      gs.style.transition = 'none';
      clip(gs, 'circle(' + end.R + 'px at ' + end.lx + 'px ' + end.ly + 'px)');
    } catch (e) { console.error('[pass] back', e); tidy(); return back0.apply(this, arguments); }
    var out = back0.apply(this, arguments);
    try {
      var now = active();
      if (!now || now === gs) { tidy(); return out; } // back landed on another game
      now.classList.add('pp-hold');
      void gs.offsetWidth;
      gs.style.transition = 'clip-path .34s cubic-bezier(.5,0,.7,.4), -webkit-clip-path .34s cubic-bezier(.5,0,.7,.4)';
      clip(gs, 'circle(0px at ' + end.lx + 'px ' + end.ly + 'px)');
      var m = fly(o.kind, o.college, end, { x: o.x, y: o.y }, true, 280);
      later(tidy, 280 + m.dur + 80);
    } catch (e) { console.error('[pass] back', e); tidy(); }
    return out;
  };
})();
