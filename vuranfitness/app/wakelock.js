/* Screen Wake Lock during a workout (iOS Safari 16.4+, also in home-screen mode; Chromium).
 * The browser drops the lock whenever the page is hidden, so while the lock is wanted it is re-requested
 * when the page becomes visible again. Silently does nothing where unsupported. */

let wanted = false;
let sentinel = null;
let listening = false;
let asking = false; // two requests in flight would leave a second lock nobody releases

const supported = () => typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function';

const request = async () => {
  if (!wanted || !supported() || sentinel || asking) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const s = await navigator.wakeLock.request('screen');
    if (!wanted) { s.release().catch(() => {}); return; }
    sentinel = s;
    s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
  } catch { /* denied, low battery, not visible: nothing to do */ } finally { asking = false; }
};

const onVisibility = () => {
  if (document.visibilityState === 'visible') request();
};

/**
 * Keeps the screen on until release() is called. Safe to call repeatedly.
 * @returns {Promise<void>}
 */
export async function acquire() {
  wanted = true;
  if (!listening && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    listening = true;
  }
  await request();
}

/**
 * Lets the screen lock again and stops re-acquiring.
 * @returns {Promise<void>}
 */
export async function release() {
  wanted = false;
  if (listening && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibility);
    listening = false;
  }
  const s = sentinel;
  sentinel = null;
  if (s) { try { await s.release(); } catch { /* already released */ } }
}

/**
 * True while the screen is actually held on (false when unsupported or while the page is hidden).
 * @returns {boolean}
 */
export function isHeld() {
  return sentinel !== null && !sentinel.released;
}
