// #/workout/:code: the session (one exercise per view), its summary once finished, or a short state message
// when the workout is skipped / not open this week.
//
// The route carries no week. The week is pinned for the session ({ weekNo, code } in sessionStorage) so that
// finishing the last open workout of a week, which advances position(), still shows that workout's summary.
// The pin is dropped when the summary is left.
//
// Drafts (current exercise, working weight, reps per set, note) live in a module object mirrored to
// sessionStorage, never in the DOM, so a re-render or a reload keeps them.
//
// Notes: an exercise note is stored on the first logged set of that exercise (set_logs.note). It is saved when
// the field loses focus (and when the exercise or the workout is left), quietly: the screen already shows it,
// so a save never re-renders the field under the user's finger. A note typed before any set is logged is kept
// in the draft and written with the first ✓.
//
// The workout starts (started_at) with its first ✓, not when the screen opens.

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { stepper } from '../components/stepper.js';
import { openSheet, confirmDialog } from '../components/sheet.js';
import { toast } from '../components/toast.js';
import { gifThumb } from '../components/gif.js';
import { restPanel, restChip, startRest, stopRest, restMeta, restRunning, setRestNext, onRest, paint as paintRest } from '../components/rest-timer.js';
import { renderState } from '../components/dom.js';
import { playerView, stepOf, markSwap, announceStep } from './player.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import * as actions from '../actions.js';
import * as wakelock from '../wakelock.js';
import { href } from '../router.js';
import { t, fmtKg, fmtNum, fmtReps, fmtDate, fmtScheme, fmtClock } from '../i18n.js';
import { groupBadge, schemeChip, rpeBadge, empty, isDumbbell, perHandText } from './common.js';
import { workoutName, syncChip } from './shell.js';

const PIN_KEY = 'vf.workout.pin';
const DRAFT_KEY = 'vf.workout.draft';
const VIEW_KEY = 'vf.workoutView'; // 'focus' (default: one step at a time, ui/player.js) | 'list' (every set)

const DRAFT_MAX_MS = 12 * 3600 * 1000; // an older draft is dropped (see loadDrafts, which needs this already set)
const RESUME_MS = 2 * 3600 * 1000; // a start within this time goes straight back to the session

const drafts = loadDrafts(); // one per workout, by key: a look at another workout does not lose this one's
let draft = null; // the one on screen: { key, at, index, weights, reps, notes, warm, notesOpen, edit, weightEdit, weightOk }
let mode = null; // 'session' | 'summary' | 'skipped' | 'closed'
let focusNext = null;
let setToast = null; // the "Set n kaydedildi · Geri al" toast; it belongs to the moment, so leaving the exercise closes it
let session = null; // { ctx, weekNo, code } of the session on screen (auto-advance acts on it only)
let restOff = null; // unsubscribe of the rest listener, while the workout screen is mounted
let restSlotWas = null; // the slot whose rest was running at the last paint (null: no rest)
let lastStep = null; // "<slot>:<step>" the player showed last (scroll to the top and announce on change)

/** How the exercise is shown: the focus player (default) or the full set list. */
export function viewMode() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'focus';
  } catch {
    return 'focus';
  }
}

function setViewMode(ctx, v) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* private mode */
  }
  lastStep = null;
  ctx.rerender();
  requestAnimationFrame(() => window.scrollTo(0, 0));
}

/** The quiet switch between the two views; same spot in both (right of "Geçen hafta"). */
function viewToggle(ctx) {
  const focus = viewMode() === 'focus';
  return h('button', {
    type: 'button',
    class: 'link-btn ex__view',
    'data-action': focus ? 'view-list' : 'view-focus',
    'aria-label': focus ? t('player.viewListLabel') : t('player.viewFocusLabel'),
    onclick: () => setViewMode(ctx, focus ? 'list' : 'focus'),
  }, focus ? t('player.viewList') : t('player.viewFocus'));
}

function closeSetToast() {
  setToast?.close();
  setToast = null;
}

function readJSON(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeJSON(key, v) {
  try {
    if (v === null || v === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode */
  }
}

// Drafts live in localStorage: iOS drops a home-screen app from memory (sessionStorage goes with it) as soon as
// he spends a while in another app between sets, and the warm-ups, weight and reps of the session must still be there.
// An old draft is dropped: a workout opened again on another day starts clean.
function loadDrafts() {
  try {
    const all = Object.entries(JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'));
    return Object.fromEntries(all.filter(([key, d]) => d && d.key === key && isFresh(d)));
  } catch {
    return {};
  }
}

function isFresh(d) {
  return Date.now() - (d.at || 0) < DRAFT_MAX_MS;
}

/**
 * The workout to go straight back to when the app is started afresh (iOS closed it between two sets), or null.
 * Only a session he touched in the last two hours, still open this week, with a warm-up or a set done.
 */
export function resumePath() {
  const pos = store.position();
  if (!pos) return null;
  for (const d of Object.values(drafts).sort((a, b) => b.at - a.at)) {
    if (Date.now() - d.at > RESUME_MS) return null;
    const [pid, wk, code] = d.key.split(':');
    if (pid !== String(store.get().program?.id) || pos.weekNo !== Number(wk) || !pos.pending.includes(code)) continue;
    const begun = store.workoutProgress(pos.weekNo, code).loggedSets > 0 || Object.values(d.warm || {}).some((w) => (w || []).some(Boolean));
    if (begun) return `/workout/${code}`;
  }
  return null;
}

function readPin() {
  return readJSON(PIN_KEY);
}

function setPin(weekNo, code) {
  writeJSON(PIN_KEY, { weekNo, code });
}

function clearPin() {
  writeJSON(PIN_KEY, null);
}

function draftFor(weekNo, code) {
  const key = `${store.get().program.id}:${weekNo}:${code}`;
  if (!draft || draft.key !== key || !isFresh(draft)) draft = drafts[key] && isFresh(drafts[key]) ? drafts[key] : null;
  if (!draft) {
    // A new draft (first open, or the last one was too old) starts on the first exercise that
    // still has an open set: a resumed workout does not reopen on a finished exercise.
    const slots = store.slotsForWorkout(code);
    const open = slots.findIndex((s) => store.setsFor(weekNo, code, s.code).length < store.setCount(s));
    draft = { key, at: Date.now(), index: Math.max(0, open), weights: {}, reps: {}, notes: {}, warm: {}, notesOpen: {}, edit: {} };
    drafts[key] = draft;
  }
  draft.notesOpen ||= {};
  draft.edit ||= {}; // "slot:setNo" of logged sets opened again for a correction
  return draft;
}

function saveDraft() {
  if (draft) draft.at = Date.now();
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  } catch {
    /* private mode */
  }
}

/** The workout is finished or reset: nothing of its draft stays. */
function dropDraft(weekNo, code) {
  const key = `${store.get().program?.id}:${weekNo}:${code}`;
  delete drafts[key];
  if (draft?.key === key) draft = null;
  saveDraft();
}

/** Write the note drafts of this workout that have a logged set to carry them (quietly, no re-render). */
function flushNotes(weekNo, code, d = draft) {
  if (!d || !d.notes) return;
  for (const slotCode of Object.keys(d.notes)) {
    if (actions.saveNote(weekNo, code, slotCode, d.notes[slotCode], { silent: true })) delete d.notes[slotCode];
  }
  saveDraft();
}

// The app may be closed while it is hidden: write pending notes when the page goes hidden.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !draft || !draft.key) return;
    const parts = String(draft.key).split(':');
    if (parts.length < 3) return;
    const code = parts[parts.length - 1];
    const weekNo = Number(parts[parts.length - 2]);
    if (Number.isFinite(weekNo) && code) flushNotes(weekNo, code);
  });
}

