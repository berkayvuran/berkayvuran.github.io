// App-wide rest timer (one per tab) and its two displays: the docked strip on the workout screen and a compact
// chip (shell banner, and the workout dock while another exercise is shown). Displays are plain elements marked
// with data-rest="big" or data-rest="chip"; every tick repaints whatever displays are in the document, so a screen
// re-render never loses the countdown.
//
// The strip says what comes next ("Sıradaki · Set 2 · 55 kg × 5"): the screen that starts a rest passes that text
// in the meta and keeps it current with setRestNext() while the user adjusts the next set.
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
let meta = readMeta(); // { group, total, slot, name, next, warmIndex }
let left = 0;
let lastBeep = null;
let startedAt = 0; // a display shown within a moment of the start slides in; a re-render later does not replay it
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
  // "Geç" ends the rest on purpose: no end beep, no vibration.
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
 * @param {{ group: string, slot?: string, name?: string, next?: string|null, warmup?: boolean, warmIndex?: number }} m
 *   name: the exercise that started the rest (shown on the chip elsewhere); next: what comes after it
 */
export function startRest(seconds, m) {
  initRestTimer();
  meta = { ...m, total: seconds };
  writeMeta(meta);
  lastBeep = null;
  startedAt = Date.now();
  announce(t('timer.startAnnounce', { d: spokenDuration(seconds) }));
  timer.start(seconds);
}

/** Update the "Sıradaki" line while the rest started by `slot` runs (the user changed the next set). */
export function setRestNext(slot, text) {
  if (!restRunning() || !meta || meta.slot !== slot) return;
  if (meta.next === text) return;
  meta.next = text || null;
  writeMeta(meta);
  paint();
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
    // The strip shows only on the exercise that started the rest (when it says which one); the chip elsewhere.
    const except = el.dataset.restExcept;
    const visible =
      running &&
      (kind !== 'big' || !owner || !meta?.slot || owner === meta.slot) &&
      !(except && meta?.slot && except === meta.slot);
    if (visible && el.hidden) el.toggleAttribute('data-rest-enter', Date.now() - startedAt < 400);
    el.hidden = !visible;
    el.dataset.group = group;
    if (!visible) continue;
    const num = el.querySelector('[data-rest-clock]');
    if (num && num.textContent !== clock) num.textContent = clock;
    if (kind === 'chip') el.setAttribute('aria-label', meta?.name ? t('timer.compactLabelName', { t: clock, name: meta.name }) : t('timer.compactLabel', { t: clock }));
    const fill = el.querySelector('[data-rest-fill]');
    if (fill) fill.style.transform = `scaleX(${Math.max(0, Math.min(1, sec / total))})`;
    const next = el.querySelector('[data-rest-next]');
    if (next) {
      const text = meta?.next || '';
      if (next.textContent !== text) next.textContent = text;
      const label = el.querySelector('[data-rest-label]');
      if (label) label.textContent = text ? t('timer.next') : t('timer.label');
    }
    const name = el.querySelector('[data-rest-name]');
    if (name && name.textContent !== (meta?.name || '')) name.textContent = meta?.name || '';
  }
  // Anything in the workout dock (strip or chip) needs room above the bottom bar.
  const docked = [...document.querySelectorAll('[data-rest-dock] [data-rest]')].some((el) => !el.hidden);
  document.documentElement.classList.toggle('rest-running', docked);
  for (const fn of listeners) fn(running);
}

/**
 * The rest strip: a progress line on its top edge, the clock, what comes next, "+30 sn" and "Geç".
 * @param {string} [slotCode] the exercise this strip belongs to
 */
export function restPanel(slotCode) {
  return h(
    'section',
    { class: 'rest', dataset: { rest: 'big', restSlot: slotCode || null }, hidden: true, 'aria-label': t('timer.label') },
    h('span', { class: 'rest__bar', 'aria-hidden': 'true' }, h('span', { class: 'rest__fill', 'data-rest-fill': '' })),
    h('span', { class: 'rest__clock', 'data-rest-clock': '', 'aria-hidden': 'true' }, '0:00'),
    h(
      'p',
      { class: 'rest__text' },
      h('span', { class: 'rest__label', 'data-rest-label': '' }, t('timer.label')),
      h('span', { class: 'rest__next', 'data-rest-next': '' }),
    ),
    h(
      'div',
      { class: 'rest__actions' },
      h('button', { type: 'button', class: 'btn btn--secondary btn--sm rest__add', 'aria-label': t('timer.addLabel'), onclick: () => addRest(30) }, t('timer.add')),
      h('button', { type: 'button', class: 'btn btn--secondary btn--sm rest__skip', 'aria-label': t('timer.skipLabel'), onclick: () => skipRest() }, t('timer.skip')),
    ),
  );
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
