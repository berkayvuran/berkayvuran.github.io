/* Vuran Fitness service worker. Scope: /vuranfitness/ (takes precedence over the site's root SW for this path).
 *
 * One release = one VERSION cache holding every SHELL file, all fetched in the same install. Shell files are
 * served cache-first from that cache only, so a launch never mixes modules of two releases; they change only when
 * a new worker (new VERSION) installs completely. If any shell file fails to download, the install fails and the
 * old worker keeps serving the old, complete release.
 *
 * VERSION is a hash of the SHELL files' contents, written by `node vuranfitness/tools/bump-sw.mjs`;
 * vuranfitness/tests/sw.test.mjs fails when it is stale or when SHELL misses a file. Run the tool before every deploy.
 *
 * Exercise GIFs: cache-first in their own cache (kept across releases). Other origins and non-GET: never touched. */
const VERSION = 'vf-37f861783c';
const GIF_CACHE = 'vf-gifs-1'; // GIFs never change; kept across shell version bumps.
const RUNTIME_CACHE = 'vf-runtime'; // offline fallback for in-scope files outside SHELL; dropped on every activate.
const KEEP = [VERSION, GIF_CACHE];

const SCOPE = new URL('./', self.location).pathname; // "/vuranfitness/"
const INDEX = SCOPE + 'index.html';

// Every file the app needs to boot, relative to the scope. Keep this a plain array literal of strings: the bump tool
// and the test read it from this file. tests/fixtures/program.fixture.js is imported by app/data-mock.js (?mock=1);
// icons/icon.svg is used by styles/base.css.
const SHELL = [
  'index.html',
  'manifest.webmanifest',
  'styles/tokens.css', 'styles/base.css', 'styles/phone.css', 'styles/desktop.css',
  'vendor/supabase.js',
  'app/main.js', 'app/engine.js', 'app/data.js', 'app/data-mock.js', 'app/store.js', 'app/router.js',
  'app/charts.js', 'app/timer.js', 'app/audio.js', 'app/wakelock.js', 'app/pwa.js', 'app/gifs.js', 'app/i18n.js',
  'app/actions.js',
  'app/ui/shell.js', 'app/ui/common.js', 'app/ui/login.js', 'app/ui/setup.js', 'app/ui/home.js', 'app/ui/workout.js',
  'app/ui/player.js', 'app/ui/program.js', 'app/ui/week.js', 'app/ui/progress.js', 'app/ui/settings.js',
  'app/components/dom.js', 'app/components/icons.js', 'app/components/toast.js', 'app/components/sheet.js',
  'app/components/stepper.js', 'app/components/segmented.js', 'app/components/gif.js', 'app/components/table.js',
  'app/components/rest-timer.js',
  'tests/fixtures/program.fixture.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png', 'icons/apple-touch-icon.png',
  'icons/icon.svg'
];
const SHELL_URLS = SHELL.map(p => SCOPE + p);
const SHELL_SET = new Set(SHELL_URLS);

/** A response is worth caching only if it is a real, same-origin success. A cached 404 would stick. */
const cacheable = r => r && r.ok && r.type === 'basic' && !r.redirected;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    // All or nothing (cache.addAll semantics): download every shell file first, revalidating the HTTP cache so a
    // file from the previous release cannot slip in; any failure rejects here and the install fails.
    // Each body is read as soon as it arrives: an unread response would hold its HTTP/1.1 connection and stall the
    // remaining downloads.
    const responses = await Promise.all(SHELL_URLS.map(async u => {
      const r = await fetch(new Request(u, { cache: 'no-cache' }));
      if (!cacheable(r)) throw new Error(`shell file not cacheable: ${u} (${r.status})`);
      return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
    }));
    const c = await caches.open(VERSION);
    await Promise.all(responses.map((r, i) => c.put(SHELL_URLS[i], r)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('vf-') && !KEEP.includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  const d = e.data;
  if (!d) return;
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  // WARM: the page sends the in-scope URLs it already loaded before this worker took control. Shell files are
  // already precached, so only exercise GIFs are fetched here (not in the page, so an aborted request on a quick
  // navigation never shows up as a page error). Nothing else is ever written into the VERSION cache.
  if (d.type === 'WARM' && Array.isArray(d.urls)) {
    const work = (async () => {
      const gifs = await caches.open(GIF_CACHE);
      await Promise.all(d.urls.map(async href => {
        let url;
        try { url = new URL(href, self.location.href); } catch { return; }
        if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE + 'exercise-gifs/')) return;
        if (await gifs.match(url.href)) return;
        try {
          const r = await fetch(url.href);
          if (cacheable(r)) await gifs.put(url.href, r);
        } catch { /* offline: cache-first fills it on the next request */ }
      }));
    })();
    if (typeof e.waitUntil === 'function') e.waitUntil(work);
  }
});

/** Shell file: from this release's cache only (key without the query string). A miss goes to the network and is
 * not written back, so the release cache stays exactly what install put there. */
const fromShell = async (req, key) => {
  const hit = await (await caches.open(VERSION)).match(key);
  if (hit) return hit;
  try {
    return await fetch(req);
  } catch {
    return Response.error();
  }
};

/** In-scope file outside SHELL (should not exist; the test enforces it): network first, offline fallback only. */
const networkFirst = async (req, key) => {
  const c = await caches.open(RUNTIME_CACHE);
  try {
    const r = await fetch(req);
    if (cacheable(r)) await c.put(key, r.clone());
    return r;
  } catch {
    return (await c.match(key)) || Response.error();
  }
};

const cacheFirst = async (req, cacheName) => {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (cacheable(r)) await c.put(req, r.clone());
    return r;
  } catch {
    return Response.error();
  }
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // supabase.co and every other origin go straight to the network
  if (!url.pathname.startsWith(SCOPE)) return;
  const path = url.pathname;

  // Every in-scope navigation is the single page: one canonical key, so ?mock=1 and /index.html also work offline.
  if (req.mode === 'navigate' && (path === SCOPE || path === INDEX)) {
    e.respondWith(fromShell(req, INDEX));
    return;
  }
  if (path.startsWith(SCOPE + 'exercise-gifs/')) {
    e.respondWith(cacheFirst(req, GIF_CACHE));
    return;
  }
  if (SHELL_SET.has(path)) {
    e.respondWith(fromShell(req, path));
    return;
  }
  if (/\.(?:js|mjs|css|webmanifest|json|png|svg)$/.test(path)) {
    e.respondWith(networkFirst(req, path));
  }
});
