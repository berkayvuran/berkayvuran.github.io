// Rules engine: the workbook's formulas as pure functions.
// No DOM, no network, no storage, no clock. Every function tolerates missing data and returns null
// (or an empty array / object) instead of throwing.
//
// Shapes used below:
//   Slot     { code, workout, group, exercise, scheme, incrementKg, startWeightKg, bodyweight, warmups, ... }
//   RestRow  { code, workout: 'R1'|'R2', fromSlot, scheme }
//   Program  { id, config: { weeks, slots: Slot[], rest: RestRow[], restSeconds } }
//   History  { workouts: Workout[], sets: SetLog[] }
//   Workout  { program_id, week_no, workout_code, started_at, finished_at, skipped, notes }
//   SetLog   { program_id, week_no, workout_code, slot_code, set_no, weight_kg, reps, note, logged_at }
//   Override { program_id, week_no, slot_code, weight_kg }
// weight_kg may arrive as a string (Postgres numeric); it is read through num(), which keeps null as null.

const MAIN_WORKOUTS = ['A', 'B', 'C'];
const REST_WORKOUTS = ['R1', 'R2'];
const DEFAULT_WEEKS = 12;

/**
 * Number or null. null, undefined, '' and anything that is not a finite number become null,
 * so a bodyweight set (weight_kg null) never turns into 0 kg.
 * @param {unknown} v
 * @returns {number|null}
 */
function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Round to 4 decimals so results print cleanly (no 29.999999999). */
function clean(x) {
  return Math.round(x * 1e4) / 1e4;
}

/** Turkish number text: decimal comma, no trailing zeros (2.5 → "2,5", 40 → "40"). */
function trNum(x) {
  return String(clean(x)).replace('.', ',');
}

function weeksOf(program) {
  const w = num(program?.config?.weeks);
  return w && w > 0 ? w : DEFAULT_WEEKS;
}

function slotsOf(program) {
  const s = program?.config?.slots;
  return Array.isArray(s) ? s : [];
}

function findSlot(program, slotCode) {
  return slotsOf(program).find((s) => s.code === slotCode) || null;
}

function sameProgram(row, programId) {
  return programId == null || row.program_id == null || row.program_id === programId;
}

function setsOfSlotWeek(history, programId, weekNo, slotCode) {
  const sets = Array.isArray(history?.sets) ? history.sets : [];
  return sets.filter(
    (x) => x && num(x.week_no) === weekNo && x.slot_code === slotCode && sameProgram(x, programId),
  );
}

/**
 * Reps of one slot in one week, indexed by set number: reps[0] is set 1, reps[3] is set 4.
 * A set that was not logged is 0 (a blank cell in the workbook counts as 0).
 */
export function repsBySetNo(rows) {
  const reps = [];
  if (!Array.isArray(rows)) return reps;
  for (const r of rows) {
    if (!r) continue;
    const n = num(r.set_no);
    if (!n || n < 1) continue;
    reps[n - 1] = num(r.reps) ?? 0;
  }
  for (let i = 0; i < reps.length; i++) if (reps[i] === undefined) reps[i] = 0;
  return reps;
}

function findOverride(overrides, programId, weekNo, slotCode) {
  if (!Array.isArray(overrides)) return null;
  const row = overrides.find(
    (o) => o && num(o.week_no) === weekNo && o.slot_code === slotCode && sameProgram(o, programId),
  );
  return row ? num(row.weight_kg) : null;
}

/**
 * Excel MROUND: the multiple of `m` nearest to `x`, halves away from zero (11.25 → 12.5 with m = 2.5).
 * The result is rounded to 4 decimals so it prints cleanly.
 * @param {number|string|null|undefined} x value to round
 * @param {number} m multiple (e.g. 2.5 or 0.5)
 * @returns {number|null} null when x or m is missing, not a number, or m is 0
 */
export function mround(x, m) {
  const v = num(x);
  const step = num(m);
  if (v === null || step === null || step === 0) return null;
  const a = Math.abs(step);
  if (v < 0) return clean(-Math.round(-v / a + 1e-9) * a);
  return clean(Math.round(v / a + 1e-9) * a);
}

