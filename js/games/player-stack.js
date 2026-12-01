// ══ THE PLAYER STACK (v7.109.0) ═══════════════════════════════════════════
// Players as a pile of team-color cards, the way Home and Games stack games.
// Swipe the top card up for the next player, down to bring the last one back,
// tap it for his full card. One number (p) drives the whole pile: as the top
// card lifts, the cards behind rise and brighten with it and the glow behind
// the pile turns the next player's colors, so nothing pops when you let go.
//
// Each card: team chip, position and age, a status tag; name, height,
// bats/throws and debut; six numbers from the season just played; three
// Statcast percentiles; his career line; then whatever buttons the page
// gives it (Pick, vs). Under the pile, every player as a row — the one on
// top is lit; tap a row to jump to him.
//
// Used by the offseason page (js/games/offseason.js: the Board, the Hot
// Stove, a team's roster under the team lens) and the MLB team page
// (js/teams/team-page.js).
//   pkHtml(key, items, opt)  → the markup; state is kept per key, so a redraw
//                              keeps your place
//   pkMount(root)            → wire up every stack inside root after it is in the page
//   pkGo(key, i), pkMore(key), pkNext(key), pkPrev(key)
// An item: { id, name, pos, age, chip, chipBg, chipFg, tint, tag, tagKind
// ('gold' | 'green' | 'lav' | ''), big, note, noteGold, foot, btns (html),
// line, short, shortKind, rowChip, rowBg, rowFg, basic ([[label, value]…]) }.
// opt: { rows, limit, open(item), onShow(item), label, under (html between the pile and the list) }.
// The numbers on a card come from /api/mlb?mode=cards (a few players per
// call, kept for the session); until they land the card shows what the page
// already knew.

window._pk = window._pk || { s: {}, cards: {}, pend: {}, opt: {} };

function _pkE(s) { return typeof _escapeHtml === 'function' ? _escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function _pkHex(hex) {
  var h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return /^[0-9a-f]{6}$/i.test(h) ? [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] : null;
}
// The color a card is lit in: the team's own, pulled toward the middle so a
// black or navy club still shows against the glass and a yellow one doesn't glare.
function pkTint(bg, accent) {
  var c = _pkHex(bg) || [61, 53, 128];
  var lum = function (x) { return (0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]) / 255; };
  var a = _pkHex(accent);
  if (lum(c) < 0.07 && a && lum(a) > 0.12 && lum(a) < 0.75) c = a.map(function (v, i) { return Math.round(v * 0.72 + c[i] * 0.28); });
  var l = lum(c);
  if (l < 0.1) c = c.map(function (v) { return Math.round(v + (255 - v) * 0.2); });
  else if (l > 0.5) c = c.map(function (v) { return Math.round(v * (0.5 / l) * 0.9); });
  return 'rgb(' + c.join(',') + ')';
}
function _pkBg(tint) { return 'linear-gradient(165deg,' + tint + ' 0%,#1B1742 58%,#171338 100%)'; }
function _pkReduce() { try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

// ── the numbers ──
function _pkNeed(key) {
  var P = window._pk, S = P.s[key];
  if (!S || !S.items.length) return;
  var n = S.items.length, ids = [];
  for (var k = -1; k <= 6 && ids.length < 12; k++) {
    var it = S.items[(((S.i + k) % n) + n) % n];
    if (it && it.id && !P.cards[it.id] && !P.pend[it.id] && ids.indexOf(it.id) < 0) ids.push(it.id);
  }
  if (!ids.length) return;
  ids.forEach(function (id) { P.pend[id] = Date.now(); });
  fetch('/api/mlb?mode=cards&ids=' + ids.join(',')).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var got = (d && d.cards) || {};
    ids.forEach(function (id) {
      if (got[id]) { P.cards[id] = got[id]; delete P.pend[id]; }
      else setTimeout(function () { delete P.pend[id]; }, 60000); // not there right now: ask again in a minute, not on every swipe
    });
    Object.keys(P.s).forEach(function (k2) {
      var T = P.s[k2];
      if (!T || !T.stage || !T.stage.isConnected) return;
      if (T.drag || T.busy || T.p) T.dirty = true; else { _pkPaint(k2); _pkRows(k2); }
    });
  }).catch(function () { ids.forEach(function (id) { setTimeout(function () { delete P.pend[id]; }, 60000); }); });
}

