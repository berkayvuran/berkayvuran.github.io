// Engine tests: the workbook formulas as the oracle, run against a made-up fixture program.
// Run from the repo root: node --test vuranfitness/tests/*.test.mjs

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as engine from '../app/engine.js';
import {
  mround,
  epley1RM,
  startWeight,
  warmups,
  parseScheme,
  nextWeight,
  deloadWeight,
  estimate1RM,
  workingWeight,
  plannedWeight,
  restWeight,
  position,
  nextWeightExplanation,
  mainLiftSeries,
  exerciseSeries,
} from '../app/engine.js';
import { FIXTURE_PROGRAM, FIXTURE_PROGRAM_CONFIG } from './fixtures/program.fixture.js';

const P = FIXTURE_PROGRAM;
const PID = P.id;
const slotOf = (code) => FIXTURE_PROGRAM_CONFIG.slots.find((s) => s.code === code);
const restRow = (code) => FIXTURE_PROGRAM_CONFIG.rest.find((r) => r.code === code);

/** One set row. */
function set(week, slotCode, setNo, weightKg, reps, programId = PID) {
  return {
    program_id: programId,
    week_no: week,
    workout_code: slotCode.startsWith('R') ? slotCode.slice(0, 2) : slotCode[0],
    slot_code: slotCode,
    set_no: setNo,
    weight_kg: weightKg,
    reps,
    note: null,
    logged_at: null,
  };
}

/** All sets of one slot in one week at one weight: reps[i] is set i + 1 (null = not logged). */
function sets(week, slotCode, weightKg, reps) {
  const out = [];
  reps.forEach((r, i) => {
    if (r !== null) out.push(set(week, slotCode, i + 1, weightKg, r));
  });
  return out;
}

function workout(week, code, { finished = false, skipped = false } = {}) {
  return {
    program_id: PID,
    week_no: week,
    workout_code: code,
    started_at: finished ? '2026-01-01T10:00:00Z' : null,
    finished_at: finished ? '2026-01-01T11:00:00Z' : null,
    skipped,
    notes: null,
  };
}

const history = (setRows = [], workouts = []) => ({ workouts, sets: setRows });
const override = (week, slotCode, weightKg) => ({ program_id: PID, week_no: week, slot_code: slotCode, weight_kg: weightKg });

// Ad-hoc slots for the generic formula checks (not fixture slots).
const adHoc = (scheme, incrementKg) => ({ scheme, incrementKg, bodyweight: false });

describe('mround (Excel MROUND)', () => {
  test('nearest multiple, halves away from zero', () => {
    assert.equal(mround(11.25, 2.5), 12.5);
    assert.equal(mround(36, 2.5), 35);
    assert.equal(mround(40 * 0.9, 2.5), 35);
    assert.equal(mround(32.5 * 0.9, 2.5), 30);
    assert.equal(mround(3.75, 2.5), 5);
    assert.equal(mround(1.24, 2.5), 0);
    assert.equal(mround(116.65, 0.5), 116.5);
    assert.equal(mround(116.75, 0.5), 117);
    assert.equal(mround(-11.25, 2.5), -12.5);
  });
  test('clean decimals', () => {
    assert.equal(String(mround(0.1 + 0.2, 0.1)), '0.3');
    assert.equal(String(mround(22.5 * 0.9, 2.5)), '20');
    assert.equal(String(mround(13.3 * 2.5, 0.5)), '33.5');
  });
  test('null-safe and accepts numeric strings', () => {
    assert.equal(mround(null, 2.5), null);
    assert.equal(mround(undefined, 2.5), null);
    assert.equal(mround(Number.NaN, 2.5), null);
    assert.equal(mround('abc', 2.5), null);
    assert.equal(mround(10, 0), null);
    assert.equal(mround(10, null), null);
    assert.equal(mround('37.5', 2.5), 37.5);
  });
});

describe('Epley 1RM and start weight (setup sheet D and E)', () => {
  test('D = (B*C*0.0333)+B', () => {
    assert.equal(epley1RM(100, 5), 116.65);
    assert.equal(epley1RM(70, 5), 81.655);
    assert.equal(epley1RM('60', '8'), 75.984);
  });
  test('missing or non-positive inputs give null', () => {
    assert.equal(epley1RM(null, 5), null);
    assert.equal(epley1RM(100, null), null);
    assert.equal(epley1RM(0, 5), null);
    assert.equal(epley1RM(100, 0), null);
    assert.equal(epley1RM(100, -1), null);
  });
  test('E = MROUND(D*0.85*factor, 2.5)', () => {
    assert.equal(startWeight(116.65, 0.5), 50);
    assert.equal(startWeight(81.655, 0.72), 50);
    assert.equal(startWeight(null, 0.72), null);
    assert.equal(startWeight(81.655, null), null);
  });
  test('every fixture slot without a typed weight matches E from its test row', () => {
    let checked = 0;
    for (const s of FIXTURE_PROGRAM_CONFIG.slots) {
      if (s.bodyweight || s.startWeightManual) continue;
      const e = startWeight(epley1RM(s.test.weightKg, s.test.reps), s.startFactor);
      assert.equal(e, s.startWeightKg, `slot ${s.code}`);
      checked++;
    }
    assert.equal(checked, 14);
  });
  test('a typed start weight differs from the formula and is used as is', () => {
    const s = slotOf('C2');
    assert.equal(s.startWeightManual, true);
    assert.notEqual(startWeight(epley1RM(s.test.weightKg, s.test.reps), s.startFactor), s.startWeightKg);
    assert.equal(plannedWeight(P, 'C2', 1, history(), []), 47.5);
  });
});