/**
 * A weight override was written for (weekNo, slotCode) (Program, Hafta): a weight typed earlier in the session
 * draft would hide it, so drop that draft weight unless the slot already has a logged set that week.
 */
export function clearDraftWeight(weekNo, slotCode) {
  const code = store.slot(slotCode)?.workout
    || (store.get().program?.config?.rest || []).find((r) => r.code === slotCode)?.workout;
  const d = drafts[`${store.get().program?.id}:${weekNo}:${code}`];
  if (!d || !(slotCode in d.weights)) return;
  if (store.setsFor(weekNo, code, slotCode).length) return;
  delete d.weights[slotCode];
  saveDraft();
}

/** Which week and view the route shows. */
function resolve(code) {
  const pin = readPin();
  if (pin && pin.code === code) {
    const w = store.workout(pin.weekNo, code);
    if (w && w.finished_at && !w.skipped) return { weekNo: pin.weekNo, mode: 'summary' };
  }
  const pos = store.position();
  if (!pos || pos.cycleComplete || !store.workoutCodes(pos.weekNo).includes(code)) return { weekNo: pos?.weekNo ?? 1, mode: 'closed' };
  const state = store.workoutState(pos.weekNo, code);
  if (state === 'done') return { weekNo: pos.weekNo, mode: 'summary' };
  if (state === 'skipped') return { weekNo: pos.weekNo, mode: 'skipped' };
  return { weekNo: pos.weekNo, mode: 'session' };
}

export function title(ctx) {
  return workoutName(ctx.route.params.code);
}

export function chrome() {
  return mode === 'session' ? 'workout' : 'full';
}

// ── helpers per slot ──

function targetText(sc, setNo) {
  if (sc.kind === 'total_reps') return `${sc.min}-${sc.max}`;
  if (sc.max === true) return 'max';
  if (sc.target === undefined) return '';
  return sc.plus && setNo === sc.sets ? `${sc.target}+` : String(sc.target);
}

function defaultReps(sl, sc, setNo, last) {
  const prev = last?.reps?.[setNo - 1];
  const hasPrev = typeof prev === 'number' && prev > 0;
  if (sc.kind === 'last_set') {
    if (sc.plus && setNo === sc.sets && hasPrev && prev >= sc.target) return prev;
    return sc.target;
  }
  if (sc.kind === 'total_reps') return hasPrev ? prev : sc.min;
  if (sc.max === true) return hasPrev ? prev : 10;
  return hasPrev ? prev : sc.target ?? 10;
}

function currentWeight(weekNo, code, sl, d) {
  if (sl.bodyweight) return null;
  if (d.weights[sl.code] !== undefined) return d.weights[sl.code];
  const logged = store.setsFor(weekNo, code, sl.code).filter((x) => x.weight_kg !== null && x.weight_kg !== undefined);
  if (logged.length) return Number(logged[logged.length - 1].weight_kg);
  return store.plannedWeight(sl.code, weekNo);
}

function groupOf(sl) {
  return sl.group || 'G1';
}

// ── session view ──

