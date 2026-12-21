// Every write the UI makes. Each action patches the store first (the UI never waits for the network), then
// hands the row to the data layer. Offline writes resolve at once with the local row; a write the server
// rejects rejects here: the error is shown as a toast and the snapshot is reloaded so the screen shows the
// truth again.

import * as store from './store.js';
import * as engine from './engine.js';
import { toastError } from './components/toast.js';

let data = null;

/** Wire the chosen data layer (data.js or data-mock.js default export). */
export function init(dataLayer) {
  data = dataLayer;
}

export function dataLayer() {
  return data;
}

const PK = {
  workouts: ['week_no', 'workout_code'],
  sets: ['week_no', 'workout_code', 'slot_code', 'set_no'],
  overrides: ['week_no', 'slot_code'],
  bodyWeights: ['week_no'],
};

const same = (list, a, b) => PK[list].every((k) => a[k] === b[k]);

/** Insert or patch a row in a store list (by the table's natural key). */
function patchLocal(list, row) {
  const s = store.get();
  const rows = [...s[list]];
  const i = rows.findIndex((r) => same(list, r, row));
  if (i >= 0) rows[i] = { ...rows[i], ...row };
  else rows.push(row);
  store.set({ [list]: rows });
}

function removeLocal(list, key) {
  const s = store.get();
  store.set({ [list]: s[list].filter((r) => !same(list, r, key)) });
}

function pid() {
  return store.get().program?.id;
}

function isNetwork(err) {
  try {
    return data?.isNetworkError ? data.isNetworkError(err) : false;
  } catch {
    return false;
  }
}

/** Settings row from the data layer merged over the defaults (sound is a per-device setting). */
export function mergeSettings(raw, sound = store.get().settings?.sound ?? store.DEFAULT_SETTINGS.sound) {
  const d = raw && typeof raw === 'object' ? raw : {};
  return {
    ...store.DEFAULT_SETTINGS,
    ...d,
    sound,
    goals: { bodyWeightKg: null, oneRM: {}, ...(d.goals || {}), oneRM: { ...(d.goals?.oneRM || {}) } },
  };
}

const LISTS = ['workouts', 'sets', 'overrides', 'bodyWeights'];
let refreshing = null;

/** Read the active program, its snapshot and the settings (data.refresh when the data layer has it). */
async function readAll(programId) {
  if (typeof data.refresh === 'function') return data.refresh(programId);
  const program = await data.programs.getActive();
  if (!program) return { program: null, snapshot: null, settings: null, fromCache: false };
  const [snapshot, settings] = await Promise.all([
    data.loadSnapshot(program.id),
    data.settings.get().catch((err) => {
      if (isNetwork(err)) return undefined;
      throw err;
    }),
  ]);
  return { program, snapshot, settings, fromCache: !!(program.fromCache || snapshot?.fromCache) };
}

// What the screens read from each row. Server rows carry more (user_id, updated_at) and spell timestamps their
// own way, so content is compared on these fields only: our own write read back is "unchanged", not a re-render.
const FIELDS = {
  workouts: ['week_no', 'workout_code', 'started_at', 'finished_at', 'skipped', 'notes'],
  sets: ['week_no', 'workout_code', 'slot_code', 'set_no', 'weight_kg', 'reps', 'note', 'logged_at'],
  overrides: ['week_no', 'slot_code', 'weight_kg'],
  bodyWeights: ['week_no', 'weight_kg', 'measured_on'],
};
const TIME = new Set(['started_at', 'finished_at', 'logged_at']);

function canon(list, rows) {
  const out = (rows || []).map((r) =>
    FIELDS[list].map((f) => {
      const v = r[f] ?? null;
      if (v === null) return null;
      if (TIME.has(f)) return Date.parse(v) || String(v);
      if (f === 'weight_kg') return Number(v);
      return v;
    }),
  );
  return JSON.stringify(out.map((x) => JSON.stringify(x)).sort());
}