describe('warm-ups', () => {
  test('3 warm-ups: 60 %, 70 %, 85 % each MROUND 2.5', () => {
    assert.deepEqual(warmups(100, 3), [60, 70, 85]);
    assert.deepEqual(warmups(50, 3), [30, 35, 42.5]);
    assert.deepEqual(warmups(65, 3), [40, 45, 55]);
  });
  test('2 warm-ups: 60 %, 85 %', () => {
    assert.deepEqual(warmups(50, 2), [30, 42.5]);
    assert.deepEqual(warmups(37.5, 2), [22.5, 32.5]);
  });
  test('no warm-ups for other counts or a missing weight', () => {
    assert.deepEqual(warmups(50, 0), []);
    assert.deepEqual(warmups(50, 1), []);
    assert.deepEqual(warmups(50, undefined), []);
    assert.deepEqual(warmups(null, 3), []);
  });
  test('fixture slots carry a warm-up count that matches their scheme kind', () => {
    for (const s of FIXTURE_PROGRAM_CONFIG.slots) {
      const sc = parseScheme(s.scheme);
      const expected = s.group === 'G1' ? 3 : s.group === 'G2' ? 2 : 0;
      assert.equal(s.warmups, expected, s.code);
      if (s.warmups) assert.equal(sc.kind, 'last_set', s.code);
    }
  });
});

describe('warm-up rep labels (config.warmupReps)', () => {
  test('labels come from the program config, one per warm-up set', () => {
    assert.deepEqual(engine.warmupReps(3, FIXTURE_PROGRAM_CONFIG), ['6', '4', '2']);
    assert.deepEqual(engine.warmupReps(2, FIXTURE_PROGRAM_CONFIG), ['6', '2']);
    assert.deepEqual(engine.warmupReps(0, FIXTURE_PROGRAM_CONFIG), []);
  });
  test('no table, a missing row or a row of the wrong length → no labels (weights only)', () => {
    assert.deepEqual(engine.warmupReps(3, {}), []);
    assert.deepEqual(engine.warmupReps(3, null), []);
    assert.deepEqual(engine.warmupReps(3, { warmupReps: { 2: ['5', '3'] } }), []);
    assert.deepEqual(engine.warmupReps(3, { warmupReps: { 3: ['5', '3'] } }), []);
    assert.deepEqual(engine.warmupReps(2, { warmupReps: { 2: [7, '1-3'] } }), ['7', '1-3']);
  });
});

describe('parseScheme', () => {
  test('every kind', () => {
    assert.deepEqual(parseScheme('4x5+'), { sets: 4, kind: 'last_set', target: 5, plus: true });
    assert.deepEqual(parseScheme('3x10'), { sets: 3, kind: 'last_set', target: 10 });
    assert.deepEqual(parseScheme('3x8'), { sets: 3, kind: 'last_set', target: 8 });
    assert.deepEqual(parseScheme('4x10'), { sets: 4, kind: 'last_set', target: 10 });
    assert.deepEqual(parseScheme('3x10-14'), { sets: 3, kind: 'total_reps', min: 10, max: 14, threshold: 42 });
    assert.deepEqual(parseScheme('3x8-12'), { sets: 3, kind: 'total_reps', min: 8, max: 12, threshold: 36 });
    assert.deepEqual(parseScheme('3xmax'), { sets: 3, kind: 'none', max: true });
    assert.deepEqual(parseScheme('3x5'), { sets: 3, kind: 'last_set', target: 5 });
    assert.deepEqual(parseScheme('5x5'), { sets: 5, kind: 'last_set', target: 5 });
  });
  test('tolerant spelling', () => {
    assert.deepEqual(parseScheme(' 4X5+ '), { sets: 4, kind: 'last_set', target: 5, plus: true });
    assert.deepEqual(parseScheme('3 x 10 - 14'), { sets: 3, kind: 'total_reps', min: 10, max: 14, threshold: 42 });
    assert.deepEqual(parseScheme('3xMAX'), { sets: 3, kind: 'none', max: true });
  });
  test('unknown input never throws', () => {
    for (const bad of ['', 'abc', 'x10', '0x10', '3x', '3xten', null, undefined, 42, {}]) {
      assert.deepEqual(parseScheme(bad), { sets: 3, kind: 'none' }, String(bad));
    }
  });
  test('fixture: every non-bodyweight slot progresses, every rest row is fixed', () => {
    const kinds = new Set();
    for (const s of FIXTURE_PROGRAM_CONFIG.slots) {
      const sc = parseScheme(s.scheme);
      kinds.add(s.scheme);
      if (s.bodyweight) assert.equal(sc.kind, 'none', s.code);
      else assert.notEqual(sc.kind, 'none', s.code);
    }
    for (const want of ['4x5+', '3x10', '3x8', '4x10', '3x10-14', '3x8-12', '3xmax']) assert.ok(kinds.has(want), want);
    // Rest rows keep a plain '3x5'; their weight comes from restWeight() (70 % of week 12), never from nextWeight().
    for (const r of FIXTURE_PROGRAM_CONFIG.rest) assert.deepEqual(parseScheme(r.scheme), { sets: 3, kind: 'last_set', target: 5 }, r.code);
  });
});