// ── one card ──
// v7.110.0: a shorter card (288 high), so the whole pile fits on screen under
// the page's header and you can swipe without scrolling first: the six season
// numbers run in one strip, the three percentiles in one row.
function _pkCardHtml(it) {
  var c = window._pk.cards[it.id] || null;
  var age = it.age || (c && c.age) || null, pos = it.pos || (c && c.pos) || '';
  var bio = c ? [c.ht, c.bt, c.debut ? 'Debut ' + c.debut : ''].filter(Boolean).join(' · ') : '';
  var st = (c && c.st) || null, yr = (c && c.season) || '';
  var cell = function (x) { return '<div><small>' + _pkE(x[0]) + '</small><b>' + _pkE(x[1]) + '</b></div>'; };
  var cells, wait = false;
  if (st) cells = st.map(cell).join('');
  else if (c) cells = '<p>No MLB line ' + _pkE(yr ? 'in ' + yr : 'last season') + '</p>';
  else {
    var basic = (it.basic || []).slice(0, 6);
    cells = basic.map(cell).join('');
    wait = !basic.length;
    for (var i = basic.length; i < 6; i++) cells += '<div><small>&nbsp;</small><b>&nbsp;</b></div>';
  }
  var pct;
  if (!c) pct = '<div class="pk-pc wait"></div><div class="pk-pc wait"></div><div class="pk-pc wait"></div>';
  else if (c.pct && c.pct.length) pct = c.pct.map(function (x) {
    var v = Math.max(0, Math.min(100, +x[1] || 0)), col = v >= 67 ? '#FF7A6B' : v >= 34 ? '#C9C4EE' : '#7FA8F5';
    return '<div class="pk-pc"><span><em>' + _pkE(x[0]) + '</em><b>' + v + '</b></span><i><u style="width:' + v + '%;background:' + col + '"></u></i></div>';
  }).join('');
  else pct = '<div class="pk-none">No Statcast percentiles for ' + _pkE(yr || 'last season') + '</div>';
  return '<div class="pk-r1"><span class="pk-l">' + (it.chip ? '<span class="pk-chip" style="background:' + it.chipBg + ';color:' + it.chipFg + '">' + _pkE(it.chip) + '</span>' : '') +
    '<span class="pk-eb">' + _pkE([pos, age ? 'AGE ' + age : ''].filter(Boolean).join(' · ')) + '</span></span>' +
    (it.tag ? '<span class="pk-tag ' + (it.tagKind || '') + '">' + _pkE(it.tag) + '</span>' : '') + '</div>' +
    '<div class="pk-r2">' + (it.big != null && it.big !== '' ? '<span class="pk-big">' + _pkE(it.big) + '</span>' : '') +
    '<div class="pk-who"><b>' + _pkE(it.name) + '</b><span>' + (bio ? _pkE(bio) : '&nbsp;') + '</span></div></div>' +
    '<div class="pk-note' + (it.noteGold ? ' gold' : '') + '">' + (it.note ? _pkE(it.note) : '&nbsp;') + '</div>' +
    '<div class="pk-grid' + (wait ? ' wait' : '') + '">' + (yr || !c ? '<small class="pk-yr">' + _pkE(yr || 'Last season') + '</small>' : '') + cells + '</div>' +
    '<div class="pk-pct">' + pct + '</div>' +
    '<div class="pk-car"><small>CAREER</small><b>' + (c ? _pkE(c.car || 'No MLB games yet') : '&nbsp;') + '</b></div>' +
    '<div class="pk-ft"><span>' + _pkE(it.foot || 'Tap for his full card') + '</span><span class="pk-bt">' + (it.btns || '') + '</span></div>' +
    '<div class="pk-dim" aria-hidden="true"></div>';
}
function _pkRowLine(it) {
  if (it.line) return it.line;
  var c = window._pk.cards[it.id];
  if (c && c.st) return c.kind === 'pit' ? c.st[0][1] + ' ERA' : c.st[3][1] + ' OPS';
  return '';
}
function _pkRowsHtml(key) {
  var S = window._pk.s[key], O = window._pk.opt[key] || {};
  var lim = S.more ? S.items.length : Math.min(S.items.length, O.limit || 12);
  // the player on top is always in the list, even past the fold
  var idx = [];
  for (var k = 0; k < lim; k++) idx.push(k);
  if (S.shown >= lim) idx.push(S.shown);
  var h = idx.map(function (k) {
    var it = S.items[k], on = k === S.shown;
    return '<button type="button" class="pk-row' + (on ? ' on' : '') + '" aria-pressed="' + on + '" onclick="pkGo(' + _pkE(JSON.stringify(key)) + ',' + k + ')">' +
      '<span class="pk-rc" style="background:' + (it.rowBg || it.chipBg) + ';color:' + (it.rowFg || it.chipFg) + '">' + _pkE(it.rowChip || it.chip || '') + '</span>' +
      '<span class="pk-rn">' + _pkE(it.name) + '</span><span class="pk-rl">' + _pkE(_pkRowLine(it)) + '</span>' +
      (it.short ? '<span class="pk-rs ' + (it.shortKind || '') + '">' + _pkE(it.short) + '</span>' : '') + '</button>';
  }).join('');
  if (S.items.length > lim) h += '<button type="button" class="hb-ghost wide" onclick="pkMore(' + _pkE(JSON.stringify(key)) + ')">Show ' + (S.items.length - lim) + ' more</button>';
  return h;
}
function _pkRows(key) {
  var S = window._pk.s[key];
  if (S && S.rowsEl && S.rowsEl.isConnected) S.rowsEl.innerHTML = _pkRowsHtml(key);
}

