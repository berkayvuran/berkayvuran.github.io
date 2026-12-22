/* Rest timer, timestamp based: endsAt is stored and the remaining time is always derived from Date.now(),
 * so a locked screen, a throttled interval or a suspended tab cannot make it drift.
 * The active endsAt is kept in localStorage: iOS drops a home-screen app from memory (and its sessionStorage with it)
 * when he switches to another app between sets, and the countdown must go on when he comes back.
 * If the stored endsAt is already in the past at load time it is dropped silently (no late onDone). */

const STORAGE_KEY = 'vf.rest.endsAt';

const store = {
  get() {
    try {
      const v = Number(globalThis.localStorage?.getItem(STORAGE_KEY));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch { return null; }
  },
  set(v) {
    try { globalThis.localStorage?.setItem(STORAGE_KEY, String(v)); } catch { /* private mode */ }
  },
  clear() {
    try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch { /* private mode */ }
  }
};

/**
 * @typedef {object} RestTimer
 * @property {(seconds: number) => void} start  starts (or restarts) a countdown of `seconds`
 * @property {(seconds: number) => void} add    adds seconds (negative subtracts, never below now)
 * @property {() => void} skip                  ends now and fires onDone
 * @property {() => void} stop                  cancels without onDone
 * @property {() => number} remaining           whole seconds left (0 when idle)
 * @property {() => boolean} running
 */

/**
 * Creates a rest timer. Only one rest is active per tab; a new timer resumes a stored one on creation.
 * onTick fires with the whole seconds left (Math.ceil) each time that number changes, including once at start.
 * onDone fires exactly once per countdown.
 * @param {{ onTick?: (remainingSeconds: number) => void, onDone?: () => void, tickMs?: number }} [opts]
 * @returns {RestTimer}
 */
export function createTimer({ onTick = () => {}, onDone = () => {}, tickMs = 250 } = {}) {
  let endsAt = null;
  let handle = null;
  let lastEmitted = null;
  const hasDoc = typeof document !== 'undefined';

  const secondsLeft = () => (endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));

  const clearLoop = () => {
    if (handle !== null) { clearInterval(handle); handle = null; }
    if (hasDoc) document.removeEventListener('visibilitychange', onVisibility);
  };

  const finish = fire => {
    clearLoop();
    endsAt = null;
    lastEmitted = null;
    store.clear();
    if (fire) {
      try { onTick(0); } catch (err) { console.error(err); }
      try { onDone(); } catch (err) { console.error(err); }
    }
  };

  const tick = () => {
    if (endsAt === null) return;
    const left = secondsLeft();
    if (left <= 0) {
      if (lastEmitted === 0) return;
      lastEmitted = 0;
      finish(true);
      return;
    }
    if (left !== lastEmitted) {
      lastEmitted = left;
      try { onTick(left); } catch (err) { console.error(err); }
    }
  };

  // Intervals are throttled while hidden: catch up as soon as the page is visible again.
  function onVisibility() {
    if (document.visibilityState === 'visible') tick();
  }

  const run = at => {
    clearLoop();
    endsAt = at;
    lastEmitted = null;
    store.set(at);
    handle = setInterval(tick, tickMs);
    if (hasDoc) document.addEventListener('visibilitychange', onVisibility);
    tick();
  };

  const saved = store.get();
  if (saved !== null) {
    if (saved > Date.now()) run(saved);
    else store.clear();
  }

  return {
    start(seconds) {
      const s = Math.max(0, Number(seconds) || 0);
      if (s === 0) { finish(false); return; }
      run(Date.now() + s * 1000);
    },
    add(seconds) {
      if (endsAt === null) return;
      const next = Math.max(Date.now(), endsAt + (Number(seconds) || 0) * 1000);
      endsAt = next;
      store.set(next);
      tick();
    },
    skip() {
      if (endsAt === null) return;
      finish(true);
    },
    stop() {
      finish(false);
    },
    remaining: secondsLeft,
    running() { return endsAt !== null; }
  };
}