/**
 * Epley one-rep max estimate as the workbook writes it: (w * r * 0.0333) + w.
 * @param {number|string|null} weightKg lifted weight
 * @param {number|string|null} reps repetitions done with it
 * @returns {number|null} null when weight or reps is missing or not above 0
 */
export function epley1RM(weightKg, reps) {
  const w = num(weightKg);
  const r = num(reps);
  if (w === null || r === null || w <= 0 || r <= 0) return null;
  return clean(w * r * 0.0333 + w);
}

/**
 * Start weight of a slot from its 1RM: MROUND(1RM * 0.85 * factor, 2.5).
 * @param {number|null} oneRM estimated one-rep max
 * @param {number|null} factor the slot's start factor
 * @returns {number|null} null when either input is missing
 */
export function startWeight(oneRM, factor) {
  const o = num(oneRM);
  const f = num(factor);
  if (o === null || f === null) return null;
  return mround(o * 0.85 * f, 2.5);
}

/**
 * Warm-up weights for a working weight: 3 warm-ups = 60 %, 70 %, 85 %; 2 warm-ups = 60 %, 85 %;
 * anything else = none. Each one MROUND to 2.5.
 * @param {number|null} weightKg working weight
 * @param {number} count number of warm-up sets (0, 2 or 3)
 * @returns {number[]} warm-up weights, [] when the weight is missing
 */
export function warmups(weightKg, count) {
  const w = num(weightKg);
  if (w === null) return [];
  const c = num(count);
  const pcts = c === 3 ? [0.6, 0.7, 0.85] : c === 2 ? [0.6, 0.85] : [];
  return pcts.map((p) => mround(w * p, 2.5));
}

/**
 * Rep counts shown next to the warm-up weights, from the program's `config.warmupReps` table
 * ({ "3": [..3 labels..], "2": [..2 labels..] }, labels are strings such as "5" or "1-2"). The table lives in the
 * program config, not in the app: with no table (or no row for `count`) there are no labels and the chips show
 * weights only.
 * @param {number} count number of warm-up sets (0, 2 or 3)
 * @param {object|null|undefined} config program config
 * @returns {string[]} one label per warm-up set, [] when unknown
 */
export function warmupReps(count, config) {
  const c = num(count);
  if (c === null || c <= 0) return [];
  const table = config?.warmupReps;
  const row = table && typeof table === 'object' ? table[String(c)] : null;
  if (!Array.isArray(row) || row.length !== c) return [];
  return row.map((x) => String(x));
}

/**
 * Parse a set/rep scheme into the rule that moves the weight.
 *   'Ax5+'  (any 'AxB+')  → { sets: A, kind: 'last_set', target: B, plus: true }
 *   'AxB'   (any plain)  → { sets: A, kind: 'last_set', target: B }          ('3x10', '3x8', '4x10', '5x5')
 *   'AxB-C'              → { sets: A, kind: 'total_reps', min: B, max: C, threshold: A * C }
 *   'Axmax'              → { sets: A, kind: 'none', max: true }
 *   anything else        → { sets: 3, kind: 'none' }
 * The rest week's '3x5' rows never go through nextWeight(): restWeight() prices them at 70 % of week 12.
 * @param {string|null|undefined} str scheme text
 * @returns {{sets:number, kind:'last_set'|'total_reps'|'none', target?:number, plus?:boolean,
 *            min?:number, max?:number|boolean, threshold?:number}}
 */
export function parseScheme(str) {
  const fallback = { sets: 3, kind: 'none' };
  if (typeof str !== 'string') return fallback;
  const m = str.trim().toLowerCase().match(/^(\d+)\s*[x×]\s*(.+)$/);
  if (!m) return fallback;
  const sets = Number(m[1]);
  if (!sets) return fallback;
  const rest = m[2].trim();
  if (rest === 'max') return { sets, kind: 'none', max: true };
  let r = rest.match(/^(\d+)\s*\+$/);
  if (r) return { sets, kind: 'last_set', target: Number(r[1]), plus: true };
  r = rest.match(/^(\d+)\s*-\s*(\d+)$/);
  if (r) {
    const min = Number(r[1]);
    const max = Number(r[2]);
    return { sets, kind: 'total_reps', min, max, threshold: sets * max };
  }
  r = rest.match(/^(\d+)$/);
  if (r) return { sets, kind: 'last_set', target: Number(r[1]) };
  return fallback;
}

