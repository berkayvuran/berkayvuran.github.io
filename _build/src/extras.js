/* berkayvuran.com extras: virtual apps (Terminal, Notes, Photos, Mail), Control Center, lock screen,
   context menu, Quick Look, dock magnification, service worker. Needs desk.js (window.Desk). */
(function () {
  'use strict';
  var D = window.Desk; if (!D) return;
  var body = document.body, root = document.documentElement;
  var lang = body.getAttribute('data-lang') || 'en', base = body.getAttribute('data-base') || '';
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function once(fn) { var done = false, val; return function () { if (!done) { done = true; val = fn.apply(this, arguments); } return val; }; }

  /* ---------- data (fetched once, on demand) ---------- */
  var dataP = null, ui = null;
  D.data = function () {
    if (!dataP) dataP = fetch(base + '/apps-' + lang + '.json?v=' + (body.getAttribute('data-v') || '')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) { ui = d.ui; return d; }).catch(function (e) { dataP = null; throw e; });
    return dataP;
  };
  var warm = function () { D.data().catch(function () {}); };
  document.addEventListener('pointerover', function (e) { if (e.target.closest && e.target.closest('.dock, .icons, .mb-cc')) warm(); }, { once: true, passive: true });
  document.addEventListener('touchstart', warm, { once: true, passive: true });

  /* ---------- sound (off by default, tiny WebAudio blips) ---------- */
  var vol = parseInt(store.get('vol2') || '60', 10); if (!(vol >= 0 && vol <= 100)) vol = 60;
  var actx = null, music = { cur: -1, g: null, timer: null };
  function mlevel() { return vol / 100 * 0.8; }
  function setVol(v) { vol = v; store.set('vol2', String(v)); if (music.g && actx) { try { music.g.gain.cancelScheduledValues(actx.currentTime); music.g.gain.setTargetAtTime(mlevel(), actx.currentTime, 0.05); } catch (e) {} } }
  function blip(f1, f2, dur) {
    if (!vol || D.restoring) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol / 100 * 0.14), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  document.addEventListener('desk:open', function () { blip(520, 820, 0.14); });
  document.addEventListener('desk:close', function () { blip(640, 360, 0.12); });

  /* ---------- music (four public-domain classical recordings in assets/audio) ----------
     Nothing ever starts on its own: the listener is invited after a while (see "music
     invite" below) and only a yes, or a pick in Control Center / Settings, starts a piece.
     Performers and licences: assets/audio/CREDITS.md */
  var tr0 = lang === 'tr';
  var TRACKS = [
    { n: 'Satie · Gymnopédie No. 1', f: 'satie-gymnopedie-1.mp3', by: tr0 ? 'Robin Alciatore (kamu malı)' : 'Robin Alciatore (public domain)' },
    { n: 'Chopin · Nocturne Op. 9 No. 2', f: 'chopin-nocturne-op9-2.mp3', by: tr0 ? 'Frank Levy (kamu malı)' : 'Frank Levy (public domain)' },
    { n: 'Debussy · Clair de lune', f: 'debussy-clair-de-lune.mp3', by: 'Laurens Goedhart (CC BY 3.0)' },
    { n: 'Bach · Air on the G String', f: 'bach-air-on-the-g-string.mp3', by: tr0 ? 'ABD Hava Kuvvetleri Bandosu (kamu malı)' : 'United States Air Force Band (public domain)' }
  ];

  function ctx() { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); return actx; }
  var mcur = -1, music = { cur: -1, el: null, src: null, g: null, an: null, save: 0 };
  /* one <audio>, one MediaElementSource: a second source for the same element throws */
  function player() {
    if (music.el) return music.el;
    var a = document.createElement('audio');
    a.preload = 'none'; a.setAttribute('aria-hidden', 'true'); a.crossOrigin = 'anonymous';
    a.addEventListener('ended', function () { setMusic((music.cur + 1) % TRACKS.length, 0); });
    a.addEventListener('timeupdate', function () {
      if (music.cur < 0) return;
      var now = a.currentTime | 0;
      if (now !== music.save) { music.save = now; sess.set('musPos', music.cur + ':' + now); }
    });
    body.appendChild(a); music.el = a; return a;
  }
  function wire() {
    var c = ctx(), a = player();
    if (!music.src) {
      try { music.src = c.createMediaElementSource(a); } catch (e) { return null; }
      music.g = c.createGain(); music.an = c.createAnalyser(); music.an.fftSize = 128; music.an.smoothingTimeConstant = .8;
      music.src.connect(music.g); music.g.connect(music.an); music.an.connect(c.destination);
    }
    music.g.gain.setValueAtTime(Math.max(.0001, mlevel()), c.currentTime);
    return a;
  }
  function stopMusic() {
    music.cur = -1;
    if (music.el) { try { music.el.pause(); } catch (e) {} }
  }
  function startMusic(i, from) {
    var T = TRACKS[i]; if (!T) return;
    var a = wire(); if (!a) return;
    var c = ctx(); if (c.state === 'suspended') c.resume();
    var want = base + '/assets/audio/' + T.f;
    if (a.getAttribute('data-f') !== T.f) { a.setAttribute('data-f', T.f); a.src = want; a.load(); }
    music.cur = i; music.save = -1;
    var seek = function () { if (from) { try { a.currentTime = from; } catch (e) {} } };
    if (a.readyState > 0) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
    var p = a.play();
    if (p && p.catch) p.catch(function () { /* blocked before a gesture: the next tap starts it */ });
  }

  /* ---------- music invite: nothing plays until the listener says yes ----------
     Choice is kept per tab (sessionStorage) so a page change does not ask again;
     a "not now" is remembered in localStorage so the invite never comes back. */
  var sess = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  };
  var INVITE_AFTER = 40; /* seconds of visible time on the site */
  var pick = function (v) { return v && v.indexOf('on:') === 0 ? (parseInt(v.slice(3), 10) || 0) % TRACKS.length : -1; };
  var saved = store.get('mus2');
  var inv = null, invTimer = null;
  if (pick(sess.get('mus')) >= 0) mcur = pick(sess.get('mus')); /* said yes in this tab: carry on after a page change */

  function remember(i) { var v = i < 0 ? 'off' : 'on:' + i; sess.set('mus', v); store.set('mus2', v); saved = v; }
  function resumeAt(i) { var p = (sess.get('musPos') || '').split(':'); return +p[0] === i ? Math.max(0, +p[1] || 0) : 0; }
  function closeInvite() { if (invTimer) { clearTimeout(invTimer); invTimer = null; } if (inv) { inv.classList.add('out'); var n = inv; inv = null; setTimeout(function () { try { n.remove(); } catch (e) {} }, 240); } }
  function setMusic(i, from) {
    mcur = i; remember(i); closeInvite();
    if (i < 0) stopMusic(); else startMusic(i, from == null ? resumeAt(i) : from);
    document.dispatchEvent(new Event('desk:music'));
  }
  /* browsers block audio until a gesture: an accepted tab resumes on the first click, key or tap */
  ['pointerdown', 'keydown', 'touchend'].forEach(function (ev) {
    document.addEventListener(ev, function first() {
      ['pointerdown', 'keydown', 'touchend'].forEach(function (e2) { document.removeEventListener(e2, first, true); });
      if (mcur >= 0 && music.cur < 0) { startMusic(mcur, resumeAt(mcur)); document.dispatchEvent(new Event('desk:music')); }
    }, true);
  });
  document.addEventListener('visibilitychange', function () {
    if (!actx || music.cur < 0 || !music.el) return;
    if (document.hidden) { music.el.pause(); actx.suspend(); }
    else { actx.resume(); var p = music.el.play(); if (p && p.catch) p.catch(function () {}); }
  });

  function busy() { return document.hidden || !!document.querySelector('.lock, .ss, .mc, .ql:not([hidden]), .spot:not([hidden])'); }
  function showInvite() {
    if (inv || mcur >= 0 || !vol || saved === 'off') return;
    var want = Math.max(0, pick(saved));
    var tx = tr0
      ? { h: 'Biraz müzik?', p: 'Dinlendirici dört klasik parça var. ' + TRACKS[want].n + ' ile başlayayım mı?', y: 'Çal', n: 'Şimdi değil', a: 'Müzik daveti' }
      : { h: 'Some music?', p: 'Four calm classical pieces are here. Shall I start with ' + TRACKS[want].n + '?', y: 'Play', n: 'Not now', a: 'Music invite' };
    inv = el('div', 'minv'); inv.setAttribute('role', 'dialog'); inv.setAttribute('aria-label', tx.a);
    inv.innerHTML = '<span class="minv-ic" aria-hidden="true">' + svgNote + '</span>' +
      '<div class="minv-tx"><b>' + tx.h + '</b><small>' + tx.p + '</small></div>' +
      '<div class="minv-btns"><button type="button" class="minv-y">' + tx.y + '</button>' +
      '<button type="button" class="minv-n">' + tx.n + '</button></div>';
    body.appendChild(inv);
    /* sit clear of the dock, whatever its size on this screen */
    function lift() {
      if (!inv) return;
      var dk = document.querySelector('.dock'), r = dk && dk.getBoundingClientRect();
      if (r && r.height) inv.style.bottom = Math.round(Math.max(12, window.innerHeight - r.top + 12)) + 'px';
    }
    lift(); window.addEventListener('resize', lift);
    inv.querySelector('.minv-y').addEventListener('click', function () { setMusic(want); });
    inv.querySelector('.minv-n').addEventListener('click', function () { remember(-1); closeInvite(); });
    invTimer = setTimeout(function () { sess.set('musSkip', '1'); closeInvite(); }, 30000); /* ignored: let it go, ask again in a new tab */
  }
  (function inviteClock() {
    if (saved === 'off' || sess.get('musSkip') === '1' || pick(sess.get('mus')) >= 0) return;
    var seen = parseInt(sess.get('musT') || '0', 10) || 0;
    var t = setInterval(function () {
      if (busy()) return;
      seen++; sess.set('musT', String(seen));
      if (seen >= INVITE_AFTER) { clearInterval(t); showInvite(); }
    }, 1000);
  })();

  /* ---------- accessibility: reduce motion + text size ---------- */
  var motion = store.get('motion') === '1', tsize = parseInt(store.get('tsize') || '0', 10) || 0; if (tsize < 0 || tsize > 2) tsize = 0;
  function paintA11y() { if (motion) root.setAttribute('data-motion', 'reduce'); else root.removeAttribute('data-motion'); if (tsize) root.setAttribute('data-ts', String(tsize)); else root.removeAttribute('data-ts'); }
  function setMotion(v) { motion = !!v; store.set('motion', motion ? '1' : '0'); paintA11y(); document.dispatchEvent(new Event('desk:a11y')); }
  function setTsize(v) { tsize = v; store.set('tsize', String(v)); paintA11y(); document.dispatchEvent(new Event('desk:a11y')); }
  paintA11y();

  /* ---------- display brightness (dim overlay) ---------- */
  var dim = el('div', 'dim'); dim.setAttribute('aria-hidden', 'true'); body.appendChild(dim);
  var bright = parseInt(store.get('bright') || '100', 10); if (!(bright >= 40 && bright <= 100)) bright = 100;
  function setBright(v) { bright = v; dim.style.opacity = String((100 - v) / 100); store.set('bright', String(v)); }
  setBright(bright);

  /* ---------- wallpapers ---------- */
  var WALLS = ['default', 'aurora', 'sunset', 'ocean'];
  function wall() { return root.getAttribute('data-wp') || 'default'; }
  function setWall(n) {
    if (WALLS.indexOf(n) < 0) return false;
    if (n === 'default') root.removeAttribute('data-wp'); else root.setAttribute('data-wp', n);
    store.set('wp', n); return true;
  }
  D.prefs = { music: { tracks: TRACKS.map(function (t) { return t.n; }), by: function (i) { return TRACKS[i] ? TRACKS[i].by : ''; }, cur: function () { return mcur; }, set: setMusic, analyser: function () { return music.cur >= 0 ? music.an : null; }, label: tr0 ? 'Müzik' : 'Music', off: tr0 ? 'Kapalı' : 'Off' }, WALLS: WALLS, wall: wall, setWall: setWall, bright: function () { return bright; }, setBright: setBright, vol: function () { return vol; }, setVol: setVol, blip: function () { blip(520, 820, 0.14); },
    keys: { on: D.keys.on, set: D.keys.set }, motion: { on: function () { return motion; }, set: setMotion }, tsize: { cur: function () { return tsize; }, set: setTsize } };
  var THEME_ALIAS = { dark: 'dark', light: 'light', matrix: 'matrix', zap: 'high-contrast', 'high-contrast': 'high-contrast' };

  /* ---------- popover plumbing ---------- */
  var pops = [];
  function closeAll(except) { pops.forEach(function (p) { if (p !== except) p.close(); }); }

  /* ================= Control Center ================= */
  (function controlCenter() {
    var btn = document.querySelector('.mb-cc'); if (!btn) return;
    var pop = el('div', 'cc'); pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', btn.getAttribute('aria-label')); body.appendChild(pop);
    var built = false;
    var themeList = [];
    function glassOn() { return D.glassOn(); }
    function paint() {
      var cur = root.getAttribute('data-theme');
      pop.querySelectorAll('[data-t]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-t') === cur ? 'true' : 'false'); });
      var g = pop.querySelector('[data-glass]'); if (g) g.setAttribute('aria-pressed', glassOn() ? 'true' : 'false');
      var w = pop.querySelector('[data-wall] small'); if (w) w.textContent = ui.walls[wall()];
      pop.querySelectorAll('[data-mu]').forEach(function (b) { b.setAttribute('aria-pressed', +b.getAttribute('data-mu') === D.prefs.music.cur() ? 'true' : 'false'); });
      var kk = pop.querySelector('[data-sc] small'); if (kk) kk.textContent = D.keys.on() ? ui.ccOn : ui.ccOff;
      var mo = pop.querySelector('[data-motion]'); if (mo) mo.setAttribute('aria-pressed', motion ? 'true' : 'false');
      var s = pop.querySelector('[data-snd]'); if (s) s.setAttribute('aria-pressed', vol > 0 ? 'true' : 'false');
    }
    function build() {
      built = true;
      var t = themeList.map(function (x) { return '<button type="button" data-t="' + x.id + '" aria-pressed="false"><span class="e" aria-hidden="true">' + x.e + '</span><span>' + x.n + '</span></button>'; }).join('');
      pop.innerHTML =
        '<p class="cc-h">' + ui.ccTheme + '</p><div class="cc-themes">' + t + '</div>' +
        '<div class="cc-tiles">' +
        '<button type="button" class="cc-tile" data-glass aria-pressed="true"><span class="ic">' + svgGlass + '</span><span class="tx"><b>' + ui.ccGlass + '</b></span></button>' +
        '<a class="cc-tile" data-lang href="#"><span class="ic">' + svgGlobe + '</span><span class="tx"><b>' + ui.ccLang + '</b><small>' + ui.otherShort + '</small></span></a>' +
        '<button type="button" class="cc-tile" data-wall><span class="ic">' + svgImage + '</span><span class="tx"><b>' + ui.ccWall + '</b><small></small></span></button>' +
        '<button type="button" class="cc-tile" data-lock><span class="ic">' + svgLock + '</span><span class="tx"><b>' + ui.ccLock + '</b></span></button>' +
        '<button type="button" class="cc-tile" data-mc><span class="ic">' + svgMC + '</span><span class="tx"><b>' + ui.ccMC + '</b></span></button>' +
        '<button type="button" class="cc-tile" data-sc><span class="ic">' + svgKbd + '</span><span class="tx"><b>' + ui.ccKeys + '</b><small></small></span></button>' +
        '<button type="button" class="cc-tile" data-motion aria-pressed="false"><span class="ic">' + svgWave + '</span><span class="tx"><b>' + ui.ccMotion + '</b></span></button>' +
        '</div>' +
        '<p class="cc-h">' + D.prefs.music.label + '</p><div class="cc-tiles cc-music">' + D.prefs.music.tracks.concat([D.prefs.music.off]).map(function (n, i) { return '<button type="button" class="cc-tile" data-mu="' + (i < D.prefs.music.tracks.length ? i : -1) + '" aria-pressed="false"><span class="ic">' + svgNote + '</span><span class="tx"><b>' + n + '</b></span></button>'; }).join('') + '</div>' +
        '<label class="cc-slider"><span><b>' + ui.ccBright + '</b></span><input type="range" min="40" max="100" step="1" data-bright aria-label="' + ui.ccBright + '"></label>' +
        '<label class="cc-slider"><span><b>' + ui.ccSound + '</b><button type="button" class="cc-mini" data-snd aria-pressed="false" aria-label="' + ui.ccSound + '">' + svgSound + '</button></span><input type="range" min="0" max="100" step="5" data-vol aria-label="' + ui.ccSound + '"></label>' +
        (ui.built ? '<p class="cc-foot">' + ui.updated + ' ' + new Date(ui.built + 'T12:00').toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + '</p>' : '');
      pop.querySelector('[data-bright]').value = String(bright);
      pop.querySelector('[data-vol]').value = String(vol);
      pop.querySelector('[data-bright]').addEventListener('input', function (e) { setBright(+e.target.value); });
      pop.querySelector('[data-vol]').addEventListener('input', function (e) { setVol(+e.target.value); paint(); });
      pop.querySelector('[data-vol]').addEventListener('change', function () { blip(520, 820, 0.14); });
      pop.addEventListener('click', function (e) {
        e.stopPropagation();
        var b = e.target.closest('button'); if (!b) return;
        if (b.hasAttribute('data-t')) D.setTheme(b.getAttribute('data-t'));
        else if (b.hasAttribute('data-sc')) { api.close(); D.openVirtual('shortcuts'); return; }
        else if (b.hasAttribute('data-motion')) setMotion(!motion);
        else if (b.hasAttribute('data-mu')) D.prefs.music.set(+b.getAttribute('data-mu'));
        else if (b.hasAttribute('data-glass')) D.setGlass(!D.glassOn());
        else if (b.hasAttribute('data-wall')) setWall(WALLS[(WALLS.indexOf(wall()) + 1) % WALLS.length]);
        else if (b.hasAttribute('data-lock')) { api.close(); showLock(true); return; }
        else if (b.hasAttribute('data-mc')) { api.close(); D.missionControl(); return; }
        else if (b.hasAttribute('data-snd')) { setVol(vol > 0 ? 0 : 60); pop.querySelector('[data-vol]').value = String(vol); if (vol) blip(520, 820, 0.14); }
        paint();
      });
    }
    var api = {
      close: function () { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); },
      open: function () {
        D.data().then(function (d) {
          themeList = d.themes || [{ id: 'dark', e: '🌙', n: 'Dark' }, { id: 'light', e: '☀️', n: 'Light' }, { id: 'matrix', e: '💚', n: 'Matrix' }, { id: 'high-contrast', e: '⚡', n: 'Zap' }];
          if (!built) build();
          closeAll(api); pop.querySelector('[data-lang]').setAttribute('href', D.langHref());
          pop.querySelector('[data-bright]').value = String(bright); paint();
          pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
        }).catch(function () {});
      },
      isOpen: function () { return !pop.hidden; }
    };
    pops.push(api); D.cc = api; document.addEventListener('desk:music', function () { if (built) paint(); });
    btn.addEventListener('click', function (e) { e.stopPropagation(); if (api.isOpen()) api.close(); else api.open(); });
    document.addEventListener('click', function (e) { if (api.isOpen() && !e.target.closest('.cc, .mb-cc')) api.close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && api.isOpen()) { api.close(); btn.focus(); e.stopPropagation(); } }, true);
  })();

  var svgNote = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="16" r="2.5"/></svg>';
  var svgKbd = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/></svg>';
  var svgWave = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12c2.5-5 4.500 5 7.500 0s5 5 7.500 0 2.500 1.500 3-1"/></svg>';
  var svgGlass = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 9c1.5-1.4 3-1.8 4.5-1.8"/></svg>';
  var svgGlobe = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/></svg>';
  var svgImage = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3L15 13l5 4.5"/></svg>';
  var svgLock = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5"/></svg>';
  var svgMC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="7.5" height="6" rx="1.5"/><rect x="13" y="5" width="7.5" height="6" rx="1.5"/><rect x="3.5" y="13" width="17" height="6" rx="1.5"/></svg>';
  var svgSound = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5l4.5 3.5v-12L7.5 9.5z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11"/></svg>';

  /* ================= Lock screen ================= */
  var LOCK = { en: ['Click or press any key to enter', 'Swipe up to open'], tr: ['Girmek için tıkla veya bir tuşa bas', 'Açmak için yukarı kaydır'] };
  var lockEl = null;
  function showLock(force) {
    if (lockEl) return;
    var home = document.querySelector('.hello img'), loc = lang === 'tr' ? 'tr-TR' : 'en-GB';
    var l = el('div', 'lock'); l.setAttribute('role', 'dialog'); l.setAttribute('aria-modal', 'true'); l.setAttribute('aria-label', 'Berkay Vuran'); l.tabIndex = -1;
    var touch = window.matchMedia('(hover:none)').matches;
    l.innerHTML = '<div class="lock-bg"></div><div class="lock-top"><div class="lock-date"></div><div class="lock-time"></div></div>' +
      '<div class="lock-bot">' + (home ? '<img src="' + home.getAttribute('src') + '" alt="" width="84" height="84">' : '') + '<strong>Berkay Vuran</strong><span class="lock-hint">' + LOCK[lang][touch ? 1 : 0] + '</span></div>';
    function tick() {
      var d = new Date();
      l.querySelector('.lock-date').textContent = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' });
      l.querySelector('.lock-time').textContent = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    }
    tick(); var tm = setInterval(tick, 5000);
    var inert = ['.menubar', '.desktop', '.dock'].map(function (s) { return document.querySelector(s); }).filter(Boolean);
    inert.forEach(function (n) { n.setAttribute('inert', ''); });
    body.appendChild(l); lockEl = l; l.focus({ preventScroll: true });
    var ready = Date.now() + (force ? 250 : 350), gone = false;
    function unlock(e) {
      if (gone || Date.now() < ready) return; if (e && e.key && (e.metaKey || e.ctrlKey || e.key === 'Tab' || e.key === 'Shift')) return;
      gone = true; clearInterval(tm); l.classList.add('out'); blip(520, 880, 0.18);
      inert.forEach(function (n) { n.removeAttribute('inert'); });
      document.removeEventListener('keydown', unlock, true);
      setTimeout(function () { l.remove(); lockEl = null; }, 520);
    }
    l.addEventListener('click', unlock); l.addEventListener('wheel', unlock, { passive: true });
    var y0 = null; l.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
    l.addEventListener('touchmove', function (e) { if (y0 !== null && y0 - e.touches[0].clientY > 40) unlock(); }, { passive: true });
    document.addEventListener('keydown', function h(e) { if (gone) { document.removeEventListener('keydown', h, true); return; } if (e.metaKey || e.ctrlKey || e.altKey) return; e.preventDefault(); e.stopPropagation(); unlock(e); }, true);
  }
  D.lock = function () { showLock(true); };
  (function autoLock() {
    var q = /[?&]lock(=|&|$)/.test(location.search);
    var bot = navigator.webdriver || /bot|crawl|spider|lighthouse|headless|prerender/i.test(navigator.userAgent);
    var seen = false; try { seen = sessionStorage.getItem('lockSeen') === '1'; } catch (e) {}
    if (q || (!bot && !seen && body.classList.contains('page-home') && !location.hash)) { try { sessionStorage.setItem('lockSeen', '1'); } catch (e) {} showLock(q); }
  })();

  /* ================= Quick Look ================= */
  var qlEl = null, qlItems = [], qlI = 0;
  function qlShow() {
    var it = qlItems[qlI]; if (!it) return;
    qlEl.querySelector('img').src = it.src; qlEl.querySelector('img').alt = it.title;
    qlEl.querySelector('.ql-t').textContent = it.title; qlEl.querySelector('.ql-s').textContent = it.sub || '';
    var a = qlEl.querySelector('.ql-open'); a.href = it.href || '#'; a.hidden = !it.href;
    qlEl.querySelector('.ql-prev').hidden = qlEl.querySelector('.ql-next').hidden = qlItems.length < 2;
  }
  function closeQL() { if (!qlEl || qlEl.hidden) return; qlEl.hidden = true; document.body.style.overflow = ''; if (qlEl._prev && qlEl._prev.focus) qlEl._prev.focus({ preventScroll: true }); }
  function openQL(items, i) {
    if (!items.length) return;
    D.data().catch(function () { return { ui: { ql: { open: 'Open', close: 'Close', prev: 'Previous', next: 'Next', hint: '' } } }; }).then(function (d) {
      var q = d.ui.ql;
      if (!qlEl) {
        qlEl = el('div', 'ql'); qlEl.hidden = true; qlEl.setAttribute('role', 'dialog'); qlEl.setAttribute('aria-modal', 'true');
        qlEl.innerHTML = '<div class="ql-card"><button type="button" class="ql-x" aria-label="' + q.close + '">×</button><button type="button" class="ql-nav ql-prev" aria-label="' + q.prev + '">‹</button><button type="button" class="ql-nav ql-next" aria-label="' + q.next + '">›</button><img alt=""><div class="ql-bar"><span class="ql-cap"><b class="ql-t"></b><small class="ql-s"></small></span><a class="btn ql-open" target="_blank" rel="noopener noreferrer">' + q.open + '</a></div></div>';
        body.appendChild(qlEl);
        qlEl.addEventListener('click', function (e) { if (e.target === qlEl || e.target.closest('.ql-x')) closeQL(); else if (e.target.closest('.ql-prev')) { qlI = (qlI - 1 + qlItems.length) % qlItems.length; qlShow(); } else if (e.target.closest('.ql-next')) { qlI = (qlI + 1) % qlItems.length; qlShow(); } });
        document.addEventListener('keydown', function (e) {
          if (qlEl.hidden) return;
          if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); closeQL(); }
          else if (e.key === 'ArrowLeft' && qlItems.length > 1) { e.preventDefault(); qlI = (qlI - 1 + qlItems.length) % qlItems.length; qlShow(); }
          else if (e.key === 'ArrowRight' && qlItems.length > 1) { e.preventDefault(); qlI = (qlI + 1) % qlItems.length; qlShow(); }
        }, true);
      }
      qlItems = items; qlI = i || 0; qlEl._prev = document.activeElement;
      qlEl.querySelector('.ql-open').textContent = q.open;
      qlShow(); closeAll(); qlEl.hidden = false; document.body.style.overflow = 'hidden'; qlEl.querySelector('.ql-x').focus({ preventScroll: true });
    });
  }
  D.quickLook = openQL;
  /* Space on a showcase tile quick-looks it */
  var hov = null;
  document.addEventListener('pointerover', function (e) { hov = e.target.closest ? e.target.closest('.tile-card a') : null; }, { passive: true });
  document.addEventListener('keydown', function (e) {
    if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || !D.keys.on()) return;
    var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (typing) return;
    var a = (document.activeElement && document.activeElement.closest && document.activeElement.closest('.tile-card a')) || hov;
    if (!a || !document.body.contains(a)) return;
    var all = Array.prototype.slice.call(a.closest('.window, body').querySelectorAll('.tile-card:not([hidden]) a'));
    e.preventDefault();
    openQL(all.map(function (x) { var im = x.querySelector('img'); return { src: im.currentSrc || im.src, title: x.querySelector('.tc-t').textContent, sub: x.querySelector('.tc-c').textContent, href: x.href }; }), Math.max(0, all.indexOf(a)));
  });

  /* ================= context menu (desktop right click) ================= */
  (function contextMenu() {
    var menu = el('ul', 'ctx'); menu.hidden = true; menu.setAttribute('role', 'menu'); body.appendChild(menu);
    var api = { close: function () { menu.hidden = true; }, isOpen: function () { return !menu.hidden; } }; pops.push(api);
    function item(label, fn, opts) {
      opts = opts || {}; var li = el('li'); li.setAttribute('role', 'none');
      var b = el('button'); b.type = 'button'; b.setAttribute('role', opts.check != null ? 'menuitemradio' : 'menuitem');
      if (opts.check != null) b.setAttribute('aria-checked', opts.check ? 'true' : 'false');
      b.innerHTML = '<span class="ck" aria-hidden="true">' + (opts.check ? '✓' : '') + '</span><span class="lb"></span>' + (opts.key ? '<kbd></kbd>' : '');
      b.querySelector('.lb').textContent = label; if (opts.key) b.querySelector('kbd').textContent = opts.key;
      b.addEventListener('click', function () { api.close(); fn(); }); li.appendChild(b); return li;
    }
    function head(t) { var li = el('li', 'ch', t); li.setAttribute('role', 'presentation'); return li; }
    function sep() { var li = el('li', 'cs'); li.setAttribute('role', 'separator'); return li; }
    document.addEventListener('contextmenu', function (e) {
      if (!D.wide.matches || !window.matchMedia('(pointer:fine)').matches) return;
      var dk = e.target.closest('.dock a[data-app], .dock a[data-vapp]');
      if (dk) {
        e.preventDefault(); var dx = e.clientX, dy = e.clientY, dslug = dk.getAttribute('data-app') || dk.getAttribute('data-vapp'), isV = !!dk.getAttribute('data-vapp');
        D.data().then(function (d) {
          var m = d.ui.dockm, open = D.list().some(function (w) { return w.slug === dslug; }); menu.textContent = '';
          menu.appendChild(item(m.open, function () { if (isV) D.openVirtual(dslug); else D.go(dk.getAttribute('href')); }));
          if (open) menu.appendChild(item(m.close, function () { D.closeWin(dslug); }));
          menu.appendChild(sep());
          menu.appendChild(item(m.all, function () { D.missionControl(); }, { key: 'F3' }));
          closeAll(api); menu.hidden = false;
          var w = menu.offsetWidth, h = menu.offsetHeight;
          menu.style.left = Math.max(8, Math.min(dx, innerWidth - w - 8)) + 'px'; menu.style.top = Math.max(36, dy - h - 12) + 'px';
          var first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true });
        }).catch(function () {});
        return;
      }
      if (e.target.closest('.window, .widget, .dock, .icons, .menubar, .ctx, .cc, .cal, .spot, .lock, .ql, input, textarea, a, button')) return;
      e.preventDefault();
      var x = e.clientX, y = e.clientY;
      D.data().then(function (d) {
        var c = d.ui.ctx; menu.textContent = '';
        menu.appendChild(item(c.terminal, function () { D.openVirtual('terminal'); }));
        menu.appendChild(item(c.search, function () { var s = document.querySelector('.mb-search'); if (s) s.click(); }, { key: /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K' }));
        menu.appendChild(sep());
        menu.appendChild(item(d.ui.mc.title, function () { D.missionControl(); }, { key: 'F3' }));
        menu.appendChild(item(c.lock, function () { showLock(true); }));
        menu.appendChild(item(c.cc, function () { D.cc.open(); }));
        menu.appendChild(item(c.about, function () { D.openVirtual('sysinfo'); }));
        closeAll(api); menu.hidden = false;
        var w = menu.offsetWidth, h = menu.offsetHeight;
        menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; menu.style.top = Math.max(36, Math.min(y, innerHeight - h - 8)) + 'px';
        var first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true });
      }).catch(function () {});
    });
    document.addEventListener('click', function (e) { if (!menu.hidden && !e.target.closest('.ctx')) api.close(); });
    window.addEventListener('blur', api.close); window.addEventListener('resize', api.close);
    menu.addEventListener('keydown', function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('button')), i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); }
    });
  })();

  /* ================= Launchpad: every app in one grid (desktop dock) ================= */
  (function launchpad() {
    var btn = document.querySelector('[data-launchpad]'); if (!btn) return;
    var lp = null, label = btn.querySelector('.lbl').textContent;
    function items() {
      var seen = {}, out = [];
      document.querySelectorAll('.icons a.icon').forEach(function (a) {
        var slug = a.getAttribute('data-app') || a.getAttribute('data-vapp'); if (!slug || seen[slug]) return; seen[slug] = 1;
        out.push({ slug: slug, virt: !!a.getAttribute('data-vapp'), href: a.getAttribute('href'), tile: a.querySelector('.tile').innerHTML, cls: (a.className.match(/c-[\w-]+/) || [''])[0], label: a.querySelector('.lbl').textContent });
      });
      return out;
    }
    function close() { if (!lp) return; var n = lp; lp = null; n.classList.remove('show'); btn.setAttribute('aria-expanded', 'false'); setTimeout(function () { n.remove(); }, 220); }
    function open() {
      if (lp) return; closeAll(); D.data().catch(function () {});
      lp = el('div', 'lp'); lp.setAttribute('role', 'dialog'); lp.setAttribute('aria-label', label);
      var inp = el('input', 'lp-s'); inp.type = 'search'; inp.placeholder = (lang === 'tr' ? 'Ara' : 'Search'); inp.setAttribute('aria-label', inp.placeholder); lp.appendChild(inp);
      var grid = el('div', 'lp-grid'); lp.appendChild(grid);
      items().forEach(function (it) {
        var a = el('a', 'lp-i ' + it.cls); a.href = it.href; a.setAttribute('data-l', it.label.toLowerCase());
        a.innerHTML = '<span class="tile"><svg viewBox="0 0 24 24" aria-hidden="true" fill="#fff" stroke="none"></svg></span><span class="lbl"></span>';
        a.querySelector('.tile').innerHTML = it.tile; a.querySelector('.lbl').textContent = it.label;
        a.addEventListener('click', function (e) { e.preventDefault(); close(); if (it.virt) D.openVirtual(it.slug).catch(function () {}); else D.go(it.href); });
        grid.appendChild(a);
      });
      inp.addEventListener('input', function () { var q = inp.value.trim().toLowerCase(); grid.querySelectorAll('.lp-i').forEach(function (a) { a.hidden = q && a.getAttribute('data-l').indexOf(q) < 0; }); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var f = grid.querySelector('.lp-i:not([hidden])'); if (f) f.click(); } });
      lp.addEventListener('click', function (e) { if (!e.target.closest('.lp-i, .lp-s')) close(); });
      body.appendChild(lp); btn.setAttribute('aria-expanded', 'true'); requestAnimationFrame(function () { lp.classList.add('show'); inp.focus({ preventScroll: true }); });
    }
    btn.addEventListener('click', function (e) { e.stopPropagation(); if (lp) close(); else open(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && lp) { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); } }, true);
    pops.push({ close: close, isOpen: function () { return !!lp; } });
    D.launchpad = { open: open, close: close };
  })();

  /* ================= dock: magnification + tooltips ================= */
  (function magnify() {
    var dock = document.querySelector('.dock');
    if (!dock || !window.matchMedia('(hover:hover) and (pointer:fine) and (min-width:700px)').matches) return;
    dock.classList.add('mag');
    var raf = 0, x = 0;
    function apply() {
      raf = 0;
      dock.querySelectorAll('.icon').forEach(function (a) {
        var r = a.getBoundingClientRect(); if (!r.width) return;
        var d = Math.abs(x - (r.left + r.width / 2)), t = Math.max(0, 1 - d / 130), s = 1 + 0.4 * t * t * (3 - 2 * t);
        a.style.transform = 'scale(' + s.toFixed(3) + ')'; a.style.zIndex = String(Math.round(s * 100));
      });
    }
    dock.addEventListener('pointermove', function (e) { x = e.clientX; if (!raf) raf = requestAnimationFrame(apply); });
    dock.addEventListener('pointerleave', function () { if (raf) { cancelAnimationFrame(raf); raf = 0; } dock.querySelectorAll('.icon').forEach(function (a) { a.style.transform = ''; a.style.zIndex = ''; }); });
  })();

  /* ================= virtual apps ================= */
  function link(label, href, ext) { var a = el('a', null, label); a.href = href; if (ext) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } return a; }

  /* ---------- Terminal ---------- */
  D.apps.terminal = {
    focus: function (w) { if (D.wide.matches) { var i = w.querySelector('.tm-in input'); if (i) i.focus({ preventScroll: true }); } },
    build: function (main, d, win) {
      var t = d.ui.term, c = d.contact;
      main.classList.add('tm');
      main.innerHTML = '<div class="tm-out" role="log" aria-live="polite"></div><form class="tm-in" autocomplete="off"><span class="tm-p"></span><input type="text" aria-label="Terminal" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"></form>';
      var out = main.querySelector('.tm-out'), form = main.querySelector('.tm-in'), input = form.querySelector('input'), pr = form.querySelector('.tm-p');
      pr.textContent = t.prompt + ' ~ %';
      var hist = [], hi = 0;
      function line() { var p = el('div', 'tm-l'); for (var i = 0; i < arguments.length; i++) { var a = arguments[i]; p.appendChild(typeof a === 'string' ? document.createTextNode(a) : a); } out.appendChild(p); return p; }
      function pad() { out.appendChild(el('div', 'tm-gap')); }
      function dd(label, text) { var p = el('div', 'tm-l tm-kv'); p.appendChild(el('span', 'tm-k', label)); p.appendChild(typeof text === 'string' ? el('span', 'tm-v', text) : text); out.appendChild(p); }
      function openSection(id) {
        var map = {}; d.sections.forEach(function (s) { map[s.id] = s.u; });
        if (map[id]) { line(t.opened + ' ' + id + '…'); D.go(map[id]); return true; }
        if (id === 'terminal') { line(t.opened + ' ' + id + '…'); return true; }
        if (['notes', 'photos', 'mail'].indexOf(id) > -1) { line(t.opened + ' ' + id + '…'); D.openVirtual(id); return true; }
        return false;
      }
      var CMD = {
        help: function () { t.help.forEach(function (h) { dd(h[0], h[1]); }); dd('uname -a', lang === 'tr' ? 'çekirdek (henüz yok)' : 'kernel (not yet)'); },
        uname: function (a) { line(a && a[0] === '-a' ? 'BerkayOS 1.0 sonnet-5.5 web-desktop #1 ' + new Date().toISOString().slice(0, 10) + ' (kernel: ' + (lang === 'tr' ? 'henüz yok' : 'not written yet') + ')' : 'BerkayOS'); },
        about: function () { line(d.about); },
        whoami: function () { line('guest'); },
        experience: function () { d.cv.experience.forEach(function (i) { dd(i.d, i.r + (i.o ? ' @ ' + i.o : '')); }); },
        education: function () { d.cv.education.forEach(function (i) { dd(i.d, i.r + (i.o ? ' @ ' + i.o : '')); }); },
        projects: function () { d.projects.forEach(function (p) { var s = el('span', 'tm-v'); s.appendChild(link(p.n, p.u, true)); s.appendChild(document.createTextNode('  ' + p.d)); dd('▸', s); }); },
        blog: function () { d.posts.slice(0, 6).forEach(function (p) { var s = el('span', 'tm-v'); s.appendChild(link(p.t, p.u, true)); dd(p.d, s); }); },
        skills: function () { d.focus.forEach(function (f) { line('• ' + f); }); },
        contact: function () {
          dd('phone', link(c.show, 'tel:' + c.tel)); dd('email', link(c.mail, 'mailto:' + c.mail));
          dd('linkedin', link(c.linkedin.replace('https://www.', ''), c.linkedin, true)); dd('github', link(c.github.replace('https://', ''), c.github, true)); dd('web', link(c.site.replace('https://', ''), c.site, true));
        },
        open: function (a) { if (!a[0]) { line(t.usage + ' open <name>'); return; } if (!openSection(a[0].toLowerCase())) line(t.badOpen); },
        theme: function (a) { var id = THEME_ALIAS[(a[0] || '').toLowerCase()]; if (!id) { line(t.badTheme); return; } D.setTheme(id); line(t.themeSet + ' ' + a[0].toLowerCase()); },
        wallpaper: function (a) { if (!setWall((a[0] || '').toLowerCase())) { line(t.badWall); return; } line(t.wallSet + ' ' + a[0].toLowerCase()); },
        lang: function (a) { var l = (a[0] || '').toLowerCase(); if (l !== 'en' && l !== 'tr') { line(t.usage + ' lang <en|tr>'); return; } if (l === d.ui.lang) { line(l); return; } line(t.langSwitch); location.href = D.langHref(); },
        lock: function () { setTimeout(function () { showLock(true); }, 120); },
        ls: function () { line(t.files.join('   ')); },
        cat: function (a) {
          var f = (a[0] || '').replace(/^\.\//, '');
          if (!f) { line(t.usage + ' cat <file>'); return; }
          if (f === 'about.txt') CMD.about(); else if (f === 'contact.txt') CMD.contact(); else if (f === 'cv.txt') CMD.experience();
          else if (f === 'projects' || f === 'projects/') CMD.projects(); else if (f === 'blog' || f === 'blog/') CMD.blog();
          else line(t.noFile + ' ' + f);
        },
        date: function () { line(new Date().toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'full', timeStyle: 'medium' })); },
        echo: function (a) { line(a.join(' ')); },
        history: function () { hist.forEach(function (h, i) { line(String(i + 1).padStart(3, ' ') + '  ' + h); }); },
        clear: function () { out.textContent = ''; },
        hello: function () { line(t.hello); },
        exit: function () { line(t.exit); setTimeout(function () { D.closeWin('terminal'); }, 350); },
        neofetch: function () {
          var n = t.neofetch, th = root.getAttribute('data-theme');
          var art = el('pre', 'tm-art', '  ___  ___ \n | _ )/ _ \\\n | _ \\ V / \n |___/\\_/  ');
          var box = el('div', 'tm-nf'); box.appendChild(art);
          var rows = el('div', 'tm-rows');
          [[n[0], ''], [n[1], n[2]], [n[3], n[4]], [n[5], n[6]], [n[7], n[8]], [n[9], th]].forEach(function (r, i) { var p = el('div'); if (i === 0) { p.appendChild(el('b', null, r[0])); } else { p.appendChild(el('b', null, r[0] + ': ')); p.appendChild(document.createTextNode(r[1])); } rows.appendChild(p); });
          box.appendChild(rows); out.appendChild(box);
        },
        sudo: function (a) {
          if (a.join(' ').toLowerCase().indexOf('hire') > -1) {
            t.sudo.slice(0, 2).forEach(function (s, i) { setTimeout(function () { line(s); out.scrollTop = out.scrollHeight; }, i * 420); });
            setTimeout(function () { line(t.sudo[2]); D.openVirtual('mail'); }, 1100);
          } else line(t.root);
        }
      };
      CMD.cowsay = function (a) { line(cowsay(a.join(' '))); };
      CMD.matrix = function () { line(t.matrixMsg); matrixRain(out, function () { D.setTheme('matrix'); line(t.themeSet + ' matrix'); pad(); out.scrollTop = out.scrollHeight; }); };
      CMD.snake = function () {
        input.disabled = true; line(t.snakeHint);
        snake(out, function () { out.scrollTop = out.scrollHeight; }, function (score) { input.disabled = false; line('game over. score: ' + score); pad(); out.scrollTop = out.scrollHeight; if (D.wide.matches) input.focus({ preventScroll: true }); });
      };
      CMD.hi = CMD.hello; CMD.dir = CMD.ls; CMD['?'] = CMD.help; CMD.resume = CMD.experience; CMD.cv = CMD.experience;
      var NAMES = Object.keys(CMD).filter(function (k) { return k !== '?' && k !== 'hi' && k !== 'dir'; });
      function run(raw) {
        var echoLine = line(); echoLine.appendChild(el('span', 'tm-p', t.prompt + ' ~ %')); echoLine.appendChild(document.createTextNode(' ' + raw));
        var parts = raw.trim().split(/\s+/).filter(Boolean); if (!parts.length) return;
        if (hist[hist.length - 1] !== raw.trim()) hist.push(raw.trim()); hi = hist.length;
        var name = parts[0].toLowerCase();
        if (CMD[name]) CMD[name](parts.slice(1)); else { line(t.unknown + ' ' + parts[0]); line(t.tryHelp); }
        pad(); out.scrollTop = out.scrollHeight;
      }
      form.addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; run(v); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp') { e.preventDefault(); if (hi > 0) { hi--; input.value = hist[hi]; } }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (hi < hist.length - 1) { hi++; input.value = hist[hi]; } else { hi = hist.length; input.value = ''; } }
        else if (e.key === 'Tab') { e.preventDefault(); var v = input.value.trim().toLowerCase(); if (!v || v.indexOf(' ') > -1) return; var m = NAMES.filter(function (n) { return n.indexOf(v) === 0; }); if (m.length === 1) input.value = m[0] + ' '; else if (m.length > 1) line(m.join('   ')); }
        else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); CMD.clear(); }
        else if (e.key === 'Escape') { e.stopPropagation(); }
      });
      main.addEventListener('click', function (e) { if (!e.target.closest('a') && !window.getSelection().toString()) input.focus({ preventScroll: true }); });
      line(t.welcome); line(t.tryHelp); pad();
    }
  };

  /* ---------- Notes ---------- */
  D.apps.notes = {
    build: function (main, d) {
      var n = d.ui.notes, posts = d.posts, cats = [];
      posts.forEach(function (p) { if (cats.indexOf(p.c) < 0) cats.push(p.c); });
      main.classList.add('nt');
      main.innerHTML = '<div class="nt-list"><div class="nt-hd"><h2></h2><div class="nt-chips" role="group"></div></div><ul class="nt-ul" role="list"></ul></div><article class="nt-detail" aria-live="polite"><button type="button" class="nt-back"></button><div class="nt-body"></div></article>';
      main.querySelector('h2').textContent = n.all + ' · ' + posts.length;
      var ul = main.querySelector('.nt-ul'), chips = main.querySelector('.nt-chips'), body = main.querySelector('.nt-body'), cur = 'all', sel = -1;
      main.querySelector('.nt-back').textContent = '‹ ' + n.back;
      main.querySelector('.nt-back').addEventListener('click', function () { main.classList.remove('is-detail'); });
      function show(i) {
        sel = i; var p = posts[i]; main.classList.add('is-detail');
        ul.querySelectorAll('li').forEach(function (li) { li.classList.toggle('on', +li.getAttribute('data-i') === i); });
        body.textContent = '';
        body.appendChild(el('p', 'nt-meta', p.d + ' · ' + p.c));
        body.appendChild(el('h3', null, p.t));
        if (p.i) { var im = el('img'); im.src = p.i; im.alt = ''; im.width = 560; im.height = 280; body.appendChild(im); }
        body.appendChild(el('p', 'nt-ex', p.e));
        var a = link(n.read + ' ↗', p.u, true); a.className = 'btn'; body.appendChild(a);
      }
      function draw() {
        ul.textContent = ''; var first = -1;
        posts.forEach(function (p, i) {
          if (cur !== 'all' && p.c !== cur) return; if (first < 0) first = i;
          var li = el('li'); li.setAttribute('data-i', i); var b = el('button'); b.type = 'button';
          b.appendChild(el('b', null, p.t)); b.appendChild(el('span', null, p.d + '  ' + p.e));
          b.addEventListener('click', function () { show(i); }); li.appendChild(b); ul.appendChild(li);
        });
        return first;
      }
      [['all', n.all]].concat(cats.map(function (c) { return [c, c]; })).forEach(function (c) {
        var b = el('button', null, c[1]); b.type = 'button'; b.setAttribute('aria-pressed', c[0] === 'all' ? 'true' : 'false');
        b.addEventListener('click', function () { cur = c[0]; chips.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); draw(); ul.scrollTop = 0; });
        chips.appendChild(b);
      });
      var f = draw();
      if (D.wide.matches && f > -1) { show(f); main.classList.remove('is-detail'); } else body.appendChild(el('p', 'nt-empty', n.pick));
      if (D.wide.matches) main.classList.remove('is-detail');
    }
  };

  /* ---------- Photos ---------- */
  D.apps.photos = {
    build: function (main, d) {
      var ph = d.photos, uiP = d.ui.photos, cur = 'all';
      main.classList.add('ph');
      main.innerHTML = '<div class="ph-bar" role="group"></div><ul class="ph-grid" role="list"></ul>';
      var bar = main.querySelector('.ph-bar'), grid = main.querySelector('.ph-grid');
      var shown = [];
      ph.items.forEach(function (it, i) {
        var li = el('li'); li.setAttribute('data-c', it.c); var b = el('button'); b.type = 'button'; b.setAttribute('aria-label', it.t);
        var im = el('img'); im.src = it.i; im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.width = 300; im.height = 200; b.appendChild(im); b.appendChild(el('span', null, it.t));
        b.addEventListener('click', function () {
          var vis = ph.items.filter(function (x) { return cur === 'all' || x.c === cur; });
          openQL(vis.map(function (x) { return { src: x.i, title: x.t, sub: x.cl, href: x.u }; }), vis.indexOf(it));
        });
        li.appendChild(b); grid.appendChild(li);
      });
      ph.cats.forEach(function (c) {
        var b = el('button', null, c.l); b.type = 'button'; b.setAttribute('aria-pressed', c.id === 'all' ? 'true' : 'false');
        b.addEventListener('click', function () {
          cur = c.id; bar.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          grid.querySelectorAll('li').forEach(function (li) { li.hidden = !(cur === 'all' || li.getAttribute('data-c') === cur); });
          main.scrollTop = 0;
        });
        bar.appendChild(b);
      });
    }
  };

  /* ---------- Mail ---------- */
  D.apps.mail = {
    focus: function (w) { if (D.wide.matches) { var i = w.querySelector('input[name="email"]'); if (i) i.focus({ preventScroll: true }); } },
    build: function (main, d) {
      var m = d.ui.mail, c = d.contact;
      main.classList.add('ml');
      main.innerHTML = '<form class="ml-f" novalidate>' +
        '<div class="ml-to"><span>' + m.to + '</span><b></b><button type="button" class="ml-copy"></button></div>' +
        '<label><span>' + m.name + '</span><input name="name" type="text" autocomplete="name"></label>' +
        '<label><span>' + m.email + '</span><input name="email" type="email" autocomplete="email" inputmode="email" required></label>' +
        '<label><span>' + m.subject + '</span><input name="subject" type="text"></label>' +
        '<label class="ml-msg"><span>' + m.message + '</span><textarea name="message" rows="7" required></textarea></label>' +
        '<p class="ml-st" role="status" aria-live="polite"></p>' +
        '<div class="ml-act"><button type="submit" class="btn"></button><a class="ml-call"></a></div></form>';
      var f = main.querySelector('form'), st = main.querySelector('.ml-st'), send = f.querySelector('[type=submit]');
      main.querySelector('.ml-to b').textContent = c.mail;
      var cp = main.querySelector('.ml-copy'); cp.textContent = m.copy;
      cp.addEventListener('click', function () { var done = function () { cp.textContent = m.copied; setTimeout(function () { cp.textContent = m.copy; }, 1600); }; if (navigator.clipboard) navigator.clipboard.writeText(c.mail).then(done, done); else done(); });
      send.textContent = m.send;
      var vc = el('a', 'ml-call', '+ ' + d.ui.addContact); vc.href = base + '/berkay-vuran.vcf'; vc.download = 'berkay-vuran.vcf'; main.querySelector('.ml-act').appendChild(vc);
      var call = main.querySelector('.ml-call'); call.href = 'tel:' + c.tel; call.textContent = m.or + ': ' + c.show;
      f.elements.subject.placeholder = m.subjectDefault;
      D._mailApply = function () { if (!D.mailDraft) return; f.elements.subject.value = D.mailDraft.subject || ''; f.elements.message.value = D.mailDraft.message || ''; D.mailDraft = null; f.elements.name.focus({ preventScroll: true }); };
      D._mailApply();
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = f.elements.name.value.trim(), email = f.elements.email.value.trim(), msg = f.elements.message.value.trim(), subj = f.elements.subject.value.trim() || m.subjectDefault;
        if (!/^\S+@\S+\.\S+$/.test(email) || !msg) { st.textContent = m.required; st.className = 'ml-st err'; (msg ? f.elements.email : f.elements.message).focus(); return; }
        st.className = 'ml-st';
        if (d.form) {
          send.disabled = true; st.textContent = m.sending;
          fetch(d.form, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ name: name, email: email, _replyto: email, subject: subj, message: msg }) })
            .then(function (r) { if (!r.ok) throw new Error(r.status); st.textContent = m.sent; st.className = 'ml-st ok'; f.reset(); })
            .catch(function () { st.className = 'ml-st err'; st.textContent = m.failed + ' ' + c.mail; })
            .then(function () { send.disabled = false; });
          return;
        }
        var bodyTxt = msg + (name || email ? '\n\n' + (name ? name + '\n' : '') + email : '');
        var q = encodeURIComponent(subj), bd = encodeURIComponent(bodyTxt), to = encodeURIComponent(c.mail);
        var gmail = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + to + '&su=' + q + '&body=' + bd;
        var outlook = 'https://outlook.live.com/mail/0/deeplink/compose?to=' + to + '&subject=' + q + '&body=' + bd;
        var mailto = 'mailto:' + c.mail + '?subject=' + q + '&body=' + bd;
        st.textContent = m.opening + ' ';
        [['Gmail', gmail, 1], ['Outlook', outlook, 1], [m.mailApp, mailto, 0]].forEach(function (x, i) {
          if (i) st.appendChild(document.createTextNode(' · '));
          var a = link(x[0], x[1], x[2]); st.appendChild(a);
        });
        st.appendChild(document.createTextNode(' · '));
        var cb = el('button', 'ml-copy', m.copyMsg); cb.type = 'button';
        cb.addEventListener('click', function () { var t = subj + '\n\n' + bodyTxt, done = function () { cb.textContent = m.copied; }; if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, done); else done(); });
        st.appendChild(cb);
        /* desktop: webmail is the safe default (many computers have no mail app); phones: native mail app */
        if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) window.open(gmail, '_blank', 'noopener'); else location.href = mailto;
      });
    }
  };

  /* ---------- Finder ---------- */
  var FILE_ICON = {
    pdf: '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M6 4a4 4 0 0 1 4-4h20l12 12v40a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#fff" stroke="none"/><path d="M30 0l12 12H34a4 4 0 0 1-4-4z" fill="#d9dce3" stroke="none"/><rect x="6" y="30" width="36" height="14" rx="3" fill="#FF3B30" stroke="none"/><text x="24" y="40.5" text-anchor="middle" font-size="9" font-weight="700" fill="#fff" stroke="none" font-family="-apple-system,Poppins,sans-serif">PDF</text></svg>',
    vcf: '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M6 4a4 4 0 0 1 4-4h20l12 12v40a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#fff" stroke="none"/><path d="M30 0l12 12H34a4 4 0 0 1-4-4z" fill="#d9dce3" stroke="none"/><circle cx="24" cy="26" r="5.5" fill="#0A84FF" stroke="none"/><path d="M13.5 46c0-6 4.7-9.5 10.5-9.5S34.500 40 34.500 46z" fill="#0A84FF" stroke="none"/></svg>'
  };
  D.apps.finder = {
    build: function (main, d) {
      var f = d.ui.finder, files = d.files, folder = 'all', sel = -1;
      main.classList.add('fd');
      main.innerHTML = '<nav class="fd-side" aria-label="' + f.fav + '"><p class="fd-h">' + f.fav + '</p><ul role="list"></ul></nav><div class="fd-main"><div class="fd-bar"><span class="fd-sel"></span><span class="fd-act"></span></div><ul class="fd-grid" role="list"></ul></div>';
      var side = main.querySelector('.fd-side ul'), grid = main.querySelector('.fd-grid'), bar = main.querySelector('.fd-bar'), act = bar.querySelector('.fd-act'), selT = bar.querySelector('.fd-sel');
      var order = ['all', 'documents', 'certificates', 'pictures'];
      order.forEach(function (id) {
        var li = el('li'), b = el('button', null, id === 'all' ? f.all : f.folders[id]); b.type = 'button'; b.setAttribute('aria-pressed', id === 'all' ? 'true' : 'false'); b.setAttribute('data-f', id);
        b.addEventListener('click', function () { folder = id; side.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); draw(); });
        li.appendChild(b); side.appendChild(li);
      });
      var touch = window.matchMedia('(hover:none)').matches;
      function visible() { return files.filter(function (x) { return folder === 'all' || x.f === folder; }); }
      function openFile(x) {
        if (x.k === 'img') { var imgs = visible().filter(function (y) { return y.k === 'img'; }); openQL(imgs.map(function (y) { return { src: y.u, title: y.n, sub: y.sz, href: y.u }; }), imgs.indexOf(x)); }
        else if (x.dl) { var a = el('a'); a.href = x.u; a.download = x.n; document.body.appendChild(a); a.click(); a.remove(); }
        else window.open(x.u, '_blank', 'noopener');
      }
      function select(i) {
        sel = i; var v = visible(), x = v[i];
        grid.querySelectorAll('.fd-i').forEach(function (b, k) { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
        act.textContent = ''; selT.textContent = x ? x.n + ' · ' + x.sz : v.length + ' ' + f.items;
        if (x) {
          var o = el('button', 'fd-btn', f.open); o.type = 'button'; o.addEventListener('click', function () { openFile(x); });
          var dl = el('a', 'fd-btn', f.download); dl.href = x.u; dl.download = x.n; act.appendChild(o); act.appendChild(dl);
        }
      }
      function draw() {
        grid.textContent = ''; var v = visible();
        if (!v.length) { grid.appendChild(el('li', 'fd-empty', f.empty)); }
        v.forEach(function (x, i) {
          var li = el('li'), b = el('button', 'fd-i'); b.type = 'button'; b.setAttribute('aria-selected', 'false');
          var ic = el('span', 'fd-ic');
          if (x.k === 'img') { var im = el('img'); im.src = x.u; im.alt = ''; im.loading = 'lazy'; im.width = 64; im.height = 64; ic.appendChild(im); ic.classList.add('is-img'); } else ic.innerHTML = FILE_ICON[x.k] || FILE_ICON.pdf;
          b.appendChild(ic); b.appendChild(el('span', 'fd-n', x.n));
          b.addEventListener('click', function () { select(i); if (touch) openFile(x); });
          b.addEventListener('dblclick', function () { openFile(x); });
          b.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); openFile(x); } else if (e.key === ' ' && x.k === 'img') { e.preventDefault(); e.stopPropagation(); openFile(x); } });
          li.appendChild(b); grid.appendChild(li);
        });
        select(-1);
      }
      draw();
    }
  };

  /* ---------- Keyboard Shortcuts app: the list, and one switch for all of them ---------- */
  D.apps.shortcuts = {
    build: function (main, d) {
      var t = d.ui.sc, mac = /Mac|iPhone|iPad/.test(navigator.platform), C = mac ? '⌃' : 'Ctrl', A = mac ? '⌥' : 'Alt', M = mac ? '⌘' : 'Ctrl';
      main.classList.add('st', 'kbapp');
      var top = el('section', 'st-g sc-master'), tul = el('ul'); top.appendChild(tul); main.appendChild(top);
      var li = el('li'), r = el('div', 'st-r'), lab = el('span', 'st-l'); lab.appendChild(el('b', null, t.master)); lab.appendChild(el('small', 'sc-sub', t.masterSub));
      var sw = el('button', 'st-switch'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', t.master); sw.appendChild(el('i'));
      r.appendChild(lab); r.appendChild(sw); li.appendChild(r); tul.appendChild(li);
      var groups = [
        [t.g1, [[t.search, [[M, 'K'], ['/']]], [t.help, [['?']]], [t.mc, [['F3'], [C, '↑']]], [t.sw, [[A, 'Tab']]]]],
        [t.g2, [[t.left, [[C, A, '←']]], [t.right, [[C, A, '→']]], [t.center, [[C, A, '↩']]], [t.fill, [[C, A, '↑']]], [t.close, [['Esc']]]]],
        [t.g3, [[t.ql, [['Space']]], [t.konami, [['↑ ↑ ↓ ↓ ← → ← → B A']]]]]
      ], body = el('div', 'sc-body'); main.appendChild(body);
      groups.forEach(function (g) {
        var sec = el('section', 'st-g'); sec.appendChild(el('h3', null, g[0])); var ul = el('ul'); ul.setAttribute('role', 'list'); sec.appendChild(ul);
        g[1].forEach(function (x) {
          var li2 = el('li'), r2 = el('div', 'st-r'); r2.appendChild(el('span', 'st-l', x[0]));
          var kb = el('span', 'kbs'); x[1].forEach(function (combo, i) { if (i) kb.appendChild(el('em', null, '/')); var grp = el('span', 'kbg'); combo.forEach(function (k) { grp.appendChild(el('kbd', null, k)); }); kb.appendChild(grp); });
          r2.appendChild(kb); li2.appendChild(r2); ul.appendChild(li2);
        });
        body.appendChild(sec);
      });
      body.appendChild(el('p', 'st-foot sc-note', t.note));
      var offNote = el('p', 'st-foot sc-offnote', t.off); main.insertBefore(offNote, body);
      function paint() { var on = D.keys.on(); sw.setAttribute('aria-checked', on ? 'true' : 'false'); main.classList.toggle('sc-off', !on); offNote.hidden = on; }
      sw.addEventListener('click', function () { D.keys.set(!D.keys.on()); paint(); });
      document.addEventListener('desk:keys', paint); paint();
    }
  };
  /* "?" opens the list from anywhere (when shortcuts are on) */
  document.addEventListener('keydown', function (e) {
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || !D.keys.on() || !D.wide.matches) return;
    var t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    e.preventDefault(); D.openVirtual('shortcuts').catch(function () {});
  });

  /* ---------- Ask (answers from the site's own data; ranked with a tiny TF-IDF, no model, no network) ---------- */
  var STOP = ' the a an is are of to and in on for it he his him she her me my you your do does did what which when how can i we they this that be as at by with about tell show give has have had was were been would could should some any list many please goster listele soyle bana misin bu bir ve mi mu de da ne kim hangi nasil icin ile var ' ;
  var MORE = ' more next another continue go on daha fazla devam baska diger sonraki ';
  function nrm(s) { return String(s).toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9\s]/g, ' '); }
  function words(s) { return nrm(s).split(/\s+/).filter(function (w) { return w && STOP.indexOf(' ' + w + ' ') < 0; }); }
  function near(a, b) {
    if (a === b) return true; var la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, d = 0;
    while (i < la && j < lb) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (la > lb) i++; else if (lb > la) j++; else { i++; j++; } }
    return d + (la - i) + (lb - j) <= 1;
  }
  function buildIndex(d, a) {
    var E = [], topic = {}, df = {};
    d.kb.forEach(function (e) { e.topic = true; E.push(e); if (e.id) topic[e.id] = e; });
    function wl(id) { return topic[id] && topic[id].l && topic[id].l[0] ? [topic[id].l[0]] : []; }
    function cut(t, n) { t = t || ''; return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; }
    d.projects.forEach(function (p) { E.push({ title: p.n, k: p.n + ' ' + p.d, a: p.n + ': ' + p.d, l: [{ t: a.open, u: p.u, e: 1 }].concat(wl('projects')) }); });
    d.cv.experience.forEach(function (x) { E.push({ title: x.o || x.r, k: x.r + ' ' + x.o + ' ' + x.d, a: x.d + ': ' + x.r + (x.o ? ' @ ' + x.o : ''), l: wl('exp') }); });
    d.cv.education.forEach(function (x) { E.push({ title: x.o || x.r, k: x.r + ' ' + x.o + ' ' + x.d, a: x.d + ': ' + x.r + (x.o ? ' @ ' + x.o : ''), l: wl('edu') }); });
    d.photos.items.filter(function (it) { return it.c === 'certifications'; }).forEach(function (it) { E.push({ title: it.t, k: it.t + ' certificate certification', a: it.t, l: [{ t: a.open, u: it.u, e: 1 }].concat(wl('certs')) }); });
    d.posts.forEach(function (p) { E.push({ title: p.t, k: p.t + ' ' + p.c + ' ' + (p.e || ''), a: p.d + ': ' + p.t + (p.e ? '\n' + cut(p.e, 170) : ''), l: [{ t: a.read, u: p.u, e: 1 }].concat(wl('blog')) }); });
    var byCat = {}; d.posts.forEach(function (p) { (byCat[p.c] = byCat[p.c] || []).push(p); });
    Object.keys(byCat).forEach(function (c) { var ps = byCat[c]; E.push({ title: c, k: c + ' ' + (d.ui.lang === 'tr' ? 'kategori konu yazi yazdi' : 'category topic posts written wrote about'), a: ps.length + (d.ui.lang === 'tr' ? ' yazı, son üçü:\n' : ' posts, latest:\n') + ps.slice(0, 3).map(function (p) { return p.d + ': ' + p.t; }).join('\n'), l: wl('blog') }); });
    E.forEach(function (e) {
      e._k = words(e.k); e._t = words(e.title || '');
      var seen = {}; e._k.concat(e._t).forEach(function (w) { if (!seen[w]) { seen[w] = 1; df[w] = (df[w] || 0) + 1; } });
    });
    return { E: E, df: df, N: E.length, lists: {
      projects: d.projects.map(function (p) { return p.n + ': ' + cut(p.d, 90); }),
      blog: d.posts.map(function (p) { return p.d + ': ' + p.t; }),
      certs: d.photos.items.filter(function (it) { return it.c === 'certifications'; }).map(function (it) { return it.t; })
    } };
  }
  /* one-word queries that always mean a whole topic, never one article or job */
  var HOT = { contact: ' contact iletisim phone telefon email eposta ', projects: ' projects project products urunler projeler proje urun ', blog: ' blog writing yazilar yazi articles ', certs: ' certificates certification sertifikalar sertifika ', refs: ' references referanslar referans ', exp: ' experience deneyim career kariyer ', edu: ' education egitim ', cv: ' cv resume ozgecmis ', who: ' about hakkinda ', now: ' now simdi ' };
  var SMALL = { hi: 1, thanks: 1, bye: 1, help: 1 };
  function rank(ix, q) {
    var qs = words(q); if (!qs.length) return [];
    return ix.E.map(function (e) {
      var sc = 0, hit = 0;
      qs.forEach(function (t) {
        var best = 0;
        function scan(list, mult) {
          for (var i = 0; i < list.length; i++) {
            var w = list[i], m = 0;
            if (w === t) m = 1; else if ((t.length > 3 && w.indexOf(t) === 0) || (w.length > 3 && t.indexOf(w) === 0)) m = 0.6; else if (t.length > 4 && w.length > 4 && near(w, t)) m = 0.55;
            if (m) { var v = m * mult * Math.log(1 + ix.N / (ix.df[w] || 1)); if (v > best) best = v; }
          }
        }
        scan(e._k, 1); scan(e._t, 1.5);
        if (best) { sc += best; hit++; }
      });
      var cov = hit / qs.length;
      var ex = e.topic && HOT[e.id] && qs.every(function (t) { return HOT[e.id].indexOf(' ' + t + ' ') >= 0; });
      return { e: e, s: sc * (0.4 + 0.6 * cov) * (e.topic ? (SMALL[e.id] ? 2.5 : ex ? 2 : 1.1) : 1), cov: cov };
    }).filter(function (r) { return r.s > 0; }).sort(function (x, y) { return y.s - x.s; });
  }
  D.apps.ask = {
    focus: function (w) { if (D.wide.matches) { var i = w.querySelector('.as-in input'); if (i) i.focus({ preventScroll: true }); } },
    build: function (main, d) {
      var a = d.ui.ask, ix = buildIndex(d, a), asked = {}, last = null, PAGE = 5;
      var pool = a.chips.concat(a.chips2 || []);
      main.classList.add('as');
      main.innerHTML = '<div class="as-log" role="log" aria-live="polite"></div><div class="as-chips"></div><form class="as-in" autocomplete="off"><button type="button" class="as-clear" aria-label="' + a.clear + '" title="' + a.clear + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg></button><input type="text" aria-label="' + a.ph + '" placeholder="' + a.ph + '" enterkeyhint="send" maxlength="200"><button type="submit" class="btn">' + a.send + '</button></form>';
      var log = main.querySelector('.as-log'), chips = main.querySelector('.as-chips'), form = main.querySelector('form'), input = form.querySelector('input');
      function bubble(cls, node) { var b = el('div', 'as-b ' + cls); if (typeof node === 'string') b.textContent = node; else b.appendChild(node); log.appendChild(b); log.scrollTop = log.scrollHeight; return b; }
      function linkNode(l) {
        if (l.u === '#mail') { var m = el('button', 'as-l', l.t); m.type = 'button'; m.addEventListener('click', function () { D.openVirtual('mail'); }); return m; }
        var x = el('a', 'as-l', l.t); x.href = l.u; if (l.e) { x.target = '_blank'; x.rel = 'noopener noreferrer'; } else if (/^\//.test(l.u)) x.setAttribute('data-app', (D.slugOf(l.u) || '') === '' ? 'home' : D.slugOf(l.u));
        return x;
      }
      function paras(box, text) { String(text).split('\n').forEach(function (ln) { box.appendChild(el('p', null, ln)); }); }
      function chipBtn(label, fn) { var b = el('button', 'as-chip', label); b.type = 'button'; b.addEventListener('click', fn); return b; }
      function refreshChips() {
        chips.textContent = '';
        pool.filter(function (c) { return !asked[nrm(c)]; }).slice(0, 5).forEach(function (c) { chips.appendChild(chipBtn(c, function () { ask(c); })); });
      }
      function moreBtn(id, state) {
        var b = el('button', 'as-l', a.more); b.type = 'button';
        b.addEventListener('click', function () { b.remove(); page(id, state); });
        return b;
      }
      function page(id, state) {
        var list = ix.lists[id], box = el('div'), chunk = list.slice(state.i, state.i + PAGE);
        chunk.forEach(function (t) { box.appendChild(el('p', null, '• ' + t)); });
        state.i += PAGE;
        if (state.i < list.length) { var row = el('div', 'as-row'); row.appendChild(moreBtn(id, state)); box.appendChild(row); }
        bubble('bot', box);
      }
      var fb = d.ui.askfb;
      function reportBtn(q, label) {
        var b = el('button', 'as-l', label); b.type = 'button';
        b.addEventListener('click', function () { D.mailDraft = { subject: fb.subject, message: fb.msg + '\n"' + q + '"\n\n' }; D.openVirtual('mail').then(function () { if (D._mailApply) D._mailApply(); }).catch(function () {}); });
        return b;
      }
      function feedback(box, q) {
        var row = el('div', 'as-fb'), ok = el('button', 'as-fbb', '👍 ' + fb.ok), bad = el('button', 'as-fbb', '👎 ' + fb.bad); ok.type = bad.type = 'button';
        ok.addEventListener('click', function () { row.textContent = fb.thanks; });
        bad.addEventListener('click', function () { row.textContent = ''; row.appendChild(document.createTextNode(fb.thanks + ' ')); row.appendChild(reportBtn(q, fb.report)); });
        row.appendChild(ok); row.appendChild(bad); box.appendChild(row);
      }
      function reply(r, q) {
        var box = el('div');
        if (r.length && r[0].cov >= 0.5 && (r[0].s >= 1.6 || (r[0].e.topic && r[0].cov === 1 && r[0].s >= 0.9))) {
          var e = r[0].e; last = e; paras(box, e.a);
          var row = el('div', 'as-row');
          (e.l || []).forEach(function (l) { row.appendChild(linkNode(l)); });
          if (e.id && ix.lists[e.id]) row.appendChild(moreBtn(e.id, { i: 0 }));
          if (row.childNodes.length) box.appendChild(row);
          var alt = e.topic ? [] : r.slice(1).filter(function (x) { return !x.e.topic && x.e.title && x.e !== e && x.s >= r[0].s * 0.55; }).slice(0, 2);
          if (q) feedback(box, q);
          if (alt.length) { var ar = el('div', 'as-row'); ar.appendChild(el('span', 'as-note', a.alsoSee)); alt.forEach(function (x) { ar.appendChild(chipBtn(x.e.title, function () { ask(x.e.title); })); }); box.appendChild(ar); }
        } else {
          last = null; paras(box, a.fallback);
          var sug = r.filter(function (x) { return !x.e.topic && x.e.title; }).slice(0, 3);
          var row2 = el('div', 'as-row');
          if (sug.length) { box.appendChild(el('p', 'as-note', a.didYou)); sug.forEach(function (x) { row2.appendChild(chipBtn(cutLabel(x.e.title), function () { ask(x.e.title); })); }); }
          row2.appendChild(reportBtn(q || '', fb.report)); box.appendChild(row2);
        }
        bubble('bot', box);
      }
      function cutLabel(t) { return t.length > 44 ? t.slice(0, 42) + '…' : t; }
      function ask(q) {
        q = q.trim(); if (!q) return;
        asked[nrm(q)] = 1; bubble('me', q); refreshChips();
        var qw = nrm(q).split(/\s+/).filter(Boolean), isMore = qw.length && qw.every(function (w) { return MORE.indexOf(' ' + w + ' ') >= 0; });
        var typing = el('span', 'as-typing'); typing.innerHTML = '<i></i><i></i><i></i>';
        var tb = bubble('bot', typing);
        setTimeout(function () {
          tb.remove();
          if (isMore && last && last.id && ix.lists[last.id]) { page(last.id, last._st || (last._st = { i: 0 })); return; }
          if (isMore) { reply(rank(ix, 'help')); return; }
          reply(rank(ix, q), q);
        }, 280 + Math.min(420, q.length * 10));
      }
      function start() { log.textContent = ''; asked = {}; last = null; bubble('bot', a.hello); refreshChips(); }
      start();
      form.addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; ask(v); });
      main.querySelector('.as-clear').addEventListener('click', function () { start(); input.focus({ preventScroll: true }); });
    }
  };

  /* ---------- Mission Control + app switcher ---------- */
  var TILE_CLASS = { about: 'c-about', cv: 'c-cv', references: 'c-references', showcase: 'c-showcase', blog: 'c-blog', builder: 'c-builder', terminal: 'c-terminal', notes: 'c-notes', photos: 'c-photos', mail: 'c-mail', finder: 'c-finder', ask: 'c-ask', settings: 'c-settings', shortcuts: 'c-settings', sysinfo: 'c-settings', calculator: 'c-calculator', clock: 'c-clock', calendar: 'c-calendar', monitor: 'c-monitor', music: 'c-music', reminders: 'c-reminders', preview: 'c-preview', board: 'c-board', mines: 'c-mines' };
  var mcEl = null;
  function closeMC() { if (mcEl) { mcEl.remove(); mcEl = null; } }
  function openMC() {
    D.data().then(function (d) {
      closeAll(); closeMC(); var m = d.ui.mc, list = D.list().sort(function (x, y) { return y.z - x.z; });
      mcEl = el('div', 'mc'); mcEl.setAttribute('role', 'dialog'); mcEl.setAttribute('aria-modal', 'true'); mcEl.setAttribute('aria-label', m.title);
      var head = el('div', 'mc-h'); head.appendChild(el('strong', null, m.title)); head.appendChild(el('span', null, m.hint)); mcEl.appendChild(head);
      var grid = el('div', 'mc-grid');
      if (!list.length) grid.appendChild(el('p', 'mc-none', m.none));
      list.forEach(function (w) {
        var c = el('div', 'mc-card' + (w.min ? ' is-min' : '') + (w.active ? ' on' : '')), b = el('button', 'mc-open'); b.type = 'button';
        var t = el('span', 'tile ' + (TILE_CLASS[w.slug] || '')); var src = document.querySelector('.dock .' + (TILE_CLASS[w.slug] || 'x') + ' .tile, .icons .' + (TILE_CLASS[w.slug] || 'x') + ' .tile'); t.className = 'tile'; if (src) { t.innerHTML = src.innerHTML; t.style.background = getComputedStyle(src).backgroundImage; }
        b.appendChild(t); b.appendChild(el('span', 'mc-t', w.title));
        b.addEventListener('click', function () { closeMC(); if (w.min) { var ww = document.querySelector('.window[data-slug="' + w.slug + '"]'); if (ww) ww.classList.remove('is-min'); } D.focus(w.slug); });
        var x = el('button', 'mc-x', '×'); x.type = 'button'; x.setAttribute('aria-label', m.close); x.addEventListener('click', function () { D.closeWin(w.slug); openMC(); });
        c.appendChild(b); c.appendChild(x); grid.appendChild(c);
      });
      mcEl.appendChild(grid);
      var dk = el('button', 'mc-desk', m.desktop); dk.type = 'button'; dk.addEventListener('click', function () { closeMC(); D.showDesktop(); }); mcEl.appendChild(dk);
      mcEl.addEventListener('click', function (e) { if (e.target === mcEl || e.target === grid) closeMC(); });
      body.appendChild(mcEl); var f = mcEl.querySelector('.mc-open') || dk; f.focus({ preventScroll: true });
    }).catch(function () {});
  }
  D.missionControl = openMC;
  /* Alt+Tab app switcher (Cmd+Tab and Ctrl+Tab belong to the OS/browser) */
  var sw = { el: null, i: 0, list: [] };
  function swDraw() { sw.el.querySelectorAll('.asw-i').forEach(function (n, k) { n.classList.toggle('on', k === sw.i); }); }
  function swEnd(apply) { if (!sw.el) return; var pick = sw.list[sw.i]; sw.el.remove(); sw.el = null; if (apply && pick) { var ww = document.querySelector('.window[data-slug="' + pick.slug + '"]'); if (ww) ww.classList.remove('is-min'); D.focus(pick.slug); } }
  document.addEventListener('keydown', function (e) {
    if (D.keys.on() && (e.key === 'F3' || (e.ctrlKey && !e.altKey && e.key === 'ArrowUp' && !e.shiftKey))) { e.preventDefault(); if (mcEl) closeMC(); else openMC(); return; }
    if (e.key === 'Escape' && mcEl) { e.preventDefault(); e.stopPropagation(); closeMC(); return; }
    if (D.keys.on() && e.altKey && e.key === 'Tab') {
      var list = D.list().sort(function (x, y) { return y.z - x.z; }); if (list.length < 2) return;
      e.preventDefault();
      if (!sw.el) {
        sw.list = list; sw.i = 1; sw.el = el('div', 'asw'); sw.el.setAttribute('aria-hidden', 'true');
        list.forEach(function (w) { var n = el('div', 'asw-i'); var src = document.querySelector('.dock .' + (TILE_CLASS[w.slug] || 'x') + ' .tile, .icons .' + (TILE_CLASS[w.slug] || 'x') + ' .tile'); var t = el('span', 'tile'); if (src) { t.innerHTML = src.innerHTML; t.style.background = getComputedStyle(src).backgroundImage; } n.appendChild(t); n.appendChild(el('b', null, w.title)); sw.el.appendChild(n); });
        body.appendChild(sw.el);
      } else sw.i = (sw.i + (e.shiftKey ? -1 : 1) + sw.list.length) % sw.list.length;
      swDraw();
    }
  }, true);
  document.addEventListener('keyup', function (e) { if (e.key === 'Alt') swEnd(true); });
  window.addEventListener('blur', function () { swEnd(false); });

  /* ---------- screensaver ---------- */
  (function screensaver() {
    var idle = 0, ss = null, LIMIT = 120000, loc = lang === 'tr' ? 'tr-TR' : 'en-GB', tm = 0;
    function show() {
      if (ss || document.hidden || lockEl || (qlEl && !qlEl.hidden) || document.querySelector('.mc, .asw')) { reset(); return; }
      ss = el('div', 'ss'); ss.setAttribute('role', 'dialog'); ss.setAttribute('aria-label', 'Screensaver');
      ss.innerHTML = '<div class="ss-c"><div class="ss-d"></div><div class="ss-t"></div></div>';
      function t() { var n = new Date(); ss.querySelector('.ss-d').textContent = n.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }); ss.querySelector('.ss-t').textContent = n.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }); }
      t(); ss._i = setInterval(t, 5000); body.appendChild(ss);
      var born = Date.now();
      ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) { ss.addEventListener(ev, off, { passive: true }); });
      document.addEventListener('keydown', off, true);
      function off(e) { if (Date.now() - born < 600) return; if (e && e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } clearInterval(ss._i); ss.remove(); ss = null; document.removeEventListener('keydown', off, true); reset(); }
    }
    var last = Date.now();
    function reset() { last = Date.now(); }
    ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) { document.addEventListener(ev, function () { last = Date.now(); }, { passive: true, capture: true }); });
    document.addEventListener('pointermove', function () { last = Date.now(); }, { passive: true, capture: true });
    setInterval(function () { if (!ss && !document.hidden && Date.now() - last > LIMIT) show(); }, 10000);
    D.screensaver = show;
  })();

  /* ---------- wheel anywhere on the home desktop scrolls the widget column ---------- */
  (function homeScroll() {
    var desk = document.querySelector('.desktop'); if (!desk) return;
    desk.addEventListener('wheel', function (e) {
      if (!D.wide.matches || e.ctrlKey || e.defaultPrevented) return;
      var w = document.querySelector('.widgets'); if (!w || w.scrollHeight <= w.clientHeight + 1) return;
      if (e.target.closest('.window, .widgets, .dock, .cal, .cc, .ctx, .spot, .mc')) return;
      w.scrollTop += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY; e.preventDefault();
    }, { passive: false });
  })();

  /* ---------- weather widget (Open-Meteo, no key). Istanbul by default; "use my location" asks the browser ---------- */
  (function weather() {
    var w = document.querySelector('[data-weather]'); if (!w) return;
    var tr = lang === 'tr';
    var W = [[0, '☀️', 'Clear', 'Açık'], [2, '⛅', 'Partly cloudy', 'Parçalı bulutlu'], [3, '☁️', 'Cloudy', 'Bulutlu'], [48, '🌫️', 'Fog', 'Sisli'], [57, '🌦️', 'Drizzle', 'Çiseleme'], [67, '🌧️', 'Rain', 'Yağmurlu'], [77, '🌨️', 'Snow', 'Karlı'], [82, '🌦️', 'Showers', 'Sağanak'], [86, '🌨️', 'Snow showers', 'Kar sağanağı'], [99, '⛈️', 'Thunderstorm', 'Gök gürültülü']];
    var DEF = { lat: 41.0082, lon: 28.9784, city: tr ? 'İstanbul' : 'Istanbul' };
    var loc = null; try { loc = JSON.parse(store.get('wxloc') || 'null'); } catch (e) {}
    var cur = loc && typeof loc.lat === 'number' ? loc : DEF, last = null;
    var btn = el('button', 'wx-loc'); btn.type = 'button'; btn.textContent = '📍 ' + (tr ? 'Konumumu kullan' : 'Use my location'); btn.title = tr ? 'Tarayıcı konum izni ister. Konum yalnızca bu tarayıcıda kalır.' : 'Your browser will ask for permission. Your location stays in this browser.';
    w.appendChild(btn);
    var chip = document.querySelector('.mb-wx'), wp = null, wpBtn = null;
    if (chip) {
      wp = el('div', 'cc mp wxp'); wp.hidden = true; wp.setAttribute('role', 'dialog'); wp.setAttribute('aria-label', chip.getAttribute('aria-label'));
      wp.innerHTML = '<div class="mp-wx"><span class="wx-e" aria-hidden="true"></span><span><b></b><small></small></span></div>'; body.appendChild(wp);
      wpBtn = el('button', 'wx-loc'); wpBtn.type = 'button'; wpBtn.textContent = btn.textContent; wpBtn.title = btn.title; wp.appendChild(wpBtn);
      var wapi = {
        close: function () { wp.hidden = true; chip.setAttribute('aria-expanded', 'false'); },
        open: function () { closeAll(wapi); var r = chip.getBoundingClientRect(); wp.style.right = 'auto'; wp.style.left = Math.max(8, Math.min(r.left, innerWidth - 348)) + 'px'; wp.hidden = false; chip.setAttribute('aria-expanded', 'true'); },
        isOpen: function () { return !wp.hidden; }
      };
      pops.push(wapi);
      chip.addEventListener('click', function (e) { e.stopPropagation(); if (wapi.isOpen()) wapi.close(); else wapi.open(); });
      document.addEventListener('click', function (e) { if (wapi.isOpen() && !e.target.closest('.mp, .mb-wx')) wapi.close(); });
      wpBtn.addEventListener('click', function (e) { e.stopPropagation(); btn.click(); });
    }
    function wrow(c) { for (var i = 0; i < W.length; i++) { if (c <= W[i][0]) return W[i]; } return W[W.length - 1]; }
    var L = tr ? { feels: 'Hissedilen', hum: 'Nem', wind: 'Rüzgar', rain: 'Yağış', uv: 'UV', sun: 'Gün doğumu · batımı', now: 'Şimdi', today: 'Bugün', hi: 'Y', lo: 'D' } : { feels: 'Feels like', hum: 'Humidity', wind: 'Wind', rain: 'Rain chance', uv: 'UV index', sun: 'Sunrise / sunset', now: 'Now', today: 'Today', hi: 'H', lo: 'L' };
    function hhmm(t) { return (t || '').slice(11, 16); }
    function details(d) {
      var c = d.c, h = d.h, dl = d.d, out = '';
      var pill = function (k, v) { return '<div class="wx-s"><small>' + k + '</small><b>' + v + '</b></div>'; };
      out += '<div class="wx-grid">' + pill(L.feels, Math.round(c.apparent_temperature) + '°') + pill(L.hum, Math.round(c.relative_humidity_2m) + '%') + pill(L.wind, Math.round(c.wind_speed_10m) + ' km/h') +
        pill(L.rain, (dl.precipitation_probability_max[0] != null ? dl.precipitation_probability_max[0] : 0) + '%') + pill(L.uv, dl.uv_index_max[0] != null ? Math.round(dl.uv_index_max[0]) : '-') + pill(L.sun, '☀️ ' + hhmm(dl.sunrise[0]) + '  🌙 ' + hhmm(dl.sunset[0])).replace('wx-s', 'wx-s wide') + '</div>';
      var i0 = 0; for (var i = 0; i < h.time.length; i++) { if (h.time[i] >= c.time.slice(0, 13) + ':00') { i0 = i; break; } }
      out += '<div class="wx-hours" role="list">';
      for (var k = 0; k < 10 && i0 + k < h.time.length; k++) { var j = i0 + k; out += '<div role="listitem"><small>' + (k === 0 ? L.now : hhmm(h.time[j])) + '</small><span aria-hidden="true">' + wrow(h.weather_code[j])[1] + '</span><b>' + Math.round(h.temperature_2m[j]) + '°</b></div>'; }
      out += '</div><div class="wx-days">';
      var mn = Math.min.apply(null, dl.temperature_2m_min), mx = Math.max.apply(null, dl.temperature_2m_max), span = Math.max(1, mx - mn);
      for (var n = 0; n < Math.min(6, dl.time.length); n++) {
        var day = n === 0 ? L.today : new Date(dl.time[n] + 'T12:00').toLocaleDateString(tr ? 'tr-TR' : 'en-US', { weekday: 'short' }), lo = dl.temperature_2m_min[n], hi = dl.temperature_2m_max[n];
        out += '<div class="wx-d"><span class="dn">' + day + '</span><span aria-hidden="true">' + wrow(dl.weather_code[n])[1] + '</span><span class="dp">' + (dl.precipitation_probability_max[n] || 0) + '%</span><span class="dl">' + Math.round(lo) + '°</span><span class="bar"><i style="left:' + ((lo - mn) / span * 100).toFixed(1) + '%;right:' + ((mx - hi) / span * 100).toFixed(1) + '%"></i></span><span class="dh">' + Math.round(hi) + '°</span></div>';
      }
      return out + '</div>';
    }
    function show(all) {
      var d = all.c; last = d; var c = d.weather_code, row = wrow(c);
      w.querySelector('.wx-e').textContent = (c === 0 && !d.is_day) ? '🌙' : row[1];
      w.querySelector('b').textContent = Math.round(d.temperature_2m) + '°C';
      w.querySelector('small').textContent = cur.city + ' · ' + row[tr ? 3 : 2];
      btn.hidden = cur !== DEF; w.hidden = false;
      if (chip) {
        var tmp = Math.round(d.temperature_2m) + '°', em = w.querySelector('.wx-e').textContent;
        chip.querySelector('.wx-e').textContent = em; chip.querySelector('b').textContent = tmp; chip.hidden = false;
        wp.querySelector('.wx-e').textContent = em; wp.querySelector('.mp-wx b').textContent = Math.round(d.temperature_2m) + '°C'; wp.querySelector('.mp-wx small').textContent = cur.city + ' · ' + row[tr ? 3 : 2] + (all.d ? ' · ' + L.hi + ' ' + Math.round(all.d.temperature_2m_max[0]) + '° ' + L.lo + ' ' + Math.round(all.d.temperature_2m_min[0]) + '°' : '');
        var box = wp.querySelector('.wx-more'); if (!box) { box = el('div', 'wx-more'); wp.insertBefore(box, wpBtn); } try { if (all.h && all.d) box.innerHTML = details(all); } catch (e) {}
        wpBtn.hidden = cur !== DEF;
      }
    }
    function key() { return cur.lat.toFixed(2) + ',' + cur.lon.toFixed(2); }
    function load() {
      var cached = null; try { cached = JSON.parse(sessionStorage.getItem('wx2') || 'null'); } catch (e) {}
      if (cached && cached.k === key() && Date.now() - cached.t < 30 * 60000) { show(cached.d); return; }
      fetch('https://api.open-meteo.com/v1/forecast?latitude=' + cur.lat + '&longitude=' + cur.lon + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset&forecast_days=6&timezone=auto').then(function (r) { return r.json(); }).then(function (j) {
        if (!j.current) return; var d = { c: j.current, h: j.hourly, d: j.daily }; show(d); try { sessionStorage.setItem('wx2', JSON.stringify({ t: Date.now(), k: key(), d: d })); } catch (e) {}
      }).catch(function () {});
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!navigator.geolocation) return;
      btn.disabled = true;
      navigator.geolocation.getCurrentPosition(function (pos) {
        var lat = pos.coords.latitude, lon = pos.coords.longitude;
        function done(city) { cur = { lat: lat, lon: lon, city: city || (tr ? 'Konumun' : 'Your location') }; store.set('wxloc', JSON.stringify(cur)); btn.disabled = false; load(); }
        fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat + '&longitude=' + lon + '&localityLanguage=' + (tr ? 'tr' : 'en')).then(function (r) { return r.json(); }).then(function (g) { done(g.city || g.locality || g.principalSubdivision); }).catch(function () { done(''); });
      }, function () { btn.disabled = false; btn.textContent = '📍 ' + (tr ? 'İzin verilmedi' : 'Permission denied'); }, { timeout: 10000, maximumAge: 600000 });
    });
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 4000 }); else setTimeout(load, 1500);
  })();

  /* ---------- Konami code ---------- */
  (function konami() {
    var seq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'], pos = 0;
    document.addEventListener('keydown', function (e) {
      var t = e.target; if (!D.keys.on() || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) { pos = 0; return; }
      var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === seq[pos]) { pos++; if (pos === seq.length) { pos = 0; party(); } } else pos = k === seq[0] ? 1 : 0;
    });
    function party() {
      root.classList.add('party'); setTimeout(function () { root.classList.remove('party'); }, 7000);
      var cv = el('canvas', 'confetti'); cv.width = innerWidth; cv.height = innerHeight; body.appendChild(cv);
      var cx = cv.getContext('2d'), E = ['🎉', '✨', '🚀', '💚', '⭐', '🎈'], ps = [];
      for (var i = 0; i < 70; i++) ps.push({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.6, v: 2 + Math.random() * 4, r: Math.random() * 6, e: E[i % E.length], s: 16 + Math.random() * 18 });
      var t0 = performance.now();
      (function fr(t) { cx.clearRect(0, 0, cv.width, cv.height); ps.forEach(function (p) { p.y += p.v; p.x += Math.sin((t / 300) + p.r) * 1.2; cx.font = p.s + 'px serif'; cx.fillText(p.e, p.x, p.y); }); if (t - t0 < 3600) requestAnimationFrame(fr); else cv.remove(); })(t0);
    }
    D.party = party;
  })();

  /* ---------- terminal toys: cowsay, matrix, snake ---------- */
  function cowsay(text) {
    var t = (text || 'moo').slice(0, 60), bar = new Array(t.length + 3).join('-');
    return ' ' + bar + '\n< ' + t + ' >\n ' + bar + '\n        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\n                ||----w |\n                ||     ||';
  }
  function matrixRain(out, done) {
    var cv = el('canvas', 'tm-cv'); cv.width = Math.max(300, out.clientWidth - 32); cv.height = 200; out.appendChild(cv);
    var cx = cv.getContext('2d'), cols = Math.floor(cv.width / 14), drops = []; for (var i = 0; i < cols; i++) drops[i] = Math.random() * -20;
    var t0 = performance.now(), chars = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ01ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    (function fr(t) {
      cx.fillStyle = 'rgba(0,0,0,.12)'; cx.fillRect(0, 0, cv.width, cv.height); cx.fillStyle = '#00ff41'; cx.font = '14px monospace';
      drops.forEach(function (y, k) { cx.fillText(chars[Math.floor(Math.random() * chars.length)], k * 14, y * 14); drops[k] = y * 14 > cv.height && Math.random() > 0.96 ? 0 : y + 1; });
      if (t - t0 < 4200 && document.body.contains(cv)) requestAnimationFrame(fr); else { cv.remove(); done(); }
    })(t0);
  }
  function snake(out, scroll, finish) {
    var N = 18, M = 12, S = 16, cv = el('canvas', 'tm-cv'); cv.width = N * S; cv.height = M * S; out.appendChild(cv); scroll();
    var cx = cv.getContext('2d'), sn = [[5, 6], [4, 6], [3, 6]], dir = [1, 0], nd = [1, 0], food = [12, 6], score = 0, alive = true, timer;
    function place() { do { food = [Math.floor(Math.random() * N), Math.floor(Math.random() * M)]; } while (sn.some(function (s) { return s[0] === food[0] && s[1] === food[1]; })); }
    function draw() {
      cx.fillStyle = '#0d1117'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.fillStyle = '#ff453a'; cx.fillRect(food[0] * S + 2, food[1] * S + 2, S - 4, S - 4);
      sn.forEach(function (s, i) { cx.fillStyle = i ? '#34c759' : '#7ee787'; cx.fillRect(s[0] * S + 1, s[1] * S + 1, S - 2, S - 2); });
    }
    function step() {
      dir = nd; var h = [sn[0][0] + dir[0], sn[0][1] + dir[1]];
      if (h[0] < 0 || h[1] < 0 || h[0] >= N || h[1] >= M || sn.some(function (s) { return s[0] === h[0] && s[1] === h[1]; })) { end(); return; }
      sn.unshift(h); if (h[0] === food[0] && h[1] === food[1]) { score++; place(); } else sn.pop(); draw();
    }
    function key(e) {
      var m = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }[e.key];
      if (m) { e.preventDefault(); e.stopPropagation(); if (m[0] !== -dir[0] || m[1] !== -dir[1]) nd = m; }
      else if (e.key === 'q' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
    }
    var tx = 0, ty = 0;
    cv.addEventListener('touchstart', function (e) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
    cv.addEventListener('touchend', function (e) { var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty, m = Math.abs(dx) > Math.abs(dy) ? [dx > 0 ? 1 : -1, 0] : [0, dy > 0 ? 1 : -1]; if (Math.max(Math.abs(dx), Math.abs(dy)) > 18 && (m[0] !== -dir[0] || m[1] !== -dir[1])) nd = m; }, { passive: true });
    function end() { if (!alive) return; alive = false; clearInterval(timer); document.removeEventListener('keydown', key, true); finish(score); }
    document.addEventListener('keydown', key, true); timer = setInterval(step, 120); draw();
  }

  /* ---------- green button: Move & Resize popover (macOS style) ---------- */
  (function zoomMenu() {
    var T = lang === 'tr' ? { h: 'Taşı ve Boyutlandır', l: 'Sol yarı', r: 'Sağ yarı', c: 'Ortala', f: 'Doldur' } : { h: 'Move & Resize', l: 'Left half', r: 'Right half', c: 'Center', f: 'Fill' };
    var IC = {
      l: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M8 2.5v11"/><path d="M2 3h6v10H2z" fill="currentColor" stroke="none" opacity=".55"/></svg>',
      r: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M8 2.5v11"/><path d="M8 3h6v10H8z" fill="currentColor" stroke="none" opacity=".55"/></svg>',
      c: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><rect x="4.5" y="5" width="7" height="6" rx="1" fill="currentColor" stroke="none" opacity=".55"/></svg>',
      f: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="currentColor" stroke="none" opacity=".55"/></svg>'
    };
    var mac = /Mac|iPhone|iPad/.test(navigator.platform), KEYS = mac ? { l: '⌃⌥←', r: '⌃⌥→', c: '⌃⌥↩', f: '⌃⌥↑' } : { l: 'Ctrl Alt ←', r: 'Ctrl Alt →', c: 'Ctrl Alt ↵', f: 'Ctrl Alt ↑' };
    var menu = null, target = null, showT = 0, hideT = 0;
    function arrange(win, mode) {
      if (mode === 'f') { win.querySelector('.dot.g').click(); return; }
      win.classList.remove('is-max');
      var W = innerWidth, H = innerHeight, top = 46, bottom = 104, h = Math.max(300, H - top - bottom), l, w;
      if (mode === 'l') { l = 12; w = Math.floor(W / 2) - 18; }
      else if (mode === 'r') { l = Math.floor(W / 2) + 6; w = Math.floor(W / 2) - 18; }
      else { w = Math.min(980, W - 80); l = Math.round((W - w) / 2); h = Math.min(h, 640); top = Math.max(46, Math.round((H - bottom - h) / 2) + 20); }
      win.classList.add('is-moved');
      win.style.left = l + 'px'; win.style.top = top + 'px'; win.style.width = w + 'px'; win.style.height = h + 'px'; win.style.right = 'auto'; win.style.bottom = 'auto';
      D.focus(win.getAttribute('data-slug'));
    }
    /* keyboard: Ctrl+Alt (Control+Option on a Mac) + Left / Right / Enter / Up. Cmd+Option and the Windows key belong to the browser and OS, so they never reach the page. */
    var KMAP = { ArrowLeft: 'l', ArrowRight: 'r', Enter: 'c', ArrowUp: 'f' };
    document.addEventListener('keydown', function (e) {
      if (!D.keys.on() || !e.ctrlKey || !e.altKey || e.metaKey || e.shiftKey || !D.wide.matches) return;
      var mode = KMAP[e.key]; if (!mode) return;
      var win = document.querySelector('.window.active'); if (!win) return;
      e.preventDefault(); e.stopPropagation(); hide(); arrange(win, mode);
    }, true);
    function hide() { clearTimeout(showT); clearTimeout(hideT); if (menu) { menu.remove(); menu = null; } target = null; }
    function show(dot) {
      hide(); var win = dot.closest('.window'); if (!win || win.classList.contains('is-max') && false) return;
      target = dot; menu = el('div', 'zm'); menu.setAttribute('role', 'menu');
      menu.appendChild(el('div', 'zm-h', T.h));
      ['l', 'r', 'c', 'f'].forEach(function (k) { var b = el('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.innerHTML = IC[k] + '<span></span><kbd></kbd>'; b.querySelector('span').textContent = T[k]; b.querySelector('kbd').textContent = KEYS[k]; b.addEventListener('click', function () { var w = win; hide(); arrange(w, k); }); menu.appendChild(b); });
      body.appendChild(menu);
      var r = dot.getBoundingClientRect(), mw = menu.offsetWidth, left = Math.max(8, Math.min(r.left + r.width / 2 - 22, innerWidth - mw - 8));
      menu.style.left = left + 'px'; menu.style.top = (r.bottom + 9) + 'px'; menu.style.setProperty('--cx', (r.left + r.width / 2 - left) + 'px');
      menu.addEventListener('pointerenter', function () { clearTimeout(hideT); });
      menu.addEventListener('pointerleave', function () { hideT = setTimeout(hide, 160); });
    }
    document.addEventListener('pointerover', function (e) {
      if (!D.wide.matches || !e.target.closest) return;
      var dot = e.target.closest('.dots .dot.g');
      if (dot && dot !== target) { clearTimeout(hideT); clearTimeout(showT); showT = setTimeout(function () { show(dot); }, 420); }
      else if (dot) clearTimeout(hideT);
    }, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var dot = e.target.closest && e.target.closest('.dots .dot.g'); if (!dot) return;
      clearTimeout(showT); hideT = setTimeout(hide, 220);
    }, { passive: true });
    document.addEventListener('pointerdown', function (e) { if (menu && !e.target.closest('.zm')) hide(); }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu) { hide(); e.stopPropagation(); } }, true);
  })();

  /* ---------- bring back the windows from the last visit ---------- */
  D.restore();

  /* ---------- offline support + SPA analytics hook ---------- */
  document.addEventListener('desk:nav', function (e) { try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: e.detail.path }); } catch (er) {} });
  if (base === '' && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });
  }
})();
