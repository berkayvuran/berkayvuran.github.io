// Application state + derived selectors. The store holds plain data; every rule lives in engine.js.
// Shape of state:
//   session      Supabase session or null
//   program      { id, name, cycle_no, status, config } | null      (active program)
//   workouts     Workout[]       { program_id, week_no, workout_code, started_at, finished_at, skipped, notes }
//   sets         SetLog[]        { program_id, week_no, workout_code, slot_code, set_no, weight_kg, reps, note, logged_at }
//   overrides    WeightOverride[] { program_id, week_no, slot_code, weight_kg }
//   bodyWeights  BodyWeight[]    { program_id, week_no, weight_kg, measured_on }
//   settings     { sound: boolean, goals: { bodyWeightKg, oneRM: { [slotCode]: kg } } }
//   sync         'online' | 'offline' | 'syncing' ; pending: number
//   ui           { loading: boolean, error: string|null }

import * as engine from './engine.js';

export const DEFAULT_SETTINGS = Object.freeze({
  sound: true,
  goals: { bodyWeightKg: null, oneRM: {} },
});

const state = {
  session: null,
  program: null,
  workouts: [],
  sets: [],
  overrides: [],
  bodyWeights: [],
  settings: { ...DEFAULT_SETTINGS },
  sync: 'online',
  pending: 0,
  ui: { loading: true, error: null },
};

const listeners = new Set();

export function get() {
  return state;
}

/**
 * Shallow-merge a patch into the state and notify subscribers. `silent` skips the notification: for a change
 * the screen already shows (a note typed into its own field), so nothing re-renders under the user's finger.
 */