/**
 * The week-to-week weight formula.
 *   last_set:   reps of set `sets` >= target → prev + increment, else MROUND(prev * 0.9, 2.5)
 *   total_reps: sum of the first `sets` reps >= threshold → prev + increment, else prev
 *   none / bodyweight: prev unchanged (null stays null)
 * A missing rep counts as 0, as a blank cell does in the workbook: nextWeight(slot, w, []) drops 10 %
 * on a last-set scheme and keeps the weight on a total-reps scheme. `>=` is used everywhere (the
 * workbook's '= 10' / '= 8' is read as '>= 10' / '>= 8' on purpose).
 * @param {{scheme:string, incrementKg?:number|null, bodyweight?:boolean}} slot
 * @param {number|string|null} prevWeightKg last week's working weight
 * @param {Array<number|null>} prevReps last week's reps by set number (index 0 = set 1)
 * @returns {number|null}
 */
export function nextWeight(slot, prevWeightKg, prevReps) {
  const prev = num(prevWeightKg);
  if (prev === null) return null;
  if (!slot || slot.bodyweight) return prev;
  const sc = parseScheme(slot.scheme);
  const reps = Array.isArray(prevReps) ? prevReps : [];
  const inc = num(slot.incrementKg) ?? 0;
  if (sc.kind === 'last_set') {
    const last = num(reps[sc.sets - 1]) ?? 0;
    return last >= sc.target ? clean(prev + inc) : mround(prev * 0.9, 2.5);
  }
  if (sc.kind === 'total_reps') {
    let total = 0;
    for (let i = 0; i < sc.sets; i++) total += num(reps[i]) ?? 0;
    return total >= sc.threshold ? clean(prev + inc) : prev;
  }
  return prev;
}

/**
 * Rest-week weight: MROUND(w * 0.7, 2.5).
 * @param {number|string|null} weightKg
 * @returns {number|null}
 */
export function deloadWeight(weightKg) {
  const w = num(weightKg);
  if (w === null) return null;
  return mround(w * 0.7, 2.5);
}

/**
 * 1RM estimate of a main lift: Epley on the best set, MROUND to 0.5.
 * @param {number|string|null} weightKg working weight
 * @param {Array<number|null>|number} reps reps of the sets (or a single rep count)
 * @returns {number|null} null when the weight is missing or no set has reps above 0
 */
export function estimate1RM(weightKg, reps) {
  const list = Array.isArray(reps) ? reps : [reps];
  let best = 0;
  for (const r of list) {
    const n = num(r);
    if (n !== null && n > best) best = n;
  }
  if (best <= 0) return null;
  const e = epley1RM(weightKg, best);
  return e === null ? null : mround(e, 0.5);
}

/**
 * Working weight of a slot in a week: the weight of its logged set with the highest set_no
 * (sets whose weight is null are passed over).
 * @param {{sets?:Array}} history
 * @param {string|null} programId only rows of this program count (rows without program_id are accepted)
 * @param {number} weekNo
 * @param {string|{code:string}} slot slot code or slot object
 * @returns {number|null} null when the slot has no logged set with a weight that week
 */
export function workingWeight(history, programId, weekNo, slot) {
  const code = typeof slot === 'string' ? slot : slot?.code;
  const wk = num(weekNo);
  if (!code || wk === null) return null;
  const rows = setsOfSlotWeek(history, programId, wk, code)
    .filter((x) => num(x.weight_kg) !== null)
    .sort((a, b) => (num(a.set_no) ?? 0) - (num(b.set_no) ?? 0));
  return rows.length ? num(rows[rows.length - 1].weight_kg) : null;
}

/**
 * Planned working weight of a slot for a week, in this order:
 *   1. an override row for (weekNo, slot) wins;
 *   2. week 1 → the slot's start weight;
 *   3. otherwise nextWeight() from the most recent earlier week that has logged sets for the slot, using
 *      that week's working weight and its reps by set number (partial logs count, missing sets are 0);
 *      weeks without any logged set (skipped slot or workout) are passed over, so the weight carries over;
 *   4. no earlier logs at all → the start weight.
 * An override only applies to its own week. Bodyweight slots and unknown slots → null.
 * @param {object} program
 * @param {string} slotCode
 * @param {number} weekNo
 * @param {{workouts?:Array, sets?:Array}} history
 * @param {Array} overrides
 * @returns {number|null}
 */
