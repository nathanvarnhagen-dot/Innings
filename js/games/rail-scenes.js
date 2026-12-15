// ── The league rail's scenes (v7.116.0) ──────────────────────────────────
// When the Games-page rail tucks (js/games/offseason.js), four sports play a
// small scene instead of a plain flight:
//   football  a game of catch: one player winds up and throws a spiral, the
//             other catches it at the Sports button (v7.119.0)
//   baseball  a game of catch: one player throws, the other takes it in his
//             glove at the Sports button (v7.119.0)
//   hockey    a full slap shot: wind-up, ice spray, the puck streaks into the
//             net and the goal light comes on
//   soccer    struck with lift, it dips under the bar and drops down the net
// and every sport has its own way back when you tap Sports: the puck is
// passed back, the soccer ball is kicked back, the baseball and the football
// are thrown back the other way to the same two players, the basketball
// comes back on a bounce pass (v7.116.1). Basketball's way in is still its
// CSS hoop (css/offseason.css). Only about 10px above the bar is visible on
// the page, so every prop and every arc stays inside that.
//
// Each scene is one function of time (0..1) that says where the ball is and
// how every prop looks, painted once per frame, so arcs are real arcs and
// every flight hangs for a moment at the top. Coordinates are #hsm's: the
// Sports button's circle is centred at (42, 37); D is how far to the right
// the league sat in the rail. A league that sat close to the left edge is
// first fed out to the right (a snap, a pitch, a pass) so there's room to
// play the scene. Reduced-motion and any failure fall back to the CSS flight.
(function () {
  'use strict';
  var PI = Math.PI, R2D = 180 / PI, C = '#F3F1FF', G = '#F2C869';
  function cl(v, a, b) { return Math.min(b === undefined ? 1 : b, Math.max(a === undefined ? 0 : a, v)); }
  function sg(u, a, b) { return cl((u - a) / (b - a)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function eo(t) { return 1 - Math.pow(1 - t, 3); }
  function eoq(t) { return 1 - (1 - t) * (1 - t); }
  function eio(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function backOut(t) { return 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2); }
  function bump(u, a, m, b) { return u <= a || u >= b ? 0 : u < m ? (u - a) / (m - a) : 1 - (u - m) / (b - m); }
  function fade(u, a, b, c, d) { return sg(u, a, b) * (1 - sg(u, c, d)); }
  function hang(f) { return f + .055 * Math.sin(2 * PI * f); } // lingers at the top of the arc
  function px(v) { return (Math.round(v * 10) / 10) + 'px'; }
  function n3(v) { return Math.round(v * 1000) / 1000; }
  function rot(a) { return 'rotate(' + n3(a) + 'deg)'; }
  // the button becomes the ball (0..L), the ball grows back into the button (R..1)
  function shell(u, L, R, fs) {
    var l = sg(u, 0, L), r = sg(u, R, 1);
    return { x: 0, y: 0, rot: 0, sy: 1, co: u < R ? 1 - l : eo(r), cs: u < R ? 1 : lerp(.55, 1, backOut(r)), gs: u < R ? lerp(1, fs, eio(l)) : lerp(fs, 1, eio(r)), ly: 0, lo: 1, p: {} };
  }
  var MIN = 140; // the least room a scene needs between where it starts and the left edge

  // what makes a game of catch read: the thrower rocks back and comes through, a faint
  // trail follows the ball, a ring opens where it's caught and the catcher gives with it
  function lean(u, UW, UR, k) { return u < UW ? 6 * k : u < UR ? lerp(6, -9, Math.pow(sg(u, UW, UR), 2)) : lerp(-9, 0, eio(sg(u, UR + .04, UR + .3))); }
  function trail(P, f) {
    var a = [];
    for (var i = 1; i <= 4; i++) { var g = f - i * .03, q = P(Math.max(0, g)); a.push({ left: px(42 + q[0] - 3), top: px(37 + q[1] - 3), transform: 'scale(' + n3(1 - i * .17) + ')', opacity: n3(g > 0 && f < 1 ? (.36 - i * .07) * (1 - sg(f, .8, 1)) : 0) }); }
    return a;
  }
  function pop(x, y, t) { return { left: px(42 + x - 7), top: px(37 + y - 7), transform: 'scale(' + n3(lerp(.5, 1.8, eo(t))) + ')', opacity: n3(t > 0 && t < 1 ? .7 * (1 - t) : 0) }; }
  function give(w, flip) { return (flip ? 'translateX(' + px(-1.5 * w) + ') scaleX(-1) ' : 'translateX(' + px(1.5 * w) + ') ') + rot(5 * w); }
  // a game of catch, on the way in: the button becomes the ball in the far player's hand
  // (he stands where the league sat), he winds up and throws, and it's caught at home
  function throwIn(u, D, o) {
    var S = Math.max(D, MIN), F = shell(u, .08, .84, o.fs), k = eio(sg(u, 0, S - D > 60 ? .2 : .1)), UW = .2, UR = .3, UC = .68;
    var arm = u < UW ? lerp(12, 42, k) : u < UR ? lerp(42, -35, Math.pow(sg(u, UW, UR), 2)) : lerp(-35, -125, eo(sg(u, UR, UR + .12)));
    function hx(a) { return S + 4 + 10 * Math.sin(a / R2D); } function hy(a) { return 1.5 - 10 * Math.cos(a / R2D); }
    var x0 = hx(-35), y0 = hy(-35), f0 = sg(u, UR, UC), f = o.spiral ? hang(f0) : f0;
    function P(g) { return [lerp(x0, o.tx, o.spiral ? g : 1 - Math.pow(1 - g, 1.25)), lerp(y0, o.ty, g) - 4 * o.H * g * (1 - g)]; }
    if (u < UR) { F.x = lerp(D, hx(arm), k); F.y = lerp(0, hy(arm), k); }
    else if (u < .84) { var at = P(f); F.x = at[0]; F.y = at[1]; }
    else { var r = eio(sg(u, .84, 1)); F.x = lerp(o.tx, 0, r); F.y = lerp(o.ty, 0, r); }
    F.vx = Math.min(-60, o.tx - x0); F.vy = (o.ty - y0) - 4 * o.H * (1 - 2 * f); F.rotEnd = Math.atan(((o.ty - y0) + 4 * o.H) / F.vx) * R2D;
    F.S = S; F.k = k; F.f = f; F.arm = arm; F.UR = UR; F.UC = UC; F.leg = 10 + 12 * eio(sg(u, UW, UR)); // he steps into it
    F.lean = rot(lean(u, UW, UR, k)); F.trail = trail(P, f); F.pop = pop(o.tx, o.ty, sg(u, UC, UC + .16)); F.give = give(bump(u, UC, UC + .04, UC + .2), true);
    return F;
  }

  // ── the scenes ──
  var FX = {
    pass: function (u, D) { // a spiral from one player to the other
      var F = throwIn(u, D, { fs: .72, H: 15, tx: 7, ty: -1, spiral: true }), f = F.f, UC = F.UC;
      if (u < F.UR) F.rot = lerp(-30, 24, F.k);
      else if (u < UC) { F.rot = Math.atan(F.vy / F.vx) * R2D; var ph = f * 4 * 2 * PI; F.ly = Math.sin(ph) * 3.4; F.lo = cl(Math.cos(ph) * 1.5 + .7); }
      else F.rot = lerp(F.rotEnd, -30, eio(sg(u, UC, UC + .1))) * (1 - eio(sg(u, .84, 1)));
      F.p = { trail: F.trail, pop: F.pop, qb: { left: px(42 + F.S - 15), opacity: n3(fade(u, 0, .06, .74, .86)), transform: F.lean }, qbArm: { transform: rot(F.arm) }, qbLegA: { transform: rot(F.leg) }, qbLegB: { transform: rot(-F.leg) },
        wr: { opacity: n3(fade(u, .04, .14, .86, .97)), transform: F.give }, wrArm: { transform: rot(12 * bump(u, UC, UC + .05, UC + .16)) } };
      return F;
    },
    roll: function (u, D) { // a throw from one player to the other's glove
      var F = throwIn(u, D, { fs: .6, H: 7, tx: 8, ty: .5 }), UC = F.UC;
      F.rot = u < .84 ? 900 * F.f : 0;
      F.p = { trail: F.trail, pop: F.pop, pitcher: { left: px(42 + F.S - 15), opacity: n3(fade(u, 0, .06, .74, .86)), transform: F.lean }, pitArm: { transform: rot(F.arm) }, pitLegA: { transform: rot(F.leg) }, pitLegB: { transform: rot(-F.leg) },
        catcher2: { opacity: n3(fade(u, .04, .14, .86, .97)), transform: F.give }, glove2: { transform: 'scale(' + n3(1 + .35 * bump(u, UC - .01, UC + .03, UC + .14)) + ')' } };
      return F;
    },
    puck: function (u, D) {
      var S = Math.max(D, MIN), F = shell(u, .12, .72, .62), l = sg(u, 0, .12), r = sg(u, .72, 1), feed = eio(sg(u, 0, S - D > 60 ? .2 : .12));
      F.y = u < .72 ? 10 * eio(l) : lerp(10, 0, eio(r));
      F.sy = u < .72 ? lerp(1, .8, eio(l)) : lerp(.8, 1, eio(r));
      var a = u < .12 ? 0 : u < .32 ? lerp(0, -58, eio(sg(u, .12, .32))) : lerp(-58, 30, Math.pow(sg(u, .32, .4), 2));
      var UC = .385, f = sg(u, UC, .55);
      F.x = u < UC ? lerp(D, S, feed) : lerp(S, 0, 1 - Math.pow(1 - f, 2.2));
      var hit = bump(u, .53, .575, .72), sp = eo(sg(u, UC, .62)), net = n3(fade(u, .04, .14, .76, .94)), so = n3(bump(u, UC, .41, .62));
      F.p = { net: { opacity: net, transform: 'translateX(' + px(-5 * hit) + ') scaleX(' + n3(1 + .14 * hit) + ')' }, lamp: { opacity: net }, lit: { opacity: n3(bump(u, .54, .59, .86) * net) },
        stick: { left: px(42 + S + 8), transform: rot(a), opacity: n3(fade(u, .04, .12, .46, .58)) },
        streak: { left: px(42 + F.x + 9), width: px(58 * bump(f, 0, .3, 1)), opacity: n3(u > UC && f < 1 ? .9 : 0) },
        fleck: [[-8, -15, -30], [-15, -8, -62], [5, -17, 14], [-20, -2, -84]].map(function (k) { return { left: px(42 + S + 6), transform: 'translate(' + px(k[0] * sp) + ',' + px(k[1] * sp) + ') ' + rot(k[2]), opacity: so }; }) };
      return F;
    },
    kick: function (u, D) {
      var S = Math.max(D, MIN), F = shell(u, .1, .76, .62), f = sg(u, .12, .64), feed = eio(sg(u, 0, S - D > 60 ? .12 : .1));
      F.x = u < .12 ? lerp(D, S, feed) : lerp(S, 0, f);
      F.y = u < .12 ? 3 * eio(sg(u, 0, .12)) : u < .64 ? lerp(3, 4, f) - 4 * 26 * f * (1 - f) * (.6 + .8 * f) : u < .76 ? lerp(4, 11, eo(sg(u, .65, .75))) : lerp(11, 0, eio(sg(u, .76, 1)));
      F.rot = u < .8 ? -720 * eoq(sg(u, .12, .76)) : 0;
      F.gs *= 1 - .14 * bump(u, .1, .125, .16);
      var hit = bump(u, .62, .67, .8);
      F.p = { net: { opacity: n3(fade(u, .03, .12, .8, .96)), transform: 'translateX(' + px(-4 * hit) + ') scaleX(' + n3(1 + .12 * hit) + ')' } };
      return F;
    }
  };
  // ── the way back, home → the league's own spot ──
  var BACK = {
    puck: function (b, D) { // a stick passes it back along the ice
      var l = sg(b, 0, .18), f = sg(b, .24, .8), r = sg(b, .82, 1), F = { ly: 0, lo: 1, rot: 0 };
      F.x = lerp(0, D, 1 - Math.pow(1 - f, 2)); F.y = b < .82 ? 10 * eio(l) : lerp(10, 0, eio(r)); F.sy = b < .82 ? lerp(1, .8, eio(l)) : lerp(.8, 1, eio(r));
      F.co = b < .82 ? 1 - l : eo(r); F.cs = b < .82 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .82 ? lerp(1, .62, eio(l)) : lerp(.62, 1, eio(r));
      F.p = { stick2: { opacity: n3(fade(b, .02, .12, .36, .5)), transform: rot(b < .14 ? lerp(0, 10, eio(sg(b, .04, .14))) : lerp(10, -24, Math.pow(sg(b, .14, .27), 2))) } };
      return F;
    },
    kick: function (b, D) { // a player kicks it back
      var l = sg(b, 0, .16), f = sg(b, .25, .8), r = sg(b, .82, 1), F = { ly: 0, lo: 1, sy: 1 };
      F.x = lerp(0, D, f); F.y = b < .25 ? 14 * eio(l) : b < .82 ? lerp(14, 3, f) - 4 * 17 * f * (1 - f) : lerp(3, 0, eio(r)); F.rot = b < .82 ? 540 * f : 0;
      F.co = b < .82 ? 1 - l : eo(r); F.cs = b < .82 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .82 ? lerp(1, .62, eio(l)) : lerp(.62, 1, eio(r));
      F.p = { kicker: { opacity: n3(fade(b, .02, .12, .42, .56)) }, kLeg: { transform: rot(b < .16 ? lerp(8, 42, eio(sg(b, .05, .16))) : lerp(42, -62, Math.pow(sg(b, .16, .3), 1.6))) } };
      return F;
    },
    pass: function (b, D) { // thrown back the other way, a spiral to the far player's hands
      var l = eio(sg(b, 0, .12)), arm = b < .16 ? lerp(12, 42, l) : b < .26 ? lerp(42, -35, Math.pow(sg(b, .16, .26), 2)) : lerp(-35, -125, eo(sg(b, .26, .38)));
      function hx(a) { return -4 - 10 * Math.sin(a / R2D); } function hy(a) { return 1.5 - 10 * Math.cos(a / R2D); }
      var x0 = hx(-35), y0 = hy(-35), f = hang(sg(b, .26, .7)), r = sg(b, .84, 1), tx = D - 6, ty = -1, H = 13, F = { ly: 0, lo: 1, sy: 1 };
      function P(g) { return [lerp(x0, tx, g), lerp(y0, ty, g) - 4 * H * g * (1 - g)]; }
      if (b < .26) { F.x = lerp(0, hx(arm), l); F.y = lerp(0, hy(arm), l); F.rot = lerp(-30, -24, l); }
      else if (b < .7) { var at = P(f); F.x = at[0]; F.y = at[1]; F.rot = Math.atan(((ty - y0) - 4 * H * (1 - 2 * f)) / Math.max(60, tx - x0)) * R2D; var ph = f * 4 * 2 * PI; F.ly = Math.sin(ph) * 3.4; F.lo = cl(Math.cos(ph) * 1.5 + .7); }
      else { F.x = lerp(tx, D, eio(r)); F.y = lerp(ty, 0, eio(r)); F.rot = lerp(Math.atan(((ty - y0) + 4 * H) / Math.max(60, tx - x0)) * R2D, -30, eio(sg(b, .7, .8))) * (1 - eio(r)); }
      F.co = b < .84 ? 1 - sg(b, 0, .12) : eo(r); F.cs = b < .84 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .84 ? lerp(1, .72, l) : lerp(.72, 1, eio(r));
      F.p = { trail: trail(P, f), pop: pop(tx, ty, sg(b, .7, .86)), fbThrow: { opacity: n3(fade(b, 0, .1, .44, .58)), transform: 'scaleX(-1) ' + rot(lean(b, .16, .26, l)) }, fbThArm: { transform: rot(arm) }, fbCatch: { left: px(42 + D - 11), opacity: n3(fade(b, .14, .28, .86, .97)), transform: give(bump(b, .7, .74, .9)) }, fbCaArm: { transform: rot(-12 * bump(b, .69, .74, .86)) } };
      return F;
    },
    hoop: function (b, D) { // a bounce pass back out
      var l = eio(sg(b, 0, .14)), f = sg(b, .24, .72), r = sg(b, .84, 1), tx = D - 6, F = { ly: 0, lo: 1, sy: 1 }, push = b < .16 ? -5 * l : lerp(-5, 4, eo(sg(b, .16, .26)));
      if (b < .24) { F.x = lerp(0, 10 + push, l); F.y = lerp(0, 3, l); }
      else if (b < .84) { F.x = lerp(14, tx, f); F.y = f < .5 ? lerp(3, 19, Math.pow(2 * f, 1.6)) : lerp(19, 2, 1 - Math.pow(2 - 2 * f, 1.6)); }
      else { F.x = lerp(tx, D, eio(r)); F.y = lerp(2, 0, eio(r)); }
      F.rot = b < .84 ? 300 * f : 0;
      F.co = b < .84 ? 1 - sg(b, 0, .12) : eo(r); F.cs = b < .84 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .84 ? lerp(1, .64, l) : lerp(.64, 1, eio(r));
      F.p = { passer: { opacity: n3(fade(b, 0, .1, .44, .58)) }, passArm: { transform: 'translateX(' + px(-push) + ')' }, taker: { left: px(42 + D - 11), opacity: n3(fade(b, .14, .28, .86, .97)) }, takeArm: { transform: rot(-10 * bump(b, .7, .75, .86)) } };
      return F;
    },
    roll: function (b, D) { // a fielder throws it back in to a waiting glove
      var l = eio(sg(b, 0, .12)), arm = b < .16 ? lerp(12, 42, l) : b < .26 ? lerp(42, -35, Math.pow(sg(b, .16, .26), 2)) : lerp(-35, -125, eo(sg(b, .26, .38)));
      function hx(a) { return -4 - 10 * Math.sin(a / R2D); } function hy(a) { return 1.5 - 10 * Math.cos(a / R2D); }
      var x0 = hx(-35), y0 = hy(-35), f = sg(b, .26, .7), r = sg(b, .84, 1), tx = D - 8, F = { ly: 0, lo: 1, sy: 1 };
      function P(g) { return [lerp(x0, tx, 1 - Math.pow(1 - g, 1.25)), lerp(y0, .5, g) - 4 * 6 * g * (1 - g)]; }
      if (b < .26) { F.x = lerp(0, hx(arm), l); F.y = lerp(0, hy(arm), l); }
      else if (b < .84) { var at = P(f); F.x = at[0]; F.y = at[1]; }
      else { F.x = lerp(tx, D, eio(r)); F.y = lerp(.5, 0, eio(r)); }
      F.rot = b < .84 ? -900 * f : 0;
      F.co = b < .84 ? 1 - sg(b, 0, .12) : eo(r); F.cs = b < .84 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .84 ? lerp(1, .6, l) : lerp(.6, 1, eio(r));
      F.p = { trail: trail(P, f), pop: pop(tx, .5, sg(b, .7, .86)), thrower: { opacity: n3(fade(b, 0, .1, .44, .58)), transform: 'scaleX(-1) ' + rot(lean(b, .16, .26, l)) }, thArm: { transform: rot(arm) }, catcher: { left: px(42 + D - 11), opacity: n3(fade(b, .14, .28, .86, .97)), transform: give(bump(b, .7, .74, .9)) }, glove: { transform: 'scale(' + n3(1 + .35 * bump(b, .69, .73, .84)) + ')' } };
      return F;
    }
  };
  var DUR = { pass: 1020, roll: 960, puck: 950, kick: 1030 }, BACK_DUR = { puck: 640, kick: 640, roll: 760, pass: 780, hoop: 700 };

  // ── what's drawn ──
  var CIRC = 'M13 3.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 0 0 0-19Z';
  function ballSvg(inner) { return '<svg width="28" height="28" viewBox="0 0 26 26" aria-hidden="true">' + inner + '</svg>'; }
  var BALL = {
    pass: ballSvg('<path d="M2 13C6.5 5.5 19.5 5.5 24 13C19.5 20.5 6.5 20.5 2 13Z" fill="#9A552F" stroke="#5B2E18"/><path d="M7 8.7V17.3M19 8.7V17.3" fill="none" stroke="' + C + '" stroke-width="1.3" stroke-linecap="round"/><path data-k="lace" d="M10 13h6M11.5 11.6v2.8M13 11.6v2.8M14.5 11.6v2.8" fill="none" stroke="' + C + '" stroke-width="1.2" stroke-linecap="round"/>'),
    roll: ballSvg('<path d="' + CIRC + '" fill="#F6F2E8" stroke="#CFC7B4"/><path d="M7.6 5.4c2.8 3.9 2.8 11.3 0 15.2M18.4 5.4c-2.8 3.9-2.8 11.3 0 15.2" fill="none" stroke="#D2342B" stroke-width="1.3" stroke-linecap="round"/>'),
    puck: ballSvg('<path d="M3 10.5a10 4.5 0 0 1 20 0v5a10 4.5 0 0 1-20 0z" fill="#0B0718" stroke="#A89FE8"/><path d="M3 10.5a10 4.5 0 0 0 20 0" fill="none" stroke="#A89FE8" stroke-width="1.3" stroke-linecap="round"/>'),
    hoop: ballSvg('<path d="' + CIRC + '" fill="#E9772B" stroke="#B4541A"/><path d="M3.5 13h19M13 3.5v19M6.3 6.3c3.2 3.4 3.2 10 0 13.4M19.7 6.3c-3.2 3.4-3.2 10 0 13.4" fill="none" stroke="#2A1608" stroke-width="1.3" stroke-linecap="round"/>'),
    kick: ballSvg('<path d="' + CIRC + '" fill="#FAFAFA" stroke="#C9C9D6"/><path d="M13 9.2l3.6 2.6-1.4 4.2h-4.4l-1.4-4.2Z" fill="#1A1640"/><path d="M13 9.2V4M16.6 11.8l4.8-1.6M15.2 16l3 4M10.8 16l-3 4M9.4 11.8l-4.8-1.6" fill="none" stroke="#1A1640" stroke-width="1.3" stroke-linecap="round"/>')
  };
  function fig(key, style, parts) { return '<svg data-k="' + key + '" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;transform-origin:50% 100%;' + style + '">' + parts + '</svg>'; }
  function leg(key) { return '<path data-k="' + key + '" d="M15 25V38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round" style="transform-origin:15px 25px"/>'; }
  var PADS = '<path d="M9 13.5q0-2 2.5-2h7q2.5 0 2.5 2l-1.2 5v7h-9.6v-7z" fill="' + C + '"/><path d="M10.4 23h9.2" stroke="' + G + '" stroke-width="2"/>';
  var HELMET = '<circle cx="15" cy="6.5" r="5.3" fill="' + G + '"/><path d="M12 1.9q3-1 6 .2" stroke="#1A1640"/><path d="M10.2 7.3h-2.5v2.6" stroke="' + C + '" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
  var JERSEY = '<path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2l-.8 5v7h-9.4v-7z" fill="' + C + '"/><path d="M10.6 23h8.8" stroke="#1A1640" stroke-width="1.6"/>';
  var CAP = '<circle cx="15" cy="7" r="4.8" fill="' + C + '"/><path d="M10.2 6.2a4.8 4.8 0 0 1 9.6 0z" fill="' + G + '"/><path d="M10.6 6.2h-3.4" stroke="' + G + '" stroke-width="2" stroke-linecap="round"/>';
  var SHADOW = '<ellipse cx="15" cy="38.8" rx="8.5" ry="1.7" fill="#0B0718" fill-opacity=".38"/>';
  var STAND = SHADOW + '<path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/>';
  var CATCH = many(4, '<i data-k="trail" style="width:6px;height:6px;border-radius:50%;background:' + C + '"></i>') + '<i data-k="pop" style="width:14px;height:14px;box-sizing:border-box;border-radius:50%;border:1.5px solid ' + C + ';z-index:3"></i>';
  function arm(d, more) { return '<path d="' + d + '" stroke="' + C + '" stroke-width="3" stroke-linecap="round"' + (more || '') + '/>'; }
  function many(n, html) { var s = ''; for (var i = 0; i < n; i++) s += html; return s; }
  function goal(key, top, col) { return '<svg data-k="' + key + '" width="32" height="30" viewBox="0 0 32 30" fill="none" style="left:26px;top:' + top + 'px;transform-origin:100% 50%"><path d="M27 4V27H5c0-9 6-21 22-23z" fill="rgba(255,255,255,.10)"/><path d="M10 27C11 19 16 10 22 6M16 27c1-7 4-14 8-19M21 27V9M8 21h19M12 14h15" stroke="' + C + '" stroke-opacity=".7"/><path d="M27 4V27H5c0-9 6-21 22-23z" stroke="' + col + '" stroke-width="2.4" stroke-linejoin="round"/></svg>'; }
  var SCENE = {
    pass: CATCH + fig('qb', '', SHADOW + leg('qbLegA') + leg('qbLegB') + PADS + HELMET + arm('M11.5 15L4.5 19.5') + arm('M19 14.5V4.5', ' data-k="qbArm" style="transform-origin:19px 14.5px"')) +
      fig('wr', 'left:23px;transform:scaleX(-1)', STAND + PADS + HELMET + arm('M12 15L5 11M17 15.5L6.5 13.5', ' data-k="wrArm" style="transform-origin:15px 15px"')) +
      // the throw back
      fig('fbThrow', 'transform:scaleX(-1)', STAND + PADS + HELMET + arm('M11.5 15L4.5 19.5') + arm('M19 14.5V4.5', ' data-k="fbThArm" style="transform-origin:19px 14.5px"')) +
      fig('fbCatch', '', STAND + PADS + HELMET + arm('M12 15L5 11M17 15.5L6.5 13.5', ' data-k="fbCaArm" style="transform-origin:15px 15px"')),
    hoop: '<svg data-k="passer" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;transform:scaleX(-1)"><path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/><path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + G + '"/><circle cx="15" cy="6.5" r="5" fill="' + C + '"/>' + arm('M12 15.5L5.5 16.5M18 16L7 18', ' data-k="passArm"') + '</svg>' +
      fig('taker', '', '<path d="M15 25L11 38M15 25L20 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/><path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + G + '"/><circle cx="15" cy="6.5" r="5" fill="' + C + '"/>' + arm('M11.5 15L4.5 15M18 15.5L7 18', ' data-k="takeArm" style="transform-origin:15px 15px"')),
    roll: CATCH + fig('pitcher', '', SHADOW + leg('pitLegA') + leg('pitLegB') + JERSEY + CAP + arm('M11.5 15L5 18.5') + '<circle cx="4.2" cy="18.8" r="3.2" fill="#9A552F"/>' + arm('M19 14.5V4.5', ' data-k="pitArm" style="transform-origin:19px 14.5px"')) +
      fig('catcher2', 'left:23px;transform:scaleX(-1)', STAND + JERSEY + CAP + arm('M18.5 15L21 21') + arm('M11.5 15L4.5 13.8') + '<circle data-k="glove2" cx="3.4" cy="13.5" r="4.4" fill="#9A552F" stroke="#5B2E18" style="transform-origin:3.4px 13.5px"/>') +
      // the throw back
      fig('thrower', 'transform:scaleX(-1)', STAND + JERSEY + CAP + arm('M11.5 15L5 18.5') + '<circle cx="4.2" cy="18.8" r="3.2" fill="#9A552F"/>' + arm('M19 14.5V4.5', ' data-k="thArm" style="transform-origin:19px 14.5px"')) +
      fig('catcher', '', STAND + JERSEY + CAP + arm('M18.5 15L21 21') + arm('M11.5 15L4.5 13.8') + '<circle data-k="glove" cx="3.4" cy="13.5" r="4.4" fill="#9A552F" stroke="#5B2E18" style="transform-origin:3.4px 13.5px"/>'),
    puck: goal('net', 31, '#E5484D') +
      '<i data-k="lamp" style="left:41px;top:24px;width:13px;height:8px;border-radius:7px 7px 1px 1px;background:#6B2A35"></i>' +
      '<i data-k="lit" style="left:41px;top:24px;width:13px;height:8px;border-radius:7px 7px 1px 1px;background:#FF4D55;box-shadow:0 0 14px 6px rgba(255,77,85,.75)"></i>' +
      '<svg data-k="stick" width="30" height="50" viewBox="0 0 30 50" fill="none" style="top:4px;transform-origin:26px 2px;z-index:3"><path d="M26 2L10 43" stroke="#D8B27A" stroke-width="3.2" stroke-linecap="round"/><path d="M10 43L1.5 45.5" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/></svg>' +
      '<svg data-k="stick2" width="30" height="50" viewBox="0 0 30 50" fill="none" style="left:4px;top:4px;transform-origin:4px 2px;z-index:3"><path d="M4 2L20 43" stroke="#D8B27A" stroke-width="3.2" stroke-linecap="round"/><path d="M20 43L28.5 45.5" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/></svg>' +
      '<i data-k="streak" style="top:45px;height:4px;border-radius:2px;background:linear-gradient(90deg,rgba(243,241,255,.9),rgba(243,241,255,0))"></i>' +
      many(4, '<i data-k="fleck" style="top:50px;width:2.5px;height:6px;border-radius:2px;background:' + C + '"></i>'),
    kick: goal('net', 29, C) +
      '<svg data-k="kicker" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:13px;top:24px;z-index:1"><path d="M15 25L12.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/>' + leg('kLeg') + '<path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + G + '"/><circle cx="15" cy="6.5" r="5" fill="' + C + '"/>' + arm('M12 15L7 20M18 15L22.5 19') + '</svg>'
  };

  // ── painting ──
  var S = { raf: 0, m: null };
  function els(m) {
    var o = {};
    [].forEach.call(m.querySelectorAll('[data-k]'), function (e) { var k = e.getAttribute('data-k'); (o[k] = o[k] || []).push(e); });
    o._back = m.querySelector('.hsm-back'); o._em = o._back && o._back.querySelector('.em');
    if (o._em) { o._chrome = o._em.querySelector('.hsm-chrome'); o._ball = o._em.querySelector('.hsm-ball'); o._emoji = o._em.querySelector('b'); }
    return o;
  }
  function paint(E, F) {
    E._back.style.transform = 'translateX(' + px(F.x) + ')';
    E._em.style.transform = 'translateY(' + px(F.y) + ')';
    E._chrome.style.opacity = n3(F.co); E._chrome.style.transform = 'scale(' + n3(F.cs) + ')';
    E._emoji.style.opacity = n3(F.co); E._emoji.style.transform = 'scale(' + n3(F.cs) + ')';
    E._ball.style.opacity = n3(1 - F.co);
    E._ball.style.transform = rot(F.rot) + ' scale(' + n3(F.gs) + ',' + n3(F.gs * (F.sy || 1)) + ')';
    if (E.lace) { E.lace[0].style.transform = 'translateY(' + px(F.ly) + ')'; E.lace[0].style.opacity = n3(F.lo); }
    for (var k in F.p) {
      var list = E[k], v = F.p[k];
      if (!list) continue;
      for (var i = 0; i < list.length; i++) { var st = Array.isArray(v) ? v[i] : v; if (st) for (var prop in st) list[i].style[prop] = st[prop]; }
    }
  }
  function rest(m) { // everything back to how the stylesheet has it: a plain button, no props
    [].forEach.call(m.querySelectorAll('.hsm-sc [data-k]'), function (e) { e.style.opacity = ''; });
    ['.hsm-back', '.hsm-back .em', '.hsm-chrome', '.hsm-ball', '.hsm-back .em b'].forEach(function (q) { var e = m.querySelector(q); if (e) { e.style.transform = ''; e.style.opacity = ''; } });
  }
  function stop() { if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; }
  function run(m, fn, D, T, done) {
    stop();
    var E = els(m), t0 = 0;
    if (!E._back || !E._chrome || !E._ball) return false;
    function frame(now) {
      if (!E._back.isConnected) { S.raf = 0; return; } // the menu was redrawn under us
      if (!t0) t0 = now;
      var u = Math.min(1, (now - t0) / T);
      try { paint(E, fn(u, D)); } catch (e) { console.error('[rail scene]', e); u = 1; }
      if (u < 1) S.raf = requestAnimationFrame(frame); else { S.raf = 0; if (done) done(); }
    }
    try { paint(E, fn(0, D)); } catch (e) { console.error('[rail scene]', e); return false; }
    S.raf = requestAnimationFrame(frame);
    return true;
  }
  function calm() { try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

  window.hsScene = {
    has: function (fx) { return !!FX[fx] && !calm(); },
    hasBack: function (fx) { return !!BACK[fx] && !calm(); },
    dur: function (fx) { return DUR[fx]; },
    // what the Sports button's circle and the menu carry for a scene
    ball: function (fx) { return BALL[fx] ? '<i class="hsm-chrome"></i><i class="hsm-ball">' + BALL[fx] + '</i>' : ''; },
    html: function (fx) { return SCENE[fx] ? '<div class="hsm-sc" aria-hidden="true">' + SCENE[fx] + '</div>' : ''; },
    // the rail tucks: play the scene from where the league sat (D px right of home)
    tuck: function (m, fx, D) {
      m.classList.add('jsfx');
      m.style.setProperty('--t', DUR[fx] + 'ms');
      return run(m, FX[fx], Math.max(0, D), DUR[fx], function () { rest(m); });
    },
    // Sports is tapped: the sport's own way back, when it has one and there's room for it
    back: function (m, fx, D) {
      if (!BACK[fx] || D < 70 || calm() || !m.querySelector('.hsm-chrome') || !m.querySelector('.hsm-sc')) return 0;
      m.classList.add('jsfx'); // basketball's flight in is CSS, so this is where it hands over
      m.style.setProperty('--tb', BACK_DUR[fx] + 'ms');
      return run(m, BACK[fx], D, BACK_DUR[fx], null) ? BACK_DUR[fx] : 0;
    },
    stop: stop,
    rest: function (m) { stop(); if (m) { rest(m); m.classList.remove('jsfx'); m.style.removeProperty('--t'); } }
  };
})();