describe('nextWeight (week sheet Kg formula)', () => {
  test('golden numbers', () => {
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 37.5, [5, 5, 5, 10]), 40);
    assert.equal(nextWeight(adHoc('3x10', 2.5), 35, [10, 10, 10]), 37.5);
    assert.equal(nextWeight(adHoc('3x8', 5), 35, [8, 8, 8]), 40);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 32.5, [14, 14, 14]), 37.5);
    assert.equal(nextWeight(adHoc('4x5+', 5), 15, [5, 5, 5, 12]), 20);
    assert.equal(nextWeight(adHoc('3x10', 2.5), 30, [10, 10, 10]), 32.5);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 5, [14, 14, 14]), 10);
    assert.equal(nextWeight(adHoc('3x8-12', 5), 7.5, [8, 11, 14]), 7.5);
  });
  test('golden numbers, blank week (blank cell = 0)', () => {
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 22.5, []), 20);
    assert.equal(nextWeight(adHoc('3x10', 2.5), 12.5, []), 12.5);
    assert.equal(nextWeight(adHoc('4x10', 2.5), 30, []), 27.5);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 32.5, []), 32.5);
  });
  test('last-set rule: >= target goes up (deliberate deviation from "= 10")', () => {
    assert.equal(nextWeight(adHoc('3x10', 2.5), 35, [10, 10, 11]), 37.5);
    assert.equal(nextWeight(adHoc('3x8', 5), 35, [8, 8, 9]), 40);
    assert.equal(nextWeight(adHoc('4x10', 2.5), 30, [10, 10, 10, 12]), 32.5);
  });
  test('last-set rule: only the last set counts; a miss drops 10 % rounded to 2.5', () => {
    assert.equal(nextWeight(adHoc('3x10', 2.5), 35, [12, 12, 9]), 32.5);
    assert.equal(nextWeight(adHoc('3x10', 2.5), 35, [4, 4, 10]), 37.5);
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 40, [5, 5, 5, 4]), 35);
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 32.5, [5, 5, 5, 3]), 30);
    assert.equal(nextWeight(adHoc('4x10', 2.5), 30, [10, 10, 10]), 27.5);
  });
  test('total-reps rule: sum of the first A sets against A x max', () => {
    assert.equal(nextWeight(adHoc('3x10-14', 5), 20, [14, 14, 13]), 20);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 20, [14, 14, 14]), 25);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 20, [12, 15, 15]), 25);
    assert.equal(nextWeight(adHoc('3x8-12', 5), 10, [12, 12, 12]), 15);
    assert.equal(nextWeight(adHoc('3x8-12', 5), 10, [12, 12, 11]), 10);
    assert.equal(nextWeight(adHoc('3x8-12', 5), 10, [12, 12, 11, 20]), 10);
  });
  test('missing sets count as 0', () => {
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 40, [5, 5, 5]), 35);
    assert.equal(nextWeight(adHoc('4x5+', 2.5), 40, [5, 5, 5, null]), 35);
    assert.equal(nextWeight(adHoc('3x10-14', 5), 20, [14, null, 14]), 20);
  });
  test('no-progression schemes, bodyweight and missing weight', () => {
    assert.equal(nextWeight(adHoc('3xmax', 5), 20, [30, 30, 30]), 20);
    assert.equal(nextWeight(adHoc('3x5', 5), 20, [5, 5, 5]), 25); // plain AxB progresses; rest rows never call nextWeight
    assert.equal(nextWeight({ scheme: '3xmax', bodyweight: true }, null, [12, 10, 9]), null);
    assert.equal(nextWeight(adHoc('4x5+', 2.5), null, [5, 5, 5, 9]), null);
    assert.equal(nextWeight(null, 20, [5]), 20);
  });
  test('weights as strings (Postgres numeric) and clean decimals', () => {
    assert.equal(nextWeight(adHoc('4x5+', 1.25), '41.25', [5, 5, 5, 6]), 42.5);
    assert.equal(nextWeight(adHoc('3x10', 1.1), 10.2, [10, 10, 10]), 11.3);
  });
  test('fixture increments are used', () => {
    assert.equal(nextWeight(slotOf('A1'), 50, [5, 5, 5, 5]), 52);
    assert.equal(nextWeight(slotOf('B1'), 65, [5, 5, 5, 5]), 69);
    assert.equal(nextWeight(slotOf('A6'), 15, [12, 12, 12]), 16.25);
    assert.equal(nextWeight(slotOf('A5'), null, [10, 10, 10]), null);
  });
});

describe('deloadWeight and estimate1RM', () => {
  test('rest week = MROUND(w*0.7, 2.5)', () => {
    assert.equal(deloadWeight(50), 35);
    assert.equal(deloadWeight(47.5), 32.5);
    assert.equal(deloadWeight(100), 70);
    assert.equal(deloadWeight('62.5'), 45);
    assert.equal(deloadWeight(null), null);
  });
  test('Epley on the best set, MROUND 0.5', () => {
    assert.equal(estimate1RM(50, [5, 5, 5, 8]), 63.5);
    assert.equal(estimate1RM(100, [5, 5, 5, 5]), 116.5);
    assert.equal(estimate1RM(100, [5]), 116.5);
    assert.equal(estimate1RM(100, 5), 116.5);
    assert.equal(estimate1RM('80', [3, null, 4]), 90.5);
  });
  test('null without weight or without a positive rep', () => {
    assert.equal(estimate1RM(null, [5, 5]), null);
    assert.equal(estimate1RM(100, []), null);
    assert.equal(estimate1RM(100, [0, 0]), null);
    assert.equal(estimate1RM(100, null), null);
  });
});