function renderSession(ctx, weekNo, code) {
  const slots = store.slotsForWorkout(code);
  const d = draftFor(weekNo, code);
  if (d.index >= slots.length) d.index = Math.max(0, slots.length - 1);
  const sl = slots[d.index];
  const prog = store.workoutProgress(weekNo, code);
  const isRest = code === 'R1' || code === 'R2';
  const focus = viewMode() === 'focus';
  session = { ctx, weekNo, code };

  const go = (i) => goTo(ctx, weekNo, code, i);

  const isLast = d.index >= slots.length - 1;
  const ownerOfRest = () => {
    const m = restMeta();
    const i = m ? slots.findIndex((s) => s.code === m.slot) : -1;
    if (i >= 0) go(i);
  };

  // Finishing is rare: a quiet text button, shown once something is logged (the last exercise also offers it in
  // the bottom bar, in thumb reach).
  const finishBtn = prog.loggedSets
    ? h('button', { type: 'button', class: 'link-btn wo__finish', 'data-action': 'finish', onclick: () => finish(ctx, weekNo, code, prog) }, t('workout.finish'))
    : null;

  const pct = prog.totalSets ? (prog.loggedSets / prog.totalSets) * 100 : 0;
  const bar = h(
    'header',
    { class: 'wo__bar' },
    h('a', { class: 'icon-btn', href: href('/home'), 'aria-label': t('workout.exit'), html: iconSvg('chevronLeft', 24) }),
    h(
      'div',
      { class: 'wo__titles' },
      h('h1', { class: 'wo__title' }, workoutName(code)),
      h('span', { class: 'wo__sub' }, isRest ? t('workout.restWeekSub') : t('workout.weekSub', { n: weekNo })),
    ),
    h('button', { type: 'button', class: 'wo__pos', 'aria-label': t('workout.overviewLabel'), 'data-action': 'overview', onclick: () => openOverview(ctx, weekNo, code, slots, go) },
      h('span', { class: 'wo__pos-text' }, t('workout.position', { i: d.index + 1, n: slots.length })),
      h('span', { class: 'wo__pos-icon', html: iconSvg('list', 18), 'aria-hidden': 'true' })),
    syncChip('workout'),
    finishBtn,
    // Workout progress: a thin line on the bar's bottom edge.
    h('div', { class: 'wo__track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(prog.totalSets), 'aria-valuenow': String(prog.loggedSets), 'aria-label': t('workout.done', { n: prog.loggedSets, total: prog.totalSets }) },
      h('span', { class: 'wo__fill', style: `width:${pct}%` })),
  );

  // Wide screens show the exercise list beside the exercise (the phone opens it as a sheet); the discard
  // action lives at the end of whichever list is shown, once something is logged.
  const overview = h(
    'nav',
    { class: 'wo__overview', 'aria-label': t('workout.overview') },
    h('ol', { class: 'ov-list' }, slots.map((s, i) => overviewItem(weekNo, code, s, i, i === d.index, () => go(i)))),
    prog.loggedSets
      ? h('button', { type: 'button', class: 'link-btn link-btn--danger wo__discard', 'data-action': 'discard', onclick: () => discard(ctx, weekNo, code) },
          h('span', { html: iconSvg('undo', 16), 'aria-hidden': 'true' }), t('workout.discard'))
      : null,
  );

  // The rest dock: the strip on the exercise that started the rest, a chip back to it on every other exercise.
  // Phone: fixed right above the bottom bar. Desktop: under the exercise list, never over the sets.
  const chip = restChip(ownerOfRest, sl?.code);
  chip.classList.add('rest-chip--dock');
  chip.append(
    h('span', { class: 'rest-chip__text' },
      h('span', { class: 'rest-chip__label' }, t('timer.label')),
      h('span', { class: 'rest-chip__name', 'data-rest-name': '' })),
    h('span', { class: 'rest-chip__chev', html: iconSvg('chevronRight', 18), 'aria-hidden': 'true' }),
  );
  // The focus player shows this exercise's rest itself (one big clock): the dock keeps only the chip for another
  // exercise's rest.
  const dock = h('div', { class: 'wo__dock', 'data-rest-dock': '' }, focus ? null : restPanel(sl?.code), chip);
  // On the phone the player keeps the bottom free for "Bitti": another exercise's rest shows as a small chip in the
  // step rail instead of the docked one (phone.css hides the dock in focus mode).
  let railChip = null;
  if (focus) {
    railChip = restChip(ownerOfRest, sl?.code);
    railChip.classList.add('rest-chip--rail');
  }

  // In the player "Bitti" is the one primary action: the bottom bar stays secondary there.
  const nav = h(
    'nav',
    { class: 'wo__nav', 'aria-label': t('workout.overview') },
    h('button', { type: 'button', class: 'btn btn--secondary', 'data-action': 'prev', disabled: d.index === 0, 'aria-label': t('workout.prevLabel'), onclick: () => go(d.index - 1) },
      h('span', { class: 'btn__icon', html: iconSvg('chevronLeft', 20) }), t('workout.prev')),
    isLast
      ? h('button', {
          type: 'button',
          class: ['btn', prog.loggedSets && !focus ? 'btn--primary' : 'btn--secondary', 'wo__finish-nav'],
          'data-action': 'finish-nav',
          onclick: () => finish(ctx, weekNo, code, prog),
        }, t('workout.finishAction'))
      : h('button', {
          type: 'button',
          class: ['btn', exerciseComplete(weekNo, code, sl) && !focus ? 'btn--primary' : 'btn--secondary'],
          'data-action': 'next',
          'aria-label': t('workout.nextLabel'),
          onclick: () => go(d.index + 1),
        }, t('workout.next'), h('span', { class: 'btn__icon', html: iconSvg('chevronRight', 20) })),
  );

  let main = empty(t('progress.noData'));
  if (sl) main = focus ? playerScreen(ctx, weekNo, code, sl, d, isRest, slots, prog, railChip) : exerciseView(ctx, weekNo, code, sl, d, isRest);

  return h(
    'div',
    { class: ['wo', focus && 'wo--focus'], dataset: { group: groupOf(sl), code, week: weekNo, view: focus ? 'focus' : 'list' } },
    bar,
    h('div', { class: 'wo__body' },
      h('div', { class: 'wo__side' }, overview, dock),
      main),
    // The player has no bottom bar: the step flow, the done step's "Sıradaki hareket" and the exercise list (1 / 6)
    // are the only ways to move, so nothing competes with "Bitti". The list view keeps Önceki / Sonraki.
    focus ? null : nav,
  );
}

/** Show exercise i of the workout (notes written, the set toast closed, back to the top). */
function goTo(ctx, weekNo, code, i) {
  const slots = store.slotsForWorkout(code);
  const d = draftFor(weekNo, code);
  flushNotes(weekNo, code);
  closeSetToast();
  d.index = Math.max(0, Math.min(slots.length - 1, i));
  markSwap(); // the second tap of a double tap must not land on the new screen's "Bitti"
  saveDraft();
  ctx.rerender();
  requestAnimationFrame(() => window.scrollTo(0, 0));
}

/** The exercise in the focus player (ui/player.js), wired to the same data paths as the list. */
function playerScreen(ctx, weekNo, code, sl, d, isRest, slots, prog, railChip) {
  const fkBase = `wo-${sl.code}`;
  const sc = engine.parseScheme(sl.scheme);
  const logged = store.setsFor(weekNo, code, sl.code);
  const last = isRest ? null : store.lastLog(sl.code, weekNo);
  const weight = currentWeight(weekNo, code, sl, d);
  const reps = (d.reps[sl.code] ||= {});
  const askWeight = !sl.bodyweight && !logged.length && !d.weightOk?.[sl.code] && store.plannedWeight(sl.code, weekNo) === null;
  const step = stepOf({ sl, d, logged, weight, askWeight });
  const meta = restMeta();
  const resting = !!(meta && meta.slot === sl.code && restRunning());
  const nextIndex = nextOpenIndex(weekNo, code, slots, d.index);
  const repsFor = (n) => {
    if (reps[n] === undefined || reps[n] === null) reps[n] = defaultReps(sl, sc, n, last);
    return reps[n];
  };
  const doneInfo = step.kind === 'done' ? exerciseResult(weekNo, code, sl, isRest) : null;

  return playerView({
    sl,
    d,
    logged,
    weight,
    step,
    resting,
    nextName: nextIndex >= 0 ? slots[nextIndex].exercise : null,
    fkBase,
    restChip: railChip,
    head: exerciseHead(ctx, weekNo, sl, isRest, last, fkBase, true),
    notes: notesField(weekNo, code, sl, d, fkBase),
    // The weight block shows on set steps, and on warm-up steps once "Değiştir" is tapped (the gym may not have
    // the planned weight, and the warm-ups derive from the working weight).
    weightBlock: !sl.bodyweight && (step.kind === 'set' || step.kind === 'weight' || d.weightEdit?.[sl.code]) ? workingWeightBlock(ctx, weekNo, code, sl, d, weight, fkBase, {}) : null,
    onEditWeight: () => {
      (d.weightEdit ||= {})[sl.code] = true;
      saveDraft();
      ctx.rerender();
    },
    onWeightOk: () => {
      if (weight === null || weight === undefined) {
        typeWeight();
        return false;
      }
      (d.weightOk ||= {})[sl.code] = true;
      saveDraft();
      ctx.rerender();
      return true;
    },
    repsFor,
    setReps: (n, v) => {
      reps[n] = v;
      saveDraft();
    },
    targetText,
    restSec: store.restSeconds(sl.group),
    doneInfo,
    onWarmDone: (k) => {
      (d.warm[sl.code] ||= [])[k] = true;
      if (d.weightEdit) delete d.weightEdit[sl.code]; // the weight was set for this step; the next one is quiet again
      saveDraft();
      startRest(store.warmupRestSeconds(), {
        group: sl.group, slot: sl.code, name: sl.exercise, warmup: true, warmIndex: k,
        next: nextUp(weekNo, code, sl, d, { warmIndex: k, numbered: true }),
      });
      ctx.rerender();
    },
    onSetDone: (n) => {
      repsFor(n);
      return logSet(ctx, weekNo, code, sl, n, reps, null, d);
    },
    onNext: () => goTo(ctx, weekNo, code, nextIndex),
    onFinish: () => finish(ctx, weekNo, code, prog),
    viewToggle: viewToggle(ctx),
    onShowList: () => setViewMode(ctx, 'list'),
  });
}

/** Sets line ("5 / 5 / 5 / 8 @ 52,5 kg") and next-week line of an exercise, as on the summary cards. */
function exerciseResult(weekNo, code, sl, isRest) {
  const rows = store.setsFor(weekNo, code, sl.code);
  const repsArr = engine.repsBySetNo(rows);
  const working = engine.workingWeight(store.history(), store.get().program.id, weekNo, sl.code);
  const text = rows.length
    ? `${fmtReps(repsArr)}${sl.bodyweight || working === null ? '' : ` @ ${fmtKg(working)}`}`
    : t('summary.noSets');
  let next = null;
  if (!isRest && rows.length && !sl.bodyweight) {
    const ex = engine.nextWeightExplanation(sl, working, repsArr);
    const arrow = ex.delta === 'up' ? 'arrowUp' : ex.delta === 'down' ? 'arrowDown' : 'arrowRight';
    next = h(
      'div',
      { class: ['next', `next--${ex.delta || 'keep'}`], 'data-delta': ex.delta || '' },
      h('span', { class: 'next__arrow', html: iconSvg(arrow, 18), 'aria-hidden': 'true' }),
      h('span', { class: 'next__label' }, t('summary.next')),
      h('strong', { class: 'next__kg' }, fmtKg(ex.next)),
      h('span', { class: 'next__reason', 'data-reason': '' }, ex.reason),
    );
  }
  return { rows, repsArr, working, text, next };
}

// ── focus player: the rest listener (auto-advance) ──

/**
 * Every paint of the rest timer calls this; only an edge matters (a rest starts, ends or moves to another
 * exercise). The decision waits for a microtask: stopRest() inside undo / finish / discard paints before the store
 * changes, and the decision must see the result of the whole action.
 */
function onRestPaint(running) {
  const slot = running ? (restMeta()?.slot ?? '') : null;
  if (slot === restSlotWas) return;
  const ended = restSlotWas;
  restSlotWas = slot;
  queueMicrotask(() => afterRestEdge(ended, slot));
}

let waitingForBlur = false;

function afterRestEdge(ended, started) {
  if (mode !== 'session' || !session || viewMode() !== 'focus') return;
  // Typing a note while resting: a re-render now would swap the field and drop the keyboard mid-word. Decide once
  // the field is left (the same rule main.js applies to a background refresh).
  const a = document.activeElement;
  if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(a.type))) && a.closest('.wo')) {
    if (!waitingForBlur) {
      waitingForBlur = true;
      a.addEventListener('focusout', () => setTimeout(() => {
        waitingForBlur = false;
        afterRestEdge(ended, started);
      }, 0), { once: true });
    }
    return;
  }
  const { ctx, weekNo, code } = session;
  const programId = store.get().program?.id;
  if (!draft || draft.key !== `${programId}:${weekNo}:${code}`) return; // finished or discarded meanwhile
  const slots = store.slotsForWorkout(code);
  const cur = slots[draft.index];
  if (!cur) return;
  if (started !== null) {
    // A rest started (or moved): the exercise it belongs to shows its rest state.
    if (cur.code === started || cur.code === ended) ctx.rerender();
    return;
  }
  // A rest ended (time up or "Geç"). Only the exercise that rested moves on; elsewhere the chip just goes.
  if (cur.code !== ended) return;
  markSwap();
  if (exerciseComplete(weekNo, code, cur)) {
    const next = nextOpenIndex(weekNo, code, slots, draft.index);
    if (next >= 0) {
      goTo(ctx, weekNo, code, next);
      return;
    }
  }
  ctx.rerender();
}