export function plannedWeight(program, slotCode, weekNo, history, overrides) {
  const slot = findSlot(program, slotCode);
  const wk = num(weekNo);
  if (!slot || slot.bodyweight || wk === null) return null;
  const pid = program?.id ?? null;
  const ov = findOverride(overrides, pid, wk, slotCode);
  if (ov !== null) return ov;
  const start = num(slot.startWeightKg);
  if (wk <= 1) return start;
  for (let w = wk - 1; w >= 1; w--) {
    const rows = setsOfSlotWeek(history, pid, w, slotCode);
    if (!rows.length) continue;
    const prev = workingWeight(history, pid, w, slotCode) ?? plannedWeight(program, slotCode, w, history, overrides);
    return nextWeight(slot, prev, repsBySetNo(rows));
  }
  return start;
}

/**
 * Rest-week weight of a rest row: MROUND(last-week weight * 0.7, 2.5), where the last-week weight is the
 * source slot's working weight in the last program week, or its planned weight when nothing was logged.
 * An override row for (rest week, rest row code) wins. Bodyweight source → null.
 * @param {object} program
 * @param {{code:string, fromSlot:string}} restRow
 * @param {{workouts?:Array, sets?:Array}} history
 * @param {Array} overrides
 * @returns {number|null}
 */
export function restWeight(program, restRow, history, overrides) {
  const src = findSlot(program, restRow?.fromSlot);
  if (!src || src.bodyweight) return null;
  const pid = program?.id ?? null;
  const weeks = weeksOf(program);
  const ov = findOverride(overrides, pid, weeks + 1, restRow.code);
  if (ov !== null) return ov;
  const base = workingWeight(history, pid, weeks, src.code) ?? plannedWeight(program, src.code, weeks, history, overrides);
  return deloadWeight(base);
}

/**
 * Where the cycle stands. Weeks are sequential: a week is done when A, B and C are each finished
 * (finished_at set) or skipped. After the last week comes the rest week (weeks + 1) with R1 and R2.
 * @param {object} program
 * @param {Array} workouts Workout rows of this program
 * @returns {{weekNo:number, pending:string[], isRestWeek:boolean, cycleComplete:boolean, weeks:number}}
 *   pending = workout codes of that week not yet finished or skipped, in A, B, C (or R1, R2) order
 */
export function position(program, workouts) {
  const weeks = weeksOf(program);
  const pid = program?.id ?? null;
  const rows = Array.isArray(workouts) ? workouts.filter((w) => w && sameProgram(w, pid)) : [];
  const done = (weekNo, code) =>
    rows.some((w) => num(w.week_no) === weekNo && w.workout_code === code && (w.finished_at || w.skipped));
  for (let wk = 1; wk <= weeks; wk++) {
    const pending = MAIN_WORKOUTS.filter((c) => !done(wk, c));
    if (pending.length) return { weekNo: wk, pending, isRestWeek: false, cycleComplete: false, weeks };
  }
  const restWeek = weeks + 1;
  const pending = REST_WORKOUTS.filter((c) => !done(restWeek, c));
  return { weekNo: restWeek, pending, isRestWeek: true, cycleComplete: pending.length === 0, weeks };
}

/**
 * Next week's weight with the reason in the workbook's terms, for the summary screen.
 * Examples: "Son set 7 ≥ 5 → +2,5 kg", "Toplam 38 < 42 → aynı kilo", "Son set 3 < 5 → %10 düşüş".
 * `delta` compares `next` with `w` (a 10 % drop that rounds back to the same weight is 'keep').
 * @param {{scheme:string, incrementKg?:number|null, bodyweight?:boolean}} slot
 * @param {number|string|null} w this week's working weight
 * @param {Array<number|null>} reps this week's reps by set number (index 0 = set 1)
 * @returns {{next:number|null, delta:'up'|'keep'|'down'|null, reason:string}}
 */