describe('workingWeight', () => {
  test('weight of the highest logged set number', () => {
    const h = history([set(2, 'A1', 1, 50, 5), set(2, 'A1', 3, 47.5, 5), set(2, 'A1', 2, 52, 5)]);
    assert.equal(workingWeight(h, PID, 2, 'A1'), 47.5);
    assert.equal(workingWeight(h, PID, 2, slotOf('A1')), 47.5);
  });
  test('string weights, other programs, other weeks and null weights', () => {
    const h = history([
      set(3, 'B2', 1, '37.50', 10),
      set(3, 'B2', 2, 40, 10, 'other-program'),
      set(4, 'B2', 1, 45, 10),
      set(3, 'B2', 3, null, 10),
    ]);
    assert.equal(workingWeight(h, PID, 3, 'B2'), 37.5);
    assert.equal(workingWeight(h, PID, 5, 'B2'), null);
    assert.equal(workingWeight(h, PID, 3, 'A1'), null);
  });
  test('bodyweight sets have no working weight', () => {
    assert.equal(workingWeight(history(sets(1, 'A5', null, [12, 10, 9])), PID, 1, 'A5'), null);
  });
  test('missing data never throws', () => {
    assert.equal(workingWeight(undefined, PID, 1, 'A1'), null);
    assert.equal(workingWeight({}, PID, 1, 'A1'), null);
    assert.equal(workingWeight(history(), PID, 1, null), null);
  });
});

describe('plannedWeight', () => {
  test('week 1 = start weight; no logs at all = start weight', () => {
    assert.equal(plannedWeight(P, 'A1', 1, history(), []), 50);
    assert.equal(plannedWeight(P, 'A1', 7, history(), []), 50);
    assert.equal(plannedWeight(P, 'B2', 1, undefined, undefined), 37.5);
  });
  test('week n from the previous week logs', () => {
    const h = history([...sets(1, 'A1', 50, [5, 5, 5, 7]), ...sets(1, 'A3', 35, [14, 14, 14]), ...sets(1, 'B2', 37.5, [10, 10, 8])]);
    assert.equal(plannedWeight(P, 'A1', 2, h, []), 52);
    assert.equal(plannedWeight(P, 'A3', 2, h, []), 38);
    // 37.5 * 0.9 = 33.75, MROUND to 2.5 rounds the half up to 35
    assert.equal(plannedWeight(P, 'B2', 2, h, []), 35);
  });
  test('a walk through four weeks (success, miss, skipped week, success)', () => {
    const rows = [...sets(1, 'A1', 50, [5, 5, 5, 7])];
    assert.equal(plannedWeight(P, 'A1', 2, history(rows), []), 52);
    rows.push(...sets(2, 'A1', 52, [5, 5, 5, 3]));
    assert.equal(plannedWeight(P, 'A1', 3, history(rows), []), 47.5);
    // week 3 skipped: week 4 carries week 3's weight over, no second drop
    assert.equal(plannedWeight(P, 'A1', 4, history(rows), []), 47.5);
    rows.push(...sets(4, 'A1', 47.5, [5, 5, 5, 5]));
    assert.equal(plannedWeight(P, 'A1', 5, history(rows), []), 49.5);
  });
  test('the working weight is the last logged set (weight changed mid-session)', () => {
    const h = history([set(1, 'B1', 1, 65, 5), set(1, 'B1', 2, 65, 5), set(1, 'B1', 3, 60, 5), set(1, 'B1', 4, 60, 8)]);
    assert.equal(plannedWeight(P, 'B1', 2, h, []), 64);
  });
  test('reps are read by set number, not by position in the list', () => {
    // sets 1, 2 and 4 logged; set 4 is the last set of 4x5+
    const ok = history([set(1, 'A1', 1, 50, 5), set(1, 'A1', 2, 50, 5), set(1, 'A1', 4, 50, 6)]);
    assert.equal(plannedWeight(P, 'A1', 2, ok, []), 52);
    // sets 1, 2, 3 logged; set 4 blank = 0 = miss
    const miss = history(sets(1, 'A1', 50, [5, 5, 8]));
    assert.equal(plannedWeight(P, 'A1', 2, miss, []), 45);
    // total-reps: set 2 blank counts as 0
    const gap = history([set(1, 'A3', 1, 35, 14), set(1, 'A3', 3, 35, 14)]);
    assert.equal(plannedWeight(P, 'A3', 2, gap, []), 35);
  });
  test('rows in any order', () => {
    const h = history([set(1, 'B2', 3, 37.5, 10), set(1, 'B2', 1, 37.5, 10), set(1, 'B2', 2, 37.5, 10)]);
    assert.equal(plannedWeight(P, 'B2', 2, h, []), 39.5);
  });
  test('an override wins, and only for its own week', () => {
    const h = history(sets(1, 'A1', 50, [5, 5, 5, 7]));
    const ov = [override(2, 'A1', '55.00')];
    assert.equal(plannedWeight(P, 'A1', 2, h, ov), 55);
    assert.equal(plannedWeight(P, 'A1', 1, h, [override(1, 'A1', 45)]), 45);
    assert.equal(plannedWeight(P, 'A1', 3, h, ov), 52);
    // logging at the overridden weight feeds the next week
    h.sets.push(...sets(2, 'A1', 55, [5, 5, 5, 5]));
    assert.equal(plannedWeight(P, 'A1', 3, h, ov), 57);
    // an override of another program does not count
    assert.equal(plannedWeight(P, 'A1', 2, history(), [{ ...override(2, 'A1', 99), program_id: 'x' }]), 50);
  });
  test('skipped workouts carry the weight over through several weeks', () => {
    const h = history(sets(2, 'C5', 32.5, [10, 10, 10, 10]), [workout(3, 'C', { skipped: true }), workout(4, 'C', { skipped: true })]);
    assert.equal(plannedWeight(P, 'C5', 3, h, []), 34.5);
    assert.equal(plannedWeight(P, 'C5', 5, h, []), 34.5);
  });
  test('earlier sets without a weight fall back to that week plan', () => {
    const h = history(sets(1, 'B2', null, [10, 10, 10]));
    assert.equal(plannedWeight(P, 'B2', 2, h, []), 39.5);
  });
  test('bodyweight and unknown slots give null', () => {
    assert.equal(plannedWeight(P, 'A5', 1, history(), []), null);
    assert.equal(plannedWeight(P, 'A5', 3, history(sets(2, 'A5', null, [12, 12, 12])), []), null);
    assert.equal(plannedWeight(P, 'Z9', 1, history(), []), null);
    assert.equal(plannedWeight(null, 'A1', 1, history(), []), null);
  });
});