/**
 * The exercise to do after `from`: the next one with an open set, then the ones before it (a machine was busy and he
 * went on with the others), -1 when everything else is done.
 */
function nextOpenIndex(weekNo, code, slots, from) {
  for (let k = 1; k < slots.length; k++) {
    const i = (from + k) % slots.length;
    if (!exerciseComplete(weekNo, code, slots[i])) return i;
  }
  return -1;
}

function exerciseComplete(weekNo, code, sl) {
  if (!sl) return false;
  return store.setsFor(weekNo, code, sl.code).length >= store.setCount(sl);
}

function overviewItem(weekNo, code, s, i, current, onClick) {
  const n = store.setCount(s);
  const logged = store.setsFor(weekNo, code, s.code).length;
  const w = s.bodyweight ? null : currentWeight(weekNo, code, s, draft);
  return h(
    'li',
    { class: ['ov-list__item', current && 'is-current', logged >= n && 'is-done'], dataset: { group: s.group } },
    h(
      'button',
      { type: 'button', class: 'ov-list__btn', 'aria-current': current ? 'step' : null, onclick: onClick },
      h('span', { class: 'ov-list__bar', 'aria-hidden': 'true' }),
      h('span', { class: 'ov-list__text' },
        h('span', { class: 'ov-list__name' }, s.exercise),
        h('span', { class: 'ov-list__meta' }, `${fmtScheme(s.scheme)} · ${s.bodyweight ? t('setup.bodyweight') : fmtKg(w)}`)),
      h('span', { class: 'ov-list__count' }, logged >= n ? h('span', { html: iconSvg('check', 18), 'aria-label': t('workout.done', { n: logged, total: n }) }) : `${logged}/${n}`),
    ),
  );
}

function openOverview(ctx, weekNo, code, slots, go) {
  const logged = store.workoutProgress(weekNo, code).loggedSets;
  const sheet = openSheet({
    title: t('workout.overview'),
    body: h('ol', { class: 'ov-list ov-list--sheet' }, slots.map((s, i) => overviewItem(weekNo, code, s, i, i === draft.index, () => {
      sheet.close();
      go(i);
    }))),
    actions: logged
      ? [h('button', { type: 'button', class: 'btn btn--danger btn--block', 'data-action': 'discard', onclick: () => { sheet.close(); discard(ctx, weekNo, code); } },
          h('span', { class: 'btn__icon', html: iconSvg('undo', 18) }), t('workout.discard'))]
      : null,
  });
}

/** Remove every logged set of the workout and reopen it (after a confirmation). */
async function discard(ctx, weekNo, code) {
  closeSetToast();
  const n = store.workoutProgress(weekNo, code).loggedSets;
  const ok = await confirmDialog({
    title: t('workout.discardTitle'),
    body: t('workout.discardBody', { n }),
    confirmText: t('workout.discardConfirm'),
    danger: true,
  });
  if (!ok) return;
  stopRest();
  wakelock.release();
  actions.discardWorkout(weekNo, code);
  dropDraft(weekNo, code);
  clearPin();
  toast(t('workout.discarded', { name: workoutName(code) }), { kind: 'success' });
  ctx.navigate('/home');
}

