// Focus player: the exercise one step at a time (warm-up k, set n, the rest after it, then "done").
//
// The step is derived, never stored: the first warm-up not marked done (only while no set of the exercise is
// logged), else the first set without a logged row, else the exercise is done. While the rest started by this
// exercise runs, the rest state replaces the step; rest-timer.js paints its clock (data-rest="big"), so there is
// one timer only.
//
// The session screen (workout.js) owns the data and passes its helpers in: logging a set goes through the same
// path as the list's ✓ (undo toast, workout start, note carry, rest start).
//
// Mis-tap safety: right after a state swap (Bitti, the rest ending, the next exercise) the new screen's buttons
// ignore taps for a moment, so a double tap on "Bitti" never lands on "Geç" and a double tap on "Geç" never logs a set.

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { stepper } from '../components/stepper.js';
import { addRest, skipRest } from '../components/rest-timer.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import { t, fmtNum, fmtKg, fmtClock, rpeText } from '../i18n.js';
import { isDumbbell, perHandText } from './common.js';

const SETTLE_MS = 600;
let swapAt = 0;

/** A state swap just happened (or is about to): the next screen's buttons wait a moment before taking taps. */
export function markSwap() {
  swapAt = Date.now();
}

function settle(btn) {
  const left = swapAt + SETTLE_MS - Date.now();
  if (left <= 0) return btn;
  btn.disabled = true;
  btn.classList.add('is-settling');
  setTimeout(() => {
    btn.disabled = false;
    btn.classList.remove('is-settling');
  }, left);
  return btn;
}

/** One tap per state: the button goes inert at once (the re-render that follows replaces it). */
function once(fn) {
  return (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    markSwap();
    const r = fn(btn);
    if (r === false) {
      btn.disabled = false;
      swapAt = 0;
    } else if (r && typeof r.then === 'function') {
      // A confirmation that was cancelled leaves the screen as it was: the button works again.
      r.then(() => {
        if (btn.isConnected) btn.disabled = false;
      });
    }
  };
}

// ── live region (outside the view: a re-render must not cut it off) ──
let liveEl = null;
let lastSaid = '';