describe('restWeight', () => {
  test('70 % of the last week working weight', () => {
    const h = history(sets(12, 'A1', 80, [5, 5, 5, 5]));
    assert.equal(restWeight(P, restRow('R1_1'), h, []), 55);
  });
  test('falls back to the last week plan when nothing was logged that week', () => {
    const h = history(sets(11, 'B1', 100, [5, 5, 5, 6]));
    // planned week 12 = 104, rest = MROUND(72.8, 2.5) = 72.5
    assert.equal(restWeight(P, restRow('R2_1'), h, []), 72.5);
    // nothing logged at all: start weight 32.5 → 22.5
    assert.equal(restWeight(P, restRow('R2_3'), history(), []), 22.5);
    // a week 12 override counts through the plan
    assert.equal(restWeight(P, restRow('R2_2'), history(), [override(12, 'B2', 50)]), 35);
  });
  test('bodyweight source gives null', () => {
    assert.equal(restWeight(P, restRow('R1_3'), history(), []), null);
  });
  test('an override for the rest row wins', () => {
    assert.equal(restWeight(P, restRow('R1_2'), history(), [override(13, 'R1_2', 25)]), 25);
  });
  test('missing data never throws', () => {
    assert.equal(restWeight(P, null, history(), []), null);
    assert.equal(restWeight(P, { code: 'R9', fromSlot: 'Q1' }, history(), []), null);
  });
});

describe('position', () => {
  test('start of the cycle', () => {
    assert.deepEqual(position(P, []), { weekNo: 1, pending: ['A', 'B', 'C'], isRestWeek: false, cycleComplete: false, weeks: 12 });
    assert.deepEqual(position(P, undefined).pending, ['A', 'B', 'C']);
  });
  test('a started but unfinished workout is still pending; order is A, B, C', () => {
    const started = { ...workout(1, 'A'), started_at: '2026-01-01T10:00:00Z' };
    assert.deepEqual(position(P, [started]).pending, ['A', 'B', 'C']);
    assert.deepEqual(position(P, [workout(1, 'C', { finished: true })]).pending, ['A', 'B']);
    assert.deepEqual(position(P, [workout(1, 'A', { finished: true })]).pending, ['B', 'C']);
  });
  test('finished or skipped both close a workout; the week advances when A, B, C are closed', () => {
    const w = [workout(1, 'A', { finished: true }), workout(1, 'B', { skipped: true }), workout(1, 'C', { finished: true })];
    assert.deepEqual(position(P, w), { weekNo: 2, pending: ['A', 'B', 'C'], isRestWeek: false, cycleComplete: false, weeks: 12 });
  });
  test('a full cycle with skipped workouts, then the rest week, then complete', () => {
    const w = [];
    for (let wk = 1; wk <= 12; wk++) {
      assert.equal(position(P, w).weekNo, wk);
      w.push(workout(wk, 'A', { finished: true }));
      w.push(workout(wk, 'B', wk % 4 === 0 ? { skipped: true } : { finished: true }));
      assert.deepEqual(position(P, w).pending, ['C']);
      w.push(workout(wk, 'C', wk === 7 ? { skipped: true } : { finished: true }));
    }
    assert.deepEqual(position(P, w), { weekNo: 13, pending: ['R1', 'R2'], isRestWeek: true, cycleComplete: false, weeks: 12 });
    w.push(workout(13, 'R2', { finished: true }));
    assert.deepEqual(position(P, w).pending, ['R1']);
    w.push(workout(13, 'R1', { skipped: true }));
    assert.deepEqual(position(P, w), { weekNo: 13, pending: [], isRestWeek: true, cycleComplete: true, weeks: 12 });
  });
  test('workouts of another program are ignored; a later week does not skip an open one', () => {
    const w = [
      { ...workout(1, 'A', { finished: true }), program_id: 'other' },
      workout(2, 'A', { finished: true }),
      workout(2, 'B', { finished: true }),
      workout(2, 'C', { finished: true }),
    ];
    assert.deepEqual(position(P, w).weekNo, 1);
    assert.deepEqual(position(P, w).pending, ['A', 'B', 'C']);
  });
  test('weeks come from the config', () => {
    const short = { ...P, config: { ...P.config, weeks: 2 } };
    const w = [1, 2].flatMap((wk) => ['A', 'B', 'C'].map((c) => workout(wk, c, { finished: true })));
    assert.deepEqual(position(short, w), { weekNo: 3, pending: ['R1', 'R2'], isRestWeek: true, cycleComplete: false, weeks: 2 });
  });
});