function exerciseView(ctx, weekNo, code, sl, d, isRest) {
  const sc = engine.parseScheme(sl.scheme);
  const logged = store.setsFor(weekNo, code, sl.code);
  const last = isRest ? null : store.lastLog(sl.code, weekNo);
  const weight = currentWeight(weekNo, code, sl, d);
  const reps = (d.reps[sl.code] ||= {});
  const fkBase = `wo-${sl.code}`;
  const head = exerciseHead(ctx, weekNo, sl, isRest, last, fkBase, false);

  // Warm-ups: weight chips, each with its rep label when the program config has one ("32,5 × 5").
  const wu = sl.bodyweight ? [] : engine.warmups(weight, sl.warmups);
  const wuReps = sl.bodyweight ? [] : store.warmupRepsFor(sl);
  const warmLabel = (v, i) => (wuReps[i] ? t('workout.warmupLabelReps', { v: fmtKg(v), r: wuReps[i] }) : t('workout.warmupLabel', { v: fmtKg(v) }));
  const warmDone = (d.warm[sl.code] ||= []);
  const warm = wu.length
    ? h(
        'div',
        { class: 'ex__warm' },
        h('span', { class: 'ex__warm-label' }, t('workout.warmups')),
        h('div', { class: 'ex__warm-chips' },
          wu.map((v, i) => h('button', {
            type: 'button',
            class: ['chip', 'chip--warm', warmDone[i] && 'is-done'],
            'aria-pressed': warmDone[i] ? 'true' : 'false',
            'aria-label': warmLabel(v, i),
            onclick: (e) => {
              warmDone[i] = !warmDone[i];
              saveDraft();
              e.currentTarget.classList.toggle('is-done', warmDone[i]);
              e.currentTarget.setAttribute('aria-pressed', warmDone[i] ? 'true' : 'false');
              if (warmDone[i]) {
                startRest(store.warmupRestSeconds(), {
                  group: sl.group, slot: sl.code, name: sl.exercise, warmup: true, warmIndex: i,
                  next: nextUp(weekNo, code, sl, d, { warmIndex: i }),
                });
              }
            },
          },
          h('span', { class: 'chip--warm__check', html: iconSvg('check', 14), 'aria-hidden': 'true' }),
          h('span', { class: 'chip--warm__kg', 'data-warm-kg': '' }, fmtNum(v)),
          wuReps[i] ? h('span', { class: 'chip--warm__reps' }, `× ${wuReps[i]}`) : null))),
      )
    : null;
  // The workbook derives the warm-up weights from the week's Kg cell: when the working weight changes mid-session
  // the chips follow it right away (no re-render, so the stepper keeps its state).
  const paintWarmups = (v) => {
    if (!warm) return;
    const vals = engine.warmups(v, sl.warmups);
    warm.querySelectorAll('.chip--warm').forEach((btn, i) => {
      const val = vals[i];
      const kg = btn.querySelector('[data-warm-kg]');
      if (kg) kg.textContent = val === null || val === undefined ? '' : fmtNum(val);
      btn.setAttribute('aria-label', warmLabel(val, i));
    });
  };

  // While this exercise's rest runs, the strip's "Sıradaki" line follows the steppers.
  const refreshNext = () => {
    const m = restMeta();
    if (!m || m.slot !== sl.code) return;
    setRestNext(sl.code, nextUp(weekNo, code, sl, d, { warmIndex: m.warmup ? m.warmIndex : null }));
  };

  // Working weight
  const weightBlock = workingWeightBlock(ctx, weekNo, code, sl, d, weight, fkBase, { paintWarmups, refreshNext });

  // Before the first ✓ there is no timer on screen: say what will happen (hidden while a rest runs).
  const restSec = store.restSeconds(sl.group);
  const restHint = h(
    'p',
    { class: 'ex__rest-hint', 'data-rest-hint': '' },
    wu.length
      ? t('workout.restHintWarm', { t: fmtClock(restSec), w: fmtClock(store.warmupRestSeconds()) })
      : t('workout.restHint', { t: fmtClock(restSec) }),
  );

  // Set rows
  const firstOpen = (() => {
    for (let n = 1; n <= sc.sets; n++) if (!logged.some((x) => x.set_no === n)) return n;
    return null;
  })();
  const rows = [];
  for (let n = 1; n <= sc.sets; n++) {
    const row = logged.find((x) => x.set_no === n);
    rows.push(setRow({ ctx, weekNo, code, sl, sc, n, row, reps, last, isNext: n === firstOpen, fkBase, d, refreshNext }));
  }

  return h(
    'section',
    { class: 'ex', dataset: { group: sl.group, slot: sl.code }, 'aria-labelledby': `${fkBase}-name` },
    head,
    warm,
    weightBlock,
    h('ol', { class: 'sets', 'aria-label': fmtScheme(sl.scheme) }, rows),
    restHint,
    notesField(weekNo, code, sl, d, fkBase),
  );
}

/**
 * Exercise header: the scheme rides on the eyebrow; the chip row stays only for an RPE (the player shows it with
 * the set); last week is plain muted text, omitted when there is no earlier record; the view switch sits on its right.
 */
function exerciseHead(ctx, weekNo, sl, isRest, last, fkBase, compact) {
  const rpe = compact ? null : rpeBadge(sl.rpe, true);
  const lastLine = isRest || !last
    ? null
    : h(
        'p',
        { class: 'ex__last' },
        h('span', { class: 'ex__last-label' }, t('workout.lastWeek')),
        h('span', { class: 'ex__last-value' },
          `${sl.bodyweight || last.weightKg === null ? '' : `${fmtKg(last.weightKg)} · `}${fmtReps(last.reps)}`),
      );
  return h(
    'div',
    { class: ['ex__head', compact && 'ex__head--compact'] },
    h(
      'div',
      { class: 'ex__titles' },
      h('p', { class: 'eyebrow ex__eyebrow' }, groupBadge(sl.group), h('span', { class: 'ex__eyebrow-text' }, `${t(`group.${sl.group}`)} · ${fmtScheme(sl.scheme)}`)),
      h('h2', { class: 'ex__name', id: `${fkBase}-name` }, sl.exercise),
      rpe ? h('div', { class: 'ex__chips' }, rpe) : null,
      // The player keeps the switch on its step rail; without a last week there is no line at all.
      compact ? lastLine : h('div', { class: 'ex__meta' }, lastLine, viewToggle(ctx)),
    ),
    gifThumb(sl.exercise, 'ex__gif'),
  );
}

/** The working-weight block: a big stepper (or the bodyweight line), the missing-weight and dumbbell notes. */
function workingWeightBlock(ctx, weekNo, code, sl, d, weight, fkBase, { paintWarmups, refreshNext }) {
  if (sl.bodyweight) {
    return h('p', { class: 'ex__weight ex__weight--bw' }, h('span', { class: 'ex__weight-label' }, t('workout.bodyweight')));
  }
  const st = stepper({
    value: weight,
    step: 2.5,
    min: 0,
    max: 999,
    decimal: true,
    size: 'xl',
    label: t('workout.weight'),
    unit: 'kg',
    placeholder: '0',
    fk: `${fkBase}-w`,
    onChange: (v) => {
      d.weights[sl.code] = v;
      saveDraft();
      paintHands(v);
      paintWarmups?.(v);
      refreshNext?.();
    },
    onCommit: (v) => {
      d.weights[sl.code] = v;
      saveDraft();
      ctx.rerender();
    },
  });
  // Dumbbell exercises log the total of both dumbbells (the workbook's convention): say so, and what each hand takes.
  const hands = isDumbbell(sl.exercise) ? h('p', { class: 'ex__note', role: 'note' }) : null;
  function paintHands(v) {
    if (hands) hands.textContent = perHandText(v);
  }
  paintHands(weight);
  return h(
    'div',
    { class: ['ex__weight', weight === null && 'is-missing'] },
    // The "kg" suffix says what the number is: the label stays for screen readers only.
    h('span', { class: 'ex__weight-label sr-only', id: `${fkBase}-wl` }, t('workout.weight')),
    st,
    weight === null ? h('p', { class: 'ex__hint', role: 'note' }, t('workout.weightHint')) : null,
    hands,
  );
}