const sameProgram = (a, b) =>
  !!a && !!b && a.id === b.id && a.name === b.name && a.cycle_no === b.cycle_no && a.status === b.status &&
  JSON.stringify(a.config) === JSON.stringify(b.config);
const same2 = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Re-read the active program, its snapshot and the settings and put what changed into the store (lists whose
 * content is unchanged keep their reference, so nothing re-renders for nothing). A result is dropped when it
 * comes from the read cache, when writes are still queued, or when the store changed while it was in flight
 * (a set saved and flushed during the read would otherwise vanish). Never throws: network errors are ignored,
 * other errors are shown as a toast. Background refreshes wait for an empty queue; `force` reads anyway (the
 * data layer overlays queued writes onto what it reads).
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<'applied'|'unchanged'|'stale'|'skipped'>}
 */
export function refresh({ force = false } = {}) {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const s = store.get();
    if (!data || !s.program) return 'skipped';
    if (!force && data.sync.pending() > 0) return 'skipped';
    const before = [s.program, s.settings, ...LISTS.map((k) => s[k])];
    let res;
    try {
      res = await readAll(s.program.id);
    } catch (err) {
      if (!isNetwork(err)) toastError(err);
      return 'skipped';
    }
    const now = store.get();
    const after = [now.program, now.settings, ...LISTS.map((k) => now[k])];
    if (before.some((v, i) => v !== after[i]) || (!force && data.sync.pending() > 0)) return 'stale';
    // A background refresh only applies a live read. A forced one (after a rejected write) also takes what the
    // read caches know (they follow every accepted write); a null part there means "unknown" and is left alone.
    if (!res || (res.fromCache && !force)) return 'skipped';
    if (!res.program && !res.fromCache) return 'skipped'; // no active program: leave the screen as it is
    const patch = {};
    if (res.program) {
      const program = { ...res.program };
      delete program.fromCache;
      if (!sameProgram(now.program, program)) patch.program = program;
    }
    if (res.snapshot) {
      // The data layer read the snapshot of the program it returned (or of ours when that part is unknown).
      for (const k of LISTS) if (canon(k, now[k]) !== canon(k, res.snapshot[k])) patch[k] = res.snapshot[k] || [];
    }
    if (res.settings !== undefined && res.settings !== null) {
      const settings = mergeSettings(res.settings);
      if (!same2(now.settings, settings)) patch.settings = settings;
    }
    if (!Object.keys(patch).length) return 'unchanged';
    store.set(patch);
    return 'applied';
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Reload the program, its snapshot and the settings into the store (after a rejected write). */
export async function reloadSnapshot() {
  // A background refresh may be in flight (its result is then dropped as stale): read again after it.
  if (refreshing) await refreshing;
  const r = await refresh({ force: true });
  if (r === 'stale') await refresh({ force: true });
}

async function guard(promise) {
  try {
    return await promise;
  } catch (err) {
    toastError(err);
    reloadSnapshot().catch(() => {});
    throw err;
  }
}

/** Fire-and-forget wrapper: the error is already shown by guard(). */
function run(promise) {
  promise.catch(() => {});
  return promise;
}

// ── workouts ──

export function startWorkout(weekNo, code) {
  const existing = store.workout(weekNo, code);
  if (existing?.started_at && !existing.skipped) return Promise.resolve(existing);
  const row = { program_id: pid(), week_no: weekNo, workout_code: code, started_at: new Date().toISOString(), skipped: false };
  patchLocal('workouts', row);
  return run(guard(data.workouts.upsert(row)));
}

export function finishWorkout(weekNo, code) {
  const row = { program_id: pid(), week_no: weekNo, workout_code: code, finished_at: new Date().toISOString() };
  const existing = store.workout(weekNo, code);
  if (!existing?.started_at) row.started_at = row.finished_at;
  patchLocal('workouts', row);
  return run(guard(data.workouts.upsert(row)));
}

export function skipWorkout(weekNo, code) {
  const row = { program_id: pid(), week_no: weekNo, workout_code: code, skipped: true, finished_at: new Date().toISOString() };
  patchLocal('workouts', row);
  return run(guard(data.workouts.upsert(row)));
}

/** Undo a skip. The workout opens again; it starts (started_at) with its first logged set, like any other. */
export function unskipWorkout(weekNo, code) {
  const row = {
    program_id: pid(),
    week_no: weekNo,
    workout_code: code,
    skipped: false,
    finished_at: null,
  };
  patchLocal('workouts', row);
  return run(guard(data.workouts.upsert(row)));
}

/**
 * Discard a workout: every logged set (and note) of (weekNo, code) is removed and the workout row is reopened
 * (started_at, finished_at cleared, not skipped). Planned weights and overrides are untouched.
 * @returns {number} sets removed
 */
export function discardWorkout(weekNo, code) {
  const rows = store.get().sets.filter((x) => x.week_no === weekNo && x.workout_code === code);
  for (const r of rows) removeSet({ week_no: r.week_no, workout_code: r.workout_code, slot_code: r.slot_code, set_no: r.set_no });
  if (store.workout(weekNo, code)) {
    const row = { program_id: pid(), week_no: weekNo, workout_code: code, started_at: null, finished_at: null, skipped: false };
    patchLocal('workouts', row);
    run(guard(data.workouts.upsert(row)));
  }
  return rows.length;
}

// ── sets ──

/**
 * Save one or more sets (weight_kg null for bodyweight). logged_at is when the set was first logged: a row
 * that exists keeps its stamp unless the caller sends one, a new row gets now.
 * @param {{ week_no, workout_code, slot_code, set_no, weight_kg, reps, note?, logged_at? }[]} rows
 * @param {{ silent?: boolean }} [opts] silent: patch the store without a re-render (note-only saves)
 */
export function saveSets(rows, { silent = false } = {}) {
  const p = pid();
  const now = new Date().toISOString();
  const s = store.get();
  const full = rows.map((r) => {
    const existing = s.sets.find((x) => same('sets', x, r));
    return { program_id: p, ...r, logged_at: r.logged_at ?? existing?.logged_at ?? now };
  });
  const list = [...s.sets];
  for (const r of full) {
    const i = list.findIndex((x) => same('sets', x, r));
    if (i >= 0) list[i] = { ...list[i], ...r };
    else list.push({ note: null, ...r });
  }
  // The data layer ensures the workout row; mirror that locally so position() and the banner agree.
  const workouts = [...s.workouts];
  for (const r of full) {
    if (!workouts.some((w) => w.week_no === r.week_no && w.workout_code === r.workout_code)) {
      workouts.push({ program_id: p, week_no: r.week_no, workout_code: r.workout_code, started_at: null, finished_at: null, skipped: false, notes: null });
    }
  }
  store.set({ sets: list, workouts }, { silent });
  return run(guard(data.sets.upsert(full)));
}

export function removeSet(key) {
  const k = { program_id: pid(), ...key };
  removeLocal('sets', k);
  return run(guard(data.sets.remove(k)));
}

/**
 * Exercise note: stored on the first logged set of the slot in that workout (set_logs.note). Resends the
 * set's reps and weight because set_logs requires reps. An unchanged note writes nothing.
 * @param {{ silent?: boolean }} [opts] silent: the screen already shows the note, do not re-render it
 * @returns {boolean} false when no set is logged yet (the caller keeps the draft)
 */
export function saveNote(weekNo, code, slotCode, note, { silent = false } = {}) {
  const rows = store.setsFor(weekNo, code, slotCode);
  if (!rows.length) return false;
  const first = rows[0];
  const clean = note && note.trim() ? note.trim() : null;
  if ((noteOf(weekNo, code, slotCode) || null) === clean && (first.note ?? null) === clean) return true;
  const updates = [{ ...pkOf(first), weight_kg: first.weight_kg, reps: first.reps, note: clean, logged_at: first.logged_at }];
  // Only one row carries the note: clear it on later sets if it was stored there before.
  for (const r of rows.slice(1)) if (r.note) updates.push({ ...pkOf(r), weight_kg: r.weight_kg, reps: r.reps, note: null, logged_at: r.logged_at });
  saveSets(updates, { silent });
  return true;
}

/** Note of a slot in a workout (first set that has one). */
export function noteOf(weekNo, code, slotCode) {
  return store.setsFor(weekNo, code, slotCode).find((r) => r.note)?.note || '';
}

function pkOf(r) {
  return { week_no: r.week_no, workout_code: r.workout_code, slot_code: r.slot_code, set_no: r.set_no };
}

// ── overrides / body weight ──

export function setOverride(weekNo, slotCode, weightKg) {
  const row = { program_id: pid(), week_no: weekNo, slot_code: slotCode, weight_kg: weightKg };
  patchLocal('overrides', row);
  return run(guard(data.overrides.upsert(row)));
}

export function removeOverride(weekNo, slotCode) {
  const key = { program_id: pid(), week_no: weekNo, slot_code: slotCode };
  removeLocal('overrides', key);
  return run(guard(data.overrides.remove(key)));
}

export function saveBodyWeight(weekNo, weightKg, measuredOn) {
  const row = { program_id: pid(), week_no: weekNo, weight_kg: weightKg, measured_on: measuredOn };
  patchLocal('bodyWeights', row);
  return run(guard(data.bodyWeights.upsert(row)));
}

export function removeBodyWeight(weekNo) {
  const key = { program_id: pid(), week_no: weekNo };
  removeLocal('bodyWeights', key);
  return run(guard(data.bodyWeights.remove(key)));
}

// ── program / settings ──

/** Save the program (config edits). The store gets the new program at once. */
export function saveProgram(program) {
  store.set({ program });
  return run(
    guard(data.programs.save({ id: program.id, name: program.name, cycle_no: program.cycle_no, status: program.status, config: program.config })),
  );
}

/** Replace one slot of the config (immutable update) and save. */
export function updateSlot(slotCode, patch) {
  const program = store.get().program;
  const config = { ...program.config, slots: program.config.slots.map((s) => (s.code === slotCode ? { ...s, ...patch } : s)) };
  return saveProgram({ ...program, config });
}

export function saveRestSeconds(restSeconds) {
  const program = store.get().program;
  return saveProgram({ ...program, config: { ...program.config, restSeconds } });
}

export function saveSettings(settings) {
  store.set({ settings });
  return run(guard(data.settings.save(settings)));
}

/**
 * Archive the program and start the next cycle. `slots` is the full slots array of the new cycle (see
 * newCycleSlotsFor); without it the slots are copied as they are. The store is switched to the new, empty program.
 * @param {object[]} [slots]
 */
export async function startNewCycle(slots) {
  const program = store.get().program;
  let next;
  try {
    next = await data.programs.startNewCycle(program, slots);
  } catch (err) {
    toastError(err);
    throw err;
  }
  store.set({ program: next, workouts: [], sets: [], overrides: [], bodyWeights: [] });
  // Read the new cycle back (the data layer flushes first); offline this is a no-op (cache result, dropped).
  (refreshing || Promise.resolve()).then(() => refresh({ force: true }));
  try {
    sessionStorage.removeItem('vf.workout.pin');
  } catch {
    /* private mode */
  }
  return next;
}

/**
 * Slots of the next cycle for a mode: 'fresh' (last week's sets become the new tests, start weights recomputed)
 * or 'week10' (start at the week-10 working weights). See engine.newCycleSlots.
 * @param {'fresh'|'week10'} mode
 * @returns {object[]}
 */
export function newCycleSlotsFor(mode) {
  return engine.newCycleSlots(store.get().program, store.history(), mode, (code, wk) => store.plannedWeight(code, wk));
}