describe('nextWeightExplanation', () => {
  test('the summary screen texts', () => {
    assert.deepEqual(nextWeightExplanation(adHoc('4x5+', 2.5), 40, [5, 5, 5, 7]), {
      next: 42.5,
      delta: 'up',
      reason: 'Son set 7 ≥ 5 → +2,5 kg',
    });
    assert.deepEqual(nextWeightExplanation(adHoc('3x10-14', 5), 30, [14, 12, 12]), {
      next: 30,
      delta: 'keep',
      reason: 'Toplam 38 < 42 → aynı kilo',
    });
    assert.deepEqual(nextWeightExplanation(adHoc('4x5+', 2.5), 40, [5, 5, 5, 3]), {
      next: 35,
      delta: 'down',
      reason: 'Son set 3 < 5 → %10 düşüş',
    });
    assert.deepEqual(nextWeightExplanation(adHoc('3x8-12', 5), 10, [12, 12, 12]), {
      next: 15,
      delta: 'up',
      reason: 'Toplam 36 ≥ 36 → +5 kg',
    });
    assert.equal(nextWeightExplanation(slotOf('C1'), 30, [5, 5, 5, 5]).reason, 'Son set 5 ≥ 5 → +1,25 kg');
  });
  test('a 10 % drop that rounds back to the same weight is "keep"', () => {
    const e = nextWeightExplanation(adHoc('3x10', 2.5), 2.5, [10, 10, 4]);
    assert.equal(e.next, 2.5);
    assert.equal(e.delta, 'keep');
    assert.match(e.reason, /aynı kilo/);
  });
  test('blank week, bodyweight, fixed schemes and missing weight', () => {
    // No set logged at all: the last set counts as 0 reps and the reason says it was never entered.
    assert.deepEqual(nextWeightExplanation(adHoc('4x10', 2.5), 30, []), { next: 27.5, delta: 'down', reason: 'Son set girilmedi → %10 düşüş' });
    assert.deepEqual(nextWeightExplanation(adHoc('4x10', 2.5), 30, [10, 10, 10, 0]).reason, 'Son set 0 < 10 → %10 düşüş');
    assert.equal(nextWeightExplanation(adHoc('3x10-14', 2.5), 30, [14, 14]).reason, 'Toplam 28 (1 eksik set 0 sayıldı) < 42 → aynı kilo');
    assert.deepEqual(nextWeightExplanation(slotOf('A5'), null, [10, 10, 10]), { next: null, delta: null, reason: 'Vücut ağırlığı' });
    assert.equal(nextWeightExplanation(adHoc('3x5', 2.5), 20, [5, 5, 5]).delta, 'up');
    assert.equal(nextWeightExplanation(adHoc('3x10', 2.5), null, [10, 10, 10]).next, null);
    assert.equal(nextWeightExplanation(adHoc('3x10', 2.5), null, [10, 10, 10]).delta, null);
    assert.equal(nextWeightExplanation(null, 20, []).next, null);
  });
  test('the next weight equals nextWeight for every fixture slot', () => {
    for (const s of FIXTURE_PROGRAM_CONFIG.slots) {
      for (const reps of [[], [5, 5, 5, 5], [14, 14, 14], [8, 8, 8, 8], [3, 3, 3, 3], [10, 10, 10, 10]]) {
        assert.equal(nextWeightExplanation(s, 20, reps).next, s.bodyweight ? null : nextWeight(s, 20, reps), s.code);
      }
    }
  });
});

