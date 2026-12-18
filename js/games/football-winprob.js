// ═══ FOOTBALL — WIN PROBABILITY + BEFORE KICKOFF (v7.124.0) ═══════════
// Three things ESPN's game page had that the football Cheat Sheet didn't:
//   · win probability — a small chip under each team's badge in the live
//     score bar; tap either one for a sheet with the chart, a dot on every
//     scoring play, and what that play did to the number
//   · the line — who is favored and by how much, and the total. No prices,
//     no sportsbook.
//   · who isn't playing — hurt players first, healthy scratches after
// The line and the outs share one "Before kickoff" card: high on the page
// before the game, collapsed to one row at the bottom once it starts.
// Data: m.wp (the home team's %), m.wpHist { v, q, s }, m.line, m.outs —
// all from /api/espn gamecast. When ESPN has no number, _fbwpEst works one
// out from the score, the time left and the line, and the chip shows "~".
// Depends on: _escapeHtml, _ghHexAlpha, _ghLastName, _fbbSecs,
// openPlayerLinkSheet.

// ── our own estimate (the backup) ──────────────────────────────────────
// The home team's margin at the end is roughly normal around
// (margin now + what the line expects from the time left), with a spread
// that shrinks as the clock runs: 13.5 points over a full game.
function _fbwpPhi(z) {
  var t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
function _fbwpEst(m) {
  var a = Number(m.away && m.away.score), h = Number(m.home && m.home.score);
  if (!isFinite(a) || !isFinite(h)) return null;
  var per = Number(m.period) || 1;
  var cs = typeof _fbbSecs === 'function' ? _fbbSecs(m.clock) : null;
  var left = per > 4 ? (cs != null ? cs : 300) : (4 - per) * 900 + (cs != null ? cs : 0);
  var frac = Math.max(1, Math.min(3600, left)) / 3600;
  var exp = 0, L = m.line;
  if (L && L.fav && L.by) exp = String(L.fav) === String(m.home.abbr) ? L.by : (String(L.fav) === String(m.away.abbr) ? -L.by : 0);
  var mu = (h - a) + exp * frac;
  var p = _fbwpPhi(mu / (13.5 * Math.sqrt(frac)));
  return Math.round(p * 100);
}
// → { h, a, est } in whole percents (never 0 or 100 while it's live), or null
function _fbwpNow(m) {
  if (!m || m.sport !== 'football' || m.phase !== 'live' || !m.away || !m.home) return null;
  var h = m.wp != null && isFinite(Number(m.wp)) ? Number(m.wp) : null, est = false;
  if (h == null) { h = _fbwpEst(m); est = true; }
  if (h == null || !isFinite(h)) return null;
  var hp = Math.max(1, Math.min(99, Math.round(h)));
  return { h: hp, a: 100 - hp, est: est };
}

// ── the chip under each badge ──────────────────────────────────────────
function _fbwpChipHtml(m, side) {
  var w = _fbwpNow(m);
  if (!w) return '';
  var t = side === 'a' ? m.away : m.home, v = side === 'a' ? w.a : w.h;
  var c = (t.colors && t.colors.accent) || '#A89FE8';
  return '<button type="button" class="fbwp-chip" style="color:' + c + ';border-color:' + _ghHexAlpha(c, .5) + '"' +
    ' onclick="event.stopPropagation();fbwpOpen()" aria-label="' + _escapeHtml(t.short || t.abbr || '') + ' win probability ' + (w.est ? 'about ' : '') + v + ' percent. Open the chart">' +
    (w.est ? '~' : '') + v + '%</button>';
}

// ── the sheet ──────────────────────────────────────────────────────────
window._fbwpSel = null;   // id of the scoring play whose card is showing
window._fbwpTimer = null;
window._fbwpSeen = null;  // the model the sheet was last drawn from

function _fbwpQLabel(q) { return q <= 4 ? ['', '1st', '2nd', '3rd', '4th'][q] : (q === 5 ? 'OT' : (q - 4) + 'OT'); }

function _fbwpChartHtml(m) {
  var hst = m.wpHist;
  if (!hst || !hst.v || hst.v.length < 2) return '<div class="fbwp-none">The play-by-play chart isn’t available for this game.</div>';
  var v = hst.v, q = hst.q || [], n = v.length;
  var ac = (m.away.colors && m.away.colors.accent) || '#A89FE8', hc = (m.home.colors && m.home.colors.accent) || '#A89FE8';
  var X = function (i) { return (i / (n - 1) * 100); };
  var pts = v.map(function (y, i) { return X(i).toFixed(2) + ',' + Number(y).toFixed(1); }).join(' ');
  var area = '0,50 ' + pts + ' 100,50';
  var uid = 'fbwpc' + String(m.gameId || '').replace(/[^a-z0-9]/gi, '');
  // quarter dividers and labels
  var spans = [], start = 0;
  for (var i = 1; i <= n; i++) {
    if (i === n || q[i] !== q[start]) { spans.push({ q: q[start] || 1, from: X(start), to: X(Math.min(i, n - 1)) }); start = i; }
  }
  var ticks = spans.slice(1).map(function (s) { return '<line x1="' + s.from.toFixed(2) + '" y1="0" x2="' + s.from.toFixed(2) + '" y2="100" stroke="rgba(255,255,255,.14)" stroke-width="1" vector-effect="non-scaling-stroke"/>'; }).join('');
  var labels = spans.map(function (s) {
    var w = s.to - s.from;
    return '<span style="left:' + s.from.toFixed(2) + '%;width:' + w.toFixed(2) + '%">' + (w >= 9 ? _fbwpQLabel(s.q) : '') + '</span>';
  }).join('');
  // a dot on each scoring play
  var byId = {};
  (m.highlights || []).forEach(function (p) { if (p && p.id) byId[String(p.id)] = p; });
  var marks = (hst.s || []).filter(function (s) { return byId[String(s.id)] && s.i >= 0 && s.i < n; });
  var sel = window._fbwpSel;
  if (marks.length && !marks.some(function (s) { return String(s.id) === String(sel); })) sel = String(marks[marks.length - 1].id);
  var dots = marks.map(function (s) {
    var p = byId[String(s.id)], on = String(s.id) === String(sel), c = p.side === 'h' ? hc : ac;
    var who = p.side === 'h' ? m.home : m.away;
    return '<button type="button" class="fbwp-dot' + (on ? ' on' : '') + '" style="left:' + X(s.i).toFixed(2) + '%;top:' + Number(v[s.i]).toFixed(1) + '%"' +
      ' data-id="' + _escapeHtml(String(s.id)) + '" onclick="fbwpPick(this.dataset.id)" aria-pressed="' + on + '" aria-label="' + _escapeHtml((who.abbr || '') + ' score, ' + (p.head || '') + ', ' + (p.time || '') + ' ' + (p.tag || '')) + '">' +
      '<i style="border-color:' + (on ? '#fff' : c) + ';background:' + (on ? c : '#1A1640') + '"></i></button>';
  }).join('');
  var card = '';
  var cur = marks.filter(function (s) { return String(s.id) === String(sel); })[0];
  if (cur) {
    var p = byId[String(cur.id)], t = p.side === 'h' ? m.home : m.away, c = p.side === 'h' ? hc : ac;
    var from = Math.round(p.side === 'h' ? cur.from : 100 - cur.from), to = Math.round(p.side === 'h' ? cur.to : 100 - cur.to), d = to - from;
    card = '<div class="fbwp-play" style="border-color:' + _ghHexAlpha(c, .55) + '">' +
      '<div class="r"><span class="fbwp-tag" style="background:' + _ghHexAlpha(c, .18) + ';color:' + c + '">' + _escapeHtml(t.abbr || '') + '</span>' +
      '<span class="when">' + _escapeHtml([p.time, p.tag].filter(Boolean).join(' · ')) + (p.as != null && p.hs != null ? ' · ' + _escapeHtml(m.away.abbr + ' ' + p.as + ', ' + m.home.abbr + ' ' + p.hs) : '') + '</span></div>' +
      '<div class="head">' + _escapeHtml(p.head || p.text || 'Scoring play') + '</div>' +
      '<div class="sw"><b>' + _escapeHtml(t.abbr || '') + ' ' + from + '% → ' + to + '%</b>' +
      (d ? '<em style="color:' + (d > 0 ? '#7FE0A0' : '#FFB3AA') + '">' + (d > 0 ? '+' : '−') + Math.abs(d) + '</em>' : '') + '</div></div>';
  }
  return '<div class="fbwp-chartcard">' +
    '<div class="fbwp-chart">' +
      '<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Win probability through the game so far">' +
        '<defs><clipPath id="' + uid + 'a"><rect x="0" y="0" width="100" height="50"/></clipPath><clipPath id="' + uid + 'h"><rect x="0" y="50" width="100" height="50"/></clipPath></defs>' +
        '<polygon points="' + area + '" fill="' + _ghHexAlpha(ac, .26) + '" clip-path="url(#' + uid + 'a)"/>' +
        '<polygon points="' + area + '" fill="' + _ghHexAlpha(hc, .26) + '" clip-path="url(#' + uid + 'h)"/>' + ticks +
        '<line x1="0" y1="50" x2="100" y2="50" stroke="rgba(255,255,255,.3)" stroke-width="1" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>' +
        '<polyline points="' + pts + '" fill="none" stroke="#EDEAFF" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
      '</svg>' +
      '<span class="fbwp-side top" style="color:' + ac + '">' + _escapeHtml(m.away.abbr || '') + '</span>' +
      '<span class="fbwp-side bot" style="color:' + hc + '">' + _escapeHtml(m.home.abbr || '') + '</span>' + dots +
    '</div><div class="fbwp-q">' + labels + '</div></div>' + card +
    (marks.length ? '<div class="fbwp-hint">Each dot is a scoring play. Tap one.</div>' : '');
}

function _fbwpSheetHtml(m) {
  var w = _fbwpNow(m);
  var ac = (m.away.colors && m.away.colors.accent) || '#A89FE8', hc = (m.home.colors && m.home.colors.accent) || '#A89FE8';
  var top = w
    ? '<div class="fbwp-now"><span class="n' + (w.a < w.h ? ' dim' : '') + '">' + (w.est ? '~' : '') + w.a + '%<small style="color:' + ac + '">' + _escapeHtml(m.away.abbr || '') + '</small></span>' +
      '<span class="n r' + (w.h < w.a ? ' dim' : '') + '"><small style="color:' + hc + '">' + _escapeHtml(m.home.abbr || '') + '</small>' + (w.est ? '~' : '') + w.h + '%</span></div>' +
      '<div class="fbwp-bar" aria-hidden="true"><i style="width:' + w.a + '%;background:' + ac + '"></i><i style="flex:1;background:' + hc + '"></i></div>'
    : '';
  return '<div class="fbwp-grab" aria-hidden="true"></div>' +
    '<div class="fbwp-hd"><span class="t">Win probability</span><button type="button" class="fbwp-x" onclick="fbwpClose()">Close</button></div>' +
    top + _fbwpChartHtml(m) +
    '<div class="fbwp-src">' + (w && w.est ? 'Our estimate, from the score, the clock and the line. ESPN’s number isn’t available right now.' : 'According to ESPN Analytics') + '</div>';
}
function _fbwpModel() { var gp = window._gdPregame; return gp && gp.gx && gp.gx.sport === 'football' ? gp.gx : null; }
function _fbwpDraw() {
  var el = document.getElementById('fbwp-sheet'), m = _fbwpModel();
  if (!el) return;
  if (!m) { fbwpClose(); return; }
  var sh = el.querySelector('.fbwp-sh');
  if (sh) sh.innerHTML = _fbwpSheetHtml(m);
  window._fbwpSeen = m;
}
function fbwpOpen() {
  var m = _fbwpModel();
  if (!m) return;
  fbwpClose();
  var el = document.createElement('div');
  el.id = 'fbwp-sheet';
  el.className = 'fbwp-ov';
  el.onclick = function (e) { if (e.target === el) fbwpClose(); };
  el.innerHTML = '<div class="fbwp-sh" role="dialog" aria-modal="true" aria-label="Win probability"></div>';
  document.body.appendChild(el);
  _fbwpDraw();
  // the game keeps moving while the sheet is up: redraw when a new model lands
  window._fbwpTimer = setInterval(function () {
    var now = _fbwpModel();
    if (!document.getElementById('fbwp-sheet')) { fbwpClose(); return; }
    if (now !== window._fbwpSeen) _fbwpDraw();
  }, 3000);
  document.addEventListener('keydown', _fbwpKey);
}
function _fbwpKey(e) { if (e.key === 'Escape') fbwpClose(); }
function fbwpClose() {
  if (window._fbwpTimer) { clearInterval(window._fbwpTimer); window._fbwpTimer = null; }
  document.removeEventListener('keydown', _fbwpKey);
  var el = document.getElementById('fbwp-sheet');
  if (el && el.parentNode) el.parentNode.removeChild(el);
  window._fbwpSeen = null;
}
function fbwpPick(id) { window._fbwpSel = id; _fbwpDraw(); }

// ── BEFORE KICKOFF: the line + who isn't playing ───────────────────────
window._fbkOpen = window._fbkOpen || {};

function _fbkLineText(m) {
  var L = m.line;
  if (!L) return '';
  var parts = [];
  if (L.fav && L.by) parts.push(L.fav + ' by ' + L.by);
  else if (L.even) parts.push('Pick’em');
  if (L.total != null) parts.push(L.total + ' total');
  return parts.join(' · ');
}
// Before the game everyone on the list shows; once it starts, a player who
// was only questionable or doubtful and wasn't ruled out is playing.
function _fbkList(m, k) {
  var list = (m.outs && m.outs[k]) || [];
  if (m.phase !== 'pre') list = list.filter(function (p) { return /out|inactive|suspen/i.test(p.status || ''); });
  return list;
}
function _fbkMaybe(p) { return /questionable|doubtful/i.test(p.status || '') ? String(p.status).toLowerCase() : ''; }
function _fbkSummary(list) {
  if (!list.length) return 'No one listed';
  var hurt = list.filter(function (p) { return p.hurt; });
  if (!hurt.length) return 'No one hurt · ' + list.length + (list.length === 1 ? ' scratch' : ' scratches');
  var shown = hurt.slice(0, 2).map(function (p) {
    var why = String(p.why || '').split(' · ')[0].toLowerCase(), mb = _fbkMaybe(p);
    return (_ghLastName(p.name) || p.name) + ' (' + [why, mb].filter(Boolean).join(', ') + ')';
  });
  var rest = list.length - shown.length;
  return shown.join(', ') + (rest > 0 ? ' +' + rest : '');
}
function _fbkTeamHtml(m, k) {
  var t = k === 'a' ? m.away : m.home, list = _fbkList(m, k);
  var c = (t.colors && t.colors.accent) || '#A89FE8';
  var key = 'team-' + k, open = !!window._fbkOpen[key];
  var tag = '<span class="fbk-tag" style="background:' + _ghHexAlpha(c, .18) + ';color:' + c + '">' + _escapeHtml(t.abbr || '') + '</span>';
  if (!list.length) return '<div class="fbk-row">' + tag + '<span class="v">No one listed</span></div>';
  var rows = list.map(function (p) {
    var mb = _fbkMaybe(p);
    var right = p.hurt ? p.why : 'Healthy scratch';
    return '<div class="fbk-p" role="button" tabindex="0" data-name="' + _escapeHtml(p.name) + '" data-id="' + _escapeHtml(String(p.id || '')) + '" data-league="' + _escapeHtml(m.league || '') + '"' +
      ' onclick="event.stopPropagation();openPlayerLinkSheet(this.dataset.name,this.dataset.id||null,this.dataset.league)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.click();}">' +
      '<span class="nm"><b>' + _escapeHtml(p.name) + '</b>' + (p.pos ? '<small>' + _escapeHtml(p.pos) + '</small>' : '') + '</span>' +
      '<span class="why' + (p.hurt ? ' hurt' : '') + '">' + _escapeHtml(right) + (mb ? ' · ' + _escapeHtml(mb) : '') + '</span></div>';
  }).join('');
  return '<button type="button" class="fbk-row tap" aria-expanded="' + open + '" aria-controls="fbk-' + key + '" onclick="fbkToggle(\'' + key + '\',this)">' + tag +
    '<span class="v">' + _escapeHtml(_fbkSummary(list)) + '</span>' +
    '<svg data-chev width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#B9B3E6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (open ? ' style="transform:rotate(90deg)"' : '') + '><polyline points="9 5 16 12 9 19"/></svg></button>' +
    '<div id="fbk-' + key + '" class="fbk-list" style="display:' + (open ? 'flex' : 'none') + '">' + rows + '</div>';
}
// where: 'pre' (open, high on the pregame page) or 'live' (one collapsed
// row at the bottom of the Cheat Sheet)
function _fbkHtml(m, where) {
  if (!m || m.sport !== 'football' || !m.away || !m.home) return '';
  var line = _fbkLineText(m);
  if (!line && !m.outs) return '';
  var body = (line ? '<div class="fbk-row"><span class="k">The line</span><span class="v">' + _escapeHtml(line) + '</span></div>' : '') +
    (m.outs ? _fbkTeamHtml(m, 'a') + _fbkTeamHtml(m, 'h') : '');
  if (where === 'pre') {
    return '<div class="fbk gh-up"><div class="fbk-hd"><span class="fbk-ey">Before kickoff</span></div>' + body + '</div>';
  }
  var open = !!window._fbkOpen.card;
  var outs = m.outs ? _fbkList(m, 'a').length + _fbkList(m, 'h').length : 0;
  var L = m.line || {};
  var short = L.fav && L.by ? L.fav + ' −' + L.by : (L.even ? 'Pick’em' : (L.total != null ? L.total + ' total' : ''));
  var sum = [short, m.outs ? outs + ' out' : ''].filter(Boolean).join(' · ');
  return '<div class="fbk fbk-live gh-card">' +
    '<button type="button" class="fbk-hd tap" aria-expanded="' + open + '" aria-controls="fbk-card" onclick="fbkToggle(\'card\',this)">' +
    '<span class="fbk-ey">From before kickoff</span><span class="fbk-sum">' + _escapeHtml(sum) + '</span>' +
    '<svg data-chev width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#B9B3E6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (open ? ' style="transform:rotate(90deg)"' : '') + '><polyline points="9 5 16 12 9 19"/></svg></button>' +
    '<div id="fbk-card" class="fbk-body" style="display:' + (open ? 'block' : 'none') + '">' + body + '</div></div>';
}
// Opened in the DOM (a live tick can't shut what someone is reading); the
// saved copy of the page is rebuilt so the next redraw keeps it open.
function fbkToggle(key, btn) {
  var body = document.getElementById('fbk-' + key);
  if (!body || !btn) return;
  var wasOpen = body.style.display !== 'none';
  body.style.display = wasOpen ? 'none' : (key === 'card' ? 'block' : 'flex');
  btn.setAttribute('aria-expanded', wasOpen ? 'false' : 'true');
  var chev = btn.querySelector('[data-chev]');
  if (chev) chev.style.transform = wasOpen ? '' : 'rotate(90deg)';
  window._fbkOpen[key] = !wasOpen;
  var gp = window._gdPregame;
  if (gp && gp.gx && gp.boxScoreHtml && typeof _gxDetailHtml === 'function') {
    try { gp.boxScoreHtml = _gxDetailHtml(gp.gx) + '<div style="height:14px"></div>'; } catch (e) { console.error('[before kickoff]', e); }
  }
}
