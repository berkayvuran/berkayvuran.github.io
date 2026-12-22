// Boot: pick the data layer → auth gate → load the program snapshot → router → render.
// Every screen module is imported statically: a lazy import in the gym without network would be a dead screen.

import * as store from './store.js';
import * as actions from './actions.js';
import * as audio from './audio.js';
import * as wakelock from './wakelock.js';
import { registerServiceWorker, precacheGifs, onUpdateAvailable, UPDATE_MESSAGE } from './pwa.js';
import { gifFor } from './gifs.js';
import { onRoute, navigate, current, DEFAULT_ROUTE } from './router.js';
import { initRestTimer, stopRest } from './components/rest-timer.js';
import { toast, toastError } from './components/toast.js';
import { closeAllSheets } from './components/sheet.js';
import { h, replaceChildren, renderState } from './components/dom.js';
import { t } from './i18n.js';
import { createShell, updateChrome, updateSync, repaintSync } from './ui/shell.js';
import * as loginScreen from './ui/login.js';
import * as setupScreen from './ui/setup.js';
import * as homeScreen from './ui/home.js';
import * as workoutScreen from './ui/workout.js';
import * as programScreen from './ui/program.js';
import * as weekScreen from './ui/week.js';
import * as progressScreen from './ui/progress.js';
import * as settingsScreen from './ui/settings.js';

export const APP_VERSION = '1.2.0';

const SCREENS = {
  login: loginScreen,
  setup: setupScreen,
  home: homeScreen,
  workout: workoutScreen,
  program: programScreen,
  week: weekScreen,
  progress: progressScreen,
  settings: settingsScreen,
};

const SETUP_DONE_KEY = 'vf.setup.done.';

let data = null;
let phase = 'booting'; // booting | signedOut | noProgram | error | ready
let bootError = null;
let route = null;
let mounted = null; // { name, screen, el }
let lastDataSig = null;
let renderQueued = false;
let swRegistered = false;
let useMock = false;
const app = document.getElementById('app');
let viewEl = null;

// ── helpers ──

function isNetwork(err) {
  try {
    return data?.isNetworkError ? data.isNetworkError(err) : false;
  } catch {
    return false;
  }
}

function dataSig(s) {
  return [s.program, s.workouts, s.sets, s.overrides, s.bodyWeights, s.settings, s.session];
}

function sigChanged(a, b) {
  if (!a || !b) return true;
  return a.some((v, i) => v !== b[i]);
}

function mergeSettings(raw) {
  return actions.mergeSettings(raw, audio.isEnabled());
}

function ctx() {
  return {
    data,
    route,
    version: APP_VERSION,
    navigate,
    rerender: scheduleRender,
    afterSignIn,
    signOut,
    markSetupDone,
    flush: () => data.sync.flush(),
  };
}

// ── loading ──

async function loadProgram() {
  const program = await data.programs.getActive();
  if (!program) {
    store.set({ program: null, workouts: [], sets: [], overrides: [], bodyWeights: [] });
    phase = 'noProgram';
    return false;
  }
  const [snap, settings] = await Promise.all([
    data.loadSnapshot(program.id),
    data.settings.get().catch((err) => {
      if (isNetwork(err)) return {};
      throw err;
    }),
  ]);
  store.set({
    program,
    workouts: snap.workouts,
    sets: snap.sets,
    overrides: snap.overrides,
    bodyWeights: snap.bodyWeights,
    settings: mergeSettings(settings),
    ui: { loading: false, error: null },
  });
  lastReadAt = Date.now();
  if (snap.fromCache || program.fromCache) {
    toast(t('sync.fromCache'), { id: 'from-cache' });
    setTimeout(requestRefresh, 1500); // a slow connection may still answer; offline this does nothing
  }
  phase = 'ready';
  return true;
}

/** The illustrations of the exercises in the program: fetched ahead, so they also show in a gym without signal. */
function programGifs() {
  return [...new Set((store.get().program?.config?.slots || []).map((s) => gifFor(s.exercise)).filter(Boolean))];
}

function shouldShowSetup() {
  const s = store.get();
  if (!store.needsSetup(s)) return false;
  if (s.workouts.length || s.sets.length) return false;
  // A program with no start weight at all (first run, or reset in the database) always opens the setup, whatever
  // this device remembers; the "finish later" flag only covers a partly filled setup.
  const weighted = (s.program?.config?.slots || []).filter((sl) => !sl.bodyweight);
  if (weighted.length && weighted.every((sl) => sl.startWeightKg === null || sl.startWeightKg === undefined)) return true;
  try {
    return localStorage.getItem(SETUP_DONE_KEY + s.program.id) !== '1';
  } catch {
    return true;
  }
}

