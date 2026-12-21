// App shell: phone bottom tab bar / desktop sidebar, top bar with the page title, sync chip, active-workout
// banner. Built once; each route render only swaps the view and refreshes the chrome.

import { h, replaceChildren } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { restChip, paint as paintRest } from '../components/rest-timer.js';
import { toast, toastError } from '../components/toast.js';
import * as store from '../store.js';
import { href, navigate } from '../router.js';
import { t } from '../i18n.js';

let root = null;
let navEl = null;
let titleEl = null;
let bannerSlot = null;
let viewEl = null;
let syncInfo = { status: 'online', pending: 0 };
let flushFn = null;

const NAV = [
  { key: 'home', icon: 'home', label: 'nav.home', path: '/home' },
  { key: 'workout', icon: 'dumbbell', label: 'nav.workout', path: null },
  { key: 'program', icon: 'program', label: 'nav.program', path: '/program' },
  { key: 'week', icon: 'calendar', label: 'nav.week', path: null, desktopOnly: true },
  { key: 'progress', icon: 'chart', label: 'nav.progress', path: '/progress' },
  { key: 'settings', icon: 'gear', label: 'nav.settings', path: '/settings' },
];

/** Where the Antrenman tab goes: the active or suggested workout, else home. */
export function workoutPath() {
  const sug = store.suggestedWorkout();
  return sug ? `/workout/${sug.code}` : '/home';
}

function weekPath() {
  const pos = store.position();
  return `/week/${pos ? pos.weekNo : 1}`;
}

/**
 * Build the shell inside #app (once).
 * @param {HTMLElement} app
 * @param {{ flush: () => Promise<any> }} opts
 */
export function createShell(app, opts) {
  flushFn = opts.flush;
  navEl = h('nav', { class: 'nav', 'aria-label': t('nav.main') });
  titleEl = h('h1', { class: 'topbar__title', id: 'page-title' });
  bannerSlot = h('div', { class: 'banner-slot' });
  viewEl = h('main', { class: 'view', id: 'view', tabindex: '-1', 'aria-labelledby': 'page-title' });
  root = h(
    'div',
    { class: 'layout', dataset: { chrome: 'full' } },
    navEl,
    h(
      'div',
      { class: 'main' },
      h(
        'header',
        { class: 'topbar' },
        titleEl,
        h('div', { class: 'topbar__end' }, syncChip('topbar')),
      ),
      bannerSlot,
      viewEl,
    ),
  );
  replaceChildren(app, root);
  return viewEl;
}

export function syncChip(where) {
  return h(
    'button',
    {
      type: 'button',
      class: 'sync-chip',
      dataset: { sync: where, state: 'online' },
      onclick: async () => {
        try {
          const res = await flushFn?.();
          if (res && res.pending) toast(t('sync.stillPending', { n: res.pending }));
          else toast(t('sync.flushed'), { kind: 'success' });
        } catch (err) {
          toastError(err);
        }
      },
    },
    h('span', { class: 'sync-chip__dot', 'aria-hidden': 'true' }),
    h('span', { class: 'sync-chip__text' }),
  );
}

function syncText(info) {
  if (info.status === 'syncing') return t('sync.syncing');
  if (info.status === 'offline') return info.pending ? t('sync.offlinePending', { n: info.pending }) : t('sync.offline');
  if (info.pending) return t('sync.pending', { n: info.pending });
  return t('sync.online');
}

let calmTimer = null;

/**
 * Repaint the sync chips (called from sync.onChange; never re-renders the screen). Offline shows at once; a
 * short "syncing" blip of a normal online write is only shown when it lasts longer than a moment.
 */
export function updateSync(info) {
  syncInfo = { status: info.status, pending: info.pending };
  const state = info.status === 'offline' ? 'offline' : info.status === 'syncing' ? 'syncing' : info.pending ? 'pending' : 'online';
  clearTimeout(calmTimer);
  if (state === 'syncing' || (state === 'pending' && info.status === 'online')) {
    calmTimer = setTimeout(() => paintSync(info, state), 900);
    return;
  }
  paintSync(info, state);
}

let lastPaint = { info: { status: 'online', pending: 0 }, state: 'online' };

