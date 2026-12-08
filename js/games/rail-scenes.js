// ── The league rail's scenes (v7.116.0) ──────────────────────────────────
// When the Games-page rail tucks (js/games/offseason.js), four sports play a
// small scene instead of a plain flight:
//   football  a receiver runs his route, the quarterback drops back and
//             throws, it's caught in stride in the end zone, flashes go off
//             and the quarterback's arms go up
//   baseball  load, swing, crack, the ball climbs into the light tower, the
//             bulbs flare and sparks rain down
//   hockey    a full slap shot: wind-up, ice spray, the puck streaks into the
//             net and the goal light comes on
//   soccer    struck with lift, it dips under the bar and drops down the net
// and every sport has its own way back when you tap Sports: the puck is
// passed back, the soccer ball is kicked back, the baseball is thrown back in
// to a waiting glove, the football is flipped to the official, the basketball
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
  function twinkle(u, t0, pts) {
    return pts.map(function (p, i) { var a = t0 + i * .045, w = bump(u, a, a + .05, a + .17); return { left: px(p[0]), top: px(p[1]), transform: 'scale(' + n3(.4 + .8 * w) + ') ' + rot(45 * w), opacity: n3(w) }; });
  }
  var MIN = 140; // the least room a scene needs between where it starts and the left edge

  // ── the scenes ──
  var FX = {
    pass: function (u, D) {
      var S = Math.max(D, MIN), F = shell(u, .08, .86, .74), k = eio(sg(u, 0, S - D > 60 ? .17 : .08)), H = 29;
      var drop = sg(u, .06, .24), qx = 12 * eoq(drop), qleg = 12 + 22 * Math.sin(drop * 3 * PI) * (1 - drop), sig = eio(sg(u, .74, .82));
      var arm = u < .28 ? lerp(12, 42, k) : u < .36 ? lerp(42, -35, Math.pow(sg(u, .28, .36), 2)) : u < .74 ? lerp(-35, -125, eo(sg(u, .36, .46))) : lerp(-125, -6, sig);
      function hx(a, q) { return S + q + 4 + 10 * Math.sin(a / R2D); } function hy(a) { return 1.5 - 10 * Math.cos(a / R2D); }
      var x0 = hx(-35, 12), y0 = hy(-35), f = hang(sg(u, .36, .7));
      var run = sg(u, .06, .78), W = Math.max(0, S - 34), went = W * (1 - Math.pow(1 - run, 1.35)), wx = W - went, wleg = run < 1 ? 34 * Math.sin(went / 6.5) : 10;
      var cx = 7 + W * Math.pow(1 - sg(.7, .06, .78), 1.35);
      if (u < .36) { F.x = lerp(D, hx(arm, qx), k); F.y = lerp(0, hy(arm), k); F.rot = lerp(-30, 24, k); }
      else if (u < .7) { F.x = lerp(x0, cx, f); F.y = lerp(y0, -6, f) - 4 * H * f * (1 - f); var vy = (-6 - y0) - 4 * H * (1 - 2 * f), vx = Math.min(-60, cx - x0); F.rot = Math.atan(vy / vx) * R2D; var ph = f * 5 * 2 * PI; F.ly = Math.sin(ph) * 3.4; F.lo = cl(Math.cos(ph) * 1.5 + .7); }
      else { var t = eio(sg(u, .7, .8)), r = eio(sg(u, .86, 1)); F.x = lerp(lerp(7, 2, t) + wx, 0, r); F.y = lerp(lerp(-6, 5, t), 0, r); F.rot = lerp(-34, -30, t) * (1 - r) + 0 * r; }
      var hop = bump(u, .8, .85, .92), up = sg(u, .6, .68), ezo = n3(fade(u, .03, .1, .9, 1));
      F.p = {
        ez: { opacity: ezo, background: 'rgba(242,200,105,' + n3(.14 + .5 * bump(u, .68, .74, .96)) + ')' }, ezs: { opacity: ezo }, ezp: { opacity: ezo },
        qb: { left: px(42 + S - 15 + qx), opacity: n3(fade(u, 0, .06, .88, .98)) }, qbArm: { transform: rot(arm) }, qbLegA: { transform: rot(qleg) }, qbLegB: { transform: rot(-qleg) }, qbUp: { opacity: n3(sig) }, qbDown: { opacity: n3(1 - sig) },
        wr: { left: px(27 + wx), opacity: n3(fade(u, .02, .08, .88, .98)), transform: 'translateY(' + px(-3.5 * hop) + ')' }, wrLegA: { transform: rot(wleg) }, wrLegB: { transform: rot(-wleg) }, wrRun: { transform: rot(run < 1 ? -wleg * .7 : 0), opacity: n3(1 - up) }, wrCatch: { transform: rot(62 * eio(sg(u, .7, .8))), opacity: n3(up) },
        tw: twinkle(u, .7, [[14, -4], [60, -6], [36, -8], [72, 4], [4, 8], [50, 2]])
      };
      return F;
    },
    roll: function (u, D) {
      var S = Math.max(D, MIN), F = shell(u, .1, .8, .66), UC = .278, f = hang(sg(u, UC, .64)), pre = eio(sg(u, 0, S - D > 60 ? .22 : .1));
      function path(g) { var e = 1 - Math.pow(1 - g, 1.5); return [lerp(S, 0, e), lerp(2, -30, g) - 4 * 10 * g * (1 - g)]; }
      var at = u < UC ? [lerp(D, S, pre), 2 * pre] : path(f);
      F.x = at[0]; F.y = u < .64 ? at[1] : u < .7 ? -30 + 3 * sg(u, .64, .7) : lerp(-27, 0, eio(sg(u, .7, .88))); F.rot = u < .8 ? 720 * f : 0;
      if (u >= .7) { var r = sg(u, .72, .92); F.co = eo(r); F.cs = lerp(.55, 1, backOut(r)); F.gs = lerp(.66, 1, eio(r)); }
      F.gs *= 1 - .2 * bump(u, UC - .01, UC + .01, UC + .06);
      var sw = u < .08 ? 35 : u < .2 ? lerp(35, 55, eio(sg(u, .08, .2))) : lerp(55, -125, Math.pow(sg(u, .2, .3), 2)), ghosts = [], bulbs = [], sparks = [];
      for (var i = 1; i <= 5; i++) { var g = f - i * .045, q = path(Math.max(0, g)); ghosts.push({ left: px(42 + q[0] - 6), top: px(37 + q[1] - 6), transform: 'scale(' + n3(.62 - i * .07) + ')', opacity: n3(u > UC && g > 0 && f < 1 ? .5 - i * .08 : 0) }); }
      var flare = bump(u, .63, .67, .92), t = sg(u, .64, .94), bank = n3(fade(u, .03, .12, .86, .98));
      for (var b = 0; b < 8; b++) bulbs.push({ opacity: bank, background: flare > .08 ? '#FFFFFF' : '#FFF1C2', boxShadow: '0 0 ' + px(3 + 13 * flare) + ' ' + px(1 + 4 * flare) + ' rgba(255,236,170,' + n3(.35 + .6 * flare) + ')' });
      [[-26, -8], [-15, -20], [-5, -26], [7, -24], [18, -16], [28, -4], [-9, -6], [12, -8]].forEach(function (v) { sparks.push({ left: px(42 + v[0] * t * 1.1), top: px(7 + v[1] * .5 * t + 62 * t * t), opacity: n3(u > .64 ? 1 - sg(t, .45, 1) : 0) }); });
      F.p = { ghost: ghosts, bulb: bulbs, spark: sparks, pole: { opacity: bank }, bank: { opacity: bank },
        bat: { left: px(42 + S + 19), transform: rot(sw), opacity: n3(fade(u, .02, .1, .36, .48)) },
        hit: { left: px(42 + S - 22), transform: 'scale(' + n3(lerp(.4, 1.1, eo(sg(u, UC, UC + .12)))) + ')', opacity: n3(bump(u, UC, UC + .03, UC + .14)) } };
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
    pass: function (b, D) { // he flips it to the official: the play is over
      var l = eio(sg(b, 0, .14)), f = sg(b, .24, .72), r = sg(b, .84, 1), tx = D - 7, F = { ly: 0, lo: 1, sy: 1 }, sw = b < .14 ? lerp(0, 28, l) : lerp(28, -70, eo(sg(b, .16, .3)));
      if (b < .24) { F.x = lerp(0, 9, l); F.y = lerp(0, 9, l) - 5 * sg(b, .16, .24); F.rot = lerp(-30, 0, l); }
      else if (b < .84) { F.x = lerp(9, tx, f); F.y = lerp(4, 2, f) - 4 * 17 * f * (1 - f); F.rot = 360 * f; }
      else { F.x = lerp(tx, D, eio(r)); F.y = lerp(2, 0, eio(r)); F.rot = 0; }
      F.co = b < .84 ? 1 - sg(b, 0, .12) : eo(r); F.cs = b < .84 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .84 ? lerp(1, .7, l) : lerp(.7, 1, eio(r));
      F.p = { tosser: { opacity: n3(fade(b, 0, .1, .44, .58)) }, tossArm: { transform: rot(sw) }, ref: { left: px(42 + D - 11), opacity: n3(fade(b, .14, .28, .86, .97)) }, refArm: { transform: rot(-14 * bump(b, .7, .75, .86)) } };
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
      if (b < .26) { F.x = lerp(0, hx(arm), l); F.y = lerp(0, hy(arm), l); }
      else if (b < .84) { var e = 1 - Math.pow(1 - f, 1.25); F.x = lerp(x0, tx, e); F.y = lerp(y0, .5, f) - 4 * 6 * f * (1 - f); }
      else { F.x = lerp(tx, D, eio(r)); F.y = lerp(.5, 0, eio(r)); }
      F.rot = b < .84 ? -900 * f : 0;
      F.co = b < .84 ? 1 - sg(b, 0, .12) : eo(r); F.cs = b < .84 ? 1 : lerp(.55, 1, backOut(r)); F.gs = b < .84 ? lerp(1, .6, l) : lerp(.6, 1, eio(r));
      F.p = { thrower: { opacity: n3(fade(b, 0, .1, .44, .58)) }, thArm: { transform: rot(arm) }, catcher: { left: px(42 + D - 11), opacity: n3(fade(b, .14, .28, .86, .97)) }, glove: { transform: 'scale(' + n3(1 + .35 * bump(b, .69, .73, .84)) + ')' } };
      return F;
    }
  };
  var DUR = { pass: 1200, roll: 1080, puck: 950, kick: 1030 }, BACK_DUR = { puck: 640, kick: 640, roll: 760, pass: 720, hoop: 700 };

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
  function fig(key, style, parts) { return '<svg data-k="' + key + '" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;' + style + '">' + parts + '</svg>'; }
  function leg(key) { return '<path data-k="' + key + '" d="M15 25V38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round" style="transform-origin:15px 25px"/>'; }
  var PADS = '<path d="M9 13.5q0-2 2.5-2h7q2.5 0 2.5 2l-1.2 5v7h-9.6v-7z" fill="' + C + '"/><path d="M10.4 23h9.2" stroke="' + G + '" stroke-width="2"/>';
  var HELMET = '<circle cx="15" cy="6.5" r="5.3" fill="' + G + '"/><path d="M12 1.9q3-1 6 .2" stroke="#1A1640"/><path d="M10.2 7.3h-2.5v2.6" stroke="' + C + '" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
  var JERSEY = '<path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2l-.8 5v7h-9.4v-7z" fill="' + C + '"/><path d="M10.6 23h8.8" stroke="#1A1640" stroke-width="1.6"/>';
  var CAP = '<circle cx="15" cy="7" r="4.8" fill="' + C + '"/><path d="M10.2 6.2a4.8 4.8 0 0 1 9.6 0z" fill="' + G + '"/><path d="M10.6 6.2h-3.4" stroke="' + G + '" stroke-width="2" stroke-linecap="round"/>';
  function arm(d, more) { return '<path d="' + d + '" stroke="' + C + '" stroke-width="3" stroke-linecap="round"' + (more || '') + '/>'; }
  function many(n, html) { var s = ''; for (var i = 0; i < n; i++) s += html; return s; }
  function goal(key, top, col) { return '<svg data-k="' + key + '" width="32" height="30" viewBox="0 0 32 30" fill="none" style="left:26px;top:' + top + 'px;transform-origin:100% 50%"><path d="M27 4V27H5c0-9 6-21 22-23z" fill="rgba(255,255,255,.10)"/><path d="M10 27C11 19 16 10 22 6M16 27c1-7 4-14 8-19M21 27V9M8 21h19M12 14h15" stroke="' + C + '" stroke-opacity=".7"/><path d="M27 4V27H5c0-9 6-21 22-23z" stroke="' + col + '" stroke-width="2.4" stroke-linejoin="round"/></svg>'; }
  var bulbsHtml = (function () { var s = ''; for (var r = 0; r < 2; r++) for (var c = 0; c < 4; c++) s += '<i data-k="bulb" style="left:' + (20 + c * 12) + 'px;top:' + (-3 + r * 11) + 'px;width:8px;height:8px;border-radius:50%"></i>'; return s; })();
  var SCENE = {
    pass: '<i data-k="ez" style="left:12px;top:6px;width:64px;height:62px;box-sizing:border-box;border-radius:14px;border-right:2.5px solid ' + C + '"></i>' +
      '<i data-k="ezs" style="left:12px;top:6px;width:62px;height:62px;border-radius:14px 0 0 14px;background:repeating-linear-gradient(115deg,rgba(243,241,255,.16) 0 3px,rgba(243,241,255,0) 3px 11px)"></i>' +
      '<i data-k="ezp" style="left:73px;top:61px;width:6px;height:8px;border-radius:2px;background:#FF7A2F"></i>' +
      fig('wr', '', leg('wrLegA') + leg('wrLegB') + PADS + HELMET + arm('M15 15L9 20M15 15L20.5 19', ' data-k="wrRun" style="transform-origin:15px 15px"') + arm('M13 15L20 6M18 15L24 8', ' data-k="wrCatch" style="transform-origin:15px 15px"')) +
      fig('qb', '', leg('qbLegA') + leg('qbLegB') + PADS + HELMET + arm('M11.5 15L4.5 19.5', ' data-k="qbDown"') + arm('M11.5 15V4.5', ' data-k="qbUp"') + arm('M19 14.5V4.5', ' data-k="qbArm" style="transform-origin:19px 14.5px"')) +
      many(6, '<svg data-k="tw" width="12" height="12" viewBox="0 0 10 10" style="z-index:4"><path d="M5 0L6.1 3.9L10 5L6.1 6.1L5 10L3.9 6.1L0 5L3.9 3.9Z" fill="#fff"/></svg>') +
      // the flip back to the official
      '<svg data-k="tosser" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;transform:scaleX(-1)"><path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/>' + PADS + HELMET + arm('M18.5 15L20.5 21') + arm('M11.5 15V25', ' data-k="tossArm" style="transform-origin:11.5px 15px"') + '</svg>' +
      fig('ref', '', '<path d="M15 25L11 38M15 25L20 38" stroke="#0B0718" stroke-width="3.6" stroke-linecap="round"/><path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + C + '"/><path d="M12 11.6V25.4M15 11.5V25.5M18 11.6V25.4" stroke="#0B0718" stroke-width="1.5"/><circle cx="15" cy="7" r="4.8" fill="' + C + '"/><path d="M10.2 6.2a4.8 4.8 0 0 1 9.6 0z" fill="#0B0718"/><path d="M10.6 6.2h-3.2" stroke="#0B0718" stroke-width="2" stroke-linecap="round"/>' + arm('M11.5 15L4.5 15.5M18 15.5L7 18.5', ' data-k="refArm" style="transform-origin:15px 15px"')),
    hoop: '<svg data-k="passer" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;transform:scaleX(-1)"><path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/><path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + G + '"/><circle cx="15" cy="6.5" r="5" fill="' + C + '"/>' + arm('M12 15.5L5.5 16.5M18 16L7 18', ' data-k="passArm"') + '</svg>' +
      fig('taker', '', '<path d="M15 25L11 38M15 25L20 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/><path d="M9.5 13.5q0-2 2.5-2h6q2.5 0 2.5 2v12h-11z" fill="' + G + '"/><circle cx="15" cy="6.5" r="5" fill="' + C + '"/>' + arm('M11.5 15L4.5 15M18 15.5L7 18', ' data-k="takeArm" style="transform-origin:15px 15px"')),
    roll: many(5, '<i data-k="ghost" style="width:12px;height:12px;border-radius:50%;background:#F6F2E8"></i>') +
      '<svg data-k="bat" width="10" height="36" viewBox="0 0 10 36" style="top:21px;transform-origin:50% 100%;z-index:3"><path d="M5 1C7.8 1 8.7 3 8.5 7L6.5 30.5C6.5 31.5 7.4 32 7.4 33.3C7.4 35.6 2.6 35.6 2.6 33.3C2.6 32 3.5 31.5 3.5 30.5L1.5 7C1.3 3 2.2 1 5 1Z" fill="#E9D2A6" stroke="#A88454" stroke-width=".9"/><path d="M3.3 26.5h3.4M3.4 28.5h3.2" stroke="#A88454" stroke-width=".8"/></svg>' +
      '<svg data-k="hit" width="44" height="44" viewBox="0 0 44 44" fill="none" style="top:17px"><path d="M22 3V11M22 33V41M3 22H11M33 22H41M8.5 8.5L14 14M30 30L35.5 35.5M35.5 8.5L30 14M14 30L8.5 35.5" stroke="' + C + '" stroke-width="2.4" stroke-linecap="round"/></svg>' +
      '<i data-k="pole" style="left:40px;top:18px;width:4px;height:26px;background:#4A4380"></i>' +
      '<i data-k="bank" style="left:14px;top:-7px;width:56px;height:28px;box-sizing:border-box;border-radius:6px;background:#1B1542;border:1.5px solid #6E66B8"></i>' + bulbsHtml +
      many(4, '<i data-k="spark" style="width:3px;height:3px;border-radius:50%;background:#fff;z-index:4"></i><i data-k="spark" style="width:3px;height:3px;border-radius:50%;background:' + G + ';z-index:4"></i>') +
      // the throw back
      '<svg data-k="thrower" width="30" height="40" viewBox="0 0 30 40" fill="none" style="left:27px;top:24px;z-index:1;transform:scaleX(-1)"><path d="M15 25L10.5 38M15 25L20.5 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/>' + JERSEY + CAP + arm('M11.5 15L5 18.5') + '<circle cx="4.2" cy="18.8" r="3.2" fill="#9A552F"/>' + arm('M19 14.5V4.5', ' data-k="thArm" style="transform-origin:19px 14.5px"') + '</svg>' +
      fig('catcher', '', '<path d="M15 25L11 38M15 25L20 38" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round"/>' + JERSEY + CAP + arm('M18.5 15L21 21') + arm('M11.5 15L4.5 13.8') + '<circle data-k="glove" cx="3.4" cy="13.5" r="4.4" fill="#9A552F" stroke="#5B2E18" style="transform-origin:3.4px 13.5px"/>'),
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