function markSetupDone() {
  try {
    localStorage.setItem(SETUP_DONE_KEY + store.get().program.id, '1');
  } catch {
    /* private mode */
  }
}

async function loadAndRoute({ fromLogin = false } = {}) {
  try {
    const ok = await loadProgram();
    if (ok && shouldShowSetup()) {
      navigate('/setup', { replace: true });
    } else if (ok && (fromLogin || !current() || current().name === 'login')) {
      navigate(DEFAULT_ROUTE, { replace: true });
    }
  } catch (err) {
    phase = 'error';
    bootError = err;
  }
  renderNow();
}

async function afterSignIn(session) {
  store.set({ session });
  phase = 'booting';
  await loadAndRoute({ fromLogin: true });
}

async function signOut() {
  try {
    await data.auth.signOut();
  } catch (err) {
    toastError(err);
  }
  toSignedOut();
}

function toSignedOut() {
  wakelock.release();
  stopRest();
  try {
    sessionStorage.removeItem('vf.workout.pin');
  } catch {
    /* private mode */
  }
  store.set({ session: null, program: null, workouts: [], sets: [], overrides: [], bodyWeights: [] });
  phase = 'signedOut';
  navigate('/login', { replace: true });
  renderNow();
}

// ── background refresh ──
// Another device may have written since this tab loaded (the phone in the gym, the computer at home). When the
// tab comes back, the network returns or our own queue drains, the program, snapshot and settings are read
// again; actions.refresh() only touches the store when something differs and never while writes are queued.
// At most one read per REFRESH_MS: a trigger inside the window runs once at its end.

const REFRESH_MS = 5000;
let lastRefreshAt = 0;
let lastReadAt = Date.now(); // the last time anything was read from the server
const IDLE_READ_MS = 60000;
let refreshTimer = null;
let waitingForBlur = false;

function requestRefresh() {
  if (phase !== 'ready' || !data) return;
  if (refreshTimer) return;
  const wait = lastRefreshAt + REFRESH_MS - Date.now();
  if (wait > 0) {
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      requestRefresh();
    }, wait);
    return;
  }
  if (data.sync.pending() > 0) return; // the drain (pending → 0) asks again
  if (typingInView()) {
    // Re-rendering would replace the field under the user's finger (and close the iOS keyboard): after blur.
    if (!waitingForBlur) {
      waitingForBlur = true;
      document.addEventListener('focusout', () => setTimeout(() => {
        waitingForBlur = false;
        requestRefresh();
      }, 0), { once: true, capture: true });
    }
    return;
  }
  lastRefreshAt = lastReadAt = Date.now();
  actions.refresh().then((r) => {
    if (r === 'stale') requestRefresh(); // runs again at the end of the window
  });
}

function typingInView() {
  const a = document.activeElement;
  if (!a || !viewEl || !viewEl.contains(a)) return false;
  return a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(a.type));
}

// ── rendering ──

// While a finger or the mouse button is down nothing is re-rendered: the control under it would be replaced, its
// release and click would go nowhere (a "Bitti" that does nothing, a + that keeps counting). It waits for the click.
const PRESS_MAX_MS = 10000;
let pressedAt = 0;
let renderAfterPress = false;

function pressDone() {
  pressedAt = 0;
  if (!renderAfterPress) return;
  renderAfterPress = false;
  scheduleRender();
}

function endPress(wait) {
  const mine = pressedAt;
  if (mine) setTimeout(() => pressedAt === mine && pressDone(), wait);
}

document.addEventListener('pointerdown', () => { pressedAt = Date.now(); }, { capture: true, passive: true });
document.addEventListener('pointerup', () => endPress(80), { capture: true, passive: true }); // the click follows; iOS sends it a moment later
document.addEventListener('click', () => endPress(0), { capture: true, passive: true });
document.addEventListener('pointercancel', () => endPress(0), { capture: true, passive: true });
document.addEventListener('pointermove', (e) => { if (pressedAt && e.pointerType === 'mouse' && e.buttons === 0) endPress(0); }, { capture: true, passive: true });
window.addEventListener('blur', () => endPress(0));
document.addEventListener('visibilitychange', () => endPress(0)); // the app went to the background under the finger

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  // Coalesce bursts of store changes into one render: next frame, or 60 ms when frames are throttled.
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    renderQueued = false;
    if (pressedAt && Date.now() - pressedAt < PRESS_MAX_MS) {
      renderAfterPress = true;
      endPress(PRESS_MAX_MS); // should its release never arrive
      return;
    }
    renderNow({ keep: true });
  };
  requestAnimationFrame(run);
  setTimeout(run, 60);
}