/** The exercise note under a disclosure (written on blur, quietly; see the file comment). */
function notesField(weekNo, code, sl, d, fkBase) {
  const noteSaved = actions.noteOf(weekNo, code, sl.code);
  const noteValue = d.notes[sl.code] ?? noteSaved;
  const note = h('textarea', {
    class: 'textarea',
    rows: '2',
    placeholder: t('workout.notesPlaceholder'),
    'aria-label': `${sl.exercise} ${t('workout.notes')}`,
    dataset: { fk: `${fkBase}-note` },
  });
  note.value = noteValue || '';
  // Typing only updates the draft; the note is written on blur (quietly: no re-render, the keyboard stays).
  note.addEventListener('input', () => {
    d.notes[sl.code] = note.value;
    saveDraft();
  });
  note.addEventListener('blur', () => {
    // A re-render replaces the field; the detached one must not save (its text lives on in the draft).
    if (!note.isConnected || renderState.replacing) return;
    if (d.notes[sl.code] === undefined) return;
    if (actions.saveNote(weekNo, code, sl.code, d.notes[sl.code], { silent: true })) {
      delete d.notes[sl.code];
      saveDraft();
    }
  });
  return h('details', {
    class: 'ex__notes',
    open: noteValue || d.notesOpen[sl.code] ? true : null,
    // Remember an opened (still empty) notes field so a re-render does not fold it under the user.
    ontoggle: (e) => {
      if (renderState.replacing) return;
      d.notesOpen[sl.code] = e.currentTarget.open;
      saveDraft();
    },
  },
    h('summary', { class: 'ex__notes-sum' }, h('span', { html: iconSvg('note', 18), 'aria-hidden': 'true' }), t('workout.notes')),
    note);
}

function setRow({ ctx, weekNo, code, sl, sc, n, row, reps, last, isNext, fkBase, d, refreshNext }) {
  // A saved row shows what is saved (it may have been corrected in the week table or on the other device); only a
  // row opened for a correction keeps its own number.
  if (row && !d.edit[`${sl.code}:${n}`]) delete reps[n];
  const fallback = row ? row.reps : defaultReps(sl, sc, n, last);
  if (reps[n] === undefined || reps[n] === null) reps[n] = fallback;
  const value = reps[n];
  const done = !!row;
  const dirty = () => done && reps[n] !== row.reps;
  const editKey = `${sl.code}:${n}`;
  const rowKg = done && row.weight_kg !== null && row.weight_kg !== undefined ? Number(row.weight_kg) : null;

  // A logged, unchanged set folds to one quiet line; a tap opens it again for a correction.
  if (done && !d.edit[editKey] && !dirty()) {
    const result = [t('workout.repsShort', { r: row.reps }), rowKg === null ? null : fmtKg(rowKg)].filter(Boolean).join(' · ');
    const expand = () => {
      d.edit[editKey] = true;
      saveDraft();
      focusNext = `${fkBase}-ok-${n}`;
      ctx.rerender();
    };
    return h(
      'li',
      { class: ['set', 'set--compact', 'is-done'], dataset: { set: n } },
      h('button', { type: 'button', class: 'set__summary', 'aria-expanded': 'false', 'aria-label': t('workout.edit', { n, v: result }), dataset: { fk: `${fkBase}-sum-${n}` }, onclick: expand },
        h('span', { class: 'set__no' }, t('workout.set', { n })),
        h('span', { class: 'set__result' }, result)),
      h('button', {
        type: 'button',
        class: 'set__check is-done',
        'aria-pressed': 'true',
        'aria-label': t('workout.loggedLabel', { n }),
        dataset: { fk: `${fkBase}-ok-${n}`, set: n },
        html: iconSvg('check', 22),
        onclick: expand,
      }),
    );
  }

  const check = h('button', {
    type: 'button',
    class: ['set__check', done && 'is-done'],
    'aria-pressed': done ? 'true' : 'false',
    'aria-label': done ? t('workout.loggedLabel', { n }) : t('workout.log', { n }),
    dataset: { fk: `${fkBase}-ok-${n}`, set: n },
    html: iconSvg('check', 26),
    onclick: () => logSet(ctx, weekNo, code, sl, n, reps, row, d),
  });
  const paintCheck = () => {
    const isDirty = dirty();
    check.classList.toggle('is-dirty', isDirty);
    check.setAttribute('aria-label', isDirty ? t('workout.update', { n }) : done ? t('workout.loggedLabel', { n }) : t('workout.log', { n }));
  };
  const st = stepper({
    value,
    step: 1,
    min: 0,
    max: 200,
    size: 'm',
    label: t('workout.repsLabel', { n }),
    fk: `${fkBase}-r-${n}`,
    onChange: (v) => {
      reps[n] = v ?? 0;
      saveDraft();
      paintCheck();
      refreshNext?.();
    },
  });
  paintCheck();
  const target = targetText(sc, n);
  // The target sits muted under "Set n" ("5+", "8-12", "max"); screen readers hear "Hedef 5+".
  const sub = rowKg !== null
    ? h('span', { class: 'set__target' }, `@ ${fmtKg(rowKg)}`)
    : target
      ? h('span', { class: 'set__target' },
          h('span', { class: 'sr-only' }, t('workout.targetLabel', { v: target })),
          h('span', { 'aria-hidden': 'true' }, t('workout.target', { v: target })))
      : null;
  return h(
    'li',
    { class: ['set', done && 'is-done', isNext && 'is-next'], dataset: { set: n } },
    h('div', { class: 'set__label' },
      h('span', { class: 'set__no' }, t('workout.set', { n })),
      isNext && !done ? h('span', { class: 'set__nexttag' }, t('workout.nextTag')) : null,
      sub),
    st,
    check,
    // An opened logged row can also be deleted (a set ticked by mistake and noticed later).
    done ? h('button', { type: 'button', class: 'link-btn link-btn--danger set__remove', 'data-action': 'remove-set', onclick: () => removeLoggedSet(weekNo, code, sl, n, d) }, t('workout.removeSet')) : null,
  );
}

/** No working weight yet: the answer to "Devam" or ✓ is the keyboard on the weight itself, not a message over the screen. */
function typeWeight() {
  document.querySelector('.ex__weight .stepper__value')?.click();
}

/** Save set n (new or corrected) of the exercise; false when nothing could be saved (no working weight yet). */
function logSet(ctx, weekNo, code, sl, n, reps, row, d) {
  const editKey = `${sl.code}:${n}`;
  if (row && reps[n] === row.reps) {
    // Already saved, unchanged: a row opened for a correction folds back.
    if (d.edit[editKey]) {
      delete d.edit[editKey];
      saveDraft();
      ctx.rerender();
    }
    return true;
  }
  const weight = row ? (row.weight_kg === null || row.weight_kg === undefined ? null : Number(row.weight_kg)) : currentWeight(weekNo, code, sl, d);
  if (!sl.bodyweight && (weight === null || weight === undefined)) {
    typeWeight();
    return false;
  }
  actions.startWorkout(weekNo, code);
  const out = { week_no: weekNo, workout_code: code, slot_code: sl.code, set_no: n, weight_kg: sl.bodyweight ? null : weight, reps: reps[n] ?? 0 };
  if (row?.logged_at) out.logged_at = row.logged_at; // a correction keeps when the set was first logged
  const hasLogged = store.setsFor(weekNo, code, sl.code).length > 0;
  const pendingNote = d.notes[sl.code];
  if (!hasLogged && pendingNote && pendingNote.trim()) {
    out.note = pendingNote.trim();
    delete d.notes[sl.code];
  }
  delete d.edit[editKey];
  delete reps[n]; // from here on the saved row says it
  saveDraft();
  actions.saveSets([out]);
  if (!row) {
    startRest(store.restSeconds(sl.group), { group: sl.group, slot: sl.code, name: sl.exercise, next: nextUp(weekNo, code, sl, d, { justLogged: n }) });
    const open = firstOpenSet(weekNo, code, sl, n);
    focusNext = open ? `wo-${sl.code}-ok-${open}` : null;
    // A ✓ is easy to hit by mistake in the gym: offer to take it back for a few seconds.
    setToast = toast(t('workout.setSaved', { n }), {
      kind: 'success',
      id: 'set-saved',
      duration: 6000,
      action: { label: t('app.undo'), onClick: () => undoSet(weekNo, code, sl, n, d) },
    });
  }
  return true;
}

