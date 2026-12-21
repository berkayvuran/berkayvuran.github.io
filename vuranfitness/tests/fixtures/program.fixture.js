// A made-up program for tests and the mock adapter. Every name, option list, factor, increment and slot
// layout here is invented; it only has the ProgramConfig shape and covers every scheme kind the engine knows.
// Plain ES module with no imports, so the browser can load it too.

function slot(code, group, exercise, options, scheme, incrementKg, rpe, startFactor, warmups, test, startWeightKg, extra = {}) {
  return {
    code,
    workout: code[0],
    group,
    exercise,
    options,
    scheme,
    incrementKg,
    rpe,
    startFactor,
    warmups,
    bodyweight: false,
    test,
    startWeightKg,
    startWeightManual: false,
    ...extra,
  };
}

function bodyweightSlot(code, group, exercise, options, rpe) {
  return {
    code,
    workout: code[0],
    group,
    exercise,
    options,
    scheme: '3xmax',
    incrementKg: null,
    rpe,
    startFactor: null,
    warmups: 0,
    bodyweight: true,
    test: { weightKg: null, reps: null },
    startWeightKg: null,
    startWeightManual: false,
  };
}

const t = (weightKg, reps) => ({ weightKg, reps });

/** Full ProgramConfig: 18 slots A1..C6, 6 rest rows, rest seconds. */
export const FIXTURE_PROGRAM_CONFIG = {
  version: 1,
  weeks: 12,
  slots: [
    slot('A1', 'G1', 'Fixture Alpha', ['Fixture Alpha', 'Fixture Alpha 2', 'Fixture Alpha 3'], '4x5+', 2, null, 0.72, 3, t(70, 5), 50),
    slot('A2', 'G2', 'Fixture Bravo', ['Fixture Bravo', 'Fixture Bravo 2'], '4x10', 4, null, 0.55, 2, t(90, 6), 50),
    slot('A3', 'G3', 'Fixture Charlie', ['Fixture Charlie', 'Fixture Charlie 2', 'Fixture Charlie 3'], '3x10-14', 3, 7, 0.62, 0, t(50, 10), 35),
    slot('A4', 'G2', 'Fixture Delta', ['Fixture Delta', 'Fixture Delta 2'], '3x8', 4, null, 0.58, 2, t(40, 8), 25),
    bodyweightSlot('A5', 'G4', 'Fixture Echo', ['Fixture Echo', 'Fixture Echo 2'], 10),
    slot('A6', 'G4', 'Fixture Foxtrot', ['Fixture Foxtrot', 'Fixture Foxtrot 2', 'Fixture Foxtrot 3'], '3x8-12', 1.25, 8, 0.9, 0, t(14, 10), 15),
    slot('B1', 'G1', 'Fixture Golf', ['Fixture Golf', 'Fixture Golf 2', 'Fixture Golf 3'], '4x5+', 4, null, 0.68, 3, t(100, 4), 65),
    slot('B2', 'G2', 'Fixture Hotel', ['Fixture Hotel', 'Fixture Hotel 2', 'Fixture Hotel 3'], '3x10', 2, null, 0.57, 2, t(60, 8), 37.5),
    slot('B3', 'G3', 'Fixture India', ['Fixture India', 'Fixture India 2'], '3x10-14', 3, 8, 0.62, 0, t(35, 12), 25),
    bodyweightSlot('B4', 'G4', 'Fixture Juliet', ['Fixture Juliet', 'Fixture Juliet 2'], 9),
    slot('B5', 'G3', 'Fixture Kilo', ['Fixture Kilo', 'Fixture Kilo 2'], '3x10-14', 1.25, 9, 0.9, 0, t(10, 12), 10),
    slot('B6', 'G4', 'Fixture Lima', ['Fixture Lima', 'Fixture Lima 2'], '3x8-12', 2, 7, 0.72, 0, t(20, 10), 17.5),
    slot('C1', 'G1', 'Fixture Mike', ['Fixture Mike', 'Fixture Mike 2'], '4x5+', 1.25, null, 0.66, 3, t(45, 5), 30),
    slot('C2', 'G2', 'Fixture November', ['Fixture November', 'Fixture November 2'], '3x10', 4, null, 0.52, 2, t(120, 5), 47.5, { startWeightManual: true }),
    slot('C3', 'G4', 'Fixture Oscar', ['Fixture Oscar', 'Fixture Oscar 2'], '3x8-12', 1.25, 8, 0.9, 0, t(12, 10), 12.5),
    slot('C4', 'G3', 'Fixture Papa', ['Fixture Papa', 'Fixture Papa 2'], '3x10-14', 3, 8, 0.62, 0, t(30, 12), 22.5),
    slot('C5', 'G2', 'Fixture Quebec', ['Fixture Quebec', 'Fixture Quebec 2', 'Fixture Quebec 3'], '4x10', 2, null, 0.57, 2, t(55, 8), 32.5),
    bodyweightSlot('C6', 'G4', 'Fixture Romeo', ['Fixture Romeo', 'Fixture Romeo 2'], 8),
  ],
  rest: [
    { code: 'R1_1', workout: 'R1', fromSlot: 'A1', scheme: '3x5' },
    { code: 'R1_2', workout: 'R1', fromSlot: 'C1', scheme: '3x5' },
    { code: 'R1_3', workout: 'R1', fromSlot: 'A5', scheme: '3x5' },
    { code: 'R2_1', workout: 'R2', fromSlot: 'B1', scheme: '3x5' },
    { code: 'R2_2', workout: 'R2', fromSlot: 'B2', scheme: '3x5' },
    { code: 'R2_3', workout: 'R2', fromSlot: 'C5', scheme: '3x5' },
  ],
  restSeconds: { G1: 150, G2: 100, G3: 75, G4: 45, warmup: 40 },
  // Invented warm-up rep labels per warm-up count (the real table is private program content).
  warmupReps: { 3: ['6', '4', '2'], 2: ['6', '2'] },
  // Invented chart sheet: three 1RM lines and two working-weight lines, the shape the real workbook names.
  chart: { oneRM: ['A1', 'B1', 'C1'], weight: ['A2', 'C5'] },
};

/** A program row as the data layer returns it. */
export const FIXTURE_PROGRAM = {
  id: 'fixture-program',
  name: 'Fixture',
  cycle_no: 1,
  status: 'active',
  config: FIXTURE_PROGRAM_CONFIG,
};