// ── the markup ──
function pkHtml(key, items, opt) {
  var P = window._pk, S = P.s[key] || (P.s[key] = { i: 0, p: 0 });
  items = (items || []).filter(function (x) { return x && x.id && x.name; });
  // keep your place across redraws: stay on the same player if he's still in the list
  var cur = S.items && S.items[S.i] ? S.items[S.i].id : null, at = -1;
  if (cur != null) for (var k = 0; k < items.length; k++) if (items[k].id === cur) { at = k; break; }
  S.items = items; S.i = at >= 0 ? at : 0; S.shown = S.i; S.p = 0; S.drag = null; S.busy = false; S.dirty = false;
  P.opt[key] = opt || {};
  if (!items.length) return '';
  var k2 = _pkE(JSON.stringify(key)), n = items.length;
  var cards = '';
  for (var j = 0; j < 5; j++) cards += '<div class="pk-card"></div>';
  return '<div class="pk" data-pk="' + _pkE(key) + '">' +
    '<div class="pk-stage' + (n < 2 ? ' one' : '') + '" tabindex="0" role="group" aria-roledescription="stack of player cards" aria-label="' + _pkE(((opt && opt.label) || 'Players') + ', ' + n + (n === 1 ? ' player' : ' players') + '. Arrow keys move through them, Enter opens the card.') + '">' +
    '<div class="pk-glow a" aria-hidden="true"></div><div class="pk-glow b" aria-hidden="true"></div>' + cards + '</div>' +
    (n > 1 ? '<div class="pk-bar"><span class="pk-hint">Swipe up for next · <b class="pk-ct"></b></span><span class="pk-nav">' +
      '<button type="button" aria-label="Previous player" onclick="pkPrev(' + k2 + ')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>' +
      '<button type="button" aria-label="Next player" onclick="pkNext(' + k2 + ')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button></span></div>' : '') +
    ((opt && opt.under) || '') +
    (opt && opt.rows ? '<div class="pk-rows">' + _pkRowsHtml(key) + '</div>' : '') + '</div>';
}