/** Take back a set logged by mistake: the row goes, the rest it started stops, the stepper keeps its reps. */
function undoSet(weekNo, code, sl, n, d) {
  if (!store.setsFor(weekNo, code, sl.code).some((x) => x.set_no === n)) return;
  const meta = restMeta();
  if (meta && meta.slot === sl.code) stopRest();
  keepFromRow(weekNo, code, sl, n, d);
  actions.removeSet({ week_no: weekNo, workout_code: code, slot_code: sl.code, set_no: n });
  // The first ✓ started the workout; with nothing logged any more it opens again.
  if (!store.get().sets.some((x) => x.week_no === weekNo && x.workout_code === code)) actions.discardWorkout(weekNo, code);
  flushNotes(weekNo, code, d);
  toast(t('workout.setUndone', { n }), { id: 'set-saved' });
}

/** Before a saved set goes: its reps stay in the stepper and its note goes back to the draft (then to the next set). */
function keepFromRow(weekNo, code, sl, n, d) {
  const row = store.setsFor(weekNo, code, sl.code).find((x) => x.set_no === n);
  (d.reps[sl.code] ||= {})[n] = row.reps;
  if (row.note && d.notes[sl.code] === undefined) d.notes[sl.code] = row.note;
  delete d.edit[`${sl.code}:${n}`];
  saveDraft();
}

/** Delete a logged set from its opened row; the toast's Geri al puts it back exactly as it was. */
function removeLoggedSet(weekNo, code, sl, n, d) {
  const row = store.setsFor(weekNo, code, sl.code).find((x) => x.set_no === n);
  if (!row) return;
  const copy = { week_no: row.week_no, workout_code: row.workout_code, slot_code: row.slot_code, set_no: row.set_no, weight_kg: row.weight_kg, reps: row.reps, note: null, logged_at: row.logged_at };
  keepFromRow(weekNo, code, sl, n, d);
  actions.removeSet({ week_no: weekNo, workout_code: code, slot_code: sl.code, set_no: n });
  if (!store.get().sets.some((x) => x.week_no === weekNo && x.workout_code === code)) actions.discardWorkout(weekNo, code);
  flushNotes(weekNo, code, d);
  setToast = toast(t('workout.setRemoved', { n }), {
    id: 'set-saved',
    duration: 6000,
    action: {
      label: t('app.undo'),
      onClick: () => {
        actions.saveSets([copy]);
        flushNotes(weekNo, code, d);
      },
    },
  });
}

/** The first set of the exercise without a log (`justLogged` counts as logged: the store may not show it yet). */
function firstOpenSet(weekNo, code, sl, justLogged = null) {
  const sc = engine.parseScheme(sl.scheme);
  const logged = new Set(store.setsFor(weekNo, code, sl.code).map((x) => x.set_no));
  if (justLogged) logged.add(justLogged);
  for (let k = 1; k <= sc.sets; k++) if (!logged.has(k)) return k;
  return null;
}

/**
 * What comes after a rest, for the strip's "Sıradaki" line: the next warm-up (after a warm-up chip), else the
 * next open set of this exercise ("Set 2 · 55 kg × 5"), else the name of the next exercise with an open set, else nothing.
 */
function nextUp(weekNo, code, sl, d, { justLogged = null, warmIndex = null, numbered = false } = {}) {
  const weight = currentWeight(weekNo, code, sl, d);
  if (warmIndex !== null && warmIndex !== undefined && !sl.bodyweight) {
    const vals = engine.warmups(weight, sl.warmups);
    const wr = store.warmupRepsFor(sl);
    const doneWarm = d.warm[sl.code] || [];
    for (let j = warmIndex + 1; j < vals.length; j++) {
      if (doneWarm[j] || vals[j] === null || vals[j] === undefined) continue;
      // The player numbers its steps ("Isınma 2 · 37,5 kg × 3"); the list's chips carry no number.
      if (numbered) return wr[j] ? t('player.nextWarm', { k: j + 1, kg: fmtKg(vals[j]), r: wr[j] }) : t('player.nextWarmNoReps', { k: j + 1, kg: fmtKg(vals[j]) });
      return wr[j] ? t('workout.nextWarm', { kg: fmtKg(vals[j]), r: wr[j] }) : t('workout.nextWarmNoReps', { kg: fmtKg(vals[j]) });
    }
  }
  const open = firstOpenSet(weekNo, code, sl, justLogged);
  if (open) {
    const sc = engine.parseScheme(sl.scheme);
    const isRest = code === 'R1' || code === 'R2';
    const r = d.reps[sl.code]?.[open] ?? defaultReps(sl, sc, open, isRest ? null : store.lastLog(sl.code, weekNo));
    if (sl.bodyweight) return t('workout.nextSetBw', { n: open, r });
    if (weight === null || weight === undefined) return t('workout.set', { n: open });
    return t('workout.nextSet', { n: open, kg: fmtKg(weight), r });
  }
  const slots = store.slotsForWorkout(code);
  const at = slots.findIndex((s) => s.code === sl.code);
  const next = nextOpenIndex(weekNo, code, slots, at);
  return next >= 0 ? slots[next].exercise : null; // just the name: the strip is narrow, the weight shows once there
}

async function finish(ctx, weekNo, code, prog) {
  closeSetToast();
  if (prog.loggedSets === 0) {
    toast(t('workout.finishDisabled'));
    return;
  }
  const missing = prog.totalSets - prog.loggedSets;
  if (missing > 0) {
    // Say what the missing sets do to next week: a last-set lift whose final set was never logged drops 10 %,
    // an exercise with no set at all keeps its weight (the same rule as skipping a started workout).
    const slots = store.slotsForWorkout(code);
    const isRest = code === 'R1' || code === 'R2'; // nothing follows from a rest-week workout
    const dropping = [];
    const lostNotes = [];
    let untouched = 0;
    for (const sl of slots) {
      const rows = store.setsFor(weekNo, code, sl.code);
      if (!rows.length && draft?.notes?.[sl.code]?.trim()) lostNotes.push(sl.exercise);
      if (sl.bodyweight || isRest) continue;
      if (!rows.length) {
        untouched += 1;
        continue;
      }
      const sc = engine.parseScheme(sl.scheme);
      if (sc.kind === 'last_set' && !rows.some((r) => r.set_no === sc.sets)) dropping.push(sl.exercise);
    }
    const parts = [t('workout.finishMissing', { n: missing })];
    if (dropping.length) parts.push(t('workout.finishDrop', { names: dropping.join(', ') }));
    if (untouched) parts.push(t('workout.finishCarry'));
    if (lostNotes.length) parts.push(t('workout.finishNotes', { names: lostNotes.join(', ') }));
    const ok = await confirmDialog({
      title: t('workout.finishTitle'),
      body: parts.join(' '),
      confirmText: t('workout.finishConfirm'),
    });
    if (!ok) return;
  }
  flushNotes(weekNo, code);
  setPin(weekNo, code);
  stopRest();
  wakelock.release();
  actions.finishWorkout(weekNo, code);
  dropDraft(weekNo, code);
  window.scrollTo(0, 0);
}

