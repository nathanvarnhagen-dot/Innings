// ══ THE TOSS (v7.132.0) ══════════════════════════════════════════════════
// Tapping Games used to stop on a full-screen "SPORTS · Pick your sport"
// lights screen for six and a half seconds (playSportsHub, in
// breaks-weeks-and-flourishes.js). Now the Games page opens the instant you
// tap, and each league's icon is tossed up from your finger and lands in its
// spot on the rail, one after another, with a ring as it lands. About a
// second, nothing to skip. It plays every time you come to Games (v7.132.1).
// It only takes over playSportsHub — the old screen is still in the file as
// playSportsHubLegacy — and it stands down (straight to the page) on desktop,
// with Reduce Motion on, or if the rail isn't there to land on.
(function () {
  if (typeof window.playSportsHub !== 'function' || typeof window.nav !== 'function') return;
  window.playSportsHubLegacy = window.playSportsHub;

  var DUR = 620, GAP = 50, MAX = 8;
  var tap = null, busy = false;
  document.addEventListener('pointerdown', function (e) { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);

  function reduced() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function able() {
    if (busy || reduced()) return false;
    if (typeof _isDesk === 'function' && _isDesk()) return false;
    return !!(document.body && document.body.animate);
  }
  // where the toss starts: the spot you tapped, or the bottom middle if there was no tap
  function origin() {
    var t = tap;
    if (t && Date.now() - t.t < 2500) return { x: t.x, y: t.y };
    return { x: window.innerWidth / 2, y: window.innerHeight - 60 };
  }

  var COPY = ['display', 'alignItems', 'justifyContent', 'boxSizing', 'width', 'height', 'borderRadius', 'background', 'border', 'boxShadow', 'color', 'fontSize', 'lineHeight', 'opacity'];
  // what's on the band right now: the leagues, or — once a league has tucked the rail away — its back button and options
  function targets(band, rail) {
    var q = band && band.classList.contains('tuck') ? band.querySelectorAll('#hsm .hsm-back, #hsm .hsm-o') : rail ? rail.querySelectorAll('.gdk-lg') : [];
    return Array.prototype.slice.call(q);
  }
  function toss(from, tries) {
    var scr = document.getElementById('screen-games-picker'), rail = document.getElementById('gdk-rail'), band = document.getElementById('gdk-band');
    var btns = targets(band, rail);
    if (!scr || !scr.classList.contains('active') || !btns.length) {
      if (tries < 12) setTimeout(function () { toss(from, tries + 1); }, 40); else busy = false;
      return;
    }
    if (band && band.classList.contains('untucking')) { busy = false; return; } // the rail is mid-move
    var W = window.innerWidth;
    var list = btns.filter(function (b) {
      var em = b.querySelector('.em'); if (!em) return false;
      var r = em.getBoundingClientRect();
      return r.width > 0 && r.right > 0 && r.left < W;
    }).slice(0, MAX);
    if (!list.length) { busy = false; return; }
    var left = list.length;
    list.forEach(function (b, i) {
      var em = b.querySelector('.em'), r = em.getBoundingClientRect();
      // the back button's icon is built for its own scenes, so its copy is the league's icon from the rail
      var src = b.classList.contains('hsm-back') && rail ? (rail.querySelector('.gdk-lg.on .em') || em) : em, cs = getComputedStyle(src);
      var f = document.createElement('div'), x = document.createElement('span'), y = document.createElement('span'), c = src.cloneNode(true);
      f.className = 'st-fly';
      f.setAttribute('aria-hidden', 'true');
      f.style.left = r.left + 'px'; f.style.top = r.top + 'px'; f.style.width = r.width + 'px'; f.style.height = r.height + 'px';
      x.className = 'st-x'; y.className = 'st-y';
      // the copy flies outside the band, so it carries the look of the icon it was copied from
      COPY.forEach(function (k) { c.style[k] = cs[k]; });
      c.style.width = r.width + 'px'; c.style.height = r.height + 'px'; c.style.opacity = '1';
      c.style.transform = 'none'; c.style.visibility = 'visible'; c.style.margin = '0';
      y.appendChild(c); x.appendChild(y); f.appendChild(x);
      b.classList.add('st-pre');
      document.body.appendChild(f);
      var d = i * GAP, dx = from.x - (r.left + r.width / 2), dy = from.y - (r.top + r.height / 2), done = false;
      var land = function () {
        if (done) return; done = true;
        if (f.parentNode) f.parentNode.removeChild(f);
        b.classList.remove('st-pre'); b.classList.add('st-land');
        setTimeout(function () { b.classList.remove('st-land'); }, 400);
        try {
          var q = em.getBoundingClientRect(), g = document.createElement('div');
          if (q.width > 0) {
            g.className = 'st-ring'; g.setAttribute('aria-hidden', 'true');
            g.style.left = q.left + 'px'; g.style.top = q.top + 'px'; g.style.width = q.width + 'px'; g.style.height = q.height + 'px';
            document.body.appendChild(g);
            setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, 600);
          }
        } catch (e) {}
        if (!--left) busy = false;
      };
      try {
        x.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'translateX(0)' }],
          { duration: DUR, delay: d, easing: 'cubic-bezier(.35,.2,.55,1)', fill: 'backwards' });
        var a = y.animate([
          { transform: 'translateY(' + dy + 'px) rotate(-220deg) scale(.45)', opacity: 0 },
          { opacity: 1, offset: .12 },
          { transform: 'translateY(0) rotate(0deg) scale(1)', opacity: 1 }
        ], { duration: DUR, delay: d, easing: 'cubic-bezier(.15,.85,.3,1.12)', fill: 'backwards' });
        a.onfinish = land; a.oncancel = land;
      } catch (e) { console.error('[toss]', e); land(); return; }
      setTimeout(land, d + DUR + 300); // never leave an icon hidden
    });
  }

  window.playSportsHub = function () {
    if (!able()) { nav('games-picker'); return; }
    busy = true;
    var from = origin();
    nav('games-picker');
    requestAnimationFrame(function () { requestAnimationFrame(function () { toss(from, 0); }); });
    setTimeout(function () { busy = false; }, 3000);
  };

  // v7.132.1: the toss plays every time you tap Games from another page, not just the first time after a load.
  // Tapping Games while already on the Games page does what it always did.
  if (typeof window.glassGames === 'function') {
    var glassGamesWas = window.glassGames;
    window.glassGames = function () {
      var scr = document.getElementById('screen-games-picker');
      window._glGamesOnce = true;
      if (scr && scr.classList.contains('active')) { glassGamesWas(); return; }
      window.playSportsHub();
    };
  }
})();