// ── drawing ──
function _pkAt(S, k) { var n = S.items.length; return S.items[(((S.i + k) % n) + n) % n]; }
// slots, back to front: three down the pile, the top card, the one that comes back from above
var PK_OFF = [3, 2, 1, 0, -1];
var PK_FLY = 410; // how far the top card travels on its way out (card height + clearance)
function _pkPaint(key) {
  var S = window._pk.s[key], O = window._pk.opt[key] || {};
  if (!S || !S.stage || !S.items.length) return;
  var n = S.items.length;
  S.slots.forEach(function (el, j) {
    var k = PK_OFF[j], show = k === 0 || (k > 0 ? n > k : n > 1);
    el.style.display = show ? '' : 'none';
    if (!show) return;
    var it = _pkAt(S, k);
    el.style.background = _pkBg(it.tint);
    el.innerHTML = _pkCardHtml(it);
    if (k === 0) { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
    else { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); }
  });
  S.glowA.style.background = 'radial-gradient(closest-side,' + _pkAt(S, 0).tint + ',rgba(0,0,0,0))';
  S.glowTo = 0;
  S.dirty = false;
  _pkFrame(key);
  if (typeof O.onShow === 'function') { try { O.onShow(_pkAt(S, 0)); } catch (e) {} }
}
function _pkRest(el, d) {
  var f = Math.min(2, Math.floor(d)), t = d - f, D = [0, 0.32, 0.52, 0.62];
  el.style.transform = 'translate3d(0,' + (12 * d).toFixed(2) + 'px,0) scale(' + (1 - 0.055 * d).toFixed(4) + ')';
  el.style.opacity = d > 2 ? Math.max(0, 3 - d).toFixed(3) : '1';
  var dim = el.lastElementChild; if (dim) dim.style.opacity = (D[f] + (D[f + 1] - D[f]) * t).toFixed(3);
}
function _pkAir(el, t) {
  el.style.transform = 'translate3d(0,' + (-PK_FLY * t).toFixed(2) + 'px,0) rotate(' + (-3.2 * t).toFixed(2) + 'deg) scale(' + (1 - 0.035 * t).toFixed(4) + ')';
  el.style.opacity = (1 - Math.max(0, Math.min(1, (t - 0.5) / 0.45))).toFixed(3);
  var dim = el.lastElementChild; if (dim) dim.style.opacity = '0';
}
function _pkFrame(key) {
  var S = window._pk.s[key];
  if (!S || !S.stage) return;
  var p = S.p, up = Math.max(0, p), q = Math.max(0, -p), a = Math.abs(p), sl = S.slots, n = S.items.length;
  _pkRest(sl[0], 3 - up);
  _pkRest(sl[1], 2 - up + q);
  _pkRest(sl[2], 1 - up + q);
  if (q) _pkRest(sl[3], q); else _pkAir(sl[3], up);
  if (q) _pkAir(sl[4], 1 - q); else { sl[4].style.transform = 'translate3d(0,-' + PK_FLY + 'px,0)'; sl[4].style.opacity = '0'; }
  // the glow turns toward whoever is coming
  var to = p > 0 ? 1 : p < 0 ? -1 : 0;
  if (to && to !== S.glowTo && n > 1) { S.glowB.style.background = 'radial-gradient(closest-side,' + _pkAt(S, to).tint + ',rgba(0,0,0,0))'; S.glowTo = to; }
  S.glowA.style.opacity = (0.6 * (1 - a)).toFixed(3);
  S.glowB.style.opacity = (0.6 * a).toFixed(3);
  var shown = a > 0.5 && n > 1 ? (((S.i + to) % n) + n) % n : S.i;
  if (shown !== S.shownDrawn) {
    S.shownDrawn = shown; S.shown = shown;
    if (S.ct) S.ct.textContent = (shown + 1) + ' of ' + n;
    if (S.rowsEl) {
      var was = S.rowsEl.querySelector('.pk-row.on');
      if (was) { was.classList.remove('on'); was.setAttribute('aria-pressed', 'false'); }
      _pkRows(key);
    }
  }
}
function _pkCommit(key, to) {
  var S = window._pk.s[key];
  if (!S) return;
  var n = S.items.length;
  if (to && n > 1) S.i = (((S.i + to) % n) + n) % n;
  S.p = 0; S.busy = false; S.shownDrawn = -1;
  if (to || S.dirty) _pkPaint(key); else _pkFrame(key);
  if (to) _pkNeed(key);
}
// let go: the pile finishes the move (to = 1 next, -1 back, 0 settle)
function _pkRun(key, to, v) {
  var S = window._pk.s[key];
  if (!S || !S.stage) return;
  if (S.items.length < 2) to = 0;
  cancelAnimationFrame(S.raf);
  if (_pkReduce()) { _pkCommit(key, to); return; }
  var from = S.p, t0 = performance.now(), tok = S.tok;
  var dur = to === 0 ? 300 : Math.max(300, 520 - Math.min(200, Math.abs(v || 0) * 160));
  S.busy = true;
  var step = function (now) {
    var T = window._pk.s[key];
    if (!T || T.tok !== tok) { if (T) _pkCommit(key, to); return; } // the page redrew mid-flight: land where it was headed
    var t = Math.min(1, (now - t0) / dur);
    if (t < 1) { T.p = from + (to - from) * (1 - Math.pow(1 - t, 4)); _pkFrame(key); T.raf = requestAnimationFrame(step); return; }
    _pkCommit(key, to);
  };
  S.raf = requestAnimationFrame(step);
}
function pkNext(key) { var S = window._pk.s[key]; if (S && !S.busy && !S.drag) _pkRun(key, 1, 0); }
function pkPrev(key) { var S = window._pk.s[key]; if (S && !S.busy && !S.drag) _pkRun(key, -1, 0); }
function pkGo(key, i) {
  var S = window._pk.s[key];
  if (!S || !S.stage || S.busy || i === S.i || !S.items[i]) return;
  cancelAnimationFrame(S.raf);
  S.i = i; S.p = 0; S.shownDrawn = -1;
  _pkPaint(key);
  _pkNeed(key);
  if (!_pkReduce()) { S.stage.classList.remove('in'); void S.stage.offsetWidth; S.stage.classList.add('in'); }
  try { var r = S.stage.getBoundingClientRect(); if (r.top < 70 || r.top > window.innerHeight * 0.55) S.stage.scrollIntoView({ behavior: _pkReduce() ? 'auto' : 'smooth', block: 'center' }); } catch (e) {}
}
function pkMore(key) { var S = window._pk.s[key]; if (S) { S.more = true; _pkRows(key); } }