function captureFocus() {
  const a = document.activeElement;
  if (!a || !viewEl || !viewEl.contains(a)) return null;
  const fk = a.dataset?.fk;
  const action = a.dataset?.action;
  if (!fk && !action) return null;
  const typing = a.tagName === 'INPUT' || a.tagName === 'TEXTAREA';
  return {
    sel: fk ? `[data-fk="${CSS.escape(fk)}"]` : `[data-action="${CSS.escape(action)}"]`,
    value: typing ? a.value : null,
    start: typing && typeof a.selectionStart === 'number' ? a.selectionStart : null,
    end: typing && typeof a.selectionEnd === 'number' ? a.selectionEnd : null,
  };
}

function restoreFocus(f) {
  if (!f) return;
  const el = viewEl.querySelector(f.sel);
  if (!el) return;
  if (f.value !== null && 'value' in el && el.value !== f.value) el.value = f.value;
  el.focus({ preventScroll: true });
  if (f.start !== null && typeof el.setSelectionRange === 'function') {
    try {
      el.setSelectionRange(f.start, f.end);
    } catch {
      /* not a text input */
    }
  }
}

function statusScreen({ title, body, actions: acts }) {
  return h(
    'div',
    { class: 'status-screen' },
    h(
      'div',
      { class: 'card status-card' },
      h('div', { class: 'status-card__mark', 'aria-hidden': 'true' }),
      h('h2', { class: 'status-card__title' }, title),
      h('p', { class: 'status-card__body' }, body),
      h('div', { class: 'status-card__actions' }, acts),
    ),
  );
}

function renderNow({ keep = false } = {}) {
  if (!viewEl) return;
  const r = route || { name: 'home', params: {} };
  const sameRoute = keep && mounted && mounted.path === r.path;
  const focus = sameRoute ? captureFocus() : null;
  const scrollY = sameRoute ? window.scrollY : 0;

  const leaving = !mounted || mounted.path !== r.path;
  if (mounted?.screen?.unmount) mounted.screen.unmount(mounted.el, { leaving });

  let el;
  let info;
  let screen = null;
  if (phase === 'booting') return;
  if (phase === 'signedOut' || r.name === 'login') {
    if (phase !== 'signedOut') {
      navigate(DEFAULT_ROUTE, { replace: true });
      return;
    }
    screen = loginScreen;
  } else if (phase === 'noProgram') {
    el = statusScreen({
      title: t('boot.noProgramTitle'),
      body: t('boot.noProgramBody'),
      actions: [
        h('button', { type: 'button', class: 'btn btn--primary', onclick: () => location.reload() }, t('app.reload')),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => signOut() }, t('boot.signOut')),
      ],
    });
    info = { title: t('boot.noProgramTitle'), chrome: 'bare' };
  } else if (phase === 'error') {
    el = statusScreen({
      title: t('boot.errorTitle'),
      body: `${bootError?.message || ''} ${t('boot.errorBody')}`.trim(),
      actions: [
        h('button', { type: 'button', class: 'btn btn--primary', onclick: () => location.reload() }, t('app.retry')),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => signOut() }, t('boot.signOut')),
      ],
    });
    info = { title: t('boot.errorTitle'), chrome: 'bare' };
  } else {
    screen = SCREENS[r.name] || homeScreen;
  }

  const c = ctx();
  if (screen) {
    el = screen.render(c);
    info = { title: screen.title ? screen.title(c) : '', chrome: screen.chrome ? screen.chrome(c) : 'full' };
  }
  updateChrome(r, info);
  renderState.replacing = true;
  try {
    replaceChildren(viewEl, el);
  } finally {
    renderState.replacing = false;
  }
  repaintSync();
  mounted = { name: r.name, path: r.path, screen, el };
  lastDataSig = dataSig(store.get());
  if (sameRoute) {
    window.scrollTo(0, scrollY);
    restoreFocus(focus);
  }
  screen?.mounted?.(el, c);
  document.querySelector('.boot')?.remove();
  if (!swRegistered) {
    swRegistered = true;
    // Mock mode (tests, demos) runs without the service worker unless ?sw=1 asks for it: on WebKit the worker's
    // cache warm-up re-fetches every loaded file, and a navigation that aborts those fetches is logged as errors.
    if (!useMock || location.search.includes('sw=1')) registerServiceWorker().then((reg) => precacheGifs(reg, programGifs()));
  }
}