export function nextWeightExplanation(slot, w, reps) {
  const prev = num(w);
  if (!slot) return { next: null, delta: null, reason: '' };
  if (slot.bodyweight) return { next: null, delta: null, reason: 'Vücut ağırlığı' };
  if (prev === null) return { next: null, delta: null, reason: 'Kilo girilmedi' };
  const next = nextWeight(slot, prev, reps);
  const delta = next === null ? null : next > prev ? 'up' : next < prev ? 'down' : 'keep';
  const sc = parseScheme(slot.scheme);
  const list = Array.isArray(reps) ? reps : [];
  const inc = num(slot.incrementKg) ?? 0;
  let reason;
  if (sc.kind === 'last_set') {
    const raw = list[sc.sets - 1];
    const missing = raw === undefined || raw === null; // the last set was never logged (counts as 0 reps)
    const last = num(raw) ?? 0;
    if (last >= sc.target) reason = `Son set ${last} ≥ ${sc.target} → +${trNum(inc)} kg`;
    else reason = `${missing ? 'Son set girilmedi' : `Son set ${last} < ${sc.target}`} → ${delta === 'down' ? '%10 düşüş' : '%10 düşüş, yuvarlanınca aynı kilo'}`;
  } else if (sc.kind === 'total_reps') {
    let total = 0;
    let missing = 0;
    for (let i = 0; i < sc.sets; i++) {
      const raw = list[i];
      if (raw === undefined || raw === null) missing += 1;
      total += num(raw) ?? 0;
    }
    const note = missing ? ` (${missing} eksik set 0 sayıldı)` : '';
    if (total >= sc.threshold) reason = `Toplam ${total} ≥ ${sc.threshold} → +${trNum(inc)} kg`;
    else reason = `Toplam ${total}${note} < ${sc.threshold} → aynı kilo`;
  } else {
    reason = 'Bu şemada kilo değişmez';
  }
  return { next, delta, reason };
}

/**
 * Best 1RM estimate of a slot in a week: estimate1RM per logged set (its own weight and reps), highest wins.
 * With one weight for the whole session this is the workbook's Kg * MAX(Set1..Set4); when the weight changed
 * mid-session each rep count stays paired with the weight it was done at.
 */
function weekBest1RM(history, programId, weekNo, slotCode) {
  let best = null;
  for (const r of setsOfSlotWeek(history, programId, weekNo, slotCode)) {
    const e = estimate1RM(r.weight_kg, r.reps);
    if (e !== null && (best === null || e > best)) best = e;
  }
  return best;
}

/**
 * Data for the main chart, one entry per program week (1..weeks):
 *   { weekNo,
 *     g1:        { [slotCode]: best per-set 1RM estimate of that week, or null },      config.chart.oneRM slots,
 *                                                                                      else every 'G1' slot
 *     g2Weights: { [slotCode]: working weight that week, or null } }                   config.chart.weight slots,
 *                                                                                      else last-set 'G2' slots
 * Only logged data is charted; weeks without logs give null so the line has a gap.
 * @param {object} program
 * @param {{workouts?:Array, sets?:Array}} history
 * @param {Array} overrides accepted for a uniform signature; not used (the chart shows logged data only)
 * @returns {Array<{weekNo:number, g1:Object<string, number|null>, g2Weights:Object<string, number|null>}>}
 */
export function mainLiftSeries(program, history, overrides) {
  if (!program) return [];
  const pid = program.id ?? null;
  const slots = slotsOf(program);
  // program.config.chart = { oneRM: [slotCode], weight: [slotCode] } names the lines exactly (the workbook's
  // chart sheet does); without it, every G1 slot gets a 1RM line and every last-set G2 slot a weight line.
  const chart = program.config?.chart;
  const pick = (codes) => codes.map((c) => slots.find((s) => s.code === c)).filter(Boolean);
  const g1 = Array.isArray(chart?.oneRM) ? pick(chart.oneRM) : slots.filter((s) => s.group === 'G1');
  const g2 = Array.isArray(chart?.weight)
    ? pick(chart.weight).filter((s) => !s.bodyweight)
    : slots.filter((s) => s.group === 'G2' && !s.bodyweight && parseScheme(s.scheme).kind === 'last_set');
  const out = [];
  for (let wk = 1; wk <= weeksOf(program); wk++) {
    const row = { weekNo: wk, g1: {}, g2Weights: {} };
    for (const s of g1) row.g1[s.code] = weekBest1RM(history, pid, wk, s.code);
    for (const s of g2) row.g2Weights[s.code] = workingWeight(history, pid, wk, s.code);
    out.push(row);
  }
  return out;
}

