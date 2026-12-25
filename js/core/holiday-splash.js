// ── HOLIDAY LOAD-INS (v7.126.0) ──
// On Christmas Day and New Year's Day the first open of the day plays a
// holiday animation in place of the IN-badge login splash:
//   Dec 25 — string lights go around the bases, a star lands on second.
//   Jan 1  — a home run flies into the lights and bursts into fireworks.
// Tap anywhere to skip. Any other day (and any later open that day) gets the
// regular splash. To preview on any day, open the app with ?holiday=xmas or
// ?holiday=newyear in the address.
// Must load after js/core/navigation.js (it wraps playLoginSplash).
(function () {
  var DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  var SEEN_KEY = 'innings_holiday_seen';

  function preview() {
    try {
      var m = String(location.search || '').match(/[?&]holiday=(xmas|newyear)\b/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  // Which holiday (if any) is today, on this device's clock
  function holidayToday() {
    var p = preview(), now = new Date(), y = now.getFullYear();
    if (p === 'xmas') return { kind: 'xmas', date: new Date(y, 11, 25), preview: true };
    if (p === 'newyear') return { kind: 'ny', date: new Date(y + (now.getMonth() === 0 && now.getDate() === 1 ? 0 : 1), 0, 1), preview: true };
    if (now.getMonth() === 11 && now.getDate() === 25) return { kind: 'xmas', date: now };
    if (now.getMonth() === 0 && now.getDate() === 1) return { kind: 'ny', date: now };
    return null;
  }

  function seenId(h) { return h.kind + '-' + h.date.getFullYear(); }
  function alreadySeen(h) {
    if (h.preview) return false;
    try { return localStorage.getItem(SEEN_KEY) === seenId(h); } catch (e) { return false; }
  }
  function markSeen(h) {
    if (h.preview) return;
    try { localStorage.setItem(SEEN_KEY, seenId(h)); } catch (e) {}
  }

  // Steady pseudo-random so the snow looks the same every time
  function rnd(i, s) { var x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); }

  function mark(style, delay) {
    return '<div class="hs-mark hs-fi" style="' + style + ';animation-delay:' + delay + 's"><i></i><b>INNINGS</b></div>';
  }

  function xmasHtml(h) {
    var out = '', i, s, j, t;
    for (i = 0; i < 30; i++) {
      var sz = (2 + rnd(i, 3) * 3).toFixed(1);
      out += '<div class="hs-snow" style="left:' + Math.round(rnd(i, 2) * 386) + 'px;width:' + sz + 'px;height:' + sz + 'px;opacity:' +
        (0.35 + rnd(i, 4) * 0.5).toFixed(2) + ';animation-duration:' + (7 + rnd(i, 5) * 7).toFixed(1) + 's;animation-delay:-' + (rnd(i, 6) * 14).toFixed(1) + 's"></div>';
    }
    out += '<div class="hs-date hs-fi" style="top:92px">' + DAYS[h.date.getDay()] + ' · DECEMBER 25</div>';
    out += '<svg class="hs-svg" width="390" height="844" aria-hidden="true">' +
      '<ellipse cx="195" cy="372" rx="170" ry="150" fill="rgba(168,159,232,0.07)"/>' +
      '<polygon class="hs-draw" points="195,480 315,360 195,240 75,360" fill="rgba(168,159,232,0.06)" stroke="rgba(168,159,232,0.5)" stroke-width="1.5"/>' +
      '<circle cx="195" cy="366" r="5" fill="rgba(244,241,255,0.55)"/>' +
      '<rect x="309" y="354" width="12" height="12" fill="#F4F1FF" transform="rotate(45 315 360)"/>' +
      '<rect x="69" y="354" width="12" height="12" fill="#F4F1FF" transform="rotate(45 75 360)"/>' +
      '<polygon points="188,476 202,476 202,483 195,490 188,483" fill="#F4F1FF"/>' +
      '<polygon class="hs-star" points="195,208 198.3,217.5 208.3,217.7 200.3,223.7 203.2,233.3 195,227.6 186.8,233.3 189.7,223.7 181.7,217.7 191.7,217.5" fill="#F5C451"/>' +
      '</svg>';
    // Lights run home → first → second → third → home, like a home run trot
    var v = [[195, 480], [315, 360], [195, 240], [75, 360], [195, 480]];
    var cols = ['#E5484D', '#F5C451', '#3FB984', '#F4F1FF'];
    for (s = 0; s < 4; s++) for (j = 0; j < 6; j++) {
      i = s * 6 + j; t = (j + 0.5) / 6;
      out += '<div class="hs-bulb" style="left:' + Math.round(v[s][0] + (v[s + 1][0] - v[s][0]) * t - 5) + 'px;top:' +
        Math.round(v[s][1] + (v[s + 1][1] - v[s][1]) * t - 5) + 'px;background:' + cols[i % 4] + ';box-shadow:0 0 14px 3px ' + cols[i % 4] +
        ';animation-delay:' + (0.5 + i * 0.07).toFixed(2) + 's,' + (2.4 + rnd(i, 1) * 2).toFixed(2) + 's"></div>';
    }
    out += '<h1 class="hs-hello hs-fi" style="top:548px;font-size:50px;animation-delay:2.7s">Merry Christmas</h1>';
    out += mark('bottom:104px', 3.2);
    return out;
  }

  function nyHtml(h) {
    var out = mark('top:72px', 3.4), i;
    out += '<svg class="hs-svg" width="390" height="844" aria-hidden="true">' +
      '<path d="M-600 640 H0 Q195 588 390 640 H990 V1500 H-600 Z" fill="rgba(11,9,32,0.55)"/>' +
      '<path d="M-600 640 H0 Q195 588 390 640 H990" fill="none" stroke="rgba(168,159,232,0.4)" stroke-width="1.5"/>' +
      '<polygon points="195,726 243,678 195,630 147,678" fill="rgba(168,159,232,0.07)" stroke="rgba(168,159,232,0.5)" stroke-width="1.5"/>' +
      '<rect x="238" y="673" width="10" height="10" fill="#F4F1FF" transform="rotate(45 243 678)"/>' +
      '<rect x="190" y="625" width="10" height="10" fill="#F4F1FF" transform="rotate(45 195 630)"/>' +
      '<rect x="142" y="673" width="10" height="10" fill="#F4F1FF" transform="rotate(45 147 678)"/>' +
      '<polygon points="189,722 201,722 201,728 195,734 189,728" fill="#F4F1FF"/>' +
      '<rect x="38" y="452" width="4" height="200" fill="rgba(168,159,232,0.45)"/>' +
      '<rect x="348" y="452" width="4" height="200" fill="rgba(168,159,232,0.45)"/>' +
      '</svg>';
    [16, 326].forEach(function (x0, t) {
      for (var r = 0; r < 2; r++) for (var c = 0; c < 3; c++) {
        out += '<div class="hs-lamp" style="left:' + (x0 + c * 15) + 'px;top:' + (428 + r * 13) + 'px;animation-delay:' + (0.2 + t * 0.25 + (r * 3 + c) * 0.05).toFixed(2) + 's"></div>';
      }
    });
    out += '<div class="hs-bx"><div class="hs-by"></div></div>';
    // [x, y, color, start, spokes] — the first burst is where the ball ends up
    [[221, 243, '#F5C451', 2.15, 20], [104, 318, '#A89FE8', 2.6, 14], [302, 300, '#F4F1FF', 2.9, 14], [170, 176, '#FF9DB0', 3.3, 14], [286, 190, '#F5C451', 3.7, 12]].forEach(function (b) {
      for (i = 0; i < b[4]; i++) {
        out += '<div class="hs-spoke" style="left:' + b[0] + 'px;top:' + b[1] + 'px;transform:rotate(' + Math.round((360 / b[4]) * i) + 'deg)">' +
          '<i style="background:' + b[2] + ';box-shadow:0 0 8px ' + b[2] + ';animation-delay:' + (b[3] + (i % 3) * 0.04).toFixed(2) + 's"></i></div>';
      }
    });
    out += '<div class="hs-year" style="top:366px">' + h.date.getFullYear() + '</div>';
    out += '<h1 class="hs-hello hs-fi" style="top:488px;font-size:44px;animation-delay:3s">Happy New Year</h1>';
    out += '<div class="hs-date hs-fi" style="top:546px;animation-delay:3.2s">' + DAYS[h.date.getDay()] + ' · JANUARY 1</div>';
    return out;
  }

  function playHolidaySplash(h, cb) {
    var app = document.querySelector('.app');
    if (!app) { if (cb) cb(); return; }
    var old = document.getElementById('holiday-splash');
    if (old && old.parentNode) old.parentNode.removeChild(old);

    var el = document.createElement('div');
    el.id = 'holiday-splash';
    if (h.kind === 'ny') el.className = 'hs-ny';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', h.kind === 'ny' ? 'Happy New Year' : 'Merry Christmas');
    var stage = document.createElement('div');
    stage.className = 'hs-stage';
    stage.innerHTML = h.kind === 'ny' ? nyHtml(h) : xmasHtml(h);
    el.appendChild(stage);
    app.appendChild(el);

    // Fit the whole 390x844 scene inside the screen — nothing gets cut off
    var w = app.clientWidth || 390, ht = app.clientHeight || 844;
    stage.style.transform = 'scale(' + Math.min(w / 390, ht / 844).toFixed(4) + ')';

    var reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var hold = reduce ? 1800 : (h.kind === 'ny' ? 5200 : 4400);

    var done = false, timer = null;
    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      markSeen(h);
      el.classList.remove('show');
      el.style.pointerEvents = 'none';
      try { if (cb) cb(); } catch (e) { console.error('Holiday splash callback error:', e); }
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 500);
    }
    el.addEventListener('click', finish);
    requestAnimationFrame(function () { el.classList.add('show'); });
    timer = setTimeout(finish, hold);
  }

  // Take the login splash's place on a holiday's first open
  var regular = window.playLoginSplash;
  window.playLoginSplash = function (cb) {
    var h = null;
    try { h = holidayToday(); } catch (e) { h = null; }
    if (h && !alreadySeen(h)) {
      try { playHolidaySplash(h, cb); return; }
      catch (e) { console.error('Holiday splash error:', e); }
    }
    if (typeof regular === 'function') regular(cb);
    else if (cb) cb();
  };
  window.playHolidaySplash = playHolidaySplash;
})();