// ── summary ──

function renderSummary(ctx, weekNo, code) {
  const w = store.workout(weekNo, code);
  const isRest = code === 'R1' || code === 'R2';
  const slots = store.slotsForWorkout(code);
  const progNow = store.workoutProgress(weekNo, code);
  const missingSets = progNow.totalSets - progNow.loggedSets;
  const savedLine = isRest ? t('summary.savedRest') : missingSets > 0 ? t('summary.savedMissing', { n: missingSets }) : t('summary.saved');
  const cards = slots.map((sl) => {
    const { rows, repsArr, working, text: setsText, next: nextLine } = exerciseResult(weekNo, code, sl, isRest);
    const oneRM = sl.group === 'G1' && rows.length && !sl.bodyweight ? engine.estimate1RM(working, repsArr) : null;
    return h(
      'article',
      { class: 'card sum-card', dataset: { group: sl.group, slot: sl.code } },
      h('div', { class: 'sum-card__head' },
        h('h3', { class: 'sum-card__name' }, sl.exercise),
        schemeChip(sl.scheme)),
      h('p', { class: ['sum-card__sets', !rows.length && 'is-empty'] }, setsText),
      nextLine,
      oneRM !== null ? h('p', { class: 'sum-card__1rm' }, h('span', null, t('summary.oneRM')), h('strong', null, fmtKg(oneRM))) : null,
    );
  });
  return h(
    'div',
    { class: 'summary' },
    h(
      'header',
      { class: 'card summary__hero' },
      h('span', { class: 'summary__icon', html: iconSvg('check', 32), 'aria-hidden': 'true' }),
      h('div', null,
        h('h2', { class: 'summary__title' }, t('summary.title', { name: workoutName(code) })),
        h('p', { class: 'muted' }, isRest ? `${t('workout.restWeekSub')} · ${fmtDate(w?.finished_at)}` : t('summary.sub', { n: weekNo, date: fmtDate(w?.finished_at) })),
        h('p', { class: ['summary__saved', missingSets > 0 && !isRest && 'is-partial'] }, savedLine)),
    ),
    h('div', { class: 'summary__grid' }, cards),
    h(
      'div',
      { class: 'summary__actions' },
      h('a', { class: 'btn btn--primary btn--lg', href: href('/home'), 'data-action': 'summary-home', onclick: () => clearPin() }, t('summary.home')),
      h('a', { class: 'btn btn--secondary btn--lg', href: href(`/week/${weekNo}`) }, t('summary.week')),
    ),
    h('p', { class: 'summary__discard' },
      h('button', { type: 'button', class: 'link-btn link-btn--danger', 'data-action': 'discard', onclick: () => discard(ctx, weekNo, code) }, t('workout.discard'))),
  );
}

function renderSkipped(ctx, weekNo, code) {
  return h(
    'div',
    { class: 'status-screen' },
    h('div', { class: 'card status-card' },
      h('span', { class: 'status-card__icon', html: iconSvg('skip', 32), 'aria-hidden': 'true' }),
      h('h2', { class: 'status-card__title' }, t('workout.skipped')),
      h('p', { class: 'status-card__body' }, t('workout.skippedBody')),
      h('div', { class: 'status-card__actions' },
        h('button', { type: 'button', class: 'btn btn--primary', onclick: () => actions.unskipWorkout(weekNo, code) }, t('workout.unskip')),
        h('a', { class: 'btn btn--ghost', href: href('/home') }, t('app.home')))),
  );
}

function renderClosed() {
  return h(
    'div',
    { class: 'status-screen' },
    h('div', { class: 'card status-card' },
      h('h2', { class: 'status-card__title' }, t('workout.notOpen')),
      h('div', { class: 'status-card__actions' }, h('a', { class: 'btn btn--primary', href: href('/home') }, t('app.home')))),
  );
}

export function render(ctx) {
  const code = ctx.route.params.code;
  const r = resolve(code);
  mode = r.mode;
  if (r.mode === 'summary') return renderSummary(ctx, r.weekNo, code);
  if (r.mode === 'skipped') return renderSkipped(ctx, r.weekNo, code);
  if (r.mode === 'closed') return renderClosed();
  // Session. Opening it starts nothing: the first ✓ writes started_at (logSet).
  if (!session) markSwap(); // just opened: the same guard against a double tap on the way in
  wakelock.acquire();
  return renderSession(ctx, r.weekNo, code);
}

function onKey(e) {
  if (mode !== 'session' || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (document.documentElement.classList.contains('has-sheet')) return;
  if (e.key === 'ArrowRight') document.querySelector('[data-action="next"]:not([disabled])')?.click();
  if (e.key === 'ArrowLeft') document.querySelector('[data-action="prev"]:not([disabled])')?.click();
}

export function mounted(el) {
  document.addEventListener('keydown', onKey);
  if (mode === 'session' && !restOff) {
    // From here on the rest timer's paints reach the player (auto-advance). The edge detector starts from the rest
    // running now, so coming back to the screen is not mistaken for a rest that just ended.
    restSlotWas = restRunning() ? (restMeta()?.slot ?? '') : null;
    restOff = onRest(onRestPaint);
  }
  paintRest();
  const player = el.querySelector('.player');
  if (player) {
    const key = `${player.dataset.slot}:${player.dataset.step}`;
    if (key !== lastStep) {
      const first = lastStep === null;
      lastStep = key;
      // A new step starts at the top (the toast and the header stay in view); the step is said once.
      if (!first) window.scrollTo(0, 0);
      announceStep(player.dataset.announce);
    }
  } else {
    lastStep = null;
  }
  if (focusNext) {
    const target = el.querySelector(`[data-fk="${CSS.escape(focusNext)}"]`);
    focusNext = null;
    if (target) {
      // Keyboard users keep their place; a tap (no focus on iOS) still gets the next set brought into view.
      if (document.activeElement && el.contains(document.activeElement)) target.focus({ preventScroll: true });
      // Instant: a re-render during a smooth scroll (a weight tap right after ✓) restores the old position.
      target.closest('.set')?.scrollIntoView({ block: 'nearest' });
    }
  }
}

export function unmount(el, { leaving }) {
  document.removeEventListener('keydown', onKey);
  if (leaving && mode === 'session' && draft) {
    const [, w, c] = draft.key.split(':');
    if (store.get().program) flushNotes(Number(w), c);
  }
  if (leaving) {
    if (mode === 'summary') clearPin();
    wakelock.release();
    restOff?.();
    restOff = null;
    session = null;
    lastStep = null;
  }
}