// ── wiring ──
function pkMount(root) {
  var P = window._pk;
  [].forEach.call((root || document).querySelectorAll('.pk[data-pk]'), function (wrap) {
    var key = wrap.getAttribute('data-pk'), S = P.s[key];
    if (!S || !S.items || !S.items.length) return;
    var stage = wrap.querySelector('.pk-stage');
    if (!stage || S.stage === stage) return;
    cancelAnimationFrame(S.raf);
    S.tok = (S.tok || 0) + 1;
    S.stage = stage;
    S.slots = [].slice.call(stage.querySelectorAll('.pk-card'));
    S.glowA = stage.querySelector('.pk-glow.a'); S.glowB = stage.querySelector('.pk-glow.b');
    S.ct = wrap.querySelector('.pk-ct'); S.rowsEl = wrap.querySelector('.pk-rows');
    S.p = 0; S.drag = null; S.busy = false; S.shownDrawn = -1;
    _pkPaint(key);
    _pkNeed(key);
    stage.addEventListener('pointerdown', function (e) {
      if (S.busy || S.drag || !e.target.closest || e.target.closest('button,a') || !e.target.closest('.pk-card')) return; // only a card starts a swipe; the gutters scroll the page
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      S.drag = { id: e.pointerId, y: e.clientY, x: e.clientX, ly: e.clientY, lt: performance.now(), v: 0, moved: false };
    });
    stage.addEventListener('pointermove', function (e) {
      var d = S.drag; if (!d || d.id !== e.pointerId) return;
      var dy = e.clientY - d.y;
      if (!d.moved) {
        if (Math.abs(dy) < 7 && Math.abs(e.clientX - d.x) < 7) return;
        d.moved = true;
        try { stage.setPointerCapture(e.pointerId); } catch (x) {}
      }
      var now = performance.now(), dt = Math.max(1, now - d.lt);
      d.v = 0.7 * d.v + 0.3 * ((e.clientY - d.ly) / dt); d.ly = e.clientY; d.lt = now;
      if (S.items.length < 2) { S.p = Math.max(-0.12, Math.min(0.12, -dy / 900)); } // a single card just gives a little
      else S.p = Math.max(-1, Math.min(1, -dy / 260));
      _pkFrame(key);
    });
    var end = function (e, cancelled) {
      var d = S.drag; if (!d || (e && e.pointerId != null && d.id !== e.pointerId)) return;
      S.drag = null;
      if (!d.moved) {
        var O = P.opt[key] || {};
        if (!cancelled && e && e.type === 'pointerup' && typeof O.open === 'function') O.open(_pkAt(S, 0));
        return;
      }
      var p = S.p, v = d.v || 0;
      _pkRun(key, cancelled ? 0 : (p > 0.2 || (v < -0.45 && p > 0.02) ? 1 : p < -0.2 || (v > 0.45 && p < -0.02) ? -1 : 0), v);
    };
    stage.addEventListener('pointerup', function (e) { end(e, false); });
    stage.addEventListener('pointercancel', function (e) { end(e, true); });
    stage.addEventListener('keydown', function (e) {
      if (e.target !== stage) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); pkNext(key); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); pkPrev(key); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); var O = P.opt[key] || {}; if (typeof O.open === 'function') O.open(_pkAt(S, 0)); }
    });
  });
}