export function set(patch, { silent = false } = {}) {
  Object.assign(state, patch);
  if (silent) return;
  for (const fn of listeners) fn(state);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── Selectors (thin wrappers over engine.js) ────────────────────────────────────────────────

export function history(s = state) {
  return { workouts: s.workouts, sets: s.sets };
}

export function position(s = state) {
  if (!s.program) return null;
  return engine.position(s.program, s.workouts);
}

/** Non-bodyweight slots without a start weight → the setup screen is owed. */
export function needsSetup(s = state) {
  const slots = s.program?.config?.slots || [];
  return slots.some((sl) => !sl.bodyweight && sl.startWeightKg == null);
}

export function slot(code, s = state) {
  return (s.program?.config?.slots || []).find((sl) => sl.code === code) || null;
}

/** Slots of a workout. For R1/R2 the rest rows are expanded into slot-like objects. */
export function slotsForWorkout(code, s = state) {
  const cfg = s.program?.config;
  if (!cfg) return [];
  if (code === 'R1' || code === 'R2') {
    return (cfg.rest || [])
      .filter((r) => r.workout === code)
      .map((r) => {
        const src = cfg.slots.find((sl) => sl.code === r.fromSlot);
        return {
          code: r.code,
          workout: code,
          group: src?.group || 'G1',
          exercise: src?.exercise || r.fromSlot,
          scheme: r.scheme,
          incrementKg: null,
          rpe: 6,
          warmups: 0,
          bodyweight: !!src?.bodyweight,
          fromSlot: r.fromSlot,
          isRest: true,
        };
      });
  }
  return cfg.slots.filter((sl) => sl.workout === code);
}

export function plannedWeight(slotCode, weekNo, s = state) {
  if (!s.program) return null;
  const sl = slot(slotCode, s);
  if (sl) return engine.plannedWeight(s.program, slotCode, weekNo, history(s), s.overrides);
  const rest = (s.program.config.rest || []).find((r) => r.code === slotCode);
  return rest ? engine.restWeight(s.program, rest, history(s), s.overrides) : null;
}

/** Rest between sets when the program config says nothing: main and secondary lifts 2 min, the rest 90 s. */
export const DEFAULT_REST = Object.freeze({ G1: 120, G2: 120, G3: 90, G4: 90, warmup: 30 });

export function restSeconds(group, s = state) {
  const rs = s.program?.config?.restSeconds || {};
  return rs[group] ?? DEFAULT_REST[group] ?? DEFAULT_REST.G4;
}

export function warmupRestSeconds(s = state) {
  return s.program?.config?.restSeconds?.warmup ?? DEFAULT_REST.warmup;
}

/** Rep labels for a slot's warm-up sets (from the program config), [] when the config has none. */
export function warmupRepsFor(sl, s = state) {
  return engine.warmupReps(sl?.warmups, s.program?.config);
}

/** Logged work sets of a slot in a given workout, ordered by set_no. */
export function setsFor(weekNo, workoutCode, slotCode, s = state) {
  return s.sets
    .filter((x) => x.week_no === weekNo && x.workout_code === workoutCode && x.slot_code === slotCode)
    .sort((a, b) => a.set_no - b.set_no);
}

export function workout(weekNo, workoutCode, s = state) {
  return s.workouts.find((w) => w.week_no === weekNo && w.workout_code === workoutCode) || null;
}

/**
 * Most recent earlier week with logs for the slot → { weekNo, weightKg, reps[] } or null.
 * reps are indexed by set number (a missing set is 0) and weightKg is the engine's working weight for that
 * week, so feeding this into engine.nextWeightExplanation agrees with engine.plannedWeight.
 */
export function lastLog(slotCode, beforeWeek, s = state) {
  for (let w = beforeWeek - 1; w >= 1; w--) {
    const rows = s.sets.filter((x) => x.week_no === w && x.slot_code === slotCode);
    if (rows.length) {
      return {
        weekNo: w,
        weightKg: engine.workingWeight(history(s), s.program?.id, w, slotCode),
        reps: engine.repsBySetNo(rows),
      };
    }
  }
  return null;
}

export function mainLiftSeries(s = state) {
  if (!s.program) return [];
  return engine.mainLiftSeries(s.program, history(s), s.overrides);
}

export function exerciseSeries(slotCode, s = state) {
  if (!s.program) return [];
  return engine.exerciseSeries(s.program, history(s), s.overrides, slotCode);
}

/** Body weight per week, weeks 1..N and the rest week (N + 1) as the last point. */
export function bodyWeightSeries(s = state) {
  const weeks = s.program?.config?.weeks || 12;
  const out = [];
  for (let w = 1; w <= weeks + 1; w++) {
    const row = s.bodyWeights.find((b) => b.week_no === w);
    out.push({ weekNo: w, weightKg: row ? Number(row.weight_kg) : null });
  }
  return out;
}

export function goalFor(slotCode, s = state) {
  return s.settings?.goals?.oneRM?.[slotCode] ?? null;
}

// ── UI selectors (added for the screens) ─────────────────────────────────────────────────────────

/** Number of planned work sets of a slot (from its scheme). */
export function setCount(sl) {
  return engine.parseScheme(sl?.scheme).sets;
}

/** Progress of a workout: { loggedSets, totalSets, doneSlots, totalSlots }. */
export function workoutProgress(weekNo, workoutCode, s = state) {
  const slots = slotsForWorkout(workoutCode, s);
  let loggedSets = 0;
  let totalSets = 0;
  let doneSlots = 0;
  for (const sl of slots) {
    const n = setCount(sl);
    const logged = setsFor(weekNo, workoutCode, sl.code, s).filter((x) => x.set_no <= n).length;
    totalSets += n;
    loggedSets += Math.min(n, logged);
    if (logged > 0) doneSlots += 1;
  }
  return { loggedSets, totalSets, doneSlots, totalSlots: slots.length };
}

/** 'done' | 'skipped' | 'active' | 'open' for a workout of a week. */
export function workoutState(weekNo, workoutCode, s = state) {
  const w = workout(weekNo, workoutCode, s);
  if (!w) return 'open';
  if (w.skipped) return 'skipped';
  if (w.finished_at) return 'done';
  const anySet = s.sets.some((x) => x.week_no === weekNo && x.workout_code === workoutCode);
  if (w.started_at || anySet) return 'active';
  return 'open';
}

/** Workout codes of a week: A, B, C or R1, R2 for the rest week. */
export function workoutCodes(weekNo, s = state) {
  const weeks = s.program?.config?.weeks || 12;
  return weekNo > weeks ? ['R1', 'R2'] : ['A', 'B', 'C'];
}

/** The workout in progress in the current week (started, not finished, not skipped), or null. */
export function activeWorkout(s = state) {
  const pos = position(s);
  if (!pos || pos.cycleComplete) return null;
  for (const code of pos.pending) {
    if (workoutState(pos.weekNo, code, s) === 'active') return { weekNo: pos.weekNo, code };
  }
  return null;
}

/** Suggested workout: the active one, else the first pending one (A → B → C). */
export function suggestedWorkout(s = state) {
  const pos = position(s);
  if (!pos || pos.cycleComplete || !pos.pending.length) return null;
  return activeWorkout(s) || { weekNo: pos.weekNo, code: pos.pending[0] };
}

/** Exercise name of a slot or rest row code. */
export function exerciseName(slotCode, s = state) {
  const sl = slot(slotCode, s);
  if (sl) return sl.exercise;
  const rest = (s.program?.config?.rest || []).find((r) => r.code === slotCode);
  if (rest) return slot(rest.fromSlot, s)?.exercise || rest.fromSlot;
  return slotCode;
}
