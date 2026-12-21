// App-wide rest timer (one per tab) and its two displays: the large countdown panel on the workout screen and
// a compact chip (workout header, shell banner). Displays are plain elements marked with data-rest="big" or
// data-rest="chip"; every tick repaints whatever displays are in the document, so a screen re-render never
// loses the countdown.
//
// Screen readers: the digits update every second visually only. One persistent polite live region (on <body>,
// so a re-render or the panel hiding at the end never cuts it off) speaks at the start ("Dinlenme 2 dakika"),
// at 3 seconds and at the end.

import { createTimer } from '../timer.js';
import * as audio from '../audio.js';
import { h } from './dom.js';
import { iconSvg } from './icons.js';
import { t, fmtClock } from '../i18n.js';

const META_KEY = 'vf.rest.meta';
let timer = null;
let meta = readMeta(); // { group, total, slot, week, code }
let left = 0;
let lastBeep = null;
const listeners = new Set();

function readMeta() {
  try {
    return JSON.parse(sessionStorage.getItem(META_KEY) || 'null') || null;
  } catch {
    return null;
  }
}

function writeMeta(m) {
  try {
    if (m) sessionStorage.setItem(META_KEY, JSON.stringify(m));
    else sessionStorage.removeItem(META_KEY);
  } catch {
    /* private mode */
  }
}

let liveEl = null;

/** Speak a short message through the rest timer's live region. */
function announce(text) {
  if (typeof document === 'undefined' || !document.body) return;
  if (!liveEl || !liveEl.isConnected) {
    liveEl = h('div', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-rest-announce': '' });
    document.body.append(liveEl);
  }
  liveEl.textContent = text;
}

/** "2 dakika 30 saniye" / "45 saniye". */
function spokenDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const parts = [];
  if (m) parts.push(t('timer.min', { n: m }));
  if (r || !m) parts.push(t('timer.sec', { n: r }));
  return parts.join(' ');
}

function onTick(sec) {
  left = sec;
  if (sec > 0 && sec <= 3 && lastBeep !== sec) {
    lastBeep = sec;
    audio.countdownBeep();
    if (sec === 3) announce(t('timer.secondsLeft', { n: 3 }));
  }
  paint();
}

let skipping = false;

function onDone() {
  left = 0;
  lastBeep = null;
  // "Atla" ends the rest on purpose: no end beep, no vibration.
  if (!skipping) {
    audio.endBeep();
    try {
      navigator.vibrate?.([120, 80, 120]);
    } catch {
      /* unsupported */
    }
  }
  skipping = false;
  meta = null;
  writeMeta(null);
  announce(t('timer.done'));
  paint();
}

/** Create the timer once (handlers are wired before creation: it resumes a stored rest synchronously). */
export function initRestTimer() {
  if (timer) return;
  timer = createTimer({ onTick, onDone });
  if (!timer.running()) {
    meta = null;
    writeMeta(null);
  }
}

/**
 * Start a rest.
 * @param {number} seconds
 * @param {{ group: string, slot?: string, week?: number, code?: string, warmup?: boolean }} m
 */
export function startRest(seconds, m) {
  initRestTimer();
  meta = { ...m, total: seconds };
  writeMeta(meta);
  lastBeep = null;
  announce(t('timer.startAnnounce', { d: spokenDuration(seconds) }));
  timer.start(seconds);
}

export function addRest(seconds) {
  if (!timer?.running()) return;
  if (meta) {
    meta.total = Math.max(meta.total || 0, timer.remaining() + seconds);
    writeMeta(meta);
  }
  timer.add(seconds);
}

export function skipRest() {
  if (!timer?.running()) return;
  skipping = true;
  timer.skip();
  skipping = false;
}

export function stopRest() {
  timer?.stop();
  meta = null;
  writeMeta(null);
  paint();
}

export function restRunning() {
  return !!timer?.running();
}

export function restMeta() {
  return restRunning() ? meta : null;
}

/** Subscribe to repaint events (running state changes). */
export function onRest(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Repaint every display in the document. */
export function paint() {
  const running = restRunning();
  const sec = running ? timer.remaining() : 0;
  const group = meta?.group || 'G1';
  const total = Math.max(1, meta?.total || sec || 1);
  const clock = fmtClock(sec);
  for (const el of document.querySelectorAll('[data-rest]')) {
    const kind = el.dataset.rest;
    const owner = el.dataset.restSlot;
    // The big panel shows only on the exercise that started the rest (when it says which one).
    const except = el.dataset.restExcept;
    const visible =
      running &&
      (kind !== 'big' || !owner || !meta?.slot || owner === meta.slot) &&
      !(except && meta?.slot && except === meta.slot);
    el.hidden = !visible;
    el.dataset.group = group;
    if (!visible) continue;
    const num = el.querySelector('[data-rest-clock]');
    if (num && num.textContent !== clock) num.textContent = clock;
    if (kind === 'chip') el.setAttribute('aria-label', t('timer.compactLabel', { t: clock }));
    const ring = el.querySelector('[data-rest-ring]');
    if (ring) {
      const c = Number(ring.dataset.c);
      ring.style.strokeDashoffset = String(c * (1 - sec / total));
    }
  }
  const bigShown = [...document.querySelectorAll('[data-rest="big"]')].some((el) => !el.hidden);
  document.documentElement.classList.toggle('rest-running', bigShown);
  for (const fn of listeners) fn(running);
}

/**
 * The large countdown panel.
 * @param {string} [slotCode] the exercise this panel belongs to
 */
export function restPanel(slotCode) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const panel = h(
    'section',
    { class: 'rest', dataset: { rest: 'big', restSlot: slotCode || null }, hidden: true, 'aria-label': t('timer.label') },
    h(
      'div',
      { class: 'rest__dial' },
      h('span', {
        class: 'rest__svg',
        html: `<svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true" focusable="false"><circle cx="60" cy="60" r="${r}" class="rest__track"/><circle cx="60" cy="60" r="${r}" class="rest__ring" data-rest-ring data-c="${c.toFixed(2)}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 60 60)"/></svg>`,
      }),
      h('span', { class: 'rest__clock', 'data-rest-clock': '', 'aria-hidden': 'true' }, '0:00'),
    ),
    h(
      'div',
      { class: 'rest__side' },
      h('span', { class: 'rest__label' }, t('timer.label')),
      h(
        'div',
        { class: 'rest__actions' },
        h('button', { type: 'button', class: 'btn btn--secondary btn--sm', 'aria-label': t('timer.addLabel'), onclick: () => addRest(30) }, t('timer.add')),
        h('button', { type: 'button', class: 'btn btn--primary btn--sm rest__skip', 'aria-label': t('timer.skipLabel'), onclick: () => skipRest() }, t('timer.skip')),
      ),
    ),
  );
  return panel;
}

/**
 * Compact chip. Clicking it runs onClick (e.g. go back to the workout) or skips nothing by default.
 * @param {() => void} [onClick]
 */
export function restChip(onClick, exceptSlot) {
  return h(
    'button',
    { type: 'button', class: 'rest-chip', dataset: { rest: 'chip', restExcept: exceptSlot || null }, hidden: true, onclick: () => onClick?.() },
    h('span', { class: 'rest-chip__icon', html: iconSvg('timer', 16) }),
    h('span', { class: 'rest-chip__clock', 'data-rest-clock': '' }, '0:00'),
  );
}