/**
 * Weight by week for one slot, weeks 1..weeks:
 *   { weekNo, weightKg, logged }
 * weightKg = the working weight when the week has logged sets (logged: true); otherwise, for weeks up to the
 * current week of position(), the planned weight (logged: false); later weeks are null. In the rest week every
 * program week counts as reached. Bodyweight slots give null weights (logged still says whether sets exist).
 * @param {object} program
 * @param {{workouts?:Array, sets?:Array}} history
 * @param {Array} overrides
 * @param {string} slotCode
 * @returns {Array<{weekNo:number, weightKg:number|null, logged:boolean}>}
 */
export function exerciseSeries(program, history, overrides, slotCode) {
  if (!program || !findSlot(program, slotCode)) return [];
  const pid = program.id ?? null;
  const current = position(program, history?.workouts).weekNo;
  const out = [];
  for (let wk = 1; wk <= weeksOf(program); wk++) {
    const logged = setsOfSlotWeek(history, pid, wk, slotCode).length > 0;
    const working = workingWeight(history, pid, wk, slotCode);
    let weightKg = working;
    if (weightKg === null) weightKg = wk <= current ? plannedWeight(program, slotCode, wk, history, overrides) : null;
    out.push({ weekNo: wk, weightKg, logged });
  }
  return out;
}

/**
 * Slots of the next cycle, as the program prescribes it: a new cycle never carries on at the weights the last
 * one ended on. Two modes:
 *   'fresh'  (recommended) the last program week becomes the new test set:
 *            test = { weightKg: working weight of the last week, reps: best reps of the slot's sets that week },
 *            startWeightKg = startWeight(epley1RM(test), startFactor), startWeightManual = false.
 *            Assumption: "best" = the most reps across the last week's sets of the slot; for the main lifts that
 *            is normally the final AMRAP set.
 *   'week10' startWeightKg = working weight of week 10 (two weeks before the last week), else planned(code, 10),
 *            startWeightManual = true, test cleared.
 * Slots without usable data (bodyweight; no weighted set with reps in the last week for 'fresh'; no week-10 weight
 * for 'week10'), and every slot for an unknown mode, keep startWeightKg, startWeightManual and test as they are.
 * Returns new slot objects; the program is not modified.
 * @param {object} program
 * @param {{workouts?:Array, sets?:Array}} history
 * @param {'fresh'|'week10'} mode
 * @param {(slotCode: string, weekNo: number) => number|null} [planned] planned weight of a week, the fallback
 *   for 'week10' when nothing was logged (the engine cannot read the store; default: none)
 * @returns {object[]} the slots of the new cycle
 */
export function newCycleSlots(program, history, mode, planned = () => null) {
  const pid = program?.id ?? null;
  const weeks = weeksOf(program);
  const baseWeek = Math.max(1, weeks - 2);
  return slotsOf(program).map((orig) => {
    const slot = JSON.parse(JSON.stringify(orig));
    if (slot.bodyweight) return slot;
    if (mode === 'fresh') {
      const weightKg = workingWeight(history, pid, weeks, slot.code);
      const rows = setsOfSlotWeek(history, pid, weeks, slot.code).filter((x) => num(x.weight_kg) !== null);
      const reps = Math.max(0, ...repsBySetNo(rows));
      const start = startWeight(epley1RM(weightKg, reps), slot.startFactor);
      if (weightKg === null || reps <= 0 || start === null) return slot;
      return { ...slot, test: { weightKg, reps }, startWeightKg: start, startWeightManual: false };
    }
    if (mode === 'week10') {
      let w = workingWeight(history, pid, baseWeek, slot.code);
      if (w === null && typeof planned === 'function') w = num(planned(slot.code, baseWeek));
      if (w === null) return slot;
      return { ...slot, startWeightKg: w, startWeightManual: true, test: { weightKg: null, reps: null } };
    }
    return slot;
  });
}