/** Say the step once when it changes ("Set 2 / 4"); an empty text resets, so the same step is said again later. */
export function announceStep(text) {
  if (!text) {
    lastSaid = '';
    return;
  }
  if (text === lastSaid || typeof document === 'undefined' || !document.body) return;
  lastSaid = text;
  if (!liveEl || !liveEl.isConnected) {
    liveEl = h('div', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-player-announce': '' });
    document.body.append(liveEl);
  }
  liveEl.textContent = text;
}

/**
 * The current step of an exercise.
 * @returns {{ kind: 'weight' } | { kind: 'warm', k: number, total: number, kg: number, reps: string|null }
 *   | { kind: 'set', n: number, total: number } | { kind: 'done' }}
 */
export function stepOf({ sl, d, logged, weight, askWeight }) {
  const sc = engine.parseScheme(sl.scheme);
  if (askWeight) return { kind: 'weight' }; // no planned weight yet: he sets it and says so, then the warm-ups
  if (!logged.length && !sl.bodyweight) {
    const vals = engine.warmups(weight, sl.warmups);
    const reps = store.warmupRepsFor(sl);
    const done = d.warm[sl.code] || [];
    for (let k = 0; k < vals.length; k++) {
      if (done[k] || vals[k] === null || vals[k] === undefined) continue;
      return { kind: 'warm', k, total: vals.length, kg: vals[k], reps: reps[k] || null };
    }
  }
  const nos = new Set(logged.map((x) => x.set_no));
  for (let n = 1; n <= sc.sets; n++) if (!nos.has(n)) return { kind: 'set', n, total: sc.sets };
  return { kind: 'done' };
}

/** Text for the live region and the screen's data-step. */
export function stepKey(step, resting) {
  if (resting) return 'rest';
  if (step.kind === 'weight') return 'weight';
  if (step.kind === 'warm') return `warm-${step.k + 1}`;
  if (step.kind === 'set') return `set-${step.n}`;
  return 'done';
}

export function stepLabel(step, name) {
  if (step.kind === 'weight') return t('player.weightTitle');
  if (step.kind === 'warm') return t('player.warmup', { k: step.k + 1, n: step.total });
  if (step.kind === 'set') return t('player.set', { n: step.n, total: step.total });
  return t('player.exerciseDone', { name });
}

/**
 * Step markers: warm-ups, then sets (done, current, upcoming). The set group opens the list once a set is logged
 * (corrections live there).
 */
function rail(o) {
  const { sl, d, logged, weight, step, resting, onShowList } = o;
  const sc = engine.parseScheme(sl.scheme);
  const vals = sl.bodyweight ? [] : engine.warmups(weight, sl.warmups);
  const warmDone = d.warm[sl.code] || [];
  const nos = new Set(logged.map((x) => x.set_no));
  const dot = (state) => h('span', { class: ['player__dot', `is-${state}`], 'aria-hidden': 'true' });
  const warmState = (k) => {
    if (warmDone[k] || logged.length) return 'done';
    if (!resting && step.kind === 'warm' && step.k === k) return 'current';
    return 'todo';
  };
  const setState = (n) => {
    if (nos.has(n)) return 'done';
    if (!resting && step.kind === 'set' && step.n === n) return 'current';
    return 'todo';
  };
  const warmCount = vals.length ? vals.filter((_, k) => warmState(k) === 'done').length : 0;
  const warm = vals.length
    ? h('span', { class: 'player__track', role: 'img', 'aria-label': t('player.railWarm', { n: warmCount, total: vals.length }) },
        h('span', { class: 'player__track-label', 'aria-hidden': 'true' }, t('workout.warmups')),
        h('span', { class: 'player__dots' }, vals.map((_, k) => dot(warmState(k)))))
    : null;
  const setsInner = [
    h('span', { class: 'player__track-label', 'aria-hidden': 'true' }, t('player.railSets')),
    h('span', { class: 'player__dots' }, Array.from({ length: sc.sets }, (_, i) => dot(setState(i + 1)))),
  ];
  const sets = logged.length
    ? h('button', {
        type: 'button',
        class: ['player__track', 'player__track--btn'],
        'data-action': 'rail-sets',
        'aria-label': t('player.railSetsOpen', { n: logged.length, total: sc.sets }),
        onclick: onShowList,
      }, setsInner)
    : h('span', { class: 'player__track', role: 'img', 'aria-label': t('player.railSetsLabel', { n: 0, total: sc.sets }) }, setsInner);
  // The switch to the full list sits at the end of the rail; the chip of another exercise's rest takes its place.
  return h('div', { class: 'player__rail' }, warm, sets, o.restChip || null, o.viewToggle || null);
}

/**
 * @param {object} o
 * @param {object} o.sl slot
 * @param {object} o.d session draft
 * @param {Array} o.logged logged rows of the slot
 * @param {number|null} o.weight working weight
 * @param {object} o.step from stepOf()
 * @param {boolean} o.resting this exercise's rest runs
 * @param {string|null} o.nextName the exercise to do after this one (one skipped earlier counts), null when all are done
 * @param {HTMLElement|null} [o.restChip] chip back to another exercise's rest (phone), shown in the rail
 * @param {HTMLElement} o.head exercise header
 * @param {HTMLElement} o.viewToggle the switch to the full set list
 * @param {HTMLElement} o.notes notes disclosure
 * @param {HTMLElement|null} o.weightBlock the working-weight block (set step), null for bodyweight
 * @param {(n: number) => number} o.repsFor reps drafted for set n (default filled in)
 * @param {(n: number, v: number) => void} o.setReps
 * @param {(sc: object, n: number) => string} o.targetText
 * @param {number} o.restSec rest after a set of this exercise
 * @param {() => boolean} o.onWeightOk the weight is set (false while it is still empty)
 * @param {(k: number) => void} o.onWarmDone
 * @param {(n: number) => boolean} o.onSetDone false when nothing was logged (no weight yet)
 * @param {() => void} o.onNext
 * @param {() => void} o.onFinish
 * @param {() => void} o.onShowList
 * @param {{ text: string, next: HTMLElement|null }} o.doneInfo sets line and next-week line of the exercise
 * @param {string} o.fkBase
 */
export function playerView(o) {
  const { sl, step, resting } = o;
  const sc = engine.parseScheme(sl.scheme);
  let stage;
  if (resting) stage = restStage(o);
  else if (step.kind === 'weight') stage = weightStage(o);
  else if (step.kind === 'warm') stage = warmStage(o, sc);
  else if (step.kind === 'set') stage = setStage(o, sc);
  else stage = doneStage(o);

  const key = stepKey(step, resting);
  const view = h(
    'section',
    {
      class: ['player', resting && 'is-resting'],
      dataset: { group: sl.group, slot: sl.code, step: key, announce: resting ? '' : stepLabel(step, sl.exercise) },
      'aria-labelledby': `${o.fkBase}-name`,
    },
    h('div', { class: 'player__screen' },
      o.head,
      rail(o),
      stage),
    o.notes,
  );
  // Right after a swap nothing on the new screen takes a tap, the steppers included (see SETTLE_MS).
  const left = swapAt + SETTLE_MS - Date.now();
  if (left > 0) {
    view.classList.add('is-settling');
    setTimeout(() => view.classList.remove('is-settling'), left);
  }
  return view;
}

function weightStage(o) {
  return h(
    'div',
    { class: 'player__stage player__stage--weight' },
    h('div', { class: 'player__body' },
      caption(t('player.weightTitle')),
      h('p', { class: 'player__sub' }, t('player.weightSub')),
      o.weightBlock),
    h('div', { class: 'player__actions' },
      settle(h('button', { type: 'button', class: 'btn btn--primary btn--block player__done', 'data-action': 'step-weight', onclick: once(() => o.onWeightOk()) }, t('player.weightOk')))),
  );
}

function caption(text, extra) {
  return h('p', { class: 'player__caption' }, h('span', { class: 'player__caption-main' }, text), extra);
}

function doneButton(label, onclick) {
  return settle(h('button', { type: 'button', class: 'btn btn--primary btn--block player__done', 'data-action': 'step-done', onclick: once(onclick) }, label));
}

function warmStage(o) {
  const { step } = o;
  return h(
    'div',
    { class: 'player__stage player__stage--warm' },
    h('div', { class: 'player__body' },
      caption(t('player.warmup', { k: step.k + 1, n: step.total })),
      h('p', { class: 'player__big' },
        h('span', { class: 'player__big-num' }, fmtNum(step.kg)),
        h('span', { class: 'player__big-unit' }, 'kg'),
        step.reps ? h('span', { class: 'player__big-reps' }, `× ${step.reps}`) : null),
      isDumbbell(o.sl.exercise) ? h('p', { class: 'player__sub' }, perHandText(step.kg)) : null,
      // The working weight: a quiet line with "Değiştir"; tapping it brings the −/+ block so the plan can be
      // adjusted before the first warm-up (the warm-up weights follow).
      o.weightBlock
        ? h('div', { class: 'player__edit' }, h('p', { class: 'player__sub' }, t('workout.weight')), o.weightBlock)
        : o.weight !== null && o.weight !== undefined
          ? h('button', { type: 'button', class: 'link-btn player__sub player__sub-btn', 'data-action': 'edit-weight', onclick: o.onEditWeight },
              `${t('player.workingWeight', { kg: fmtKg(o.weight) })} · ${t('player.changeWeight')}`)
          : null),
    h('div', { class: 'player__actions' },
      doneButton(t('player.done'), () => o.onWarmDone(step.k)),
      h('p', { class: 'player__hint' }, t('player.restAfter', { t: fmtClock(store.warmupRestSeconds()) }))),
  );
}

function setStage(o, sc) {
  const { step, fkBase } = o;
  const n = step.n;
  const target = o.targetText(sc, n);
  // One line under the caption says how hard the set should be: the "+" set is as many as he can, an RPE set leaves reps.
  const effort = sc.plus && n === sc.sets ? t('player.amrap') : o.sl.rpe ? `${t('workout.rpe', { v: o.sl.rpe })} · ${rpeText(o.sl.rpe)}` : '';
  const sub = [o.sl.bodyweight ? t('workout.bodyweight') : '', effort].filter(Boolean).join(' · ');
  const reps = stepper({
    value: o.repsFor(n),
    step: 1,
    min: 0,
    max: 200,
    size: 'xl',
    label: t('workout.repsLabel', { n }),
    unit: t('player.repsUnit'),
    fk: `${fkBase}-pr-${n}`,
    onChange: (v) => o.setReps(n, v ?? 0),
  });
  return h(
    'div',
    { class: 'player__stage player__stage--set' },
    h('div', { class: 'player__body' },
      caption(t('player.set', { n, total: step.total }),
        target ? h('span', { class: 'player__caption-extra' }, h('span', { class: 'player__target' }, t('player.target', { v: target }))) : null),
      sub ? h('p', { class: 'player__sub' }, sub) : null,
      o.weightBlock,
      h('div', { class: 'player__reps' }, reps)),
    h('div', { class: 'player__actions' },
      doneButton(t('player.done'), () => o.onSetDone(n)),
      h('p', { class: 'player__hint' }, t('player.restAfter', { t: fmtClock(o.restSec) }))),
  );
}

function restStage(o) {
  const btn = (action, cls, label, aria, fn) => settle(h('button', {
    type: 'button',
    class: ['btn', 'btn--secondary', 'player-rest__btn', cls],
    'data-action': action,
    'aria-label': aria,
    onclick: (e) => {
      if (e.currentTarget.disabled) return;
      fn();
    },
  }, label));
  return h(
    'div',
    { class: 'player__stage player__stage--rest' },
    h('section', { class: 'player-rest', dataset: { rest: 'big', restSlot: o.sl.code }, hidden: true, 'aria-label': t('timer.label') },
      h('p', { class: 'player-rest__title' }, t('timer.label')),
      h('span', { class: 'player-rest__clock', 'data-rest-clock': '', 'aria-hidden': 'true' }, '0:00'),
      h('span', { class: 'player-rest__bar', 'aria-hidden': 'true' }, h('span', { class: 'player-rest__fill', 'data-rest-fill': '' })),
      h('p', { class: 'player-rest__next' },
        h('span', { class: 'player-rest__label', 'data-rest-label': '' }, t('player.restNext')),
        h('span', { class: 'player-rest__next-text', 'data-rest-next': '' })),
      h('div', { class: 'player-rest__actions' },
        btn('rest-add', 'player-rest__add', t('timer.add'), t('timer.addLabel'), () => addRest(30)),
        btn('rest-skip', 'player-rest__skip', t('timer.skip'), t('timer.skipLabel'), () => skipRest()))),
  );
}

function doneStage(o) {
  const { sl } = o;
  const primary = !o.nextName
    ? settle(h('button', { type: 'button', class: 'btn btn--primary btn--block player__done', 'data-action': 'step-finish', onclick: once(() => o.onFinish()) }, t('workout.finishAction')))
    : settle(h('button', { type: 'button', class: 'btn btn--primary btn--block player__done', 'data-action': 'step-next', onclick: once(() => o.onNext()) },
        h('span', { class: 'player__done-text' }, t('player.nextExercise', { name: o.nextName })),
        h('span', { class: 'btn__icon', html: iconSvg('chevronRight', 20) })));
  return h(
    'div',
    { class: 'player__stage player__stage--done' },
    h('div', { class: 'player__body player__body--done' },
      h('span', { class: 'player__done-mark', html: iconSvg('check', 28), 'aria-hidden': 'true' }),
      h('h3', { class: 'player__done-title' }, t('player.exerciseDone', { name: sl.exercise })),
      h('p', { class: 'player__done-sets' }, o.doneInfo.text),
      o.doneInfo.next),
    h('div', { class: 'player__actions' }, primary),
  );
}