function onRouteChange(r) {
  const changed = !route || route.path !== r.path;
  route = r;
  if (changed) {
    closeAllSheets();
    window.scrollTo(0, 0);
  }
  renderNow();
  if (updateWaiting) showUpdate();
  if (changed && viewEl && document.activeElement && document.activeElement !== document.body && !viewEl.contains(document.activeElement)) {
    // Move focus into the new page for keyboard and screen reader users (not on first load).
    viewEl.focus({ preventScroll: true });
  }
}

// ── boot ──

async function boot() {
  useMock = location.search.includes('mock=1') || localStorage.getItem('vf.mock') === '1';
  data = (await import(useMock ? './data-mock.js' : './data.js')).default;
  actions.init(data);
  initRestTimer();

  viewEl = createShell(app, { flush: () => data.sync.flush() });
  // createShell replaced #app's children: keep the splash until the first real render.
  app.prepend(h('div', { class: 'boot', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'boot__mark', 'aria-hidden': 'true' }), h('div', { class: 'boot__text' }, t('app.loading'))));

  let hadPending = data.sync.pending() > 0;
  data.sync.onChange((info) => {
    updateSync(info);
    if (info.error) toastError(info.error);
    if (info.pending > 0) hadPending = true;
    else if (hadPending && info.status !== 'syncing') {
      hadPending = false;
      requestRefresh();
    }
  });
  updateSync({ status: data.sync.status(), pending: data.sync.pending() });
  data.auth.onChange((session, event) => {
    if (event === 'SIGNED_OUT' && phase !== 'signedOut') toSignedOut();
  });

  store.subscribe((s) => {
    const sig = dataSig(s);
    if (!sigChanged(sig, lastDataSig)) return;
    if (phase === 'ready') scheduleRender();
  });

  let session = null;
  try {
    session = await data.auth.session();
  } catch (err) {
    if (!isNetwork(err)) toastError(err);
    else session = { offline: true };
  }

  if (!session) {
    phase = 'signedOut';
    onRoute((r) => onRouteChange(r));
    if (current()?.name !== 'login') navigate('/login', { replace: true });
    return;
  }
  store.set({ session });
  try {
    const ok = await loadProgram();
    // Started from the home screen icon with a session under way (iOS closed the app between two sets): back to it.
    const resume = ok && !location.hash ? workoutScreen.resumePath() : null;
    if (ok && shouldShowSetup()) navigate('/setup', { replace: true });
    else if (resume) navigate(resume, { replace: true });
    else if (ok && current()?.name === 'login') navigate(DEFAULT_ROUTE, { replace: true });
  } catch (err) {
    phase = 'error';
    bootError = err;
  }
  onRoute((r) => onRouteChange(r));
}

// ── global handlers ──

window.addEventListener('error', (e) => {
  if (e?.message) toastError(e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  const reason = e?.reason;
  toastError(reason?.message || String(reason || t('boot.errorTitle')));
});
// iOS leaves the AudioContext 'interrupted' after a call or a trip to the background, and resume() only works
// inside a gesture: unlock on every tap and key (cheap; a no-op without WebAudio).
// A touch counts as a gesture on release (pointerup, touchend, click), not on pointerdown; a mouse on press.
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
  document.addEventListener(type, () => audio.unlock(), { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestRefresh();
});
window.addEventListener('online', () => requestRefresh());
// A desktop window next to the phone may stay visible all along: read again when it gets the focus, or at the first
// touch after a quiet minute, before he works on something the phone has already done.
window.addEventListener('focus', () => requestRefresh());
document.addEventListener('pointerdown', () => {
  if (Date.now() - lastReadAt > IDLE_READ_MS) requestRefresh();
}, { capture: true, passive: true });

// Not in the middle of a session: the notice waits until he leaves the workout screen.
let updateWaiting = false;
function showUpdate() {
  updateWaiting = document.querySelector('.layout')?.dataset.chrome === 'workout';
  if (updateWaiting) return;
  toast(UPDATE_MESSAGE, { action: { label: t('app.reload'), onClick: () => location.reload() }, id: 'update' });
}
onUpdateAvailable(showUpdate);

// Charts and tables depend on the width: re-render (debounced) when it crosses the layout breakpoint.
let lastWide = window.matchMedia('(min-width: 900px)').matches;
window.matchMedia('(min-width: 900px)').addEventListener('change', (e) => {
  if (e.matches !== lastWide) {
    lastWide = e.matches;
    if (phase === 'ready') scheduleRender();
  }
});

boot().catch((err) => {
  phase = 'error';
  bootError = err;
  if (!viewEl) {
    replaceChildren(app, h('p', { class: 'noscript' }, err.message || String(err)));
    return;
  }
  renderNow();
});