/** Paint chips that were just created (e.g. inside a freshly rendered view). */
export function repaintSync() {
  paintSync(lastPaint.info, lastPaint.state);
}

function paintSync(info, state) {
  lastPaint = { info, state };
  for (const chip of document.querySelectorAll('[data-sync]')) {
    chip.dataset.state = state;
    chip.dataset.pending = String(info.pending);
    const text = syncText(info);
    // The workout header has no room for words: a coloured dot and the pending count, full text for AT/hover.
    const compact = chip.dataset.sync === 'workout';
    chip.querySelector('.sync-chip__text').textContent = compact ? (info.pending ? String(info.pending) : '') : text;
    chip.setAttribute('aria-label', `${text}. ${t('sync.flush')}`);
    chip.title = text;
  }
  for (const el of document.querySelectorAll('[data-sync-text]')) el.textContent = syncText(info);
  for (const el of document.querySelectorAll('[data-sync-count]')) el.textContent = String(info.pending);
}

export function currentSync() {
  return syncInfo;
}

function renderNav(routeName) {
  const items = NAV.map((n) => {
    const path = n.key === 'workout' ? workoutPath() : n.key === 'week' ? weekPath() : n.path;
    const active = n.key === routeName || (routeName === 'summary' && n.key === 'workout');
    return h(
      'a',
      {
        class: ['nav__item', n.desktopOnly && 'nav__item--desktop'],
        href: href(path),
        'aria-current': active ? 'page' : null,
        // The 900-1279 px sidebar is an icon rail with the labels hidden: name and tooltip stay.
        'aria-label': t(n.label),
        title: t(n.label),
        dataset: { nav: n.key },
      },
      h('span', { class: 'nav__icon', html: iconSvg(n.icon, 24) }),
      h('span', { class: 'nav__label' }, t(n.label)),
    );
  });
  replaceChildren(
    navEl,
    h('div', { class: 'nav__brand' }, h('span', { class: 'nav__mark', 'aria-hidden': 'true' }), h('span', { class: 'nav__name' }, t('app.name'))),
    h('div', { class: 'nav__list' }, items),
    h('div', { class: 'nav__foot' }, syncChip('sidebar')),
  );
}

function renderBanner(routeName) {
  // Not on the workout itself, and not on the week table: there the block already says "Başladı", and a banner
  // appearing after the first edited cell would push the table down under the cursor.
  const act = routeName === 'workout' || routeName === 'week' ? null : store.activeWorkout();
  if (!act) {
    replaceChildren(bannerSlot);
    return;
  }
  const prog = store.workoutProgress(act.weekNo, act.code);
  const name = workoutName(act.code);
  replaceChildren(
    bannerSlot,
    h(
      'div',
      { class: 'banner', role: 'region', 'aria-label': t('banner.open') },
      h(
        'a',
        { class: 'banner__link', href: href(`/workout/${act.code}`) },
        h('span', { class: 'banner__pulse', 'aria-hidden': 'true' }),
        h('span', { class: 'banner__text' }, t('banner.active', { name, done: prog.doneSlots, total: prog.totalSlots })),
        h('span', { class: 'banner__chev', html: iconSvg('chevronRight', 18) }),
      ),
      restChip(() => navigate(`/workout/${act.code}`)),
    ),
  );
}

/** "Antrenman A" / "Dinlenme 1". */
export function workoutName(code) {
  if (code === 'R1' || code === 'R2') return t('home.restWorkoutTitle', { n: code.slice(1) });
  return t('home.workoutTitle', { code });
}

/**
 * Refresh the chrome for a route.
 * @param {{ name: string }} route
 * @param {{ title: string, chrome?: 'full'|'bare'|'workout' }} info
 */
export function updateChrome(route, info) {
  root.dataset.chrome = info.chrome || 'full';
  root.dataset.route = route.name;
  titleEl.textContent = info.title || '';
  document.title = info.title ? `${info.title} · ${t('app.name')}` : t('app.name');
  if ((info.chrome || 'full') !== 'bare') {
    renderNav(route.name);
    renderBanner(route.name);
  } else {
    replaceChildren(bannerSlot);
  }
  paintSync(lastPaint.info, lastPaint.state); // new chips get the current text at once
  paintRest();
}

export function view() {
  return viewEl;
}
