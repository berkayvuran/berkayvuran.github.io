/* PWA helpers: service worker registration, update notice, install prompt, standalone detection.
 * Import-safe outside a browser (Node tests): nothing touches window/navigator at module load unless present. */

/** Toast text shown when a new version has taken over. */
export const UPDATE_MESSAGE = 'Yeni sürüm hazır';

const hasWindow = typeof window !== 'undefined';
const updateListeners = new Set();
let updateSeen = false;
let deferredPrompt = null;

if (hasWindow) {
  // beforeinstallprompt fires once, early; it must be caught at module load (Chromium only).
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; });
}

const notifyUpdate = () => {
  if (updateSeen) return;
  updateSeen = true;
  for (const cb of updateListeners) {
    try { cb(); } catch (err) { console.error(err); }
  }
};

/**
 * Re-requests every in-scope file this page already loaded, so the worker caches them. Needed because the page
 * loads its modules (ui/*.js, components/*.js, GIFs) before the worker controls it, and after a VERSION bump the
 * new cache starts with the fixed shell list only.
 * @param {string} scopePath e.g. "/vuranfitness/"
 */
const warmCache = scopePath => {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return;
  const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!controller) return;
  const urls = [];
  const seen = new Set();
  for (const e of performance.getEntriesByType('resource')) {
    let u;
    try { u = new URL(e.name); } catch { continue; }
    if (u.origin !== location.origin || !u.pathname.startsWith(scopePath) || u.pathname.endsWith('/sw.js')) continue;
    if (seen.has(u.href)) continue;
    seen.add(u.href);
    urls.push(u.href);
  }
  // The worker fetches and caches them itself (see WARM in sw.js), so a quick navigation that aborts the page's
  // own requests cannot surface as a page error.
  if (urls.length) controller.postMessage({ type: 'WARM', urls });
};

/**
 * Registers ./sw.js with scope ./ (the app folder).
 * The worker calls skipWaiting itself, so an update shows up as a controller change; that is reported
 * through onUpdateAvailable, but only if the page was already controlled by THIS worker script (not on the
 * first install, and not when the site's root worker controlled the page before ours took over).
 * Each time our worker takes control, the files the page already loaded are re-requested so they get cached.
 * @returns {Promise<ServiceWorkerRegistration|null>} the registration, or null if unsupported or failed.
 */
export async function registerServiceWorker() {
  if (!hasWindow || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const sw = navigator.serviceWorker;
  const scriptURL = new URL('../sw.js', import.meta.url).href;
  const scopePath = new URL('../', import.meta.url).pathname;
  const ours = () => !!sw.controller && sw.controller.scriptURL === scriptURL;
  const hadOurController = ours();
  try {
    sw.addEventListener('controllerchange', () => {
      if (!ours()) return;
      warmCache(scopePath);
      if (hadOurController) notifyUpdate();
    });
    const reg = await sw.register(scriptURL, { scope: scopePath });
    // A worker stuck in waiting (e.g. an older SW without skipWaiting): ask it to take over.
    const nudge = worker => { if (worker) worker.postMessage({ type: 'SKIP_WAITING' }); };
    if (reg.waiting && ours()) nudge(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && ours()) nudge(w);
      });
    });
    // Check for a new version when the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
    return reg;
  } catch (err) {
    console.warn('Service worker registration failed', err);
    return null;
  }
}

/**
 * Ask the worker to cache these GIFs now (see WARM in sw.js); ones it already has cost nothing.
 * @param {ServiceWorkerRegistration|null} reg
 * @param {string[]} files paths relative to the app folder
 */
export function precacheGifs(reg, files) {
  if (!reg || !files.length) return;
  const urls = files.map(f => new URL(f, new URL('../', import.meta.url)).href);
  const send = worker => worker.postMessage({ type: 'WARM', urls });
  if (reg.active) { send(reg.active); return; }
  const worker = reg.installing || reg.waiting;
  worker?.addEventListener('statechange', () => { if (worker.state === 'activated') send(worker); });
}

/**
 * Subscribes to "a new version is active" (show UPDATE_MESSAGE, offer a reload).
 * @param {() => void} cb
 * @returns {() => void} unsubscribe
 */
export function onUpdateAvailable(cb) {
  updateListeners.add(cb);
  if (updateSeen) queueMicrotask(cb);
  return () => updateListeners.delete(cb);
}

/**
 * True when running as an installed app (home screen / standalone window).
 * @returns {boolean}
 */
export function isStandalone() {
  if (!hasWindow) return false;
  const mq = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(mq || (typeof navigator !== 'undefined' && navigator.standalone === true));
}

/**
 * True when Chromium offered an install prompt that has not been used yet. Always false on iOS
 * (there the user installs through Share, Add to Home Screen).
 * @returns {boolean}
 */
export function canInstall() {
  return deferredPrompt !== null;
}

/**
 * Shows Chromium's install prompt. Call from a user gesture.
 * @returns {Promise<'accepted'|'dismissed'|'unavailable'>}
 */
export async function promptInstall() {
  const p = deferredPrompt;
  if (!p) return 'unavailable';
  deferredPrompt = null;
  try {
    await p.prompt();
    const choice = await p.userChoice;
    return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return 'dismissed';
  }
}