describe('series for the charts', () => {
  const rows = [
    ...sets(1, 'A1', 50, [5, 5, 5, 8]),
    ...sets(1, 'B1', 65, [5, 5, 5, 5]),
    ...sets(1, 'A2', 50, [10, 10, 10, 10]),
    ...sets(2, 'A1', 52, [5, 5, 5, 6]),
    ...sets(1, 'A5', null, [12, 10, 9]),
  ];
  const w = [
    workout(1, 'A', { finished: true }),
    workout(1, 'B', { finished: true }),
    workout(1, 'C', { skipped: true }),
    workout(2, 'A', { finished: true }),
  ];

  test('mainLiftSeries: G1 1RM estimates and G2 last-set working weights by week', () => {
    // The default lines (no config.chart): the fixture names its own chart lines, so drop them here.
    const noChart = { ...P, config: { ...P.config, chart: undefined } };
    const s = mainLiftSeries(noChart, history(rows, w), []);
    assert.equal(s.length, 12);
    assert.deepEqual(s.map((x) => x.weekNo), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual(Object.keys(s[0].g1).sort(), ['A1', 'B1', 'C1']);
    assert.deepEqual(Object.keys(s[0].g2Weights).sort(), ['A2', 'A4', 'B2', 'C2', 'C5']);
    assert.equal(s[0].g1.A1, 63.5);
    assert.equal(s[0].g1.B1, 76);
    assert.equal(s[0].g1.C1, null);
    assert.equal(s[1].g1.A1, estimate1RM(52, [5, 5, 5, 6]));
    assert.equal(s[0].g2Weights.A2, 50);
    assert.equal(s[0].g2Weights.B2, null);
    assert.equal(s[5].g1.A1, null);
  });
  test('mainLiftSeries pairs each rep count with the weight it was lifted at', () => {
    // weight dropped mid-session: 8 reps were done at 40, not at the last weight
    const mixed = history([set(3, 'B1', 1, 70, 5), set(3, 'B1', 2, 70, 4), set(3, 'B1', 3, 40, 8), set(3, 'B1', 4, 40, 8)]);
    const s = mainLiftSeries(P, mixed, []);
    // best of Epley(70, 5) = 81.655 and Epley(40, 8) = 50.656 → 81.5
    assert.equal(s[2].g1.B1, 81.5);
    // one weight all session = Kg * MAX(Set1..Set4), as in the workbook
    const single = history(sets(3, 'B1', 70, [5, 5, 5, 7]));
    assert.equal(mainLiftSeries(P, single, [])[2].g1.B1, estimate1RM(70, [5, 5, 5, 7]));
  });
  test('exerciseSeries: logged weight, then plan up to the current week, then null', () => {
    const s = exerciseSeries(P, history(rows, w), [], 'A1');
    assert.equal(s.length, 12);
    assert.deepEqual(s[0], { weekNo: 1, weightKg: 50, logged: true });
    assert.deepEqual(s[1], { weekNo: 2, weightKg: 52, logged: true });
    assert.deepEqual(s[2], { weekNo: 3, weightKg: null, logged: false });
    const c = exerciseSeries(P, history(rows, w), [], 'C1');
    // current week is 2 (B and C of week 2 still open)
    assert.deepEqual(c[0], { weekNo: 1, weightKg: 30, logged: false });
    assert.deepEqual(c[1], { weekNo: 2, weightKg: 30, logged: false });
    assert.equal(c[2].weightKg, null);
  });
  test('exerciseSeries in the rest week plans every week', () => {
    const all = [];
    for (let wk = 1; wk <= 12; wk++) for (const code of ['A', 'B', 'C']) all.push(workout(wk, code, { skipped: true }));
    const s = exerciseSeries(P, history(rows, all), [], 'A1');
    // last logs: week 2 at 52 with set 4 = 6 → 54, carried over every week after
    assert.equal(s[11].weightKg, 54);
    assert.equal(s[11].logged, false);
    assert.ok(s.every((x) => x.weightKg !== null));
  });
  test('exerciseSeries for a bodyweight slot flags logged weeks without weights', () => {
    const s = exerciseSeries(P, history(rows, w), [], 'A5');
    assert.deepEqual(s[0], { weekNo: 1, weightKg: null, logged: true });
    assert.deepEqual(s[1], { weekNo: 2, weightKg: null, logged: false });
  });
  test('unknown slot or program gives an empty list', () => {
    assert.deepEqual(exerciseSeries(P, history(), [], 'Z9'), []);
    assert.deepEqual(exerciseSeries(null, history(), [], 'A1'), []);
    assert.deepEqual(mainLiftSeries(null, history(), []), []);
  });
});

describe('module hygiene', () => {
  test('every engine export exists and is a function', () => {
    const names = [
      'mround', 'epley1RM', 'startWeight', 'warmups', 'parseScheme', 'nextWeight', 'deloadWeight', 'estimate1RM',
      'workingWeight', 'plannedWeight', 'restWeight', 'position', 'nextWeightExplanation', 'mainLiftSeries', 'exerciseSeries',
      'newCycleSlots',
    ];
    for (const n of names) assert.equal(typeof engine[n], 'function', n);
  });
  test('no export throws on empty input', () => {
    for (const [name, fn] of Object.entries(engine)) {
      assert.doesNotThrow(() => fn(), name);
      assert.doesNotThrow(() => fn(null, null, null, null, null), name);
      assert.doesNotThrow(() => fn({}, {}, {}, {}, {}), name);
    }
  });
  test('the fixture is an 18-slot program with 6 rest rows', () => {
    const codes = FIXTURE_PROGRAM_CONFIG.slots.map((s) => s.code);
    assert.deepEqual(codes, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    for (const s of FIXTURE_PROGRAM_CONFIG.slots) assert.equal(s.workout, s.code[0]);
    assert.equal(FIXTURE_PROGRAM_CONFIG.rest.length, 6);
    for (const r of FIXTURE_PROGRAM_CONFIG.rest) assert.ok(slotOf(r.fromSlot), r.code);
    assert.equal(P.config, FIXTURE_PROGRAM_CONFIG);
  });
  test('no em dash in the engine, the fixture or these tests', () => {
    for (const rel of ['../app/engine.js', './fixtures/program.fixture.js', './engine.test.mjs']) {
      const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
      assert.equal(src.includes('\u2014'), false, rel);
    }
  });
});

describe('mainLiftSeries with config.chart', () => {
  test('config.chart names the lines exactly', () => {
    const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
    p.config.chart = { oneRM: ['A1', 'C1'], weight: ['A3', 'B2'] };
    const rows = mainLiftSeries(p, { workouts: [], sets: [] }, []);
    assert.equal(rows.length, 12);
    assert.deepEqual(Object.keys(rows[0].g1).sort(), ['A1', 'C1']);
    assert.deepEqual(Object.keys(rows[0].g2Weights).sort(), ['A3', 'B2']);
  });
  test('unknown codes and bodyweight weight slots are skipped', () => {
    const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
    const bw = p.config.slots.find((s) => s.bodyweight).code;
    p.config.chart = { oneRM: ['ZZ', 'B1'], weight: [bw, 'C3'] };
    const rows = mainLiftSeries(p, { workouts: [], sets: [] }, []);
    assert.deepEqual(Object.keys(rows[0].g1), ['B1']);
    assert.deepEqual(Object.keys(rows[0].g2Weights), ['C3']);
  });
});

describe('newCycleSlots', () => {
  const byCode = (slots, code) => slots.find((s) => s.code === code);
  const snapshot = () => JSON.stringify(FIXTURE_PROGRAM);

  test('fresh: the week-12 working weight and best reps become the test, the start weight is recomputed', () => {
    const before = snapshot();
    const h = history([
      ...sets(12, 'A1', 62.5, [5, 5, 5, 8]),
      ...sets(12, 'C2', 60, [10, 10, 9]),
      ...sets(11, 'A1', 60, [5, 5, 5, 12]),
      ...sets(12, 'A1', 100, [20, 20, 20, 20]).map((s) => ({ ...s, program_id: 'other-program' })),
    ]);
    const slots = engine.newCycleSlots(P, h, 'fresh');
    assert.equal(slots.length, FIXTURE_PROGRAM_CONFIG.slots.length);

    const a1 = byCode(slots, 'A1');
    assert.deepEqual(a1.test, { weightKg: 62.5, reps: 8 });
    // MROUND(epley(62.5, 8) * 0.85 * 0.72, 2.5) = MROUND(48.44, 2.5) = 47.5
    assert.equal(a1.startWeightKg, startWeight(epley1RM(62.5, 8), slotOf('A1').startFactor));
    assert.equal(a1.startWeightKg, 47.5);
    assert.equal(a1.startWeightManual, false);

    // A manual start weight is replaced by the formula again.
    const c2 = byCode(slots, 'C2');
    assert.equal(slotOf('C2').startWeightManual, true);
    assert.deepEqual(c2.test, { weightKg: 60, reps: 10 });
    assert.equal(c2.startWeightKg, startWeight(epley1RM(60, 10), slotOf('C2').startFactor));
    assert.equal(c2.startWeightManual, false);

    assert.equal(snapshot(), before, 'the program is not modified');
    assert.notEqual(byCode(slots, 'B1'), slotOf('B1'), 'new slot objects');
  });

  test('fresh: slots without usable week-12 data and bodyweight slots stay as they are', () => {
    const h = history([
      ...sets(11, 'A2', 60, [10, 10, 10, 10]),
      ...sets(12, 'A3', 40, [0, 0, 0]),
      ...sets(12, 'A5', null, [12, 10, 9]),
    ]);
    const slots = engine.newCycleSlots(P, h, 'fresh');
    for (const code of ['A2', 'A3', 'A5', 'B1', 'C2']) {
      assert.deepEqual(byCode(slots, code), slotOf(code), code);
    }
  });

  test('week10: the week-10 working weight becomes a manual start weight, the test is cleared', () => {
    const h = history([...sets(10, 'A1', 57.5, [5, 5, 5, 7]), ...sets(12, 'A1', 62.5, [5, 5, 5, 8])]);
    const asked = [];
    const planned = (code, wk) => {
      asked.push(`${code}:${wk}`);
      return code === 'A2' ? 52.5 : null;
    };
    const slots = engine.newCycleSlots(P, h, 'week10', planned);
    const a1 = byCode(slots, 'A1');
    assert.equal(a1.startWeightKg, 57.5);
    assert.equal(a1.startWeightManual, true);
    assert.deepEqual(a1.test, { weightKg: null, reps: null });
    assert.equal(asked.includes('A1:10'), false, 'logged week 10 needs no planned weight');

    // Nothing logged in week 10: the planned weight of week 10.
    const a2 = byCode(slots, 'A2');
    assert.equal(a2.startWeightKg, 52.5);
    assert.equal(a2.startWeightManual, true);
    assert.deepEqual(a2.test, { weightKg: null, reps: null });

    // No week-10 weight at all: unchanged. Bodyweight: unchanged and never asked.
    assert.deepEqual(byCode(slots, 'A3'), slotOf('A3'));
    assert.deepEqual(byCode(slots, 'A5'), slotOf('A5'));
    assert.equal(asked.some((k) => k.startsWith('A5:')), false);
  });

  test('week10 without a planned callback and unknown modes leave the slots unchanged', () => {
    assert.deepEqual(engine.newCycleSlots(P, history(), 'week10'), FIXTURE_PROGRAM_CONFIG.slots);
    assert.deepEqual(engine.newCycleSlots(P, history(sets(12, 'A1', 62.5, [5, 5, 5, 8])), 'other'), FIXTURE_PROGRAM_CONFIG.slots);
    assert.deepEqual(engine.newCycleSlots(null, history(), 'fresh'), []);
  });
});
